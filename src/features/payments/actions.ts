"use server";

import { and, eq, ne, sql } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db/client";
import type { Executor } from "@/db/connect";
import { lockOrder, OrderRuleError } from "@/db/order-status";
import { payments } from "@/db/schema";
import { ActionError, assertFound, authedAction } from "@/lib/auth/action";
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

async function lockOrderOrFail(tx: Executor, orderId: string) {
  try {
    return await lockOrder(tx, orderId);
  } catch (error) {
    if (error instanceof OrderRuleError) throw new ActionError(error.message);
    throw error;
  }
}

function checkDate(paidOn: string) {
  if (paidOn > todayIST()) {
    throw new ActionError("The payment date can't be in the future.", {
      paidOn: ["Can't be after today"],
    });
  }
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
  const [row] = await tx
    .select({ paid: sql<number>`coalesce(sum(${payments.amount}), 0)::int` })
    .from(payments)
    .where(
      and(
        eq(payments.orderId, orderId),
        excludeId ? ne(payments.id, excludeId) : undefined,
      ),
    );
  const others = row?.paid ?? 0;
  if (others + signedAmount(change.type, change.amount) < 0) {
    throw new ActionError(
      `A refund can't be more than what's been paid (${formatMoney(Math.max(others, 0))}).`,
      { amount: ["More than what's been paid"] },
    );
  }
}

/** Records a payment or refund on an order. */
export const addPayment = authedAction(
  addPaymentSchema,
  async ({ orderId, amount, type, ...rest }, { audit }) => {
    checkDate(rest.paidOn);
    await db.transaction(async (tx) => {
      await lockOrderOrFail(tx, orderId);
      await checkNetPaid(tx, orderId, { type, amount });
      await tx.insert(payments).values({
        orderId,
        amount: signedAmount(type, amount),
        type,
        ...rest,
        ...audit.create,
      });
    });
    refresh();
  },
);

/** Corrects a recorded payment. */
export const updatePayment = authedAction(
  updatePaymentSchema,
  async ({ id, amount, type, ...rest }, { audit }) => {
    checkDate(rest.paidOn);
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ orderId: payments.orderId })
        .from(payments)
        .where(eq(payments.id, id));
      assertFound(current ? [current] : []);
      if (!current) return;
      await lockOrderOrFail(tx, current.orderId);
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
    });
    refresh();
  },
);

/** Removes a payment recorded by mistake. */
export const deletePayment = authedAction(paymentIdSchema, async ({ id }) => {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({
        orderId: payments.orderId,
        amount: payments.amount,
      })
      .from(payments)
      .where(eq(payments.id, id));
    assertFound(current ? [current] : []);
    if (!current) return;
    await lockOrderOrFail(tx, current.orderId);
    // Removing a payment mustn't leave refunds larger than what's left.
    if (current.amount > 0) {
      const [row] = await tx
        .select({
          paid: sql<number>`coalesce(sum(${payments.amount}), 0)::int`,
        })
        .from(payments)
        .where(and(eq(payments.orderId, current.orderId), ne(payments.id, id)));
      if ((row?.paid ?? 0) < 0) {
        throw new ActionError(
          "Refunds on this order are more than what would be left. Remove or reduce a refund first.",
        );
      }
    }
    await tx.delete(payments).where(eq(payments.id, id));
  });
  refresh();
});
