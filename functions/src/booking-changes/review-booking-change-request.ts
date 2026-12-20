import {Timestamp} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {
  createIdempotencyKey,
  executeIdempotently,
} from "../shared/idempotency.js";
import {createNotificationInTransaction} from "../shared/notifications.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {logSecurityEvent} from "../shared/security-events.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject, requireString} from "../shared/validation.js";
import {
  CHANGE_REQUESTS_COLLECTION,
  evaluateLiveAvailabilityForChange,
  loadBookingChangeParticipantContext,
} from "./booking-change-context.js";
import {
  BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH,
  BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH,
  BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH,
  bookingChangeError,
  buildRescheduledTimingPlan,
  evaluateBookingChangeEligibility,
  extractCurrentScheduleDetails,
  formatManilaDateReadable,
  parseBookingChangeRequestStatus,
  projectBookingChangeRequest,
  trimmedString,
} from "./booking-change-domain.js";
import {manilaDateKey} from "../provider-availability/validate-provider-availability.js";

const ACCEPT_ALLOWED_FIELDS = new Set([
  "providerRequestId",
  "changeRequestId",
  "idempotencyKey",
  "acknowledgeLeadTimeWarning",
  "providerNote",
]);

const DECLINE_ALLOWED_FIELDS = new Set([
  "providerRequestId",
  "changeRequestId",
  "declineReason",
  "idempotencyKey",
]);

type AcceptChangeResult = {
  changeRequestId: string;
  providerRequestId: string;
  mainEventId: string;
  status: "approved";
  updatedEventDate: string;
  updatedEventTime: string;
  updatedEventEndTime: string | null;
  mainEventSynchronized: boolean;
  replayed: boolean;
};

type DeclineChangeResult = {
  changeRequestId: string;
  providerRequestId: string;
  mainEventId: string;
  status: "declined";
  declineReason: string;
  replayed: boolean;
};

export const acceptProviderRequestChangeRequest = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request): Promise<AcceptChangeResult> => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "bookingChange.accept",
      limit: 20,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(request.data);
    for (const key of Object.keys(input)) {
      if (!ACCEPT_ALLOWED_FIELDS.has(key)) {
        throw new HttpsError(
          "invalid-argument",
          `Unsupported field "${key}" in accept request.`,
        );
      }
    }

    const providerRequestId = requireString(
      input.providerRequestId,
      "providerRequestId",
      {minLength: 8, maxLength: 160},
    );
    const changeRequestId = requireString(
      input.changeRequestId,
      "changeRequestId",
      {minLength: 8, maxLength: 160},
    );
    const idempotencyKey = requireString(
      input.idempotencyKey,
      "idempotencyKey",
      {minLength: 8, maxLength: 200},
    );
    const acknowledgeLeadTimeWarning = input.acknowledgeLeadTimeWarning === true;

    let providerNote: string | null = null;
    if (input.providerNote !== undefined && input.providerNote !== null) {
      if (typeof input.providerNote !== "string") {
        throw new HttpsError("invalid-argument", "Provider note must be text.");
      }
      const trimmed = input.providerNote.trim();
      if (trimmed.length > BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH) {
        throw new HttpsError(
          "invalid-argument",
          `Provider note must be at most ${BOOKING_CHANGE_PROVIDER_NOTE_MAX_LENGTH} characters.`,
        );
      }
      providerNote = trimmed.length > 0 ? trimmed : null;
    }

    const operation = "bookingChange.accept";
    const operationKey = createIdempotencyKey({
      operation,
      actorId: actor.uid,
      clientKey: idempotencyKey,
      payload: {providerRequestId, changeRequestId},
    });

    const execution = await executeIdempotently<Omit<AcceptChangeResult, "replayed">>({
      key: operationKey,
      operation,
      actorId: actor.uid,
      handler: async () => acceptInTransaction({
        actorUid: actor.uid,
        providerRequestId,
        changeRequestId,
        acknowledgeLeadTimeWarning,
        providerNote,
      }),
    });

    logSecurityEvent({
      action: "booking_change_request_accepted",
      outcome: "succeeded",
      actorUid: actor.uid,
      targetId: changeRequestId,
      metadata: {
        providerRequestId,
        mainEventId: execution.result.mainEventId,
        updatedEventDate: execution.result.updatedEventDate,
        replayed: execution.replayed,
      },
    });

    return {
      ...execution.result,
      replayed: execution.replayed,
    };
  },
);

export const declineProviderRequestChangeRequest = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request): Promise<DeclineChangeResult> => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "bookingChange.decline",
      limit: 20,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(request.data);
    for (const key of Object.keys(input)) {
      if (!DECLINE_ALLOWED_FIELDS.has(key)) {
        throw new HttpsError(
          "invalid-argument",
          `Unsupported field "${key}" in decline request.`,
        );
      }
    }

    const providerRequestId = requireString(
      input.providerRequestId,
      "providerRequestId",
      {minLength: 8, maxLength: 160},
    );
    const changeRequestId = requireString(
      input.changeRequestId,
      "changeRequestId",
      {minLength: 8, maxLength: 160},
    );
    const declineReason = requireString(input.declineReason, "declineReason", {
      minLength: BOOKING_CHANGE_DECLINE_REASON_MIN_LENGTH,
      maxLength: BOOKING_CHANGE_DECLINE_REASON_MAX_LENGTH,
    });
    const idempotencyKey = requireString(
      input.idempotencyKey,
      "idempotencyKey",
      {minLength: 8, maxLength: 200},
    );

    const operation = "bookingChange.decline";
    const operationKey = createIdempotencyKey({
      operation,
      actorId: actor.uid,
      clientKey: idempotencyKey,
      payload: {providerRequestId, changeRequestId},
    });

    const execution = await executeIdempotently<Omit<DeclineChangeResult, "replayed">>({
      key: operationKey,
      operation,
      actorId: actor.uid,
      handler: async () => declineInTransaction({
        actorUid: actor.uid,
        providerRequestId,
        changeRequestId,
        declineReason,
      }),
    });

    logSecurityEvent({
      action: "booking_change_request_declined",
      outcome: "succeeded",
      actorUid: actor.uid,
      targetId: changeRequestId,
      metadata: {
        providerRequestId,
        mainEventId: execution.result.mainEventId,
        replayed: execution.replayed,
      },
    });

    return {
      ...execution.result,
      replayed: execution.replayed,
    };
  },
);

async function acceptInTransaction(input: {
  actorUid: string;
  providerRequestId: string;
  changeRequestId: string;
  acknowledgeLeadTimeWarning: boolean;
  providerNote: string | null;
}): Promise<Omit<AcceptChangeResult, "replayed">> {
  const changeRequestRef = db
    .collection(CHANGE_REQUESTS_COLLECTION)
    .doc(input.changeRequestId);

  return db.runTransaction(async (transaction) => {
    const changeSnap = await transaction.get(changeRequestRef);
    if (!changeSnap.exists) {
      throw new HttpsError(
        "not-found",
        "The booking change request was not found.",
      );
    }

    const context = await loadBookingChangeParticipantContext({
      transaction,
      providerRequestId: input.providerRequestId,
      actorUid: input.actorUid,
      actorRole: "provider",
    });

    const changeData = changeSnap.data() ?? {};
    if (
      changeData.providerRequestId !== input.providerRequestId ||
      changeData.providerId !== context.providerId
    ) {
      throw new HttpsError(
        "permission-denied",
        "You cannot review this booking change request.",
      );
    }

    const currentStatus = parseBookingChangeRequestStatus(changeData.status);
    if (currentStatus !== "pending") {
      throw bookingChangeError(
        "failed-precondition",
        "CHANGE_REQUEST_NOT_PENDING",
        "This booking change request has already been resolved.",
      );
    }

    const projected = projectBookingChangeRequest(
      input.changeRequestId,
      changeData,
    );
    if (!projected) {
      throw bookingChangeError(
        "failed-precondition",
        "CHANGE_REQUEST_INVALID",
        "This booking change request is invalid.",
      );
    }

    const now = new Date();
    const eligibility = evaluateBookingChangeEligibility({
      providerRequest: context.providerRequest,
      mainEvent: context.mainEvent,
      providerData: context.providerData,
      now,
      allowPendingExisting: true,
    });
    if (!eligibility.eligible) {
      throw bookingChangeError(
        "failed-precondition",
        eligibility.reason ?? "CHANGE_NOT_ALLOWED",
        eligibility.message ??
          "This booking is no longer eligible for a schedule change.",
      );
    }

    const timingPlan = buildRescheduledTimingPlan({
      providerRequest: context.providerRequest,
      newEventDateKey: projected.requestedDetails.eventDate,
      newEventTime: projected.requestedDetails.eventTime,
      now,
    });

    const liveCheck = await evaluateLiveAvailabilityForChange({
      transaction,
      context,
      requestedDetails: projected.requestedDetails,
      now,
    });

    if (!liveCheck.classified.canAcceptNow) {
      const blockingIssue = liveCheck.classified.classified.find(
        (item) => item.blocksAcceptance,
      );
      throw bookingChangeError(
        "failed-precondition",
        "AVAILABILITY_CONFLICT",
        blockingIssue?.message ??
          "Your calendar is not available for the requested date. Adjust capacity, " +
          "unblock the date, or decline the request.",
        {
          issues: liveCheck.classified.classified,
          occupancy: liveCheck.occupancy,
        },
      );
    }

    if (
      liveCheck.classified.requiresLeadTimeAck &&
      !input.acknowledgeLeadTimeWarning
    ) {
      throw bookingChangeError(
        "failed-precondition",
        "LEAD_TIME_ACK_REQUIRED",
        "Confirm that you can accommodate this short-notice reschedule before accepting.",
      );
    }

    // For multi-provider bookings, read sibling requests before writes so we
    // can synchronize mainEvent cleanly once all active siblings agree.
    let mainEventSynchronized = !context.isMultiProvider;
    if (context.isMultiProvider) {
      const siblingsSnap = await transaction.get(
        db
          .collection("providerRequests")
          .where("mainEventId", "==", context.mainEventId),
      );
      const terminalStatuses = new Set(["cancelled", "rejected", "expired"]);
      mainEventSynchronized = siblingsSnap.docs.every((doc) => {
        if (doc.id === input.providerRequestId) return true;
        const sibling = doc.data();
        if (terminalStatuses.has(trimmedString(sibling.status))) return true;
        const sibDate = (
          sibling.eventDate as {toDate?: () => Date} | undefined
        )?.toDate?.();
        const sibDateKey = sibDate ? manilaDateKey(sibDate) : "";
        const sibEndTime =
          typeof sibling.eventEndTime === "string" &&
          sibling.eventEndTime.trim().length > 0
            ? sibling.eventEndTime.trim()
            : null;
        return (
          sibDateKey === projected.requestedDetails.eventDate &&
          trimmedString(sibling.eventTime) ===
            projected.requestedDetails.eventTime &&
          sibEndTime === projected.requestedDetails.eventEndTime
        );
      });
    }

    const currentDetails = extractCurrentScheduleDetails(
      context.providerRequest,
      context.mainEvent,
    );
    const timestamp = serverTimestamp();
    const nextRescheduleCount = eligibility.approvedChangeCount + 1;
    const preserveOriginalSchedule =
      context.providerRequest.originalSchedule ?? {
        eventDate: context.providerRequest.eventDate ?? null,
        eventDateKey: currentDetails.eventDate,
        eventTime: currentDetails.eventTime,
        eventEndTime: currentDetails.eventEndTime,
        eventLocation: currentDetails.eventLocation,
        eventAddress: currentDetails.eventAddress,
      };

    const updatedEventDateTs = Timestamp.fromDate(timingPlan.newEventDate);

    transaction.update(context.providerRequestRef, {
      eventDate: updatedEventDateTs,
      eventTime: projected.requestedDetails.eventTime,
      eventEndTime: projected.requestedDetails.eventEndTime,
      eventLocation: projected.requestedDetails.eventLocation,
      eventAddress: projected.requestedDetails.eventAddress,
      specialRequest: projected.requestedDetails.specialRequest,
      ...timingPlan.providerRequestTimingUpdate,
      originalSchedule: preserveOriginalSchedule,
      rescheduleCount: nextRescheduleCount,
      lastRescheduledAt: timestamp,
      lastRescheduleRequestId: input.changeRequestId,
      activeChangeRequestId: null,
      latestChangeRequestId: input.changeRequestId,
      latestChangeRequestStatus: "approved",
      updatedAt: timestamp,
    });

    if (mainEventSynchronized) {
      transaction.update(context.mainEventRef, {
        eventDate: updatedEventDateTs,
        eventTime: projected.requestedDetails.eventTime,
        eventEndTime: projected.requestedDetails.eventEndTime,
        eventLocation: projected.requestedDetails.eventLocation,
        eventAddress: projected.requestedDetails.eventAddress,
        specialRequest: projected.requestedDetails.specialRequest,
        ...timingPlan.mainEventTimingUpdate,
        hasDivergedProviderSchedules: false,
        lastRescheduledAt: timestamp,
        updatedAt: timestamp,
      });
    } else {
      transaction.update(context.mainEventRef, {
        hasDivergedProviderSchedules: true,
        lastRescheduledAt: timestamp,
        updatedAt: timestamp,
      });
    }

    transaction.update(changeRequestRef, {
      status: "approved",
      reviewedBy: input.actorUid,
      reviewedByName: context.providerName,
      reviewedAt: timestamp,
      updatedBookingStatus: trimmedString(context.providerRequest.status) || "confirmed",
      providerNote: input.providerNote,
      leadTimeWarningAcknowledged:
        liveCheck.classified.requiresLeadTimeAck &&
        input.acknowledgeLeadTimeWarning,
      availabilityVerificationSnapshot: {
        verifiedAt: timestamp,
        occupiedSlots: liveCheck.occupancy.occupiedSlots,
        dailyCapacity: liveCheck.occupancy.dailyCapacity,
        dateCapacityOverride: liveCheck.occupancy.dateCapacityOverride,
      },
      deadlineImpact: timingPlan.deadlineImpact,
      updatedAt: timestamp,
    });

    const oldDateLabel = formatManilaDateReadable(currentDetails.eventDate);
    const newDateLabel = formatManilaDateReadable(
      projected.requestedDetails.eventDate,
    );
    const dateMoved =
      currentDetails.eventDate !== projected.requestedDetails.eventDate;

    transaction.create(
      context.mainEventRef.collection("timeline").doc(),
      {
        type: "booking_change_approved",
        status: context.mainEvent.status,
        title: "Booking Change Approved",
        description: dateMoved
          ? `${context.providerName} approved moving the event from ${oldDateLabel} ` +
            `to ${newDateLabel}.`
          : `${context.providerName} approved the updated event details.`,
        providerRequestId: input.providerRequestId,
        providerId: context.providerId,
        changeRequestId: input.changeRequestId,
        createdBy: input.actorUid,
        createdByRole: "provider",
        createdAt: timestamp,
      },
    );

    createNotificationInTransaction(transaction, {
      userId: context.customerId,
      title: "Booking Change Approved",
      message: dateMoved
        ? `${context.providerName} approved your reschedule request. Your confirmed booking ` +
          `is now scheduled for ${newDateLabel}.`
        : `${context.providerName} approved your event detail update. Open your booking to ` +
          "view the updated schedule.",
      type: "booking",
      relatedId: context.mainEventId,
      relatedCollection: "mainEvents",
      metadata: {
        changeRequestId: input.changeRequestId,
        providerRequestId: input.providerRequestId,
        changeStatus: "approved",
        updatedEventDate: projected.requestedDetails.eventDate,
      },
    });

    writeAuditLogInTransaction(transaction, {
      actorId: input.actorUid,
      actorRole: "provider",
      action: "booking_change_request.approved",
      targetCollection: CHANGE_REQUESTS_COLLECTION,
      targetId: input.changeRequestId,
      before: {
        status: "pending",
        eventDate: currentDetails.eventDate,
        eventTime: currentDetails.eventTime,
      },
      after: {
        status: "approved",
        eventDate: projected.requestedDetails.eventDate,
        eventTime: projected.requestedDetails.eventTime,
        rescheduleCount: nextRescheduleCount,
        mainEventSynchronized,
      },
      metadata: {
        mainEventId: context.mainEventId,
        providerRequestId: input.providerRequestId,
        providerId: context.providerId,
      },
    });

    return {
      changeRequestId: input.changeRequestId,
      providerRequestId: input.providerRequestId,
      mainEventId: context.mainEventId,
      status: "approved",
      updatedEventDate: projected.requestedDetails.eventDate,
      updatedEventTime: projected.requestedDetails.eventTime,
      updatedEventEndTime: projected.requestedDetails.eventEndTime,
      mainEventSynchronized,
    };
  });
}

async function declineInTransaction(input: {
  actorUid: string;
  providerRequestId: string;
  changeRequestId: string;
  declineReason: string;
}): Promise<Omit<DeclineChangeResult, "replayed">> {
  const changeRequestRef = db
    .collection(CHANGE_REQUESTS_COLLECTION)
    .doc(input.changeRequestId);

  return db.runTransaction(async (transaction) => {
    const changeSnap = await transaction.get(changeRequestRef);
    if (!changeSnap.exists) {
      throw new HttpsError(
        "not-found",
        "The booking change request was not found.",
      );
    }

    const context = await loadBookingChangeParticipantContext({
      transaction,
      providerRequestId: input.providerRequestId,
      actorUid: input.actorUid,
      actorRole: "provider",
    });

    const changeData = changeSnap.data() ?? {};
    if (
      changeData.providerRequestId !== input.providerRequestId ||
      changeData.providerId !== context.providerId
    ) {
      throw new HttpsError(
        "permission-denied",
        "You cannot review this booking change request.",
      );
    }

    const currentStatus = parseBookingChangeRequestStatus(changeData.status);
    if (currentStatus !== "pending") {
      throw bookingChangeError(
        "failed-precondition",
        "CHANGE_REQUEST_NOT_PENDING",
        "This booking change request has already been resolved.",
      );
    }

    const currentDetails = extractCurrentScheduleDetails(
      context.providerRequest,
      context.mainEvent,
    );
    const oldDateLabel = formatManilaDateReadable(currentDetails.eventDate);
    const timestamp = serverTimestamp();

    transaction.update(changeRequestRef, {
      status: "declined",
      declineReason: input.declineReason,
      reviewedBy: input.actorUid,
      reviewedByName: context.providerName,
      reviewedAt: timestamp,
      updatedBookingStatus: trimmedString(context.providerRequest.status) || "confirmed",
      updatedAt: timestamp,
    });

    transaction.update(context.providerRequestRef, {
      activeChangeRequestId: null,
      latestChangeRequestId: input.changeRequestId,
      latestChangeRequestStatus: "declined",
      updatedAt: timestamp,
    });

    transaction.create(
      context.mainEventRef.collection("timeline").doc(),
      {
        type: "booking_change_declined",
        status: context.mainEvent.status,
        title: "Booking Change Request Declined",
        description:
          `${context.providerName} declined the booking change request. ` +
          `Reason: ${input.declineReason}. ` +
          `Your original booking on ${oldDateLabel} remains active.`,
        providerRequestId: input.providerRequestId,
        providerId: context.providerId,
        changeRequestId: input.changeRequestId,
        createdBy: input.actorUid,
        createdByRole: "provider",
        createdAt: timestamp,
      },
    );

    createNotificationInTransaction(transaction, {
      userId: context.customerId,
      title: "Booking Change Request Declined",
      message:
        `${context.providerName} couldn't approve your booking change request. ` +
        `Your original confirmed booking on ${oldDateLabel} remains active. ` +
        "Open your booking to choose another date or message your provider.",
      type: "booking",
      relatedId: context.mainEventId,
      relatedCollection: "mainEvents",
      metadata: {
        changeRequestId: input.changeRequestId,
        providerRequestId: input.providerRequestId,
        changeStatus: "declined",
      },
    });

    writeAuditLogInTransaction(transaction, {
      actorId: input.actorUid,
      actorRole: "provider",
      action: "booking_change_request.declined",
      targetCollection: CHANGE_REQUESTS_COLLECTION,
      targetId: input.changeRequestId,
      before: {status: "pending"},
      after: {status: "declined", declineReason: input.declineReason},
      metadata: {
        mainEventId: context.mainEventId,
        providerRequestId: input.providerRequestId,
        providerId: context.providerId,
      },
    });

    return {
      changeRequestId: input.changeRequestId,
      providerRequestId: input.providerRequestId,
      mainEventId: context.mainEventId,
      status: "declined",
      declineReason: input.declineReason,
    };
  });
}
