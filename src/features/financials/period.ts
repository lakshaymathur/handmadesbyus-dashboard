import {
  daysBetween,
  formatDateOnly,
  formatYearMonth,
  monthOf,
  monthRange,
  shiftMonth,
  type DateOnly,
} from "@/lib/dates";
import { dateParam, oneParam } from "@/lib/url-params";

// The Financials page's period (§3.6): this month, last month or a custom range, kept
// in the URL. Calendar months are IST months, as `today` is an IST date.

export const PERIOD_KINDS = ["this-month", "last-month", "custom"] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

export type Period = {
  kind: PeriodKind;
  /** Inclusive. */
  from: DateOnly;
  /** Inclusive. */
  to: DateOnly;
  label: string;
};

/** The longest custom range, so one page load can't sum decades by mistake. */
export const MAX_CUSTOM_DAYS = 3 * 366;

type Params = Record<string, string | string[] | undefined>;

function monthPeriod(kind: PeriodKind, month: string): Period {
  return { kind, ...monthRange(month), label: formatYearMonth(month) };
}

/**
 * /financials?period=last-month, or ?period=custom&from=…&to=…. Anything missing or
 * invalid (a custom range without both dates, backwards, or too long) is this month.
 */
export function parsePeriod(params: Params, today: DateOnly): Period {
  const thisMonth = monthOf(today);
  const kind = oneParam(params.period);
  if (kind === "last-month") {
    return monthPeriod("last-month", shiftMonth(thisMonth, -1));
  }
  if (kind === "custom") {
    const from = dateParam(params.from);
    const to = dateParam(params.to);
    if (from && to && from <= to && daysBetween(from, to) < MAX_CUSTOM_DAYS) {
      return {
        kind: "custom",
        from,
        to,
        label: `${formatDateOnly(from)} – ${formatDateOnly(to)}`,
      };
    }
  }
  return monthPeriod("this-month", thisMonth);
}

/** The page's URL for a period. */
export function periodUrl(
  kind: PeriodKind,
  range?: { from: DateOnly; to: DateOnly },
): string {
  if (kind === "this-month") return "/financials";
  if (kind === "last-month") return "/financials?period=last-month";
  const params = new URLSearchParams({ period: "custom" });
  if (range) {
    params.set("from", range.from);
    params.set("to", range.to);
  }
  return `/financials?${params.toString()}`;
}
