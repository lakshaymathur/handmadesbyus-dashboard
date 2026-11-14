"use client";

import { Plus } from "lucide-react";
import { useId, useState } from "react";
import { FormMessage } from "@/components/form-field";
import { SelectField, TextField, type Bind } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { validateThenRun } from "@/lib/client-action";
import { formatDateOnly } from "@/lib/dates";
import { formatMoney, paiseToInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useActionButton } from "@/lib/use-action-button";
import { useActionForm } from "@/lib/use-action-form";
import { addPayment, deletePayment, updatePayment } from "../actions";
import { PAYMENT_STATE_LABELS, type PaymentSummary } from "../balance";
import type { PaymentDetail } from "../queries";
import {
  addPaymentSchema,
  MODE_LABELS,
  PAYMENT_MODES,
  PAYMENT_TYPES,
  paymentIdSchema,
  TYPE_LABELS,
  updatePaymentSchema,
  type PaymentFormInput,
} from "../schema";

/** Paid, balance due (or refund due), and the payments behind them (§2.8). */
export function PaymentSection({
  orderId,
  summary,
  payments,
  today,
}: {
  orderId: string;
  summary: PaymentSummary;
  payments: PaymentDetail[];
  today: string;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <PaymentTotals summary={summary} />
      {payments.length > 0 && (
        <ul className="flex flex-col divide-y rounded-lg border">
          {payments.map((p) => (
            <li key={p.id}>
              <PaymentRow payment={p} />
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <PaymentForm
          initial={newPaymentInput(orderId, summary, today)}
          onDone={() => setAdding(false)}
        />
      ) : (
        <Button
          type="button"
          variant="outline"
          className="h-11 sm:w-fit"
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden />
          Record payment
        </Button>
      )}
    </div>
  );
}

export function PaymentTotals({ summary }: { summary: PaymentSummary }) {
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-y-1">
      <dt className="text-muted-foreground">Paid</dt>
      <dd className="text-right">{formatMoney(summary.paid)}</dd>
      <dt className="font-medium">
        {summary.due < 0 ? "Refund due" : "Balance due"}
      </dt>
      <dd
        className={cn(
          "text-right font-medium",
          summary.due !== 0 && "text-destructive",
        )}
      >
        {formatMoney(Math.abs(summary.due))}
        <span className="sr-only">
          {" "}
          ({PAYMENT_STATE_LABELS[summary.state]})
        </span>
      </dd>
    </dl>
  );
}

/**
 * The form's starting values: today, by UPI, for what's still due (a refund of what's
 * owed back when the order has been overpaid or cancelled).
 */
export function newPaymentInput(
  orderId: string,
  summary: PaymentSummary,
  today: string,
): PaymentFormInput {
  return {
    orderId,
    amount: summary.due === 0 ? "" : paiseToInput(Math.abs(summary.due)),
    paidOn: today,
    mode: "upi",
    type: summary.due < 0 ? "refund" : summary.paid > 0 ? "balance" : "advance",
    reference: "",
  };
}

function PaymentRow({ payment: p }: { payment: PaymentDetail }) {
  const [editing, setEditing] = useState(false);
  const remove = useActionButton(paymentIdSchema);
  if (editing) {
    return (
      <div className="p-3">
        <PaymentForm
          initial={{
            orderId: "",
            amount: paiseToInput(Math.abs(p.amount)),
            paidOn: p.paidOn,
            mode: p.mode,
            type: p.type,
            reference: p.reference ?? "",
          }}
          paymentId={p.id}
          onDone={() => setEditing(false)}
        />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1 p-3">
      <div className="flex items-baseline gap-2">
        <span className="font-medium">{TYPE_LABELS[p.type]}</span>
        <span className="text-sm text-muted-foreground">
          {formatDateOnly(p.paidOn)} · {MODE_LABELS[p.mode]}
        </span>
        <span
          className={cn(
            "ml-auto font-medium",
            p.amount < 0 && "text-destructive",
          )}
        >
          {formatMoney(p.amount)}
        </span>
      </div>
      {p.reference && (
        <span className="text-sm wrap-anywhere text-muted-foreground">
          Ref: {p.reference}
        </span>
      )}
      <span className="text-xs text-muted-foreground">Recorded by {p.by}</span>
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
            if (window.confirm("Delete this payment? This can't be undone.")) {
              remove.run(deletePayment, { id: p.id });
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

/** Add (no `paymentId`) or edit a payment. Refund amounts are typed as positive. */
export function PaymentForm({
  initial,
  paymentId,
  onDone,
}: {
  initial: PaymentFormInput;
  paymentId?: string;
  onDone: () => void;
}) {
  const idPrefix = useId();
  const form = useActionForm<PaymentFormInput>(
    initial,
    ({ orderId, ...values }) =>
      paymentId
        ? validateThenRun(
            updatePaymentSchema,
            { id: paymentId, ...values },
            updatePayment,
          )
        : validateThenRun(addPaymentSchema, { orderId, ...values }, addPayment),
    { onSuccess: onDone },
  );
  const bind: Bind<PaymentFormInput> = {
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
      <div className="grid grid-cols-2 gap-3">
        <SelectField
          bind={bind}
          name="type"
          label="Type"
          options={PAYMENT_TYPES.map((t) => ({
            value: t,
            label: TYPE_LABELS[t],
          }))}
        />
        <TextField
          bind={bind}
          name="amount"
          label="Amount (₹)"
          inputMode="decimal"
        />
        <SelectField
          bind={bind}
          name="mode"
          label="Mode"
          options={PAYMENT_MODES.map((m) => ({
            value: m,
            label: MODE_LABELS[m],
          }))}
        />
        <TextField bind={bind} name="paidOn" label="Date" type="date" />
      </div>
      <TextField
        bind={bind}
        name="reference"
        label="Reference (optional)"
        help="UPI transaction ID, cheque number…"
        autoCapitalize="none"
      />
      <FormMessage message={form.message} />
      <div className="flex gap-2">
        <Button type="submit" className="h-11 flex-1" disabled={form.pending}>
          {form.pending ? "Saving…" : paymentId ? "Save" : "Record payment"}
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
