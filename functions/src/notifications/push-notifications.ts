import {Timestamp} from "firebase-admin/firestore";
import {getMessaging} from "firebase-admin/messaging";
import * as logger from "firebase-functions/logger";
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {FUNCTION_REGION} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {
  createIdempotencyKey,
  executeIdempotently,
} from "../shared/idempotency.js";
import {logError} from "../shared/logger.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject} from "../shared/validation.js";
import {
  buildPersonalPushPayload,
  evaluateRecipientPushEligibility,
  isPermanentInvalidPushTokenError,
  MAX_PUSH_DEVICES_PER_USER,
  parsePushDevicePlatform,
  parsePushDeviceToken,
  pushDeviceDocumentId,
  resolvePushDeliveryUpdate,
  selectOverflowDeviceIds,
} from "./push-notification-domain.js";

const PUSH_DEVICES_COLLECTION = "userPushDevices";

export const registerPushDevice = onCall(
  appCheckCallableOptions,
  async (request) => {
    const actor = requireAuth(request);
    const role = await requireRole(actor.uid, [
      "customer",
      "provider",
      "admin",
    ]);
    await enforceCallableRateLimit(request, {
      scope: "notifications.registerPushDevice",
      limit: 30,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(request.data ?? {});
    rejectUnknownFields(input, ["token", "platform"]);

    const token = parsePushDeviceToken(input.token);
    if (!token) {
      throw new HttpsError(
        "invalid-argument",
        "A valid device notification token is required.",
      );
    }

    const platform = parsePushDevicePlatform(input.platform);
    if (!platform) {
      throw new HttpsError(
        "invalid-argument",
        "A supported push platform is required.",
      );
    }

    const deviceId = pushDeviceDocumentId(token);
    const deviceReference = db
      .collection(PUSH_DEVICES_COLLECTION)
      .doc(deviceId);

    await db.runTransaction(async (transaction) => {
      const [existingSnapshot, userDevicesSnapshot] = await Promise.all([
        transaction.get(deviceReference),
        transaction.get(
          db
            .collection(PUSH_DEVICES_COLLECTION)
            .where("userId", "==", actor.uid)
            .limit(MAX_PUSH_DEVICES_PER_USER + 5),
        ),
      ]);

      const existing = existingSnapshot.data();
      const preservedCreatedAt =
        existing?.userId === actor.uid && existing?.createdAt ?
          existing.createdAt :
          serverTimestamp();

      // Reassigning a token document by hash prevents a shared device from
      // continuing to receive notifications for a previously signed-in user.
      transaction.set(deviceReference, {
        userId: actor.uid,
        role,
        token,
        platform,
        enabled: true,
        createdAt: preservedCreatedAt,
        updatedAt: serverTimestamp(),
      });

      const overflowIds = selectOverflowDeviceIds(
        userDevicesSnapshot.docs.map((doc) => ({
          id: doc.id,
          updatedAtMillis: timestampMillis(doc.data().updatedAt),
        })),
        deviceId,
        MAX_PUSH_DEVICES_PER_USER,
      );

      for (const staleId of overflowIds) {
        transaction.delete(
          db.collection(PUSH_DEVICES_COLLECTION).doc(staleId),
        );
      }
    });

    return {success: true};
  },
);

export const unregisterPushDevice = onCall(
  appCheckCallableOptions,
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [
      "customer",
      "provider",
      "admin",
    ]);
    await enforceCallableRateLimit(request, {
      scope: "notifications.unregisterPushDevice",
      limit: 30,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(request.data ?? {});
    rejectUnknownFields(input, ["token"]);

    const token = parsePushDeviceToken(input.token);
    if (!token) {
      throw new HttpsError(
        "invalid-argument",
        "A valid device notification token is required.",
      );
    }

    const deviceId = pushDeviceDocumentId(token);
    const deviceReference = db
      .collection(PUSH_DEVICES_COLLECTION)
      .doc(deviceId);

    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(deviceReference);
      if (!snapshot.exists) {
        return;
      }
      if (snapshot.data()?.userId !== actor.uid) {
        return;
      }
      transaction.delete(deviceReference);
    });

    return {success: true};
  },
);

export const dispatchNotificationPush = onDocumentCreated(
  {
    document: "notifications/{notificationId}",
    region: FUNCTION_REGION,
  },
  async (event): Promise<void> => {
    const snapshot = event.data;
    const notificationId = event.params.notificationId;

    if (!snapshot) {
      return;
    }

    const data = snapshot.data() as Record<string, unknown>;
    if (
      typeof data.deliveryStatus === "string" &&
      data.deliveryStatus !== "pending"
    ) {
      return;
    }

    const payload = buildPersonalPushPayload(notificationId, data);
    const userId = typeof data.userId === "string" ? data.userId.trim() : "";
    if (!payload || !userId) {
      return;
    }

    const key = createIdempotencyKey({
      operation: "notifications.dispatchPush",
      actorId: "system",
      clientKey: notificationId,
    });

    try {
      await executeIdempotently({
        key,
        operation: "notifications.dispatchPush",
        actorId: "system",
        handler: async () => {
          const userSnapshot = await db.collection("users").doc(userId).get();
          const eligibility = evaluateRecipientPushEligibility(
            userSnapshot.exists ?
              (userSnapshot.data() as Record<string, unknown>) :
              null,
          );

          if (!eligibility.eligible) {
            await snapshot.ref.update({
              pushDeliveryOutcome: eligibility.reason,
              pushEvaluatedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            return {outcome: eligibility.reason, sentCount: 0};
          }

          const devicesSnapshot = await db
            .collection(PUSH_DEVICES_COLLECTION)
            .where("userId", "==", userId)
            .limit(MAX_PUSH_DEVICES_PER_USER)
            .get();

          const activeDevices = devicesSnapshot.docs
            .map((doc) => ({
              ref: doc.ref,
              enabled: doc.data().enabled !== false,
              token: parsePushDeviceToken(doc.data().token),
            }))
            .filter(
              (
                device,
              ): device is {
                ref: typeof device.ref;
                enabled: boolean;
                token: string;
              } => device.enabled && device.token !== null,
            );

          if (activeDevices.length === 0) {
            await snapshot.ref.update({
              pushDeliveryOutcome: "no_devices",
              pushEvaluatedAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            return {outcome: "no_devices", sentCount: 0};
          }

          const response = await getMessaging().sendEachForMulticast({
            tokens: activeDevices.map((device) => device.token),
            notification: {
              title: payload.title,
              body: payload.body,
            },
            data: payload.data,
            android: {
              priority: "high",
            },
            apns: {
              payload: {
                aps: {
                  sound: "default",
                },
              },
            },
          });

          const invalidRefs = activeDevices
            .filter((_, index) => {
              const item = response.responses[index];
              return Boolean(
                item &&
                  !item.success &&
                  isPermanentInvalidPushTokenError(item.error?.code),
              );
            })
            .map((device) => device.ref);

          if (invalidRefs.length > 0) {
            const batch = db.batch();
            for (const ref of invalidRefs) {
              batch.delete(ref);
            }
            await batch.commit();
          }

          const delivery = resolvePushDeliveryUpdate({
            attemptedCount: activeDevices.length,
            successCount: response.successCount,
          });

          await snapshot.ref.update({
            deliveryStatus: delivery.deliveryStatus,
            pushDeliveryOutcome: delivery.pushDeliveryOutcome,
            pushAttemptedCount: activeDevices.length,
            pushSentCount: response.successCount,
            pushEvaluatedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          logger.info("Personal notification push evaluated", {
            notificationId,
            attemptedCount: activeDevices.length,
            successCount: response.successCount,
            cleanedTokens: invalidRefs.length,
            outcome: delivery.pushDeliveryOutcome,
          });

          return {
            outcome: delivery.pushDeliveryOutcome,
            sentCount: response.successCount,
          };
        },
      });
    } catch (error) {
      logError("Personal notification push dispatch failed", error, {
        notificationId,
      });
      throw error;
    }
  },
);

function rejectUnknownFields(
  input: Record<string, unknown>,
  allowed: readonly string[],
): void {
  const unknown = Object.keys(input).filter(
    (field) => !allowed.includes(field),
  );
  if (unknown.length > 0) {
    throw new HttpsError(
      "invalid-argument",
      `Unsupported push device fields: ${unknown.join(", ")}.`,
    );
  }
}

function timestampMillis(value: unknown): number {
  if (value instanceof Timestamp) {
    return value.toMillis();
  }
  return 0;
}
