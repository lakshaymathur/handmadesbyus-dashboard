import { cn } from "@/lib/utils";

/**
 * A row of mutually exclusive choices (This month / Last month, Cards / Board…). Its
 * segments are the caller's own links or buttons styled with `segmentClass`, marked
 * with aria-current (links) or aria-pressed (buttons).
 */
export function SegmentedControl({
  label,
  as: Tag = "div",
  className,
  children,
}: {
  label: string;
  /** "nav" when the segments are links to other pages. */
  as?: "div" | "nav";
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Tag
      role={Tag === "div" ? "group" : undefined}
      aria-label={label}
      className={cn("flex w-fit rounded-lg border p-0.5 text-sm", className)}
    >
      {children}
    </Tag>
  );
}

/** Classes for one segment of a `SegmentedControl`. */
export function segmentClass(active: boolean, className?: string): string {
  return cn(
    "flex h-9 items-center rounded-md px-3",
    active
      ? "bg-foreground text-background"
      : "text-muted-foreground hover:text-foreground",
    className,
  );
}
