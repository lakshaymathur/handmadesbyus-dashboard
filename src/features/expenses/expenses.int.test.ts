import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "next/headers",
  async () => (await import("@/db/test/session")).nextHeadersMock,
);
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

import { db } from "@/db/client";
import { expenses } from "@/db/schema";
import { signInTestUser, signOutTestUser } from "@/db/test/session";
import { shiftMonth, monthOf, todayIST } from "@/lib/dates";
import { addExpense, deleteExpense, updateExpense } from "./actions";
import { getExpensesForMonth } from "./queries";
import type { ExpenseFormInput } from "./schema";

let userId: string;
beforeEach(async () => {
  ({ userId } = await signInTestUser());
});

const expense = (
  overrides: Partial<ExpenseFormInput> = {},
): ExpenseFormInput => ({
  spentOn: "2026-11-02",
  amount: "1,250.50",
  description: "  Kraft paper rolls ",
  category: "raw_materials",
  paidVia: "upi",
  ...overrides,
});

async function add(overrides: Partial<ExpenseFormInput> = {}) {
  const result = await addExpense(expense(overrides));
  if (!result.ok) throw new Error(result.error);
  return result.data;
}

describe("expenses", () => {
  it("adds, edits and deletes an expense with audit fields", async () => {
    const id = await add();
    let month = await getExpensesForMonth("2026-11");
    expect(month.expenses).toEqual([
      {
        id,
        spentOn: "2026-11-02",
        amount: 125_050,
        description: "Kraft paper rolls",
        category: "raw_materials",
        paidVia: "upi",
        by: "asha",
      },
    ]);
    const [row] = await db.select().from(expenses);
    expect(row).toMatchObject({ createdBy: userId, updatedBy: userId });

    const updated = await updateExpense({
      id,
      ...expense({ amount: "300", category: "packaging", paidVia: "cash" }),
    });
    expect(updated.ok).toBe(true);
    month = await getExpensesForMonth("2026-11");
    expect(month.expenses[0]).toMatchObject({
      amount: 30_000,
      category: "packaging",
      paidVia: "cash",
    });

    expect((await deleteExpense({ id })).ok).toBe(true);
    expect((await getExpensesForMonth("2026-11")).expenses).toEqual([]);
    // Already gone: says so instead of pretending.
    expect(await deleteExpense({ id })).toMatchObject({ ok: false });
    expect(await updateExpense({ id, ...expense() })).toMatchObject({
      ok: false,
    });
  });

  it("totals a month by category, including its first and last day only", async () => {
    await add({ spentOn: "2026-09-30", amount: "999" }); // previous month
    await add({ spentOn: "2026-10-01", amount: "100" });
    await add({ spentOn: "2026-10-31", amount: "200", category: "marketing" });
    await add({ spentOn: "2026-10-15", amount: "50" });
    await add({ spentOn: "2026-11-01", amount: "999" }); // next month

    const month = await getExpensesForMonth("2026-10");
    expect(month.expenses.map((e) => e.spentOn)).toEqual([
      "2026-10-31",
      "2026-10-15",
      "2026-10-01",
    ]);
    expect(month.byCategory).toEqual([
      { category: "marketing", amount: 20_000 },
      { category: "raw_materials", amount: 15_000 },
    ]);
    expect(month.total).toBe(35_000);
  });

  it("refuses bad input and future dates", async () => {
    const tomorrow = shiftMonth(monthOf(todayIST()), 1) + "-01";
    expect(await addExpense(expense({ spentOn: tomorrow }))).toMatchObject({
      ok: false,
      fieldErrors: { spentOn: ["Can't be after today"] },
    });
    expect(await addExpense(expense({ amount: "0" }))).toMatchObject({
      ok: false,
      fieldErrors: { amount: expect.any(Array) },
    });
    expect(await addExpense(expense({ description: "   " }))).toMatchObject({
      ok: false,
      fieldErrors: { description: ["Say what it was for"] },
    });
    expect(
      await addExpense({ ...expense(), category: "travel" as never }),
    ).toMatchObject({
      ok: false,
      fieldErrors: { category: expect.any(Array) },
    });
    expect(await db.select().from(expenses)).toEqual([]);
  });

  it("needs a signed-in user", async () => {
    signOutTestUser();
    await expect(getExpensesForMonth("2026-11")).rejects.toThrow();
    await expect(addExpense(expense())).rejects.toThrow();
  });
});
