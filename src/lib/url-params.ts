import { z } from "zod";
import { isDateOnly, type DateOnly } from "./dates";

// Reading list-page filters from the URL (?category=…). Anything unrecognised reads as
// undefined, so an old or hand-edited link still shows something.

/** A single string value (not repeated, not missing). */
export function oneParam(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** A UUID. */
export function idParam(value: unknown): string | undefined {
  const v = oneParam(value);
  return v && z.uuid().safeParse(v).success ? v : undefined;
}

/** A real calendar date as YYYY-MM-DD. */
export function dateParam(value: unknown): DateOnly | undefined {
  const v = oneParam(value);
  return v && isDateOnly(v) ? v : undefined;
}
