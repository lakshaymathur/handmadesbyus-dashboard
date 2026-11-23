import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db/client";
import { byName } from "@/db/order";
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
  paidBy: string;
  paidByName: string;
  /** Who recorded it (created_by): id and name. */
  recordedById: string;
  recordedBy: string;
};

export type MonthExpenses = {
  expenses: ExpenseRow[];
  /** Σ per category, biggest first; categories with nothing are left out. */
  byCategory: { category: ExpenseCategory; amount: number }[];
  /** Σ per person who paid, biggest first. */
  byPayer: { userId: string; name: string; amount: number }[];
  total: number;
};

/** A month's expenses, newest first, with totals per category and per payer. */
export async function getExpensesForMonth(
  month: YearMonth,
): Promise<MonthExpenses> {
  await requireUser();
  const { from, to } = monthRange(month);
  const inMonth = and(gte(expenses.spentOn, from), lte(expenses.spentOn, to));
  const payer = alias(users, "payer");
  const amountSum = sql`sum(${expenses.amount})`;
  const [rows, totals, payers] = await Promise.all([
    db
      .select({
        id: expenses.id,
        spentOn: expenses.spentOn,
        amount: expenses.amount,
        description: expenses.description,
        category: expenses.category,
        paidVia: expenses.paidVia,
        paidBy: expenses.paidBy,
        paidByName: payer.name,
        recordedById: expenses.createdBy,
        recordedBy: users.name,
      })
      .from(expenses)
      .innerJoin(users, eq(users.id, expenses.createdBy))
      .innerJoin(payer, eq(payer.id, expenses.paidBy))
      .where(inMonth)
      .orderBy(desc(expenses.spentOn), desc(expenses.createdAt)),
    db
      .select({
        category: expenses.category,
        amount: sql<number>`${amountSum}::bigint`.mapWith(Number),
      })
      .from(expenses)
      .where(inMonth)
      .groupBy(expenses.category)
      .orderBy(desc(amountSum), expenses.category),
    db
      .select({
        userId: users.id,
        name: users.name,
        amount: sql<number>`${amountSum}::bigint`.mapWith(Number),
      })
      .from(expenses)
      .innerJoin(users, eq(users.id, expenses.paidBy))
      .where(inMonth)
      .groupBy(users.id, users.name)
      .orderBy(desc(amountSum), byName(users.name)),
  ]);
  return {
    expenses: rows,
    byCategory: totals,
    byPayer: payers,
    total: totals.reduce((sum, t) => sum + t.amount, 0),
  };
}

export type PayerChoice = {
  id: string;
  name: string;
  active: boolean;
  isYou: boolean;
};

/**
 * Who can be picked as "Paid by": every user, active ones first, so an old expense can
 * still show a payer who has since been deactivated. The form offers only active ones
 * plus the expense's own payer.
 */
export async function getPayerChoices(): Promise<PayerChoice[]> {
  const me = await requireUser();
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      active: sql<boolean>`${users.deactivatedAt} IS NULL`,
    })
    .from(users)
    .orderBy(sql`${users.deactivatedAt} IS NOT NULL`, byName(users.name));
  return rows.map((row) => ({ ...row, isYou: row.id === me.id }));
}
