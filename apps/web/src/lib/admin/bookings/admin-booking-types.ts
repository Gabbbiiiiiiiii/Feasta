import type {
  MainEventStatus,
  PaymentStatus,
  ProviderRequestStatus,
  ProviderRequestType,
} from "@feasta/shared-types";

export type AdminBookingStatusFilter =
  | "all"
  | MainEventStatus;

export type AdminBookingOverallPaymentStatus =
  | "unavailable"
  | "unpaid"
  | "pending"
  | "processing"
  | "partially_paid"
  | "paid"
  | "failed"
  | "expired"
  | "refunded";

export type AdminBookingPaymentFilterStatus = Exclude<
  AdminBookingOverallPaymentStatus,
  "unavailable"
>;

export type AdminBookingPaymentFilter =
  | "all"
  | AdminBookingPaymentFilterStatus;

export type AdminBookingSortField =
  | "createdAt"
  | "eventDate";

export type AdminBookingSortDirection =
  | "ascending"
  | "descending";

export type AdminBookingCustomer = {
  id: string;
  fullName: string;
  email: string;
  phoneNumber: string;
};

export type AdminBookingCompletionHold = {
  lifecycleReconciliationRequired: boolean;
  lifecycleReconciliationReason: string | null;
  reconciliationRequired: boolean;
  hasRefundExecutionLock: boolean;
  balanceEnforcementStatus: string | null;
  remainingBalanceCheckPending: boolean;
  hasProviderDisbursementEnrollment: boolean;
  hasActiveCancellation: boolean;
  /** Read-only list of concrete completion-safety blockers detected on live records. */
  blockers?: string[];
  /** Display guidance only — backend reconcileHistoricalBookingCompletion re-validates all checks. */
  canReconcileHistoricalCompletion: boolean;
};

export type AdminBookingProviderRequest = {
  bookingPolicy?: import("@/lib/payments/booking-policy-v3-presentation").BookingPolicyPresentation | null;
  completionHold?: AdminBookingCompletionHold | null;
  id: string;
  mainEventId: string;
  providerId: string;
  providerOwnerId: string | null;

  providerName: string;
  requestType: ProviderRequestType;
  status: ProviderRequestStatus;

  packageId: string | null;
  packageName: string | null;

  subtotal: number;
  downPaymentPercentage: number;
  downPaymentAmount: number;

  paymentId: string | null;
  paymentStatus: PaymentStatus | "partially_paid" | "unpaid" | null;

  acceptedAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  rejectedAt: string | null;
  cancelledAt: string | null;

  eventDate?: string | null;
  eventTime?: string | null;
  rescheduleCount?: number;
  originalScheduleEventDate?: string | null;
  originalScheduleEventTime?: string | null;
  cancellationReason?: string | null;

  createdAt: string | null;
  updatedAt: string | null;
};

export type AdminBookingChangeRecord = {
  id: string;
  providerRequestId: string;
  providerName: string;
  status: string;
  customerName: string | null;
  reason: string;
  previousEventDate: string | null;
  previousEventTime: string | null;
  requestedEventDate: string | null;
  requestedEventTime: string | null;
  reviewedByName: string | null;
  declineReason: string | null;
  providerNote: string | null;
  updatedBookingStatus: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
};

export type AdminBookingPayment = {
  id: string;
  mainEventId: string;
  providerRequestId: string;
  providerId: string;
  customerId: string;

  amount: number;
  amountInCentavos: number;
  refundedAmountInCentavos?: number | null;
  currency: string;

  status: PaymentStatus;
  gateway: string;
  paymentType: string;

  refundStatus: string | null;
  refundId: string | null;
  refundReason: string | null;

  createdAt: string | null;
  updatedAt: string | null;
  paidAt: string | null;
  failedAt: string | null;
  expiredAt: string | null;
  refundedAt: string | null;
  refundRequestedAt: string | null;
};

export type AdminBooking = {
  id: string;
  reference: string;

  status: MainEventStatus;
  paymentStatus:
    AdminBookingOverallPaymentStatus;

  customerId: string;
  customer: AdminBookingCustomer;

  eventType: string;
  eventDate: string | null;
  eventTime: string | null;
  guestCount: number;

  venueName: string | null;
  venueAddress: string;
  city: string;
  notes: string | null;

  providerRequestCount: number;
  pendingProviderRequestCount: number;
  acceptedProviderRequestCount: number;
  waitingPaymentProviderRequestCount: number;
  paymentProcessingProviderRequestCount: number;
  confirmedProviderRequestCount: number;
  inProgressProviderRequestCount: number;
  completedProviderRequestCount: number;
  rejectedProviderRequestCount: number;
  cancelledProviderRequestCount: number;
  expiredProviderRequestCount: number;

  totalAmount: number;
  totalPaidAmount: number | null;
  totalRefundedAmount: number | null;
  outstandingAmount: number | null;

  providerRequests: AdminBookingProviderRequest[];
  payments: AdminBookingPayment[];
  hasDivergedProviderSchedules?: boolean;
  changeRequests?: AdminBookingChangeRecord[];

  createdAt: string | null;
  updatedAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
};

export type AdminBookingStatistics = {
  totalBookings: number;
  availableStatuses: MainEventStatus[];
  availablePaymentStatuses: AdminBookingPaymentFilterStatus[];
  pendingApproval: number;
  waitingForPayment: number;
  confirmed: number;
  inProgress: number;
  completed: number;
  rejected?: number;
  needsProviderReplacement: number;
  cancelledOrExpired: number;

  totalProviderRequests: number;
  pendingProviderRequests: number;
  confirmedProviderRequests: number;

  totalPaidAmount: number | null;
  totalRefundedAmount: number | null;
};

export type AdminBookingFilters = {
  search: string;
  status: AdminBookingStatusFilter;
  paymentStatus: AdminBookingPaymentFilter;
  eventDateFrom: string;
  eventDateTo: string;

  sortField: AdminBookingSortField;
  sortDirection: AdminBookingSortDirection;

  pageSize: number;
  cursor?: string | null;
};

export type AdminBookingPage = {
  bookings: AdminBooking[];
  statistics: AdminBookingStatistics;

  nextCursor: string | null;
  hasMore: boolean;
  totalCount?: number | null;
  totalPages?: number | null;
};

export type AdminBookingDetailsResult = {
  booking: AdminBooking;
};
