import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { byName } from "@/db/order";
import { deliveryPartners, listItems, shipments } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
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
