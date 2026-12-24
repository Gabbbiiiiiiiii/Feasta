import {HttpsError, onCall} from "firebase-functions/v2/https";

import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {createNotificationInTransaction} from "../shared/notifications.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {logSecurityEvent} from "../shared/security-events.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject, requireString} from "../shared/validation.js";
import {
  CHANGE_REQUESTS_COLLECTION,
  loadBookingChangeParticipantContext,
} from "./booking-change-context.js";
import {
  bookingChangeError,
  parseBookingChangeRequestStatus,
} from "./booking-change-domain.js";

export const withdrawProviderRequestChangeRequest = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.customer]);
    await enforceCallableRateLimit(request, {
      scope: "bookingChange.withdraw",
      limit: 15,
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

    const changeRequestRef = db
      .collection(CHANGE_REQUESTS_COLLECTION)
      .doc(changeRequestId);

    const result = await db.runTransaction(async (transaction) => {
      const changeSnap = await transaction.get(changeRequestRef);
      if (!changeSnap.exists) {
        throw new HttpsError(
          "not-found",
          "The booking change request was not found.",
        );
      }

      const context = await loadBookingChangeParticipantContext({
        transaction,
        providerRequestId,
        actorUid: actor.uid,
        actorRole: "customer",
      });

      const changeData = changeSnap.data() ?? {};
      if (
        changeData.providerRequestId !== providerRequestId ||
        changeData.customerId !== actor.uid
      ) {
        throw new HttpsError(
          "permission-denied",
          "You cannot withdraw this booking change request.",
        );
      }

      const status = parseBookingChangeRequestStatus(changeData.status);
      if (status !== "pending") {
        throw bookingChangeError(
          "failed-precondition",
          "CHANGE_REQUEST_NOT_PENDING",
          "This booking change request has already been resolved.",
        );
      }

      const timestamp = serverTimestamp();

      transaction.update(changeRequestRef, {
        status: "withdrawn",
        withdrawnAt: timestamp,
        updatedAt: timestamp,
      });

      transaction.update(context.providerRequestRef, {
        activeChangeRequestId: null,
        latestChangeRequestId: changeRequestId,
        latestChangeRequestStatus: "withdrawn",
        updatedAt: timestamp,
      });

      transaction.create(
        context.mainEventRef.collection("timeline").doc(),
        {
          type: "booking_change_withdrawn",
          status: context.mainEvent.status,
          title: "Booking Change Request Withdrawn",
          description:
            "The customer withdrew their booking change request. " +
            "The original schedule remains active.",
          providerRequestId,
          providerId: context.providerId,
          changeRequestId,
          createdBy: actor.uid,
          createdByRole: "customer",
          createdAt: timestamp,
        },
      );

      createNotificationInTransaction(transaction, {
        userId: context.providerOwnerId,
        title: "Booking Change Request Withdrawn",
        message:
          "The customer withdrew their booking change request. " +
          "Their original booking remains active.",
        type: "booking_change_withdrawn",
        relatedId: providerRequestId,
        relatedCollection: "providerRequests",
        metadata: {
          changeRequestId,
          providerRequestId,
          mainEventId: context.mainEventId,
        },
      });

      writeAuditLogInTransaction(transaction, {
        actorId: actor.uid,
        actorRole: "customer",
        action: "booking_change_request.withdrawn",
        targetCollection: CHANGE_REQUESTS_COLLECTION,
        targetId: changeRequestId,
        before: {status: "pending"},
        after: {status: "withdrawn"},
        metadata: {
          mainEventId: context.mainEventId,
          providerRequestId,
          providerId: context.providerId,
        },
      });

      return {
        changeRequestId,
        providerRequestId,
        status: "withdrawn" as const,
      };
    });

    logSecurityEvent({
      action: "booking_change_request_withdrawn",
      outcome: "succeeded",
      actorUid: actor.uid,
      targetId: changeRequestId,
      metadata: {providerRequestId},
    });

    return result;
  },
);
