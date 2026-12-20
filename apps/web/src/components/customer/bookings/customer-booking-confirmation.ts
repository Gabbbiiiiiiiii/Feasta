import type {
  CustomerBooking,
  CustomerBookingProviderRequest,
} from "@/lib/customer/bookings/customer-booking-types";
import {hasPartialUpfrontPayment} from "@/lib/payments/customer-payment-presentation";

type CustomerBookingConfirmationTone =
  | "success"
  | "info"
  | "warning"
  | "neutral";

type CustomerBookingConfirmationPresentation = {
  eyebrow: string;
  title: string;
  description: string;
  tone: CustomerBookingConfirmationTone;
};

type CustomerProviderPaymentPresentation = {
  label: string;
  status: string;
  description: string;
  showPaidAt: boolean;
  showRefundedAt: boolean;
};

export function bookingConfirmationPresentation(
  booking: CustomerBooking,
  providerRequests: readonly CustomerBookingProviderRequest[],
): CustomerBookingConfirmationPresentation {
  const statuses = providerRequests.map((request) => request.status);
  const allCompleted = statuses.length > 0 &&
    statuses.every((status) => status === "completed");
  const hasReplacementIssue = statuses.some((status) =>
    ["rejected", "cancelled", "expired"].includes(status),
  );
  const hasInProgress = statuses.some((status) => status === "in_progress");
  const hasProcessing = providerRequests.some((request) =>
    request.status === "payment_processing" ||
    request.paymentStatus === "processing",
  );
  const confirmedCount = statuses.filter((status) =>
    ["confirmed", "in_progress", "completed"].includes(status),
  ).length;
  const allConfirmed = statuses.length > 0 &&
    statuses.every((status) => status === "confirmed");
  const hasWaitingPayment = providerRequests.some((request) =>
    request.status === "waiting_for_down_payment" || request.checkoutOptions.length > 0,
  );
  const hasAwaitingProvider = statuses.some((status) =>
    status === "pending" || status === "accepted",
  );

  if (allCompleted && booking.status === "completed") {
    return {
      eyebrow: "Booking completed",
      title: "All provider services are completed",
      description:
        "Your provider services have been marked completed. Review each completed service separately and keep this booking timeline for your records.",
      tone: "success",
    };
  }

  if (
    booking.status === "cancelled" ||
    booking.status === "expired" ||
    booking.status === "rejected"
  ) {
    return {
      eyebrow: "Booking record",
      title: booking.status === "cancelled"
        ? "This booking was cancelled"
        : booking.status === "rejected"
          ? "This booking was rejected"
          : "This booking expired",
      description:
        "Review the provider service records and timeline for the latest authoritative details.",
      tone: "neutral",
    };
  }

  if (hasReplacementIssue || booking.status === "needs_provider_replacement") {
    return {
      eyebrow: "Action needed",
      title: "A provider service needs attention",
      description:
        "Review the affected provider request. Other provider services continue to keep their own confirmation and payment states.",
      tone: "warning",
    };
  }

  if (hasInProgress || booking.status === "in_progress") {
    return {
      eyebrow: "Event underway",
      title: "Provider services are in progress",
      description:
        "At least one provider has started service. Review each provider card for its current state and use messaging when available.",
      tone: "info",
    };
  }

  if (hasProcessing) {
    return {
      eyebrow: "Verification in progress",
      title: "A provider payment is still processing",
      description:
        "FEASTA is waiting for payment confirmation. The affected provider service is not confirmed yet.",
      tone: "info",
    };
  }

  if (allConfirmed && booking.status === "confirmed") {
    return {
      eyebrow: "Booking confirmed",
      title: providerRequests.length === 1
        ? "Your provider service is confirmed"
        : "All provider services are confirmed",
      description:
        "Review the event schedule below and use Message Provider when you need to coordinate event details.",
      tone: "success",
    };
  }

  if (confirmedCount > 0) {
    return {
      eyebrow: "Booking progress",
      title: "Some provider services are confirmed",
      description:
        "Provider services progress independently. Review each request for outstanding responses, payment verification, or payment steps.",
      tone: "info",
    };
  }

  if (hasWaitingPayment || booking.status === "waiting_for_down_payment") {
    return {
      eyebrow: "Payment needed",
      title: "Payment is required to continue with your booking.",
      description: "Review each booked service and choose from its available payment options.",
      tone: "warning",
    };
  }

  if (hasAwaitingProvider || booking.status === "pending_provider_approval") {
    return {
      eyebrow: "Awaiting providers",
      title: "Provider responses are still pending",
      description:
        "Providers respond independently. Return here to review each response and its next available action.",
      tone: "neutral",
    };
  }

  if (booking.status === "completed") {
    return {
      eyebrow: "Booking record",
      title: "Completion is being reconciled",
      description:
        "Review the provider service states and timeline for the latest authoritative booking activity.",
      tone: "neutral",
    };
  }

  return {
    eyebrow: "Booking status",
    title: "Review your current booking state",
    description:
      "Review the event, provider services, and timeline for the latest authoritative information.",
    tone: "neutral",
  };
}

export function providerPaymentPresentation(
  request: CustomerBookingProviderRequest,
): CustomerProviderPaymentPresentation {
  if (request.lifecycle?.initialPaymentExpired && request.status === "expired") return {
    label: "Payment expired — Submit a new booking request", status: "expired",
    description: "The previous reservation is no longer valid. A new request is subject to current availability, prices and policies.",
    showPaidAt: false, showRefundedAt: false,
  };
  if (request.lifecycle?.initialPaymentReview && ["accepted", "waiting_for_down_payment", "payment_processing"].includes(request.status)) return {
    label: "Payment verification required — Contact support", status: "pending",
    description: "FEASTA must verify the original reservation and payment records. Do not start another payment for this request.",
    showPaidAt: false, showRefundedAt: false,
  };
  const partialUpfront = hasPartialUpfrontPayment({
    amount: request.amount,
    upfrontAmount: request.downPaymentAmount,
  });

  if (request.paymentStatus === "refunded") {
    return {
      label: partialUpfront ? "Upfront payment refunded" : "Payment refunded",
      status: "refunded",
      description: partialUpfront
        ? "The recorded provider upfront payment was refunded. No cancellation is implied by this payment state."
        : "The recorded provider payment was refunded. No cancellation is implied by this payment state.",
      showPaidAt: false,
      showRefundedAt: true,
    };
  }

  if (request.paymentStatus === "partially_refunded") {
    return {
      label: "Partially refunded",
      status: "partially_refunded",
      description:
        "A partial refund has been recorded for this provider payment. Review your receipt for net paid and refunded amounts.",
      showPaidAt: true,
      showRefundedAt: true,
    };
  }

  if (
    request.status === "payment_processing" ||
    request.paymentStatus === "processing"
  ) {
    return {
      label: "Payment processing",
      status: "processing",
      description:
        "FEASTA is waiting for payment confirmation before confirming this provider service.",
      showPaidAt: false,
      showRefundedAt: false,
    };
  }

  if (
    request.downPaymentAmount === 0 &&
    ["confirmed", "in_progress", "completed"].includes(request.status)
  ) {
    return {
      label: "No upfront payment required",
      status: request.status,
      description:
        "This provider service was confirmed without an online upfront payment.",
      showPaidAt: false,
      showRefundedAt: false,
    };
  }

  if (request.paymentStatus === "paid" || request.paymentStatus === "partially_paid") {
    const isPartiallySettled =
      request.settlementStatus === "deposit_settled" ||
      request.paymentStatus === "partially_paid";
    const isFullySettled = request.settlementStatus === "fully_settled";
    return {
      label: request.settlementStatus === "deposit_settled" ? "Deposit paid" : isFullySettled ? "Full payment confirmed" : partialUpfront ? "Upfront payment confirmed" : "Full payment confirmed",
      status: isPartiallySettled && !isFullySettled ? "partially_paid" : "paid",
      description: isFullySettled
        ? "Your full payment is confirmed."
        : partialUpfront
          ? "Your initial payment is confirmed."
          : "Your full payment is confirmed.",
      showPaidAt: true,
      showRefundedAt: false,
    };
  }

  if (request.paymentStatus === "failed") {
    return {
      label: "Payment failed",
      status: "failed",
      description: partialUpfront
        ? "The provider upfront payment was not confirmed. Use the available secure action when you are ready to retry."
        : "The full payment was not confirmed. Use the available secure action when you are ready to retry.",
      showPaidAt: false,
      showRefundedAt: false,
    };
  }

  if (request.paymentStatus === "expired") {
    return {
      label: "Payment session expired",
      status: "expired",
      description:
        "The previous payment session expired without confirming this provider service.",
      showPaidAt: false,
      showRefundedAt: false,
    };
  }

  if (request.status === "waiting_for_down_payment") {
    return request.checkoutOptions.some((option) => option.choice === "minimum") ? {
      label: "Initial payment required",
      status: "waiting_for_down_payment",
      description:
        "Choose from the available payment options.",
      showPaidAt: false,
      showRefundedAt: false,
    } : {
      label: "Full payment required",
      status: "waiting_for_down_payment",
      description:
        "The full amount is required to continue.",
      showPaidAt: false,
      showRefundedAt: false,
    };
  }

  if (["rejected", "cancelled", "expired"].includes(request.status)) {
    return {
      label: "No active payment",
      status: request.status,
      description: partialUpfront
        ? "No provider upfront-payment action is available for this request."
        : "No payment action is available for this request.",
      showPaidAt: false,
      showRefundedAt: false,
    };
  }

  if (request.status === "accepted") return {
    label: "Acceptance verification pending", status: "accepted",
    description: "The provider must verify the original acceptance before payment can become available. An elapsed reservation cannot be renewed.",
    showPaidAt: false, showRefundedAt: false,
  };

  return {
    label: "Payment not yet required",
    status: request.status,
    description: partialUpfront
      ? "No confirmed provider upfront payment is recorded for this request."
      : "No confirmed provider payment is recorded for this request.",
    showPaidAt: false,
    showRefundedAt: false,
  };
}

export type {
  CustomerBookingConfirmationPresentation,
  CustomerBookingConfirmationTone,
  CustomerProviderPaymentPresentation,
};
