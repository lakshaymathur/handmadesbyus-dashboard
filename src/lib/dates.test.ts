import { describe, expect, it } from "vitest";
import {
  formatYearMonth,
  isYearMonth,
  monthOf,
  monthRange,
  shiftMonth,
  dateOnlyField,
  formatDate,
  formatDateOnly,
  formatDateTime,
  isDateOnly,
  istYearMonth,
  parseDisplayDate,
  settledDateInput,
  toDateOnly,
  todayIST,
} from "./dates";

// 20:00 UTC is 01:30 the next day in India (UTC+05:30): the classic off-by-one trap.
const lateEveningUtc = new Date("2026-11-12T20:00:00Z");

describe("moments shown in IST", () => {
  it("formats as DD/MM/YYYY on the Indian calendar day", () => {
    expect(formatDate(lateEveningUtc)).toBe("13/11/2026");
    expect(formatDate(new Date("2026-11-12T18:29:59Z"))).toBe("12/11/2026");
  });

  it("formats date and time in IST", () => {
    expect(formatDateTime(lateEveningUtc)).toBe("13/11/2026, 1:30 am");
    expect(formatDateTime(new Date("2026-11-13T10:15:00Z"))).toBe(
      "13/11/2026, 3:45 pm",
    );
  });

  it("converts a moment to its IST calendar date", () => {
    expect(toDateOnly(lateEveningUtc)).toBe("2026-11-13");
    expect(todayIST(lateEveningUtc)).toBe("2026-11-13");
  });

  it("gives the IST year and month, across a month and year boundary", () => {
    expect(istYearMonth(new Date("2026-12-31T19:00:00Z"))).toEqual({
      year: 2027,
      month: 1,
    });
    expect(istYearMonth(new Date("2026-12-31T18:00:00Z"))).toEqual({
      year: 2026,
      month: 12,
    });
  });

  it("rejects invalid dates instead of printing 'Invalid Date'", () => {
    expect(() => formatDate(new Date("nope"))).toThrow(RangeError);
    expect(() => toDateOnly(new Date(Number.NaN))).toThrow(RangeError);
  });
});

describe("calendar dates", () => {
  it("formats YYYY-MM-DD as DD/MM/YYYY without any time-zone shift", () => {
    expect(formatDateOnly("2026-11-13")).toBe("13/11/2026");
    expect(formatDateOnly("2026-01-01")).toBe("01/01/2026");
  });

  it.each(["2026-02-28", "2028-02-29", "2026-12-31"])("accepts %s", (d) => {
    expect(isDateOnly(d)).toBe(true);
  });

  it.each([
    "2026-02-29",
    "2026-02-30",
    "2026-13-01",
    "2026-00-10",
    "2026-1-1",
    "13/11/2026",
    "",
  ])("rejects %j", (d) => {
    expect(isDateOnly(d)).toBe(false);
  });

  it("refuses to format an invalid calendar date", () => {
    expect(() => formatDateOnly("2026-02-30")).toThrow(RangeError);
  });
});

describe("parseDisplayDate (day first, as written in India)", () => {
  it.each([
    ["13/11/2026", "2026-11-13"],
    ["3/1/2026", "2026-01-03"],
    ["03-01-2026", "2026-01-03"],
    ["29.02.2028", "2028-02-29"],
    [" 1/12/2026 ", "2026-12-01"],
  ])("reads %j as %s", (text, iso) => {
    expect(parseDisplayDate(text)).toBe(iso);
  });

  it.each([
    "29/02/2026",
    "31/04/2026",
    "11/13/2026",
    "2026-11-13",
    "13/11/26",
    "",
    "soon",
  ])("rejects %j", (text) => {
    expect(parseDisplayDate(text)).toBeNull();
  });
});

describe("dateOnlyField", () => {
  it("accepts an <input type=date> value and rejects impossible dates", () => {
    expect(dateOnlyField().parse("2026-11-13")).toBe("2026-11-13");
    expect(dateOnlyField().safeParse("2026-02-30").success).toBe(false);
  });
});

describe("settledDateInput", () => {
  it("waits for a whole year while typing", () => {
    expect(settledDateInput("")).toBeUndefined();
    expect(settledDateInput("0002-11-01")).toBeNull();
    expect(settledDateInput("0202-11-01")).toBeNull();
    expect(settledDateInput("2026-11-01")).toBe("2026-11-01");
  });
});

describe("calendar months", () => {
  it("checks, shifts and spans months", () => {
    expect(isYearMonth("2026-11")).toBe(true);
    expect(isYearMonth("2026-13")).toBe(false);
    expect(isYearMonth("2026-1")).toBe(false);
    expect(monthOf("2026-11-15")).toBe("2026-11");
    expect(shiftMonth("2026-11", 2)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-03", -14)).toBe("2025-01");
    expect(monthRange("2028-02")).toEqual({
      from: "2028-02-01",
      to: "2028-02-29",
    });
    expect(monthRange("2026-12")).toEqual({
      from: "2026-12-01",
      to: "2026-12-31",
    });
    expect(formatYearMonth("2026-11")).toBe("November 2026");
    expect(formatYearMonth("2026-01", { short: true })).toBe("Jan 26");
  });
});
