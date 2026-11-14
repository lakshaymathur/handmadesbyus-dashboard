import { ExternalLink, Package, Phone, Truck } from "lucide-react";
import Link from "next/link";
import { formatMobile } from "@/features/customers/format";
import { formatDateOnly, type DateOnly } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  itemLabel,
  offersPayment,
  paymentLabel,
  productionSummary,
  quickAction,
  relativeDue,
  type DashboardOrder,
} from "../dashboard";
import { deadlineFlag, OPEN_STATUSES } from "../lifecycle";
import { paymentSummary } from "@/features/payments/balance";
import { RecordPaymentButton } from "@/features/payments/components/record-payment-button";
import { QuickActionButton } from "./quick-action-button";
import { StatusBadge } from "./status-badge";

/** Labels shown before "+N more". */
const SHOWN_ITEMS = 2;
const SHOWN_THUMBNAILS = 3;

/**
 * An order on the dashboard (§3.1). The whole card opens the order (a stretched link);
 * the phone number and the quick action sit above it as their own targets.
 */
export function OrderCard({
  order,
  today,
  dueSoonDays,
  compact = false,
}: {
  order: DashboardOrder;
  today: DateOnly;
  dueSoonDays: number;
  /** Kanban: the column already says the status, and the action is a drag. */
  compact?: boolean;
}) {
  const flag = deadlineFlag(
    order.status,
    order.promisedDate,
    today,
    dueSoonDays,
  );
  const thumbnails = [
    ...new Map(
      order.items
        .filter((i) => i.thumbnailUrl)
        .map((i) => [i.productId, i.thumbnailUrl]),
    ).values(),
  ].slice(0, SHOWN_THUMBNAILS);
  const labels = order.items.map(itemLabel);
  const production =
    order.status === "in_production" || order.status === "on_hold"
      ? productionSummary(order.items)
      : null;
  const action = quickAction(order);
  const money = paymentSummary(order);
  const payment = paymentLabel(order, money);

  return (
    <article className="relative flex flex-col gap-2 rounded-lg border bg-card p-3 hover:bg-muted/50">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Link
          href={`/orders/${order.id}`}
          className="font-medium after:absolute after:inset-0 after:rounded-lg"
        >
          {order.code}
        </Link>
        {!compact && <StatusBadge status={order.status} />}
        {order.priority === "urgent" && (
          <span className="text-xs font-semibold text-destructive">Urgent</span>
        )}
        {flag === "overdue" && (
          <span className="text-xs font-semibold text-destructive">
            Overdue
          </span>
        )}
        {flag === "due_soon" && (
          <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
            Due soon
          </span>
        )}
        <span className="ml-auto flex flex-col items-end text-sm">
          <span className="font-semibold">{formatMoney(order.total)}</span>
          {payment && (
            <span
              className={cn(
                "text-xs",
                payment === "Paid"
                  ? "text-muted-foreground"
                  : "font-medium text-destructive",
              )}
            >
              {payment}
            </span>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 text-sm">
        <span className="wrap-anywhere">{order.customer.name}</span>
        {order.customer.instagramHandle && (
          <span className="wrap-anywhere text-muted-foreground">
            @{order.customer.instagramHandle}
          </span>
        )}
        <a
          href={`tel:+91${order.customer.mobile}`}
          className="relative z-10 -my-2 flex h-10 items-center gap-1 text-primary underline-offset-4 hover:underline"
          aria-label={`Call ${order.customer.name}, ${formatMobile(order.customer.mobile)}`}
        >
          <Phone className="size-3.5" aria-hidden />
          {formatMobile(order.customer.mobile)}
        </a>
      </div>

      <div className="flex items-center gap-2">
        {thumbnails.length > 0 ? (
          <span className="flex shrink-0 -space-x-3">
            {thumbnails.map((url) => (
              // eslint-disable-next-line @next/next/no-img-element -- photos come from /api/photos, which needs the session cookie; the image optimiser fetches without it
              <img
                key={url}
                src={url ?? undefined}
                alt=""
                loading="lazy"
                className="size-11 rounded-md border-2 border-card object-cover"
              />
            ))}
          </span>
        ) : (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-md bg-muted">
            <Package className="size-5 text-muted-foreground" aria-hidden />
          </span>
        )}
        <span className="flex min-w-0 flex-col text-sm">
          {labels.slice(0, SHOWN_ITEMS).map((label, i) => (
            <span key={i} className="truncate">
              {label}
            </span>
          ))}
          {labels.length > SHOWN_ITEMS && (
            <span className="text-muted-foreground">
              +{labels.length - SHOWN_ITEMS} more
            </span>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <span>
          Promised {formatDateOnly(order.promisedDate)}
          {/* Only while it's still being worked on: a delivered order isn't "late". */}
          {OPEN_STATUSES.includes(order.status) ? (
            <span
              className={cn(
                flag === "overdue" && "font-medium text-destructive",
              )}
            >
              {" "}
              ({relativeDue(order.promisedDate, today)})
            </span>
          ) : null}
        </span>
      </div>
      {production && <p className="-mt-1 text-sm">{production}</p>}

      {order.shipment && (
        <p className="-mt-1 flex flex-wrap items-center gap-x-1.5 text-sm">
          <Truck className="size-3.5 text-muted-foreground" aria-hidden />
          {order.shipment.partnerName}
          {order.shipment.awb &&
            (order.shipment.trackingUrl ? (
              <a
                href={order.shipment.trackingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="relative z-10 -my-2 inline-flex h-10 items-center gap-1 text-primary underline-offset-4 hover:underline"
              >
                {order.shipment.awb}
                <ExternalLink className="size-3" aria-hidden />
                <span className="sr-only">(track, opens in a new tab)</span>
              </a>
            ) : (
              <span className="text-muted-foreground">
                {order.shipment.awb}
              </span>
            ))}
        </p>
      )}

      {!compact && (action || offersPayment(money)) && (
        <div className="relative z-10 flex flex-col gap-2">
          {action && <QuickActionButton orderId={order.id} action={action} />}
          {offersPayment(money) && (
            <RecordPaymentButton
              orderId={order.id}
              orderCode={order.code}
              summary={money}
              today={today}
            />
          )}
        </div>
      )}
    </article>
  );
}
