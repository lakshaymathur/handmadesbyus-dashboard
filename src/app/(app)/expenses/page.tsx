import { ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListSkeleton, PageHeader } from "@/components/page-header";
import { ExpenseList } from "@/features/expenses/components/expense-section";
import {
  getExpensesForMonth,
  getPayerChoices,
} from "@/features/expenses/queries";
import { CATEGORY_LABELS } from "@/features/expenses/schema";
import {
  formatYearMonth,
  isYearMonth,
  monthOf,
  monthRange,
  shiftMonth,
  todayIST,
} from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { oneParam } from "@/lib/url-params";

export const metadata: Metadata = { title: "Expenses · HandMadesByUs" };

/** Expenses (§2.9) for one month at a time. */
export default function ExpensesPage({ searchParams }: PageProps<"/expenses">) {
  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Expenses" back={{ href: "/more", label: "More" }} />
      {/* The month comes from the URL, so it's read inside <Suspense>. */}
      <Suspense fallback={<ListSkeleton />}>
        <MonthExpenses searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function MonthExpenses({
  searchParams,
}: Pick<PageProps<"/expenses">, "searchParams">) {
  const asked = oneParam((await searchParams).month) ?? "";
  // "Today" belongs to the request, not to a prerender.
  await connection();
  const today = todayIST();
  const thisMonth = monthOf(today);
  // No future months: nothing can be spent there yet.
  const month = isYearMonth(asked) && asked <= thisMonth ? asked : thisMonth;
  const [{ expenses, byCategory, byPayer, total }, payers] = await Promise.all([
    getExpensesForMonth(month),
    getPayerChoices(),
  ]);
  const monthLink = (m: string) =>
    m === thisMonth ? "/expenses" : `/expenses?month=${m}`;

  return (
    <>
      <nav
        aria-label="Month"
        className="flex items-center justify-between gap-2"
      >
        <Link
          href={monthLink(shiftMonth(month, -1))}
          className="flex size-11 items-center justify-center rounded-lg border hover:bg-muted"
        >
          <ChevronLeft className="size-4" aria-hidden />
          <span className="sr-only">Previous month</span>
        </Link>
        <h2 className="font-heading text-lg font-semibold">
          {formatYearMonth(month)}
        </h2>
        {month < thisMonth ? (
          <Link
            href={monthLink(shiftMonth(month, 1))}
            className="flex size-11 items-center justify-center rounded-lg border hover:bg-muted"
          >
            <ChevronRight className="size-4" aria-hidden />
            <span className="sr-only">Next month</span>
          </Link>
        ) : (
          <span className="size-11" aria-hidden />
        )}
      </nav>

      <dl className="grid grid-cols-[1fr_auto] gap-y-1 rounded-lg border p-3">
        {byCategory.map((c) => (
          <div key={c.category} className="contents">
            <dt className="text-muted-foreground">
              {CATEGORY_LABELS[c.category]}
            </dt>
            <dd className="text-right">{formatMoney(c.amount)}</dd>
          </div>
        ))}
        <dt className="font-medium">Total</dt>
        <dd className="text-right font-medium">{formatMoney(total)}</dd>
      </dl>

      {byPayer.length > 0 && (
        <section
          aria-labelledby="paid-by-heading"
          className="flex flex-col gap-2"
        >
          <h3 id="paid-by-heading" className="text-sm font-medium">
            Paid by
          </h3>
          <dl className="grid grid-cols-[1fr_auto] gap-y-1 rounded-lg border p-3">
            {byPayer.map((p) => (
              <div key={p.userId} className="contents">
                <dt className="min-w-0 wrap-anywhere text-muted-foreground">
                  {p.name}
                </dt>
                <dd className="text-right">{formatMoney(p.amount)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <ExpenseList
        // Remount per month so an open form doesn't carry over.
        key={month}
        expenses={expenses}
        payers={payers}
        defaultDate={month === thisMonth ? today : monthRange(month).to}
      />
    </>
  );
}
