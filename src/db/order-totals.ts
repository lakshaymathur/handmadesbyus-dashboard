import { eq, sql, type SQL } from "drizzle-orm";
import { db } from "./client";
import {
  orderItemCustomisations,
  orderItems,
  orders,
  payments,
} from "./schema";

// Order totals and payment state in SQL, so lists can filter and reports can sum in
// the database. Must give exactly what `orderTotals` (features/orders/pricing.ts) and
// `paymentSummary` (features/payments/balance.ts) give; order-totals.int.test.ts
// compares them on many random orders. Everything is integer paise from the order's own
// snapshots, in bigint so sums can't overflow. Aliases are prefixed ("ot_…"): Drizzle
// refers to subquery fields by bare alias, which mustn't clash with a joined table's
// columns (orders.shipping_charged).

/** Per unit: Σ customisation price and cost of an item. */
const itemExtras = db
  .select({
    orderItemId: orderItemCustomisations.orderItemId,
    price: sql<number>`sum(${orderItemCustomisations.price})`.as("extra_price"),
    cost: sql<number>`sum(${orderItemCustomisations.cost})`.as("extra_cost"),
  })
  .from(orderItemCustomisations)
  .groupBy(orderItemCustomisations.orderItemId)
  .as("item_extras");

/** One row per order item: its line total and line cost (§2.5). */
export function orderLinesSql() {
  return db
    .select({
      itemId: sql<string>`${orderItems.id}`.as("line_item_id"),
      orderId: sql<string>`${orderItems.orderId}`.as("line_order_id"),
      productId: sql<string>`${orderItems.productId}`.as("line_product_id"),
      quantity: sql<number>`${orderItems.quantity}`.as("line_quantity"),
      lineTotal:
        sql<number>`(${orderItems.unitPrice}::bigint + coalesce(${itemExtras.price}, 0)) * ${orderItems.quantity}`.as(
          "line_total",
        ),
      lineExtras:
        sql<number>`coalesce(${itemExtras.price}, 0)::bigint * ${orderItems.quantity}`.as(
          "line_extras",
        ),
      lineCost:
        sql<number>`(${orderItems.unitCost}::bigint + coalesce(${itemExtras.cost}, 0)) * ${orderItems.quantity}`.as(
          "line_cost",
        ),
    })
    .from(orderItems)
    .leftJoin(itemExtras, eq(itemExtras.orderItemId, orderItems.id))
    .as("order_lines");
}

/**
 * The order-level discount in paise for a subtotal expression: flat capped at the
 * subtotal; percent rounded half up to the paisa (both operands are non-negative, so
 * integer division is floor, as in `discountAmount`).
 */
function discountSql(subtotal: SQL): SQL<number> {
  return sql<number>`CASE ${orders.discountType}
    WHEN 'flat' THEN least(${orders.discountFlat}::bigint, ${subtotal})
    WHEN 'percent' THEN (${subtotal} * ${orders.discountPercentBp} + 5000) / 10000
    ELSE 0::bigint END`;
}

/**
 * One row per order (every order, item-less ones at 0) with the same figures as
 * `OrderTotals`, plus `paid` (net of refunds). Join on `orderId`.
 */
export function orderTotalsSql() {
  const lines = orderLinesSql();
  const sums = db
    .select({
      orderId: sql<string>`${lines.orderId}`.as("sum_order_id"),
      subtotal: sql<number>`sum(${lines.lineTotal})`.as("sum_subtotal"),
      customisations: sql<number>`sum(${lines.lineExtras})`.as(
        "sum_customisations",
      ),
      cost: sql<number>`sum(${lines.lineCost})`.as("sum_cost"),
    })
    .from(lines)
    .groupBy(lines.orderId)
    .as("order_sums");
  const paid = db
    .select({
      orderId: sql<string>`${payments.orderId}`.as("paid_order_id"),
      paid: sql<number>`sum(${payments.amount})`.as("paid_sum"),
    })
    .from(payments)
    .groupBy(payments.orderId)
    .as("order_paid");

  const subtotal = sql`coalesce(${sums.subtotal}, 0)::bigint`;
  const discount = discountSql(subtotal);
  return db
    .select({
      orderId: sql<string>`${orders.id}`.as("totals_order_id"),
      subtotal: sql<number>`${subtotal}`.mapWith(Number).as("ot_subtotal"),
      customisations: sql<number>`coalesce(${sums.customisations}, 0)::bigint`
        .mapWith(Number)
        .as("ot_customisations"),
      discount: sql<number>`${discount}`.mapWith(Number).as("ot_discount"),
      shippingCharged: sql<number>`${orders.shippingCharged}::bigint`
        .mapWith(Number)
        .as("ot_shipping_charged"),
      total: sql<number>`${subtotal} - ${discount} + ${orders.shippingCharged}`
        .mapWith(Number)
        .as("ot_total"),
      cost: sql<number>`coalesce(${sums.cost}, 0)::bigint`
        .mapWith(Number)
        .as("ot_cost"),
      paid: sql<number>`coalesce(${paid.paid}, 0)::bigint`
        .mapWith(Number)
        .as("ot_paid"),
      status: sql<string>`${orders.status}`.as("totals_status"),
    })
    .from(orders)
    .leftJoin(sums, eq(sums.orderId, orders.id))
    .leftJoin(paid, eq(paid.orderId, orders.id))
    .as("order_totals");
}

export type OrderTotalsSql = ReturnType<typeof orderTotalsSql>;

/**
 * What the order still owes (> 0) or owes back (< 0), as `paymentSummary`: a
 * cancelled order owes nothing.
 */
export function dueSql(t: OrderTotalsSql): SQL<number> {
  return sql<number>`(CASE WHEN ${t.status} = 'cancelled' THEN 0 ELSE ${t.total} END - ${t.paid})`;
}

/** The order's payment state, exactly as `paymentSummary(...).state`. */
export function paymentStateSql(t: OrderTotalsSql): SQL<string> {
  const due = dueSql(t);
  return sql<string>`CASE
    WHEN ${due} < 0 THEN 'refund_due'
    WHEN ${due} = 0 THEN 'paid'
    WHEN ${t.paid} > 0 THEN 'partly_paid'
    ELSE 'unpaid' END`;
}
