import { describe, expect, it } from "vitest";
import { parseShipmentFilters, shipmentsUrl } from "./list";

const UUID = "0b9c6f5e-4f0a-4c1e-9a43-7d4d0d7f3a11";

describe("shipment list filters", () => {
  it("round-trips through the URL", () => {
    const url = shipmentsUrl({
      partnerId: UUID,
      status: "in_transit",
      from: "2026-11-01",
      to: "2026-11-30",
    });
    const params = Object.fromEntries(new URL(url, "http://x").searchParams);
    expect(shipmentsUrl(parseShipmentFilters(params))).toBe(url);
  });

  it("ignores junk and keeps the bare URL for no filters", () => {
    expect(
      parseShipmentFilters({
        partner: "x",
        status: "lost",
        from: "2026-13-01",
        to: ["2026-11-01"],
      }),
    ).toEqual({
      partnerId: undefined,
      status: undefined,
      from: undefined,
      to: undefined,
    });
    expect(shipmentsUrl({})).toBe("/shipments");
  });
});
