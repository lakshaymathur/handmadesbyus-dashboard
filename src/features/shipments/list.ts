import type { DateOnly } from "@/lib/dates";
import { dateParam, idParam, oneParam } from "@/lib/url-params";
import { SHIPMENT_STATUSES, type ShipmentStatus } from "./schema";

// The shipping screen's filters (§3.5), kept in the URL like the order dashboard's.

export type ShipmentListFilters = {
  partnerId?: string;
  status?: ShipmentStatus;
  /** Dispatch date range. */
  from?: DateOnly;
  to?: DateOnly;
};

type Params = Record<string, string | string[] | undefined>;

/** Filters from /shipments?partner=…&status=…&from=…&to=…; junk is ignored. */
export function parseShipmentFilters(params: Params): ShipmentListFilters {
  const status = oneParam(params.status);
  return {
    partnerId: idParam(params.partner),
    status: SHIPMENT_STATUSES.find((s) => s === status),
    from: dateParam(params.from),
    to: dateParam(params.to),
  };
}

/** The shipping screen's URL for these filters. */
export function shipmentsUrl(filters: ShipmentListFilters): string {
  const params = new URLSearchParams();
  if (filters.partnerId) params.set("partner", filters.partnerId);
  if (filters.status) params.set("status", filters.status);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const query = params.toString();
  return query ? `/shipments?${query}` : "/shipments";
}
