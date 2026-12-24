import type {
  CustomerPaymentChoice,
  MainEventStatus,
  ProviderRequestStatus,
  ProviderRequestType,
} from "@feasta/shared-types";
import type {
  CustomerBookingStatusFilter,
} from "@/lib/customer/bookings/customer-booking-status";

export type {
  CustomerBookingStatusFilter,
} from "@/lib/customer/bookings/customer-booking-status";

export type CustomerBookingService = {
  id: string;
  name: string;
  category: string | null;

  price: number;
  downPaymentPercentage: number;
  downPaymentAmount: number;
};

export type CustomerBookingPaymentOption = {
  choice: CustomerPaymentChoice;
  amount: number;
};

export type CustomerRemainingBalanceStatus =
  | "not_applicable"
  | "not_due"
  | "due_soon"
  | "due"
  | "grace_period"
  | "overdue"
  | "paid"
  | "cancelled";
export type CustomerBookingProviderRequest = {
  arrangedPayment?: import("@/lib/payments/arranged-payment-view").ArrangedPaymentView | null;
  discountSnapshot?: import("@feasta/shared-types").BookingDiscountSnapshot | null;
  serviceVat?: import("./customer-booking-service-vat").CustomerBookingServiceVat;
  specialOffer?: ReturnType<typeof import("./customer-booking-service-vat").specialOfferBreakdown>;
  lifecycle?: import("@/lib/presentation/booking-lifecycle").LifecycleEvidence;
  bookingPolicy?: import("@/lib/payments/booking-policy-v3-presentation").BookingPolicyPresentation | null;
  checkoutOptions: CustomerBookingPaymentOption[];
  customPaymentBounds?: {
    minInCentavos: number;
    maxInCentavos: number;
  } | null;
  initialPaymentExplanation?: string | null;
  balanceEnforcement?: {label: string; explanation: string | null} | null;
  id: string;
  providerRequestId: string;

  mainEventId: string;
  providerId: string;
  providerName: string;

  type: ProviderRequestType;

  packageId: string | null;
  packageName: string | null;

  services: CustomerBookingService[];

  amount: number;
  serviceSubtotalInCentavos?: number | null;
  platformFeeInCentavos?: number | null;
  platformCommissionRateBps?: number | null;
  platformCommissionModel?: string | null;
  downPaymentAmount: number;
  downPaymentPercentage: number;
  remainingBalance: number;

  status: ProviderRequestStatus;
  paymentStatus: string;
  paymentId: string | null;
  settlementStatus: string | null;
  grossSettledAmountInCentavos: number | null;
  outstandingAmountInCentavos: number | null;

  remainingBalanceStatus:
    CustomerRemainingBalanceStatus | null;

  remainingBalanceDueAt: string | null;
  remainingBalanceGraceEndsAt: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;

  requestedAt: string | null;
  respondedAt: string | null;
  acceptedAt: string | null;
  rejectedAt: string | null;
  replacementStatus: string | null;
  confirmedAt: string | null;
  paidAt: string | null;
  refundedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  expiresAt: string | null;
  /** Validated frozen V4 deadline; absent on historical or conflicting records. */
  initialPaymentDeadlineAt?: string | null;
  cancellationCutoff?: import("@/lib/provider/cancellation-cutoff-view").BookingCancellationCutoffView | null;
  eventDate?: string | null;
  eventTime?: string | null;
  eventEndTime?: string | null;
  rescheduleCount?: number;
  latestChangeRequestStatus?: string | null;

  reviewStatus: "not_submitted" | "submitted" | "unavailable";
};

export type CustomerBooking = {
  /** Subscription scope only. All presentation and eligibility still use server DTOs. */
  realtime?: {customerId: string; providerRequestIds: string[]};
  lifecycle?: import("@/lib/presentation/booking-lifecycle").LifecycleEvidence;
  id: string;
  bookingId: string;
  bookingCode: string;

  eventType: string;
  eventDate: string | null;
  eventTime: string;
  eventEndTime: string;

  guestCount: number;
  eventLocation: string;
  eventAddress: string;

  providerId: string;
  providerName: string;

  packageId: string | null;
  packageName: string | null;

  status: MainEventStatus;
  paymentStatus: string;

  estimatedEventTotal: number;
  downPaymentAmount: number;
  remainingBalance: number;

  providerRequestCount: number;
  pendingProviderRequestCount: number;
  acceptedProviderRequestCount: number;
  waitingPaymentProviderRequestCount: number;
  paymentProcessingProviderRequestCount: number;
  confirmedProviderRequestCount: number;
  rejectedProviderRequestCount: number;
  completedProviderRequestCount: number;

  submittedAt: string | null;
  completedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type CustomerBookingStatistics = {
  total: number;
  upcoming: number;
  awaitingProvider: number;
  awaitingPayment: number;
  confirmed: number;
  completed: number;
  cancelledOrExpired: number;
};

export type CustomerBookingFilters = {
  search: string;
  status: CustomerBookingStatusFilter;

  pageSize: number;
  cursor?: string | null;
};

export type CustomerBookingPage = {
  bookings: CustomerBooking[];
  statistics: CustomerBookingStatistics;

  nextCursor: string | null;
  hasMore: boolean;
  totalCount?: number | null;
  totalPages?: number | null;
};

export type CustomerBookingResults = {
  bookings: CustomerBooking[];

  nextCursor: string | null;
  hasMore: boolean;
  totalCount?: number | null;
  totalPages?: number | null;
};

export type CustomerBookingDetails = {
  booking: CustomerBooking;
  providerRequests: CustomerBookingProviderRequest[];
};

export type CustomerBookingDetailsResult = {
  details: CustomerBookingDetails;
};

export type CustomerBookingTimelineActorRole =
  | "customer"
  | "provider"
  | "system";

export type CustomerBookingTimelineEntry = {
  id: string;
  type: string | null;
  status: MainEventStatus | null;
  title: string;
  description: string | null;
  actorRole: CustomerBookingTimelineActorRole | null;
  providerName: string | null;
  createdAt: string;
};

export type CustomerBookingTimeline = {
  entries: CustomerBookingTimelineEntry[];
  truncated: boolean;
};

export type CustomerBookingDetailPageResult = {
  details: CustomerBookingDetails;
  timeline: CustomerBookingTimeline;
};
