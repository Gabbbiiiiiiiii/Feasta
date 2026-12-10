import {
  FieldValue,
  Timestamp,
} from "firebase-admin/firestore";
import {
  HttpsError,
  onCall,
} from "firebase-functions/v2/https";

import {
  writeAuditLogInTransaction,
} from "../shared/audit.js";
import {
  requireAuth,
} from "../shared/auth.js";
import {
  requireRole,
} from "../shared/authorization.js";
import {
  USER_ROLES,
} from "../shared/constants.js";
import {
  appCheckCallableOptions,
} from "../shared/function-options.js";
import {
  db,
} from "../shared/firestore.js";
import {
  logError,
} from "../shared/logger.js";
import {
  createNotificationInTransaction,
} from "../shared/notifications.js";
import {
  enforceCallableRateLimit,
} from "../shared/rate-limit.js";
import {
  logSecurityEvent,
} from "../shared/security-events.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";
import {
  requireObject,
  requireString,
} from "../shared/validation.js";
import {
  authorizeProviderRequest,
  requirePendingProviderRequest,
} from "./provider-request-authorization.js";
import {
  assertCanonicalProviderRequestCore,
  requireProviderResponseParentStatus,
} from "./provider-request-integrity.js";
import {
  calculateMainEventRequestSummary,
} from "./recalculate-main-event-status.js";
import {
  parseArrangedPaymentOffer,
} from "./arranged-payment-offer.js";
import {
  applyDiscountSlotReleaseInTransaction,
  loadDiscountSlotReleaseContext,
} from "../discounts/provider-discount-slot-release.js";

export const rejectProviderRequest = onCall(
  {
    ...appCheckCallableOptions,
    preserveExternalChanges: true,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor = requireAuth(request);

    await requireRole(actor.uid, [
      USER_ROLES.provider,
    ]);

    await enforceCallableRateLimit(request, {
      scope: "providerRequests.reject",
      limit: 20,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(
      request.data,
    );

    const providerRequestId =
      requireString(
        input.providerRequestId,
        "providerRequestId",
        {
          minLength: 8,
          maxLength: 160,
        },
      );

    const rejectionReason =
      requireString(
        input.reason,
        "reason",
        {
          minLength: 5,
          maxLength: 500,
        },
      );

    try {
      const providerRequestReference = db
        .collection("providerRequests")
        .doc(providerRequestId);

      const initialRequestSnapshot =
        await providerRequestReference.get();

      if (!initialRequestSnapshot.exists) {
        throw new HttpsError(
          "not-found",
          "The provider request was not found.",
        );
      }

      const initialRequest =
        initialRequestSnapshot.data() ?? {};

      const providerId = stringValue(
        initialRequest.providerId,
      );

      const mainEventId = stringValue(
        initialRequest.mainEventId,
      );

      if (!providerId || !mainEventId) {
        throw new HttpsError(
          "failed-precondition",
          "The provider request linkage is invalid.",
        );
      }

      const providerReference = db
        .collection("providers")
        .doc(providerId);

      const mainEventReference = db
        .collection("mainEvents")
        .doc(mainEventId);

      const result = await db.runTransaction(
        async (transaction) => {
          const requestSnapshot =
            await transaction.get(
              providerRequestReference,
            );

          if (!requestSnapshot.exists) {
            throw new HttpsError(
              "not-found",
              "The provider request was not found.",
            );
          }

          const requestData =
            requestSnapshot.data() ?? {};

          const currentProviderId =
            stringValue(
              requestData.providerId,
            );

          const currentMainEventId =
            stringValue(
              requestData.mainEventId,
            );

          if (
            currentProviderId !== providerId ||
            currentMainEventId !==
              mainEventId
          ) {
            throw new HttpsError(
              "failed-precondition",
              "The provider request changed while being reviewed.",
            );
          }

          const allRequestsQuery = db
            .collection("providerRequests")
            .where(
              "mainEventId",
              "==",
              mainEventId,
            );

          const [
            providerSnapshot,
            mainEventSnapshot,
            allRequestsSnapshot,
            discountReleaseContext,
          ] = await Promise.all([
            transaction.get(
              providerReference,
            ),

            transaction.get(
              mainEventReference,
            ),

            transaction.get(
              allRequestsQuery,
            ),

            loadDiscountSlotReleaseContext(
              transaction,
              db,
              requestData,
            ),
          ]);

          const authorized =
            authorizeProviderRequest({
              actorUid: actor.uid,

              providerRequestSnapshot:
                requestSnapshot,

              providerSnapshot,
              validationMode: "core",
            });

          const core =
            assertCanonicalProviderRequestCore({
              authorized,
              mainEventSnapshot,
            });

          if (
            authorized.status === "rejected"
          ) {
            return {
              providerRequestId,
              mainEventId,
              status: "rejected",
              rejected: false,
            };
          }

          requirePendingProviderRequest(
            authorized,
          );

          requireProviderResponseParentStatus(
            core.mainEventStatus,
          );

          const summary =
            calculateMainEventRequestSummary(
              allRequestsSnapshot.docs,
              core.mainEventStatus,
              [
                {
                  providerRequestId,
                  status: "rejected",
                },
              ],
            );

          let withdrawnOfferUpdate: Record<string, unknown> = {};
          try {
            const savedOffer = parseArrangedPaymentOffer(
              requestData.arrangedPaymentOffer,
            );
            if (savedOffer?.status === "offered") {
              withdrawnOfferUpdate = {
                arrangedPaymentOffer: {
                  ...savedOffer,
                  status: "withdrawn",
                  respondedAt: Timestamp.fromDate(new Date()),
                },
              };
            }
          } catch {
            // Do not block rejecting a pending request if historical offer metadata is malformed.
          }

          const discountReleaseFields =
            applyDiscountSlotReleaseInTransaction(transaction, {
              context: discountReleaseContext,
              reason: "provider_request_rejected",
              now: new Date(),
            });

          transaction.update(
            providerRequestReference,
            {
              status: "rejected",

              rejectionReason,

              respondedAt:
                serverTimestamp(),

              rejectedAt:
                serverTimestamp(),

              replacementStatus:
                "required",

              ...withdrawnOfferUpdate,
              ...discountReleaseFields,

              updatedAt:
                serverTimestamp(),
            },
          );

          transaction.update(
            mainEventReference,
            {
              ...summary,

              recoveryStatus:
                summary.status === "rejected"
                  ? "not_applicable"
                  : "required",

              rejectedByProviderIds:
                FieldValue.arrayUnion(
                  providerId,
                ),

              statusUpdatedAt:
                serverTimestamp(),

              updatedAt:
                serverTimestamp(),
            },
          );

          transaction.create(
            mainEventReference
              .collection("timeline")
              .doc(),
            {
              type: "provider_rejected",
              status: summary.status,

              title:
                "Provider Request Rejected",

              description:
                "A selected provider rejected the booking request.",

              reason: rejectionReason,

              providerRequestId,
              providerId,

              createdBy: actor.uid,
              createdByRole: "provider",

              createdAt:
                serverTimestamp(),
            },
          );

          createNotificationInTransaction(
            transaction,
            {
              userId:
                authorized.customerId,

              title:
                "Provider Request Rejected",

              message:
                summary.status === "rejected"
                  ? "A provider could not accept your booking request. Open your booking details to see the reason."
                  : "A provider could not accept your request. Review your booking details for the remaining services.",

              type: "booking",

              relatedId:
                providerRequestId,

              relatedCollection:
                "providerRequests",
            },
          );

          writeAuditLogInTransaction(
            transaction,
            {
              actorId: actor.uid,
              actorRole: "provider",

              action:
                "provider_request.rejected",

              targetCollection:
                "providerRequests",

              targetId:
                providerRequestId,

              before: {
                status: authorized.status,
              },

              after: {
                status: "rejected",
                replacementStatus:
                  "required",
              },

              reason: rejectionReason,

              metadata: {
                mainEventId,
                providerId,
                requestType:
                  authorized.type,
              },
            },
          );

          return {
            providerRequestId,
            mainEventId,
            status: "rejected",
            rejected: true,
          };
        },
      );

      logSecurityEvent({
        action:
          "provider_request_rejection",

        outcome: "succeeded",
        actorUid: actor.uid,

        targetId:
          providerRequestId,

        metadata: {
          rejected: result.rejected,
          mainEventId:
            result.mainEventId,
        },
      });

      return result;
    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }

      logError(
        "Provider request rejection failed",
        error,
        {
          actorUid: actor.uid,
          providerRequestId,
        },
      );

      throw new HttpsError(
        "internal",
        "Unable to reject the provider request.",
      );
    }
  },
);

function stringValue(
  value: unknown,
): string {
  return typeof value === "string"
    ? value.trim()
    : "";
}
