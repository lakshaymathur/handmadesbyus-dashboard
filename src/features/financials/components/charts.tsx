"use client";

import { useState } from "react";
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatYearMonth } from "@/lib/dates";
import { formatMoney, formatMoneyShort } from "@/lib/money";
import { cn } from "@/lib/utils";
import { niceTicks, type ProductSales, type TrendPoint } from "../calc";

// Financials charts (§3.6), built to the dataviz rules: one y-axis (both series are
// rupees), thin marks, recessive grid, a legend for two series, a hover tooltip, and a
// table for anyone who can't read the chart. Colours are --series-1/2 (globals.css).

const AXIS = { fontSize: 12, fill: "var(--muted-foreground)" };

function Swatch({ kind }: { kind: "bar" | "line" }) {
  return kind === "bar" ? (
    <span
      className="inline-block size-3 rounded-sm"
      style={{ background: "var(--series-1)" }}
      aria-hidden
    />
  ) : (
    <span
      className="inline-block h-0.5 w-4 rounded-full"
      style={{ background: "var(--series-2)" }}
      aria-hidden
    />
  );
}

function TrendTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: readonly { payload?: unknown }[];
}) {
  const point = (payload?.[0]?.payload as { point?: TrendPoint } | undefined)
    ?.point;
  if (!active || !point) return null;
  return (
    <div className="rounded-lg border bg-background px-3 py-2 text-sm shadow-md">
      <p className="font-medium">{formatYearMonth(point.month)}</p>
      <p className="flex items-center gap-2">
        <Swatch kind="bar" />
        Revenue {formatMoney(point.revenue)}
      </p>
      <p className="flex items-center gap-2">
        <Swatch kind="line" />
        Net profit {formatMoney(point.netProfit)}
      </p>
    </div>
  );
}

/** Monthly revenue (bars) and net profit (line), oldest month first. */
export function TrendChart({ trend }: { trend: TrendPoint[] }) {
  const hasLoss = trend.some((p) => p.netProfit < 0);
  // Plotted in rupees so the axis picks round rupee steps (₹500, not ₹550 = 55,000
  // paise); the tooltip and table show the exact paise amounts.
  const data = trend.map((point) => ({
    month: point.month,
    revenue: point.revenue / 100,
    netProfit: point.netProfit / 100,
    point,
  }));
  const ticks = niceTicks(
    Math.min(...data.map((d) => Math.min(d.revenue, d.netProfit))),
    Math.max(...data.map((d) => Math.max(d.revenue, d.netProfit))),
  );
  return (
    <figure className="flex flex-col gap-2">
      <div className="flex gap-4 text-sm text-muted-foreground">
        <span className="flex items-center gap-2">
          <Swatch kind="bar" /> Revenue
        </span>
        <span className="flex items-center gap-2">
          <Swatch kind="line" /> Net profit
        </span>
      </div>
      <div className="h-60 w-full" aria-hidden>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            margin={{ top: 8, right: 4, bottom: 0, left: 0 }}
          >
            <CartesianGrid
              vertical={false}
              stroke="var(--border)"
              strokeDasharray="0"
            />
            <XAxis
              dataKey="month"
              tickFormatter={(m: string) => formatYearMonth(m, { short: true })}
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={12}
            />
            <YAxis
              ticks={ticks}
              domain={[ticks[0] ?? 0, ticks.at(-1) ?? 1]}
              tickFormatter={(rupees: number) =>
                formatMoneyShort(Math.round(rupees * 100))
              }
              tick={AXIS}
              tickLine={false}
              axisLine={false}
              width={52}
            />
            {hasLoss && (
              <ReferenceLine y={0} stroke="var(--muted-foreground)" />
            )}
            <Tooltip
              content={({ active, payload }) => (
                <TrendTooltip active={active} payload={payload} />
              )}
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            />
            <Bar
              dataKey="revenue"
              fill="var(--series-1)"
              radius={[4, 4, 0, 0]}
              maxBarSize={18}
              isAnimationActive={false}
            />
            <Line
              dataKey="netProfit"
              stroke="var(--series-2)"
              strokeWidth={2}
              dot={{
                r: 4,
                fill: "var(--series-2)",
                stroke: "var(--background)",
                strokeWidth: 2,
              }}
              activeDot={{ r: 5, stroke: "var(--background)", strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <details className="text-sm">
        <summary className="flex min-h-11 cursor-pointer items-center text-muted-foreground">
          Show as a table
        </summary>
        <table className="w-full">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="py-1 font-normal">Month</th>
              <th className="py-1 text-right font-normal">Revenue</th>
              <th className="py-1 text-right font-normal">Net profit</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {trend.map((p) => (
              <tr key={p.month} className="border-t">
                <td className="py-1">{formatYearMonth(p.month)}</td>
                <td className="py-1 text-right">{formatMoney(p.revenue)}</td>
                <td
                  className={cn(
                    "py-1 text-right",
                    p.netProfit < 0 && "text-destructive",
                  )}
                >
                  {formatMoney(p.netProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

const RANKINGS = {
  quantity: { label: "By quantity", format: (n: number) => String(n) },
  profit: { label: "By profit", format: formatMoney },
} as const;
type Ranking = keyof typeof RANKINGS;

/**
 * Top products by quantity or profit: ranked bars in plain HTML, each with its name
 * on its own line (long product names don't fit beside a bar at phone width) and its
 * value as a direct label, so no axis or tooltip is needed. A loss has no bar.
 */
export function TopProductsChart({
  byQuantity,
  byProfit,
}: {
  byQuantity: ProductSales[];
  byProfit: ProductSales[];
}) {
  const [ranking, setRanking] = useState<Ranking>("quantity");
  const rows = ranking === "quantity" ? byQuantity : byProfit;
  const { format } = RANKINGS[ranking];
  const max = Math.max(1, ...rows.map((p) => p[ranking]));
  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label="Rank products"
        className="flex w-fit rounded-lg border p-0.5 text-sm"
      >
        {(Object.keys(RANKINGS) as Ranking[]).map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={ranking === r}
            onClick={() => setRanking(r)}
            className={cn(
              "flex h-9 items-center rounded-md px-3",
              ranking === r
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {RANKINGS[r].label}
          </button>
        ))}
      </div>
      <ol className="flex flex-col gap-3">
        {rows.map((p) => {
          const value = p[ranking];
          return (
            <li key={p.productId} className="flex flex-col gap-1">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 wrap-anywhere">{p.name}</span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums",
                    value < 0 && "text-destructive",
                  )}
                >
                  {format(value)}
                </span>
              </div>
              <div className="h-2 w-full" aria-hidden>
                {value > 0 && (
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(1, (value / max) * 100)}%`,
                      background: "var(--series-1)",
                    }}
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
