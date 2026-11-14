"use server";

import { eq } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db/client";
import { expenses } from "@/db/schema";
import { ActionError, assertFound, authedAction } from "@/lib/auth/action";
import { todayIST } from "@/lib/dates";
import {
  addExpenseSchema,
  expenseIdSchema,
  updateExpenseSchema,
} from "./schema";

// Expenses (§2.9). Not tied to orders, so nothing else depends on them: a mistaken one
// can simply be deleted.

function checkDate(spentOn: string) {
  if (spentOn > todayIST()) {
    throw new ActionError("The expense date can't be in the future.", {
      spentOn: ["Can't be after today"],
    });
  }
}

/** Records an expense. Returns its id. */
export const addExpense = authedAction(
  addExpenseSchema,
  async (input, { audit }) => {
    checkDate(input.spentOn);
    const [row] = await db
      .insert(expenses)
      .values({ ...input, ...audit.create })
      .returning({ id: expenses.id });
    refresh();
    return row?.id ?? "";
  },
);

/** Corrects an expense. */
export const updateExpense = authedAction(
  updateExpenseSchema,
  async ({ id, ...input }, { audit }) => {
    checkDate(input.spentOn);
    const rows = await db
      .update(expenses)
      .set({ ...input, ...audit.update })
      .where(eq(expenses.id, id))
      .returning({ id: expenses.id });
    assertFound(rows);
    refresh();
  },
);

/** Removes an expense recorded by mistake. */
export const deleteExpense = authedAction(expenseIdSchema, async ({ id }) => {
  const rows = await db
    .delete(expenses)
    .where(eq(expenses.id, id))
    .returning({ id: expenses.id });
  assertFound(rows);
  refresh();
});
