import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { byName } from "@/db/order";
import {
  categories,
  customers,
  deliveryPartners,
  customisationChoices,
  customisationOptions,
  orderItemCustomisations,
  orderItems,
  orders,
  productionStages,
  listItems,
  productPhotos,
  products,
  shipments,
  statusHistory,
  users,
} from "@/db/schema";
import {
  mobileSearchDigits,
  normalizeInstagramHandle,
} from "@/features/customers/schema";
import { requireUser } from "@/lib/auth/session";
import { likeEscape } from "@/lib/like";
import { netPaidByOrder } from "@/features/payments/queries";
import { trackingUrl } from "@/features/shipments/schema";
import { photoUrl } from "@/lib/photo-url";
import { formatCustomerId } from "@/lib/ids";
import { customerName } from "@/features/customers/format";
import type { DateOnly } from "@/lib/dates";
import { paymentSummary } from "@/features/payments/balance";
import {
  statusesToShow,
  type DashboardFilters,
  type DashboardItem,
  type DashboardOrder,
} from "./dashboard";
import {
  lastStage,
  OPEN_STATUSES,
  type OrderStatus,
  type Stage,
} from "./lifecycle";
import { orderTotals, type Discount, type OrderTotals } from "./pricing";
import { customerOrderStats, type CustomerOrderStats } from "./stats";

type DiscountColumns = {
  discountType: "flat" | "percent" | null;
  discountFlat: number;
  discountPercentBp: number;
};

function discountFrom(row: DiscountColumns): Discount {
  if (row.discountType === "flat")
    return { type: "flat", paise: row.discountFlat };
  if (row.discountType === "percent") {
    return { type: "percent", bp: row.discountPercentBp };
  }
  return { type: "none" };
}

/** Totals for these orders, from their own snapshots (never the catalogue). */
async function totalsFor(
  rows: (DiscountColumns & { id: string; shippingCharged: number })[],
): Promise<Map<string, OrderTotals>> {
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return new Map();
  const [items, extras] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        orderId: orderItems.orderId,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
        unitCost: orderItems.unitCost,
      })
      .from(orderItems)
      .where(inArray(orderItems.orderId, ids)),
    db
      .select({
        itemId: orderItemCustomisations.orderItemId,
        price: orderItemCustomisations.price,
        cost: orderItemCustomisations.cost,
      })
      .from(orderItemCustomisations)
      .innerJoin(
        orderItems,
        eq(orderItems.id, orderItemCustomisations.orderItemId),
      )
      .where(inArray(orderItems.orderId, ids)),
  ]);
  return new Map(
    rows.map((order) => [
      order.id,
      orderTotals({
        items: items
          .filter((i) => i.orderId === order.id)
          .map((i) => ({
            ...i,
            customisations: extras.filter((e) => e.itemId === i.id),
          })),
        discount: discountFrom(order),
        shippingCharged: order.shippingCharged,
      }),
    ]),
  );
}

/**
 * Orders whose code, customer name, mobile or Instagram handle contain `query`
 * (undefined for an empty query). AWB joins in M6.
 */
function searchCondition(query: string): SQL | undefined {
  const q = query.trim();
  if (q === "") return undefined;
  const pattern = `%${likeEscape(q)}%`;
  const handle =
    q.startsWith("@") || q.includes("instagram.com")
      ? normalizeInstagramHandle(q)
      : q.toLowerCase();
  return or(
    ilike(orders.code, pattern),
    ilike(
      sql`${customers.firstName} || ' ' || coalesce(${customers.lastName}, '')`,
      pattern,
    ),
    // Only a query that looks like (part of) a phone number searches
    // mobiles: "0001" means an order code, not every mobile with 0001.
    /^[\d\s+()]+$/.test(q) && mobileSearchDigits(q).length >= 5
      ? ilike(customers.mobile, `%${likeEscape(mobileSearchDigits(q))}%`)
      : undefined,
    handle
      ? ilike(customers.instagramHandle, `%${likeEscape(handle)}%`)
      : undefined,
    awbSearch(q),
  );
}

/**
 * Orders with a shipment whose AWB contains the query, written as AWBs are stored
 * (no spaces, capitals). At least 5 characters, so a short code fragment doesn't
 * match every AWB that happens to contain it.
 */
function awbSearch(query: string): SQL | undefined {
  const awb = query.replace(/\s+/g, "").toUpperCase();
  if (awb.length < 5 || !/^[A-Z0-9/-]+$/.test(awb)) return undefined;
  return exists(
    db
      .select({ one: sql`1` })
      .from(shipments)
      .where(
        and(
          eq(shipments.orderId, orders.id),
          ilike(shipments.awb, `%${likeEscape(awb)}%`),
        ),
      ),
  );
}

export type OrderSummary = {
  id: string;
  code: string;
  customerName: string;
  customerCode: string;
  orderDate: string;
  promisedDate: string;
  status: OrderStatus;
  priority: "normal" | "urgent";
  total: number;
  /** Net paid (payments minus refunds). */
  paid: number;
};

/** A customer's orders, newest first (for their page and totals). */
async function getCustomerOrderList(
  customerId: string,
): Promise<OrderSummary[]> {
  await requireUser();
  const listQuery = db
    .select({
      id: orders.id,
      code: orders.code,
      orderDate: orders.orderDate,
      promisedDate: orders.promisedDate,
      status: orders.status,
      priority: orders.priority,
      discountType: orders.discountType,
      discountFlat: orders.discountFlat,
      discountPercentBp: orders.discountPercentBp,
      shippingCharged: orders.shippingCharged,
      customerNumber: customers.number,
      firstName: customers.firstName,
      lastName: customers.lastName,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(eq(orders.customerId, customerId))
    .orderBy(desc(orders.orderDate), desc(orders.code));
  const rows = await listQuery;
  const [totals, paid] = await Promise.all([
    totalsFor(rows),
    netPaidByOrder(rows.map((r) => r.id)),
  ]);
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    customerName: customerName(row),
    customerCode: formatCustomerId(row.customerNumber),
    orderDate: row.orderDate,
    promisedDate: row.promisedDate,
    status: row.status,
    priority: row.priority,
    total: totals.get(row.id)?.total ?? 0,
    paid: paid.get(row.id) ?? 0,
  }));
}

export type OrderItemDetail = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  thumbnailUrl: string | null;
  categoryId: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  notes: string | null;
  stage: Stage;
  /** The item's category's stages, in order. */
  stages: Stage[];
  finished: boolean;
  customisations: {
    optionId: string;
    name: string;
    inputType: "none" | "text" | "choice";
    choiceId: string | null;
    choiceName: string | null;
    text: string | null;
    price: number;
    cost: number;
  }[];
};

export type HistoryEntry = {
  id: string;
  at: Date;
  by: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus | null;
  /** Item stage changes: which product, and from/to stage names. */
  itemName: string | null;
  fromStage: string | null;
  toStage: string | null;
  note: string | null;
};

export type OrderDetail = {
  id: string;
  code: string;
  status: OrderStatus;
  priority: "normal" | "urgent";
  channel: string | null;
  orderDate: string;
  promisedDate: string;
  deliveredDate: string | null;
  cancelReason: string | null;
  refundOwed: boolean;
  notes: string | null;
  discount: Discount;
  shippingCharged: number;
  customer: { id: string; code: string; name: string; mobile: string };
  address: {
    line1: string;
    line2: string | null;
    landmark: string | null;
    city: string;
    state: string;
    pin: string;
  };
  items: OrderItemDetail[];
  totals: OrderTotals;
  history: HistoryEntry[];
};

const fromStage = alias(productionStages, "from_stage");
const toStage = alias(productionStages, "to_stage");

/** One order with its items, totals and status history, or null. */
export async function getOrder(id: string): Promise<OrderDetail | null> {
  await requireUser();
  const [order] = await db
    .select({
      order: orders,
      customerNumber: customers.number,
      firstName: customers.firstName,
      lastName: customers.lastName,
      mobile: customers.mobile,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(eq(orders.id, id));
  if (!order) return null;

  const [items, extras, stages, history] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        productId: orderItems.productId,
        productName: products.name,
        sku: products.sku,
        thumbnailId: productPhotos.id,
        categoryId: orderItems.categoryId,
        quantity: orderItems.quantity,
        unitPrice: orderItems.unitPrice,
        unitCost: orderItems.unitCost,
        notes: orderItems.notes,
        stageId: orderItems.productionStageId,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .leftJoin(
        productPhotos,
        and(
          eq(productPhotos.productId, products.id),
          eq(productPhotos.position, 0),
        ),
      )
      .where(eq(orderItems.orderId, id))
      .orderBy(asc(orderItems.position), asc(orderItems.createdAt)),
    db
      .select({
        itemId: orderItemCustomisations.orderItemId,
        optionId: orderItemCustomisations.optionId,
        name: customisationOptions.name,
        sortOrder: customisationOptions.sortOrder,
        inputType: customisationOptions.inputType,
        choiceId: orderItemCustomisations.choiceId,
        choiceName: customisationChoices.name,
        text: orderItemCustomisations.textValue,
        price: orderItemCustomisations.price,
        cost: orderItemCustomisations.cost,
      })
      .from(orderItemCustomisations)
      .innerJoin(
        orderItems,
        eq(orderItems.id, orderItemCustomisations.orderItemId),
      )
      .innerJoin(
        customisationOptions,
        eq(customisationOptions.id, orderItemCustomisations.optionId),
      )
      .leftJoin(
        customisationChoices,
        eq(customisationChoices.id, orderItemCustomisations.choiceId),
      )
      .where(eq(orderItems.orderId, id))
      .orderBy(asc(customisationOptions.sortOrder)),
    db
      .select({
        id: productionStages.id,
        name: productionStages.name,
        position: productionStages.position,
        categoryId: productionStages.categoryId,
      })
      .from(productionStages)
      .where(
        inArray(
          productionStages.categoryId,
          db
            .select({ id: orderItems.categoryId })
            .from(orderItems)
            .where(eq(orderItems.orderId, id)),
        ),
      )
      .orderBy(asc(productionStages.position)),
    db
      .select({
        id: statusHistory.id,
        at: statusHistory.createdAt,
        by: users.name,
        fromStatus: statusHistory.fromStatus,
        toStatus: statusHistory.toStatus,
        itemName: products.name,
        fromStage: fromStage.name,
        toStage: toStage.name,
        note: statusHistory.note,
      })
      .from(statusHistory)
      .innerJoin(users, eq(users.id, statusHistory.createdBy))
      .leftJoin(orderItems, eq(orderItems.id, statusHistory.orderItemId))
      .leftJoin(products, eq(products.id, orderItems.productId))
      .leftJoin(fromStage, eq(fromStage.id, statusHistory.fromStageId))
      .leftJoin(toStage, eq(toStage.id, statusHistory.toStageId))
      .where(eq(statusHistory.orderId, id))
      .orderBy(desc(statusHistory.createdAt), desc(statusHistory.id)),
  ]);

  const detailItems: OrderItemDetail[] = items.map((item) => {
    const own = stages
      .filter((s) => s.categoryId === item.categoryId)
      .map(({ id: stageId, name, position }) => ({
        id: stageId,
        name,
        position,
      }));
    const stage = own.find((s) => s.id === item.stageId) ?? {
      id: item.stageId,
      name: "Unknown stage",
      position: -1,
    };
    return {
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      sku: item.sku,
      thumbnailUrl: item.thumbnailId ? photoUrl(item.thumbnailId) : null,
      categoryId: item.categoryId,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      unitCost: item.unitCost,
      notes: item.notes,
      stage,
      stages: own,
      finished: lastStage(own)?.id === stage.id,
      customisations: extras
        .filter((e) => e.itemId === item.id)
        .map(({ itemId: _item, sortOrder: _sort, ...e }) => e),
    };
  });

  const o = order.order;
  const discount = discountFrom(o);
  return {
    id: o.id,
    code: o.code,
    status: o.status,
    priority: o.priority,
    channel: o.channel,
    orderDate: o.orderDate,
    promisedDate: o.promisedDate,
    deliveredDate: o.deliveredDate,
    cancelReason: o.cancelReason,
    refundOwed: o.refundOwed,
    notes: o.notes,
    discount,
    shippingCharged: o.shippingCharged,
    customer: {
      id: o.customerId,
      code: formatCustomerId(order.customerNumber),
      name: customerName(order),
      mobile: order.mobile,
    },
    address: {
      line1: o.deliveryLine1,
      line2: o.deliveryLine2,
      landmark: o.deliveryLandmark,
      city: o.deliveryCity,
      state: o.deliveryState,
      pin: o.deliveryPin,
    },
    items: detailItems,
    totals: orderTotals({
      items: detailItems,
      discount,
      shippingCharged: o.shippingCharged,
    }),
    history,
  };
}

/** A customer's orders (newest first) and their totals, for the customer page. */
export async function getCustomerOrders(
  customerId: string,
): Promise<{ orders: OrderSummary[]; stats: CustomerOrderStats }> {
  const list = await getCustomerOrderList(customerId);
  return { orders: list, stats: customerOrderStats(list) };
}

/** How many orders the dashboard shows at once. */
export const DASHBOARD_LIMIT = 200;

/**
 * How many orders a payment filter looks through (it's applied after pricing them).
 * Open orders sort first, so today's work is always in range.
 */
export const PAYMENT_FILTER_SCAN_LIMIT = 1000;

/**
 * Orders for the dashboard (§3.1) matching `filters`, soonest promised first, at most
 * DASHBOARD_LIMIT, with what their cards show: items (thumbnail, colour, stage), totals
 * from the order's own snapshots, and shipment facts for the quick action.
 */
export async function getDashboardOrders(
  filters: DashboardFilters,
  today: DateOnly,
): Promise<DashboardOrder[]> {
  await requireUser();
  const itemMatches = (condition: SQL) =>
    exists(
      db
        .select({ one: sql`1` })
        .from(orderItems)
        .innerJoin(products, eq(products.id, orderItems.productId))
        .where(and(eq(orderItems.orderId, orders.id), condition)),
    );
  const listQuery = db
    .select({
      id: orders.id,
      code: orders.code,
      orderDate: orders.orderDate,
      promisedDate: orders.promisedDate,
      status: orders.status,
      priority: orders.priority,
      discountType: orders.discountType,
      discountFlat: orders.discountFlat,
      discountPercentBp: orders.discountPercentBp,
      shippingCharged: orders.shippingCharged,
      customerId: customers.id,
      firstName: customers.firstName,
      lastName: customers.lastName,
      mobile: customers.mobile,
      instagramHandle: customers.instagramHandle,
    })
    .from(orders)
    .innerJoin(customers, eq(customers.id, orders.customerId))
    .where(
      and(
        inArray(orders.status, statusesToShow(filters)),
        searchCondition(filters.q),
        filters.customerId
          ? eq(orders.customerId, filters.customerId)
          : undefined,
        filters.productId
          ? itemMatches(eq(orderItems.productId, filters.productId))
          : undefined,
        filters.categoryId
          ? itemMatches(eq(orderItems.categoryId, filters.categoryId))
          : undefined,
        filters.colourId
          ? itemMatches(eq(products.colourId, filters.colourId))
          : undefined,
        // The current (latest) shipment's partner, as the card and grouping show.
        filters.partnerId
          ? eq(
              db
                .select({ partner: shipments.deliveryPartnerId })
                .from(shipments)
                .where(eq(shipments.orderId, orders.id))
                .orderBy(desc(shipments.createdAt), desc(shipments.id))
                .limit(1),
              filters.partnerId,
            )
          : undefined,
        filters.orderFrom
          ? gte(orders.orderDate, filters.orderFrom)
          : undefined,
        filters.orderTo ? lte(orders.orderDate, filters.orderTo) : undefined,
        filters.promisedFrom
          ? gte(orders.promisedDate, filters.promisedFrom)
          : undefined,
        filters.promisedTo
          ? lte(orders.promisedDate, filters.promisedTo)
          : undefined,
        filters.overdue
          ? and(
              lt(orders.promisedDate, today),
              inArray(orders.status, [...OPEN_STATUSES]),
            )
          : undefined,
      ),
    )
    // Open orders first, soonest promised first; then closed ones, most recent first,
    // so years of delivered orders can't push today's work past the limit.
    .orderBy(
      sql`${orders.status} IN ${OPEN_STATUSES} DESC`,
      sql`CASE WHEN ${orders.status} IN ${OPEN_STATUSES} THEN ${orders.promisedDate} END ASC`,
      desc(orders.promisedDate),
      asc(orders.code),
    )
    .$dynamic();
  // Payment status comes from totals worked out in code (pricing.ts), so that filter
  // runs after loading: scan a bounded window (open orders first), then keep the
  // first DASHBOARD_LIMIT matches.
  const rows = await listQuery.limit(
    filters.payment ? PAYMENT_FILTER_SCAN_LIMIT : DASHBOARD_LIMIT,
  );

  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];
  const [items, stages, latestShipments, totals, paid] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        orderId: orderItems.orderId,
        productId: orderItems.productId,
        productName: products.name,
        colourName: listItems.name,
        quantity: orderItems.quantity,
        thumbnailId: productPhotos.id,
        categoryId: orderItems.categoryId,
        stageId: orderItems.productionStageId,
      })
      .from(orderItems)
      .innerJoin(products, eq(products.id, orderItems.productId))
      .leftJoin(listItems, eq(listItems.id, products.colourId))
      .leftJoin(
        productPhotos,
        and(
          eq(productPhotos.productId, products.id),
          eq(productPhotos.position, 0),
        ),
      )
      .where(inArray(orderItems.orderId, ids))
      .orderBy(asc(orderItems.position), asc(orderItems.createdAt)),
    db
      .select({
        id: productionStages.id,
        name: productionStages.name,
        position: productionStages.position,
        categoryId: productionStages.categoryId,
      })
      .from(productionStages)
      .where(
        inArray(
          productionStages.categoryId,
          db
            .selectDistinct({ id: orderItems.categoryId })
            .from(orderItems)
            .where(inArray(orderItems.orderId, ids)),
        ),
      )
      .orderBy(asc(productionStages.position)),
    // Each order's current shipment: the latest (as in src/db/order-status.ts).
    db
      .selectDistinctOn([shipments.orderId], {
        orderId: shipments.orderId,
        partnerId: shipments.deliveryPartnerId,
        partnerName: deliveryPartners.name,
        template: deliveryPartners.trackingUrlTemplate,
        awb: shipments.awb,
      })
      .from(shipments)
      .innerJoin(
        deliveryPartners,
        eq(deliveryPartners.id, shipments.deliveryPartnerId),
      )
      .where(inArray(shipments.orderId, ids))
      .orderBy(
        shipments.orderId,
        desc(shipments.createdAt),
        desc(shipments.id),
      ),
    totalsFor(rows),
    netPaidByOrder(ids),
  ]);

  const stagesOf = new Map<string, Stage[]>();
  for (const { categoryId, ...stage } of stages) {
    stagesOf.set(categoryId, [...(stagesOf.get(categoryId) ?? []), stage]);
  }
  const itemsOf = new Map<string, DashboardItem[]>();
  for (const item of items) {
    const own = stagesOf.get(item.categoryId) ?? [];
    const stage = own.find((s) => s.id === item.stageId) ?? {
      id: item.stageId,
      name: "Unknown stage",
      position: -1,
    };
    itemsOf.set(item.orderId, [
      ...(itemsOf.get(item.orderId) ?? []),
      {
        id: item.id,
        productId: item.productId,
        productName: item.productName,
        colourName: item.colourName,
        quantity: item.quantity,
        thumbnailUrl: item.thumbnailId ? photoUrl(item.thumbnailId) : null,
        categoryId: item.categoryId,
        stage,
        stages: own,
        finished: lastStage(own)?.id === stage.id,
      },
    ]);
  }
  const shipmentOf = new Map(latestShipments.map((s) => [s.orderId, s]));

  const cards: DashboardOrder[] = rows.map((row) => {
    const shipment = shipmentOf.get(row.id);
    return {
      id: row.id,
      code: row.code,
      status: row.status,
      priority: row.priority,
      orderDate: row.orderDate,
      promisedDate: row.promisedDate,
      total: totals.get(row.id)?.total ?? 0,
      paid: paid.get(row.id) ?? 0,
      customer: {
        id: row.customerId,
        name: customerName(row),
        mobile: row.mobile,
        instagramHandle: row.instagramHandle,
      },
      items: itemsOf.get(row.id) ?? [],
      hasShipment: shipment !== undefined,
      hasAwb: shipment?.awb != null,
      shipment: shipment
        ? {
            partnerId: shipment.partnerId,
            partnerName: shipment.partnerName,
            awb: shipment.awb,
            trackingUrl: trackingUrl(shipment.template, shipment.awb),
          }
        : null,
    };
  });
  return filters.payment
    ? cards
        .filter((o) => paymentSummary(o).state === filters.payment)
        .slice(0, DASHBOARD_LIMIT)
    : cards;
}

export type DashboardChoice = { id: string; name: string };

export type DashboardFilterChoices = {
  customers: DashboardChoice[];
  products: DashboardChoice[];
  categories: DashboardChoice[];
  colours: DashboardChoice[];
  partners: DashboardChoice[];
};

/** Dropdown choices for the dashboard filters: only what some order uses. */
export async function getDashboardFilterChoices(): Promise<DashboardFilterChoices> {
  await requireUser();
  const [customerRows, productRows, categoryRows, colourRows, partnerRows] =
    await Promise.all([
      db
        .select({
          id: customers.id,
          firstName: customers.firstName,
          lastName: customers.lastName,
        })
        .from(customers)
        .where(
          exists(
            db
              .select({ one: sql`1` })
              .from(orders)
              .where(eq(orders.customerId, customers.id)),
          ),
        )
        .orderBy(byName(customers.firstName), byName(customers.lastName)),
      db
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(
          exists(
            db
              .select({ one: sql`1` })
              .from(orderItems)
              .where(eq(orderItems.productId, products.id)),
          ),
        )
        .orderBy(byName(products.name)),
      db
        .select({ id: categories.id, name: categories.name })
        .from(categories)
        .where(
          exists(
            db
              .select({ one: sql`1` })
              .from(orderItems)
              .where(eq(orderItems.categoryId, categories.id)),
          ),
        )
        .orderBy(asc(categories.sortOrder), byName(categories.name)),
      db
        .select({ id: listItems.id, name: listItems.name })
        .from(listItems)
        .where(
          exists(
            db
              .select({ one: sql`1` })
              .from(orderItems)
              .innerJoin(products, eq(products.id, orderItems.productId))
              .where(eq(products.colourId, listItems.id)),
          ),
        )
        .orderBy(asc(listItems.sortOrder), byName(listItems.name)),
      db
        .select({ id: deliveryPartners.id, name: deliveryPartners.name })
        .from(deliveryPartners)
        .where(
          exists(
            db
              .select({ one: sql`1` })
              .from(shipments)
              .where(eq(shipments.deliveryPartnerId, deliveryPartners.id)),
          ),
        )
        .orderBy(
          asc(deliveryPartners.sortOrder),
          byName(deliveryPartners.name),
        ),
    ]);
  return {
    customers: customerRows.map((c) => ({ id: c.id, name: customerName(c) })),
    products: productRows,
    categories: categoryRows,
    colours: colourRows,
    partners: partnerRows,
  };
}
