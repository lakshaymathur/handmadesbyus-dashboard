import { z } from "zod";
import type { paymentMode, paymentType } from "@/db/schema";
import { MAX_PRICE_PAISE } from "@/features/products/schema";
import { dateOnlyField } from "@/lib/dates";
import { moneyField } from "@/lib/money";
import type { Same } from "@/lib/types";

// Payments against an order (§2.8): the form's schema, shared by the browser and the
// actions. Amounts are typed as positive rupees; refunds are stored negative.

export const PAYMENT_MODES = [
  "upi",
  "cash",
  "bank_transfer",
  "card",
  "other",
] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
const modesMatch: Same<PaymentMode, (typeof paymentMode.enumValues)[number]> =
  true;
void modesMatch;

export const MODE_LABELS: Record<PaymentMode, string> = {
  upi: "UPI",
  cash: "Cash",
  bank_transfer: "Bank transfer",
  card: "Card",
  other: "Other",
};

export const PAYMENT_TYPES = ["advance", "balance", "refund"] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];
const typesMatch: Same<PaymentType, (typeof paymentType.enumValues)[number]> =
  true;
void typesMatch;

export const TYPE_LABELS: Record<PaymentType, string> = {
  advance: "Advance",
  balance: "Balance",
  refund: "Refund",
};

const paymentShape = {
  amount: moneyField().pipe(
    z
      .number()
      .min(1, "Enter the amount")
      .max(MAX_PRICE_PAISE, "That's more than ₹10,00,000"),
  ),
  paidOn: dateOnlyField(),
  mode: z.enum(PAYMENT_MODES),
  type: z.enum(PAYMENT_TYPES),
  reference: z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(100, "Keep it under 100 characters"))
    .transform((s) => (s === "" ? null : s)),
};

export const addPaymentSchema = z.object({
  orderId: z.uuid(),
  ...paymentShape,
});
export const updatePaymentSchema = z.object({ id: z.uuid(), ...paymentShape });
export const paymentIdSchema = z.object({ id: z.uuid() });

export type PaymentFormInput = z.input<typeof addPaymentSchema>;

/** The stored amount: refunds are negative (DB CHECK payments_amount_sign). */
export function signedAmount(type: PaymentType, paise: number): number {
  return type === "refund" ? -paise : paise;
}
