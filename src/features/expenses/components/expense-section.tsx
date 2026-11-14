"use client";

import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { FormMessage } from "@/components/form-field";
import { SelectField, TextField, type Bind } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { MODE_LABELS, PAYMENT_MODES } from "@/features/payments/schema";
import { validateThenRun } from "@/lib/client-action";
import { formatDateOnly } from "@/lib/dates";
import { formatMoney, paiseToInput } from "@/lib/money";
import { useActionButton } from "@/lib/use-action-button";
import { useActionForm } from "@/lib/use-action-form";
import { addExpense, deleteExpense, updateExpense } from "../actions";
import type { ExpenseRow } from "../queries";
import {
  addExpenseSchema,
  CATEGORY_LABELS,
  EXPENSE_CATEGORIES,
  expenseIdSchema,
  updateExpenseSchema,
  type ExpenseFormInput,
} from "../schema";

/** A month's expenses with add, edit and delete (§2.9). */
export function ExpenseList({
  expenses,
  defaultDate,
}: {
  expenses: ExpenseRow[];
  /** Starting date for a new expense: today, or the month's last day for past months. */
  defaultDate: string;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      {adding ? (
        <ExpenseForm
          initial={{
            spentOn: defaultDate,
            amount: "",
            description: "",
            category: "raw_materials",
            paidVia: "upi",
          }}
          onDone={() => setAdding(false)}
        />
      ) : (
        <Button
          type="button"
          className="h-11 sm:w-fit"
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden />
          Add expense
        </Button>
      )}
      {expenses.length === 0 ? (
        <p className="py-6 text-center text-muted-foreground">
          No expenses this month.
        </p>
      ) : (
        <ul className="flex flex-col divide-y rounded-lg border">
          {expenses.map((e) => (
            <li key={e.id}>
              <ExpenseItem expense={e} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ExpenseItem({ expense: e }: { expense: ExpenseRow }) {
  const [editing, setEditing] = useState(false);
  const remove = useActionButton(expenseIdSchema);
  if (editing) {
    return (
      <div className="p-3">
        <ExpenseForm
          initial={{
            spentOn: e.spentOn,
            amount: paiseToInput(e.amount),
            description: e.description,
            category: e.category,
            paidVia: e.paidVia,
          }}
          expenseId={e.id}
          onDone={() => setEditing(false)}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 p-3">
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 font-medium wrap-anywhere">
          {e.description}
        </span>
        <span className="font-medium">{formatMoney(e.amount)}</span>
      </div>
      <span className="text-sm text-muted-foreground">
        {formatDateOnly(e.spentOn)} · {CATEGORY_LABELS[e.category]} ·{" "}
        {MODE_LABELS[e.paidVia]}
      </span>
      <span className="text-xs text-muted-foreground">Recorded by {e.by}</span>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-9"
          onClick={() => setEditing(true)}
        >
          Edit
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-9 text-destructive"
          disabled={remove.pending}
          onClick={() => {
            if (window.confirm("Delete this expense? This can't be undone.")) {
              remove.run(deleteExpense, { id: e.id });
            }
          }}
        >
          Delete
        </Button>
      </div>
      <FormMessage message={remove.message} />
    </div>
  );
}

/** Add (no `expenseId`) or edit an expense. */
function ExpenseForm({
  initial,
  expenseId,
  onDone,
}: {
  initial: ExpenseFormInput;
  expenseId?: string;
  onDone: () => void;
}) {
  const idPrefix = useId();
  const form = useActionForm<ExpenseFormInput>(
    initial,
    (values) =>
      expenseId
        ? validateThenRun(
            updateExpenseSchema,
            { id: expenseId, ...values },
            updateExpense,
          )
        : validateThenRun(addExpenseSchema, values, addExpense),
    { onSuccess: onDone },
  );
  const bind: Bind<ExpenseFormInput> = {
    idPrefix,
    values: form.values,
    error: form.error,
    set: (key, value) => form.set(key, value as never),
  };
  return (
    <form
      method="post"
      onSubmit={form.submit}
      noValidate
      className="flex flex-col gap-4 rounded-lg border p-3"
    >
      <TextField bind={bind} name="description" label="What for" />
      <div className="grid grid-cols-2 gap-3">
        <TextField
          bind={bind}
          name="amount"
          label="Amount (₹)"
          inputMode="decimal"
        />
        <TextField bind={bind} name="spentOn" label="Date" type="date" />
        <SelectField
          bind={bind}
          name="category"
          label="Category"
          options={EXPENSE_CATEGORIES.map((c) => ({
            value: c,
            label: CATEGORY_LABELS[c],
          }))}
        />
        <SelectField
          bind={bind}
          name="paidVia"
          label="Paid via"
          options={PAYMENT_MODES.map((m) => ({
            value: m,
            label: MODE_LABELS[m],
          }))}
        />
      </div>
      <FormMessage message={form.message} />
      <div className="flex gap-2">
        <Button type="submit" className="h-11 flex-1" disabled={form.pending}>
          {form.pending ? "Saving…" : expenseId ? "Save" : "Add expense"}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11"
          onClick={onDone}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
