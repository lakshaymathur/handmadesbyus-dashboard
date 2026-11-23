import { ChevronRight, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListSkeleton, PageHeader } from "@/components/page-header";
import { PageSection } from "@/components/page-section";
import { ShipListActions } from "@/features/shipments/components/ship-list-actions";
import { ShipmentFilterBar } from "@/features/shipments/components/shipment-filters";
import { parseShipmentFilters } from "@/features/shipments/list";
import {
  getDeliveryPartnerChoices,
  getPickupQueue,
  getShipmentList,
  SHIPMENT_LIST_LIMIT,
} from "@/features/shipments/queries";
import { SHIPMENT_STATUS_LABELS } from "@/features/shipments/schema";
import {
  formatShipList,
  shipListFilename,
} from "@/features/shipments/ship-list";
import { formatDateOnly, todayIST } from "@/lib/dates";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Shipping · HandMadesByUs" };

/** Shipping (§3.5): orders waiting for a docket, and every shipment. */
export default function ShipmentsPage({
  searchParams,
}: PageProps<"/shipments">) {
  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Shipping" back={{ href: "/more", label: "More" }} />
      <Suspense fallback={<ListSkeleton />}>
        <PickupQueue />
      </Suspense>
      <PageSection title="Shipments">
        {/* Filters come from the URL, so they're read inside <Suspense>. */}
        <Suspense fallback={<ListSkeleton />}>
          <ShipmentList searchParams={searchParams} />
        </Suspense>
      </PageSection>
    </section>
  );
}

async function PickupQueue() {
  const queue = await getPickupQueue();
  // "Today" (the list's date) belongs to the request, not to a prerender.
  await connection();
  const today = todayIST();
  const listText = formatShipList(queue, today);
  return (
    <div className="flex flex-col gap-3">
      <h2 className="font-heading text-lg font-semibold">
        Ready for pickup{" "}
        <span className="text-sm font-normal text-muted-foreground">
          {queue.length}
        </span>
      </h2>
      {queue.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No orders waiting for a docket.
        </p>
      ) : (
        <>
          <ShipListActions
            // A new list remounts it, so "Copied" always means this list.
            key={listText}
            text={listText}
            filename={shipListFilename(today)}
          />
          <ul className="divide-y rounded-lg border">
            {queue.map((o) => (
              <li key={o.orderId}>
                <Link
                  href={`/orders/${o.orderId}`}
                  className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-muted"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{o.orderCode}</span>
                    <span className="text-sm wrap-anywhere text-muted-foreground">
                      {o.customerName} · promised{" "}
                      {formatDateOnly(o.promisedDate)}
                    </span>
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {o.hasShipment ? "Docket added" : "Needs a docket"}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

async function ShipmentList({
  searchParams,
}: Pick<PageProps<"/shipments">, "searchParams">) {
  const filters = parseShipmentFilters(await searchParams);
  const [partners, list] = await Promise.all([
    getDeliveryPartnerChoices(),
    getShipmentList(filters),
  ]);
  return (
    <>
      <ShipmentFilterBar filters={filters} partners={partners} />
      {list.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">
          No shipments match.
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 p-3">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Link
                  href={`/orders/${s.orderId}`}
                  className="font-medium underline-offset-4 hover:underline"
                >
                  {s.orderCode}
                </Link>
                <span className="text-sm wrap-anywhere text-muted-foreground">
                  {s.customerName}
                </span>
                <span className="ml-auto text-sm">
                  {SHIPMENT_STATUS_LABELS[s.status]}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 text-sm">
                <span>
                  {s.partnerName}
                  {s.aggregatorName && (
                    <span className="text-muted-foreground">
                      {" "}
                      via {s.aggregatorName}
                    </span>
                  )}
                </span>
                {s.awb &&
                  (s.trackingUrl ? (
                    <a
                      href={s.trackingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-8 items-center gap-1 text-primary underline-offset-4 hover:underline"
                    >
                      {s.awb}
                      <ExternalLink className="size-3" aria-hidden />
                      <span className="sr-only">
                        (track, opens in a new tab)
                      </span>
                    </a>
                  ) : (
                    <span className="text-muted-foreground">{s.awb}</span>
                  ))}
                <span className="ml-auto">{formatMoney(s.shippingCost)}</span>
              </div>
              <span className="text-xs text-muted-foreground">
                {s.dispatchDate
                  ? `Dispatched ${formatDateOnly(s.dispatchDate)}`
                  : "Not dispatched yet"}
                {s.deliveredDate &&
                  ` · delivered ${formatDateOnly(s.deliveredDate)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {list.length === SHIPMENT_LIST_LIMIT && (
        <p className="text-center text-sm text-muted-foreground">
          Showing the {SHIPMENT_LIST_LIMIT} newest. Filter to find others.
        </p>
      )}
    </>
  );
}
