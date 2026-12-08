import {fireEvent, render, screen} from "@testing-library/react";
import {describe, expect, it, vi} from "vitest";
vi.mock("@/lib/firebase/client", () => ({auth: {}, functions: {}, initializeBrowserAppCheck: vi.fn()}));
import {bookingPolicyV3Presentation} from "@/lib/payments/booking-policy-v3-presentation";
import {balanceEnforcementBlocksActions} from "@/lib/payments/remaining-balance-enforcement";
import {ENDED_REVIEW_MESSAGE} from "@/lib/presentation/booking-lifecycle";
import {BookingPolicySummary} from "@/components/shared/booking-policy-summary";
import {BookingPaymentAgreementReview} from "@/components/customer/bookings/booking-payment-agreement-review";
import {parseBookingPaymentAgreements} from "@/lib/customer/bookings/customer-booking-agreement";
import {summarizeAdminFinancialLedger} from "@/lib/admin/reports/admin-financial-report-domain";
import type {AdminFinancialLedgerRow} from "@/lib/admin/reports/admin-financial-report-types";
import {bookingAgreementFixture} from "./booking-agreement-fixture";
const event = new Date("2026-10-16T18:00:00+08:00");
const time = (hours: number) => ({toDate: () => new Date(event.getTime() - hours * 3_600_000)});
const raw = () => ({remainingBalanceTimingSchemaVersion: 3, balanceDueHoursBeforeEvent: 48,
  eventStartAt: time(0), remainingBalanceDueAt: time(48), hardPaymentDeadlineAt: time(24), preparationStartsAt: time(24),
  eventDate: time(0), eventTime: "18:00", eventEndTime: "20:00", bookingLifecyclePolicySnapshot: {schemaVersion: 3, preparationLeadTimeHours: 24,
    providerStartsManually: false, requiresFullPayment: true, autoStartAtScheduledTime: true, providerConfirmsCompletion: true},
  status: "confirmed", settlementStatus: "deposit_settled", outstandingAmountInCentavos: 500000});
describe("v3 booking presentation", () => {
  it.each([[48 * 3_600_000 + 1, "upcoming"], [48 * 3_600_000, "due"], [48 * 3_600_000 - 1, "grace_period"], [24 * 3_600_000, "overdue"]])(
    "uses server read time at offset %s", (offset, state) => expect(bookingPolicyV3Presentation(raw(), new Date(event.getTime() - offset))?.state).toBe(state));
  it("shows overdue banner without cancelling and keeps late online remaining-balance checkout open", () => {
    const overdueTime = new Date(event.getTime() - 24 * 3_600_000);
    const overdue = bookingPolicyV3Presentation(raw(), overdueTime);
    expect(overdue).toMatchObject({state: "overdue", label: "Remaining balance overdue"});
    expect(balanceEnforcementBlocksActions(raw(), overdueTime.getTime())).toBe(false);
    expect(balanceEnforcementBlocksActions(raw(), event.getTime() + 60_000)).toBe(false);
    expect(balanceEnforcementBlocksActions({...raw(), remainingBalanceEnforcement: {status: "on_hold"}}, overdueTime.getTime())).toBe(true);
    expect(balanceEnforcementBlocksActions({...raw(), remainingBalanceEnforcement: {status: "reconciliation_required"}}, overdueTime.getTime())).toBe(true);
    render(<BookingPolicySummary policy={overdue} audience="customer" />);
    expect(screen.getByText("Remaining balance overdue")).toBeVisible();
    expect(screen.getByText(/Your booking remains confirmed/u)).toBeVisible();
  });
  it("holds and cancellation override time, and trusted payment clears preparation", () => {
    expect(bookingPolicyV3Presentation({...raw(), remainingBalanceEnforcement: {status: "on_hold"}}, event)?.state).toBe("hold");
    expect(bookingPolicyV3Presentation({...raw(), status: "cancelled"}, event)?.state).toBe("cancelled");
    const paid = {...raw(), settlementStatus: "fully_settled", outstandingAmountInCentavos: 0};
    expect(bookingPolicyV3Presentation(paid, time(24).toDate())?.state).toBe("preparation");
    expect(bookingPolicyV3Presentation(paid, event)?.state).toBe("in_progress");
    const atEnd = new Date(event.getTime() + 2 * 3_600_000);
    expect(bookingPolicyV3Presentation(paid, new Date(atEnd.getTime() - 1))?.readyToComplete).toBe(false);
    const awaiting = bookingPolicyV3Presentation(paid, atEnd);
    expect(awaiting?.readyToComplete).toBe(true);
    expect(awaiting?.state).toBe("awaiting_completion");
    expect(awaiting?.label).toBe("Awaiting Completion");
    render(<BookingPolicySummary policy={awaiting} audience="provider" />);
    expect(screen.getByText("Awaiting Completion")).toBeVisible();
    expect(bookingPolicyV3Presentation({...paid, eventEndTime: "25:00"}, atEnd)?.readyToComplete).toBe(false);
    expect(bookingPolicyV3Presentation({...paid, activeCancellationRequestId: "private_id"}, event)?.state).toBe("review");
    expect(bookingPolicyV3Presentation({...paid, status: "completed"}, event)?.state).toBe("completed");
    expect(bookingPolicyV3Presentation({...raw(), remainingBalanceTimingSchemaVersion: 2}, event)).toBeNull();
  });
  it.each([
    {activeCancellationRequestId: "locked"},
    {approvedCancellationRequestId: "locked"},
    {refundEligibilityState: {activeCancellationRequestId: "locked"}},
    {refundExecutionLock: {id: "locked"}},
  ])("withholds V3 completion after the service end for cancellation lock %j", (lock) => {
    const paid = {...raw(), status: "in_progress", settlementStatus: "fully_settled", outstandingAmountInCentavos: 0};
    const now = new Date(event.getTime() + 3 * 3_600_000);
    expect(bookingPolicyV3Presentation(paid, now)?.readyToComplete).toBe(true);
    expect(bookingPolicyV3Presentation({...paid, ...lock}, now)).toMatchObject({state: "review", readyToComplete: false});
  });
  it("labels an ended, fully settled booking with lifecycle reconciliation as Completion on hold", () => {
    const held = {...raw(), status: "in_progress", settlementStatus: "fully_settled", outstandingAmountInCentavos: 0, lifecycleReconciliationRequired: true};
    const original = {...held};
    const atEnd = new Date(event.getTime() + 2 * 3_600_000);
    expect(bookingPolicyV3Presentation(held, new Date(atEnd.getTime() - 1))).toMatchObject({state: "review", label: "Booking review required", completionHold: true, endedReview: false, readyToComplete: false});
    const ended = bookingPolicyV3Presentation(held, atEnd);
    expect(ended).toMatchObject({state: "review", label: "Completion on hold", completionHold: true, endedReview: true, explanation: ENDED_REVIEW_MESSAGE, readyToComplete: false});
    expect(held).toEqual(original);
    render(<BookingPolicySummary policy={ended} audience="provider" />);
    expect(screen.getByText("Completion on hold")).toBeVisible();
    expect(screen.getByText(ENDED_REVIEW_MESSAGE)).toBeVisible();
    expect(screen.queryByText("Booking review required")).not.toBeInTheDocument();
    expect(bookingPolicyV3Presentation({...held, activeCancellationRequestId: "cancel"}, atEnd)).toMatchObject({state: "review", label: "Booking review required", completionHold: false, readyToComplete: false});
    expect(bookingPolicyV3Presentation({...held, status: "completed"}, atEnd)).toMatchObject({state: "completed", label: "Completed", completionHold: false});
  });
  it.each([["cancellation_pending", "Processing"], ["refunded", "Refunded"], ["reconciliation_required", "Review required"]])(
    "shows trusted refund status %s and the actual default breakdown", (status, label) => {
      const policy = bookingPolicyV3Presentation({...raw(), status: "cancelled", cancellationReason: "remaining_balance_unpaid_at_deadline",
        remainingBalanceEnforcement: {status}, paymentDefaultAllocation: {schemaVersion: 1, paidDepositInCentavos: 500000,
          customerRefundRateBps: 7000, providerReservationCompRateBps: 2000, feastaCancellationFeeRateBps: 1000,
          customerDefaultRefundAmountInCentavos: 350000, providerReservationCompAmountInCentavos: 100000, feastaCancellationFeeAmountInCentavos: 50000}}, event);
      render(<BookingPolicySummary policy={policy} />);
      expect(screen.getByText(`Refund status: ${label}`)).toBeVisible();
      expect(screen.getByText(/Refund to you.*3,500/u)).toBeVisible();
      expect(screen.getByText(/Reservation compensation.*1,000/u)).toBeVisible();
      expect(screen.getByText(/FEASTA cancellation.*500/u)).toBeVisible();
      expect(document.body.textContent).not.toMatch(/checkout_|pay_|reconciliation_required/u);
    });
});
describe("Booking & Payment Agreement review", () => {
  it("displays server amounts and keeps payment default separate from normal cancellation", () => {
    const agreement = bookingAgreementFixture("provider_private");
    const onChange = vi.fn();
    const view = render(<BookingPaymentAgreementReview agreements={[agreement]} acknowledged={{}} onChange={onChange} error={null} onReload={vi.fn()} />);
    const checkbox = screen.getByRole("checkbox");
    expect(
  screen.getByText(
    "Birthday Buffet Package",
  ),
).toBeVisible();

expect(
  screen.getByText(
    "Buffet Setup",
  ),
).toBeVisible();

expect(
  screen.getByText(
    "Deposit eligibility cutoff",
  ),
).toBeVisible();

expect(
  screen.getAllByText(
    /October 13, 2026 at 6:00 PM/u,
  ).length,
).toBeGreaterThanOrEqual(1);

expect(
  screen.getByText(
    /eligibility is finalized when the booking request is submitted/u,
  ),
).toBeVisible();
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText("Failure to Pay Remaining Balance")).toBeVisible();
    expect(screen.getByText(/separate from the Cancellation Refund Policy/u)).toBeVisible();
    expect(
      screen.getByText(
        /The deposit option is currently available/u,
      ),
    ).toBeVisible();

    expect(
      screen.getByText(
        /Submit this booking on or before/u,
      ),
    ).toBeVisible();
    fireEvent.click(checkbox);
    expect(onChange).toHaveBeenCalledWith(agreement.providerId, agreement.agreementKey);
    view.rerender(<BookingPaymentAgreementReview agreements={[agreement]} acknowledged={{[agreement.providerId]: agreement.agreementKey}} onChange={onChange} error={null} onReload={vi.fn()} />);
    expect(checkbox).toBeChecked();
    view.rerender(<BookingPaymentAgreementReview agreements={[{...agreement, agreementKey: "b".repeat(64)}]} acknowledged={{[agreement.providerId]: agreement.agreementKey}} onChange={onChange} error={null} onReload={vi.fn()} />);
    expect(checkbox).not.toBeChecked();
    expect(document.body.textContent).not.toContain("provider_private");
  });
  it("accepts exact server allocation despite floating-point rounding", () => {
    const basis = bookingAgreementFixture("provider_test");
    const agreement = {
      ...basis,
      grossAmountInCentavos: 180,
      requiredUpfrontAmountInCentavos: 90,
      remainingBalanceInCentavos: 90,
      depositEligible: true,
      paymentDefaultAllocation: {
        customerDefaultRefundAmountInCentavos: 63,
        providerReservationCompAmountInCentavos: 18,
        feastaCancellationFeeAmountInCentavos: 9,
      },
    };

    expect(parseBookingPaymentAgreements([agreement])).toHaveLength(1);

    expect(() => parseBookingPaymentAgreements([{
      ...agreement,
      paymentDefaultAllocation: {
        ...agreement.paymentDefaultAllocation,
        customerDefaultRefundAmountInCentavos: 62,
      },
    }])).toThrow("Booking agreement allocation is invalid.");
  });

  it("accepts simplified agreements without 72h cutoff or auto-cancel default allocation", () => {
    const basis = bookingAgreementFixture("provider_simplified");
    const simplified = {
      ...basis,
      depositEligibilityCutoffAt: null,
      paymentDefaultAllocation: null,
    };
    expect(parseBookingPaymentAgreements([simplified])).toHaveLength(1);
    render(<BookingPaymentAgreementReview agreements={[simplified]} acknowledged={{}} onChange={vi.fn()} error={null} onReload={vi.fn()} />);
    expect(screen.queryByText("Deposit eligibility cutoff")).not.toBeInTheDocument();
    expect(screen.queryByText("Failure to Pay Remaining Balance")).not.toBeInTheDocument();
    expect(screen.getByText(/Remaining balance is due 24 hours before the scheduled event start/u)).toBeVisible();
    expect(screen.getByText(/Late balances remain payable online and are not automatically cancelled/u)).toBeVisible();
  });
  it("preserves valid full-payment agreement behavior", () => {
    const basis = bookingAgreementFixture("provider_test");
    const agreement = {
      ...basis,
      grossAmountInCentavos: 180,
      requiredUpfrontAmountInCentavos: 180,
      remainingBalanceInCentavos: 0,
      depositEligible: false,
      paymentDefaultAllocation: null,
    };

    expect(parseBookingPaymentAgreements([agreement])).toHaveLength(1);

    expect(() => parseBookingPaymentAgreements([{
      ...agreement,
      remainingBalanceInCentavos: 1,
    }])).toThrow();
  });
  it("strictly rejects conflicting disclosure amounts and schedules", () => {
    const agreement = {...bookingAgreementFixture("provider_test"), timingSchemaVersion: 3};
    expect(() =>
  parseBookingPaymentAgreements([
    {
      ...agreement,
      depositEligibilityCutoffAt:
        agreement.eventStartAt,
    },
  ]),
).toThrow();

expect(() =>
  parseBookingPaymentAgreements([
    {
      ...agreement,
      selection: {
        shouldNotReachBrowser:
          true,
      },
    },
  ]),
).toThrow();
    expect(parseBookingPaymentAgreements([agreement])).toHaveLength(1);
    expect(() => parseBookingPaymentAgreements([{...agreement, remainingBalanceInCentavos: 1}])).toThrow();
    expect(() => parseBookingPaymentAgreements([{...agreement, hardPaymentDeadlineAt: agreement.eventStartAt}])).toThrow();
    expect(() => parseBookingPaymentAgreements([{...agreement, paymentDefaultAllocation: {...agreement.paymentDefaultAllocation, feastaCancellationFeeAmountInCentavos: 1}}])).toThrow();
  });
});
it("reports ledger fee exactly once, reverses ordinary commission, and does not count the adjustment as another refund", () => {
  const empty = {ledgerEntryId: "entry", paymentId: "payment", providerRequestId: "request", mainEventId: "event", providerId: "provider", currency: "PHP",
    grossAmountInCentavos: 0, refundAmountInCentavos: 0, commissionAccruedInCentavos: 0, commissionReversedInCentavos: 0,
    providerVatAccruedInCentavos: 0, providerVatReversedInCentavos: 0, platformVatAccruedInCentavos: 0, platformVatReversedInCentavos: 0,
    withholdingAccruedInCentavos: 0, withholdingReversedInCentavos: 0, createdAt: "2026-10-15T00:00:00Z"};
  const rows = [{...empty, entryType: "payment_settled", grossAmountInCentavos: 500000, commissionAccruedInCentavos: 50000},
    {...empty, entryType: "refund_completed", refundAmountInCentavos: 350000, commissionReversedInCentavos: 35000},
    {...empty, entryType: "payment_default_allocation_completed", commissionReversedInCentavos: 15000, feastaCancellationFeeEarnedInCentavos: 50000, providerReservationCompInCentavos: 100000}] as AdminFinancialLedgerRow[];
  const summary = summarizeAdminFinancialLedger(rows, 0);
  expect(summary.feastaRevenueInCentavos).toBe(50000);
  expect(summary.commissionNetMovementInCentavos).toBe(0);
  expect(summary.customerCashMovementInCentavos).toBe(150000);
  expect(summary.providerReservationCompInCentavos).toBe(100000);
  expect(summary.completedRefundCount).toBe(1);
});
