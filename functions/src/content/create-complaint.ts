import {HttpsError, onCall} from "firebase-functions/v2/https";

import {
  listActiveAdminUserIdsInTransaction,
  notifyActiveAdminsInTransaction,
} from "../shared/admin-recipients.js";
import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {db} from "../shared/firestore.js";
import {
  createIdempotencyKey,
  executeIdempotently,
} from "../shared/idempotency.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject, requireString} from "../shared/validation.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {requireActiveUser} from "../shared/authorization.js";
import {createBookingComplaint} from "./booking-complaint.js";

export const createComplaint = onCall(
  appCheckCallableOptions,
  async (request) => {
    const user = requireAuth(request);
    const account = await requireActiveUser(user.uid);
    await enforceCallableRateLimit(request, {
      scope: "createComplaint",
      limit: 3,
      windowSeconds: 60 * 60,
    });
    const input = requireObject(request.data);
    const description = requireString(input.description, "description", {
      minLength: 10,
      maxLength: 4000,
    });
    const bookingScoped = ["providerRequestId", "bookingId", "mainEventId", "customerId"]
      .some(field => input[field] !== undefined);
    if (bookingScoped) {
      if (account.role !== "customer") {
        throw new HttpsError("permission-denied", "Only customers can report booking issues.");
      }
      return createBookingComplaint(user.uid, input, description);
    }
    const category = typeof input.category === "string" ?
      input.category.trim().slice(0, 80) : "general";
    const providerId = typeof input.providerId === "string" ?
      input.providerId.trim() : "";
    if (providerId.length > 128) {
      throw new HttpsError("invalid-argument", "providerId is invalid.");
    }

    const key = createIdempotencyKey({
      operation: "createComplaint",
      actorId: user.uid,
      clientKey: input.idempotencyKey,
      payload: {description, category, providerId},
    });
    const complaintId = `complaint_${key.slice(0, 32)}`;
    const execution = await executeIdempotently({
      key,
      operation: "createComplaint",
      actorId: user.uid,
      handler: async () => db.runTransaction(async (transaction) => {
        const reference = db.collection("complaints").doc(complaintId);
        const [existing, adminIds] = await Promise.all([
          transaction.get(reference),
          listActiveAdminUserIdsInTransaction(transaction),
        ]);
        if (existing.exists) return {complaintId, created: false};

        transaction.create(reference, {
          userId: user.uid,
          providerId:
            providerId || null,
          category,
          description,
          evidenceUrls: [],

          status: "submitted",
          priority: "normal",

          resolution: null,
          resolvedAt: null,
          resolvedBy: null,

          assignedAdminId: null,
          assignedAt: null,

          isDeleted: false,
          deletedAt: null,
          deletedBy: null,
          deletionReason: null,

          createdAt:
            serverTimestamp(),
          updatedAt:
            serverTimestamp(),
        });
        writeAuditLogInTransaction(transaction, {
          actorId: user.uid,
          actorRole: "user",
          action: "complaint_created",
          targetCollection: "complaints",
          targetId: complaintId,
          source: "cloud_function",
          before: null,
          after: {status: "submitted"},
          metadata: {providerId: providerId || null, category},
        });
        if (adminIds.length > 0) {
          const categoryLabel = category.replace(/_/gu, " ");
          notifyActiveAdminsInTransaction(transaction, adminIds, {
            scope: "complaint_submitted",
            entityId: complaintId,
            title: "New complaint submitted",
            message:
              `A user submitted a ${categoryLabel} complaint ` +
              "for administrator review.",
            type: "complaint_submitted",
            relatedCollection: "complaints",
            relatedId: complaintId,
            metadata: {providerId: providerId || null, category},
          });
        }
        return {complaintId, created: true};
      }),
    });

    return {
      success: true,
      ...execution.result,
      idempotentReplay: execution.replayed,
    };
  },
);
