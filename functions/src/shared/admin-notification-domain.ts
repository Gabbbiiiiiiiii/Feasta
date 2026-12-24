import {createHash} from "node:crypto";
import type {Firestore, Transaction} from "firebase-admin/firestore";

import {serverTimestamp} from "./timestamps.js";

export function adminNotificationDocumentId(
  scope: string,
  entityId: string,
  adminId: string,
): string {
  const digest = createHash("sha256")
    .update(JSON.stringify(["admin_notify", scope, entityId, adminId]))
    .digest("hex");
  return `adm_${digest}`;
}

export function writeAdminNotificationsInTransaction(
  transaction: Transaction,
  firestore: Firestore,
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
  },
): void {
  const uniqueAdminIds = [...new Set(adminIds)];
  for (const adminId of uniqueAdminIds) {
    const id = adminNotificationDocumentId(
      input.scope,
      input.entityId,
      adminId,
    );
    transaction.set(
      firestore.collection("notifications").doc(id),
      {
        userId: adminId,
        title: input.title,
        message: input.message,
        type: input.type,
        relatedId: input.relatedId,
        relatedCollection: input.relatedCollection,
        metadata: input.metadata ?? {},
        isRead: false,
        readAt: null,
        deliveryStatus: "pending",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    );
  }
}
