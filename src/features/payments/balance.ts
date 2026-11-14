import type { OrderStatus } from "@/features/orders/lifecycle";

// What an order still owes, or what the business owes back (§2.8, §3.1). Pure, so the
// order page, the dashboard and the customer page agree.

export const PAYMENT_STATES = [
  "unpaid",
  "partly_paid",
  "paid",
  "refund_due",
] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  unpaid: "Unpaid",
  partly_paid: "Partly paid",
  paid: "Paid",
  refund_due: "Refund due",
};

export type PaymentSummary = {
  /** Net received: payments minus refunds. */
  paid: number;
  /** Still to collect (> 0) or to give back (< 0). */
  due: number;
  state: PaymentState;
};

/**
 * A cancelled order owes nothing, so anything kept from it is a refund due. Otherwise
 * the order owes its total. Paying more than that is a refund due too.
 */
export function paymentSummary(order: {
  total: number;
  paid: number;
  status: OrderStatus;
}): PaymentSummary {
  const owed = order.status === "cancelled" ? 0 : order.total;
  const due = owed - order.paid;
  const state: PaymentState =
    due < 0
      ? "refund_due"
      : due === 0
        ? "paid"
        : order.paid > 0
          ? "partly_paid"
          : "unpaid";
  return { paid: order.paid, due, state };
}
