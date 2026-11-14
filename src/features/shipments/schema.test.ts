import { describe, expect, it } from "vitest";
import { addShipmentSchema, awbField, trackingUrl } from "./schema";

const UUID = "0b9c6f5e-4f0a-4c1e-9a43-7d4d0d7f3a11";

const base = {
  orderId: UUID,
  bookedVia: "direct" as const,
  aggregatorId: UUID,
  deliveryPartnerId: UUID,
  awb: "",
  shippingCost: "120.50",
  weight: "",
  length: "",
  width: "",
  height: "",
  dispatchDate: "",
};

describe("awbField", () => {
  it("drops spaces and capitalises; blank is no AWB yet", () => {
    expect(awbField.parse(" 1234 5678 ")).toBe("12345678");
    expect(awbField.parse("dl-77/a")).toBe("DL-77/A");
    expect(awbField.parse("   ")).toBeNull();
  });

  it("refuses other characters and very long values", () => {
    expect(awbField.safeParse("AWB#1").success).toBe(false);
    expect(awbField.safeParse("1".repeat(41)).success).toBe(false);
  });
});

describe("addShipmentSchema", () => {
  it("drops the aggregator from a direct booking", () => {
    expect(addShipmentSchema.parse(base)).toMatchObject({
      aggregatorId: null,
      awb: null,
      shippingCost: 12_050,
      weight: null,
      dispatchDate: null,
    });
  });

  it("needs an aggregator for an aggregator booking", () => {
    const result = addShipmentSchema.safeParse({
      ...base,
      bookedVia: "aggregator",
      aggregatorId: "",
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["aggregatorId"]);
  });

  it("needs a partner and a non-negative cost", () => {
    expect(
      addShipmentSchema.safeParse({ ...base, deliveryPartnerId: "" }).success,
    ).toBe(false);
    expect(
      addShipmentSchema.safeParse({ ...base, shippingCost: "-5" }).success,
    ).toBe(false);
  });
});

describe("trackingUrl", () => {
  it("fills the partner's template", () => {
    expect(trackingUrl("https://t.example/track/{awb}?x={awb}", "A B/1")).toBe(
      "https://t.example/track/A%20B%2F1?x=A%20B%2F1",
    );
  });

  it("is null without a template or an AWB", () => {
    expect(trackingUrl(null, "123")).toBeNull();
    expect(trackingUrl("https://t.example/{awb}", null)).toBeNull();
  });
});
