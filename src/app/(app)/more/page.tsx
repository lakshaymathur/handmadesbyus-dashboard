import {
  ChartColumn,
  ChevronRight,
  Receipt,
  Settings,
  Truck,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/features/auth/components/sign-out-button";

export const metadata: Metadata = { title: "More · HandMadesByUs" };

export default function MorePage() {
  return (
    <section className="flex flex-col gap-4">
      <h1 className="font-heading text-xl font-semibold">More</h1>
      <Link
        href="/shipments"
        className="flex h-12 items-center gap-3 rounded-lg border px-3 hover:bg-muted"
      >
        <Truck className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">Shipping</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
      <Link
        href="/financials"
        className="flex h-12 items-center gap-3 rounded-lg border px-3 hover:bg-muted"
      >
        <ChartColumn className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">Financials</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
      <Link
        href="/expenses"
        className="flex h-12 items-center gap-3 rounded-lg border px-3 hover:bg-muted"
      >
        <Receipt className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">Expenses</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
      <Link
        href="/settings"
        className="flex h-12 items-center gap-3 rounded-lg border px-3 hover:bg-muted"
      >
        <Settings className="size-4 text-muted-foreground" aria-hidden />
        <span className="flex-1">Settings</span>
        <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
      </Link>
      <div className="max-w-xs">
        <SignOutButton />
      </div>
    </section>
  );
}
