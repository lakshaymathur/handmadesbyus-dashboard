import { describe, expect, it } from "vitest";
import {
  addExpenseSchema,
  CATEGORY_LABELS,
  EXPENSE_CATEGORIES,
} from "./schema";

const valid = {
  spentOn: "2026-11-02",
  amount: "1,250.50",
  description: " Ribbon ",
  category: "packaging",
  paidVia: "cash",
  paidBy: "user-1",
};

describe("addExpenseSchema", () => {
  it("parses rupees to paise and trims the description", () => {
    expect(addExpenseSchema.parse(valid)).toEqual({
      ...valid,
      amount: 125_050,
      description: "Ribbon",
    });
  });

  it("refuses zero, negative, huge and malformed amounts", () => {
    for (const amount of ["", "0", "-5", "10,00,001", "12.345", "abc"]) {
      expect(
        addExpenseSchema.safeParse({ ...valid, amount }).success,
        amount,
      ).toBe(false);
    }
  });

  it("needs a description, a real date, a known category, mode and payer", () => {
    expect(addExpenseSchema.safeParse({ ...valid, paidBy: "" }).success).toBe(
      false,
    );
    expect(
      addExpenseSchema.safeParse({ ...valid, paidBy: undefined }).success,
    ).toBe(false);
    expect(
      addExpenseSchema.safeParse({ ...valid, description: "  " }).success,
    ).toBe(false);
    expect(
      addExpenseSchema.safeParse({ ...valid, description: "x".repeat(201) })
        .success,
    ).toBe(false);
    expect(
      addExpenseSchema.safeParse({ ...valid, spentOn: "2026-02-30" }).success,
    ).toBe(false);
    expect(
      addExpenseSchema.safeParse({ ...valid, category: "travel" }).success,
    ).toBe(false);
    expect(
      addExpenseSchema.safeParse({ ...valid, paidVia: "cheque" }).success,
    ).toBe(false);
  });

  it("labels every category as §2.9 names them", () => {
    expect(EXPENSE_CATEGORIES.map((c) => CATEGORY_LABELS[c])).toEqual([
      "Raw materials",
      "Packaging",
      "Courier (bulk)",
      "Marketing & ads",
      "Tools",
      "Other",
    ]);
  });
});
