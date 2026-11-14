import {
  and,
  asc,
  between,
  desc,
  eq,
  gt,
  inArray,
  lt,
  ne,
  sql,
  type SQLWrapper,
} from "drizzle-orm";
import { db } from "@/db/client";
import { byName } from "@/db/order";
import { dueSql, orderLinesSql, orderTotalsSql } from "@/db/order-totals";
import {
  customers,
  expenses,
  orders,
  payments,
  products,
  shipments,
  statusHistory,
} from "@/db/schema";
import { customerName } from "@/features/customers/format";
import type { ExpenseCategory } from "@/features/expenses/schema";
import { OPEN_STATUSES, type OrderStatus } from "@/features/orders/lifecycle";
import { requireUser } from "@/lib/auth/session";
import {
  monthOf,
  monthRange,
  shiftMonth,
  TIME_ZONE,
  type DateOnly,
  type YearMonth,
} from "@/lib/dates";
import {
  buildTrend,
  EMPTY_SUMS,
  topProducts,
  type PeriodSums,
  type ProductSales,
  type TrendPoint,
} from "./calc";

// Financials (§3.6). Revenue and its costs follow the delivered date; a returned
// order's courier cost follows the day it became Returned (IST). Order totals come
// from the orders' own snapshots via orderTotalsSql, never the catalogue.

type Range = { from: DateOnly; to: DateOnly };

/** Σ of a paise expression, 0 when there are no rows. */
const total = (expr: SQLWrapper) =>
  sql<number>`coalesce(sum(${expr}), 0)::bigint`.mapWith(Number);

const deliveredIn = ({ from, to }: Range) =>
  and(eq(orders.status, "delivered"), between(orders.deliveredDate, from, to));

type MonthSums = PeriodSums & {
  deliveredOrders: number;
  returnedOrders: number;
};

const EMPTY_MONTH: MonthSums = {
  ...EMPTY_SUMS,
  deliveredOrders: 0,
  returnedOrders: 0,
};

type MonthlySums = {
  months: Map<YearMonth, MonthSums>;
  /** Expenses per month, per category. */
  expenses: Map<YearMonth, Map<ExpenseCategory, number>>;
};

/** Revenue, costs and expenses per month within `range`. */
async function sumsByMonth(range: Range): Promise<MonthlySums> {
  const t = orderTotalsSql();
  const deliveredMonth = sql<string>`to_char(${orders.deliveredDate}, 'YYYY-MM')`;
  // When each returned order last became Returned.
  const returns = db
    .select({
      orderId: statusHistory.orderId,
      at: sql<Date>`max(${statusHistory.createdAt})`.as("returned_at"),
    })
    .from(statusHistory)
    .where(eq(statusHistory.toStatus, "returned"))
    .groupBy(statusHistory.orderId)
    .as("returns");
  // The zone is inlined (a constant), not a parameter: SELECT and GROUP BY must be the
  // same expression for Postgres to group by it.
  const returnedOn = sql`(${returns.at} AT TIME ZONE ${sql.raw(`'${TIME_ZONE}'`)})::date`;
  const returnedMonth = sql<string>`to_char(${returnedOn}, 'YYYY-MM')`;
  const expenseMonth = sql<string>`to_char(${expenses.spentOn}, 'YYYY-MM')`;

  const [delivered, courier, rto, spent] = await Promise.all([
    db
      .select({
        month: deliveredMonth,
        revenue: total(t.total),
        cogs: total(t.cost),
        discounts: total(t.discount),
        shippingCharged: total(t.shippingCharged),
        orders: sql<number>`count(*)::int`,
      })
      .from(orders)
      .innerJoinLateral(t, sql`true`)
      .where(deliveredIn(range))
      .groupBy(deliveredMonth),
    db
      .select({ month: deliveredMonth, cost: total(shipments.shippingCost) })
      .from(shipments)
      .innerJoin(orders, eq(orders.id, shipments.orderId))
      .where(deliveredIn(range))
      .groupBy(deliveredMonth),
    db
      .select({
        month: returnedMonth,
        cost: total(shipments.shippingCost),
        orders: sql<number>`count(DISTINCT ${orders.id})::int`,
      })
      .from(orders)
      .innerJoin(returns, eq(returns.orderId, orders.id))
      .leftJoin(shipments, eq(shipments.orderId, orders.id))
      .where(
        and(
          eq(orders.status, "returned"),
          sql`${returnedOn} BETWEEN ${range.from} AND ${range.to}`,
        ),
      )
      .groupBy(returnedMonth),
    db
      .select({
        month: expenseMonth,
        category: expenses.category,
        amount: total(expenses.amount),
      })
      .from(expenses)
      .where(between(expenses.spentOn, range.from, range.to))
      .groupBy(expenseMonth, expenses.category),
  ]);

  const months = new Map<YearMonth, MonthSums>();
  const at = (month: YearMonth) => {
    const sums = months.get(month) ?? { ...EMPTY_MONTH };
    months.set(month, sums);
    return sums;
  };
  for (const d of delivered) {
    Object.assign(at(d.month), {
      revenue: d.revenue,
      cogs: d.cogs,
      discounts: d.discounts,
      shippingCharged: d.shippingCharged,
      deliveredOrders: d.orders,
    });
  }
  for (const c of courier) at(c.month).courierCost = c.cost;
  for (const r of rto) {
    at(r.month).rtoCourierCost = r.cost;
    at(r.month).returnedOrders = r.orders;
  }
  const expenseMonths = new Map<YearMonth, Map<ExpenseCategory, number>>();
  for (const e of spent) {
    at(e.month).expenses += e.amount;
    const byCategory = expenseMonths.get(e.month) ?? new Map();
    byCategory.set(e.category, e.amount);
    expenseMonths.set(e.month, byCategory);
  }
  return { months, expenses: expenseMonths };
}

/** Only the months from `from` to `to` (inclusive) of `sums`. */
function monthsBetween(
  sums: MonthlySums,
  from: YearMonth,
  to: YearMonth,
): MonthlySums {
  const inside = <V>(map: Map<YearMonth, V>) =>
    new Map([...map].filter(([m]) => m >= from && m <= to));
  return { months: inside(sums.months), expenses: inside(sums.expenses) };
}

function addUp(months: Iterable<MonthSums>): MonthSums {
  const sum = { ...EMPTY_MONTH };
  for (const m of months) {
    for (const key of Object.keys(sum) as (keyof MonthSums)[]) {
      sum[key] += m[key];
    }
  }
  return sum;
}

/**
 * Quantity and profit per product for orders delivered in `range`. Profit per line is
 * its total − its pro-rata share of the order discount − its cost; the share rounds
 * half up like `lineDiscountShare` (calc.ts).
 */
async function productSales(range: Range): Promise<ProductSales[]> {
  const lines = orderLinesSql();
  const t = orderTotalsSql();
  const share = sql`CASE WHEN ${t.subtotal} > 0
    THEN (2 * ${t.discount} * ${lines.lineTotal} + ${t.subtotal}) / (2 * ${t.subtotal})
    ELSE 0 END`;
  return db
    .select({
      productId: products.id,
      name: products.name,
      quantity: sql<number>`sum(${lines.quantity})::int`,
      profit: total(sql`${lines.lineTotal} - ${share} - ${lines.lineCost}`),
    })
    .from(orders)
    .innerJoinLateral(t, sql`true`)
    .innerJoinLateral(lines, sql`true`)
    .innerJoin(products, eq(products.id, lines.productId))
    .where(deliveredIn(range))
    .groupBy(products.id, products.name)
    .orderBy(byName(products.name));
}

export type MoneyOrder = {
  id: string;
  code: string;
  customerName: string;
  status: OrderStatus;
  /** > 0 still to collect, < 0 to give back. */
  due: number;
};

/** Up to this many orders are listed in each group of balances. */
export const MONEY_LIST_LIMIT = 100;

export type BalanceGroup = {
  count: number;
  total: number;
  orders: MoneyOrder[];
};

/**
 * Orders with a balance today, delivered first then soonest promised, with the count
 * and total of all of them:
 * - `collect`: money still due on orders that are open or delivered;
 * - `returned`: money unpaid on returned (RTO) orders, rarely collectable, so kept
 *   out of what's to collect;
 * - `refund`: money owed back (overpaid or cancelled).
 */
async function ordersWithBalance(
  kind: "collect" | "returned" | "refund",
): Promise<BalanceGroup> {
  const t = orderTotalsSql();
  const due = dueSql(t);
  const which = {
    collect: and(gt(due, 0), ne(orders.status, "returned")),
    returned: and(gt(due, 0), eq(orders.status, "returned")),
    refund: lt(due, 0),
  }[kind];
  const rows = await db
    .select({
      id: orders.id,
      code: orders.code,
      firstName: customers.firstName,
      lastName: customers.lastName,
      status: orders.status,
      due: sql<number>`${due}`.mapWith(Number),
      count: sql<number>`count(*) OVER ()`.mapWith(Number),
      sum: sql<number>`sum(${due}) OVER ()`.mapWith(Number),
    })
    .from(orders)
    .innerJoinLateral(t, sql`true`)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(which)
    .orderBy(
      desc(sql`${orders.status} = 'delivered'`),
      asc(orders.promisedDate),
      asc(orders.code),
    )
    .limit(MONEY_LIST_LIMIT);
  return {
    count: rows[0]?.count ?? 0,
    total: rows[0]?.sum ?? 0,
    orders: rows.map((r) => ({
      id: r.id,
      code: r.code,
      customerName: customerName(r),
      status: r.status,
      due: r.due,
    })),
  };
}

export type FinancialsReport = {
  sums: MonthSums;
  expensesByCategory: { category: ExpenseCategory; amount: number }[];
  /** Open orders today: not revenue yet. */
  pipeline: { orders: number; value: number; paid: number };
  /** Payments dated in the period. */
  cash: { received: number; refunded: number };
  receivables: BalanceGroup;
  returnedUnpaid: BalanceGroup;
  refundsDue: BalanceGroup;
  /** The 12 months ending with the period's last month. */
  trend: TrendPoint[];
  top: { byQuantity: ProductSales[]; byProfit: ProductSales[] };
};

export const TREND_MONTHS = 12;

/** Everything the Financials page shows for a period (§3.6). */
export async function getFinancials(period: Range): Promise<FinancialsReport> {
  await requireUser();
  const lastMonth = monthOf(period.to);
  const trendRange = {
    from: monthRange(shiftMonth(lastMonth, 1 - TREND_MONTHS)).from,
    to: monthRange(lastMonth).to,
  };
  const t = orderTotalsSql();
  // A period of whole months inside the trend's range is read off the trend's sums
  // rather than queried again (this month and last month always are).
  const firstMonth = monthOf(period.from);
  const wholeMonths =
    period.from === monthRange(firstMonth).from &&
    period.to === monthRange(lastMonth).to &&
    period.from >= trendRange.from;

  const [
    trendSums,
    customSums,
    sales,
    pipeline,
    cash,
    receivables,
    returnedUnpaid,
    refundsDue,
  ] = await Promise.all([
    sumsByMonth(trendRange),
    wholeMonths ? null : sumsByMonth(period),
    productSales(period),
    db
      .select({
        orders: sql<number>`count(*)::int`,
        value: total(t.total),
        paid: total(t.paid),
      })
      .from(orders)
      .innerJoinLateral(t, sql`true`)
      .where(inArray(orders.status, [...OPEN_STATUSES])),
    db
      .select({
        // Refunds are stored negative.
        received: total(sql`greatest(${payments.amount}, 0)`),
        refunded: total(sql`greatest(-${payments.amount}, 0)`),
      })
      .from(payments)
      .where(between(payments.paidOn, period.from, period.to)),
    ordersWithBalance("collect"),
    ordersWithBalance("returned"),
    ordersWithBalance("refund"),
  ]);

  const inPeriod =
    customSums ?? monthsBetween(trendSums, firstMonth, lastMonth);
  const byCategory = new Map<ExpenseCategory, number>();
  for (const month of inPeriod.expenses.values()) {
    for (const [category, amount] of month) {
      byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
    }
  }
  return {
    sums: addUp(inPeriod.months.values()),
    expensesByCategory: [...byCategory]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount),
    pipeline: pipeline[0] ?? { orders: 0, value: 0, paid: 0 },
    cash: cash[0] ?? { received: 0, refunded: 0 },
    receivables,
    returnedUnpaid,
    refundsDue,
    trend: buildTrend(lastMonth, TREND_MONTHS, trendSums.months),
    top: topProducts(sales),
  };
}
