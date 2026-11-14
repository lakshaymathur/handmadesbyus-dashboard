import { z } from "zod";
import type { shipmentBooking, shipmentStatus } from "@/db/schema";
import { MAX_PRICE_PAISE } from "@/features/products/schema";
import { dateOnlyField } from "@/lib/dates";
import { moneyField } from "@/lib/money";
import type { Same } from "@/lib/types";
import { optionalCmField, optionalGramsField } from "@/lib/units";

// Shipments (§2.7): the form's schema (shared by the browser and the actions) and the
// rules that need no database.

export const BOOKINGS = ["direct", "aggregator"] as const;
export type Booking = (typeof BOOKINGS)[number];
const bookingsMatch: Same<
  Booking,
  (typeof shipmentBooking.enumValues)[number]
> = true;
void bookingsMatch;

export const BOOKING_LABELS: Record<Booking, string> = {
  direct: "Direct with courier",
  aggregator: "Through an aggregator",
};

export const SHIPMENT_STATUSES = [
  "docket_raised",
  "in_transit",
  "delivered",
  "returned",
] as const;
export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];
const statusesMatch: Same<
  ShipmentStatus,
  (typeof shipmentStatus.enumValues)[number]
> = true;
void statusesMatch;

export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  docket_raised: "Docket raised",
  in_transit: "In transit",
  delivered: "Delivered",
  returned: "Returned (RTO)",
};

/**
 * AWB numbers as couriers print them: letters and digits (plus - and /), spaces dropped,
 * letters in capitals. Blank = not known yet (a docket can be raised before the AWB).
 */
export const awbField = z
  .string()
  .transform((s) => s.replace(/\s+/g, "").toUpperCase())
  .pipe(
    z
      .string()
      .max(40, "Keep it under 40 characters")
      .regex(/^[A-Z0-9/-]*$/, "Use letters, numbers, - and / only"),
  )
  .transform((s) => (s === "" ? null : s));

const optionalDate = z
  .union([dateOnlyField(), z.literal("")])
  .transform((v) => (v === "" ? null : v));

export const shipmentShape = {
  bookedVia: z.enum(BOOKINGS),
  aggregatorId: z
    .union([z.uuid(), z.literal("")])
    .transform((v) => (v === "" ? null : v)),
  deliveryPartnerId: z.uuid("Choose the delivery partner"),
  awb: awbField,
  shippingCost: moneyField().pipe(
    z.number().max(MAX_PRICE_PAISE, "That's more than ₹10,00,000"),
  ),
  weight: optionalGramsField(),
  length: optionalCmField(),
  width: optionalCmField(),
  height: optionalCmField(),
  dispatchDate: optionalDate,
};

function checkAggregator(
  shipment: { bookedVia: Booking; aggregatorId: string | null },
  ctx: z.RefinementCtx,
) {
  if (shipment.bookedVia === "aggregator" && !shipment.aggregatorId) {
    ctx.addIssue({
      code: "custom",
      path: ["aggregatorId"],
      message: "Choose the aggregator",
    });
  }
}

/** Only aggregator bookings keep an aggregator (DB CHECK shipments_aggregator). */
function dropStrayAggregator<
  T extends { bookedVia: Booking; aggregatorId: string | null },
>(shipment: T): T {
  return shipment.bookedVia === "direct"
    ? { ...shipment, aggregatorId: null }
    : shipment;
}

export const addShipmentSchema = z
  .object({ orderId: z.uuid(), ...shipmentShape })
  .superRefine(checkAggregator)
  .transform(dropStrayAggregator);

export const updateShipmentSchema = z
  .object({ id: z.uuid(), ...shipmentShape })
  .superRefine(checkAggregator)
  .transform(dropStrayAggregator);

export type ShipmentFormInput = z.input<typeof addShipmentSchema>;

export const shipmentIdSchema = z.object({ id: z.uuid() });

/** The partner's tracking page for an AWB, or null without a template or AWB. */
export function trackingUrl(
  template: string | null,
  awb: string | null,
): string | null {
  if (!template || !awb) return null;
  return template.replaceAll("{awb}", encodeURIComponent(awb));
}
