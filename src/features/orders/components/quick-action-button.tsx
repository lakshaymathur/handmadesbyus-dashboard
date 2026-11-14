"use client";

import { ChevronsRight } from "lucide-react";
import { FormMessage } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { useActionButton } from "@/lib/use-action-button";
import { changeItemStages, changeStatus } from "../actions";
import type { QuickAction } from "../dashboard";
import { stageChangeSchema, statusChangeSchema } from "../schema";

/**
 * The card's one-tap "Advance" (§3.1), using the order page's own actions so the same
 * rules and history apply. A refusal (someone else moved the order first) shows here.
 */
export function QuickActionButton({
  orderId,
  action,
}: {
  orderId: string;
  action: QuickAction;
}) {
  const stage = useActionButton(stageChangeSchema);
  const status = useActionButton(statusChangeSchema);
  const pending = stage.pending || status.pending;

  function run() {
    if (action.kind === "stage") {
      stage.run(changeItemStages, { orderId, items: action.moves });
    } else {
      status.run(changeStatus, {
        orderId,
        to: action.to,
        note: "",
        deliveredDate: "", // today
        cancelReason: "",
        refundOwed: false,
      });
    }
  }

  return (
    <div className="relative z-10 flex flex-col gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-10 justify-start"
        disabled={pending}
        onClick={run}
      >
        <ChevronsRight aria-hidden />
        <span className="truncate">{action.label}</span>
      </Button>
      <FormMessage message={stage.message ?? status.message} />
    </div>
  );
}
