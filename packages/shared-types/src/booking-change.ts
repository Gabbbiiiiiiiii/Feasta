export const BOOKING_CHANGE_SCHEMA_VERSION = 1 as const;

export const MAX_APPROVED_BOOKING_CHANGES = 2 as const;

export const BOOKING_CHANGE_REASON_MIN_LENGTH = 10 as const;
export const BOOKING_CHANGE_REASON_MAX_LENGTH = 500 as const;

export const BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH = 5 as const;
export const BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH = 500 as const;

export const BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH = 500 as const;

export const BOOKING_CHANGE_REQUEST_STATUSES = [
  "pending",
  "approved",
  "declined",
  "withdrawn",
  "expired",
] as const;

export type BookingChangeRequestStatus =
  (typeof BOOKING_CHANGE_REQUEST_STATUSES)[number];

export const BOOKING_CHANGE_EDITABLE_FIELDS = [
  "eventDate",
  "eventTime",
  "eventEndTime",
  "eventLocation",
  "eventAddress",
  "specialRequest",
] as const;

export type BookingChangeEditableField =
  (typeof BOOKING_CHANGE_EDITABLE_FIELDS)[number];

export const BOOKING_CHANGE_INELIGIBLE_REASONS = [
  "BOOKING_NOT_CONFIRMED",
  "CANCELLATION_ACTIVE",
  "BOOKING_LOCKED",
  "OVERDUE_BALANCE_ENFORCED",
  "PREPARATION_CUTOFF_PASSED",
  "MAX_CHANGES_REACHED",
  "PENDING_CHANGE_EXISTS",
  "PROVIDER_NOT_OPERATIONAL",
  "SCHEDULE_INVALID",
] as const;

export type BookingChangeIneligibleReason =
  (typeof BOOKING_CHANGE_INELIGIBLE_REASONS)[number];

export type BookingChangeScheduleDetails = {
  eventDate: string;
  eventTime: string;
  eventEndTime: string | null;
  eventLocation: string;
  eventAddress: string;
  specialRequest: string;
};

export type BookingChangeRequestedFields = {
  eventDate?: string;
  eventTime?: string;
  eventEndTime?: string | null;
  eventLocation?: string;
  eventAddress?: string;
  specialRequest?: string;
};

export type BookingChangeAvailabilityFixType =
  | "unblock_date"
  | "increase_capacity"
  | "update_operating_days"
  | "lead_time_warning"
  | "hard_blocker";

export type BookingChangeAvailabilityIssue = {
  code: string;
  field?: string;
  message: string;
  fixType: BookingChangeAvailabilityFixType;
  blocksAcceptance: boolean;
};

export type BookingChangeRequestProjection = {
  id: string;
  providerRequestId: string;
  mainEventId: string;
  providerId: string;
  customerId: string;
  customerName?: string | null;
  status: BookingChangeRequestStatus;
  reason: string;
  changedFields: BookingChangeEditableField[];
  previousDetails: BookingChangeScheduleDetails;
  requestedDetails: BookingChangeScheduleDetails;
  declineReason: string | null;
  providerNote: string | null;
  reviewedBy?: string | null;
  reviewedByName?: string | null;
  updatedBookingStatus?: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
  withdrawnAt: string | null;
  updatedAt: string | null;
  initialAvailabilityStatus: "available" | "conflict_detected" | "lead_time_warning" | null;
  initialAvailabilityIssueCodes: string[];
};

export type BookingChangeStatusResponse = {
  providerRequestId: string;
  mainEventId: string;
  providerId: string;
  providerName: string;
  serviceTier: string | null;
  isMultiProvider: boolean;
  eligible: boolean;
  ineligibleReason: BookingChangeIneligibleReason | null;
  ineligibleMessage: string | null;
  approvedChangeCount: number;
  maxApprovedChanges: number;
  remainingChangesAllowed: number;
  currentDetails: BookingChangeScheduleDetails;
  providerServiceAreas: string[];
  activeRequest: BookingChangeRequestProjection | null;
  latestRequest: BookingChangeRequestProjection | null;
  history: BookingChangeRequestProjection[];
};

export type ProviderChangeAvailabilityInspection = {
  changeRequestId: string;
  providerRequestId: string;
  requestedDateKey: string;
  canAcceptNow: boolean;
  requiresLeadTimeAck: boolean;
  sameDateEdit: boolean;
  occupancy: {
    onlineEventCount: number;
    walkInCount: number;
    specialOfferHoldCount: number;
    occupiedSlots: number;
    dailyCapacity: number;
    defaultDailyCapacity: number;
    dateCapacityOverride: number | null;
  };
  issues: BookingChangeAvailabilityIssue[];
  deadlineImpact: {
    previousEventStartAt: string | null;
    newEventStartAt: string | null;
    previousRemainingBalanceDueAt: string | null;
    newRemainingBalanceDueAt: string | null;
    previousHardPaymentDeadlineAt: string | null;
    newHardPaymentDeadlineAt: string | null;
    previousCancellationCutoffAt: string | null;
    newCancellationCutoffAt: string | null;
    arrangedBalanceClamped: boolean;
  };
  providerSettings: {
    availabilitySettingsRevision: number;
    maxEventsPerDay: number;
    acceptsMultipleEventsPerDay: boolean;
    operatingDays: string[];
    bookingLeadTimeDays: number;
    isRequestedDateBlocked: boolean;
  };
};
