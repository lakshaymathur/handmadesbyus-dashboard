import { daysBetween, type DateOnly } from "@/lib/dates";
import {
  PAYMENT_STATE_LABELS,
  PAYMENT_STATES,
  paymentSummary,
  type PaymentState,
  type PaymentSummary,
} from "@/features/payments/balance";
import { formatMoney } from "@/lib/money";
import { dateParam, idParam, oneParam } from "@/lib/url-params";
import {
  OPEN_STATUSES,
  ORDER_STATUSES,
  orderStageAdvance,
  STATUS_LABELS,
  statusChangeProblem,
  type OrderStatus,
  type Stage,
} from "./lifecycle";

// The order dashboard (§3.1): filters kept in the URL, grouping, card wording and the
// card's quick action. No database access; queries.ts loads DashboardOrder rows.

/** Shown unless the filter says otherwise (§3.1: hide Delivered and Cancelled). */
export const DEFAULT_STATUSES: readonly OrderStatus[] = ORDER_STATUSES.filter(
  (s) => s !== "delivered" && s !== "cancelled",
);

export const GROUP_BYS = [
  "none",
  "status",
  "promised",
  "customer",
  "product",
  "payment",
  "partner",
] as const;
export type GroupBy = (typeof GROUP_BYS)[number];

export const GROUP_LABELS: Record<GroupBy, string> = {
  none: "No grouping",
  status: "Status",
  promised: "Promised date",
  customer: "Customer",
  product: "Product",
  payment: "Payment",
  partner: "Delivery partner",
};

export const VIEWS = ["cards", "board"] as const;
export type DashboardView = (typeof VIEWS)[number];

export type DashboardFilters = {
  q: string;
  /** Statuses to show, in lifecycle order. */
  statuses: OrderStatus[];
  customerId?: string;
  productId?: string;
  categoryId?: string;
  colourId?: string;
  partnerId?: string;
  payment?: PaymentState;
  orderFrom?: DateOnly;
  orderTo?: DateOnly;
  promisedFrom?: DateOnly;
  promisedTo?: DateOnly;
  overdue: boolean;
  group: GroupBy;
  view: DashboardView;
};

export const DEFAULT_FILTERS: DashboardFilters = {
  q: "",
  statuses: [...DEFAULT_STATUSES],
  overdue: false,
  group: "none",
  view: "cards",
};

/** Search text is cut to this length (it goes into ILIKE patterns). */
export const MAX_QUERY_LENGTH = 100;

type Params = Record<string, string | string[] | undefined>;

function sameStatuses(a: readonly OrderStatus[], b: readonly OrderStatus[]) {
  return a.length === b.length && a.every((s) => b.includes(s));
}

/** Statuses from "in_production,on_hold" or "all"; the default when nothing valid. */
function statusesParam(value: unknown): OrderStatus[] {
  const v = oneParam(value);
  if (v === "all") return [...ORDER_STATUSES];
  const picked = new Set(v?.split(",") ?? []);
  const statuses = ORDER_STATUSES.filter((s) => picked.has(s));
  return statuses.length > 0 ? statuses : [...DEFAULT_STATUSES];
}

/**
 * Filters from the dashboard URL. Anything unrecognised is ignored, so an old or
 * hand-edited link still shows something.
 */
export function parseDashboardFilters(params: Params): DashboardFilters {
  const group = oneParam(params.group);
  const view = oneParam(params.view);
  return {
    q: (oneParam(params.q) ?? "").trim().slice(0, MAX_QUERY_LENGTH),
    statuses: statusesParam(params.status),
    customerId: idParam(params.customer),
    productId: idParam(params.product),
    categoryId: idParam(params.category),
    colourId: idParam(params.colour),
    partnerId: idParam(params.partner),
    payment: PAYMENT_STATES.find((p) => p === oneParam(params.payment)),
    orderFrom: dateParam(params.orderFrom),
    orderTo: dateParam(params.orderTo),
    promisedFrom: dateParam(params.promisedFrom),
    promisedTo: dateParam(params.promisedTo),
    overdue: oneParam(params.overdue) === "1",
    group: GROUP_BYS.find((g) => g === group) ?? "none",
    view: VIEWS.find((v) => v === view) ?? "cards",
  };
}

/** The dashboard URL for these filters (defaults left out, so links stay short). */
export function dashboardUrl(filters: DashboardFilters): string {
  const params = new URLSearchParams();
  if (filters.q) params.set("q", filters.q);
  if (!sameStatuses(filters.statuses, DEFAULT_STATUSES)) {
    params.set(
      "status",
      sameStatuses(filters.statuses, ORDER_STATUSES)
        ? "all"
        : ORDER_STATUSES.filter((s) => filters.statuses.includes(s)).join(","),
    );
  }
  const optional = [
    ["customer", filters.customerId],
    ["product", filters.productId],
    ["category", filters.categoryId],
    ["colour", filters.colourId],
    ["partner", filters.partnerId],
    ["payment", filters.payment],
    ["orderFrom", filters.orderFrom],
    ["orderTo", filters.orderTo],
    ["promisedFrom", filters.promisedFrom],
    ["promisedTo", filters.promisedTo],
  ] as const;
  for (const [key, value] of optional) if (value) params.set(key, value);
  if (filters.overdue) params.set("overdue", "1");
  if (filters.group !== "none") params.set("group", filters.group);
  if (filters.view !== "cards") params.set("view", filters.view);
  const query = params.toString();
  return query ? `/orders?${query}` : "/orders";
}

/**
 * The statuses to load. A search with the status chips untouched looks at every order
 * (§3.1: one box finds any order), delivered and cancelled included.
 */
export function statusesToShow(filters: DashboardFilters): OrderStatus[] {
  return filters.q && sameStatuses(filters.statuses, DEFAULT_STATUSES)
    ? [...ORDER_STATUSES]
    : filters.statuses;
}

/** How many filters differ from the defaults, beyond search, statuses and view. */
export function extraFilterCount(filters: DashboardFilters): number {
  return [
    filters.customerId,
    filters.productId,
    filters.categoryId,
    filters.colourId,
    filters.partnerId,
    filters.payment,
    filters.orderFrom || filters.orderTo,
    filters.promisedFrom || filters.promisedTo,
    filters.overdue,
  ].filter(Boolean).length;
}

// --- Cards ----------------------------------------------------------------------

export type DashboardItem = {
  id: string;
  productId: string;
  productName: string;
  colourName: string | null;
  quantity: number;
  thumbnailUrl: string | null;
  categoryId: string;
  stage: Stage;
  stages: Stage[];
  finished: boolean;
};

export type DashboardOrder = {
  id: string;
  code: string;
  status: OrderStatus;
  priority: "normal" | "urgent";
  orderDate: DateOnly;
  promisedDate: DateOnly;
  total: number;
  /** Net paid (payments minus refunds). */
  paid: number;
  customer: {
    id: string;
    name: string;
    mobile: string;
    instagramHandle: string | null;
  };
  items: DashboardItem[];
  hasShipment: boolean;
  hasAwb: boolean;
  /** The current (latest) shipment, if any. */
  shipment: {
    partnerId: string;
    partnerName: string;
    awb: string | null;
    trackingUrl: string | null;
  } | null;
};

/** Paid / due for a card (§3.1 "₹1,200 · ₹500 due"). */
export function orderPayment(order: DashboardOrder): PaymentSummary {
  return paymentSummary(order);
}

/**
 * Whether the card offers "Record payment" (money still due) or "Record refund" (money
 * owed back). Nothing once it's settled.
 */
export function offersPayment(order: DashboardOrder): boolean {
  return orderPayment(order).due !== 0;
}

/** "₹500 due", "Paid", "₹200 refund due"; null for a cancelled order with nothing kept. */
export function paymentLabel(order: DashboardOrder): string | null {
  const { due, state } = orderPayment(order);
  if (order.status === "cancelled" && due === 0) return null;
  if (state === "paid") return "Paid";
  if (state === "refund_due") return `${formatMoney(-due)} refund due`;
  return `${formatMoney(due)} due`;
}

/** The promised date relative to today: "today", "tomorrow", "in 3 days", "2 days late". */
export function relativeDue(promised: DateOnly, today: DateOnly): string {
  const days = daysBetween(today, promised);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days > 1) return `in ${days} days`;
  return days === -1 ? "1 day late" : `${-days} days late`;
}

/** "2× Square Box – Red": the product (with colour, unless the name already says it). */
export function itemLabel(item: {
  productName: string;
  colourName: string | null;
  quantity: number;
}): string {
  const colour =
    item.colourName &&
    !item.productName.toLowerCase().includes(item.colourName.toLowerCase())
      ? ` – ${item.colourName}`
      : "";
  return `${item.quantity}× ${item.productName}${colour}`;
}

/** Production on the card: one stage name, or "x of y items finished". */
export function productionSummary(items: DashboardItem[]): string | null {
  const first = items[0];
  if (!first) return null;
  const oneCategory = new Set(items.map((i) => i.categoryId)).size === 1;
  const sameStage = items.every((i) => i.stage.id === first.stage.id);
  if (oneCategory && sameStage) {
    return first.finished ? `${first.stage.name} (finished)` : first.stage.name;
  }
  const finished = items.filter((i) => i.finished).length;
  return `${finished} of ${items.length} items finished`;
}

export type QuickAction =
  | {
      kind: "stage";
      label: string;
      moves: { itemId: string; stageId: string }[];
    }
  | { kind: "status"; label: string; to: OrderStatus };

/** The status after this one in the usual flow, for "Advance to next status". */
const NEXT_STATUS: Partial<Record<OrderStatus, OrderStatus>> = {
  in_production: "ready_for_pickup",
  ready_for_pickup: "docket_raised",
  docket_raised: "in_transit",
  in_transit: "delivered",
  on_hold: "in_production",
};

/**
 * The card's "Advance" button (§3.1), or null when there's nothing to do in one tap.
 * In production: the next production stage (one-category orders), then Ready for
 * pickup once every item is finished. After that, the next fulfilment status when its
 * rule is already met (a shipment for Docket raised, an AWB for In transit). On hold
 * resumes production. Mixed-category orders advance items on the order page.
 */
export function quickAction(order: DashboardOrder): QuickAction | null {
  const finishedItems = order.items.filter((i) => i.finished).length;
  if (order.status === "in_production" && finishedItems < order.items.length) {
    const advance = orderStageAdvance(order.items);
    return advance
      ? {
          kind: "stage",
          label: `${advance.sameStage ? "Next stage" : "Bring all to"}: ${advance.target.name}`,
          moves: advance.moves,
        }
      : null;
  }
  const to = NEXT_STATUS[order.status];
  if (!to) return null;
  const problem = statusChangeProblem(
    order.status,
    { to },
    {
      itemCount: order.items.length,
      finishedItems,
      hasShipment: order.hasShipment,
      hasAwb: order.hasAwb,
    },
  );
  if (problem) return null;
  const label =
    to === "in_production"
      ? "Resume production"
      : `Mark ${STATUS_LABELS[to].toLowerCase()}`;
  return { kind: "status", label, to };
}

// --- Grouping -------------------------------------------------------------------

/** The partner group's key for orders without a shipment. */
const NO_PARTNER = "no-partner";

export type OrderGroup = {
  key: string;
  label: string;
  orders: DashboardOrder[];
};

/**
 * "Today / This week / Later" (§3.1), with Overdue first and closed orders from the
 * past (delivered, cancelled…) last. Week = the next 7 days.
 */
function promisedBucket(
  order: DashboardOrder,
  today: DateOnly,
): { key: string; label: string; rank: number } {
  const days = daysBetween(today, order.promisedDate);
  if (days < 0) {
    // Only an order still being worked on is overdue (§2.6).
    return OPEN_STATUSES.includes(order.status)
      ? { key: "overdue", label: "Overdue", rank: 0 }
      : { key: "earlier", label: "Earlier", rank: 4 };
  }
  if (days === 0) return { key: "today", label: "Today", rank: 1 };
  if (days <= 7) return { key: "week", label: "This week", rank: 2 };
  return { key: "later", label: "Later", rank: 3 };
}

/**
 * Orders split into groups, each keeping the list's order (promised date). Status groups
 * follow the lifecycle; promised-date groups run Overdue → Later; customer and product
 * groups are by name. An order with several products appears under each of them.
 */
export function groupOrders(
  orders: DashboardOrder[],
  by: GroupBy,
  today: DateOnly,
): OrderGroup[] {
  if (by === "none") return [{ key: "all", label: "", orders }];
  const groups = new Map<
    string,
    { label: string; rank: number | string; orders: DashboardOrder[] }
  >();
  const add = (
    key: string,
    label: string,
    rank: number | string,
    order: DashboardOrder,
  ) => {
    const group = groups.get(key) ?? { label, rank, orders: [] };
    group.orders.push(order);
    groups.set(key, group);
  };
  for (const order of orders) {
    switch (by) {
      case "status":
        add(
          order.status,
          STATUS_LABELS[order.status],
          ORDER_STATUSES.indexOf(order.status),
          order,
        );
        break;
      case "promised": {
        const bucket = promisedBucket(order, today);
        add(bucket.key, bucket.label, bucket.rank, order);
        break;
      }
      case "customer":
        add(
          order.customer.id,
          order.customer.name,
          order.customer.name.toLowerCase(),
          order,
        );
        break;
      case "payment": {
        const { state } = orderPayment(order);
        add(
          state,
          PAYMENT_STATE_LABELS[state],
          PAYMENT_STATES.indexOf(state),
          order,
        );
        break;
      }
      case "partner":
        if (order.shipment) {
          add(
            order.shipment.partnerId,
            order.shipment.partnerName,
            order.shipment.partnerName.toLowerCase(),
            order,
          );
        } else {
          add(NO_PARTNER, "No shipment yet", "", order);
        }
        break;
      case "product": {
        const seen = new Set<string>();
        for (const item of order.items) {
          if (seen.has(item.productId)) continue;
          seen.add(item.productId);
          add(
            item.productId,
            item.productName,
            item.productName.toLowerCase(),
            order,
          );
        }
        break;
      }
    }
  }
  return [...groups.entries()]
    .sort(
      ([keyA, a], [keyB, b]) =>
        // "No shipment yet" goes after the partners.
        Number(keyA === NO_PARTNER) - Number(keyB === NO_PARTNER) ||
        (typeof a.rank === "number" && typeof b.rank === "number"
          ? a.rank - b.rank
          : String(a.rank).localeCompare(String(b.rank), "en-IN")),
    )
    .map(([key, g]) => ({ key, label: g.label, orders: g.orders }));
}
