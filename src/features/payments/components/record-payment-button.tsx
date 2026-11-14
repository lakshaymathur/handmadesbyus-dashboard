"use client";

import { IndianRupee } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { PaymentSummary } from "../balance";
import { newPaymentInput, PaymentForm, PaymentTotals } from "./payment-section";

/**
 * "Record payment" on a dashboard card (§3.1): the order page's payment form in a
 * dialog, prefilled with what's due (or owed back).
 */
export function RecordPaymentButton({
  orderId,
  orderCode,
  summary,
  today,
}: {
  orderId: string;
  orderCode: string;
  summary: PaymentSummary;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-10 justify-start"
        onClick={() => setOpen(true)}
      >
        <IndianRupee aria-hidden />
        {summary.due < 0 ? "Record refund" : "Record payment"}
      </Button>
      {open && (
        <PaymentDialog
          title={`${orderCode}: ${summary.due < 0 ? "refund" : "payment"}`}
          orderId={orderId}
          summary={summary}
          today={today}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function PaymentDialog({
  title,
  orderId,
  summary,
  today,
  onClose,
}: {
  title: string;
  orderId: string;
  summary: PaymentSummary;
  today: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-auto w-[calc(100vw-2rem)] max-w-md rounded-lg bg-background p-0 text-foreground backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-3 p-3">
        <p className="font-medium">{title}</p>
        <PaymentTotals summary={summary} />
        <PaymentForm
          initial={newPaymentInput(orderId, summary, today)}
          onDone={() => ref.current?.close()}
        />
      </div>
    </dialog>
  );
}
