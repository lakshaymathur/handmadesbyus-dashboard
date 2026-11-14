import { shiftMonth, type YearMonth } from "@/lib/dates";

// Financials arithmetic (§3.6), kept pure so it's unit-tested. All integer paise.

/** Sums for delivered orders, returns and expenses over one period (or month). */
export type PeriodSums = {
  /** Σ order totals of orders delivered in the period. */
  revenue: number;
  /** What those orders' items cost to make. */
  cogs: number;
  /** Discounts given on them (already taken off revenue). */
  discounts: number;
  /** Shipping charged to their customers (already in revenue). */
  shippingCharged: number;
  /** Σ shipping cost of all their shipments. */
  courierCost: number;
  /** Courier cost of orders returned (RTO) in the period: no revenue, still a cost. */
  rtoCourierCost: number;
  expenses: number;
};

export const EMPTY_SUMS: PeriodSums = {
  revenue: 0,
  cogs: 0,
  discounts: 0,
  shippingCharged: 0,
  courierCost: 0,
  rtoCourierCost: 0,
  expenses: 0,
};

/** Revenue − COGS − courier cost (delivered and returned) − expenses. */
export function netProfit(s: PeriodSums): number {
  return s.revenue - s.cogs - s.courierCost - s.rtoCourierCost - s.expenses;
}

/** Revenue − COGS. */
export function grossProfit(s: PeriodSums): number {
  return s.revenue - s.cogs;
}

/** Shipping charged to customers − paid to couriers for the same orders. */
export function shippingMargin(s: PeriodSums): number {
  return s.shippingCharged - s.courierCost;
}

/**
 * A line's share of its order's discount, pro rata to its line total, rounded half up
 * to the paisa. Shares of one order can differ from the discount by a paisa or so;
 * that's accepted for per-product profit. Must match `lineDiscountShareSql`.
 */
export function lineDiscountShare(
  discount: number,
  lineTotal: number,
  subtotal: number,
): number {
  if (subtotal <= 0) return 0;
  // BigInt: discount × line total can pass 2^53. All non-negative, so division floors.
  const [d, l, s] = [BigInt(discount), BigInt(lineTotal), BigInt(subtotal)];
  return Number((2n * d * l + s) / (2n * s));
}

export type TrendPoint = {
  month: YearMonth;
  revenue: number;
  netProfit: number;
};

/**
 * `count` months ending with `last`, oldest first, each with its revenue and net
 * profit. Months with nothing in them are zero.
 */
export function buildTrend(
  last: YearMonth,
  count: number,
  byMonth: Map<YearMonth, Partial<PeriodSums>>,
): TrendPoint[] {
  return Array.from({ length: count }, (_, i) => {
    const month = shiftMonth(last, i - count + 1);
    const sums = { ...EMPTY_SUMS, ...byMonth.get(month) };
    return { month, revenue: sums.revenue, netProfit: netProfit(sums) };
  });
}

export type ProductSales = {
  productId: string;
  name: string;
  quantity: number;
  /** Line totals − discount shares − line costs. */
  profit: number;
};

/** The top `n` products by quantity and by profit (ties by name). */
export function topProducts(
  sales: ProductSales[],
  n = 10,
): { byQuantity: ProductSales[]; byProfit: ProductSales[] } {
  const byName = (a: ProductSales, b: ProductSales) =>
    a.name.localeCompare(b.name);
  return {
    byQuantity: [...sales]
      .sort((a, b) => b.quantity - a.quantity || byName(a, b))
      .slice(0, n),
    byProfit: [...sales]
      .sort((a, b) => b.profit - a.profit || byName(a, b))
      .slice(0, n),
  };
}

/**
 * Round axis ticks covering `min`…`max` (and 0) in at most `maxSteps` steps of 1, 2,
 * 2.5 or 5 × a power of ten: −2,000, −1,500 … 500 rather than −1,650, −1,100 ….
 */
export function niceTicks(min: number, max: number, maxSteps = 5): number[] {
  const lo = Math.min(0, min);
  const hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const rough = (hi - lo) / maxSteps;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= rough) ??
    10 * power;
  const first = Math.floor(lo / step);
  const last = Math.ceil(hi / step);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}
