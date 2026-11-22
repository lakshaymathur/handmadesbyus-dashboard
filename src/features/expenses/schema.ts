import { z } from "zod";
import type { expenseCategory } from "@/db/schema";
import { PAYMENT_MODES } from "@/features/payments/schema";
import { MAX_PRICE_PAISE } from "@/features/products/schema";
import { dateOnlyField } from "@/lib/dates";
import { moneyField } from "@/lib/money";
import type { Same } from "@/lib/types";

// Business costs not tied to one order (§2.9): the form's schema, shared by the browser
// and the actions.

export const EXPENSE_CATEGORIES = [
  "raw_materials",
  "packaging",
  "courier",
  "marketing",
  "tools",
  "other",
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
const categoriesMatch: Same<
  ExpenseCategory,
  (typeof expenseCategory.enumValues)[number]
> = true;
void categoriesMatch;

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  raw_materials: "Raw materials",
  packaging: "Packaging",
  courier: "Courier (bulk)",
  marketing: "Marketing & ads",
  tools: "Tools",
  other: "Other",
};

const expenseShape = {
  spentOn: dateOnlyField(),
  amount: moneyField().pipe(
    z
      .number()
      .min(1, "Enter the amount")
      .max(MAX_PRICE_PAISE, "That's more than ₹10,00,000"),
  ),
  description: z
    .string()
    .transform((s) => s.trim())
    .pipe(
      z
        .string()
        .min(1, "Say what it was for")
        .max(200, "Keep it under 200 characters"),
    ),
  category: z.enum(EXPENSE_CATEGORIES, "Choose a category"),
  paidVia: z.enum(PAYMENT_MODES, "Choose how it was paid"),
  /** The user who spent the money; the action checks they exist and are active. */
  paidBy: z.string("Choose who paid").min(1, "Choose who paid"),
};

export const addExpenseSchema = z.object(expenseShape);
export const updateExpenseSchema = z.object({ id: z.uuid(), ...expenseShape });
export const expenseIdSchema = z.object({ id: z.uuid() });

export type ExpenseFormInput = z.input<typeof addExpenseSchema>;
