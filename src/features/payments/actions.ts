"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db/client";
import type { Executor } from "@/db/connect";
import { lockOrder } from "@/db/order-status";
import { orders, payments } from "@/db/schema";
import {
  ActionError,
  assertFound,
  authedAction,
  found,
} from "@/lib/auth/action";
import { todayIST } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import {
  addPaymentSchema,
  paymentIdSchema,
  signedAmount,
  updatePaymentSchema,
  type PaymentType,
} from "./schema";

// Payments against an order (§2.8). Each change locks the order, so two people
// recording a refund at once can't both take the same money back.

function checkDate(paidOn: string) {
  if (paidOn > todayIST()) {
    throw new ActionError("The payment date can't be in the future.", {
      paidOn: ["Can't be after today"],
    });
  }
}

/** The order's net paid (payments minus refunds), leaving out `excludeId`. */
async function netPaid(
  tx: Executor,
  orderId: string,
  excludeId?: string,
): Promise<number> {
  const [row] = await tx
    .select({ paid: sql<number>`coalesce(sum(${payments.amount}), 0)::int` })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, orderId),
        excludeId ? ne(payments.id, excludeId) : undefined,
      ),
    );
  return row?.paid ?? 0;
}

/**
 * Refunds can't take back more than was received: the order's net paid stays ≥ 0.
 * `excludeId` leaves out the payment being edited.
 */
async function checkNetPaid(
  tx: Executor,
  orderId: string,
  change: { type: PaymentType; amount: number },
  excludeId?: string,
) {
  const others = await netPaid(tx, orderId, excludeId);
  if (others + signedAmount(change.type, change.amount) < 0) {
    throw new ActionError(
      `A refund can't be more than what's been paid (${formatMoney(Math.max(others, 0))}).`,
      { amount: ["More than what's been paid"] },
    );
  }
}

/**
 * A cancelled order marked "refund owed" stops being owed once refunds bring what it
 * kept to nothing, so the order page doesn't keep asking for a refund already given.
 */
async function settleRefundOwed(
  tx: Executor,
  orderId: string,
  userId: string,
): Promise<void> {
  if ((await netPaid(tx, orderId)) > 0) return;
  await tx
    .update(orders)
    .set({ refundOwed: false, updatedBy: userId })
    .where(
      and(
        eq(orders.id, orderId),
        eq(orders.status, "cancelled"),
        eq(orders.refundOwed, true),
      ),
    );
}

/** Records a payment or refund on an order. */
export const addPayment = authedAction(
  addPaymentSchema,
  async ({ orderId, amount, type, ...rest }, { audit, user }) => {
    checkDate(rest.paidOn);
    await db.transaction(async (tx) => {
      await lockOrder(tx, orderId);
      await checkNetPaid(tx, orderId, { type, amount });
      await tx.insert(payments).values({
        orderId,
        amount: signedAmount(type, amount),
        type,
        ...rest,
        ...audit.create,
      });
      await settleRefundOwed(tx, orderId, user.id);
    });
    refresh();
  },
);

/** Corrects a recorded payment. */
export const updatePayment = authedAction(
  updatePaymentSchema,
  async ({ id, amount, type, ...rest }, { audit, user }) => {
    checkDate(rest.paidOn);
    await db.transaction(async (tx) => {
      const current = found(
        (
          await tx
            .select({ orderId: payments.orderId })
            .from(payments)
            .where(eq(payments.id, id))
        )[0],
      );
      await lockOrder(tx, current.orderId);
      await checkNetPaid(tx, current.orderId, { type, amount }, id);
      const rows = await tx
        .update(payments)
        .set({
          amount: signedAmount(type, amount),
          type,
          ...rest,
          ...audit.update,
        })
        .where(eq(payments.id, id))
        .returning({ id: payments.id });
      assertFound(rows);
      await settleRefundOwed(tx, current.orderId, user.id);
    });
    refresh();
  },
);

/** Removes a payment recorded by mistake. */
export const deletePayment = authedAction(
  paymentIdSchema,
  async ({ id }, { user }) => {
    await db.transaction(async (tx) => {
      const current = found(
        (
          await tx
            .select({
              orderId: payments.orderId,
              amount: payments.amount,
            })
            .from(payments)
            .where(eq(payments.id, id))
        )[0],
      );
      await lockOrder(tx, current.orderId);
      // Removing a payment mustn't leave refunds larger than what's left.
      if (current.amount > 0 && (await netPaid(tx, current.orderId, id)) < 0) {
        throw new ActionError(
          "Refunds on this order are more than what would be left. Remove or reduce a refund first.",
        );
      }
      await tx.delete(payments).where(eq(payments.id, id));
      await settleRefundOwed(tx, current.orderId, user.id);
    });
    refresh();
  },
);
