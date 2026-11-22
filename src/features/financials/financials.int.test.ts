import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "next/headers",
  async () => (await import("@/db/test/session")).nextHeadersMock,
);

import { db } from "@/db/client";
import {
  categories,
  customers,
  deliveryPartners,
  expenses,
  orderItems,
  orders,
  payments,
  productionStages,
  products,
  shipments,
  statusHistory,
} from "@/db/schema";
import { signInTestUser, signOutTestUser } from "@/db/test/session";
import { lineDiscountShare, netProfit } from "./calc";
import { getFinancials } from "./queries";

const OCTOBER = { from: "2026-10-01", to: "2026-10-31" };

type OrderSpec = {
  status: "in_production" | "delivered" | "cancelled" | "returned";
  deliveredDate?: string;
  items?: { product: "box" | "pouch"; quantity: number }[];
  discount?: { flat: number } | { bp: number };
  shippingCharged?: number;
  shipmentCosts?: number[];
  /** Moments the order moved to Returned (the latest counts). */
  returnedAt?: Date[];
  payments?: { amount: number; paidOn: string }[];
};

let by: { createdBy: string; updatedBy: string };
let fixture: {
  customerId: string;
  partnerId: string;
  categoryId: string;
  stageId: string;
  box: string;
  pouch: string;
};
let count = 0;
const ids: Record<string, string> = {};

const PRICES = {
  box: { price: 1000, cost: 400 },
  pouch: { price: 500, cost: 100 },
};

async function order(name: string, spec: OrderSpec): Promise<void> {
  count += 1;
  const discount = spec.discount;
  const [row] = await db
    .insert(orders)
    .values({
      code: `HMU-2610-${String(count).padStart(4, "0")}`,
      customerId: fixture.customerId,
      orderDate: "2026-09-01",
      promisedDate: "2026-10-15",
      deliveryLine1: "1",
      deliveryCity: "Jaipur",
      deliveryState: "Rajasthan",
      deliveryPin: "302001",
      status: spec.status,
      deliveredDate: spec.deliveredDate ?? null,
      cancelReason: spec.status === "cancelled" ? "Changed mind" : null,
      discountType: !discount ? null : "flat" in discount ? "flat" : "percent",
      discountFlat: discount && "flat" in discount ? discount.flat : 0,
      discountPercentBp: discount && "bp" in discount ? discount.bp : 0,
      shippingCharged: spec.shippingCharged ?? 0,
      ...by,
    })
    .returning();
  if (!row) throw new Error("setup");
  ids[name] = row.id;
  for (const item of spec.items ?? []) {
    await db.insert(orderItems).values({
      orderId: row.id,
      productId: fixture[item.product],
      categoryId: fixture.categoryId,
      productionStageId: fixture.stageId,
      quantity: item.quantity,
      unitPrice: PRICES[item.product].price,
      unitCost: PRICES[item.product].cost,
      ...by,
    });
  }
  for (const [i, cost] of (spec.shipmentCosts ?? []).entries()) {
    await db.insert(shipments).values({
      orderId: row.id,
      bookedVia: "direct",
      deliveryPartnerId: fixture.partnerId,
      awb: `AWB${count}X${i}`,
      shippingCost: cost,
      status: spec.status === "returned" ? "returned" : "delivered",
      ...by,
    });
  }
  for (const at of spec.returnedAt ?? []) {
    await db.insert(statusHistory).values({
      orderId: row.id,
      fromStatus: "in_transit",
      toStatus: "returned",
      createdAt: at,
      ...by,
    });
  }
  for (const p of spec.payments ?? []) {
    await db.insert(payments).values({
      orderId: row.id,
      amount: p.amount,
      paidOn: p.paidOn,
      mode: "upi",
      type: p.amount < 0 ? "refund" : "advance",
      ...by,
    });
  }
}

async function expense(
  spentOn: string,
  amount: number,
  category: "packaging" | "marketing" | "tools" | "other",
) {
  await db.insert(expenses).values({
    spentOn,
    amount,
    description: "Test",
    category,
    paidVia: "cash",
    paidBy: by.createdBy,
    ...by,
  });
}

beforeEach(async () => {
  const { userId } = await signInTestUser();
  by = { createdBy: userId, updatedBy: userId };
  count = 0;
  const [cat] = await db
    .insert(categories)
    .values({ name: "Box", sortOrder: 0, ...by })
    .returning();
  if (!cat) throw new Error("setup");
  const [stage] = await db
    .insert(productionStages)
    .values({ categoryId: cat.id, name: "Done", position: 0, ...by })
    .returning();
  const [box, pouch] = await db
    .insert(products)
    .values([
      {
        sku: "BOX",
        name: "Box",
        categoryId: cat.id,
        price: 1000,
        cost: 400,
        ...by,
      },
      {
        sku: "POUCH",
        name: "Pouch",
        categoryId: cat.id,
        price: 500,
        cost: 100,
        ...by,
      },
    ])
    .returning();
  const [customer] = await db
    .insert(customers)
    .values({
      number: 1,
      firstName: "Ananya",
      lastName: "Sharma",
      mobile: "9810000001",
      ...by,
    })
    .returning();
  const [partner] = await db
    .insert(deliveryPartners)
    .values({ name: "Delhivery", ...by })
    .returning();
  if (!stage || !box || !pouch || !customer || !partner)
    throw new Error("setup");
  fixture = {
    customerId: customer.id,
    partnerId: partner.id,
    categoryId: cat.id,
    stageId: stage.id,
    box: box.id,
    pouch: pouch.id,
  };

  // Delivered in October: 2 boxes, ₹2 flat off, ₹1 shipping, two shipments. Paid.
  await order("a", {
    status: "delivered",
    deliveredDate: "2026-10-05",
    items: [{ product: "box", quantity: 2 }],
    discount: { flat: 200 },
    shippingCharged: 100,
    shipmentCosts: [80, 60],
    payments: [{ amount: 1900, paidOn: "2026-10-01" }],
  });
  // Delivered on October's last day: box + pouch, 12.5% off (₹1.875 → 188 paise).
  // Part paid in September.
  await order("b", {
    status: "delivered",
    deliveredDate: "2026-10-31",
    items: [
      { product: "box", quantity: 1 },
      { product: "pouch", quantity: 1 },
    ],
    discount: { bp: 1250 },
    payments: [{ amount: 500, paidOn: "2026-09-30" }],
  });
  // Delivered in November: not October's revenue.
  await order("c", {
    status: "delivered",
    deliveredDate: "2026-11-01",
    items: [{ product: "box", quantity: 1 }],
    payments: [{ amount: 1000, paidOn: "2026-11-01" }],
  });
  // Cancelled: paid 300, refunded 100 in October → 200 to give back.
  await order("d", {
    status: "cancelled",
    items: [{ product: "pouch", quantity: 1 }],
    payments: [
      { amount: 300, paidOn: "2026-10-10" },
      { amount: -100, paidOn: "2026-10-12" },
    ],
  });
  // Returned at 01:30 IST on 1 November (still 31 October in UTC): November's cost.
  // Unpaid, so it's "returned, unpaid", not money to collect.
  await order("e", {
    status: "returned",
    items: [{ product: "box", quantity: 1 }],
    shipmentCosts: [90],
    returnedAt: [new Date("2026-10-31T20:00:00Z")],
  });
  // Returned in September, sent again, returned again in October: October's cost.
  await order("f", {
    status: "returned",
    shipmentCosts: [70],
    returnedAt: [
      new Date("2026-09-01T06:00:00Z"),
      new Date("2026-10-20T10:00:00Z"),
    ],
  });
  // Still in production: pipeline, and a receivable.
  await order("g", {
    status: "in_production",
    items: [{ product: "box", quantity: 1 }],
    shippingCharged: 50,
  });

  await expense("2026-09-30", 999, "tools");
  await expense("2026-10-01", 300, "packaging");
  await expense("2026-10-31", 700, "marketing");
  await expense("2026-11-01", 400, "other");
});

describe("getFinancials", () => {
  it("recognises revenue and its costs on the delivered date", async () => {
    const report = await getFinancials(OCTOBER);
    expect(report.sums).toEqual({
      revenue: 1900 + 1312,
      cogs: 800 + 500,
      discounts: 200 + 188,
      shippingCharged: 100,
      courierCost: 140,
      rtoCourierCost: 70,
      expenses: 1000,
      deliveredOrders: 2,
      returnedOrders: 1,
    });
    expect(netProfit(report.sums)).toBe(3212 - 1300 - 140 - 70 - 1000);
    expect(report.expensesByCategory).toEqual([
      { category: "marketing", amount: 700 },
      { category: "packaging", amount: 300 },
    ]);
  });

  it("gives the same sums for a whole month whether read off the trend or queried", async () => {
    // October as last month (from the trend's sums) and as a custom range ending on a
    // later day (queried on its own) differ only by what's after 31 October.
    const fromTrend = await getFinancials(OCTOBER);
    const queried = await getFinancials({
      from: "2026-10-01",
      to: "2026-10-30",
    });
    expect(queried.sums).toEqual({
      ...fromTrend.sums,
      revenue: 1900,
      cogs: 800,
      discounts: 200,
      shippingCharged: 100,
      courierCost: 140,
      deliveredOrders: 1,
      expenses: 300,
    });
    expect(queried.expensesByCategory).toEqual([
      { category: "packaging", amount: 300 },
    ]);
  });

  it("adds up across months for a custom range", async () => {
    const report = await getFinancials({
      from: "2026-10-01",
      to: "2026-11-15",
    });
    expect(report.sums).toMatchObject({
      revenue: 3212 + 1000,
      rtoCourierCost: 70 + 90,
      returnedOrders: 2,
      expenses: 1400,
      deliveredOrders: 3,
    });
  });

  it("shows cash by payment date, and pipeline, receivables and refunds as of today", async () => {
    const report = await getFinancials(OCTOBER);
    expect(report.cash).toEqual({ received: 1900 + 300, refunded: 100 });
    expect(report.pipeline).toEqual({ orders: 1, value: 1050, paid: 0 });
    expect(report.receivables).toEqual({
      count: 2,
      total: 812 + 1050,
      orders: [
        {
          id: ids.b,
          code: "HMU-2610-0002",
          customerName: "Ananya Sharma",
          status: "delivered",
          due: 812,
        },
        {
          id: ids.g,
          code: "HMU-2610-0007",
          customerName: "Ananya Sharma",
          status: "in_production",
          due: 1050,
        },
      ],
    });
    expect(report.refundsDue).toMatchObject({
      count: 1,
      total: -200,
      orders: [{ id: ids.d, status: "cancelled", due: -200 }],
    });
    expect(report.returnedUnpaid).toMatchObject({
      count: 1,
      total: 1000,
      orders: [{ id: ids.e, status: "returned", due: 1000 }],
    });
  });

  it("ranks products by quantity and by profit after their share of discounts", async () => {
    const { top } = await getFinancials(OCTOBER);
    // Order b's 188 paise discount splits 1000:500 → 125.33 → 125 and 62.67 → 63.
    const boxShare = lineDiscountShare(188, 1000, 1500);
    const pouchShare = lineDiscountShare(188, 500, 1500);
    expect([boxShare, pouchShare]).toEqual([125, 63]);
    expect(top.byQuantity).toEqual([
      {
        productId: fixture.box,
        name: "Box",
        quantity: 3,
        profit: 2000 - 200 - 800 + (1000 - boxShare - 400),
      },
      {
        productId: fixture.pouch,
        name: "Pouch",
        quantity: 1,
        profit: 500 - pouchShare - 100,
      },
    ]);
    expect(top.byProfit.map((p) => p.name)).toEqual(["Box", "Pouch"]);
  });

  it("trends twelve months ending with the period's month", async () => {
    const { trend } = await getFinancials(OCTOBER);
    expect(trend).toHaveLength(12);
    expect(trend[0]?.month).toBe("2025-11");
    expect(trend.at(-1)).toEqual({
      month: "2026-10",
      revenue: 3212,
      netProfit: 702,
    });
    expect(trend.at(-2)).toEqual({
      month: "2026-09",
      revenue: 0,
      netProfit: -999,
    });
  });

  it("needs a signed-in user", async () => {
    signOutTestUser();
    await expect(getFinancials(OCTOBER)).rejects.toThrow();
  });
});
