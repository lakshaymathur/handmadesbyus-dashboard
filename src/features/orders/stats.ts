import { paymentSummary } from "@/features/payments/balance";
import { OPEN_STATUSES, type OrderStatus } from "./lifecycle";

export type CustomerOrderStats = {
  /** Orders that weren't cancelled. */
  orders: number;
  /** Of which still being worked on (not delivered or closed). */
  open: number;
  /** Σ totals of delivered orders: what counts as revenue (§3.6). */
  lifetimeSpend: number;
  /** Most recent order date (not counting cancelled orders), or null. */
  lastOrderDate: string | null;
  /** Σ what their orders still owe (§2.8), and Σ what's owed back to them. */
  balanceDue: number;
  refundDue: number;
};

/** A customer's order totals for their page (§2.1 "Derived"). */
export function customerOrderStats(
  orders: {
    status: OrderStatus;
    orderDate: string;
    total: number;
    paid: number;
  }[],
): CustomerOrderStats {
  const counted = orders.filter((o) => o.status !== "cancelled");
  // Cancelled orders count here: money kept from one is a refund due.
  const dues = orders.map((o) => paymentSummary(o).due);
  return {
    orders: counted.length,
    open: counted.filter((o) => OPEN_STATUSES.includes(o.status)).length,
    lifetimeSpend: counted
      .filter((o) => o.status === "delivered")
      .reduce((sum, o) => sum + o.total, 0),
    lastOrderDate: counted.reduce<string | null>(
      (latest, o) =>
        latest === null || o.orderDate > latest ? o.orderDate : latest,
      null,
    ),
    balanceDue: dues.reduce((sum, d) => sum + Math.max(d, 0), 0),
    refundDue: dues.reduce((sum, d) => sum + Math.max(-d, 0), 0),
  };
}
