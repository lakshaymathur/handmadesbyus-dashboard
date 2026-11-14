import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { expenses, users } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { monthRange, type YearMonth } from "@/lib/dates";
import type { PaymentMode } from "@/features/payments/schema";
import type { ExpenseCategory } from "./schema";

export type ExpenseRow = {
  id: string;
  spentOn: string;
  amount: number;
  description: string;
  category: ExpenseCategory;
  paidVia: PaymentMode;
  by: string;
};

export type MonthExpenses = {
  expenses: ExpenseRow[];
  /** Σ per category, biggest first; categories with nothing are left out. */
  byCategory: { category: ExpenseCategory; amount: number }[];
  total: number;
};

/** A month's expenses, newest first, with totals per category. */
export async function getExpensesForMonth(
  month: YearMonth,
): Promise<MonthExpenses> {
  await requireUser();
  const { from, to } = monthRange(month);
  const inMonth = and(gte(expenses.spentOn, from), lte(expenses.spentOn, to));
  const [rows, totals] = await Promise.all([
    db
      .select({
        id: expenses.id,
        spentOn: expenses.spentOn,
        amount: expenses.amount,
        description: expenses.description,
        category: expenses.category,
        paidVia: expenses.paidVia,
        by: users.name,
      })
      .from(expenses)
      .innerJoin(users, eq(users.id, expenses.createdBy))
      .where(inMonth)
      .orderBy(desc(expenses.spentOn), desc(expenses.createdAt)),
    db
      .select({
        category: expenses.category,
        amount: sql<number>`sum(${expenses.amount})::bigint`.mapWith(Number),
      })
      .from(expenses)
      .where(inMonth)
      .groupBy(expenses.category)
      .orderBy(desc(sql`sum(${expenses.amount})`), expenses.category),
  ]);
  return {
    expenses: rows,
    byCategory: totals,
    total: totals.reduce((sum, t) => sum + t.amount, 0),
  };
}
