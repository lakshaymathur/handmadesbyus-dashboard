import { z } from "zod";

// Two kinds of dates:
// - Moments (created_at, status changes): JS Date / timestamptz, shown in IST.
// - Calendar dates (delivered date, expense date): "YYYY-MM-DD" strings, like Postgres
//   `date` columns. They have no time zone, so they never shift by a day.

export const TIME_ZONE = "Asia/Kolkata";

/** A calendar date as "YYYY-MM-DD". */
export type DateOnly = string;

const dateFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const dateTimeFormat = new Intl.DateTimeFormat("en-IN", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const partsFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function assertValid(date: Date): void {
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid date");
}

/** A moment as DD/MM/YYYY in IST: 13/11/2026. */
export function formatDate(date: Date): string {
  assertValid(date);
  return dateFormat.format(date);
}

/** A moment as DD/MM/YYYY and time in IST: 13/11/2026, 3:45 pm. */
export function formatDateTime(date: Date): string {
  assertValid(date);
  return dateTimeFormat.format(date);
}

/** The IST calendar date of a moment: 2026-11-12T20:00Z → "2026-11-13". */
export function toDateOnly(date: Date): DateOnly {
  assertValid(date);
  return partsFormat.format(date); // en-CA formats as YYYY-MM-DD
}

/** Today's date in India. */
export function todayIST(now: Date = new Date()): DateOnly {
  return toDateOnly(now);
}

/** IST year and month (1–12) of a moment. Used for order IDs (HMU-YYMM-####). */
export function istYearMonth(date: Date): { year: number; month: number } {
  const [year, month] = toDateOnly(date).split("-").map(Number);
  return { year: year ?? 0, month: month ?? 0 };
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DISPLAY_DATE = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

function toIso(year: number, month: number, day: number): DateOnly {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** True for a real calendar date written as YYYY-MM-DD (rejects 2026-02-30). */
export function isDateOnly(value: string): value is DateOnly {
  const m = ISO_DATE.exec(value);
  return !!m && isRealDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: DateOnly, to: DateOnly): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86_400_000,
  );
}

/**
 * A date input's value while someone types into it: "" (cleared) → undefined, a
 * plausible year → the date, anything else → null (still typing: 0002, 0020, 0202…).
 * Lets filters act on each change without navigating per keystroke.
 */
export function settledDateInput(value: string): DateOnly | undefined | null {
  if (value === "") return undefined;
  return /^(19|20)\d{2}-/.test(value) && isDateOnly(value) ? value : null;
}

/** "2026-11-13" → "13/11/2026". */
export function formatDateOnly(date: DateOnly): string {
  if (!isDateOnly(date)) throw new RangeError(`Not a YYYY-MM-DD date: ${date}`);
  const [y, m, d] = date.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Reads a date as people in India write it (day first): "13/11/2026", "3/1/2026",
 * "13-11-2026". Returns "YYYY-MM-DD", or null if it isn't a real date.
 */
export function parseDisplayDate(text: string): DateOnly | null {
  const m = DISPLAY_DATE.exec(text.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  return isRealDate(year, month, day) ? toIso(year, month, day) : null;
}

/** Zod field for an <input type="date"> value (YYYY-MM-DD). */
export function dateOnlyField() {
  return z.string().refine(isDateOnly, { message: "Enter a valid date" });
}

/** A calendar month, "YYYY-MM" (expenses and financials periods). */
export type YearMonth = string;

/** True for "YYYY-MM" with a month 01–12. */
export function isYearMonth(value: string): value is YearMonth {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  return !!m && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

/** The month a date falls in: "2026-11-15" → "2026-11". */
export function monthOf(date: DateOnly): YearMonth {
  return date.slice(0, 7);
}

/** `n` months later (or earlier, for negative `n`). */
export function shiftMonth(month: YearMonth, n: number): YearMonth {
  const [y, m] = month.split("-").map(Number);
  const index = (y ?? 0) * 12 + (m ?? 1) - 1 + n;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** First and last day of a month, inclusive. */
export function monthRange(month: YearMonth): { from: DateOnly; to: DateOnly } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(Date.UTC(y ?? 0, m ?? 1, 0)).getUTCDate();
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, "0")}`,
  };
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-11" → "November 2026"; `short` → "Nov 26". */
export function formatYearMonth(
  month: YearMonth,
  { short = false }: { short?: boolean } = {},
): string {
  const [y, m] = month.split("-");
  const name = MONTH_NAMES[Number(m) - 1] ?? "";
  return short ? `${name.slice(0, 3)} ${(y ?? "").slice(2)}` : `${name} ${y}`;
}
