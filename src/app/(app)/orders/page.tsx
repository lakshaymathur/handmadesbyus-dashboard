import { Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { DashboardFilterBar } from "@/features/orders/components/dashboard-filters";
import { KanbanBoard } from "@/features/orders/components/kanban-board";
import { OrderCard } from "@/features/orders/components/order-card";
import {
  dashboardUrl,
  DEFAULT_FILTERS,
  groupOrders,
  parseDashboardFilters,
  statusesToShow,
} from "@/features/orders/dashboard";
import {
  DASHBOARD_LIMIT,
  getDashboardFilterChoices,
  getDashboardOrders,
} from "@/features/orders/queries";
import { getGeneralSettings } from "@/features/settings/queries";
import { todayIST } from "@/lib/dates";

export const metadata: Metadata = { title: "Orders · HandMadesByUs" };

/** The order dashboard (§3.1): home of the app. */
export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <section data-page="wide" className="flex flex-col gap-4">
      <PageHeader
        title="Orders"
        action={
          <Link
            href="/orders/new"
            className={buttonVariants({ className: "h-11" })}
          >
            <Plus aria-hidden />
            New order
          </Link>
        }
      />
      {/* Filters come from the URL, so they're read inside <Suspense>. */}
      <Suspense fallback={<DashboardSkeleton />}>
        <Dashboard searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      <div className="h-11 animate-pulse rounded-lg bg-muted" />
      <div className="h-9 animate-pulse rounded-lg bg-muted" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-44 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    </div>
  );
}

async function Dashboard({
  searchParams,
}: Pick<PageProps<"/orders">, "searchParams">) {
  const filters = parseDashboardFilters(await searchParams);
  // "Today" belongs to the request, not to a prerender.
  await connection();
  const today = todayIST();
  // Independent: load the dropdowns, the orders and the due-soon threshold together.
  const [choices, orders, settings] = await Promise.all([
    getDashboardFilterChoices(),
    getDashboardOrders(filters, today),
    getGeneralSettings(),
  ]);
  const cardProps = { today, dueSoonDays: settings.dueSoonDays };
  const unfiltered =
    dashboardUrl({ ...filters, view: "cards" }) ===
    dashboardUrl(DEFAULT_FILTERS);

  return (
    <>
      <DashboardFilterBar filters={filters} choices={choices} />
      {orders.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">
          {unfiltered ? (
            <>
              No open orders.{" "}
              <Link href="/orders/new" className="underline">
                Add one
              </Link>
            </>
          ) : (
            "No orders match these filters."
          )}
        </p>
      ) : filters.view === "board" ? (
        <KanbanBoard
          orders={orders}
          statuses={statusesToShow(filters)}
          {...cardProps}
        />
      ) : (
        <div className="flex flex-col gap-5">
          {groupOrders(orders, filters.group, today).map((group) => (
            <section
              key={group.key}
              aria-label={group.label || undefined}
              className="flex flex-col gap-2"
            >
              {group.label && (
                <h2 className="flex items-baseline gap-2 font-medium">
                  {group.label}
                  <span className="text-sm text-muted-foreground">
                    {group.orders.length}
                  </span>
                </h2>
              )}
              <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {group.orders.map((order) => (
                  <li key={order.id}>
                    <OrderCard order={order} {...cardProps} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {orders.length === DASHBOARD_LIMIT && (
        <p className="text-center text-sm text-muted-foreground">
          Showing the first {DASHBOARD_LIMIT}. Filter or search to narrow it.
        </p>
      )}
    </>
  );
}
