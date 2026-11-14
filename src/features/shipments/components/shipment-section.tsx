"use client";

import { ExternalLink, Plus } from "lucide-react";
import { useId, useState } from "react";
import { FormMessage } from "@/components/form-field";
import { SelectField, TextField, type Bind } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { validateThenRun } from "@/lib/client-action";
import { formatDateOnly } from "@/lib/dates";
import { formatMoney, paiseToInput } from "@/lib/money";
import { formatSize, formatWeight, mmToCmInput } from "@/lib/units";
import { useActionButton } from "@/lib/use-action-button";
import { useActionForm } from "@/lib/use-action-form";
import { addShipment, deleteShipment, updateShipment } from "../actions";
import type { ShipmentChoice, ShipmentDetail } from "../queries";
import {
  addShipmentSchema,
  BOOKING_LABELS,
  BOOKINGS,
  SHIPMENT_STATUS_LABELS,
  shipmentIdSchema,
  updateShipmentSchema,
  type ShipmentFormInput,
} from "../schema";

type Choices = { partners: ShipmentChoice[]; aggregators: ShipmentChoice[] };

/**
 * An order's shipments (§2.7, §3.5): usually one. Add, edit, and delete a docket added
 * by mistake. Status isn't edited here: it follows the order's status.
 */
export function ShipmentSection({
  orderId,
  cancelled,
  shipments,
  choices,
}: {
  orderId: string;
  cancelled: boolean;
  shipments: ShipmentDetail[];
  choices: Choices;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      {shipments.length === 0 && !adding && (
        <p className="text-sm text-muted-foreground">
          No shipment yet. Add one to raise the docket.
        </p>
      )}
      {shipments.length > 0 && (
        <ul className="flex flex-col gap-3">
          {shipments.map((s, i) => (
            <li key={s.id}>
              <ShipmentCard
                shipment={s}
                current={i === shipments.length - 1}
                multiple={shipments.length > 1}
                choices={choices}
              />
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <ShipmentForm
          initial={emptyForm(orderId, choices)}
          choices={choices}
          onSave={(values) =>
            validateThenRun(addShipmentSchema, values, addShipment)
          }
          onDone={() => setAdding(false)}
          submitLabel="Add shipment"
        />
      ) : (
        !cancelled && (
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:w-fit"
            onClick={() => setAdding(true)}
          >
            <Plus aria-hidden />
            {shipments.length === 0 ? "Add shipment" : "Add another shipment"}
          </Button>
        )
      )}
    </div>
  );
}

function emptyForm(orderId: string, choices: Choices): ShipmentFormInput {
  const onlyAggregator = choices.aggregators.filter((a) => a.active);
  return {
    orderId,
    bookedVia: "direct",
    aggregatorId:
      onlyAggregator.length === 1 ? (onlyAggregator[0]?.id ?? "") : "",
    deliveryPartnerId: "",
    awb: "",
    shippingCost: "",
    weight: "",
    length: "",
    width: "",
    height: "",
    dispatchDate: "",
  };
}

function toForm(s: ShipmentDetail): Omit<ShipmentFormInput, "orderId"> {
  return {
    bookedVia: s.bookedVia,
    aggregatorId: s.aggregatorId ?? "",
    deliveryPartnerId: s.deliveryPartnerId,
    awb: s.awb ?? "",
    shippingCost: paiseToInput(s.shippingCost),
    weight: s.weightG === null ? "" : String(s.weightG),
    length: s.lengthMm === null ? "" : mmToCmInput(s.lengthMm),
    width: s.widthMm === null ? "" : mmToCmInput(s.widthMm),
    height: s.heightMm === null ? "" : mmToCmInput(s.heightMm),
    dispatchDate: s.dispatchDate ?? "",
  };
}

function ShipmentCard({
  shipment: s,
  current,
  multiple,
  choices,
}: {
  shipment: ShipmentDetail;
  current: boolean;
  multiple: boolean;
  choices: Choices;
}) {
  const [editing, setEditing] = useState(false);
  const remove = useActionButton(shipmentIdSchema);
  const size = formatSize(s.lengthMm, s.widthMm, s.heightMm);

  if (editing) {
    return (
      <ShipmentForm
        initial={{ orderId: "", ...toForm(s) }}
        choices={choices}
        onSave={({ orderId: _order, ...values }) =>
          validateThenRun(
            updateShipmentSchema,
            { id: s.id, ...values },
            updateShipment,
          )
        }
        onDone={() => setEditing(false)}
        submitLabel="Save"
      />
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">{s.partnerName}</span>
        {s.aggregatorName && (
          <span className="text-sm text-muted-foreground">
            via {s.aggregatorName}
          </span>
        )}
        <span className="ml-auto text-sm">
          {SHIPMENT_STATUS_LABELS[s.status]}
          {multiple && current && " · current"}
        </span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">AWB</dt>
        <dd className="wrap-anywhere">
          {s.awb === null ? (
            <span className="text-muted-foreground">Not added yet</span>
          ) : s.trackingUrl ? (
            <a
              href={s.trackingUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-8 items-center gap-1 text-primary underline underline-offset-4"
            >
              {s.awb}
              <ExternalLink className="size-3.5" aria-hidden />
              <span className="sr-only">(track, opens in a new tab)</span>
            </a>
          ) : (
            s.awb
          )}
        </dd>
        <dt className="text-muted-foreground">Shipping cost</dt>
        <dd>{formatMoney(s.shippingCost)}</dd>
        {s.dispatchDate && (
          <>
            <dt className="text-muted-foreground">Dispatched</dt>
            <dd>{formatDateOnly(s.dispatchDate)}</dd>
          </>
        )}
        {s.deliveredDate && (
          <>
            <dt className="text-muted-foreground">Delivered</dt>
            <dd>{formatDateOnly(s.deliveredDate)}</dd>
          </>
        )}
        {(size || s.weightG !== null) && (
          <>
            <dt className="text-muted-foreground">Parcel</dt>
            <dd>
              {[size, s.weightG === null ? null : formatWeight(s.weightG)]
                .filter(Boolean)
                .join(" · ")}
            </dd>
          </>
        )}
      </dl>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          className="h-10"
          onClick={() => setEditing(true)}
        >
          Edit
        </Button>
        {s.status === "docket_raised" && (
          <Button
            type="button"
            variant="ghost"
            className="h-10 text-destructive"
            disabled={remove.pending}
            onClick={() => {
              if (
                window.confirm("Delete this shipment? This can't be undone.")
              ) {
                remove.run(deleteShipment, { id: s.id });
              }
            }}
          >
            Delete
          </Button>
        )}
      </div>
      <FormMessage message={remove.message} />
    </div>
  );
}

function ShipmentForm({
  initial,
  choices,
  onSave,
  onDone,
  submitLabel,
}: {
  initial: ShipmentFormInput;
  choices: Choices;
  onSave: Parameters<typeof useActionForm<ShipmentFormInput>>[1];
  onDone: () => void;
  submitLabel: string;
}) {
  const idPrefix = useId();
  const form = useActionForm<ShipmentFormInput>(initial, onSave, {
    onSuccess: onDone,
  });
  const bind: Bind<ShipmentFormInput> = {
    idPrefix,
    values: form.values,
    error: form.error,
    set: (key, value) => form.set(key, value as never),
  };
  // Settings may have stopped offering one: keep it selectable where it's already used.
  const offered = (list: ShipmentChoice[], kept: string) =>
    list
      .filter((c) => c.active || c.id === kept)
      .map((c) => ({
        value: c.id,
        label: c.active ? c.name : `${c.name} (inactive)`,
      }));

  return (
    <form
      method="post"
      onSubmit={form.submit}
      noValidate
      className="flex flex-col gap-4 rounded-lg border p-3"
    >
      <SelectField
        bind={bind}
        name="bookedVia"
        label="Booked"
        options={BOOKINGS.map((b) => ({ value: b, label: BOOKING_LABELS[b] }))}
      />
      {form.values.bookedVia === "aggregator" && (
        <SelectField
          bind={bind}
          name="aggregatorId"
          label="Aggregator"
          placeholder="Choose the aggregator"
          options={offered(choices.aggregators, initial.aggregatorId)}
        />
      )}
      <SelectField
        bind={bind}
        name="deliveryPartnerId"
        label="Delivery partner"
        placeholder="Choose the courier"
        options={offered(choices.partners, initial.deliveryPartnerId)}
      />
      <TextField
        bind={bind}
        name="awb"
        label="AWB number"
        help="Leave blank until the courier gives one"
        autoCapitalize="none"
      />
      <TextField
        bind={bind}
        name="shippingCost"
        label="Shipping cost (₹, paid to the courier)"
        inputMode="decimal"
      />
      <TextField
        bind={bind}
        name="dispatchDate"
        label="Dispatch date (optional)"
        type="date"
      />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">Parcel (optional)</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <TextField
            bind={bind}
            name="weight"
            label="Weight (g)"
            inputMode="numeric"
          />
          <TextField
            bind={bind}
            name="length"
            label="Length (cm)"
            inputMode="decimal"
          />
          <TextField
            bind={bind}
            name="width"
            label="Width (cm)"
            inputMode="decimal"
          />
          <TextField
            bind={bind}
            name="height"
            label="Height (cm)"
            inputMode="decimal"
          />
        </div>
      </fieldset>
      <FormMessage message={form.message} />
      <div className="flex gap-2">
        <Button type="submit" className="h-11 flex-1" disabled={form.pending}>
          {form.pending ? "Saving…" : submitLabel}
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
