import { describe, expect, it } from "vitest";
import {
  dashboardUrl,
  DEFAULT_FILTERS,
  DEFAULT_STATUSES,
  groupOrders,
  itemLabel,
  parseDashboardFilters,
  productionSummary,
  quickAction,
  offersPayment,
  paymentLabel,
  relativeDue,
  statusesToShow,
  type DashboardItem,
  type DashboardOrder,
} from "./dashboard";
import { paymentSummary } from "@/features/payments/balance";
import { ORDER_STATUSES } from "./lifecycle";

const UUID = "0b9c6f5e-4f0a-4c1e-9a43-7d4d0d7f3a11";
const UUID2 = "1b9c6f5e-4f0a-4c1e-9a43-7d4d0d7f3a12";

const stages = [
  { id: "s1", name: "Not started", position: 0 },
  { id: "s2", name: "Outer fabric done", position: 1 },
  { id: "s3", name: "Finishing done", position: 2 },
];

function item(overrides: Partial<DashboardItem> = {}): DashboardItem {
  const stage = overrides.stage ?? stages[0]!;
  return {
    id: "i1",
    productId: "p1",
    productName: "Square Box",
    colourName: "Red",
    quantity: 1,
    thumbnailUrl: null,
    categoryId: "box",
    stages,
    finished: stage.id === "s3",
    ...overrides,
    stage,
  };
}

function order(overrides: Partial<DashboardOrder> = {}): DashboardOrder {
  return {
    id: "o1",
    code: "HMU-2611-0001",
    status: "in_production",
    priority: "normal",
    orderDate: "2026-11-01",
    promisedDate: "2026-11-20",
    total: 120000,
    customer: {
      id: "c1",
      name: "Ananya Rao",
      mobile: "9810000001",
      instagramHandle: "ananya",
    },
    items: [item()],
    hasShipment: false,
    hasAwb: false,
    paid: 0,
    shipment: null,
    ...overrides,
  };
}

describe("parseDashboardFilters / dashboardUrl", () => {
  it("defaults to hiding delivered and cancelled, with a short URL", () => {
    const filters = parseDashboardFilters({});
    expect(filters).toEqual(DEFAULT_FILTERS);
    expect(filters.statuses).not.toContain("delivered");
    expect(filters.statuses).not.toContain("cancelled");
    expect(filters.statuses).toContain("returned");
    expect(dashboardUrl(filters)).toBe("/orders");
  });

  it("round-trips every filter", () => {
    const url = dashboardUrl({
      q: "ananya",
      statuses: ["in_production", "on_hold"],
      customerId: UUID,
      productId: UUID2,
      categoryId: UUID,
      colourId: UUID2,
      partnerId: UUID,
      payment: "partly_paid",
      orderFrom: "2026-11-01",
      orderTo: "2026-11-30",
      promisedFrom: "2026-11-02",
      promisedTo: "2026-12-01",
      overdue: true,
      group: "customer",
      view: "board",
    });
    const params = Object.fromEntries(new URL(url, "http://x").searchParams);
    expect(dashboardUrl(parseDashboardFilters(params))).toBe(url);
    expect(params.status).toBe("in_production,on_hold");
  });

  it("writes 'all' for every status", () => {
    const url = dashboardUrl({
      ...DEFAULT_FILTERS,
      statuses: [...ORDER_STATUSES],
    });
    expect(url).toBe("/orders?status=all");
    expect(parseDashboardFilters({ status: "all" }).statuses).toEqual([
      ...ORDER_STATUSES,
    ]);
  });

  it("ignores junk", () => {
    const filters = parseDashboardFilters({
      status: "shipped,nope",
      customer: "not-a-uuid",
      orderFrom: "2026-02-30",
      group: "colour",
      view: "list",
      overdue: "yes",
      q: ["a", "b"],
    });
    expect(filters).toEqual(DEFAULT_FILTERS);
  });

  it("keeps statuses in lifecycle order and trims the search", () => {
    const filters = parseDashboardFilters({
      status: "on_hold,in_production",
      q: `  ${"x".repeat(150)} `,
    });
    expect(filters.statuses).toEqual(["in_production", "on_hold"]);
    expect(filters.q).toHaveLength(100);
  });

  it("DEFAULT_STATUSES is everything but delivered and cancelled", () => {
    expect(DEFAULT_STATUSES).toHaveLength(ORDER_STATUSES.length - 2);
  });
});

describe("statusesToShow", () => {
  it("searches every status while the chips are at their default", () => {
    expect(statusesToShow(DEFAULT_FILTERS)).toEqual(DEFAULT_FILTERS.statuses);
    expect(statusesToShow({ ...DEFAULT_FILTERS, q: "0042" })).toEqual([
      ...ORDER_STATUSES,
    ]);
    expect(
      statusesToShow({ ...DEFAULT_FILTERS, q: "0042", statuses: ["on_hold"] }),
    ).toEqual(["on_hold"]);
  });
});

describe("relativeDue", () => {
  it("counts calendar days", () => {
    expect(relativeDue("2026-11-15", "2026-11-15")).toBe("today");
    expect(relativeDue("2026-11-16", "2026-11-15")).toBe("tomorrow");
    expect(relativeDue("2026-11-18", "2026-11-15")).toBe("in 3 days");
    expect(relativeDue("2026-11-14", "2026-11-15")).toBe("1 day late");
    expect(relativeDue("2026-11-13", "2026-11-15")).toBe("2 days late");
  });

  it("crosses months and years", () => {
    expect(relativeDue("2027-01-01", "2026-12-31")).toBe("tomorrow");
    expect(relativeDue("2026-02-28", "2026-03-01")).toBe("1 day late");
  });
});

describe("itemLabel", () => {
  it("adds the colour unless the name has it", () => {
    expect(
      itemLabel({ productName: "Square Box", colourName: "Red", quantity: 2 }),
    ).toBe("2× Square Box – Red");
    expect(
      itemLabel({
        productName: "Square Box – Red",
        colourName: "red",
        quantity: 1,
      }),
    ).toBe("1× Square Box – Red");
    expect(
      itemLabel({ productName: "Tray", colourName: null, quantity: 3 }),
    ).toBe("3× Tray");
  });
});

describe("productionSummary", () => {
  it("shows the shared stage", () => {
    expect(productionSummary([item(), item({ id: "i2" })])).toBe("Not started");
    expect(productionSummary([item({ stage: stages[2] })])).toBe(
      "Finishing done (finished)",
    );
  });

  it("counts finished items when stages differ", () => {
    expect(
      productionSummary([
        item({ stage: stages[2] }),
        item({ id: "i2", categoryId: "tray" }),
      ]),
    ).toBe("1 of 2 items finished");
    expect(productionSummary([])).toBeNull();
  });
});

describe("quickAction", () => {
  it("advances the stage of a one-category order", () => {
    expect(quickAction(order())).toEqual({
      kind: "stage",
      label: "Next stage: Outer fabric done",
      moves: [{ itemId: "i1", stageId: "s2" }],
    });
  });

  it("brings items that are behind up together", () => {
    const action = quickAction(
      order({
        items: [item(), item({ id: "i2", stage: stages[1] })],
      }),
    );
    expect(action).toEqual({
      kind: "stage",
      label: "Bring all to: Outer fabric done",
      moves: [{ itemId: "i1", stageId: "s2" }],
    });
  });

  it("offers nothing for mixed categories still in production", () => {
    expect(
      quickAction(
        order({ items: [item(), item({ id: "i2", categoryId: "tray" })] }),
      ),
    ).toBeNull();
  });

  it("offers Ready for pickup once every item is finished", () => {
    expect(quickAction(order({ items: [item({ stage: stages[2] })] }))).toEqual(
      {
        kind: "status",
        label: "Mark ready for pickup",
        to: "ready_for_pickup",
      },
    );
  });

  it("needs a shipment for Docket raised and an AWB for In transit", () => {
    const done = [item({ stage: stages[2] })];
    expect(
      quickAction(order({ status: "ready_for_pickup", items: done })),
    ).toBeNull();
    expect(
      quickAction(
        order({ status: "ready_for_pickup", items: done, hasShipment: true }),
      ),
    ).toMatchObject({ to: "docket_raised" });
    expect(
      quickAction(
        order({ status: "docket_raised", items: done, hasShipment: true }),
      ),
    ).toBeNull();
    expect(
      quickAction(
        order({
          status: "docket_raised",
          items: done,
          hasShipment: true,
          hasAwb: true,
        }),
      ),
    ).toMatchObject({ to: "in_transit" });
    expect(
      quickAction(order({ status: "in_transit", items: done, hasAwb: true })),
    ).toEqual({ kind: "status", label: "Mark delivered", to: "delivered" });
  });

  it("resumes on-hold orders and stops at closed ones", () => {
    expect(quickAction(order({ status: "on_hold" }))).toEqual({
      kind: "status",
      label: "Resume production",
      to: "in_production",
    });
    for (const status of ["delivered", "cancelled", "returned"] as const) {
      expect(quickAction(order({ status }))).toBeNull();
    }
  });
});

describe("paymentLabel / offersPayment", () => {
  it("says what's due, paid or owed back", () => {
    expect(paymentLabel(order({ total: 120_000, paid: 50_000 }))).toBe(
      "₹700 due",
    );
    expect(paymentLabel(order({ total: 120_000, paid: 120_000 }))).toBe("Paid");
    expect(paymentLabel(order({ total: 120_000, paid: 130_000 }))).toBe(
      "₹100 refund due",
    );
    expect(offersPayment(paymentSummary(order({ paid: 120_000 })))).toBe(false);
    expect(offersPayment(paymentSummary(order({ paid: 0 })))).toBe(true);
  });

  it("says nothing for a cancelled order with nothing kept", () => {
    const cancelled = order({ status: "cancelled", paid: 0 });
    expect(paymentLabel(cancelled)).toBeNull();
    expect(offersPayment(paymentSummary(cancelled))).toBe(false);
    expect(paymentLabel(order({ status: "cancelled", paid: 20_000 }))).toBe(
      "₹200 refund due",
    );
  });
});

describe("groupOrders", () => {
  const today = "2026-11-15";
  const a = order({ id: "a", promisedDate: "2026-11-14", status: "on_hold" });
  const b = order({ id: "b", promisedDate: "2026-11-15" });
  const c = order({
    id: "c",
    promisedDate: "2026-11-22",
    customer: { ...order().customer, id: "c2", name: "Bela" },
  });
  const d = order({
    id: "d",
    promisedDate: "2026-11-23",
    items: [
      item({ productId: "p2", productName: "Tray" }),
      item({ id: "i2", productId: "p1" }),
      item({ id: "i3", productId: "p1" }),
    ],
  });
  const ids = (groups: ReturnType<typeof groupOrders>) =>
    groups.map((g) => [g.label, g.orders.map((o) => o.id)]);

  it("returns one unlabeled group without grouping", () => {
    expect(ids(groupOrders([a, b], "none", today))).toEqual([["", ["a", "b"]]]);
  });

  it("groups by status in lifecycle order", () => {
    expect(ids(groupOrders([a, b, c], "status", today))).toEqual([
      ["In production", ["b", "c"]],
      ["On hold", ["a"]],
    ]);
  });

  it("groups by promised date", () => {
    expect(ids(groupOrders([d, c, b, a], "promised", today))).toEqual([
      ["Overdue", ["a"]],
      ["Today", ["b"]],
      ["This week", ["c"]],
      ["Later", ["d"]],
    ]);
  });

  it("puts closed orders from the past under Earlier, not Overdue", () => {
    const delivered = order({
      id: "e",
      status: "delivered",
      promisedDate: "2026-11-10",
    });
    expect(ids(groupOrders([a, delivered, b], "promised", today))).toEqual([
      ["Overdue", ["a"]],
      ["Today", ["b"]],
      ["Earlier", ["e"]],
    ]);
  });

  it("groups by customer name", () => {
    expect(ids(groupOrders([c, a], "customer", today))).toEqual([
      ["Ananya Rao", ["a"]],
      ["Bela", ["c"]],
    ]);
  });

  it("groups by payment state and by delivery partner", () => {
    const paid = order({ id: "p", paid: 120_000 });
    const part = order({ id: "q", paid: 10_000 });
    const shipped = (id: string, partnerName: string) =>
      order({
        id,
        shipment: {
          partnerId: partnerName,
          partnerName,
          awb: null,
          trackingUrl: null,
        },
      });
    expect(ids(groupOrders([paid, part, a], "payment", today))).toEqual([
      ["Unpaid", ["a"]],
      ["Partly paid", ["q"]],
      ["Paid", ["p"]],
    ]);
    expect(
      ids(
        groupOrders(
          [a, shipped("x", "DTDC"), shipped("y", "Blue Dart")],
          "partner",
          today,
        ),
      ),
    ).toEqual([
      ["Blue Dart", ["y"]],
      ["DTDC", ["x"]],
      ["No shipment yet", ["a"]],
    ]);
  });

  it("lists an order once under each of its products", () => {
    expect(ids(groupOrders([a, d], "product", today))).toEqual([
      ["Square Box", ["a", "d"]],
      ["Tray", ["d"]],
    ]);
  });
});
