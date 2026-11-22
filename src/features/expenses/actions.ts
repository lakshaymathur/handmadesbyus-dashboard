"use server";

import { and, eq, isNull } from "drizzle-orm";
import { refresh } from "next/cache";
import { db } from "@/db/client";
import { expenses, users } from "@/db/schema";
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

/**
 * Whoever paid must be an active user. An expense being edited may keep a payer who has
 * since been deactivated (`current`), so old expenses stay editable.
 */
async function checkPayer(paidBy: string, current?: string) {
  if (paidBy === current) return;
  const [payer] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.id, paidBy), isNull(users.deactivatedAt)));
  if (!payer) {
    throw new ActionError("Choose who paid from the list.", {
      paidBy: ["Choose someone from the list"],
    });
  }
}

/** Records an expense. Returns its id. */
export const addExpense = authedAction(
  addExpenseSchema,
  async (input, { audit }) => {
    checkDate(input.spentOn);
    await checkPayer(input.paidBy);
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
    const [existing] = await db
      .select({ paidBy: expenses.paidBy })
      .from(expenses)
      .where(eq(expenses.id, id));
    await checkPayer(input.paidBy, existing?.paidBy);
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
