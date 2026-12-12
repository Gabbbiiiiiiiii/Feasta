import {HttpsError, onCall} from "firebase-functions/v2/https";

import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {requireObject, requireString} from "../shared/validation.js";
import {
  CHANGE_REQUESTS_COLLECTION,
  evaluateLiveAvailabilityForChange,
  loadBookingChangeParticipantContext,
} from "./booking-change-context.js";
import {
  buildRescheduledTimingPlan,
  evaluateBookingChangeEligibility,
  extractCurrentScheduleDetails,
  projectBookingChangeRequest,
  type BookingChangeClassifiedIssue,
} from "./booking-change-domain.js";

export const inspectProviderChangeRequestAvailability = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "bookingChange.inspectAvailability",
      limit: 60,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(request.data);
    if (
      Object.keys(input).length !== 2 ||
      !Object.hasOwn(input, "providerRequestId") ||
      !Object.hasOwn(input, "changeRequestId")
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Request must contain providerRequestId and changeRequestId.",
      );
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

    const context = await loadBookingChangeParticipantContext({
      providerRequestId,
      actorUid: actor.uid,
      actorRole: "provider",
    });

    const changeSnap = await db
      .collection(CHANGE_REQUESTS_COLLECTION)
      .doc(changeRequestId)
      .get();
    if (!changeSnap.exists) {
      throw new HttpsError(
        "not-found",
        "The booking change request was not found.",
      );
    }

    const changeData = changeSnap.data() ?? {};
    if (
      changeData.providerRequestId !== providerRequestId ||
      changeData.providerId !== context.providerId
    ) {
      throw new HttpsError(
        "permission-denied",
        "You cannot inspect this booking change request.",
      );
    }

    const projected = projectBookingChangeRequest(changeRequestId, changeData);
    if (!projected) {
      throw new HttpsError(
        "failed-precondition",
        "The booking change request record is invalid.",
      );
    }

    const now = new Date();
    const liveCheck = await evaluateLiveAvailabilityForChange({
      context,
      requestedDetails: projected.requestedDetails,
      now,
    });

    const issues: BookingChangeClassifiedIssue[] = [
      ...liveCheck.classified.classified,
    ];

    const eligibility = evaluateBookingChangeEligibility({
      providerRequest: context.providerRequest,
      mainEvent: context.mainEvent,
      providerData: context.providerData,
      now,
      allowPendingExisting: true,
    });
    if (!eligibility.eligible) {
      issues.push({
        code: eligibility.reason ?? "BOOKING_NOT_ELIGIBLE",
        message:
          eligibility.message ??
          "This booking is no longer eligible for schedule changes.",
        fixType: "hard_blocker",
        blocksAcceptance: true,
      });
    }

    let deadlineImpact: {
      previousEventStartAt: string | null;
      newEventStartAt: string | null;
      previousRemainingBalanceDueAt: string | null;
      newRemainingBalanceDueAt: string | null;
      previousHardPaymentDeadlineAt: string | null;
      newHardPaymentDeadlineAt: string | null;
      previousCancellationCutoffAt: string | null;
      newCancellationCutoffAt: string | null;
      arrangedBalanceClamped: boolean;
    } = {
      previousEventStartAt: null,
      newEventStartAt: null,
      previousRemainingBalanceDueAt: null,
      newRemainingBalanceDueAt: null,
      previousHardPaymentDeadlineAt: null,
      newHardPaymentDeadlineAt: null,
      previousCancellationCutoffAt: null,
      newCancellationCutoffAt: null,
      arrangedBalanceClamped: false,
    };

    try {
      const timingPlan = buildRescheduledTimingPlan({
        providerRequest: context.providerRequest,
        newEventDateKey: projected.requestedDetails.eventDate,
        newEventTime: projected.requestedDetails.eventTime,
        now,
      });
      deadlineImpact = timingPlan.deadlineImpact;
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "The requested event date cannot satisfy payment or preparation deadlines.";
      issues.push({
        code: "DEADLINE_CONFLICT",
        field: "eventDate",
        message,
        fixType: "hard_blocker",
        blocksAcceptance: true,
      });
    }

    const currentDetails = extractCurrentScheduleDetails(
      context.providerRequest,
      context.mainEvent,
    );
    const unavailableDates = Array.isArray(context.providerData.unavailableDates)
      ? context.providerData.unavailableDates.filter(
        (d): d is string => typeof d === "string",
      )
      : [];
    const operatingDays = Array.isArray(context.providerData.operatingDays)
      ? context.providerData.operatingDays.filter(
        (d): d is string => typeof d === "string",
      )
      : [];

    const canAcceptNow =
      projected.status === "pending" &&
      !issues.some((item) => item.blocksAcceptance);

    return {
      changeRequestId,
      providerRequestId,
      requestedDateKey: liveCheck.dateKey,
      canAcceptNow,
      requiresLeadTimeAck: liveCheck.classified.requiresLeadTimeAck,
      sameDateEdit: currentDetails.eventDate === projected.requestedDetails.eventDate,
      occupancy: liveCheck.occupancy,
      issues,
      deadlineImpact,
      providerSettings: {
        availabilitySettingsRevision:
          typeof context.providerData.availabilitySettingsRevision === "number"
            ? context.providerData.availabilitySettingsRevision
            : 0,
        maxEventsPerDay: liveCheck.occupancy.defaultDailyCapacity,
        acceptsMultipleEventsPerDay: liveCheck.occupancy.defaultDailyCapacity > 1,
        operatingDays,
        bookingLeadTimeDays:
          typeof context.providerData.bookingLeadTimeDays === "number"
            ? context.providerData.bookingLeadTimeDays
            : 0,
        isRequestedDateBlocked: unavailableDates.includes(liveCheck.dateKey),
      },
    };
  },
);
