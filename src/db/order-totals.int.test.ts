import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { paymentSummary } from "@/features/payments/balance";
import { orderTotals, type Discount } from "@/features/orders/pricing";
import { db } from "./client";
import { orderTotalsSql, paymentStateSql } from "./order-totals";
import {
  categories,
  customers,
  customisationOptions,
  orderItemCustomisations,
  orderItems,
  orders,
  payments,
  productionStages,
  products,
} from "./schema";
import { createUserWithPassword } from "./users";

/** Deterministic random numbers (mulberry32), so a failure reproduces. */
function rng(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  return { next, int };
}

type Fixture = {
  by: { createdBy: string; updatedBy: string };
  customerId: string;
  productId: string;
  categoryId: string;
  stageId: string;
  optionIds: string[];
};
let f: Fixture;

beforeEach(async () => {
  const { id: userId } = await createUserWithPassword(db, {
    username: "asha",
    name: "Asha",
    password: "correct-horse-battery",
  });
  const by = { createdBy: userId, updatedBy: userId };
  const [cat] = await db
    .insert(categories)
    .values({ name: "Box", sortOrder: 0, ...by })
    .returning();
  if (!cat) throw new Error("setup");
  const [stage] = await db
    .insert(productionStages)
    .values({ categoryId: cat.id, name: "Not started", position: 0, ...by })
    .returning();
  const [product] = await db
    .insert(products)
    .values({
      sku: "BOX",
      name: "Box",
      categoryId: cat.id,
      price: 1,
      cost: 1,
      ...by,
    })
    .returning();
  const [customer] = await db
    .insert(customers)
    .values({ number: 1, firstName: "Ananya", mobile: "9810000001", ...by })
    .returning();
  const options = await db
    .insert(customisationOptions)
    .values(
      ["Latkan", "Sticker", "Ribbon"].map((name) => ({
        name,
        inputType: "none" as const,
        ...by,
      })),
    )
    .returning();
  if (!stage || !product || !customer) throw new Error("setup");
  f = {
    by,
    customerId: customer.id,
    productId: product.id,
    categoryId: cat.id,
    stageId: stage.id,
    optionIds: options.map((o) => o.id),
  };
});

type Built = {
  id: string;
  expected: ReturnType<typeof orderTotals>;
  paid: number;
  status: "in_production" | "delivered" | "cancelled";
};

async function randomOrder(
  r: ReturnType<typeof rng>,
  n: number,
): Promise<Built> {
  const price = () => (r.next() < 0.2 ? r.int(0, 10) : r.int(0, 5_000_00));
  const items = Array.from({ length: r.int(0, 4) }, () => ({
    quantity: r.int(1, 20),
    unitPrice: price(),
    unitCost: price(),
    customisations: f.optionIds
      .slice(0, r.int(0, 3))
      .map(() => ({ price: r.int(0, 300_00), cost: r.int(0, 300_00) })),
  }));
  const kind = r.int(0, 2);
  const bpEdge = [1250, 3333, 50, 9999, 10000, 0, 1];
  const discount: Discount =
    kind === 0
      ? { type: "none" }
      : kind === 1
        ? {
            type: "flat",
            paise: r.int(0, 2) === 0 ? 10_000_000 : r.int(0, 50_000),
          }
        : {
            type: "percent",
            bp:
              r.next() < 0.5
                ? (bpEdge[r.int(0, bpEdge.length - 1)] ?? 0)
                : r.int(0, 10_000),
          };
  const shippingCharged = r.int(0, 2) === 0 ? 0 : r.int(1, 200_00);
  const status =
    (["in_production", "delivered", "cancelled"] as const)[r.int(0, 2)] ??
    "in_production";

  const [order] = await db
    .insert(orders)
    .values({
      code: `HMU-2611-${String(n + 1).padStart(4, "0")}`,
      customerId: f.customerId,
      orderDate: "2026-11-01",
      promisedDate: "2026-11-20",
      deliveryLine1: "1",
      deliveryCity: "Jaipur",
      deliveryState: "Rajasthan",
      deliveryPin: "302001",
      discountType: discount.type === "none" ? null : discount.type,
      discountFlat: discount.type === "flat" ? discount.paise : 0,
      discountPercentBp: discount.type === "percent" ? discount.bp : 0,
      shippingCharged,
      status,
      deliveredDate: status === "delivered" ? "2026-11-10" : null,
      cancelReason: status === "cancelled" ? "Changed mind" : null,
      ...f.by,
    })
    .returning();
  if (!order) throw new Error("setup");
  for (const [position, item] of items.entries()) {
    const [row] = await db
      .insert(orderItems)
      .values({
        orderId: order.id,
        productId: f.productId,
        categoryId: f.categoryId,
        productionStageId: f.stageId,
        position,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
        unitCost: item.unitCost,
        ...f.by,
      })
      .returning();
    if (!row) throw new Error("setup");
    if (item.customisations.length > 0) {
      await db.insert(orderItemCustomisations).values(
        item.customisations.map((c, i) => ({
          orderItemId: row.id,
          optionId: f.optionIds[i] ?? "",
          price: c.price,
          cost: c.cost,
          ...f.by,
        })),
      );
    }
  }
  const expected = orderTotals({ items, discount, shippingCharged });
  // Payments: none, exact, partial, over, or with refunds.
  const amounts: number[] = [];
  const mode = r.int(0, 4);
  if (mode === 1 && expected.total > 0) amounts.push(expected.total);
  if (mode === 2 && expected.total > 1)
    amounts.push(r.int(1, expected.total - 1));
  if (mode === 3) amounts.push(expected.total + r.int(1, 1000));
  if (mode === 4) {
    const paid = r.int(1, 1_000_00);
    amounts.push(paid, -r.int(1, paid));
  }
  if (amounts.length > 0) {
    await db.insert(payments).values(
      amounts.map((amount) => ({
        orderId: order.id,
        amount,
        paidOn: "2026-11-05",
        mode: "upi" as const,
        type: amount < 0 ? ("refund" as const) : ("advance" as const),
        ...f.by,
      })),
    );
  }
  return {
    id: order.id,
    expected,
    paid: amounts.reduce((a, b) => a + b, 0),
    status,
  };
}

describe("orderTotalsSql", () => {
  it("matches orderTotals() and paymentSummary() on many random orders", async () => {
    const r = rng(20261115);
    const built: Built[] = [];
    for (let n = 0; n < 200; n++) built.push(await randomOrder(r, n));

    const t = orderTotalsSql();
    const rows = await db
      .select({
        orderId: orders.id,
        subtotal: t.subtotal,
        customisations: t.customisations,
        discount: t.discount,
        shippingCharged: t.shippingCharged,
        total: t.total,
        cost: t.cost,
        paid: t.paid,
        state: paymentStateSql(t),
      })
      .from(orders)
      .innerJoinLateral(t, sql`true`);
    const byId = new Map(rows.map((row) => [row.orderId, row]));
    expect(rows).toHaveLength(built.length);
    for (const order of built) {
      const { orderId: _, state, paid, ...totals } = byId.get(order.id) ?? {};
      expect(totals, order.id).toEqual(order.expected);
      expect(paid, order.id).toBe(order.paid);
      expect(state, order.id).toBe(
        paymentSummary({
          total: order.expected.total,
          paid: order.paid,
          status: order.status,
        }).state,
      );
    }
  });

  it("rounds a percentage half up to the paisa", async () => {
    // 12.5% of ₹10.01 = 125.125 paise → 125; 50% of 1 paisa = 0.5 → 1.
    const cases = [
      { unitPrice: 1001, bp: 1250, discount: 125 },
      { unitPrice: 1, bp: 5000, discount: 1 },
      { unitPrice: 3, bp: 5000, discount: 2 },
    ];
    const ids: string[] = [];
    for (const [n, c] of cases.entries()) {
      const [order] = await db
        .insert(orders)
        .values({
          code: `HMU-2611-${String(n + 1).padStart(4, "0")}`,
          customerId: f.customerId,
          orderDate: "2026-11-01",
          promisedDate: "2026-11-20",
          deliveryLine1: "1",
          deliveryCity: "Jaipur",
          deliveryState: "Rajasthan",
          deliveryPin: "302001",
          discountType: "percent",
          discountPercentBp: c.bp,
          ...f.by,
        })
        .returning();
      if (!order) throw new Error("setup");
      ids.push(order.id);
      await db.insert(orderItems).values({
        orderId: order.id,
        productId: f.productId,
        categoryId: f.categoryId,
        productionStageId: f.stageId,
        unitPrice: c.unitPrice,
        unitCost: 0,
        ...f.by,
      });
    }
    const t = orderTotalsSql();
    for (const [n, c] of cases.entries()) {
      const [row] = await db
        .select({ discount: t.discount })
        .from(orders)
        .innerJoinLateral(t, sql`true`)
        .where(eq(orders.id, ids[n] ?? ""));
      expect(row?.discount).toBe(c.discount);
    }
  });
});
