"use client";

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  useEffect,
  useId,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react";
import { FormMessage } from "@/components/form-field";
import { validateThenRun } from "@/lib/client-action";
import { cn } from "@/lib/utils";
import { changeStatus } from "../actions";
import type { DashboardOrder } from "../dashboard";
import { STATUS_LABELS, type OrderStatus } from "../lifecycle";
import { statusChangeSchema } from "../schema";
import { OrderCard } from "./order-card";
import { StatusBadge } from "./status-badge";
import { ChangeStatusForm } from "./status-controls";

/** Drops on these open a form first: they ask for a date or a reason. */
const ASK_FIRST: readonly OrderStatus[] = ["delivered", "cancelled"];

type Move = { orderId: string; to: OrderStatus };

/**
 * One column per status (§3.1); drag a card to another column to move the order. The
 * server checks the same rules as the order page; a refusal puts the card back and says
 * why on it. On phones the columns scroll sideways and a card is picked up with a long
 * press, so a normal swipe still scrolls.
 */
export function KanbanBoard({
  orders,
  statuses,
  today,
  dueSoonDays,
}: {
  orders: DashboardOrder[];
  /** Columns, in lifecycle order. */
  statuses: OrderStatus[];
  today: string;
  dueSoonDays: number;
}) {
  // dnd-kit's own ids differ between the server and the browser: give it a stable one.
  const dndId = useId();
  const [, startTransition] = useTransition();
  const [shown, moveShown] = useOptimistic(orders, (list, move: Move) =>
    list.map((o) => (o.id === move.orderId ? { ...o, status: move.to } : o)),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  // A refusal changes nothing on the server, so the orders stay the same object. New
  // orders mean something moved: the old refusals no longer apply.
  const [errorsFor, setErrorsFor] = useState(orders);
  if (errorsFor !== orders) {
    setErrorsFor(orders);
    setErrors({});
  }
  const [dragging, setDragging] = useState<DashboardOrder | null>(null);
  const [asking, setAsking] = useState<{
    order: DashboardOrder;
    to: OrderStatus;
  } | null>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 250, tolerance: 8 },
    }),
    useSensor(KeyboardSensor),
  );

  function onDragStart(event: DragStartEvent) {
    setDragging(shown.find((o) => o.id === event.active.id) ?? null);
  }

  function onDragEnd(event: DragEndEvent) {
    setDragging(null);
    const order = shown.find((o) => o.id === event.active.id);
    const to = event.over?.id as OrderStatus | undefined;
    if (!order || !to || to === order.status) return;
    setErrors(({ [order.id]: _old, ...rest }) => rest);
    if (ASK_FIRST.includes(to)) {
      setAsking({ order, to });
      return;
    }
    startTransition(async () => {
      moveShown({ orderId: order.id, to });
      const result = await validateThenRun(
        statusChangeSchema,
        {
          orderId: order.id,
          to,
          note: "",
          deliveredDate: "",
          cancelReason: "",
          refundOwed: false,
        },
        changeStatus,
      );
      if (result && !result.ok) {
        setErrors((e) => ({ ...e, [order.id]: result.error }));
      }
    });
  }

  return (
    <>
      <DndContext
        id={dndId}
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) =>
              `Picked up order ${label(shown, active.id)}.`,
            onDragOver: ({ active, over }) =>
              over
                ? `Order ${label(shown, active.id)} is over ${STATUS_LABELS[over.id as OrderStatus]}.`
                : `Order ${label(shown, active.id)} is no longer over a column.`,
            onDragEnd: ({ active, over }) =>
              over
                ? `Order ${label(shown, active.id)} dropped on ${STATUS_LABELS[over.id as OrderStatus]}.`
                : `Order ${label(shown, active.id)} dropped.`,
            onDragCancel: ({ active }) =>
              `Moving order ${label(shown, active.id)} was cancelled.`,
          },
        }}
      >
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-3 md:snap-none">
          {statuses.map((status) => (
            <Column
              key={status}
              status={status}
              orders={shown.filter((o) => o.status === status)}
              errors={errors}
              today={today}
              dueSoonDays={dueSoonDays}
            />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className="w-72 rotate-2 rounded-lg shadow-lg">
              <OrderCard
                order={dragging}
                today={today}
                dueSoonDays={dueSoonDays}
                compact
              />
            </div>
          )}
        </DragOverlay>
      </DndContext>
      {asking && (
        <AskDialog
          order={asking.order}
          to={asking.to}
          today={today}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

function label(orders: DashboardOrder[], id: string | number): string {
  return orders.find((o) => o.id === id)?.code ?? "";
}

function Column({
  status,
  orders,
  errors,
  today,
  dueSoonDays,
}: {
  status: OrderStatus;
  orders: DashboardOrder[];
  errors: Record<string, string>;
  today: string;
  dueSoonDays: number;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      aria-label={STATUS_LABELS[status]}
      className={cn(
        "flex w-[80vw] max-w-72 shrink-0 snap-start flex-col gap-2 rounded-lg bg-muted/50 p-2 md:w-auto md:max-w-none md:min-w-56 md:flex-1",
        isOver && "ring-2 ring-ring",
      )}
    >
      <h2 className="flex items-center gap-2 px-1 pt-1">
        <StatusBadge status={status} />
        <span className="text-sm text-muted-foreground">{orders.length}</span>
      </h2>
      <ul className="flex min-h-24 flex-col gap-2">
        {orders.map((order) => (
          <li key={order.id}>
            <DraggableCard
              order={order}
              error={errors[order.id]}
              today={today}
              dueSoonDays={dueSoonDays}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function DraggableCard({
  order,
  error,
  today,
  dueSoonDays,
}: {
  order: DashboardOrder;
  error: string | undefined;
  today: string;
  dueSoonDays: number;
}) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({
    id: order.id,
  });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-roledescription="Draggable order"
      aria-label={`${order.code}, ${STATUS_LABELS[order.status]}. Press space to move.`}
      // A long press picks the card up: keep the phone's own menu and text selection away.
      className={cn(
        "touch-manipulation select-none [-webkit-touch-callout:none]",
        isDragging && "opacity-40",
      )}
    >
      <OrderCard
        order={order}
        today={today}
        dueSoonDays={dueSoonDays}
        compact
      />
      {error && (
        <div className="px-1 pt-1">
          <FormMessage message={{ ok: false, text: error }} />
        </div>
      )}
    </div>
  );
}

/** Delivered (which date?) and Cancelled (why? refund?) ask before moving. */
function AskDialog({
  order,
  to,
  today,
  onClose,
}: {
  order: DashboardOrder;
  to: OrderStatus;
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
      aria-label={`Move ${order.code} to ${STATUS_LABELS[to]}`}
      className="m-auto w-[calc(100vw-2rem)] max-w-md rounded-lg bg-background p-0 text-foreground backdrop:bg-black/50"
    >
      <div className="flex flex-col gap-2 p-3">
        <p className="font-medium">
          {order.code} · {order.customer.name}
        </p>
        <ChangeStatusForm
          base={{
            orderId: order.id,
            note: "",
            deliveredDate: "",
            cancelReason: "",
            refundOwed: false,
          }}
          status={order.status}
          today={today}
          to={to}
          onDone={() => ref.current?.close()}
        />
      </div>
    </dialog>
  );
}
