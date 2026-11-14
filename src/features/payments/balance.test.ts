import { describe, expect, it } from "vitest";
import { paymentSummary } from "./balance";
import { addPaymentSchema, signedAmount } from "./schema";

describe("paymentSummary", () => {
  const order = { total: 120_000, status: "in_production" as const };

  it("tracks what's still due", () => {
    expect(paymentSummary({ ...order, paid: 0 })).toEqual({
      paid: 0,
      due: 120_000,
      state: "unpaid",
    });
    expect(paymentSummary({ ...order, paid: 50_000 })).toEqual({
      paid: 50_000,
      due: 70_000,
      state: "partly_paid",
    });
    expect(paymentSummary({ ...order, paid: 120_000 })).toMatchObject({
      due: 0,
      state: "paid",
    });
  });

  it("calls overpayment a refund due", () => {
    expect(paymentSummary({ ...order, paid: 130_000 })).toEqual({
      paid: 130_000,
      due: -10_000,
      state: "refund_due",
    });
  });

  it("owes nothing on a cancelled order, so money kept is a refund due", () => {
    expect(
      paymentSummary({ total: 120_000, paid: 50_000, status: "cancelled" }),
    ).toEqual({ paid: 50_000, due: -50_000, state: "refund_due" });
    expect(
      paymentSummary({ total: 120_000, paid: 0, status: "cancelled" }),
    ).toMatchObject({ due: 0, state: "paid" });
  });

  it("treats a free order as paid", () => {
    expect(
      paymentSummary({ total: 0, paid: 0, status: "delivered" }),
    ).toMatchObject({ state: "paid" });
  });
});

describe("payment amounts", () => {
  it("stores refunds negative", () => {
    expect(signedAmount("refund", 5_000)).toBe(-5_000);
    expect(signedAmount("advance", 5_000)).toBe(5_000);
  });

  it("takes positive rupees and trims the reference", () => {
    const base = {
      orderId: "0b9c6f5e-4f0a-4c1e-9a43-7d4d0d7f3a11",
      paidOn: "2026-11-15",
      mode: "upi" as const,
      type: "advance" as const,
    };
    expect(
      addPaymentSchema.parse({
        ...base,
        amount: "1,250.50",
        reference: " T1 ",
      }),
    ).toMatchObject({ amount: 125_050, reference: "T1" });
    expect(
      addPaymentSchema.parse({ ...base, amount: "500", reference: "  " })
        .reference,
    ).toBeNull();
    for (const amount of ["0", "-5", "", "abc"]) {
      expect(
        addPaymentSchema.safeParse({ ...base, amount, reference: "" }).success,
      ).toBe(false);
    }
  });
});
