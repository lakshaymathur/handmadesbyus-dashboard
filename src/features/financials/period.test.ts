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

  it("falls back to this month for a bad custom range", () => {
    for (const params of [
      { period: "custom" },
      { period: "custom", from: "2026-01-05" },
      { period: "custom", from: "2026-01-10", to: "2026-01-05" },
      { period: "custom", from: "2026-02-30", to: "2026-03-05" },
      { period: "custom", from: "2000-01-01", to: "2026-01-01" },
      { period: "decade" },
    ]) {
      expect(parsePeriod(params, TODAY).kind, JSON.stringify(params)).toBe(
        "this-month",
      );
    }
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
