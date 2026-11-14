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
// snapshots, in bigint so sums can't overflow.
//
// The subqueries are LATERAL and correlated with the query's own `orders` row, so only
// the orders a query selects are priced (through the order_id indexes), however long
// the order history gets:
//
//   db.select({ total: t.total }).from(orders).innerJoinLateral(t, sql`true`)…
//
// Aliases are prefixed ("ot_…", "line_…"): Drizzle refers to subquery fields by bare
// alias, which mustn't clash with a joined table's columns (orders.shipping_charged).

/** Per unit: Σ customisation price and cost of the current `orderItems` row. */
function itemExtrasSql() {
  return db
    .select({
      price:
        sql<number>`coalesce(sum(${orderItemCustomisations.price}), 0)::bigint`.as(
          "extra_price",
        ),
      cost: sql<number>`coalesce(sum(${orderItemCustomisations.cost}), 0)::bigint`.as(
        "extra_cost",
      ),
    })
    .from(orderItemCustomisations)
    .where(eq(orderItemCustomisations.orderItemId, orderItems.id))
    .as("item_extras");
}

/**
 * One row per item of the current `orders` row: its line total and line cost (§2.5).
 * Join with `innerJoinLateral(lines, sql\`true\`)` after `orders`.
 */
export function orderLinesSql() {
  const extras = itemExtrasSql();
  return db
    .select({
      productId: sql<string>`${orderItems.productId}`.as("line_product_id"),
      quantity: sql<number>`${orderItems.quantity}`.as("line_quantity"),
      lineTotal:
        sql<number>`(${orderItems.unitPrice}::bigint + ${extras.price}) * ${orderItems.quantity}`.as(
          "line_total",
        ),
      lineCost:
        sql<number>`(${orderItems.unitCost}::bigint + ${extras.cost}) * ${orderItems.quantity}`.as(
          "line_cost",
        ),
    })
    .from(orderItems)
    .innerJoinLateral(extras, sql`true`)
    .where(eq(orderItems.orderId, orders.id))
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
 * The current `orders` row's figures, as `OrderTotals`, plus `paid` (net of refunds).
 * An aggregate with no GROUP BY, so always exactly one row (item-less orders are 0):
 * join with `innerJoinLateral(t, sql\`true\`)` after `orders`.
 */
export function orderTotalsSql() {
  const extras = itemExtrasSql();
  const sumOf = (expr: SQL) => sql`coalesce(sum(${expr}), 0)::bigint`;
  const subtotal = sumOf(
    sql`(${orderItems.unitPrice}::bigint + ${extras.price}) * ${orderItems.quantity}`,
  );
  const discount = discountSql(subtotal);
  const paid = db
    .select({ sum: sql`sum(${payments.amount})` })
    .from(payments)
    .where(eq(payments.orderId, orders.id));
  return db
    .select({
      subtotal: sql<number>`${subtotal}`.mapWith(Number).as("ot_subtotal"),
      customisations:
        sql<number>`${sumOf(sql`${extras.price} * ${orderItems.quantity}`)}`
          .mapWith(Number)
          .as("ot_customisations"),
      discount: sql<number>`${discount}`.mapWith(Number).as("ot_discount"),
      shippingCharged: sql<number>`${orders.shippingCharged}::bigint`
        .mapWith(Number)
        .as("ot_shipping_charged"),
      total: sql<number>`${subtotal} - ${discount} + ${orders.shippingCharged}`
        .mapWith(Number)
        .as("ot_total"),
      cost: sql<number>`${sumOf(sql`(${orderItems.unitCost}::bigint + ${extras.cost}) * ${orderItems.quantity}`)}`
        .mapWith(Number)
        .as("ot_cost"),
      paid: sql<number>`coalesce((${paid}), 0)::bigint`
        .mapWith(Number)
        .as("ot_paid"),
    })
    .from(orderItems)
    .innerJoinLateral(extras, sql`true`)
    .where(eq(orderItems.orderId, orders.id))
    .as("order_totals");
}

export type OrderTotalsSql = ReturnType<typeof orderTotalsSql>;

/**
 * What the current order still owes (> 0) or owes back (< 0), as `paymentSummary`: a
 * cancelled order owes nothing.
 */
export function dueSql(t: OrderTotalsSql): SQL<number> {
  return sql<number>`(CASE WHEN ${orders.status} = 'cancelled' THEN 0 ELSE ${t.total} END - ${t.paid})`;
}

/** The current order's payment state, exactly as `paymentSummary(...).state`. */
export function paymentStateSql(t: OrderTotalsSql): SQL<string> {
  const due = dueSql(t);
  return sql<string>`CASE
    WHEN ${due} < 0 THEN 'refund_due'
    WHEN ${due} = 0 THEN 'paid'
    WHEN ${t.paid} > 0 THEN 'partly_paid'
    ELSE 'unpaid' END`;
}
