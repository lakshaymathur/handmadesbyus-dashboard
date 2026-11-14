// Orders for integration tests of features built on orders (shipments, payments). Needs
// a signed-in test user (./session) and the sample data (seedSampleData).
import { eq } from "drizzle-orm";
import { changeItemStages, createOrder } from "@/features/orders/actions";
import { getOrder } from "@/features/orders/queries";
import type { OrderInput } from "@/features/orders/schema";
import { db } from "../client";
import { customers, products } from "../schema";

/** The order id an action redirected to (actions throw Next's redirect). */
async function redirectedOrderId(action: Promise<unknown>): Promise<string> {
  const error: unknown = await action.then(
    (result) => {
      throw new Error(`Expected a redirect, got ${JSON.stringify(result)}`);
    },
    (e: unknown) => e,
  );
  const id = /;\/orders\/([0-9a-f-]{36});/.exec(
    (error as { digest?: string }).digest ?? "",
  )?.[1];
  if (!id) throw error;
  return id;
}

/**
 * Creates an order for the sample customer Ananya: 2 × Square Box at ₹1,200 plus ₹80
 * shipping, no discount (total ₹2,480). Override any field.
 */
export async function createTestOrder(
  overrides: Partial<OrderInput> = {},
): Promise<string> {
  const [customer] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(eq(customers.mobile, "9810000001"));
  const [box] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.sku, "BOX-SQ-RED-01"));
  return redirectedOrderId(
    createOrder({
      customerId: customer?.id ?? "",
      orderDate: "2026-11-01",
      promisedDate: "2026-11-20",
      priority: "normal",
      channel: "instagram",
      line1: "12, Rose Apartments",
      line2: "",
      landmark: "",
      city: "Jaipur",
      state: "Rajasthan",
      pin: "302001",
      discountType: "none",
      discountValue: "",
      shippingCharged: "80",
      notes: "",
      items: [
        {
          productId: box?.id ?? "",
          quantity: "2",
          unitPrice: "1,200",
          notes: "",
          customisations: [],
        },
      ],
      ...overrides,
    }),
  );
}

/** Moves every item of the order to its last production stage. */
export async function finishAllItems(orderId: string): Promise<void> {
  const items = (await getOrder(orderId))?.items ?? [];
  const result = await changeItemStages({
    orderId,
    items: items.map((i) => ({
      itemId: i.id,
      stageId: i.stages.at(-1)?.id ?? "",
    })),
  });
  if (!result.ok) throw new Error(result.error);
}
