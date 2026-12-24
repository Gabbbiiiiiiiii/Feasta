import type {
  MainEventStatus,
  PaymentStatus,
  ProviderRequestStatus,
  ProviderRequestType,
  RefundEligibilityStage,
} from "@feasta/shared-types";

export type ProviderRefundEligibilityView = {
  evidenceStatus: "policy_backed" | "legacy" | "invalid";
  currentStage: RefundEligibilityStage | null;
  activeCancellationLocked: boolean;
  reconciliationLocked?: boolean;
  canMarkPreparationStarted: boolean;
};

export type ProviderBookingFilter =
  | "waiting_payment"
  | "past"
  | "all"
  | "pending"
  | "accepted"
  | "confirmed"
  | "upcoming"
  | "in_progress"
  | "completed"
  | "cancelled";

export type ProviderBookingFilters = {
  search?: string;
  secondary?: "all" | "completed" | "cancelled" | "refunded" | "disputed";
  dashboard?: import("../dashboard/provider-dashboard-types").ProviderDashboardView;
  status: ProviderBookingFilter;
  pageSize: number;
  cursor?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
};

export type ProviderBookingPayment = {
  id: string;
  status: PaymentStatus;
  amount: number;
  amountInCentavos: number;
  currency: string;
  paymentType: string;
  paidAt: string | null;
  refundedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ProviderBookingService = {
  id: string;
  name: string;
  category: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
};

export type DirectBalancePaymentMethod =
  | "cash"
  | "bank_transfer"
  | "e_wallet"
  | "other";

export type ProviderDirectRemainingBalanceSettlement = {
  amountInCentavos: number;
  paymentMethod: DirectBalancePaymentMethod;
  note: string | null;
  recordedAt: string;
};

export type ProviderBooking = {
  lifecycle?: import("@/lib/presentation/booking-lifecycle").LifecycleEvidence;
  paymentAttention?: "Down Payment Due" | "Remaining Balance Due" | "Payment Being Checked" | null;
  automaticLifecycle?: boolean;
  bookingPolicy?: import("@/lib/payments/booking-policy-v3-presentation").BookingPolicyPresentation | null;
  balanceEnforcement?: {label: string; explanation: string | null} | null;
  arrangedPayment?: import("@/lib/payments/arranged-payment-view").ArrangedPaymentView | null;
  discountSnapshot?: import("@feasta/shared-types").BookingDiscountSnapshot | null;
  canResolveOverdueBalance?: boolean;
  canConfirmDirectBalance?: boolean;
  canCancelOverdueBalance?: boolean;
  directRemainingBalanceSettlement?: ProviderDirectRemainingBalanceSettlement | null;
  providerRequestId: string;
  mainEventId: string;
  providerId: string;
  customerId: string;

  providerRequestStatus: ProviderRequestStatus;
  mainEventStatus: MainEventStatus;
  paymentStatus: PaymentStatus | "partially_paid" | "unpaid" | null;
  canStartEvent?: boolean;
  canCompleteEvent?: boolean;
  requestType: ProviderRequestType;

  eventType: string;
  eventDate: string;
  eventTime: string | null;
  eventEndTime: string | null;
  guestCount: number;
  venueAddress: string;
  locationSummary: string;

  customerDisplayName: string;
  packageId: string | null;
  packageName: string | null;
  services: ProviderBookingService[];
  serviceSummary: string;
  serviceCategory: string | null;

  requestedAmount: number;
  acceptedAmount: number | null;
  downPaymentAmount: number;
  specialOffer?: ReturnType<typeof import("@/lib/customer/bookings/customer-booking-service-vat").specialOfferBreakdown>;
  specialOfferVat?: import("@/lib/customer/bookings/customer-booking-service-vat").CustomerBookingServiceVat;
  paymentAmount: number | null;
  remainingBalance: number | null;
  /** Provider share (100% of service subtotal on customer-paid bookings; after commission on legacy bookings). */
  providerNetAmount: number;
  commissionAmount: number;
  isCustomerPaidFee?: boolean;
  isDirectProviderSplit?: boolean;
  companyAdvanceRequestStatus:
    | "pending"
    | "approved"
    | "rejected"
    | "cancelled"
    | null;
  companyAdvanceRequestAttemptCount: number;
  companyAdvanceRequestMaxAttempts: number;
  companyAdvanceRequestRemainingAttempts: number;
  companyAdvanceStatus: "outstanding" | "repaid" | "cancelled" | null;
  currency: string;
  payment: ProviderBookingPayment | null;

  createdAt: string;
  updatedAt: string | null;
  acceptedAt: string | null;
  confirmedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;

  rejectionReason: string | null;
  cancellationReason: string | null;
  cancellationActor: string | null;
  cancellationCutoff?: import("../cancellation-cutoff-view").BookingCancellationCutoffView | null;
  activeChangeRequestId?: string | null;
  latestChangeRequestStatus?: import("@feasta/shared-types").BookingChangeRequestStatus | null;
  rescheduleCount?: number;
  refundEligibility: ProviderRefundEligibilityView;
  timelineCount: number | null;
};

export type ProviderBookingPage = {
  bookings: ProviderBooking[];
  summary?: ProviderBookingSummary;
  nextCursor: string | null;
  hasMore: boolean;
  skippedMalformedCount: number;
  totalCount?: number | null;
  totalPages?: number | null;
};

export type ProviderBookingSummary = {
  pending: number;
  awaitingPayment: number;
  confirmed: number;
  upcoming: number;
  inProgress: number;
  completed: number;
};

export type ProviderBookingTimelineEntry = {
  id: string;
  type: string;
  status: MainEventStatus | null;
  title: string;
  description: string | null;
  createdByRole: string | null;
  relatedProviderRequestId: string | null;
  createdAt: string;
};

export type ProviderBookingTimeline = {
  providerRequestId: string;
  mainEventId: string;
  entries: ProviderBookingTimelineEntry[];
};
