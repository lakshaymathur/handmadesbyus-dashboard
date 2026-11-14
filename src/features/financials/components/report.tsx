import { SegmentedControl, segmentClass } from "@/components/segmented-control";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { CATEGORY_LABELS } from "@/features/expenses/schema";
import { STATUS_LABELS } from "@/features/orders/lifecycle";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { grossProfit, netProfit, shippingMargin } from "../calc";
import { periodUrl, type Period } from "../period";
import type { FinancialsReport, MoneyOrder } from "../queries";

// The Financials page's sections (§3.6). Server components: no client JS.

const PERIOD_CHOICES = [
  { kind: "this-month", label: "This month" },
  { kind: "last-month", label: "Last month" },
  { kind: "custom", label: "Custom" },
] as const;

/** This month / last month / custom dates. Works without JS (the form is a GET). */
export function PeriodPicker({ period }: { period: Period }) {
  return (
    <div className="flex flex-col gap-3">
      <SegmentedControl label="Period" as="nav">
        {PERIOD_CHOICES.map(({ kind, label }) => (
          <Link
            key={kind}
            href={
              kind === "custom"
                ? periodUrl("custom", { from: period.from, to: period.to })
                : periodUrl(kind)
            }
            aria-current={period.kind === kind ? "true" : undefined}
            className={segmentClass(period.kind === kind)}
          >
            {label}
          </Link>
        ))}
      </SegmentedControl>
      {period.error && (
        <p role="alert" className="text-sm text-destructive">
          {period.error}
        </p>
      )}
      {period.kind === "custom" && (
        <form
          action="/financials"
          method="get"
          className="flex flex-wrap items-end gap-2"
        >
          <input type="hidden" name="period" value="custom" />
          <label className="flex flex-col gap-1 text-sm">
            From
            <input
              type="date"
              name="from"
              defaultValue={period.from}
              required
              className="h-11 rounded-lg border bg-background px-3"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            To
            <input
              type="date"
              name="to"
              defaultValue={period.to}
              required
              className="h-11 rounded-lg border bg-background px-3"
            />
          </label>
          <Button type="submit" variant="outline" className="h-11">
            Show
          </Button>
        </form>
      )}
    </div>
  );
}

function Row({
  label,
  value,
  sign,
  muted = false,
  strong = false,
}: {
  label: React.ReactNode;
  value: number;
  sign?: "+" | "−";
  muted?: boolean;
  strong?: boolean;
}) {
  return (
    <>
      <dt
        className={cn(
          muted && "pl-3 text-sm text-muted-foreground",
          strong && "font-medium",
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "text-right tabular-nums",
          muted && "text-sm text-muted-foreground",
          strong && "font-medium",
          strong && value < 0 && "text-destructive",
        )}
      >
        {sign && value !== 0 && (
          <span className="sr-only">{sign === "−" ? "minus " : "plus "}</span>
        )}
        {sign === "−" && value !== 0 ? "−" : ""}
        {formatMoney(value)}
      </dd>
    </>
  );
}

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-3">
      <h3 className="font-medium">{title}</h3>
      {children}
    </section>
  );
}

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

/** Net profit and how it's made up (§3.6). */
export function ProfitAndLoss({
  report,
  expensesHref,
}: {
  report: FinancialsReport;
  /** The Expenses page for this period, when it's a single month. */
  expensesHref?: string;
}) {
  const s = report.sums;
  const net = netProfit(s);
  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-lg border p-3">
        <p className="text-sm text-muted-foreground">Net profit</p>
        <p
          className={cn(
            "font-heading text-3xl font-semibold tabular-nums",
            net < 0 && "text-destructive",
          )}
        >
          {formatMoney(net)}
        </p>
        <p className="text-sm text-muted-foreground">
          Revenue {formatMoney(s.revenue)} from{" "}
          {plural(s.deliveredOrders, "delivered order")}
        </p>
      </div>
      <Card title="Profit and loss">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          <Row
            label={`Revenue (${plural(s.deliveredOrders, "order")} delivered)`}
            value={s.revenue}
          />
          <Row label="incl. shipping charged" value={s.shippingCharged} muted />
          <Row label="after discounts of" value={s.discounts} muted />
          <Row label="Cost of goods" value={s.cogs} sign="−" />
          <Row label="Gross profit" value={grossProfit(s)} muted />
          <Row
            label="Courier (delivered orders)"
            value={s.courierCost}
            sign="−"
          />
          <Row
            label={`Courier on returns (${plural(s.returnedOrders, "RTO")})`}
            value={s.rtoCourierCost}
            sign="−"
          />
          <Row
            label={
              expensesHref ? (
                <Link
                  href={expensesHref}
                  className="underline-offset-4 hover:underline"
                >
                  Expenses
                </Link>
              ) : (
                "Expenses"
              )
            }
            value={s.expenses}
            sign="−"
          />
          {report.expensesByCategory.map((e) => (
            <Row
              key={e.category}
              label={CATEGORY_LABELS[e.category]}
              value={e.amount}
              muted
            />
          ))}
          <div className="col-span-2 my-1 border-t" />
          <Row label="Net profit" value={net} strong />
        </dl>
      </Card>
      <p className="text-xs text-muted-foreground">
        Revenue counts orders on their delivered date, at their order total.
        Returned orders aren&apos;t revenue, but their courier cost is counted
        on the day they were marked Returned.
      </p>
    </div>
  );
}

/** Shipping, cash and pipeline: the smaller cards. */
export function MoneyCards({ report }: { report: FinancialsReport }) {
  const s = report.sums;
  const margin = shippingMargin(s);
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <Card title="Shipping">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          <Row label="Charged to customers" value={s.shippingCharged} />
          <Row label="Paid to couriers" value={s.courierCost} />
          <Row
            label={margin < 0 ? "Shortfall" : "Difference"}
            value={margin}
            strong
          />
        </dl>
      </Card>
      <Card title="Cash in this period">
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          <Row label="Received" value={report.cash.received} />
          <Row label="Refunded" value={report.cash.refunded} sign="−" />
          <Row
            label="Net"
            value={report.cash.received - report.cash.refunded}
            strong
          />
        </dl>
      </Card>
      <Card title="Pipeline today">
        <p className="text-sm text-muted-foreground">
          {plural(report.pipeline.orders, "open order")}, not revenue yet
        </p>
        <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
          <Row label="Worth" value={report.pipeline.value} />
          <Row label="Already paid" value={report.pipeline.paid} muted />
        </dl>
      </Card>
    </div>
  );
}

function OrderMoneyList({
  orders,
  count,
}: {
  orders: MoneyOrder[];
  count: number;
}) {
  return (
    <>
      <ul className="divide-y rounded-lg border">
        {orders.map((o) => (
          <li key={o.id}>
            <Link
              href={`/orders/${o.id}`}
              className="flex min-h-14 items-center gap-3 px-3 py-2 hover:bg-muted"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-medium">{o.code}</span>
                <span className="text-sm wrap-anywhere text-muted-foreground">
                  {o.customerName} · {STATUS_LABELS[o.status]}
                </span>
              </span>
              <span className="font-medium tabular-nums">
                {formatMoney(Math.abs(o.due))}
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground"
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>
      {count > orders.length && (
        <p className="text-center text-sm text-muted-foreground">
          Showing {orders.length} of {count}.
        </p>
      )}
    </>
  );
}

/** Money still to collect, and money to give back, as of today. */
export function Balances({ report }: { report: FinancialsReport }) {
  const { receivables, returnedUnpaid, refundsDue } = report;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <h3 className="flex items-baseline justify-between gap-3 font-medium">
          <span>
            To collect{" "}
            <span className="text-sm font-normal text-muted-foreground">
              {plural(receivables.count, "order")}
            </span>
          </span>
          <span className="tabular-nums">{formatMoney(receivables.total)}</span>
        </h3>
        {receivables.count === 0 ? (
          <p className="text-sm text-muted-foreground">
            Every order is paid up.
          </p>
        ) : (
          <OrderMoneyList
            orders={receivables.orders}
            count={receivables.count}
          />
        )}
      </div>
      {refundsDue.count > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="flex items-baseline justify-between gap-3 font-medium">
            <span>
              Refunds due{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {plural(refundsDue.count, "order")}
              </span>
            </span>
            <span className="text-destructive tabular-nums">
              {formatMoney(Math.abs(refundsDue.total))}
            </span>
          </h3>
          <OrderMoneyList orders={refundsDue.orders} count={refundsDue.count} />
        </div>
      )}
      {returnedUnpaid.count > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="flex items-baseline justify-between gap-3 font-medium">
            <span>
              Returned, unpaid{" "}
              <span className="text-sm font-normal text-muted-foreground">
                {plural(returnedUnpaid.count, "order")}
              </span>
            </span>
            <span className="tabular-nums">
              {formatMoney(returnedUnpaid.total)}
            </span>
          </h3>
          <p className="text-sm text-muted-foreground">
            Came back to us (RTO) without being paid for, so not counted as
            money to collect.
          </p>
          <OrderMoneyList
            orders={returnedUnpaid.orders}
            count={returnedUnpaid.count}
          />
        </div>
      )}
    </div>
  );
}
