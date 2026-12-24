import type {PaymentStatus} from "@feasta/shared-types";
import {bookingStatusLabels} from "@/lib/presentation/booking-status-labels";
import type {AdminBookingOverallPaymentStatus} from "./admin-booking-types";

export function adminBookingNumber(booking: {id: string; reference: string}): string | null {
  return booking.reference && booking.reference !== booking.id ? booking.reference : null;
}

/** Display occasion/event type without raw slug casing. */
export function adminBookingEventTypeLabel(value: string | null | undefined): string {
  const cleaned = value?.trim();
  if (!cleaned) {
    return "Event type unavailable";
  }

  return cleaned
    .split(/[_\s-]+/u)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export {bookingStatusLabels as adminBookingStatusLabels};

export const adminBookingPaymentLabels: Record<AdminBookingOverallPaymentStatus | PaymentStatus, string> = {
  unavailable: "Unavailable",
  unpaid: "Unpaid",
  pending: "Preparing payment checkout",
  processing: "Awaiting payment confirmation",
  partially_paid: "Partially paid",
  paid: "Paid",
  partially_refunded: "Partially refunded",
  failed: "Failed",
  expired: "Expired",
  refunded: "Refunded",
};

export function adminBookingStatusLabel(status: string): string {
  return (bookingStatusLabels as Record<string, string>)[status] ??
    (status === "waiting_payment" ? bookingStatusLabels.waiting_for_down_payment : "Unknown status");
}

export function adminBookingPaymentLabel(status: string): string {
  return (adminBookingPaymentLabels as Record<string, string>)[status] ?? "Unknown payment status";
}

export function adminProviderRequestLabel(status: string): string {
  if (status === "pending") return "Waiting for provider response";
  if (status === "accepted") return "Accepted";
  if (status === "rejected") return "Rejected";
  if (status === "payment_processing") return "Awaiting payment confirmation";
  return adminBookingStatusLabel(status);
}
