import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ListSkeleton, PageHeader } from "@/components/page-header";
import { PageSection } from "@/components/page-section";
import {
  TopProductsChart,
  TrendChart,
} from "@/features/financials/components/charts";
import {
  Balances,
  MoneyCards,
  PeriodPicker,
  ProfitAndLoss,
} from "@/features/financials/components/report";
import { parsePeriod } from "@/features/financials/period";
import { getFinancials } from "@/features/financials/queries";
import { monthOf, monthRange, todayIST } from "@/lib/dates";

export const metadata: Metadata = { title: "Financials · HandMadesByUs" };

/** Financials (§3.6) for this month, last month or custom dates. */
export default function FinancialsPage({
  searchParams,
}: PageProps<"/financials">) {
  return (
    <section className="flex flex-col gap-6">
      <PageHeader title="Financials" back={{ href: "/more", label: "More" }} />
      {/* The period comes from the URL, so it's read inside <Suspense>. */}
      <Suspense fallback={<ListSkeleton />}>
        <Report searchParams={searchParams} />
      </Suspense>
    </section>
  );
}

async function Report({
  searchParams,
}: Pick<PageProps<"/financials">, "searchParams">) {
  const params = await searchParams;
  // "Today" belongs to the request, not to a prerender.
  await connection();
  const period = parsePeriod(params, todayIST());
  const report = await getFinancials(period);
  // A whole calendar month links to that month's expenses.
  const month = monthOf(period.from);
  const wholeMonth =
    monthRange(month).from === period.from &&
    monthRange(month).to === period.to;

  return (
    <>
      <PeriodPicker period={period} />
      <h2 className="font-heading text-lg font-semibold">{period.label}</h2>
      <ProfitAndLoss
        report={report}
        expensesHref={wholeMonth ? `/expenses?month=${month}` : undefined}
      />
      <MoneyCards report={report} />
      <PageSection title="Revenue and profit, last 12 months">
        <TrendChart trend={report.trend} />
      </PageSection>
      <PageSection title="Top products">
        <p className="text-sm text-muted-foreground">
          Orders delivered in {period.label}. Profit is after each order&apos;s
          discount and the items&apos; cost.
        </p>
        {report.top.byQuantity.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nothing delivered in this period.
          </p>
        ) : (
          <TopProductsChart
            byQuantity={report.top.byQuantity}
            byProfit={report.top.byProfit}
          />
        )}
      </PageSection>
      <PageSection title="Balances today">
        <Balances report={report} />
      </PageSection>
    </>
  );
}
