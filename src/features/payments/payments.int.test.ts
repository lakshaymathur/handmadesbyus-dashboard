import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock(
  "next/headers",
  async () => (await import("@/db/test/session")).nextHeadersMock,
);
vi.mock("next/cache", () => ({ refresh: vi.fn() }));

import { db } from "@/db/client";
import { seedSampleData } from "@/db/sample-data";
import { orders, payments } from "@/db/schema";
import { createTestOrder } from "@/db/test/orders";
import { signInTestUser, signOutTestUser } from "@/db/test/session";
import { changeStatus } from "@/features/orders/actions";
import { getCustomerOrders } from "@/features/orders/queries";
import { todayIST } from "@/lib/dates";
import { addPayment, deletePayment, updatePayment } from "./actions";
import { getOrderPayments, netPaidByOrder } from "./queries";
import type { PaymentFormInput } from "./schema";

beforeEach(async () => {
  const { userId } = await signInTestUser();
  await seedSampleData(db, userId);
});

const pay = (
  orderId: string,
  overrides: Partial<PaymentFormInput> = {},
): PaymentFormInput => ({
  orderId,
  amount: "500",
  paidOn: "2026-11-02",
  mode: "upi",
  type: "advance",
  reference: "UPI123",
  ...overrides,
});

describe("payments", () => {
  it("records payments and refunds, refunds stored negative", async () => {
    const orderId = await createTestOrder();
    expect(await addPayment(pay(orderId))).toEqual({
      ok: true,
      data: undefined,
    });
    await addPayment(
      pay(orderId, { amount: "1,980", type: "balance", mode: "cash" }),
    );
    await addPayment(
      pay(orderId, { amount: "100", type: "refund", reference: "" }),
    );
    expect(await getOrderPayments(orderId)).toMatchObject([
      {
        amount: 50_000,
        type: "advance",
        mode: "upi",
        reference: "UPI123",
        by: "asha",
      },
      { amount: 198_000, type: "balance", mode: "cash" },
      { amount: -10_000, type: "refund", reference: null },
    ]);
    expect((await netPaidByOrder([orderId])).get(orderId)).toBe(238_000);
  });

  it("refuses refunds larger than what's been paid", async () => {
    const orderId = await createTestOrder();
    await addPayment(pay(orderId));
    expect(
      await addPayment(pay(orderId, { amount: "600", type: "refund" })),
    ).toEqual({
      ok: false,
      error: "A refund can't be more than what's been paid (₹500).",
      fieldErrors: { amount: ["More than what's been paid"] },
    });
    expect(
      await addPayment(pay(orderId, { amount: "500", type: "refund" })),
    ).toMatchObject({ ok: true });
  });

  it("edits a payment, leaving it out of the refund check", async () => {
    const orderId = await createTestOrder();
    await addPayment(pay(orderId));
    const [payment] = await getOrderPayments(orderId);
    const { orderId: _order, ...fields } = pay(orderId, { amount: "800" });
    expect(
      await updatePayment({ id: payment?.id ?? "", ...fields }),
    ).toMatchObject({ ok: true });
    expect((await getOrderPayments(orderId))[0]?.amount).toBe(80_000);
    // The only payment can't become a refund: nothing would be left to refund.
    expect(
      await updatePayment({ id: payment?.id ?? "", ...fields, type: "refund" }),
    ).toMatchObject({ ok: false });
  });

  it("deletes a payment unless refunds would exceed what's left", async () => {
    const orderId = await createTestOrder();
    await addPayment(pay(orderId));
    await addPayment(pay(orderId, { amount: "200", type: "refund" }));
    const [advance, refund] = await getOrderPayments(orderId);
    expect(await deletePayment({ id: advance?.id ?? "" })).toMatchObject({
      ok: false,
      error:
        "Refunds on this order are more than what would be left. Remove or reduce a refund first.",
    });
    expect(await deletePayment({ id: refund?.id ?? "" })).toMatchObject({
      ok: true,
    });
    expect(await deletePayment({ id: advance?.id ?? "" })).toMatchObject({
      ok: true,
    });
    expect(await db.select().from(payments)).toEqual([]);
  });

  it("refuses future dates and unknown orders", async () => {
    const orderId = await createTestOrder();
    const tomorrow = new Date(
      Date.parse(`${todayIST()}T00:00:00Z`) + 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    expect(await addPayment(pay(orderId, { paidOn: tomorrow }))).toMatchObject({
      ok: false,
      fieldErrors: { paidOn: ["Can't be after today"] },
    });
    expect(
      await addPayment(pay("0b9c6f5e-4f0a-4c1e-9a43-7d4d0d7f3a11")),
    ).toMatchObject({
      ok: false,
      error: "That order no longer exists. Reload the page.",
    });
  });

  it("totals what a customer still owes and is owed back", async () => {
    const open = await createTestOrder(); // ₹2,480
    await addPayment(pay(open)); // ₹500 paid
    const cancelled = await createTestOrder();
    await addPayment(pay(cancelled, { amount: "300" }));
    await changeStatus({
      orderId: cancelled,
      to: "cancelled",
      note: "",
      deliveredDate: "",
      cancelReason: "Test",
      refundOwed: true,
    });
    const [customerId] = (
      await db.select({ id: orders.customerId }).from(orders)
    ).map((o) => o.id);
    const { stats, orders: list } = await getCustomerOrders(customerId ?? "");
    expect(list.map((o) => o.paid).sort()).toEqual([30_000, 50_000]);
    expect(stats).toMatchObject({ balanceDue: 198_000, refundDue: 30_000 });
  });

  it("clears a cancelled order's refund owed once it's refunded", async () => {
    const orderId = await createTestOrder();
    await addPayment(pay(orderId)); // ₹500
    await changeStatus({
      orderId,
      to: "cancelled",
      note: "",
      deliveredDate: "",
      cancelReason: "Changed their mind",
      refundOwed: true,
    });
    const refundOwed = async () =>
      (await db.select({ r: orders.refundOwed }).from(orders))[0]?.r;
    await addPayment(pay(orderId, { amount: "200", type: "refund" }));
    expect(await refundOwed()).toBe(true); // ₹300 still kept
    await addPayment(pay(orderId, { amount: "300", type: "refund" }));
    expect(await refundOwed()).toBe(false);
  });

  it("needs a signed-in user", async () => {
    const orderId = await createTestOrder();
    await signOutTestUser();
    await expect(getOrderPayments(orderId)).rejects.toThrow();
    await expect(netPaidByOrder([orderId])).rejects.toThrow();
    await expect(addPayment(pay(orderId))).rejects.toThrow();
  });
});
