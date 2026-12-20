import {createHash} from "node:crypto";
import {Timestamp} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";

import {
  balanceStatusV3,
  bookingPolicyTimingV3,
  bookingPolicyV3Evidence,
  bookingSubmissionDeadlinePassedV3,
  frozenBookingPolicyTimingV3,
} from "../bookings/booking-policy-v3.js";
import {cateringScheduleMode} from "../bookings/catering-schedule.js";
import {
  buildCancellationPolicySnapshot,
  parseStoredCancellationPolicySnapshot,
} from "../cancellations/cancellation-policy-domain.js";
import {
  canonicalBalanceSchedule,
  canonicalBalanceTiming,
  scheduledEventStart,
} from "../payments/canonical-balance-timing.js";
import {
  DEFAULT_REMAINING_BALANCE_TIMING_POLICY,
  remainingBalanceSchedule,
} from "../payments/remaining-balance-domain.js";
import {
  isCanonicalCateringSchedule,
  manilaDateFromKey,
  manilaDateKey,
  type ProviderAvailabilityIssue,
} from "../provider-availability/validate-provider-availability.js";
import {
  isFlexibleArrangedBalance,
  parseArrangedPaymentOffer,
} from "../provider-requests/arranged-payment-offer.js";
import {
  isApprovedProviderForOperations,
  parseProviderRequestStatus,
} from "../shared/constants.js";
import {requireObject, requireString} from "../shared/validation.js";

export const BOOKING_CHANGE_SCHEMA_VERSION = 1 as const;
export const MAX_APPROVED_BOOKING_CHANGES = 2 as const;
export const BOOKING_CHANGE_REASON_MIN_LENGTH = 10 as const;
export const BOOKING_CHANGE_REASON_MAX_LENGTH = 500 as const;
export const BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH = 5 as const;
export const BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH = 500 as const;
export const BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH = 500 as const;
const HOUR_MS = 3_600_000;

export const BOOKING_CHANGE_REQUEST_STATUSES = [
  "pending",
  "approved",
  "declined",
  "withdrawn",
  "expired",
] as const;

export type BookingChangeRequestStatus =
  (typeof BOOKING_CHANGE_REQUEST_STATUSES)[number];

export type BookingChangeEditableField =
  | "eventDate"
  | "eventTime"
  | "eventEndTime"
  | "eventLocation"
  | "eventAddress"
  | "specialRequest";

export type BookingChangeIneligibleReason =
  | "BOOKING_NOT_CONFIRMED"
  | "CANCELLATION_ACTIVE"
  | "BOOKING_LOCKED"
  | "OVERDUE_BALANCE_ENFORCED"
  | "PREPARATION_CUTOFF_PASSED"
  | "MAX_CHANGES_REACHED"
  | "PENDING_CHANGE_EXISTS"
  | "PROVIDER_NOT_OPERATIONAL"
  | "SCHEDULE_INVALID";

export type BookingChangeScheduleDetails = {
  eventDate: string;
  eventTime: string;
  eventEndTime: string | null;
  eventLocation: string;
  eventAddress: string;
  specialRequest: string;
};

export type BookingChangeRequestedPatch = {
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

export type BookingChangeClassifiedIssue = {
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
  initialAvailabilityStatus:
    | "available"
    | "conflict_detected"
    | "lead_time_warning"
    | null;
  initialAvailabilityIssueCodes: string[];
};

export type BookingChangeEligibilityResult = {
  eligible: boolean;
  reason: BookingChangeIneligibleReason | null;
  message: string | null;
  approvedChangeCount: number;
  remainingChangesAllowed: number;
};

const SUBMIT_FIELDS = new Set([
  "providerRequestId",
  "idempotencyKey",
  "reason",
  "requestedChanges",
]);

const REQUESTED_CHANGE_FIELDS = new Set<BookingChangeEditableField>([
  "eventDate",
  "eventTime",
  "eventEndTime",
  "eventLocation",
  "eventAddress",
  "specialRequest",
]);

export function bookingChangeError(
  code:
    | "invalid-argument"
    | "permission-denied"
    | "not-found"
    | "failed-precondition"
    | "already-exists",
  reason: string,
  message: string,
  details: Record<string, unknown> = {},
): HttpsError {
  return new HttpsError(code, message, {reason, ...details});
}

export function bookingChangeRequestIdForAttempt(input: {
  providerRequestId: string;
  customerId: string;
  operationKey: string;
}): string {
  const digest = createHash("sha256")
    .update(
      `booking_change:${input.providerRequestId}:${input.customerId}:${input.operationKey}`,
    )
    .digest("hex")
    .slice(0, 36);
  return `bchg_${digest}`;
}

export function parseBookingChangeRequestStatus(
  value: unknown,
): BookingChangeRequestStatus | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return BOOKING_CHANGE_REQUEST_STATUSES.includes(
    normalized as BookingChangeRequestStatus,
  )
    ? (normalized as BookingChangeRequestStatus)
    : null;
}

export function extractCurrentScheduleDetails(
  providerRequest: Readonly<Record<string, unknown>>,
  mainEvent: Readonly<Record<string, unknown>>,
): BookingChangeScheduleDetails {
  const rawDate = timestampToDate(providerRequest.eventDate) ??
    timestampToDate(mainEvent.eventDate);
  const eventDate = rawDate ? manilaDateKey(rawDate) : "";
  const eventTime = trimmedString(
    providerRequest.eventTime ?? mainEvent.eventTime,
  );
  const rawEndTime = providerRequest.eventEndTime ?? mainEvent.eventEndTime;
  const eventEndTime =
    typeof rawEndTime === "string" && rawEndTime.trim().length > 0
      ? rawEndTime.trim()
      : null;
  const eventLocation = trimmedString(
    providerRequest.eventLocation ?? mainEvent.eventLocation,
  );
  const eventAddress = trimmedString(
    providerRequest.eventAddress ?? mainEvent.eventAddress,
  );
  const specialRequest = trimmedString(
    providerRequest.specialRequest ?? mainEvent.specialRequest,
  );

  return {
    eventDate,
    eventTime,
    eventEndTime,
    eventLocation,
    eventAddress,
    specialRequest,
  };
}

export function parseBookingChangeSubmissionInput(raw: unknown): {
  providerRequestId: string;
  idempotencyKey: string;
  reason: string;
  requestedChanges: BookingChangeRequestedPatch;
} {
  const input = requireObject(raw);
  const keys = Object.keys(input);
  if (
    keys.some((field) => !SUBMIT_FIELDS.has(field)) ||
    [...SUBMIT_FIELDS].some((field) => !Object.hasOwn(input, field))
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Booking change request contains missing or unsupported fields.",
    );
  }

  const providerRequestId = requireString(
    input.providerRequestId,
    "providerRequestId",
    {minLength: 8, maxLength: 160},
  );
  const idempotencyKey = requireString(
    input.idempotencyKey,
    "idempotencyKey",
    {minLength: 8, maxLength: 200},
  );
  const reason = requireString(input.reason, "reason", {
    minLength: BOOKING_CHANGE_REASON_MIN_LENGTH,
    maxLength: BOOKING_CHANGE_REASON_MAX_LENGTH,
  });

  const changesObj = requireObject(input.requestedChanges);
  const changeKeys = Object.keys(changesObj);
  if (changeKeys.length === 0) {
    throw new HttpsError(
      "invalid-argument",
      "Provide at least one updated booking detail.",
    );
  }
  for (const key of changeKeys) {
    if (!REQUESTED_CHANGE_FIELDS.has(key as BookingChangeEditableField)) {
      throw new HttpsError(
        "invalid-argument",
        `Field "${key}" cannot be modified in a booking change request.`,
      );
    }
  }

  const requestedChanges: BookingChangeRequestedPatch = {};

  if (Object.hasOwn(changesObj, "eventDate")) {
    const dateKey = requireString(changesObj.eventDate, "eventDate", {
      minLength: 10,
      maxLength: 10,
    });
    if (!manilaDateFromKey(dateKey)) {
      throw new HttpsError(
        "invalid-argument",
        "Event date must use a valid YYYY-MM-DD date.",
      );
    }
    requestedChanges.eventDate = dateKey;
  }

  if (Object.hasOwn(changesObj, "eventTime")) {
    const time = requireString(changesObj.eventTime, "eventTime", {
      minLength: 5,
      maxLength: 5,
    });
    if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(time)) {
      throw new HttpsError(
        "invalid-argument",
        "Event start time must use HH:MM (24-hour) format.",
      );
    }
    requestedChanges.eventTime = time;
  }

  if (Object.hasOwn(changesObj, "eventEndTime")) {
    if (changesObj.eventEndTime === null || changesObj.eventEndTime === "") {
      requestedChanges.eventEndTime = null;
    } else {
      const endTime = requireString(changesObj.eventEndTime, "eventEndTime", {
        minLength: 5,
        maxLength: 5,
      });
      if (!/^([01]\d|2[0-3]):[0-5]\d$/u.test(endTime)) {
        throw new HttpsError(
          "invalid-argument",
          "Event end time must use HH:MM (24-hour) format.",
        );
      }
      requestedChanges.eventEndTime = endTime;
    }
  }

  if (Object.hasOwn(changesObj, "eventLocation")) {
    requestedChanges.eventLocation = requireString(
      changesObj.eventLocation,
      "eventLocation",
      {minLength: 2, maxLength: 180},
    );
  }

  if (Object.hasOwn(changesObj, "eventAddress")) {
    requestedChanges.eventAddress = requireString(
      changesObj.eventAddress,
      "eventAddress",
      {minLength: 3, maxLength: 500},
    );
  }

  if (Object.hasOwn(changesObj, "specialRequest")) {
    const rawNotes = changesObj.specialRequest;
    if (rawNotes === null) {
      requestedChanges.specialRequest = "";
    } else if (typeof rawNotes === "string") {
      const trimmed = rawNotes.trim();
      if (trimmed.length > 1_000) {
        throw new HttpsError(
          "invalid-argument",
          "Event notes must be at most 1,000 characters.",
        );
      }
      requestedChanges.specialRequest = trimmed;
    } else {
      throw new HttpsError(
        "invalid-argument",
        "Event notes must be text.",
      );
    }
  }

  return {providerRequestId, idempotencyKey, reason, requestedChanges};
}

export function resolveMergedScheduleDetails(input: {
  current: BookingChangeScheduleDetails;
  patch: BookingChangeRequestedPatch;
  serviceTier?: unknown;
}): {
  merged: BookingChangeScheduleDetails;
  changedFields: BookingChangeEditableField[];
} {
  const merged: BookingChangeScheduleDetails = {
    eventDate: input.patch.eventDate ?? input.current.eventDate,
    eventTime: input.patch.eventTime ?? input.current.eventTime,
    eventEndTime:
      input.patch.eventEndTime !== undefined
        ? input.patch.eventEndTime
        : input.current.eventEndTime,
    eventLocation: input.patch.eventLocation ?? input.current.eventLocation,
    eventAddress: input.patch.eventAddress ?? input.current.eventAddress,
    specialRequest:
      input.patch.specialRequest !== undefined
        ? input.patch.specialRequest
        : input.current.specialRequest,
  };

  const changedFields: BookingChangeEditableField[] = [];
  if (merged.eventDate !== input.current.eventDate) {
    changedFields.push("eventDate");
  }
  if (merged.eventTime !== input.current.eventTime) {
    changedFields.push("eventTime");
  }
  if ((merged.eventEndTime ?? null) !== (input.current.eventEndTime ?? null)) {
    changedFields.push("eventEndTime");
  }
  if (merged.eventLocation !== input.current.eventLocation) {
    changedFields.push("eventLocation");
  }
  if (merged.eventAddress !== input.current.eventAddress) {
    changedFields.push("eventAddress");
  }
  if (merged.specialRequest !== input.current.specialRequest) {
    changedFields.push("specialRequest");
  }

  if (changedFields.length === 0) {
    throw bookingChangeError(
      "invalid-argument",
      "NO_CHANGES_DETECTED",
      "Change at least one booking detail before sending a request.",
    );
  }

  const dropOff = cateringScheduleMode(input.serviceTier) === "drop_off_time";
  if (
    !isCanonicalCateringSchedule(
      merged.eventTime,
      merged.eventEndTime,
      input.serviceTier,
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      dropOff
        ? "Enter a valid drop-off time."
        : "Choose a valid start and end time for the event.",
    );
  }

  return {merged, changedFields};
}

export function evaluateBookingChangeEligibility(input: {
  providerRequest: Readonly<Record<string, unknown>>;
  mainEvent: Readonly<Record<string, unknown>>;
  providerData?: Readonly<Record<string, unknown>> | null;
  now?: Date;
  allowPendingExisting?: boolean;
}): BookingChangeEligibilityResult {
  const now = input.now ?? new Date();
  const approvedChangeCount = safeNonNegativeInt(
    input.providerRequest.rescheduleCount,
  );
  const remainingChangesAllowed = Math.max(
    0,
    MAX_APPROVED_BOOKING_CHANGES - approvedChangeCount,
  );

  const deny = (
    reason: BookingChangeIneligibleReason,
    message: string,
  ): BookingChangeEligibilityResult => ({
    eligible: false,
    reason,
    message,
    approvedChangeCount,
    remainingChangesAllowed,
  });

  const status = parseProviderRequestStatus(input.providerRequest.status);
  if (status !== "confirmed") {
    return deny(
      "BOOKING_NOT_CONFIRMED",
      "Booking changes can only be requested for confirmed bookings.",
    );
  }

  if (input.providerData && !isApprovedProviderForOperations(input.providerData)) {
    return deny(
      "PROVIDER_NOT_OPERATIONAL",
      "This provider is currently unavailable for booking changes.",
    );
  }

  const eligibilityState = recordOrNull(
    input.providerRequest.refundEligibilityState,
  );
  const hasCancellation =
    nonEmptyString(input.providerRequest.activeCancellationRequestId) !== null ||
    nonEmptyString(input.providerRequest.approvedCancellationRequestId) !== null ||
    nonEmptyString(eligibilityState?.activeCancellationRequestId) !== null;
  if (hasCancellation) {
    return deny(
      "CANCELLATION_ACTIVE",
      "Booking changes are paused while a cancellation request is active.",
    );
  }

  if (
    input.providerRequest.reconciliationRequired === true ||
    input.providerRequest.lifecycleReconciliationRequired === true ||
    input.providerRequest.refundExecutionLock != null ||
    input.providerRequest.settlementStatus === "balance_payment_processing"
  ) {
    return deny(
      "BOOKING_LOCKED",
      "Booking changes are temporarily unavailable while FEASTA checks payment status.",
    );
  }

  const enforcement = recordOrNull(
    input.providerRequest.remainingBalanceEnforcement,
  );
  if (enforcement && enforcement.status !== "clear") {
    return deny(
      "OVERDUE_BALANCE_ENFORCED",
      "Resolve the overdue remaining balance before requesting a booking change.",
    );
  }

  if (
    !input.allowPendingExisting &&
    nonEmptyString(input.providerRequest.activeChangeRequestId) !== null
  ) {
    return deny(
      "PENDING_CHANGE_EXISTS",
      "A booking change request is already waiting for provider review.",
    );
  }

  if (approvedChangeCount >= MAX_APPROVED_BOOKING_CHANGES) {
    return deny(
      "MAX_CHANGES_REACHED",
      `This booking has reached the maximum of ${MAX_APPROVED_BOOKING_CHANGES} ` +
      "approved changes. Message the provider if you need further assistance.",
    );
  }

  const currentDetails = extractCurrentScheduleDetails(
    input.providerRequest,
    input.mainEvent,
  );
  const currentDate = manilaDateFromKey(currentDetails.eventDate);
  if (!currentDate || !currentDetails.eventTime) {
    return deny(
      "SCHEDULE_INVALID",
      "The current event schedule is unavailable and requires support review.",
    );
  }

  let currentEventStartAt: Date;
  try {
    currentEventStartAt = scheduledEventStart(
      currentDate,
      currentDetails.eventTime,
    );
  } catch {
    return deny(
      "SCHEDULE_INVALID",
      "The current event schedule is invalid and requires support review.",
    );
  }

  const prepStartedStage =
    eligibilityState?.currentStage === "preparation_started" ||
    input.providerRequest.preparationPeriodStartedAt != null;
  const preparationCutoffAt = new Date(
    currentEventStartAt.getTime() - 24 * HOUR_MS,
  );

  if (prepStartedStage || now.getTime() >= preparationCutoffAt.getTime()) {
    return deny(
      "PREPARATION_CUTOFF_PASSED",
      "Booking changes close 24 hours before the scheduled event or once " +
      "preparation starts. Message your provider directly if you need help.",
    );
  }

  return {
    eligible: true,
    reason: null,
    message: null,
    approvedChangeCount,
    remainingChangesAllowed,
  };
}

export function classifyAvailabilityIssuesForChangeRequest(
  issues: readonly ProviderAvailabilityIssue[],
): {
  classified: BookingChangeClassifiedIssue[];
  canAcceptNow: boolean;
  requiresLeadTimeAck: boolean;
} {
  const classified: BookingChangeClassifiedIssue[] = issues.map((item) => {
    switch (item.code) {
    case "BLOCKED_DATE":
      return {
        ...item,
        fixType: "unblock_date",
        blocksAcceptance: true,
      };
    case "MAX_EVENTS_REACHED":
    case "TIME_CONFLICT":
      return {
        ...item,
        fixType: "increase_capacity",
        blocksAcceptance: true,
      };
    case "OUTSIDE_OPERATING_DAY":
      return {
        ...item,
        fixType: "update_operating_days",
        blocksAcceptance: true,
      };
    case "LEAD_TIME_NOT_MET":
      return {
        ...item,
        message:
          "The requested date is inside your standard booking lead time. " +
          "You can still accept this reschedule after confirming you can prepare on time.",
        fixType: "lead_time_warning",
        blocksAcceptance: false,
      };
    default:
      return {
        ...item,
        fixType: "hard_blocker",
        blocksAcceptance: true,
      };
    }
  });

  const canAcceptNow = !classified.some((item) => item.blocksAcceptance);
  const requiresLeadTimeAck = classified.some(
    (item) => item.fixType === "lead_time_warning",
  );

  return {classified, canAcceptNow, requiresLeadTimeAck};
}

export type RescheduledTimingPlan = {
  newEventDate: Date;
  newEventStartAt: Date;
  providerRequestTimingUpdate: Record<string, unknown>;
  mainEventTimingUpdate: Record<string, unknown>;
  deadlineImpact: {
    previousEventStartAt: string | null;
    newEventStartAt: string;
    previousRemainingBalanceDueAt: string | null;
    newRemainingBalanceDueAt: string | null;
    previousHardPaymentDeadlineAt: string | null;
    newHardPaymentDeadlineAt: string | null;
    previousCancellationCutoffAt: string | null;
    newCancellationCutoffAt: string | null;
    arrangedBalanceClamped: boolean;
  };
};

export function buildRescheduledTimingPlan(input: {
  providerRequest: Readonly<Record<string, unknown>>;
  newEventDateKey: string;
  newEventTime: string;
  now: Date;
}): RescheduledTimingPlan {
  const newEventDate = manilaDateFromKey(input.newEventDateKey);
  if (!newEventDate) {
    throw new HttpsError("invalid-argument", "Requested event date is invalid.");
  }

  let newEventStartAt: Date;
  try {
    newEventStartAt = scheduledEventStart(newEventDate, input.newEventTime);
  } catch {
    throw new HttpsError("invalid-argument", "Requested event date or time is invalid.");
  }

  if (bookingSubmissionDeadlinePassedV3(newEventStartAt, input.now)) {
    throw bookingChangeError(
      "failed-precondition",
      "REQUESTED_DATE_TOO_SOON",
      "The requested event date and time must be at least 24 hours from now.",
    );
  }

  const request = input.providerRequest;
  const previousEventStartAt = timestampToIso(request.eventStartAt);
  const previousRemainingBalanceDueAt = timestampToIso(
    request.remainingBalanceDueAt,
  );
  const previousHardPaymentDeadlineAt = timestampToIso(
    request.hardPaymentDeadlineAt ?? request.remainingBalanceGraceEndsAt,
  );

  const storedCancelSnapshot = parseStoredCancellationPolicySnapshot(
    request.cancellationPolicySnapshot,
  );
  const previousCancellationCutoffAt = storedCancelSnapshot
    ? storedCancelSnapshot.cancellationCutoffAt.toDate().toISOString()
    : null;

  const providerRequestTimingUpdate: Record<string, unknown> = {};
  const mainEventTimingUpdate: Record<string, unknown> = {};

  let newRemainingBalanceDueAt: Date | null = null;
  let newHardPaymentDeadlineAt: Date | null = null;
  let arrangedBalanceClamped = false;

  const outstandingInCentavos = safeNonNegativeInt(
    request.outstandingAmountInCentavos,
  );
  const isFlexible = isFlexibleArrangedBalance(request);
  const timingVersion = request.remainingBalanceTimingSchemaVersion;

  if (timingVersion === 3) {
    // Verify existing frozen timing is not already corrupted before moving.
    frozenBookingPolicyTimingV3(request);

    const v3Evidence = bookingPolicyV3Evidence(
      newEventStartAt,
      Timestamp.fromDate,
    );
    const standardTiming = bookingPolicyTimingV3(newEventStartAt);

    let effectiveDueAt = standardTiming.remainingBalanceDueAt;
    let effectiveHardDeadlineAt = standardTiming.hardPaymentDeadlineAt;

    const arrangement = parseArrangedPaymentOffer(request.arrangedPaymentOffer);
    if (arrangement?.schemaVersion === 1 && arrangement.status === "accepted") {
      const arrangedDue = arrangement.balanceDueAt.toDate();
      if (arrangedDue.getTime() > standardTiming.remainingBalanceDueAt.getTime()) {
        if (
          standardTiming.remainingBalanceDueAt.getTime() <=
          arrangement.initialDueAt.toMillis()
        ) {
          throw bookingChangeError(
            "failed-precondition",
            "ARRANGED_PAYMENT_DATE_CONFLICT",
            "This booking's arranged payment schedule cannot move earlier than its " +
            "initial payment deadline.",
          );
        }
        arrangedBalanceClamped = true;
        effectiveDueAt = standardTiming.remainingBalanceDueAt;
        effectiveHardDeadlineAt = new Date(
          effectiveDueAt.getTime() + 24 * HOUR_MS,
        );
        providerRequestTimingUpdate.arrangedPaymentOffer = {
          ...arrangement,
          balanceDueAt: Timestamp.fromDate(effectiveDueAt),
        };
      } else {
        effectiveDueAt = arrangedDue;
        effectiveHardDeadlineAt = new Date(
          arrangedDue.getTime() + 24 * HOUR_MS,
        );
      }
    }

    if (
      outstandingInCentavos > 0 &&
      !isFlexible &&
      input.now.getTime() >= effectiveHardDeadlineAt.getTime()
    ) {
      throw bookingChangeError(
        "failed-precondition",
        "UNPAID_BALANCE_DEADLINE_PASSED",
        "Settle the remaining balance first before moving the event within " +
        "the 24-hour payment deadline.",
      );
    }

    const nextBalanceStatus = isFlexible
      ? (outstandingInCentavos === 0 ? "paid" : "not_due")
      : balanceStatusV3({
        now: input.now,
        remainingBalanceDueAt: effectiveDueAt,
        hardPaymentDeadlineAt: effectiveHardDeadlineAt,
        outstandingAmountInCentavos: outstandingInCentavos,
      });

    Object.assign(providerRequestTimingUpdate, {
      ...v3Evidence,
      remainingBalanceDueAt: Timestamp.fromDate(effectiveDueAt),
      hardPaymentDeadlineAt: Timestamp.fromDate(effectiveHardDeadlineAt),
      remainingBalanceGraceEndsAt: Timestamp.fromDate(effectiveHardDeadlineAt),
      lifecycleNextTransitionAt: Timestamp.fromDate(
        standardTiming.preparationStartsAt,
      ),
      remainingBalanceNextCheckAt:
        isFlexible || outstandingInCentavos === 0
          ? null
          : Timestamp.fromDate(effectiveDueAt),
      remainingBalanceStatus:
        nextBalanceStatus === "payment_confirmation_hold"
          ? "overdue"
          : nextBalanceStatus,
    });

    Object.assign(mainEventTimingUpdate, {
      eventStartAt: Timestamp.fromDate(newEventStartAt),
      depositEligibilityCutoffAt: v3Evidence.depositEligibilityCutoffAt,
      remainingBalanceDueAt: Timestamp.fromDate(effectiveDueAt),
      hardPaymentDeadlineAt: Timestamp.fromDate(effectiveHardDeadlineAt),
      preparationStartsAt: v3Evidence.preparationStartsAt,
    });

    newRemainingBalanceDueAt = effectiveDueAt;
    newHardPaymentDeadlineAt = effectiveHardDeadlineAt;
  } else if (timingVersion === 2) {
    const v2 = canonicalBalanceTiming(newEventDate, input.newEventTime);
    const schedule = canonicalBalanceSchedule({
      dueAt: v2.dueAt,
      reminderAt: v2.reminderAt,
      remainingAmountInCentavos: outstandingInCentavos,
      now: input.now,
    });
    Object.assign(providerRequestTimingUpdate, {
      eventStartAt: Timestamp.fromDate(v2.eventStartAt),
      remainingBalanceDueAt: Timestamp.fromDate(v2.dueAt),
      remainingBalanceReminderAt: Timestamp.fromDate(v2.reminderAt),
      remainingBalanceStatus: schedule.status,
    });
    Object.assign(mainEventTimingUpdate, {
      eventStartAt: Timestamp.fromDate(v2.eventStartAt),
      remainingBalanceDueAt: Timestamp.fromDate(v2.dueAt),
    });
    newRemainingBalanceDueAt = v2.dueAt;
    newHardPaymentDeadlineAt = v2.dueAt;
  } else if (timingVersion === 1) {
    const balanceDueDaysBeforeEvent = safeNonNegativeInt(
      request.balanceDueDaysBeforeEvent,
      3,
    );
    const financial = recordOrNull(request.financialSnapshot);
    const remainingTotal = safeNonNegativeInt(
      financial?.remainingBalanceInCentavos,
      outstandingInCentavos,
    );
    const settledBalance = Math.max(0, remainingTotal - outstandingInCentavos);
    const schedule = remainingBalanceSchedule({
      eventDate: newEventDate,
      balanceDueDaysBeforeEvent,
      remainingBalanceInCentavos: remainingTotal,
      settledBalanceInCentavos: settledBalance,
      cancelled: false,
      now: input.now,
      policy: {
        dueSoonWindowDays: safeNonNegativeInt(
          request.remainingBalanceDueSoonWindowDays,
          DEFAULT_REMAINING_BALANCE_TIMING_POLICY.dueSoonWindowDays,
        ),
        gracePeriodDays: safeNonNegativeInt(
          request.remainingBalanceGracePeriodDays,
          DEFAULT_REMAINING_BALANCE_TIMING_POLICY.gracePeriodDays,
        ),
      },
    });
    Object.assign(providerRequestTimingUpdate, {
      remainingBalanceDueAt: schedule.dueAt
        ? Timestamp.fromDate(schedule.dueAt)
        : null,
      remainingBalanceGraceEndsAt: schedule.graceEndsAt
        ? Timestamp.fromDate(schedule.graceEndsAt)
        : null,
      remainingBalanceStatus: schedule.status,
    });
    newRemainingBalanceDueAt = schedule.dueAt;
    newHardPaymentDeadlineAt = schedule.graceEndsAt;
  }

  let newCancellationCutoffAt: Date | null = null;
  if (storedCancelSnapshot) {
    const updatedSnapshot = buildCancellationPolicySnapshot({
      effective: {
        sourceKind: storedCancelSnapshot.sourceKind,
        cutoffHoursBeforeEvent: storedCancelSnapshot.cutoffHoursBeforeEvent,
        adminPolicyVersion: storedCancelSnapshot.adminPolicyVersion,
        providerPolicyVersion: storedCancelSnapshot.providerPolicyVersion,
        guidanceNote: null,
      },
      eventStartAt: newEventStartAt,
      submittedAt: input.now,
      capturedAt: storedCancelSnapshot.capturedAt,
    });
    providerRequestTimingUpdate.cancellationPolicySnapshot = updatedSnapshot;
    newCancellationCutoffAt = updatedSnapshot.cancellationCutoffAt.toDate();
  }

  return {
    newEventDate,
    newEventStartAt,
    providerRequestTimingUpdate,
    mainEventTimingUpdate,
    deadlineImpact: {
      previousEventStartAt,
      newEventStartAt: newEventStartAt.toISOString(),
      previousRemainingBalanceDueAt,
      newRemainingBalanceDueAt: newRemainingBalanceDueAt
        ? newRemainingBalanceDueAt.toISOString()
        : null,
      previousHardPaymentDeadlineAt,
      newHardPaymentDeadlineAt: newHardPaymentDeadlineAt
        ? newHardPaymentDeadlineAt.toISOString()
        : null,
      previousCancellationCutoffAt,
      newCancellationCutoffAt: newCancellationCutoffAt
        ? newCancellationCutoffAt.toISOString()
        : null,
      arrangedBalanceClamped,
    },
  };
}

export function projectBookingChangeRequest(
  id: string,
  data: Readonly<Record<string, unknown>>,
): BookingChangeRequestProjection | null {
  const status = parseBookingChangeRequestStatus(data.status);
  if (!status) return null;

  const previous = recordOrNull(data.previousDetails);
  const requested = recordOrNull(data.requestedDetails);
  if (!previous || !requested) return null;

  const toDetails = (
    raw: Readonly<Record<string, unknown>>,
  ): BookingChangeScheduleDetails => ({
    eventDate: trimmedString(raw.eventDate),
    eventTime: trimmedString(raw.eventTime),
    eventEndTime: nonEmptyString(raw.eventEndTime),
    eventLocation: trimmedString(raw.eventLocation),
    eventAddress: trimmedString(raw.eventAddress),
    specialRequest: trimmedString(raw.specialRequest),
  });

  const changedFields = Array.isArray(data.changedFields)
    ? data.changedFields.filter(
      (field): field is BookingChangeEditableField =>
        typeof field === "string" &&
        REQUESTED_CHANGE_FIELDS.has(field as BookingChangeEditableField),
    )
    : [];

  const availabilityStatus =
    data.initialAvailabilityStatus === "available" ||
    data.initialAvailabilityStatus === "conflict_detected" ||
    data.initialAvailabilityStatus === "lead_time_warning"
      ? data.initialAvailabilityStatus
      : null;

  return {
    id,
    providerRequestId: trimmedString(data.providerRequestId),
    mainEventId: trimmedString(data.mainEventId),
    providerId: trimmedString(data.providerId),
    customerId: trimmedString(data.customerId),
    customerName: nonEmptyString(data.customerName),
    status,
    reason: trimmedString(data.reason),
    changedFields,
    previousDetails: toDetails(previous),
    requestedDetails: toDetails(requested),
    declineReason: nonEmptyString(data.declineReason),
    providerNote: nonEmptyString(data.providerNote),
    reviewedBy: nonEmptyString(data.reviewedBy),
    reviewedByName: nonEmptyString(data.reviewedByName),
    updatedBookingStatus: nonEmptyString(data.updatedBookingStatus),
    submittedAt: timestampToIso(data.submittedAt),
    reviewedAt: timestampToIso(data.reviewedAt),
    withdrawnAt: timestampToIso(data.withdrawnAt),
    updatedAt: timestampToIso(data.updatedAt),
    initialAvailabilityStatus: availabilityStatus,
    initialAvailabilityIssueCodes: Array.isArray(data.initialAvailabilityIssueCodes)
      ? data.initialAvailabilityIssueCodes.filter(
        (code): code is string => typeof code === "string",
      )
      : [],
  };
}

export function formatManilaDateReadable(dateKey: string): string {
  const parsed = manilaDateFromKey(dateKey);
  if (!parsed) return dateKey;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(parsed);
}

export function timestampToDate(value: unknown): Date | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value;
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const candidate = value as {toDate?: unknown};
    if (typeof candidate.toDate === "function") {
      try {
        const result = (candidate.toDate as () => unknown)();
        if (result instanceof Date && Number.isFinite(result.getTime())) {
          return result;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function timestampToIso(value: unknown): string | null {
  const date = timestampToDate(value);
  return date ? date.toISOString() : null;
}

export function trimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function nonEmptyString(value: unknown): string | null {
  const trimmed = trimmedString(value);
  return trimmed.length > 0 ? trimmed : null;
}

function recordOrNull(value: unknown): Readonly<Record<string, unknown>> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;
}

function safeNonNegativeInt(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}
