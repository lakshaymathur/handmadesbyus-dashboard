import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { byName } from "@/db/order";
import {
  customers,
  deliveryPartners,
  listItems,
  orderItems,
  orders,
  products,
  shipments,
} from "@/db/schema";
import { customerName } from "@/features/customers/format";
import { requireUser } from "@/lib/auth/session";
import type { ShipmentListFilters } from "./list";
import type { ShipListItem, ShipListOrder } from "./ship-list";
import { trackingUrl, type Booking, type ShipmentStatus } from "./schema";

export type ShipmentDetail = {
  id: string;
  bookedVia: Booking;
  aggregatorId: string | null;
  aggregatorName: string | null;
  deliveryPartnerId: string;
  partnerName: string;
  awb: string | null;
  trackingUrl: string | null;
  shippingCost: number;
  weightG: number | null;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  dispatchDate: string | null;
  deliveredDate: string | null;
  status: ShipmentStatus;
};

/** An order's shipments, oldest first (the last one is the current one). */
export async function getOrderShipments(
  orderId: string,
): Promise<ShipmentDetail[]> {
  await requireUser();
  const rows = await db
    .select({
      id: shipments.id,
      bookedVia: shipments.bookedVia,
      aggregatorId: shipments.aggregatorId,
      aggregatorName: listItems.name,
      deliveryPartnerId: shipments.deliveryPartnerId,
      partnerName: deliveryPartners.name,
      template: deliveryPartners.trackingUrlTemplate,
      awb: shipments.awb,
      shippingCost: shipments.shippingCost,
      weightG: shipments.weightG,
      lengthMm: shipments.lengthMm,
      widthMm: shipments.widthMm,
      heightMm: shipments.heightMm,
      dispatchDate: shipments.dispatchDate,
      deliveredDate: shipments.deliveredDate,
      status: shipments.status,
    })
    .from(shipments)
    .innerJoin(
      deliveryPartners,
      eq(deliveryPartners.id, shipments.deliveryPartnerId),
    )
    .leftJoin(listItems, eq(listItems.id, shipments.aggregatorId))
    .where(eq(shipments.orderId, orderId))
    .orderBy(asc(shipments.createdAt), asc(shipments.id));
  return rows.map(({ template, ...row }) => ({
    ...row,
    trackingUrl: trackingUrl(template, row.awb),
  }));
}

export type ShipmentChoice = { id: string; name: string; active: boolean };

/** Delivery partners, inactive ones included (the shipping screen's filter). */
export async function getDeliveryPartnerChoices(): Promise<ShipmentChoice[]> {
  await requireUser();
  return db
    .select({
      id: deliveryPartners.id,
      name: deliveryPartners.name,
      active: deliveryPartners.active,
    })
    .from(deliveryPartners)
    .orderBy(asc(deliveryPartners.sortOrder), byName(deliveryPartners.name));
}

/** Delivery partners and aggregators for the shipment form, inactive ones included. */
export async function getShipmentChoices(): Promise<{
  partners: ShipmentChoice[];
  aggregators: ShipmentChoice[];
}> {
  await requireUser();
  const [partners, aggregators] = await Promise.all([
    db
      .select({
        id: deliveryPartners.id,
        name: deliveryPartners.name,
        active: deliveryPartners.active,
      })
      .from(deliveryPartners)
      .orderBy(asc(deliveryPartners.sortOrder), byName(deliveryPartners.name)),
    db
      .select({
        id: listItems.id,
        name: listItems.name,
        active: listItems.active,
      })
      .from(listItems)
      .where(eq(listItems.kind, "aggregator"))
      .orderBy(asc(listItems.sortOrder), byName(listItems.name)),
  ]);
  return { partners, aggregators };
}

/** How many shipments the shipping screen shows at once. */
export const SHIPMENT_LIST_LIMIT = 200;

export type ShipmentListRow = {
  id: string;
  orderId: string;
  orderCode: string;
  customerName: string;
  partnerName: string;
  aggregatorName: string | null;
  awb: string | null;
  trackingUrl: string | null;
  status: ShipmentStatus;
  shippingCost: number;
  dispatchDate: string | null;
  deliveredDate: string | null;
};

/**
 * Every shipment matching the filters (§3.5), newest first, at most
 * SHIPMENT_LIST_LIMIT. Dates filter on the dispatch date.
 */
export async function getShipmentList(
  filters: ShipmentListFilters,
): Promise<ShipmentListRow[]> {
  await requireUser();
  const rows = await db
    .select({
      id: shipments.id,
      orderId: orders.id,
      orderCode: orders.code,
      firstName: customers.firstName,
      lastName: customers.lastName,
      partnerName: deliveryPartners.name,
      template: deliveryPartners.trackingUrlTemplate,
      aggregatorName: listItems.name,
      awb: shipments.awb,
      status: shipments.status,
      shippingCost: shipments.shippingCost,
      dispatchDate: shipments.dispatchDate,
      deliveredDate: shipments.deliveredDate,
    })
    .from(shipments)
    .innerJoin(orders, eq(orders.id, shipments.orderId))
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .innerJoin(
      deliveryPartners,
      eq(deliveryPartners.id, shipments.deliveryPartnerId),
    )
    .leftJoin(listItems, eq(listItems.id, shipments.aggregatorId))
    .where(
      and(
        filters.partnerId
          ? eq(shipments.deliveryPartnerId, filters.partnerId)
          : undefined,
        filters.status ? eq(shipments.status, filters.status) : undefined,
        filters.from ? gte(shipments.dispatchDate, filters.from) : undefined,
        filters.to ? lte(shipments.dispatchDate, filters.to) : undefined,
      ),
    )
    .orderBy(desc(shipments.createdAt), desc(shipments.id))
    .limit(SHIPMENT_LIST_LIMIT);
  return rows.map(({ template, firstName, lastName, ...row }) => ({
    ...row,
    customerName: customerName({ firstName, lastName }),
    trackingUrl: trackingUrl(template, row.awb),
  }));
}

export type PickupQueueRow = {
  orderId: string;
  orderCode: string;
  customerName: string;
  promisedDate: string;
  /** A docket was added but the order hasn't been moved to Docket raised yet. */
  hasShipment: boolean;
};

/** Orders Ready for pickup, waiting for a docket (§3.5), soonest promised first. */
export async function getPickupQueue(): Promise<PickupQueueRow[]> {
  await requireUser();
  const rows = await db
    .select({
      orderId: orders.id,
      orderCode: orders.code,
      firstName: customers.firstName,
      lastName: customers.lastName,
      promisedDate: orders.promisedDate,
      hasShipment: sql<boolean>`exists (select 1 from ${shipments} where ${shipments.orderId} = ${orders.id})`,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(eq(orders.status, "ready_for_pickup"))
    .orderBy(asc(orders.promisedDate), asc(orders.code));
  return rows.map(({ firstName, lastName, ...row }) => ({
    ...row,
    customerName: customerName({ firstName, lastName }),
  }));
}

/**
 * The Ready for pickup queue with what the delivery partner needs (§3.5 ready-to-ship
 * list): contact, the order's delivery address snapshot, and each item's product, size
 * and quantity. Same order as `getPickupQueue`.
 */
export async function getShipListOrders(): Promise<ShipListOrder[]> {
  await requireUser();
  const rows = await db
    .select({
      id: orders.id,
      orderCode: orders.code,
      firstName: customers.firstName,
      lastName: customers.lastName,
      mobile: customers.mobile,
      altMobile: customers.altMobile,
      line1: orders.deliveryLine1,
      line2: orders.deliveryLine2,
      landmark: orders.deliveryLandmark,
      city: orders.deliveryCity,
      state: orders.deliveryState,
      pin: orders.deliveryPin,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(eq(orders.status, "ready_for_pickup"))
    .orderBy(asc(orders.promisedDate), asc(orders.code));
  if (rows.length === 0) return [];

  const items = await db
    .select({
      orderId: orderItems.orderId,
      productName: products.name,
      lengthMm: products.lengthMm,
      widthMm: products.widthMm,
      heightMm: products.heightMm,
      quantity: orderItems.quantity,
    })
    .from(orderItems)
    .innerJoin(products, eq(products.id, orderItems.productId))
    .where(
      inArray(
        orderItems.orderId,
        rows.map((r) => r.id),
      ),
    )
    .orderBy(asc(orderItems.position), asc(orderItems.createdAt));
  const byOrder = new Map<string, ShipListItem[]>();
  for (const { orderId, ...item } of items) {
    byOrder.set(orderId, [...(byOrder.get(orderId) ?? []), item]);
  }

  return rows.map(
    ({ id, line1, line2, landmark, city, state, pin, ...order }) => ({
      ...order,
      address: { line1, line2, landmark, city, state, pin },
      items: byOrder.get(id) ?? [],
    }),
  );
}
