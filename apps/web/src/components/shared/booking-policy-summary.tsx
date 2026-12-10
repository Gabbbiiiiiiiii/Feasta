"use client";
import {useLifecycleNow} from "./booking-lifecycle-status";
import {AWAITING_COMPLETION_LABEL, BOOKING_REVIEW_MESSAGE, COMPLETION_ON_HOLD_LABEL, ENDED_REVIEW_MESSAGE} from "@/lib/presentation/booking-lifecycle";
import type {BookingPolicyPresentation} from "@/lib/payments/booking-policy-v3-presentation";
const money = (value: number) => new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"}).format(value / 100);
const time = (value: string) => new Intl.DateTimeFormat("en-PH", {timeZone: "Asia/Manila", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true}).format(new Date(value));
export function BookingPolicySummary({policy, audience = "customer"}: {policy?: BookingPolicyPresentation | null; audience?: "customer" | "provider" | "admin"}) {
  const now = useLifecycleNow(policy?.endAt);
  if (!policy) return null;
  const ended = policy.endAt != null && now != null && now >= policy.endAt;
  const endedReview = policy.endedReview || (ended && policy.state === "review");
  const hasUnpaidBalance = policy.remainingAmountInCentavos != null && policy.remainingAmountInCentavos > 0;
  const flexibleUnpaid = Boolean(policy.flexibleArrangedBalance && hasUnpaidBalance);
  const label = ended && policy.state === "in_progress"
    ? (flexibleUnpaid ? "Event ended · Awaiting remaining balance" : AWAITING_COMPLETION_LABEL)
    : endedReview && policy.completionHold ? COMPLETION_ON_HOLD_LABEL : policy.label;
  return <section className="my-3 rounded-xl border p-4" aria-label="Booking payment policy">
    <h3 className="font-semibold">{label}</h3>
    {endedReview && <p>{policy.completionHold ? ENDED_REVIEW_MESSAGE : BOOKING_REVIEW_MESSAGE}</p>}
    {policy.state === "hold" && <p>Your payment was started before the deadline. We’re waiting for final payment confirmation.</p>}
    {flexibleUnpaid && ["upcoming", "preparation", "in_progress"].includes(policy.state) && <>
      <p>Remaining balance: {money(policy.remainingAmountInCentavos!)}</p>
      <p>{audience === "customer"
        ? "Flexible arranged payment — pay online anytime or settle directly with your caterer."
        : "Flexible arranged payment — your event proceeds without payment blocks. The customer can pay online anytime, or you can mark the balance received directly once paid."}</p></>}
    {!flexibleUnpaid && ["due", "grace_period", "upcoming"].includes(policy.state) && hasUnpaidBalance && <>
      <p>Remaining balance: {money(policy.remainingAmountInCentavos!)}</p>
      <p>Due by {time(policy.deadlineAt)} (24 hours before the event).</p></>}
    {!flexibleUnpaid && policy.state === "overdue" && hasUnpaidBalance && <>
      <p>Remaining balance: {money(policy.remainingAmountInCentavos!)}</p>
      <p>Was due: {time(policy.deadlineAt)}</p>
      <p>{audience === "customer"
        ? "The remaining balance is past its 24-hour due time. Your booking remains confirmed — you can still pay the remaining balance online to finalize this booking."
        : "The customer’s remaining balance is past its 24-hour due time. The booking remains confirmed and online payment is still open."}</p></>}
    {policy.allocation && <><p>Remaining balance was not paid by the final payment deadline.</p>
      <p>Payment deadline: {time(policy.deadlineAt)}</p>
      {audience !== "provider" && <><p>Paid deposit: {money(policy.allocation.deposit)}</p>
        <p>{audience === "customer" ? "Refund to you" : "Customer refund (70%)"}: {money(policy.allocation.customerRefund)}</p></>}
      <p>Reservation compensation{audience === "admin" ? " (20%)" : ""}: {money(policy.allocation.providerCompensation)}</p>
      {audience === "provider" ? <p>This amount compensates for the event schedule reserved before the Customer’s payment-default cancellation.</p>
        : <p>FEASTA cancellation/platform fee{audience === "admin" ? " (10%)" : ""}: {money(policy.allocation.fee)}</p>}
      <p>Refund status: {policy.allocation.refundStatus}</p></>}
  </section>;
}
