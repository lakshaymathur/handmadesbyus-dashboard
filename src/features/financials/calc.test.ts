import { describe, expect, it } from "vitest";
import {
  buildTrend,
  EMPTY_SUMS,
  grossProfit,
  lineDiscountShare,
  niceTicks,
  netProfit,
  shippingMargin,
  topProducts,
  type ProductSales,
} from "./calc";

const sums = {
  revenue: 1_00_000_00,
  cogs: 40_000_00,
  discounts: 5_000_00,
  shippingCharged: 3_000_00,
  courierCost: 2_500_00,
  rtoCourierCost: 400_00,
  expenses: 10_000_00,
};

describe("profit", () => {
  it("net profit = revenue − COGS − courier (incl. RTO) − expenses", () => {
    expect(netProfit(sums)).toBe(
      1_00_000_00 - 40_000_00 - 2_500_00 - 400_00 - 10_000_00,
    );
    // Discounts and shipping charged are already inside revenue: not subtracted again.
    expect(netProfit({ ...sums, discounts: 0, shippingCharged: 0 })).toBe(
      netProfit(sums),
    );
    expect(netProfit(EMPTY_SUMS)).toBe(0);
  });

  it("can be a loss: returns and expenses with no revenue", () => {
    expect(
      netProfit({ ...EMPTY_SUMS, rtoCourierCost: 120_00, expenses: 500_00 }),
    ).toBe(-620_00);
  });

  it("gross profit and shipping margin", () => {
    expect(grossProfit(sums)).toBe(60_000_00);
    expect(shippingMargin(sums)).toBe(500_00);
    expect(shippingMargin({ ...sums, courierCost: 3_500_00 })).toBe(-500_00);
  });
});

describe("lineDiscountShare", () => {
  it("splits pro rata, rounding half up to the paisa", () => {
    expect(lineDiscountShare(100, 300, 400)).toBe(75);
    expect(lineDiscountShare(100, 100, 400)).toBe(25);
    expect(lineDiscountShare(1, 1, 2)).toBe(1); // 0.5 → 1
    expect(lineDiscountShare(10, 1, 3)).toBe(3); // 3.33 → 3
    expect(lineDiscountShare(10, 2, 3)).toBe(7); // 6.67 → 7
  });

  it("is 0 with no discount or an empty order, and the whole discount for one line", () => {
    expect(lineDiscountShare(0, 500, 500)).toBe(0);
    expect(lineDiscountShare(50, 0, 0)).toBe(0);
    expect(lineDiscountShare(123, 999, 999)).toBe(123);
  });

  it("stays exact past 2^53", () => {
    expect(
      lineDiscountShare(10_00_000_00, 9_00_000_00_00, 10_00_000_00_00),
    ).toBe(9_00_000_00);
  });
});

describe("buildTrend", () => {
  it("lists months oldest first, zero-filling gaps, across a year end", () => {
    const trend = buildTrend(
      "2027-01",
      3,
      new Map([
        ["2026-11", { revenue: 1000, cogs: 400, expenses: 100 }],
        ["2027-01", { expenses: 50, rtoCourierCost: 20 }],
      ]),
    );
    expect(trend).toEqual([
      { month: "2026-11", revenue: 1000, netProfit: 500 },
      { month: "2026-12", revenue: 0, netProfit: 0 },
      { month: "2027-01", revenue: 0, netProfit: -70 },
    ]);
  });
});

describe("topProducts", () => {
  const p = (name: string, quantity: number, profit: number): ProductSales => ({
    productId: name,
    name,
    quantity,
    profit,
  });

  it("ranks by quantity and by profit separately, ties by name, at most n", () => {
    const sales = [
      p("Pouch", 10, 500),
      p("Box", 3, 2000),
      p("Tray", 10, -50),
      p("Card", 1, 10),
    ];
    const top = topProducts(sales, 3);
    expect(top.byQuantity.map((s) => s.name)).toEqual(["Pouch", "Tray", "Box"]);
    expect(top.byProfit.map((s) => s.name)).toEqual(["Box", "Pouch", "Card"]);
    expect(sales[0]?.name).toBe("Pouch"); // input not reordered
  });
});

describe("niceTicks", () => {
  it("steps by 1, 2, 2.5 or 5 × 10^n and always includes 0", () => {
    expect(niceTicks(-1520.5, 350)).toEqual([
      -2000, -1500, -1000, -500, 0, 500,
    ]);
    expect(niceTicks(0, 4300)).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(niceTicks(1200, 9800)).toEqual([0, 2000, 4000, 6000, 8000, 10000]);
    expect(niceTicks(0, 120)).toEqual([0, 25, 50, 75, 100, 125]);
    expect(niceTicks(0, 0)).toEqual([0, 1]);
  });
});
