import { describe, expect, it } from "vitest";
import { parsePeriod, periodUrl } from "./period";

const TODAY = "2026-01-15";

describe("parsePeriod", () => {
  it("defaults to this (IST) month", () => {
    expect(parsePeriod({}, TODAY)).toEqual({
      kind: "this-month",
      from: "2026-01-01",
      to: "2026-01-31",
      label: "January 2026",
    });
  });

  it("last month crosses the year end", () => {
    expect(parsePeriod({ period: "last-month" }, TODAY)).toMatchObject({
      kind: "last-month",
      from: "2025-12-01",
      to: "2025-12-31",
    });
  });

  it("takes a custom range, a single day included", () => {
    expect(
      parsePeriod(
        { period: "custom", from: "2025-04-01", to: "2026-03-31" },
        TODAY,
      ),
    ).toEqual({
      kind: "custom",
      from: "2025-04-01",
      to: "2026-03-31",
      label: "01/04/2025 – 31/03/2026",
    });
    expect(
      parsePeriod(
        { period: "custom", from: "2026-01-05", to: "2026-01-05" },
        TODAY,
      ),
    ).toMatchObject({ kind: "custom", from: "2026-01-05", to: "2026-01-05" });
  });

  it("keeps Custom with an error for a bad range, showing this month", () => {
    for (const [params, why] of [
      [{ period: "custom" }, "Choose a valid start and end date."],
      [
        { period: "custom", from: "2026-01-05" },
        "Choose a valid start and end date.",
      ],
      [
        { period: "custom", from: "2026-02-30", to: "2026-03-05" },
        "Choose a valid start and end date.",
      ],
      [
        { period: "custom", from: "2026-01-10", to: "2026-01-05" },
        "The start date is after the end date.",
      ],
      [
        { period: "custom", from: "2000-01-01", to: "2026-01-01" },
        "Choose at most 3 years.",
      ],
    ] as const) {
      expect(parsePeriod(params, TODAY), JSON.stringify(params)).toEqual({
        kind: "custom",
        from: "2026-01-01",
        to: "2026-01-31",
        label: "January 2026",
        error: `${why} Showing January 2026 instead.`,
      });
    }
  });

  it("treats an unknown period as this month", () => {
    expect(parsePeriod({ period: "decade" }, TODAY)).toMatchObject({
      kind: "this-month",
      from: "2026-01-01",
    });
    expect(parsePeriod({ period: "decade" }, TODAY).error).toBeUndefined();
  });
});

describe("periodUrl", () => {
  it("round-trips through parsePeriod", () => {
    expect(periodUrl("this-month")).toBe("/financials");
    expect(periodUrl("last-month")).toBe("/financials?period=last-month");
    const url = periodUrl("custom", { from: "2025-04-01", to: "2025-06-30" });
    const params = Object.fromEntries(new URL(url, "http://x").searchParams);
    expect(parsePeriod(params, TODAY)).toMatchObject({
      kind: "custom",
      from: "2025-04-01",
      to: "2025-06-30",
    });
  });
});
