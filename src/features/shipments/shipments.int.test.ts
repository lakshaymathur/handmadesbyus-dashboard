import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "next/headers",
  async () => (await import("@/db/test/session")).nextHeadersMock,
);
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

import { db } from "@/db/client";
import { seedSampleData } from "@/db/sample-data";
import { deliveryPartners, listItems, shipments } from "@/db/schema";
import { createTestOrder, finishAllItems } from "@/db/test/orders";
import { signInTestUser, signOutTestUser } from "@/db/test/session";
import { changeStatus } from "@/features/orders/actions";
import type { OrderStatus } from "@/features/orders/lifecycle";
import { addShipment, deleteShipment, updateShipment } from "./actions";
import {
  getOrderShipments,
  getPickupQueue,
  getShipmentChoices,
  getShipmentList,
} from "./queries";
import { formatShipList } from "./ship-list";
import type { ShipmentFormInput } from "./schema";

let ids: { delhivery: string; dtdc: string; shiprocket: string };

beforeEach(async () => {
  const { userId } = await signInTestUser();
  await seedSampleData(db, userId);
  const partner = async (name: string) =>
    (
      await db
        .select({ id: deliveryPartners.id })
        .from(deliveryPartners)
        .where(eq(deliveryPartners.name, name))
    )[0]?.id ?? "";
  const [shiprocket] = await db
    .select({ id: listItems.id })
    .from(listItems)
    .where(eq(listItems.name, "Shiprocket"));
  ids = {
    delhivery: await partner("Delhivery"),
    dtdc: await partner("DTDC"),
    shiprocket: shiprocket?.id ?? "",
  };
});

const form = (
  orderId: string,
  overrides: Partial<ShipmentFormInput> = {},
): ShipmentFormInput => ({
  orderId,
  bookedVia: "aggregator",
  aggregatorId: ids.shiprocket,
  deliveryPartnerId: ids.delhivery,
  awb: "",
  shippingCost: "95",
  weight: "450",
  length: "20",
  width: "20",
  height: "10",
  dispatchDate: "",
  ...overrides,
});

const status = (orderId: string, to: OrderStatus, deliveredDate = "") =>
  changeStatus({
    orderId,
    to,
    note: "",
    deliveredDate,
    cancelReason: to === "cancelled" ? "Test" : "",
    refundOwed: false,
  });

const edit = (
  shipmentId: string,
  orderId: string,
  overrides: Partial<ShipmentFormInput> = {},
) => {
  const { orderId: _order, ...rest } = form(orderId, overrides);
  return updateShipment({ id: shipmentId, ...rest });
};

describe("shipments", () => {
  it("adds a docket that unlocks Docket raised, and builds the tracking link", async () => {
    const orderId = await createTestOrder();
    expect(await status(orderId, "docket_raised")).toMatchObject({
      ok: false,
      error: "Add a shipment with its delivery partner first.",
    });
    expect(await addShipment(form(orderId))).toEqual({
      ok: true,
      data: undefined,
    });
    expect(await status(orderId, "docket_raised")).toMatchObject({ ok: true });
    const [shipment] = await getOrderShipments(orderId);
    expect(shipment).toMatchObject({
      bookedVia: "aggregator",
      aggregatorName: "Shiprocket",
      partnerName: "Delhivery",
      awb: null,
      trackingUrl: null,
      shippingCost: 9_500,
      weightG: 450,
      lengthMm: 200,
      heightMm: 100,
      status: "docket_raised",
    });

    await edit(shipment?.id ?? "", orderId, { awb: " 1234 5678 9 " });
    expect((await getOrderShipments(orderId))[0]).toMatchObject({
      awb: "123456789",
      trackingUrl: "https://www.delhivery.com/track/package/123456789",
    });
  });

  it("needs an aggregator only when booked through one", async () => {
    const orderId = await createTestOrder();
    expect(
      await addShipment(form(orderId, { aggregatorId: "" })),
    ).toMatchObject({
      ok: false,
      fieldErrors: { aggregatorId: ["Choose the aggregator"] },
    });
    await addShipment(form(orderId, { bookedVia: "direct" }));
    expect((await getOrderShipments(orderId))[0]).toMatchObject({
      bookedVia: "direct",
      aggregatorId: null,
    });
  });

  it("keeps AWBs unique per partner", async () => {
    const a = await createTestOrder();
    const b = await createTestOrder();
    await addShipment(form(a, { awb: "AWB1" }));
    expect(await addShipment(form(b, { awb: "awb1" }))).toEqual({
      ok: false,
      error: "That AWB is already on another shipment.",
      fieldErrors: { awb: ["Another shipment with this partner has this AWB"] },
    });
    expect(
      await addShipment(form(b, { awb: "AWB1", deliveryPartnerId: ids.dtdc })),
    ).toMatchObject({ ok: true });
  });

  it("follows the order through transit, delivery and corrections", async () => {
    const orderId = await createTestOrder();
    await finishAllItems(orderId);
    await addShipment(form(orderId));
    await status(orderId, "docket_raised");
    expect(await status(orderId, "in_transit")).toMatchObject({
      ok: false,
      error: "Add the shipment's AWB number first.",
    });
    const [docket] = await getOrderShipments(orderId);
    await edit(docket?.id ?? "", orderId, { awb: "D1" });
    expect(await status(orderId, "in_transit")).toMatchObject({ ok: true });
    expect((await getOrderShipments(orderId))[0]).toMatchObject({
      status: "in_transit",
      deliveredDate: null,
    });

    // Gone out: the AWB stays.
    expect(await edit(docket?.id ?? "", orderId, { awb: "" })).toMatchObject({
      ok: false,
      fieldErrors: { awb: ["Needed once the parcel is in transit"] },
    });

    await status(orderId, "delivered", "2026-11-12");
    expect((await getOrderShipments(orderId))[0]).toMatchObject({
      status: "delivered",
      deliveredDate: "2026-11-12",
    });

    // A correction back to production puts the shipment back to a docket.
    await status(orderId, "in_production");
    expect((await getOrderShipments(orderId))[0]).toMatchObject({
      status: "docket_raised",
      deliveredDate: null,
    });
  });

  it("moves only the latest shipment after an RTO re-ship", async () => {
    const orderId = await createTestOrder();
    await finishAllItems(orderId);
    await addShipment(form(orderId, { awb: "FIRST" }));
    await status(orderId, "docket_raised");
    await status(orderId, "in_transit");
    await status(orderId, "returned");
    await addShipment(form(orderId, { awb: "" }));
    await status(orderId, "docket_raised");
    // The new docket has no AWB yet, so In transit waits for it.
    expect(await status(orderId, "in_transit")).toMatchObject({ ok: false });
    const [first, second] = await getOrderShipments(orderId);
    expect(first).toMatchObject({ awb: "FIRST", status: "returned" });
    expect(second).toMatchObject({ awb: null, status: "docket_raised" });
  });

  it("delivers a hand-over without touching a docket that has no AWB", async () => {
    const orderId = await createTestOrder();
    await finishAllItems(orderId);
    await addShipment(form(orderId));
    expect(await status(orderId, "delivered", "2026-11-12")).toMatchObject({
      ok: true,
    });
    expect((await getOrderShipments(orderId))[0]).toMatchObject({
      status: "docket_raised",
      deliveredDate: null,
    });
  });

  it("deletes only dockets the order doesn't depend on", async () => {
    const orderId = await createTestOrder();
    await finishAllItems(orderId);
    await addShipment(form(orderId, { awb: "X1" }));
    const [shipment] = await getOrderShipments(orderId);
    await status(orderId, "docket_raised");
    expect(await deleteShipment({ id: shipment?.id ?? "" })).toMatchObject({
      ok: false,
      error:
        "The order's status depends on this shipment. Move the order back to Ready for pickup first.",
    });
    await status(orderId, "in_transit");
    await status(orderId, "returned");
    await addShipment(form(orderId, { awb: "X2" }));
    // The first one went out (and came back): it stays on record.
    expect(await deleteShipment({ id: shipment?.id ?? "" })).toMatchObject({
      ok: false,
      error: "This shipment has gone out, so it stays on record.",
    });

    const other = await createTestOrder();
    await addShipment(form(other));
    const [mistake] = await getOrderShipments(other);
    expect(await deleteShipment({ id: mistake?.id ?? "" })).toEqual({
      ok: true,
      data: undefined,
    });
    expect(await getOrderShipments(other)).toEqual([]);
  });

  it("refuses cancelled orders and partners Settings stopped offering", async () => {
    const orderId = await createTestOrder();
    await status(orderId, "cancelled");
    expect(await addShipment(form(orderId))).toMatchObject({
      ok: false,
      error: "This order is cancelled. Move it back before shipping it.",
    });
    await status(orderId, "in_production");
    await db
      .update(deliveryPartners)
      .set({ active: false })
      .where(eq(deliveryPartners.id, ids.dtdc));
    expect(
      await addShipment(form(orderId, { deliveryPartnerId: ids.dtdc })),
    ).toMatchObject({
      ok: false,
      fieldErrors: {
        deliveryPartnerId: ["Not offered any more: choose another"],
      },
    });
    expect((await getShipmentChoices()).partners).toContainEqual({
      id: ids.dtdc,
      name: "DTDC",
      active: false,
    });
  });

  it("keeps an inactive partner an existing shipment already uses", async () => {
    const orderId = await createTestOrder();
    await addShipment(form(orderId, { deliveryPartnerId: ids.dtdc }));
    await db
      .update(deliveryPartners)
      .set({ active: false })
      .where(eq(deliveryPartners.id, ids.dtdc));
    const [shipment] = await getOrderShipments(orderId);
    expect(
      await edit(shipment?.id ?? "", orderId, {
        deliveryPartnerId: ids.dtdc,
        awb: "K1",
      }),
    ).toMatchObject({ ok: true });
    expect((await db.select().from(shipments)).map((s) => s.awb)).toEqual([
      "K1",
    ]);
  });

  it("lists shipments with filters, and the ready-for-pickup queue", async () => {
    const a = await createTestOrder();
    const b = await createTestOrder();
    const waiting = await createTestOrder();
    for (const id of [a, b, waiting]) await finishAllItems(id);
    await status(waiting, "ready_for_pickup");
    await addShipment(form(a, { awb: "A1", dispatchDate: "2026-11-05" }));
    await addShipment(
      form(b, {
        awb: "B1",
        deliveryPartnerId: ids.dtdc,
        bookedVia: "direct",
        dispatchDate: "2026-11-10",
      }),
    );
    await status(a, "docket_raised");
    await status(a, "in_transit");

    const awbs = async (filters: Parameters<typeof getShipmentList>[0]) =>
      (await getShipmentList(filters)).map((s) => s.awb);
    expect(await getShipmentList({})).toMatchObject([
      {
        awb: "B1",
        orderCode: "HMU-2611-0002",
        customerName: "Ananya Sharma",
        partnerName: "DTDC",
        aggregatorName: null,
        trackingUrl: null,
        status: "docket_raised",
      },
      {
        awb: "A1",
        partnerName: "Delhivery",
        aggregatorName: "Shiprocket",
        trackingUrl: "https://www.delhivery.com/track/package/A1",
        status: "in_transit",
        shippingCost: 9_500,
      },
    ]);
    expect(await awbs({ partnerId: ids.dtdc })).toEqual(["B1"]);
    expect(await awbs({ status: "in_transit" })).toEqual(["A1"]);
    expect(await awbs({ from: "2026-11-06" })).toEqual(["B1"]);
    expect(await awbs({ to: "2026-11-06" })).toEqual(["A1"]);

    expect(await getPickupQueue()).toMatchObject([
      {
        orderId: waiting,
        orderCode: "HMU-2611-0003",
        customerName: "Ananya Sharma",
        promisedDate: "2026-11-20",
        hasShipment: false,
      },
    ]);
    await addShipment(form(waiting));
    expect((await getPickupQueue())[0]?.hasShipment).toBe(true);
  });

  it("builds the ready-to-ship list from the pickup queue only", async () => {
    // Promised later, so listed second; its address is the order's own snapshot.
    const later = await createTestOrder({
      promisedDate: "2026-11-25",
      line1: "7 Lake Road",
      line2: "Flat 3",
      landmark: "Opp. bus stand",
      city: "Udaipur",
    });
    const sooner = await createTestOrder();
    await createTestOrder(); // still In production: not listed
    for (const id of [later, sooner]) {
      await finishAllItems(id);
      await status(id, "ready_for_pickup");
    }

    const list = await getPickupQueue();
    expect(list.map((o) => o.address.city)).toEqual(["Jaipur", "Udaipur"]);
    expect(list[1]).toMatchObject({
      customerName: "Ananya Sharma",
      promisedDate: "2026-11-25",
      hasShipment: false,
      orderCode: expect.stringMatching(/^HMU-\d{4}-\d{4}$/),
      firstName: "Ananya",
      lastName: "Sharma",
      mobile: "9810000001",
      altMobile: null,
      address: {
        line1: "7 Lake Road",
        line2: "Flat 3",
        landmark: "Opp. bus stand",
        city: "Udaipur",
        state: "Rajasthan",
        pin: "302001",
      },
      items: [
        {
          productName: expect.any(String),
          lengthMm: expect.any(Number),
          widthMm: expect.any(Number),
          heightMm: expect.any(Number),
          quantity: 2,
        },
      ],
    });
    const text = formatShipList(list, "2026-11-23");
    expect(text).toContain("2 orders");
    expect(text).toContain(
      "Address: 7 Lake Road, Flat 3, Opp. bus stand, Udaipur, Rajasthan 302001",
    );
    expect(text).toMatch(/\| Qty 2\n/);

    // Once dispatched it leaves the list.
    await addShipment(form(sooner, { awb: "Z9" }));
    await status(sooner, "docket_raised");
    expect((await getPickupQueue()).map((o) => o.address.city)).toEqual([
      "Udaipur",
    ]);
  });

  it("needs a signed-in user", async () => {
    const orderId = await createTestOrder();
    await signOutTestUser();
    await expect(getOrderShipments(orderId)).rejects.toThrow();
    await expect(getShipmentList({})).rejects.toThrow();
    await expect(getPickupQueue()).rejects.toThrow();
    await expect(addShipment(form(orderId))).rejects.toThrow();
  });
});
