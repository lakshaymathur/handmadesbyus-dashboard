import {
  customerName,
  formatAddress,
  formatMobile,
} from "@/features/customers/format";
import { formatDateOnly, type DateOnly } from "@/lib/dates";
import { formatSize } from "@/lib/units";

// The ready-to-ship list (§3.5): plain text of the Ready for pickup queue, to paste into
// a chat with the delivery partner or save as a .txt file. Plain text only (no Markdown),
// so it reads the same in WhatsApp, SMS, email or Notepad.

export type ShipListItem = {
  productName: string;
  lengthMm: number | null;
  widthMm: number | null;
  heightMm: number | null;
  quantity: number;
};

export type ShipListOrder = {
  orderCode: string;
  firstName: string;
  lastName: string | null;
  mobile: string;
  altMobile: string | null;
  address: {
    line1: string;
    line2: string | null;
    landmark: string | null;
    city: string;
    state: string;
    pin: string;
  };
  items: ShipListItem[];
};

function itemLine(item: ShipListItem): string {
  const size =
    formatSize(item.lengthMm, item.widthMm, item.heightMm) ?? "size not set";
  return `- ${item.productName} | ${size} | Qty ${item.quantity}`;
}

function orderBlock(order: ShipListOrder, n: number): string {
  const contact = order.altMobile
    ? `${formatMobile(order.mobile)} / ${formatMobile(order.altMobile)}`
    : formatMobile(order.mobile);
  return [
    `${n}. ${order.orderCode}`,
    `Name: ${customerName(order)}`,
    `Contact: ${contact}`,
    `Address: ${formatAddress(order.address)}`,
    "Items:",
    ...order.items.map(itemLine),
  ].join("\n");
}

/** The whole list, orders in the order given (the queue's: soonest promised first). */
export function formatShipList(
  orders: ShipListOrder[],
  today: DateOnly,
): string {
  const count = orders.length === 1 ? "1 order" : `${orders.length} orders`;
  const header = `Ready to ship - ${formatDateOnly(today)} - ${count}`;
  return (
    [header, ...orders.map((o, i) => orderBlock(o, i + 1))].join("\n\n") + "\n"
  );
}

/** "ready-to-ship-2026-11-23.txt" */
export function shipListFilename(today: DateOnly): string {
  return `ready-to-ship-${today}.txt`;
}
