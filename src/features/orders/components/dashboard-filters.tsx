"use client";

import {
  LayoutGrid,
  Search,
  SlidersHorizontal,
  SquareKanban,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";
import { selectClass } from "@/components/form-fields";
import { Input } from "@/components/ui/input";
import { isPlainClick } from "@/lib/is-plain-click";
import { cn } from "@/lib/utils";
import {
  dashboardUrl,
  DEFAULT_FILTERS,
  extraFilterCount,
  GROUP_BYS,
  GROUP_LABELS,
  MAX_QUERY_LENGTH,
  type DashboardFilters,
  type DashboardView,
} from "../dashboard";
import {
  PAYMENT_STATE_LABELS,
  PAYMENT_STATES,
} from "@/features/payments/balance";
import { ORDER_STATUSES, STATUS_LABELS } from "../lifecycle";
import type { DashboardFilterChoices } from "../queries";

const inputClass = cn(selectClass, "h-10");

/**
 * Typing a year into a date field passes through 0002, 0020, 0202…: only act on
 * a cleared field or a plausible year, not on every keystroke.
 */
function settledDate(value: string): string | undefined | null {
  if (value === "") return undefined;
  return /^(19|20)\d{2}-/.test(value) ? value : null;
}

/**
 * Search, status chips, more filters, group-by and the cards/board switch (§3.1). Every
 * choice lives in the URL, so a view can be bookmarked or shared.
 */
export function DashboardFilterBar({
  filters,
  choices,
}: {
  filters: DashboardFilters;
  choices: DashboardFilterChoices;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // Show the new choice at once; the list catches up when the page has loaded.
  const [shown, setShown] = useOptimistic(filters);
  const [moreOpen, setMoreOpen] = useState(extraFilterCount(filters) > 0);

  function apply(next: DashboardFilters) {
    startTransition(() => {
      setShown(next);
      router.replace(dashboardUrl(next), { scroll: false });
    });
  }

  function toggleStatus(status: (typeof ORDER_STATUSES)[number]) {
    const statuses = shown.statuses.includes(status)
      ? shown.statuses.filter((s) => s !== status)
      : ORDER_STATUSES.filter(
          (s) => s === status || shown.statuses.includes(s),
        );
    // Nothing ticked would show nothing: treat it as "back to the default".
    apply({
      ...shown,
      statuses: statuses.length > 0 ? statuses : DEFAULT_FILTERS.statuses,
    });
  }

  const select = (
    key: "customerId" | "productId" | "categoryId" | "colourId" | "partnerId",
    label: string,
    options: { id: string; name: string }[],
  ) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <select
        value={shown[key] ?? ""}
        onChange={(e) =>
          apply({ ...shown, [key]: e.target.value || undefined })
        }
        className={inputClass}
      >
        <option value="">All</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );

  const dateRange = (
    label: string,
    from: "orderFrom" | "promisedFrom",
    to: "orderTo" | "promisedTo",
  ) => (
    <fieldset className="flex min-w-0 flex-col gap-1 text-sm">
      <legend className="mb-1 text-muted-foreground">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        <input
          type="date"
          aria-label={`${label} from`}
          value={shown[from] ?? ""}
          max={shown[to]}
          onChange={(e) => {
            const value = settledDate(e.target.value);
            if (value !== null) apply({ ...shown, [from]: value });
          }}
          className={inputClass}
        />
        <input
          type="date"
          aria-label={`${label} to`}
          value={shown[to] ?? ""}
          min={shown[from]}
          onChange={(e) => {
            const value = settledDate(e.target.value);
            if (value !== null) apply({ ...shown, [to]: value });
          }}
          className={inputClass}
        />
      </div>
    </fieldset>
  );

  const extra = extraFilterCount(shown);
  const changed = dashboardUrl({ ...shown, view: "cards" }) !== "/orders";

  return (
    <div className="flex flex-col gap-3" aria-busy={pending || undefined}>
      <form
        role="search"
        action="/orders"
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          const q = new FormData(e.currentTarget).get("q");
          apply({
            ...shown,
            q: (typeof q === "string" ? q : "")
              .trim()
              .slice(0, MAX_QUERY_LENGTH),
          });
        }}
      >
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden
        />
        <Input
          key={filters.q}
          type="search"
          name="q"
          defaultValue={shown.q}
          maxLength={MAX_QUERY_LENGTH}
          placeholder="Order code, name, mobile or @handle"
          aria-label="Search orders"
          autoComplete="off"
          enterKeyHint="search"
          className="h-11 pl-9"
        />
      </form>

      <div
        role="group"
        aria-label="Statuses"
        className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1"
      >
        {ORDER_STATUSES.map((status) => {
          const on = shown.statuses.includes(status);
          return (
            <button
              key={status}
              type="button"
              aria-pressed={on}
              onClick={() => toggleStatus(status)}
              className={cn(
                "h-9 shrink-0 rounded-full border px-3 text-sm whitespace-nowrap",
                on
                  ? "border-foreground bg-foreground text-background"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {STATUS_LABELS[status]}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={moreOpen}
          aria-controls="more-filters"
          onClick={() => setMoreOpen((o) => !o)}
          className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm aria-expanded:bg-muted"
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Filters{extra > 0 && ` (${extra})`}
        </button>
        <label className="flex min-w-0 flex-1 items-center gap-1.5 text-sm sm:flex-none">
          <span className="sr-only sm:not-sr-only sm:text-muted-foreground">
            Group by
          </span>
          <select
            aria-label="Group by"
            value={shown.group}
            disabled={shown.view === "board"}
            onChange={(e) =>
              apply({
                ...shown,
                group: GROUP_BYS.find((g) => g === e.target.value) ?? "none",
              })
            }
            className={cn(inputClass, "min-w-0 sm:w-auto")}
          >
            {GROUP_BYS.map((g) => (
              <option key={g} value={g}>
                {g === "none"
                  ? GROUP_LABELS[g]
                  : `By ${GROUP_LABELS[g].toLowerCase()}`}
              </option>
            ))}
          </select>
        </label>
        <ViewSwitch shown={shown} apply={apply} />
      </div>

      {moreOpen && (
        <div
          id="more-filters"
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2"
        >
          {select("customerId", "Customer", choices.customers)}
          {select("productId", "Product", choices.products)}
          {select("categoryId", "Category", choices.categories)}
          {select("colourId", "Colour", choices.colours)}
          {select("partnerId", "Delivery partner", choices.partners)}
          <label className="flex min-w-0 flex-col gap-1 text-sm">
            <span className="text-muted-foreground">Payment</span>
            <select
              value={shown.payment ?? ""}
              onChange={(e) =>
                apply({
                  ...shown,
                  payment: PAYMENT_STATES.find((p) => p === e.target.value),
                })
              }
              className={inputClass}
            >
              <option value="">All</option>
              {PAYMENT_STATES.map((p) => (
                <option key={p} value={p}>
                  {PAYMENT_STATE_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          {dateRange("Order date", "orderFrom", "orderTo")}
          {dateRange("Promised date", "promisedFrom", "promisedTo")}
          <label className="flex h-10 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={shown.overdue}
              onChange={(e) => apply({ ...shown, overdue: e.target.checked })}
              className="size-5"
            />
            Overdue only
          </label>
        </div>
      )}

      {changed && (
        <Link
          href={dashboardUrl({ ...DEFAULT_FILTERS, view: shown.view })}
          replace
          scroll={false}
          onClick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            apply({ ...DEFAULT_FILTERS, view: shown.view });
          }}
          className="flex h-9 w-fit items-center text-sm underline"
        >
          Clear filters
        </Link>
      )}
    </div>
  );
}

const VIEW_OPTIONS: {
  view: DashboardView;
  label: string;
  icon: typeof LayoutGrid;
}[] = [
  { view: "cards", label: "Cards", icon: LayoutGrid },
  { view: "board", label: "Board", icon: SquareKanban },
];

function ViewSwitch({
  shown,
  apply,
}: {
  shown: DashboardFilters;
  apply: (next: DashboardFilters) => void;
}) {
  return (
    <div
      role="group"
      aria-label="View"
      className="ml-auto flex shrink-0 rounded-lg border p-0.5 text-sm"
    >
      {VIEW_OPTIONS.map(({ view, label, icon: Icon }) => (
        <Link
          key={view}
          href={dashboardUrl({ ...shown, view })}
          replace
          scroll={false}
          aria-current={shown.view === view ? "true" : undefined}
          onClick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            apply({ ...shown, view });
          }}
          className={cn(
            "flex h-9 items-center gap-1.5 rounded-md px-3",
            shown.view === view
              ? "bg-foreground text-background"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
          <span className="max-sm:sr-only">{label}</span>
        </Link>
      ))}
    </div>
  );
}
