import type {Firestore, Transaction} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";

import {
  adminNotificationDocumentId,
  writeAdminNotificationsInTransaction,
} from "./admin-notification-domain.js";
import {USER_ROLES} from "./constants.js";
import {db} from "./firestore.js";

export {adminNotificationDocumentId};

const ADMIN_RECIPIENT_LIMIT = 100;

function isActiveAdminUser(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false;
  return (
    data.role === USER_ROLES.admin &&
    data.accountStatus === "active" &&
    data.isActive !== false &&
    data.isBlocked !== true &&
    data.isDeleted !== true
  );
}

/**
 * Bounded active-admin recipient list for server-authored notifications.
 * Never accept client-supplied admin IDs.
 */
export async function listActiveAdminUserIds(): Promise<string[]> {
  const administrators = await db
    .collection("users")
    .where("role", "==", USER_ROLES.admin)
    .limit(ADMIN_RECIPIENT_LIMIT + 1)
    .get();

  if (administrators.size > ADMIN_RECIPIENT_LIMIT) {
    throw new HttpsError(
      "resource-exhausted",
      "The administrator recipient list exceeds the supported limit.",
    );
  }

  return administrators.docs
    .filter((doc) => isActiveAdminUser(doc.data()))
    .map((doc) => doc.id);
}

/**
 * Bounded active-admin recipient list inside an active Firestore transaction.
 * Must be called before any writes in the transaction.
 */
export async function listActiveAdminUserIdsInTransaction(
  transaction: Transaction,
): Promise<string[]> {
  const query = db
    .collection("users")
    .where("role", "==", USER_ROLES.admin);
  const queryWithLimit =
    typeof query.limit === "function"
      ? query.limit(ADMIN_RECIPIENT_LIMIT + 1)
      : query;
  const administrators = await transaction.get(queryWithLimit);

  if (administrators.docs.length > ADMIN_RECIPIENT_LIMIT) {
    throw new HttpsError(
      "resource-exhausted",
      "The administrator recipient list exceeds the supported limit.",
    );
  }

  return administrators.docs
    .filter((doc) => isActiveAdminUser(doc.data()))
    .map((doc) => doc.id);
}

export function notifyActiveAdminsInTransaction(
  transaction: Transaction,
  adminIds: readonly string[],
  input: {
    scope: string;
    entityId: string;
    title: string;
    message: string;
    type: string;
    relatedCollection: string;
    relatedId: string;
    metadata?: Record<string, unknown>;
    firestore?: Firestore;
  },
): void {
  writeAdminNotificationsInTransaction(
    transaction,
    input.firestore ?? db,
    adminIds,
    input,
  );
}
