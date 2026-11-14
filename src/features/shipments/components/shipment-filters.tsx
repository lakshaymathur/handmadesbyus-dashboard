"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { selectClass } from "@/components/form-fields";
import { isPlainClick } from "@/lib/is-plain-click";
import { settledDateInput } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { shipmentsUrl, type ShipmentListFilters } from "../list";
import type { ShipmentChoice } from "../queries";
import { SHIPMENT_STATUS_LABELS, SHIPMENT_STATUSES } from "../schema";

const inputClass = cn(selectClass, "h-10");

/** Partner, status and dispatch-date filters for the shipping screen (§3.5). */
export function ShipmentFilterBar({
  filters,
  partners,
}: {
  filters: ShipmentListFilters;
  partners: ShipmentChoice[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(filters);

  function apply(next: ShipmentListFilters) {
    startTransition(() => {
      setShown(next);
      router.replace(shipmentsUrl(next), { scroll: false });
    });
  }

  const date = (key: "from" | "to", label: string) => (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="date"
        value={shown[key] ?? ""}
        onChange={(e) => {
          const value = settledDateInput(e.target.value);
          if (value !== null) apply({ ...shown, [key]: value });
        }}
        className={inputClass}
      />
    </label>
  );

  const filtered = shipmentsUrl(shown) !== "/shipments";

  return (
    <div className="flex flex-col gap-2" aria-busy={pending || undefined}>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Partner</span>
          <select
            value={shown.partnerId ?? ""}
            onChange={(e) =>
              apply({ ...shown, partnerId: e.target.value || undefined })
            }
            className={inputClass}
          >
            <option value="">All</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.active ? p.name : `${p.name} (inactive)`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-muted-foreground">Status</span>
          <select
            value={shown.status ?? ""}
            onChange={(e) =>
              apply({
                ...shown,
                status: SHIPMENT_STATUSES.find((s) => s === e.target.value),
              })
            }
            className={inputClass}
          >
            <option value="">All</option>
            {SHIPMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {SHIPMENT_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        {date("from", "Dispatched from")}
        {date("to", "Dispatched to")}
      </div>
      {filtered && (
        <Link
          href="/shipments"
          replace
          scroll={false}
          onClick={(e) => {
            if (!isPlainClick(e)) return;
            e.preventDefault();
            apply({});
          }}
          className="flex h-9 w-fit items-center text-sm underline"
        >
          Clear filters
        </Link>
      )}
    </div>
  );
}
