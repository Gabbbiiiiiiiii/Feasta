import {arrangedPaymentView, isFlexibleArrangedPayment} from "@/lib/payments/arranged-payment-view";
import {BOOKING_REVIEW_LABEL, BOOKING_REVIEW_MESSAGE, COMPLETION_ON_HOLD_LABEL, ENDED_REVIEW_MESSAGE} from "@/lib/presentation/booking-lifecycle";
import {scheduledEventWindow} from "@/lib/presentation/scheduled-event-window";
export type BookingPolicyPresentation = {
  endAt?: number | null; endedReview?: boolean; completionHold?: boolean; flexibleArrangedBalance?: boolean; explanation?: string; label: string; state: "upcoming" | "due" | "grace_period" | "overdue" | "hold" | "review" | "preparation" | "in_progress" | "awaiting_completion" | "completed" | "cancelled" | "expired";
  dueAt: string; deadlineAt: string; preparationAt: string; eventAt: string;
  remainingAmountInCentavos: number | null; readyToComplete: boolean;
  allocation: null | {deposit: number; customerRefund: number; providerCompensation: number; fee: number; refundStatus: string};
};
/** Server read-model projection only. Never authorizes a mutation or checkout. */
export function bookingPolicyV3Presentation(data: Readonly<Record<string, unknown>>, now = new Date()): BookingPolicyPresentation | null {
  if (data.remainingBalanceTimingSchemaVersion !== 3) return null;
  const date = (value: unknown): Date | null => {
    try {
      const parsed = typeof value === "string" ? new Date(value) : (value as {toDate?: () => Date})?.toDate?.();
      return parsed instanceof Date && Number.isFinite(parsed.getTime()) ? parsed : null;
    } catch { return null; }
  };
  const event = date(data.eventStartAt), due = date(data.remainingBalanceDueAt), hard = date(data.hardPaymentDeadlineAt), prep = date(data.preparationStartsAt);
  const policy = data.bookingLifecyclePolicySnapshot as Record<string, unknown> | null;
  const arrangement = arrangedPaymentView(data.arrangedPaymentOffer);
  const flexibleArrangedBalance = isFlexibleArrangedPayment(arrangement);
  const arrangedDue = arrangement?.schemaVersion === 1 && arrangement.status === "accepted" && arrangement.balanceDueAt
    ? Date.parse(arrangement.balanceDueAt)
    : null;
  const expectedDue = event ? event.getTime() - 48 * 3_600_000 : Number.NaN;
  const expectedHard = (arrangedDue ?? expectedDue) + 24 * 3_600_000;
  if (!event || !due || !hard || !prep || data.balanceDueHoursBeforeEvent !== 48 ||
    due.getTime() !== (arrangedDue ?? expectedDue) || due.getTime() > expectedDue || hard.getTime() !== expectedHard ||
    prep.getTime() !== event.getTime() - 24 * 3_600_000 || policy?.schemaVersion !== 3 || policy.providerStartsManually !== false ||
    policy.requiresFullPayment !== true || policy.autoStartAtScheduledTime !== true || policy.providerConfirmsCompletion !== true) return null;
  const enforcement = data.remainingBalanceEnforcement as {status?: unknown} | null;
  const eligibility = data.refundEligibilityState as {activeCancellationRequestId?: unknown} | null;
  const cancellationLocked = data.activeCancellationRequestId != null || data.approvedCancellationRequestId != null ||
    eligibility?.activeCancellationRequestId != null;
  const locked = cancellationLocked || data.refundExecutionLock != null;
  let completionHold = false;
  const unlockedClean = !locked &&
    data.reconciliationRequired !== true && data.lifecycleReconciliationRequired !== true &&
    (enforcement == null || enforcement.status === "clear");
  const clear = data.settlementStatus === "fully_settled" && data.outstandingAmountInCentavos === 0 && unlockedClean;
  const flexibleDepositSettled = flexibleArrangedBalance &&
    data.settlementStatus === "deposit_settled" &&
    Number(data.outstandingAmountInCentavos) > 0 &&
    unlockedClean;
  const canProgress = clear || flexibleDepositSettled;
  let state: BookingPolicyPresentation["state"] = "upcoming", label = "Confirmed / Upcoming";
  if (data.status === "cancelled") { state = "cancelled"; label = "Booking cancelled"; }
  else if (data.status === "expired") { state = "expired"; label = "Expired"; }
  else if (data.status === "completed") { state = "completed"; label = "Completed"; }
  else if (locked || enforcement?.status === "reconciliation_required" || data.lifecycleReconciliationRequired === true || data.reconciliationRequired === true) { state = "review"; label = BOOKING_REVIEW_LABEL; completionHold = !cancellationLocked; }
  else if (enforcement?.status === "on_hold") { state = "hold"; label = "Payment confirmation pending"; }
  else if (canProgress && ["confirmed", "in_progress"].includes(String(data.status)) && now >= event) { state = "in_progress"; label = "In Progress"; }
  else if (canProgress && data.status === "confirmed" && now >= prep) { state = "preparation"; label = "Preparation Period"; }
  else if (!flexibleArrangedBalance && data.status === "confirmed" && Number(data.outstandingAmountInCentavos) > 0 && now >= hard) { state = "overdue"; label = "Remaining balance overdue"; }
  else if (!flexibleArrangedBalance && Number(data.outstandingAmountInCentavos) > 0 && now >= hard) { state = "review"; label = "Payment review required"; }
  else if (!flexibleArrangedBalance && data.status === "confirmed" && Number(data.outstandingAmountInCentavos) > 0 && now >= due) {
    state = now.getTime() === due.getTime() ? "due" : "grace_period";
    label = state === "due" ? "Remaining balance due" : "Payment grace period";
  }
  let allocation: BookingPolicyPresentation["allocation"] = null;
  const frozen = data.paymentDefaultAllocation as Record<string, unknown> | null;
  if (state === "cancelled" && data.cancellationReason === "remaining_balance_unpaid_at_deadline" && frozen?.schemaVersion === 1 &&
    frozen.customerRefundRateBps === 7000 && frozen.providerReservationCompRateBps === 2000 && frozen.feastaCancellationFeeRateBps === 1000) {
    const deposit = frozen.paidDepositInCentavos as number, customerRefund = frozen.customerDefaultRefundAmountInCentavos as number;
    const providerCompensation = frozen.providerReservationCompAmountInCentavos as number, fee = frozen.feastaCancellationFeeAmountInCentavos as number;
    if ([deposit, customerRefund, providerCompensation, fee].every(value => Number.isSafeInteger(value) && value >= 0) && deposit > 0 &&
      customerRefund === Number(BigInt(deposit) * BigInt(7000) / BigInt(10000)) && providerCompensation === Number(BigInt(deposit) * BigInt(2000) / BigInt(10000)) &&
      customerRefund + providerCompensation + fee === deposit) allocation = {deposit, customerRefund, providerCompensation, fee,
        refundStatus: enforcement?.status === "refunded" ? "Refunded" : enforcement?.status === "reconciliation_required" ? "Review required" : "Processing"};
  }
  const window = scheduledEventWindow(data);
  const end = window ? new Date(window.end) : null;
  let explanation: string | undefined;
  if (state === "in_progress" && end && now >= end) {
    if (clear) {
      state = "awaiting_completion";
      label = "Awaiting Completion";
    } else if (flexibleDepositSettled) {
      label = "Event ended · Awaiting remaining balance";
      explanation = "The event has ended with a flexible remaining balance still unpaid. Once the balance is paid online or recorded as received directly, the booking can be completed.";
    }
  }
  const endedReview = state === "review" && end != null && now >= end;
  if (endedReview && completionHold) label = COMPLETION_ON_HOLD_LABEL;
  if (endedReview) explanation = completionHold ? ENDED_REVIEW_MESSAGE : BOOKING_REVIEW_MESSAGE;
  return {label, state, completionHold, flexibleArrangedBalance, endAt: window?.end ?? null, endedReview, explanation, dueAt: due.toISOString(), deadlineAt: hard.toISOString(), preparationAt: prep.toISOString(), eventAt: event.toISOString(),
    remainingAmountInCentavos: Number.isSafeInteger(data.outstandingAmountInCentavos) ? data.outstandingAmountInCentavos as number : null,
    readyToComplete: state === "awaiting_completion" && clear && end != null && Number.isFinite(end.getTime()) && now >= end, allocation};
}
