import {
  findSubscriptionPlanById,
  isPendingSubscriptionCheckoutExpired,
  resolveEntitlementPlanId,
} from "@feasta/shared-types/provider-subscription";
import * as logger from "firebase-functions/logger";
import {onSchedule} from "firebase-functions/v2/scheduler";

import {FUNCTION_REGION} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {createNotificationWithIdInTransaction} from "../shared/notifications.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {
  mapCatalog,
  mapEntitlement,
  planSubscriptionReconciliationTransition,
  providerSubscriptionRef,
  subscriptionCatalogRef,
  writeProviderSubscriptionProjection,
  type SubscriptionReconciliationPlan,
} from "./provider-subscription-domain.js";

export {
  planSubscriptionReconciliationTransition,
  type SubscriptionReconciliationPlan,
};

const RECONCILER_BATCH_LIMIT = 100;
const PENDING_CHECKOUT_BATCH_LIMIT = 200;

function readCreatedAt(value: unknown): Date | string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as {toDate?: () => Date}).toDate === "function"
  ) {
    return (value as {toDate: () => Date}).toDate();
  }
  if (value instanceof Date) return value;
  return typeof value === "string" ? value : null;
}

async function expireStalePendingCheckouts(nowMs: number): Promise<number> {
  const pendingSnap = await db
    .collection("providerSubscriptionPayments")
    .where("status", "==", "pending")
    .limit(PENDING_CHECKOUT_BATCH_LIMIT)
    .get();

  if (pendingSnap.empty) return 0;

  const expiredDocs = pendingSnap.docs.filter((doc) =>
    isPendingSubscriptionCheckoutExpired({
      createdAt: readCreatedAt(doc.data()?.createdAt),
      nowMs,
    }),
  );

  if (expiredDocs.length === 0) return 0;

  const batch = db.batch();
  const timestamp = serverTimestamp();
  for (const doc of expiredDocs) {
    batch.update(doc.ref, {
      status: "expired",
      expiredAt: timestamp,
      expiredReason: "checkout_timeout",
      updatedAt: timestamp,
    });
  }
  await batch.commit();
  return expiredDocs.length;
}

export const reconcileProviderSubscriptions = onSchedule(
  {
    schedule: "every 60 minutes",
    timeZone: "Asia/Manila",
    region: FUNCTION_REGION,
    timeoutSeconds: 120,
  },
  async () => {
    const now = new Date();
    const nowMs = now.getTime();

    const [catalogSnap, expiredSnap, expiredCheckouts] = await Promise.all([
      subscriptionCatalogRef(db).get(),
      db
        .collection("providerSubscriptions")
        .where("tier", "==", "premium")
        .where("currentPeriodEndAt", "<=", now)
        .limit(RECONCILER_BATCH_LIMIT)
        .get(),
      expireStalePendingCheckouts(nowMs),
    ]);

    if (expiredSnap.empty) {
      if (expiredCheckouts > 0) {
        logger.info("Expired stale pending subscription checkouts", {
          expiredCheckouts,
        });
      }
      return;
    }

    const catalog = mapCatalog(catalogSnap.data());
    let transitionedGrace = 0;
    let transitionedLapsed = 0;

    for (const docSnap of expiredSnap.docs) {
      const providerId = docSnap.id;
      const entitlementRef = providerSubscriptionRef(db, providerId);
      const providerRef = db.collection("providers").doc(providerId);

      try {
        const transition = await db.runTransaction(async (transaction) => {
          const [latestEntitlementSnap, providerSnap] = await Promise.all([
            transaction.get(entitlementRef),
            transaction.get(providerRef),
          ]);
          const entitlement = mapEntitlement(
            providerId,
            latestEntitlementSnap.data(),
          );
          const planned = planSubscriptionReconciliationTransition({
            catalog,
            entitlement,
            nowMs,
          });
          if (!planned) {
            return null;
          }

          transaction.set(
            entitlementRef,
            {
              tier: planned.nextTier,
              planId: planned.nextPlanId,
              planNameSnapshot: planned.nextPlanName,
              status: planned.nextStatus,
              ...(planned.nextStatus === "lapsed"
                ? {cancelAtPeriodEnd: false}
                : {}),
              updatedAt: serverTimestamp(),
            },
            {merge: true},
          );

          writeProviderSubscriptionProjection(
            transaction,
            db,
            providerId,
            planned.features,
          );

          const providerData = providerSnap.data() ?? {};
          const rawOwner =
            typeof providerData.ownerId === "string" &&
            providerData.ownerId.trim().length > 0
              ? providerData.ownerId.trim()
              : typeof providerData.ownerUid === "string" &&
                  providerData.ownerUid.trim().length > 0
                ? providerData.ownerUid.trim()
                : null;
          const ownerUid = rawOwner;

          if (ownerUid) {
            const periodKey = entitlement.currentPeriodEndAt
              ? entitlement.currentPeriodEndAt.replace(/[^A-Za-z0-9]/gu, "")
              : String(nowMs);
            const rawNotificationId =
              `provider_sub_${planned.transitionKind}_${providerId}_${periodKey}`;
            const notificationId = rawNotificationId.slice(0, 180);

            const previousPlan = findSubscriptionPlanById(
              catalog,
              resolveEntitlementPlanId(entitlement),
            );
            const planLabel =
              previousPlan?.name ?? entitlement.planNameSnapshot ?? "Premium";
            const graceDayUnit = catalog.gracePeriodDays === 1 ? "" : "s";
            const graceMessage =
              `Your ${planLabel} billing period ended. Renew within ` +
              `${catalog.gracePeriodDays} day${graceDayUnit} ` +
              `to keep your ${planLabel} benefits.`;
            const lapsedMessage =
              `Your ${planLabel} subscription has lapsed and your account ` +
              "has moved back to Basic plan limits.";

            createNotificationWithIdInTransaction(transaction, notificationId, {
              userId: ownerUid,
              title:
                planned.transitionKind === "entered_grace"
                  ? `${planLabel} subscription in grace period`
                  : `${planLabel} subscription ended`,
              message:
                planned.transitionKind === "entered_grace"
                  ? graceMessage
                  : lapsedMessage,
              type: "provider_subscription",
              relatedId: providerId,
              relatedCollection: "providerSubscriptions",
              metadata: {
                providerId,
                transitionKind: planned.transitionKind,
                tier: planned.nextTier,
                planId: planned.nextPlanId,
                status: planned.nextStatus,
              },
            });
          }

          return planned.transitionKind;
        });

        if (transition === "entered_grace") {
          transitionedGrace += 1;
        } else if (transition === "lapsed") {
          transitionedLapsed += 1;
        }
      } catch (error) {
        logger.error("Failed to reconcile provider subscription", {
          providerId,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    logger.info("Reconciled provider subscriptions", {
      scanned: expiredSnap.size,
      transitionedGrace,
      transitionedLapsed,
      expiredCheckouts,
    });
  },
);
