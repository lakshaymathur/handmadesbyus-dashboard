import { describe, expect, it } from "vitest";
import { customerOrderStats } from "./stats";

describe("customerOrderStats", () => {
  it("counts orders, open ones, delivered spend and the last order date", () => {
    expect(
      customerOrderStats([
        {
          status: "delivered",
          orderDate: "2026-09-01",
          total: 100_000,
          paid: 100_000,
        },
        {
          status: "delivered",
          orderDate: "2026-10-05",
          total: 50_000,
          paid: 20_000,
        },
        {
          status: "in_production",
          orderDate: "2026-11-10",
          total: 70_000,
          paid: 0,
        },
        {
          status: "returned",
          orderDate: "2026-10-20",
          total: 30_000,
          paid: 40_000,
        },
        {
          status: "cancelled",
          orderDate: "2026-11-12",
          total: 90_000,
          paid: 5_000,
        },
      ]),
    ).toEqual({
      orders: 4, // cancelled doesn't count
      open: 1,
      lifetimeSpend: 150_000, // delivered only (returned and open don't)
      lastOrderDate: "2026-11-10", // not the cancelled one
      balanceDue: 30_000 + 70_000,
      refundDue: 10_000 + 5_000, // overpaid, and kept from a cancelled order
    });
  });

  it("is all zeros for a customer without orders", () => {
    expect(customerOrderStats([])).toEqual({
      orders: 0,
      open: 0,
      lifetimeSpend: 0,
      lastOrderDate: null,
      balanceDue: 0,
      refundDue: 0,
    });
  });
});
