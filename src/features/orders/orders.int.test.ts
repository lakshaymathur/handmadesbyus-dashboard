import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "next/headers",
  async () => (await import("@/db/test/session")).nextHeadersMock,
);
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

import { db } from "@/db/client";
import { seedSampleData } from "@/db/sample-data";
import {
  customers,
  customisationChoices,
  customisationOptions,
  deliveryPartners,
  listItems,
  orderCustomisationPhotos,
  orderItemCustomisations,
  orderItems,
  orders,
  productionStages,
  products,
  statusHistory,
} from "@/db/schema";
import { signInTestUser, signOutTestUser } from "@/db/test/session";
import {
  createCustomerInline,
  findCustomers,
  getCustomerForPicker,
} from "@/features/customers/actions";
import {
  changeItemStages,
  changeStatus,
  createOrder,
  deleteCustomisationPhoto,
  updateOrder,
  uploadCustomisationPhoto,
} from "./actions";
import { getStorage } from "@/lib/storage";
import { addPayment } from "@/features/payments/actions";
import { paiseToInput } from "@/lib/money";
import { addShipment } from "@/features/shipments/actions";
import { DEFAULT_FILTERS, type DashboardFilters } from "./dashboard";
import {
  getCustomerOrders,
  getDashboardFilterChoices,
  getDashboardOrders,
  getOrder,
} from "./queries";
import { getOrderCatalogue } from "@/features/products/queries";
import type { OrderInput, OrderItemInput } from "./schema";
import { duplicateToInput, orderToInput } from "./to-input";

/** Where an action redirected to (it throws Next's redirect). */
async function redirectTarget(action: Promise<unknown>): Promise<string> {
  const error: unknown = await action.then(
    (result) => {
      throw new Error(`Expected a redirect, got ${JSON.stringify(result)}`);
    },
    (e: unknown) => e,
  );
  const target = /;(\/[^;]+);/.exec(
    (error as { digest?: string }).digest ?? "",
  )?.[1];
  if (!target) throw error;
  return target;
}

let userId: string;
let ids: {
  customer: string;
  squareBox: string;
  pouch: string;
  latkan: string;
  gold: string;
  sticker: string;
  boxFirstStage: string;
};

beforeEach(async () => {
  ({ userId } = await signInTestUser());
  await seedSampleData(db, userId);
  const id = async <T extends { id: string }>(rows: Promise<T[]>) =>
    (await rows)[0]?.id ?? "";
  const product = (sku: string) =>
    id(
      db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.sku, sku)),
    );
  const option = (name: string) =>
    id(
      db
        .select({ id: customisationOptions.id })
        .from(customisationOptions)
        .where(eq(customisationOptions.name, name)),
    );
  const latkan = await option("Latkan");
  ids = {
    customer: await id(
      db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.mobile, "9810000001")),
    ),
    squareBox: await product("BOX-SQ-RED-01"),
    pouch: await product("POUCH-EMR-01"),
    latkan,
    gold: await id(
      db
        .select({ id: customisationChoices.id })
        .from(customisationChoices)
        .where(eq(customisationChoices.name, "Gold")),
    ),
    sticker: await option("Sticker"),
    boxFirstStage: await id(
      db
        .select({ id: productionStages.id })
        .from(productionStages)
        .where(eq(productionStages.name, "Not started"))
        .orderBy(productionStages.position),
    ),
  };
});

const boxItem = (overrides: Partial<OrderItemInput> = {}): OrderItemInput => ({
  productId: ids.squareBox,
  quantity: "2",
  unitPrice: "1,200",
  notes: "Lining in gold",
  customisations: [
    { optionId: ids.latkan, choiceId: ids.gold, text: null },
    { optionId: ids.sticker, choiceId: null, text: " Happy Birthday " },
  ],
  ...overrides,
});

const order = (overrides: Partial<OrderInput> = {}): OrderInput => ({
  customerId: ids.customer,
  orderDate: "2026-11-14",
  promisedDate: "2026-11-25",
  priority: "urgent",
  channel: "instagram",
  line1: "12, Rose Apartments",
  line2: "MG Road",
  landmark: "",
  city: "Jaipur",
  state: "Rajasthan",
  pin: "302001",
  discountType: "percent",
  discountValue: "10",
  shippingCharged: "80",
  notes: "",
  items: [
    boxItem(),
    {
      productId: ids.pouch,
      quantity: "1",
      unitPrice: "350",
      notes: "",
      customisations: [],
    },
  ],
  ...overrides,
});

async function create(overrides: Partial<OrderInput> = {}) {
  const target = await redirectTarget(createOrder(order(overrides)));
  const id = /^\/orders\/([0-9a-f-]{36})$/.exec(target)?.[1];
  if (!id) throw new Error(`Unexpected redirect ${target}`);
  return id;
}

describe("creating an order", () => {
  it("saves it with a code, snapshots, first stages, address and a history row", async () => {
    const id = await create();
    const saved = await getOrder(id);
    expect(saved).toMatchObject({
      code: "HMU-2611-0001",
      status: "in_production",
      priority: "urgent",
      channel: "instagram",
      orderDate: "2026-11-14",
      promisedDate: "2026-11-25",
      discount: { type: "percent", bp: 1_000 },
      shippingCharged: 8_000,
      customer: { code: "C-0001", name: "Ananya Sharma" },
      address: {
        line1: "12, Rose Apartments",
        city: "Jaipur",
        pin: "302001",
        landmark: null,
      },
    });
    const [box, pouch] = saved?.items ?? [];
    expect(box).toMatchObject({
      productName: "Square Box – Red Floral",
      quantity: 2,
      unitPrice: 120_000,
      unitCost: 45_000, // from the product
      notes: "Lining in gold",
      stage: { name: "Not started" },
      finished: false,
      customisations: [
        {
          name: "Latkan",
          choiceName: "Gold",
          text: null,
          price: 5_000,
          cost: 1_500,
        },
        {
          name: "Sticker",
          choiceName: null,
          text: "Happy Birthday",
          price: 3_000,
          cost: 500,
        },
      ],
    });
    expect(pouch).toMatchObject({ unitPrice: 35_000, customisations: [] });
    // (1200 + 50 + 30) × 2 + 350 = 2910; 10% off = 291; + 80 shipping
    expect(saved?.totals).toMatchObject({
      subtotal: 291_000,
      customisations: 16_000,
      discount: 29_100,
      total: 291_000 - 29_100 + 8_000,
    });
    expect(saved?.history).toMatchObject([
      { fromStatus: null, toStatus: "in_production" },
    ]);
  });

  it("keeps its prices when the catalogue changes later", async () => {
    const id = await create();
    const before = (await getOrder(id))?.totals.total;
    await db
      .update(products)
      .set({ price: 999_900, cost: 1 })
      .where(eq(products.id, ids.squareBox));
    await db
      .update(customisationOptions)
      .set({ extraPrice: 77_700 })
      .where(eq(customisationOptions.id, ids.latkan));
    expect((await getOrder(id))?.totals.total).toBe(before);
  });

  it("gives simultaneous orders different codes in the order date's month", async () => {
    const results = await Promise.allSettled([
      createOrder(order()),
      createOrder(order()),
      createOrder(
        order({ orderDate: "2026-12-01", promisedDate: "2026-12-05" }),
      ),
    ]);
    expect(results.every((r) => r.status === "rejected")).toBe(true); // all redirected
    const codes = (await db.select({ code: orders.code }).from(orders))
      .map((o) => o.code)
      .sort();
    expect(codes).toEqual(["HMU-2611-0001", "HMU-2611-0002", "HMU-2612-0001"]);
  });

  it("refuses customisations the product doesn't offer, or without their value", async () => {
    // The pouch only offers Sticker.
    expect(
      await createOrder(
        order({
          items: [
            {
              productId: ids.pouch,
              quantity: "1",
              unitPrice: "350",
              notes: "",
              customisations: [
                { optionId: ids.latkan, choiceId: ids.gold, text: null },
              ],
            },
          ],
        }),
      ),
    ).toMatchObject({
      ok: false,
      fieldErrors: { "items.0.customisations": expect.any(Array) },
    });
    expect(
      await createOrder(
        order({
          items: [
            boxItem({
              customisations: [
                { optionId: ids.latkan, choiceId: null, text: null },
              ],
            }),
          ],
        }),
      ),
    ).toMatchObject({
      ok: false,
      fieldErrors: { "items.0.customisations": ["Choose a latkan option."] },
    });
    expect(
      await createOrder(
        order({
          items: [
            boxItem({
              customisations: [
                { optionId: ids.sticker, choiceId: null, text: "x".repeat(31) },
              ],
            }),
          ],
        }),
      ),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        "items.0.customisations": [
          "Sticker text can be at most 30 characters.",
        ],
      },
    });
    expect(await db.$count(orders)).toBe(0);
  });

  it("refuses archived products, a flat discount above the items, and bad dates", async () => {
    await db
      .update(products)
      .set({ archivedAt: new Date() })
      .where(eq(products.id, ids.pouch));
    expect(await createOrder(order())).toMatchObject({
      ok: false,
      fieldErrors: { "items.1.productId": expect.any(Array) },
    });
    expect(
      await createOrder(
        order({
          items: [boxItem({ customisations: [] })],
          discountType: "flat",
          discountValue: "5000",
        }),
      ),
    ).toMatchObject({
      ok: false,
      fieldErrors: { discountValue: expect.any(Array) },
    });
    expect(
      await createOrder(order({ promisedDate: "2026-11-01" })),
    ).toMatchObject({
      ok: false,
      fieldErrors: { promisedDate: ["Can't be before the order date"] },
    });
    expect(await createOrder(order({ items: [] }))).toMatchObject({
      ok: false,
      fieldErrors: { items: ["Add at least one item"] },
    });
    expect(await db.$count(orderItems)).toBe(0);
    expect(await db.$count(orderItemCustomisations)).toBe(0);
    expect(await db.$count(statusHistory)).toBe(0);
  });

  it("needs a signed-in user", async () => {
    signOutTestUser();
    await expect(createOrder(order())).rejects.toMatchObject({
      digest: expect.stringContaining("/login"),
    });
  });
});

describe("the orders list", () => {
  it("lists a customer's orders newest first, with totals", async () => {
    await create();
    await create({
      orderDate: "2026-11-20",
      promisedDate: "2026-11-30",
      discountType: "none",
      discountValue: "",
    });
    const { orders: all } = await getCustomerOrders(ids.customer);
    expect(all.map((o) => o.code)).toEqual(["HMU-2611-0002", "HMU-2611-0001"]);
    expect(all[0]).toMatchObject({
      customerName: "Ananya Sharma",
      total: 291_000 + 8_000,
    });
  });
});

describe("the order form's customer picker", () => {
  it("finds, loads and adds customers", async () => {
    const found = await findCustomers({ query: "ana" });
    expect(found.ok && found.data.map((c) => c.name)).toEqual([
      "Ananya Sharma",
    ]);
    const loaded = await getCustomerForPicker({ id: ids.customer });
    expect(loaded.ok && loaded.data.addresses[0]).toMatchObject({
      isDefault: true,
      city: "Jaipur",
    });
    const added = await createCustomerInline({
      mobile: "9845012345",
      instagramHandle: "",
      firstName: "Meera",
      lastName: "",
      source: "instagram",
      altMobile: "",
      email: "",
      notes: "",
      line1: "4B",
      line2: "",
      landmark: "",
      city: "Bengaluru",
      state: "Karnataka",
      pin: "560001",
    });
    expect(added).toMatchObject({
      ok: true,
      data: {
        code: "C-0004",
        name: "Meera",
        addresses: [{ city: "Bengaluru", isDefault: true }],
      },
    });
  });
});

describe("moving an order along", () => {
  const status = (
    orderId: string,
    to: Parameters<typeof changeStatus>[0]["to"],
    extra = {},
  ) =>
    changeStatus({
      orderId,
      to,
      note: "",
      deliveredDate: "",
      cancelReason: "",
      refundOwed: false,
      ...extra,
    });

  async function finishAll(orderId: string) {
    const items = (await getOrder(orderId))?.items ?? [];
    return changeItemStages({
      orderId,
      items: items.map((i) => ({
        itemId: i.id,
        stageId: i.stages.at(-1)?.id ?? "",
      })),
    });
  }

  it("advances items, then readies, delivers and records each step", async () => {
    const id = await create();
    expect(await status(id, "ready_for_pickup")).toEqual({
      ok: false,
      error: "Finish every item first (0 of 2 are at their last stage).",
    });
    expect(await finishAll(id)).toEqual({ ok: true, data: undefined });
    expect(await status(id, "ready_for_pickup")).toEqual({
      ok: true,
      data: undefined,
    });
    expect(
      await status(id, "delivered", { deliveredDate: "2026-11-14" }),
    ).toEqual({
      ok: true,
      data: undefined,
    });
    const saved = await getOrder(id);
    expect(saved).toMatchObject({
      status: "delivered",
      deliveredDate: "2026-11-14",
    });
    expect(saved?.items.every((i) => i.finished)).toBe(true);
    // Newest first: delivered, ready, two stage moves, created.
    expect(saved?.history.map((h) => h.toStatus ?? h.toStage)).toEqual([
      "delivered",
      "ready_for_pickup",
      expect.any(String),
      expect.any(String),
      "in_production",
    ]);
    expect(saved?.history[0]?.by).toBe("asha"); // who did it
  });

  it("refuses a delivered date in the future, and stage changes once ready", async () => {
    const id = await create();
    await finishAll(id);
    expect(
      await status(id, "delivered", { deliveredDate: "2999-01-01" }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { deliveredDate: ["Can't be after today"] },
    });
    await status(id, "ready_for_pickup");
    const item = (await getOrder(id))?.items[0];
    expect(
      await changeItemStages({
        orderId: id,
        items: [{ itemId: item?.id ?? "", stageId: item?.stages[0]?.id ?? "" }],
      }),
    ).toMatchObject({
      ok: false,
      error: expect.stringMatching(/Move it back/),
    });
  });

  it("asks why when cancelling", async () => {
    const id = await create();
    expect(await status(id, "cancelled")).toMatchObject({
      ok: false,
      fieldErrors: { cancelReason: ["Say why the order is cancelled"] },
    });
    expect(
      await status(id, "cancelled", {
        cancelReason: "Wrong colour",
        refundOwed: true,
      }),
    ).toEqual({ ok: true, data: undefined });
    expect(await getOrder(id)).toMatchObject({
      status: "cancelled",
      cancelReason: "Wrong colour",
      refundOwed: true,
    });
  });
});

describe("editing an order", () => {
  async function edit(id: string, change: (input: OrderInput) => OrderInput) {
    const saved = await getOrder(id);
    if (!saved) throw new Error("no order");
    return updateOrder({ ...change(orderToInput(saved)), orderId: id });
  }

  it("keeps saved prices, costs and customisations; new ones take today's", async () => {
    const id = await create();
    // The catalogue changes after the order was placed.
    await db
      .update(products)
      .set({ price: 999_900, cost: 99_900 })
      .where(eq(products.id, ids.squareBox));
    await db.update(customisationOptions).set({ extraPrice: 77_700 });
    await redirectTarget(
      edit(id, (input) => ({
        ...input,
        items: input.items.map((item, i) =>
          i === 0
            ? {
                ...item,
                quantity: "3",
                // Latkan unchanged; sticker text changed → priced today.
                customisations: item.customisations.map((c) =>
                  c.optionId === ids.sticker
                    ? { ...c, text: "Shubh Vivah" }
                    : c,
                ),
              }
            : item,
        ),
      })),
    );
    const box = (await getOrder(id))?.items[0];
    expect(box).toMatchObject({
      quantity: 3,
      unitPrice: 120_000,
      unitCost: 45_000, // not today's 99,900
      customisations: [
        { name: "Latkan", choiceName: "Gold", price: 5_000 }, // kept
        { name: "Sticker", text: "Shubh Vivah", price: 77_700 }, // changed: today's
      ],
    });
  });

  it("adds and removes items; history of a removed item stays with the order", async () => {
    const id = await create();
    const pouch = (await getOrder(id))?.items[1];
    await changeItemStages({
      orderId: id,
      items: [{ itemId: pouch?.id ?? "", stageId: pouch?.stages[1]?.id ?? "" }],
    });
    await redirectTarget(
      edit(id, (input) => ({
        ...input,
        items: [
          input.items[0] as OrderItemInput,
          {
            productId: ids.squareBox,
            quantity: "1",
            unitPrice: "999",
            notes: "",
            customisations: [],
          },
        ],
      })),
    );
    const saved = await getOrder(id);
    expect(
      saved?.items.map((i) => [i.productName, i.unitPrice, i.stage.name]),
    ).toEqual([
      ["Square Box – Red Floral", 120_000, "Not started"],
      ["Square Box – Red Floral", 99_900, "Not started"],
    ]);
    expect(saved?.history.find((h) => h.toStage)).toMatchObject({
      itemName: null, // the pouch is gone, its stage move is still in the history
      toStage: "Stitched",
    });
  });

  it("only adds items while the order is in production or on hold", async () => {
    const id = await create({ items: [boxItem({ customisations: [] })] });
    const item = (await getOrder(id))?.items[0];
    await changeItemStages({
      orderId: id,
      items: [
        { itemId: item?.id ?? "", stageId: item?.stages.at(-1)?.id ?? "" },
      ],
    });
    await changeStatus({
      orderId: id,
      to: "ready_for_pickup",
      note: "",
      deliveredDate: "",
      cancelReason: "",
      refundOwed: false,
    });
    expect(
      await edit(id, (input) => ({
        ...input,
        items: [...input.items, boxItem({ customisations: [] })],
      })),
    ).toMatchObject({ ok: false, fieldErrors: { items: expect.any(Array) } });
    // Other edits are fine.
    await redirectTarget(
      edit(id, (input) => ({ ...input, priority: "normal" })),
    );
    expect((await getOrder(id))?.priority).toBe("normal");
  });

  it("keeps a customisation Settings has since retired, but won't add it anew", async () => {
    const id = await create();
    await db
      .update(customisationOptions)
      .set({ active: false })
      .where(eq(customisationOptions.id, ids.latkan));
    await redirectTarget(
      edit(id, (input) => ({ ...input, notes: "Gift wrap" })),
    );
    expect(
      (await getOrder(id))?.items[0]?.customisations.map((c) => c.name),
    ).toEqual(["Latkan", "Sticker"]);
    expect(
      await edit(id, (input) => ({
        ...input,
        items: [...input.items, boxItem()],
      })),
    ).toMatchObject({
      ok: false,
      fieldErrors: { "items.2.customisations": expect.any(Array) },
    });
  });

  it("refuses items that aren't this order's", async () => {
    const id = await create();
    const other = await create();
    const foreign = (await getOrder(other))?.items[0]?.id;
    expect(
      await edit(id, (input) => ({
        ...input,
        items: [{ ...(input.items[0] as OrderItemInput), id: foreign }],
      })),
    ).toMatchObject({
      ok: false,
      error: "This order changed meanwhile. Reload the page.",
    });
  });
});

describe("duplicating an order", () => {
  it("copies customer, address and items at today's prices, skipping what's gone", async () => {
    const id = await create();
    await db
      .update(products)
      .set({ price: 130_000 })
      .where(eq(products.id, ids.squareBox));
    await db
      .update(products)
      .set({ archivedAt: new Date() })
      .where(eq(products.id, ids.pouch));
    const original = await getOrder(id);
    if (!original) throw new Error("no order");
    const { input, skipped } = duplicateToInput(
      original,
      await getOrderCatalogue(),
      "2026-12-01",
    );
    expect(skipped).toEqual(["Potli Pouch – Emerald"]);
    expect(input).toMatchObject({
      customerId: ids.customer,
      city: "Jaipur",
      orderDate: "2026-12-01",
      promisedDate: "",
      discountType: "none",
      items: [{ productId: ids.squareBox, quantity: "2", unitPrice: "1300" }],
    });
    expect(input.items[0]?.customisations).toHaveLength(2);
    const copy = await redirectTarget(
      createOrder({ ...input, promisedDate: "2026-12-10" }),
    );
    expect(copy).toMatch(/^\/orders\//);
    expect(
      (await getCustomerOrders(ids.customer)).orders.map((o) => o.code),
    ).toContain("HMU-2612-0001");
  });
});

describe("a customer's orders", () => {
  it("lists them newest first with order count, delivered spend and last order", async () => {
    const delivered = await create({
      orderDate: "2026-11-01",
      promisedDate: "2026-11-05",
    });
    const items = (await getOrder(delivered))?.items ?? [];
    await changeItemStages({
      orderId: delivered,
      items: items.map((i) => ({
        itemId: i.id,
        stageId: i.stages.at(-1)?.id ?? "",
      })),
    });
    const change = {
      note: "",
      deliveredDate: "2026-11-06",
      cancelReason: "",
      refundOwed: false,
    };
    await changeStatus({ ...change, orderId: delivered, to: "delivered" });
    await create({ orderDate: "2026-11-10", promisedDate: "2026-11-20" }); // open
    const cancelled = await create({
      orderDate: "2026-11-12",
      promisedDate: "2026-11-20",
    });
    await changeStatus({
      ...change,
      orderId: cancelled,
      to: "cancelled",
      cancelReason: "Duplicate",
    });

    const { orders: list, stats } = await getCustomerOrders(ids.customer);
    expect(list.map((o) => [o.orderDate, o.status])).toEqual([
      ["2026-11-12", "cancelled"],
      ["2026-11-10", "in_production"],
      ["2026-11-01", "delivered"],
    ]);
    const deliveredTotal = (await getOrder(delivered))?.totals.total ?? 0;
    const openTotal = list[1]?.total ?? 0;
    expect(stats).toEqual({
      orders: 2,
      open: 1,
      lifetimeSpend: deliveredTotal,
      lastOrderDate: "2026-11-10",
      // Nothing paid: the delivered and open orders owe their totals; cancelled owes 0.
      balanceDue: deliveredTotal + openTotal,
      refundDue: 0,
    });
    // Another customer's orders aren't included.
    const rohit = await db
      .select({ id: customers.id })
      .from(customers)
      .where(eq(customers.mobile, "9820000002"));
    expect((await getCustomerOrders(rohit[0]?.id ?? "")).orders).toEqual([]);
  });
});

describe("the order dashboard", () => {
  const TODAY = "2026-11-15";
  const dashboard = (filters: Partial<DashboardFilters> = {}) =>
    getDashboardOrders({ ...DEFAULT_FILTERS, ...filters }, TODAY);
  const codes = async (filters: Partial<DashboardFilters> = {}) =>
    (await dashboard(filters)).map((o) => o.code);
  const pouchOnly = (): OrderItemInput => ({
    productId: ids.pouch,
    quantity: "1",
    unitPrice: "350",
    notes: "",
    customisations: [],
  });
  const fatima = async () =>
    (
      await db
        .select({ id: customers.id })
        .from(customers)
        .where(eq(customers.mobile, "9830000003"))
    )[0]?.id ?? "";

  it("hides delivered and cancelled by default, soonest promised first", async () => {
    const later = await create({ promisedDate: "2026-11-25" }); // 0001
    await create({ promisedDate: "2026-11-20" }); // 0002
    const cancelled = await create({ promisedDate: "2026-11-18" }); // 0003
    await changeStatus({
      orderId: cancelled,
      to: "cancelled",
      note: "",
      deliveredDate: "",
      cancelReason: "Changed their mind",
      refundOwed: false,
    });
    await changeStatus({
      orderId: later,
      to: "on_hold",
      note: "",
      deliveredDate: "",
      cancelReason: "",
      refundOwed: false,
    });
    expect(await codes()).toEqual(["HMU-2611-0002", "HMU-2611-0001"]);
    expect(
      await codes({
        statuses: ["in_production", "on_hold", "cancelled", "delivered"],
      }),
    ).toEqual(["HMU-2611-0002", "HMU-2611-0001", "HMU-2611-0003"]);
    expect(await codes({ statuses: ["on_hold"] })).toEqual(["HMU-2611-0001"]);
  });

  it("shows what the card needs", async () => {
    const id = await create();
    const [card] = await dashboard();
    const detail = await getOrder(id);
    expect(card).toMatchObject({
      id,
      code: "HMU-2611-0001",
      status: "in_production",
      priority: "urgent",
      promisedDate: "2026-11-25",
      total: detail?.totals.total,
      customer: {
        id: ids.customer,
        name: "Ananya Sharma",
        mobile: "9810000001",
        instagramHandle: "ananya.creates",
      },
      hasShipment: false,
      hasAwb: false,
    });
    expect(card?.items).toMatchObject([
      {
        productId: ids.squareBox,
        productName: "Square Box – Red Floral",
        colourName: "Red",
        quantity: 2,
        stage: { name: "Not started" },
        finished: false,
      },
      { productId: ids.pouch, colourName: "Emerald", quantity: 1 },
    ]);
    expect(card?.items[0]?.stages.length).toBeGreaterThan(1);
    expect(card?.items.map((i) => i.categoryId)).toEqual(
      detail?.items.map((i) => i.categoryId),
    );
  });

  it("searches by code, name, mobile and Instagram handle", async () => {
    await create(); // 0001, Ananya
    await create({ customerId: await fatima() }); // 0002
    expect(await codes({ q: "0002" })).toEqual(["HMU-2611-0002"]);
    expect(await codes({ q: "ananya sharma" })).toEqual(["HMU-2611-0001"]);
    expect(await codes({ q: "+91 98300 00003" })).toEqual(["HMU-2611-0002"]);
    expect(await codes({ q: "@Fatima_G" })).toEqual(["HMU-2611-0002"]);
    expect(await codes({ q: "https://instagram.com/ananya.creates/" })).toEqual(
      ["HMU-2611-0001"],
    );
    expect(await codes({ q: "nobody" })).toEqual([]);
    // Part of an order code doesn't match mobiles (9810000001 contains "0001").
    expect(await codes({ q: "0001" })).toEqual(["HMU-2611-0001"]);
  });

  it("searches every status unless the status chips were changed", async () => {
    const cancelled = await create();
    await changeStatus({
      orderId: cancelled,
      to: "cancelled",
      note: "",
      deliveredDate: "",
      cancelReason: "Changed their mind",
      refundOwed: false,
    });
    expect(await codes()).toEqual([]);
    expect(await codes({ q: "2611-0001" })).toEqual(["HMU-2611-0001"]);
    expect(
      await codes({ q: "2611-0001", statuses: ["in_production"] }),
    ).toEqual([]);
  });

  it("puts open orders before closed ones, closed most recent first", async () => {
    const old = await create({
      orderDate: "2026-11-01",
      promisedDate: "2026-11-02",
    }); // 0001
    const recent = await create({
      orderDate: "2026-11-01",
      promisedDate: "2026-11-09",
    }); // 0002
    await create({ orderDate: "2026-11-01", promisedDate: "2026-11-30" }); // 0003, open
    for (const orderId of [old, recent]) {
      await changeStatus({
        orderId,
        to: "cancelled",
        note: "",
        deliveredDate: "",
        cancelReason: "Test",
        refundOwed: false,
      });
    }
    expect(await codes({ statuses: ["in_production", "cancelled"] })).toEqual([
      "HMU-2611-0003",
      "HMU-2611-0002",
      "HMU-2611-0001",
    ]);
  });

  it("filters by customer, product, category, colour and dates", async () => {
    const both = await create({
      orderDate: "2026-11-01",
      promisedDate: "2026-11-05",
    }); // 0001: box + pouch, overdue
    await create({
      customerId: await fatima(),
      orderDate: "2026-11-10",
      promisedDate: "2026-11-30",
      items: [pouchOnly()],
    }); // 0002: pouch only
    const boxCategory = (await getOrder(both))?.items[0]?.categoryId;
    const [red] = await db
      .select({ id: listItems.id })
      .from(listItems)
      .where(eq(listItems.name, "Red"));

    expect(await codes({ customerId: ids.customer })).toEqual([
      "HMU-2611-0001",
    ]);
    expect(await codes({ productId: ids.pouch })).toEqual([
      "HMU-2611-0001",
      "HMU-2611-0002",
    ]);
    expect(await codes({ productId: ids.squareBox })).toEqual([
      "HMU-2611-0001",
    ]);
    expect(await codes({ categoryId: boxCategory })).toEqual(["HMU-2611-0001"]);
    expect(await codes({ colourId: red?.id })).toEqual(["HMU-2611-0001"]);
    expect(
      await codes({ orderFrom: "2026-11-02", orderTo: "2026-11-10" }),
    ).toEqual(["HMU-2611-0002"]);
    expect(
      await codes({ promisedFrom: "2026-11-01", promisedTo: "2026-11-05" }),
    ).toEqual(["HMU-2611-0001"]);
    expect(await codes({ overdue: true })).toEqual(["HMU-2611-0001"]);
  });

  it("offers filter choices only for what orders use", async () => {
    await create({ items: [pouchOnly()] });
    const choices = await getDashboardFilterChoices();
    expect(choices.customers).toEqual([
      { id: ids.customer, name: "Ananya Sharma" },
    ]);
    expect(choices.products).toEqual([
      { id: ids.pouch, name: expect.any(String) },
    ]);
    expect(choices.categories).toHaveLength(1);
    expect(choices.colours.map((c) => c.name)).toEqual(["Emerald"]);
  });

  it("shows payments and the current shipment; finds by AWB, partner and payment", async () => {
    const shipped = await create(); // 0001
    await create(); // 0002, unpaid
    const [delhivery] = await db
      .select({ id: deliveryPartners.id })
      .from(deliveryPartners)
      .where(eq(deliveryPartners.name, "Delhivery"));
    const shipment = {
      orderId: shipped,
      bookedVia: "direct" as const,
      aggregatorId: "",
      deliveryPartnerId: delhivery?.id ?? "",
      shippingCost: "90",
      weight: "",
      length: "",
      width: "",
      height: "",
      dispatchDate: "",
    };
    await addShipment({ ...shipment, awb: "OLD12345" });
    await addShipment({ ...shipment, awb: "NEW67890" });
    await addPayment({
      orderId: shipped,
      amount: "500",
      paidOn: "2026-11-14",
      mode: "upi",
      type: "advance",
      reference: "",
    });

    const [card] = await dashboard({ q: "0001" });
    expect(card).toMatchObject({
      paid: 50_000,
      hasShipment: true,
      hasAwb: true,
      shipment: {
        partnerName: "Delhivery",
        awb: "NEW67890",
        trackingUrl: "https://www.delhivery.com/track/package/NEW67890",
      },
    });
    expect((await dashboard({ q: "0002" }))[0]?.shipment).toBeNull();

    expect(await codes({ q: "old 12345" })).toEqual(["HMU-2611-0001"]);
    expect(await codes({ q: "1234" })).toEqual([]); // too short to search AWBs
    expect(await codes({ partnerId: delhivery?.id })).toEqual([
      "HMU-2611-0001",
    ]);
    expect(await codes({ payment: "partly_paid" })).toEqual(["HMU-2611-0001"]);
    expect(await codes({ payment: "unpaid" })).toEqual(["HMU-2611-0002"]);
    expect(await codes({ payment: "paid" })).toEqual([]);
    expect((await getDashboardFilterChoices()).partners).toEqual([
      { id: delhivery?.id, name: "Delhivery" },
    ]);
  });

  it("filters by payment in the database, past the card limit", async () => {
    const paid = await create({ promisedDate: "2026-11-30" }); // 0001
    const total = (await getOrder(paid))?.totals.total ?? 0;
    await addPayment({
      orderId: paid,
      amount: paiseToInput(total),
      paidOn: "2026-11-14",
      mode: "upi",
      type: "advance",
      reference: "",
    });
    // 210 unpaid open orders promised sooner, so they'd fill the first 200 cards.
    const [template] = await db
      .select()
      .from(orders)
      .where(eq(orders.id, paid));
    if (!template) throw new Error("setup");
    const { id: _id, code: _code, ...row } = template;
    await db.insert(orders).values(
      Array.from({ length: 210 }, (_, n) => ({
        ...row,
        code: `HMU-2611-${String(n + 2).padStart(4, "0")}`,
        promisedDate: "2026-11-20",
      })),
    );
    expect(await codes({ payment: "paid" })).toEqual(["HMU-2611-0001"]);
    expect(await codes({ payment: "unpaid" })).toHaveLength(200);
    const [card] = await dashboard({ payment: "paid" });
    expect(card).toMatchObject({ total, paid: total });
  });

  it("needs a signed-in user", async () => {
    await signOutTestUser();
    await expect(dashboard()).rejects.toThrow();
    await expect(getDashboardFilterChoices()).rejects.toThrow();
  });
});

describe("customisation photos", () => {
  // Tables are wiped between tests, stored files aren't: delete what the test stored.
  const storedKeys = new Set<string>();
  afterEach(async () => {
    const rows = await db
      .select({ key: orderCustomisationPhotos.storageKey })
      .from(orderCustomisationPhotos);
    for (const r of rows) storedKeys.add(r.key);
    await Promise.all([...storedKeys].map((k) => getStorage().delete(k)));
    storedKeys.clear();
  });

  /** A file whose first bytes say JPEG (the server reads the type, not the name). */
  const jpeg = (label: string) =>
    new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), label], "x.jpg", {
      type: "image/jpeg",
    });

  async function edit(id: string, change: (input: OrderInput) => OrderInput) {
    const saved = await getOrder(id);
    if (!saved) throw new Error("no order");
    return updateOrder({ ...change(orderToInput(saved)), orderId: id });
  }

  /** The order's Sticker customisation on its first item. */
  async function sticker(orderId: string) {
    const c = (await getOrder(orderId))?.items[0]?.customisations.find(
      (x) => x.optionId === ids.sticker,
    );
    if (!c) throw new Error("no sticker");
    return c;
  }

  async function keysOf(customisationId: string) {
    const rows = await db
      .select({ key: orderCustomisationPhotos.storageKey })
      .from(orderCustomisationPhotos)
      .where(eq(orderCustomisationPhotos.customisationId, customisationId))
      .orderBy(orderCustomisationPhotos.position);
    for (const r of rows) storedKeys.add(r.key);
    return rows.map((r) => r.key);
  }

  const exists = (key: string) => getStorage().exists(key);

  it("adds up to 3 photos to a customisation, served through the app", async () => {
    const id = await create();
    const { id: customisationId } = await sticker(id);
    for (const label of ["a", "b", "c"]) {
      expect(
        await uploadCustomisationPhoto({ customisationId, photo: jpeg(label) }),
      ).toMatchObject({ ok: true });
    }
    expect(
      await uploadCustomisationPhoto({ customisationId, photo: jpeg("d") }),
    ).toEqual({
      ok: false,
      error: "A customisation can have 3 photos. Delete one first.",
    });
    const keys = await keysOf(customisationId);
    expect(keys).toHaveLength(3);
    // The refused fourth upload left no file behind: only these three are stored.
    expect(keys.every((k) => k.startsWith(`orders/${id}/`))).toBe(true);
    for (const k of keys) expect(await exists(k)).toBe(true);

    const { photos } = await sticker(id);
    expect(photos.map((p) => p.url)).toEqual(
      photos.map((p) => `/api/order-photos/${p.id}`),
    );
  });

  it("refuses files that aren't JPEG, PNG or WebP, and unknown customisations", async () => {
    const id = await create();
    const { id: customisationId } = await sticker(id);
    const svg = new File(["<svg onload=alert(1)>"], "photo.jpg", {
      type: "image/jpeg",
    });
    expect(
      await uploadCustomisationPhoto({ customisationId, photo: svg }),
    ).toMatchObject({ ok: false, fieldErrors: { photo: expect.any(Array) } });
    expect(
      await uploadCustomisationPhoto({
        customisationId: crypto.randomUUID(),
        photo: jpeg("x"),
      }),
    ).toMatchObject({ ok: false });
    expect(await db.select().from(orderCustomisationPhotos)).toEqual([]);
  });

  it("keeps photos when the order is edited, including the customisation's text", async () => {
    const id = await create();
    const before = await sticker(id);
    await uploadCustomisationPhoto({
      customisationId: before.id,
      photo: jpeg("design"),
    });
    const [key] = await keysOf(before.id);
    const [photo] = (await sticker(id)).photos;

    await redirectTarget(
      edit(id, (input) => ({
        ...input,
        items: input.items.map((item, i) =>
          i === 0
            ? {
                ...item,
                quantity: "5",
                customisations: item.customisations.map((c) =>
                  c.optionId === ids.sticker
                    ? { ...c, text: "Shubh Vivah" }
                    : c,
                ),
              }
            : item,
        ),
      })),
    );
    const after = await sticker(id);
    expect(after).toMatchObject({
      id: before.id, // same row, updated in place
      text: "Shubh Vivah",
      photos: [{ id: photo?.id }],
    });
    expect(await exists(key ?? "")).toBe(true);
  });

  it("deletes photos and their files when the option or the item is removed", async () => {
    const id = await create();
    const first = await sticker(id);
    await uploadCustomisationPhoto({
      customisationId: first.id,
      photo: jpeg("one"),
    });
    const [firstKey] = await keysOf(first.id);

    // Untick the Sticker on the first item.
    await redirectTarget(
      edit(id, (input) => ({
        ...input,
        items: input.items.map((item, i) =>
          i === 0
            ? {
                ...item,
                customisations: item.customisations.filter(
                  (c) => c.optionId !== ids.sticker,
                ),
              }
            : item,
        ),
      })),
    );
    expect(await db.select().from(orderCustomisationPhotos)).toEqual([]);
    expect(await exists(firstKey ?? "")).toBe(false);

    // Tick it again, add a photo, then remove the whole item.
    await redirectTarget(
      edit(id, (input) => ({
        ...input,
        items: input.items.map((item, i) =>
          i === 0
            ? {
                ...item,
                customisations: [
                  ...item.customisations,
                  { optionId: ids.sticker, choiceId: null, text: "Again" },
                ],
              }
            : item,
        ),
      })),
    );
    const again = await sticker(id);
    await uploadCustomisationPhoto({
      customisationId: again.id,
      photo: jpeg("two"),
    });
    const [secondKey] = await keysOf(again.id);
    await redirectTarget(
      edit(id, (input) => ({ ...input, items: input.items.slice(1) })),
    );
    expect(await db.select().from(orderCustomisationPhotos)).toEqual([]);
    expect(await exists(secondKey ?? "")).toBe(false);
  });

  it("deletes one photo and closes up the rest", async () => {
    const id = await create();
    const { id: customisationId } = await sticker(id);
    for (const label of ["a", "b", "c"]) {
      await uploadCustomisationPhoto({ customisationId, photo: jpeg(label) });
    }
    const [a, b, c] = await keysOf(customisationId);
    const photos = (await sticker(id)).photos;
    expect(
      await deleteCustomisationPhoto({ id: photos[1]?.id ?? "" }),
    ).toMatchObject({ ok: true });
    expect(await keysOf(customisationId)).toEqual([a, c]);
    expect(
      (
        await db
          .select({ position: orderCustomisationPhotos.position })
          .from(orderCustomisationPhotos)
          .orderBy(orderCustomisationPhotos.position)
      ).map((r) => r.position),
    ).toEqual([0, 1]);
    expect(await exists(b ?? "")).toBe(false);
    // Already gone: says so.
    expect(
      await deleteCustomisationPhoto({ id: photos[1]?.id ?? "" }),
    ).toMatchObject({ ok: false });
  });

  it("isn't copied when the order is duplicated", async () => {
    const id = await create();
    await uploadCustomisationPhoto({
      customisationId: (await sticker(id)).id,
      photo: jpeg("design"),
    });
    const original = await getOrder(id);
    if (!original) throw new Error("no order");
    const { input } = duplicateToInput(
      original,
      await getOrderCatalogue(),
      "2026-12-01",
    );
    const target = await redirectTarget(
      createOrder({ ...input, promisedDate: "2026-12-10" }),
    );
    const copyId = /^\/orders\/(.+)$/.exec(target)?.[1] ?? "";
    const copy = await sticker(copyId);
    expect(copy.text).toBe("Happy Birthday");
    expect(copy.photos).toEqual([]);
  });

  it("needs a signed-in user", async () => {
    const id = await create();
    const { id: customisationId } = await sticker(id);
    signOutTestUser();
    await expect(
      uploadCustomisationPhoto({ customisationId, photo: jpeg("x") }),
    ).rejects.toThrow();
    await expect(
      deleteCustomisationPhoto({ id: crypto.randomUUID() }),
    ).rejects.toThrow();
  });
});
