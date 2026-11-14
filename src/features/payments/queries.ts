import { asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { payments, users } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import type { PaymentMode, PaymentType } from "./schema";

export type PaymentDetail = {
  id: string;
  /** Negative for refunds. */
  amount: number;
  paidOn: string;
  mode: PaymentMode;
  type: PaymentType;
  reference: string | null;
  by: string;
};

/** An order's payments and refunds, oldest first. */
export async function getOrderPayments(
  orderId: string,
): Promise<PaymentDetail[]> {
  await requireUser();
  return db
    .select({
      id: payments.id,
      amount: payments.amount,
      paidOn: payments.paidOn,
      mode: payments.mode,
      type: payments.type,
      reference: payments.reference,
      by: users.name,
    })
    .from(payments)
    .innerJoin(users, eq(users.id, payments.createdBy))
    .where(eq(payments.orderId, orderId))
    .orderBy(asc(payments.paidOn), asc(payments.createdAt));
}

/** Net paid (payments minus refunds) per order. Orders with no payments are left out. */
export async function netPaidByOrder(
  orderIds: string[],
): Promise<Map<string, number>> {
  await requireUser();
  if (orderIds.length === 0) return new Map();
  const rows = await db
    .select({
      orderId: payments.orderId,
      paid: sql<number>`sum(${payments.amount})::int`,
    })
    .from(payments)
    .where(inArray(payments.orderId, orderIds))
    .groupBy(payments.orderId);
  return new Map(rows.map((r) => [r.orderId, r.paid]));
}
