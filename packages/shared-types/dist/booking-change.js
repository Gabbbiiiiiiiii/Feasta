export const BOOKING_CHANGE_SCHEMA_VERSION = 1;
export const MAX_APPROVED_BOOKING_CHANGES = 2;
export const BOOKING_CHANGE_REASON_MIN_LENGTH = 10;
export const BOOKING_CHANGE_REASON_MAX_LENGTH = 500;
export const BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH = 5;
export const BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH = 500;
export const BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH = 500;
export const BOOKING_CHANGE_REQUEST_STATUSES = [
    "pending",
    "approved",
    "declined",
    "withdrawn",
    "expired",
];
export const BOOKING_CHANGE_EDITABLE_FIELDS = [
    "eventDate",
    "eventTime",
    "eventEndTime",
    "eventLocation",
    "eventAddress",
    "specialRequest",
];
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
];
//# sourceMappingURL=booking-change.js.map