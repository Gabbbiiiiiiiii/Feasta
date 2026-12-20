import {Timestamp} from "firebase-admin/firestore";
import {onCall} from "firebase-functions/v2/https";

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
import {
  CHANGE_REQUESTS_COLLECTION,
  evaluateLiveAvailabilityForChange,
  loadBookingChangeParticipantContext,
} from "./booking-change-context.js";
import {
  BOOKING_CHANGE_SCHEMA_VERSION,
  bookingChangeError,
  bookingChangeRequestIdForAttempt,
  buildRescheduledTimingPlan,
  evaluateBookingChangeEligibility,
  extractCurrentScheduleDetails,
  formatManilaDateReadable,
  parseBookingChangeSubmissionInput,
  projectBookingChangeRequest,
  resolveMergedScheduleDetails,
  type BookingChangeRequestProjection,
} from "./booking-change-domain.js";

type SubmitBookingChangeResult = {
  changeRequest: BookingChangeRequestProjection;
  created: boolean;
  advisoryAvailability: {
    status: "available" | "conflict_detected" | "lead_time_warning";
    issueCodes: string[];
    message: string;
  };
};

export const submitProviderRequestChangeRequest = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request): Promise<SubmitBookingChangeResult> => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.customer]);
    await enforceCallableRateLimit(request, {
      scope: "bookingChange.submit",
      limit: 10,
      windowSeconds: 10 * 60,
    });

    const parsed = parseBookingChangeSubmissionInput(request.data);
    const operation = "bookingChange.submit";
    const operationKey = createIdempotencyKey({
      operation,
      actorId: actor.uid,
      clientKey: parsed.idempotencyKey,
      payload: {
        providerRequestId: parsed.providerRequestId,
        requestedChanges: parsed.requestedChanges,
      },
    });

    const execution = await executeIdempotently<SubmitBookingChangeResult>({
      key: operationKey,
      operation,
      actorId: actor.uid,
      handler: async () => submitChangeInTransaction({
        actorUid: actor.uid,
        providerRequestId: parsed.providerRequestId,
        reason: parsed.reason,
        requestedChanges: parsed.requestedChanges,
        operationKey,
      }),
    });

    if (
      execution.result.changeRequest.providerRequestId !==
      parsed.providerRequestId
    ) {
      throw bookingChangeError(
        "failed-precondition",
        "IDEMPOTENCY_MISMATCH",
        "This change request could not be matched to the selected booking.",
      );
    }

    logSecurityEvent({
      action: "booking_change_request_submitted",
      outcome: "succeeded",
      actorUid: actor.uid,
      targetId: parsed.providerRequestId,
      metadata: {
        changeRequestId: execution.result.changeRequest.id,
        created: execution.result.created,
        replayed: execution.replayed,
      },
    });

    return execution.result;
  },
);

async function submitChangeInTransaction(input: {
  actorUid: string;
  providerRequestId: string;
  reason: string;
  requestedChanges: ReturnType<
    typeof parseBookingChangeSubmissionInput
  >["requestedChanges"];
  operationKey: string;
}): Promise<SubmitBookingChangeResult> {
  const changeRequestId = bookingChangeRequestIdForAttempt({
    providerRequestId: input.providerRequestId,
    customerId: input.actorUid,
    operationKey: input.operationKey,
  });
  const changeRequestRef = db
    .collection(CHANGE_REQUESTS_COLLECTION)
    .doc(changeRequestId);

  return db.runTransaction(async (transaction) => {
    const existingChangeSnap = await transaction.get(changeRequestRef);
    const context = await loadBookingChangeParticipantContext({
      transaction,
      providerRequestId: input.providerRequestId,
      actorUid: input.actorUid,
      actorRole: "customer",
    });

    if (existingChangeSnap.exists) {
      const existingData = existingChangeSnap.data() ?? {};
      if (
        existingData.customerId !== input.actorUid ||
        existingData.providerRequestId !== input.providerRequestId ||
        existingData.submissionOperationKey !== input.operationKey
      ) {
        throw bookingChangeError(
          "failed-precondition",
          "CHANGE_REQUEST_CONFLICT",
          "This change request cannot be replayed.",
        );
      }
      const projected = projectBookingChangeRequest(
        changeRequestId,
        existingData,
      );
      if (!projected) {
        throw bookingChangeError(
          "failed-precondition",
          "CHANGE_REQUEST_INVALID",
          "Stored change request is invalid.",
        );
      }
      return {
        changeRequest: projected,
        created: false,
        advisoryAvailability: {
          status: projected.initialAvailabilityStatus ?? "available",
          issueCodes: projected.initialAvailabilityIssueCodes,
          message: advisoryMessageForStatus(
            projected.initialAvailabilityStatus ?? "available",
          ),
        },
      };
    }

    const now = new Date();
    const eligibility = evaluateBookingChangeEligibility({
      providerRequest: context.providerRequest,
      mainEvent: context.mainEvent,
      providerData: context.providerData,
      now,
    });
    if (!eligibility.eligible) {
      throw bookingChangeError(
        "failed-precondition",
        eligibility.reason ?? "CHANGE_NOT_ALLOWED",
        eligibility.message ??
          "This booking is not eligible for a change request.",
      );
    }

    const currentDetails = extractCurrentScheduleDetails(
      context.providerRequest,
      context.mainEvent,
    );
    const {merged, changedFields} = resolveMergedScheduleDetails({
      current: currentDetails,
      patch: input.requestedChanges,
      serviceTier: context.providerRequest.serviceTier,
    });

    // Validate new schedule against V3/V2/V1 cutoffs (must be >= 24h from now
    // and valid against any active payment deadlines).
    buildRescheduledTimingPlan({
      providerRequest: context.providerRequest,
      newEventDateKey: merged.eventDate,
      newEventTime: merged.eventTime,
      now,
    });

    // Run live availability inspection. Hard blockers like out-of-service-area
    // or invalid schedule fail immediately so the customer doesn't waste effort.
    // Capacity / blocked-date / operating-day conflicts are allowed to submit
    // (Option A) with a clear advisory flag so the provider can review capacity
    // or decline directly.
    const liveCheck = await evaluateLiveAvailabilityForChange({
      transaction,
      context,
      requestedDetails: merged,
      now,
    });

    const hardCustomerBlocker = liveCheck.classified.classified.find(
      (item) =>
        item.code === "OUT_OF_SERVICE_AREA" ||
        item.code === "EVENT_DATE_INVALID" ||
        item.code === "EVENT_TIME_INVALID" ||
        item.code === "PROVIDER_NOT_OPERATIONAL",
    );
    if (hardCustomerBlocker) {
      throw bookingChangeError(
        "failed-precondition",
        hardCustomerBlocker.code,
        hardCustomerBlocker.message,
      );
    }

    const initialAvailabilityStatus:
      | "available"
      | "conflict_detected"
      | "lead_time_warning" = !liveCheck.classified.canAcceptNow
        ? "conflict_detected"
        : liveCheck.classified.requiresLeadTimeAck
          ? "lead_time_warning"
          : "available";
    const initialAvailabilityIssueCodes = liveCheck.classified.classified.map(
      (item) => item.code,
    );

    const timestamp = serverTimestamp();
    const nowTs = Timestamp.fromDate(now);
    const documentData = {
      schemaVersion: BOOKING_CHANGE_SCHEMA_VERSION,
      changeRequestId,
      providerRequestId: context.providerRequestId,
      mainEventId: context.mainEventId,
      providerId: context.providerId,
      providerOwnerId: context.providerOwnerId,
      customerId: context.customerId,
      customerName:
        (typeof context.providerRequest.customerName === "string" &&
          context.providerRequest.customerName.trim().length > 0
          ? context.providerRequest.customerName.trim()
          : typeof context.mainEvent.customerName === "string" &&
              context.mainEvent.customerName.trim().length > 0
            ? context.mainEvent.customerName.trim()
            : null),
      status: "pending",
      reason: input.reason,
      changedFields,
      previousDetails: currentDetails,
      requestedDetails: merged,
      declineReason: null,
      providerNote: null,
      initialAvailabilityStatus,
      initialAvailabilityIssueCodes,
      submittedAt: timestamp,
      reviewedAt: null,
      reviewedBy: null,
      reviewedByName: null,
      updatedBookingStatus: null,
      withdrawnAt: null,
      updatedAt: timestamp,
      submissionOperationKey: input.operationKey,
    };

    transaction.create(changeRequestRef, documentData);

    transaction.update(context.providerRequestRef, {
      activeChangeRequestId: changeRequestId,
      latestChangeRequestId: changeRequestId,
      latestChangeRequestStatus: "pending",
      updatedAt: timestamp,
    });

    const oldDateLabel = formatManilaDateReadable(currentDetails.eventDate);
    const newDateLabel = formatManilaDateReadable(merged.eventDate);
    const dateMoved = changedFields.includes("eventDate");
    const changeSummary = dateMoved
      ? `Customer requested to move the event from ${oldDateLabel} to ${newDateLabel}.`
      : "Customer requested an update to event time, venue, or notes.";

    transaction.create(
      context.mainEventRef.collection("timeline").doc(),
      {
        type: "booking_change_requested",
        status: context.mainEvent.status,
        title: "Booking Change Requested",
        description: `${changeSummary} Reason: ${input.reason}`,
        providerRequestId: context.providerRequestId,
        providerId: context.providerId,
        changeRequestId,
        createdBy: input.actorUid,
        createdByRole: "customer",
        createdAt: timestamp,
      },
    );

    createNotificationInTransaction(transaction, {
      userId: context.providerOwnerId,
      title: "Booking Change Request",
      message: dateMoved
        ? "A customer requested to reschedule their confirmed booking from " +
          `${oldDateLabel} to ${newDateLabel}. Review calendar availability to accept or decline.`
        : "A customer requested to update details on their confirmed booking. " +
          "Review the request in My Bookings.",
      type: "booking_change_requested",
      relatedId: context.providerRequestId,
      relatedCollection: "providerRequests",
      metadata: {
        changeRequestId,
        mainEventId: context.mainEventId,
        providerRequestId: context.providerRequestId,
        requestedDate: merged.eventDate,
        initialAvailabilityStatus,
      },
    });

    writeAuditLogInTransaction(transaction, {
      actorId: input.actorUid,
      actorRole: "customer",
      action: "booking_change_request.submitted",
      targetCollection: CHANGE_REQUESTS_COLLECTION,
      targetId: changeRequestId,
      after: {
        status: "pending",
        changedFields,
        requestedDate: merged.eventDate,
        initialAvailabilityStatus,
      },
      metadata: {
        mainEventId: context.mainEventId,
        providerRequestId: context.providerRequestId,
        providerId: context.providerId,
      },
    });

    const projected = projectBookingChangeRequest(changeRequestId, {
      ...documentData,
      submittedAt: nowTs,
      updatedAt: nowTs,
    })!;

    return {
      changeRequest: projected,
      created: true,
      advisoryAvailability: {
        status: initialAvailabilityStatus,
        issueCodes: initialAvailabilityIssueCodes,
        message: advisoryMessageForStatus(initialAvailabilityStatus),
      },
    };
  });
}

function advisoryMessageForStatus(
  status: "available" | "conflict_detected" | "lead_time_warning",
): string {
  switch (status) {
  case "conflict_detected":
    return "Your request was sent. The requested date currently shows a schedule " +
      "or capacity conflict, so the provider will check their capacity before responding. " +
      "Your original confirmed booking remains active.";
  case "lead_time_warning":
    return "Your request was sent. Because the requested date is close to the event, " +
      "the provider will confirm whether they can prepare on time. " +
      "Your original confirmed booking remains active.";
  default:
    return "Your booking change request has been sent to the provider for review. " +
      "Your original confirmed booking remains active until approved.";
  }
}
