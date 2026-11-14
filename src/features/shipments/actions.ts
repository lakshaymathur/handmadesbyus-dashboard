"use server";

import { and, desc, eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db/client";
import type { Executor } from "@/db/connect";
import { uniqueViolation } from "@/db/errors";
import { lockOrder, OrderRuleError } from "@/db/order-status";
import { deliveryPartners, listItems, shipments } from "@/db/schema";
import { ActionError, assertFound, authedAction } from "@/lib/auth/action";
import {
  addShipmentSchema,
  shipmentIdSchema,
  updateShipmentSchema,
} from "./schema";

// Shipments (§2.7, §3.5). Their status isn't edited here: it follows the order's status
// (src/db/order-status.ts). Every change locks the order first, so it can't race a
// status change that reads the shipments.

type ShipmentValues = {
  bookedVia: "direct" | "aggregator";
  aggregatorId: string | null;
  deliveryPartnerId: string;
  awb: string | null;
  shippingCost: number;
  weight: number | null;
  length: number | null;
  width: number | null;
  height: number | null;
  dispatchDate: string | null;
};

function columns(v: ShipmentValues) {
  return {
    bookedVia: v.bookedVia,
    aggregatorId: v.aggregatorId,
    deliveryPartnerId: v.deliveryPartnerId,
    awb: v.awb,
    shippingCost: v.shippingCost,
    weightG: v.weight,
    lengthMm: v.length,
    widthMm: v.width,
    heightMm: v.height,
    dispatchDate: v.dispatchDate,
  };
}

async function lockOrderOrFail(tx: Executor, orderId: string) {
  try {
    return await lockOrder(tx, orderId);
  } catch (error) {
    if (error instanceof OrderRuleError) throw new ActionError(error.message);
    throw error;
  }
}

/**
 * The partner and aggregator must exist and be offered in Settings. An existing
 * shipment may keep ones Settings has since stopped offering (`kept`).
 */
async function checkChoices(
  tx: Executor,
  v: ShipmentValues,
  kept: { deliveryPartnerId: string; aggregatorId: string | null } | null,
): Promise<void> {
  const [partner] = await tx
    .select({ active: deliveryPartners.active })
    .from(deliveryPartners)
    .where(eq(deliveryPartners.id, v.deliveryPartnerId));
  if (
    !partner ||
    (!partner.active && kept?.deliveryPartnerId !== v.deliveryPartnerId)
  ) {
    throw new ActionError("Choose the delivery partner again.", {
      deliveryPartnerId: ["Not offered any more: choose another"],
    });
  }
  if (v.aggregatorId) {
    const [aggregator] = await tx
      .select({ active: listItems.active })
      .from(listItems)
      .where(
        and(eq(listItems.id, v.aggregatorId), eq(listItems.kind, "aggregator")),
      );
    if (
      !aggregator ||
      (!aggregator.active && kept?.aggregatorId !== v.aggregatorId)
    ) {
      throw new ActionError("Choose the aggregator again.", {
        aggregatorId: ["Not offered any more: choose another"],
      });
    }
  }
}

/** Runs `save`, turning a duplicate AWB into a message on the AWB field. */
async function saving<T>(save: () => Promise<T>): Promise<T> {
  try {
    return await save();
  } catch (error) {
    if (uniqueViolation(error) === "shipments_partner_awb_unique") {
      throw new ActionError("That AWB is already on another shipment.", {
        awb: ["Another shipment with this partner has this AWB"],
      });
    }
    throw error;
  }
}

/** Adds a shipment to an order (Docket raised until the order moves on). */
export const addShipment = authedAction(
  addShipmentSchema,
  async ({ orderId, ...values }, { audit }) => {
    await saving(() =>
      db.transaction(async (tx) => {
        const { status } = await lockOrderOrFail(tx, orderId);
        if (status === "cancelled") {
          throw new ActionError(
            "This order is cancelled. Move it back before shipping it.",
          );
        }
        await checkChoices(tx, values, null);
        await tx
          .insert(shipments)
          .values({ orderId, ...columns(values), ...audit.create });
      }),
    );
    refresh();
  },
);

/** Edits a shipment's details. Once it has gone out it keeps its AWB. */
export const updateShipment = authedAction(
  updateShipmentSchema,
  async ({ id, ...values }, { audit }) => {
    await saving(() =>
      db.transaction(async (tx) => {
        const [current] = await tx
          .select({
            orderId: shipments.orderId,
            status: shipments.status,
            deliveryPartnerId: shipments.deliveryPartnerId,
            aggregatorId: shipments.aggregatorId,
          })
          .from(shipments)
          .where(eq(shipments.id, id));
        assertFound(current ? [current] : []);
        if (!current) return;
        await lockOrderOrFail(tx, current.orderId);
        // DB CHECK shipments_awb_required: only a docket can be without an AWB.
        if (current.status !== "docket_raised" && values.awb === null) {
          throw new ActionError("This shipment has gone out: keep its AWB.", {
            awb: ["Needed once the parcel is in transit"],
          });
        }
        await checkChoices(tx, values, current);
        const rows = await tx
          .update(shipments)
          .set({ ...columns(values), ...audit.update })
          .where(eq(shipments.id, id))
          .returning({ id: shipments.id });
        assertFound(rows);
      }),
    );
    refresh();
  },
);

/**
 * Removes a shipment added by mistake. Shipments that went out stay on record, and the
 * order's current shipment stays while the order is at a shipping status (it depends on
 * it): move the order back first.
 */
export const deleteShipment = authedAction(shipmentIdSchema, async ({ id }) => {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ orderId: shipments.orderId, status: shipments.status })
      .from(shipments)
      .where(eq(shipments.id, id));
    assertFound(current ? [current] : []);
    if (!current) return;
    const { status } = await lockOrderOrFail(tx, current.orderId);
    if (current.status !== "docket_raised") {
      throw new ActionError(
        "This shipment has gone out, so it stays on record.",
      );
    }
    const [latest] = await tx
      .select({ id: shipments.id })
      .from(shipments)
      .where(eq(shipments.orderId, current.orderId))
      .orderBy(desc(shipments.createdAt), desc(shipments.id))
      .limit(1);
    if (
      latest?.id === id &&
      ["docket_raised", "in_transit", "delivered", "returned"].includes(status)
    ) {
      throw new ActionError(
        "The order's status depends on this shipment. Move the order back to Ready for pickup first.",
      );
    }
    await tx.delete(shipments).where(eq(shipments.id, id));
  });
  refresh();
});
