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
  loadBookingChangeParticipantContext,
} from "./booking-change-context.js";
import {
  evaluateBookingChangeEligibility,
  extractCurrentScheduleDetails,
  MAX_APPROVED_BOOKING_CHANGES,
  nonEmptyString,
  projectBookingChangeRequest,
  type BookingChangeRequestProjection,
} from "./booking-change-domain.js";

const MAX_HISTORY_ITEMS = 10;

export const getProviderRequestChangeStatus = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor = requireAuth(request);
    const role = await requireRole(actor.uid, [
      USER_ROLES.customer,
      USER_ROLES.provider,
    ]);
    await enforceCallableRateLimit(request, {
      scope: "bookingChange.status",
      limit: 60,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(request.data);
    if (
      Object.keys(input).length !== 1 ||
      !Object.hasOwn(input, "providerRequestId")
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Request must contain only providerRequestId.",
      );
    }

    const providerRequestId = requireString(
      input.providerRequestId,
      "providerRequestId",
      {minLength: 8, maxLength: 160},
    );

    const actorRole = role === USER_ROLES.provider ? "provider" : "customer";
    const context = await loadBookingChangeParticipantContext({
      providerRequestId,
      actorUid: actor.uid,
      actorRole,
    });

    const historySnap = await db
      .collection(CHANGE_REQUESTS_COLLECTION)
      .where("providerRequestId", "==", providerRequestId)
      .orderBy("submittedAt", "desc")
      .limit(MAX_HISTORY_ITEMS)
      .get();

    const fallbackCustomerName =
      nonEmptyString(context.providerRequest.customerName) ??
      nonEmptyString(context.mainEvent.customerName);
    const currentBookingStatus = nonEmptyString(context.providerRequest.status);

    const history = historySnap.docs
      .map((doc) => projectBookingChangeRequest(doc.id, doc.data()))
      .filter((item): item is BookingChangeRequestProjection => item !== null)
      .map((item) => ({
        ...item,
        customerName: item.customerName ?? fallbackCustomerName,
        reviewedByName:
          item.reviewedByName ??
          (item.status === "approved" || item.status === "declined"
            ? context.providerName
            : null),
        updatedBookingStatus:
          item.updatedBookingStatus ??
          (item.status === "approved" || item.status === "declined"
            ? currentBookingStatus
            : null),
      }));

    const activeId = nonEmptyString(
      context.providerRequest.activeChangeRequestId,
    );
    const activeRequest =
      (activeId ? history.find((item) => item.id === activeId) : null) ??
      history.find((item) => item.status === "pending") ??
      null;
    const latestRequest = history[0] ?? null;

    const now = new Date();
    const eligibility = evaluateBookingChangeEligibility({
      providerRequest: context.providerRequest,
      mainEvent: context.mainEvent,
      providerData: context.providerData,
      now,
    });

    const currentDetails = extractCurrentScheduleDetails(
      context.providerRequest,
      context.mainEvent,
    );

    const providerServiceAreas = Array.isArray(
      context.providerData.serviceAreas,
    )
      ? context.providerData.serviceAreas.filter(
        (area): area is string =>
          typeof area === "string" && area.trim().length > 0,
      )
      : [];

    return {
      providerRequestId: context.providerRequestId,
      mainEventId: context.mainEventId,
      providerId: context.providerId,
      providerName: context.providerName,
      serviceTier: nonEmptyString(context.providerRequest.serviceTier),
      isMultiProvider: context.isMultiProvider,
      eligible: eligibility.eligible,
      ineligibleReason: eligibility.reason,
      ineligibleMessage: eligibility.message,
      approvedChangeCount: eligibility.approvedChangeCount,
      maxApprovedChanges: MAX_APPROVED_BOOKING_CHANGES,
      remainingChangesAllowed: eligibility.remainingChangesAllowed,
      currentDetails,
      providerServiceAreas,
      activeRequest,
      latestRequest,
      history,
    };
  },
);
