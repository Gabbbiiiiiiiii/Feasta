import {
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import {
  parseActiveOfferingDiscount,
  parseBookingDiscountSnapshot,
  parseProviderDiscountStoredStatus,
  parseProviderDiscountType,
} from "@feasta/shared-types/provider-discount";
import {serverTimestamp} from "../shared/timestamps.js";
import {
  buildActiveOfferingDiscountMirror,
  readTimestampDate,
} from "./provider-discount-domain.js";

const COLLECTIONS = {
  providerDiscounts: "providerDiscounts",
  packages: "packages",
  addons: "addons",
} as const;

export type LoadedDiscountReleaseContext = {
  reservedDiscountIds: string[];
  discountSnapshots: Map<string, DocumentSnapshot<DocumentData>>;
  targetSnapshots: Map<string, DocumentSnapshot<DocumentData>>;
};

export function readReservedDiscountIdsForRelease(
  requestData: Readonly<Record<string, unknown>> | null | undefined,
): string[] {
  if (!requestData) return [];
  const parsed = parseBookingDiscountSnapshot(requestData.discountSnapshot);
  if (!parsed || parsed.reservationState !== "reserved") return [];
  return parsed.reservedDiscountIds;
}

/**
 * Reads all `providerDiscounts/{id}` documents (and target mirrors for capped
 * promos) inside the caller's transaction BEFORE any writes occur.
 */
export async function loadDiscountSlotReleaseContext(
  transaction: Transaction,
  firestore: Firestore,
  requestData: Readonly<Record<string, unknown>> | null | undefined,
): Promise<LoadedDiscountReleaseContext | null> {
  const reservedDiscountIds = readReservedDiscountIdsForRelease(requestData);
  if (reservedDiscountIds.length === 0) return null;

  const discountDocs = await Promise.all(
    reservedDiscountIds.map((discountId) =>
      transaction.get(
        firestore.collection(COLLECTIONS.providerDiscounts).doc(discountId),
      ),
    ),
  );

  const discountSnapshots = new Map<string, DocumentSnapshot<DocumentData>>();
  const targetRefs = new Map<string, DocumentReference<DocumentData>>();

  for (const snap of discountDocs) {
    discountSnapshots.set(snap.id, snap);
    if (!snap.exists) continue;
    const data = snap.data() ?? {};
    const maxBookings =
      typeof data.maxBookings === "number" &&
      Number.isSafeInteger(data.maxBookings) &&
      data.maxBookings >= 1
        ? data.maxBookings
        : null;
    // Only capped promos need mirror updates on target docs when a slot reopens.
    if (maxBookings === null) continue;

    if (Array.isArray(data.targetPackageIds)) {
      for (const id of data.targetPackageIds) {
        if (typeof id === "string" && id.trim()) {
          const key = `package:${id.trim()}`;
          targetRefs.set(key, firestore.collection(COLLECTIONS.packages).doc(id.trim()));
        }
      }
    }
    if (Array.isArray(data.targetAddonIds)) {
      for (const id of data.targetAddonIds) {
        if (typeof id === "string" && id.trim()) {
          const key = `addon:${id.trim()}`;
          targetRefs.set(key, firestore.collection(COLLECTIONS.addons).doc(id.trim()));
        }
      }
    }
  }

  const targetSnapshots = new Map<string, DocumentSnapshot<DocumentData>>();
  if (targetRefs.size > 0) {
    const entries = [...targetRefs.entries()];
    const docs = await Promise.all(
      entries.map(([, ref]) => transaction.get(ref)),
    );
    entries.forEach(([key], idx) => {
      targetSnapshots.set(key, docs[idx]);
    });
  }

  return {
    reservedDiscountIds,
    discountSnapshots,
    targetSnapshots,
  };
}

/**
 * Atomically decrements `usedBookings` on reserved discounts, restores/syncs
 * capped mirrors if still active & unexpired, and returns the exact
 * `discountSnapshot` update fields to merge into the `providerRequest` write.
 */
export function applyDiscountSlotReleaseInTransaction(
  transaction: Transaction,
  input: {
    context: LoadedDiscountReleaseContext | null;
    reason: string;
    now: Date;
  },
): Record<string, unknown> {
  const {context, reason, now} = input;
  if (!context || context.reservedDiscountIds.length === 0) return {};

  const nowMs = now.getTime();

  for (const discountId of context.reservedDiscountIds) {
    const snap = context.discountSnapshots.get(discountId);
    if (!snap || !snap.exists) continue;
    const data = snap.data() ?? {};
    const currentUsed =
      typeof data.usedBookings === "number" &&
      Number.isSafeInteger(data.usedBookings) &&
      data.usedBookings >= 0
        ? data.usedBookings
        : 0;
    const nextUsed = Math.max(0, currentUsed - 1);

    transaction.update(snap.ref, {
      usedBookings: nextUsed,
      updatedAt: serverTimestamp(),
    });

    const maxBookings =
      typeof data.maxBookings === "number" &&
      Number.isSafeInteger(data.maxBookings) &&
      data.maxBookings >= 1
        ? data.maxBookings
        : null;
    if (maxBookings === null) continue;

    const status = parseProviderDiscountStoredStatus(data.status);
    const discountType = parseProviderDiscountType(data.discountType);
    const startsAt = readTimestampDate(data.startsAt);
    const endsAt = readTimestampDate(data.endsAt);
    const title = typeof data.title === "string" ? data.title.trim() : "";

    if (
      status !== "active" ||
      !discountType ||
      !startsAt ||
      !endsAt ||
      !title ||
      nowMs > endsAt.getTime()
    ) {
      continue;
    }

    const mirror = buildActiveOfferingDiscountMirror({
      discountId,
      title,
      discountType,
      discountPercentage:
        discountType === "percentage" && typeof data.discountPercentage === "number"
          ? data.discountPercentage
          : null,
      discountAmountInCentavos:
        discountType === "fixed_amount" &&
        typeof data.discountAmountInCentavos === "number"
          ? data.discountAmountInCentavos
          : null,
      startsAt,
      endsAt,
      maxBookings,
      usedBookings: nextUsed,
    });

    const syncTarget = (key: string, isPublishedOffering: (d: DocumentData) => boolean) => {
      const targetSnap = context.targetSnapshots.get(key);
      if (!targetSnap || !targetSnap.exists) return;
      const targetData = targetSnap.data() ?? {};
      if (!isPublishedOffering(targetData)) return;
      const currentMirror = parseActiveOfferingDiscount(targetData.activeDiscount);
      // Do not overwrite if the provider reassigned this item to a different promo.
      if (currentMirror && currentMirror.discountId !== discountId) return;
      transaction.update(targetSnap.ref, {
        activeDiscount: mirror,
      });
    };

    if (Array.isArray(data.targetPackageIds)) {
      for (const id of data.targetPackageIds) {
        if (typeof id === "string" && id.trim()) {
          syncTarget(`package:${id.trim()}`, (d) =>
            d.status === "published" &&
            d.isActive === true &&
            d.isDeleted !== true,
          );
        }
      }
    }
    if (Array.isArray(data.targetAddonIds)) {
      for (const id of data.targetAddonIds) {
        if (typeof id === "string" && id.trim()) {
          syncTarget(`addon:${id.trim()}`, (d) =>
            d.status === "published" &&
            d.isActive === true &&
            d.isAvailable === true &&
            d.isDeleted !== true,
          );
        }
      }
    }
  }

  return {
    "discountSnapshot.reservationState": "released",
    "discountSnapshot.releasedAt": Timestamp.fromDate(now),
    "discountSnapshot.releaseReason": reason,
  };
}

/**
 * Helper used during booking submission to atomically increment `usedBookings`
 * on applied discounts and update/clear `activeDiscount` mirrors on capped
 * promos. All referenced discount & target docs MUST be read before calling.
 */
export function applyDiscountReservationWritesInTransaction(
  transaction: Transaction,
  input: {
    appliedDiscountIds: readonly string[];
    discountSnapshots: ReadonlyMap<string, DocumentSnapshot<DocumentData>>;
    targetSnapshots: ReadonlyMap<string, DocumentSnapshot<DocumentData>>;
  },
): void {
  const uniqueIds = [...new Set(input.appliedDiscountIds)];
  for (const discountId of uniqueIds) {
    const snap = input.discountSnapshots.get(discountId);
    if (!snap || !snap.exists) continue;
    const data = snap.data() ?? {};
    const currentUsed =
      typeof data.usedBookings === "number" &&
      Number.isSafeInteger(data.usedBookings) &&
      data.usedBookings >= 0
        ? data.usedBookings
        : 0;
    const nextUsed = currentUsed + 1;

    transaction.update(snap.ref, {
      usedBookings: nextUsed,
      updatedAt: serverTimestamp(),
    });

    const maxBookings =
      typeof data.maxBookings === "number" &&
      Number.isSafeInteger(data.maxBookings) &&
      data.maxBookings >= 1
        ? data.maxBookings
        : null;
    if (maxBookings === null) continue;

    const discountType = parseProviderDiscountType(data.discountType);
    const startsAt = readTimestampDate(data.startsAt);
    const endsAt = readTimestampDate(data.endsAt);
    const title = typeof data.title === "string" ? data.title.trim() : "";

    const exhausted = nextUsed >= maxBookings;
    const nextMirror =
      exhausted || !discountType || !startsAt || !endsAt || !title
        ? null
        : buildActiveOfferingDiscountMirror({
            discountId,
            title,
            discountType,
            discountPercentage:
              discountType === "percentage" &&
              typeof data.discountPercentage === "number"
                ? data.discountPercentage
                : null,
            discountAmountInCentavos:
              discountType === "fixed_amount" &&
              typeof data.discountAmountInCentavos === "number"
                ? data.discountAmountInCentavos
                : null,
            startsAt,
            endsAt,
            maxBookings,
            usedBookings: nextUsed,
          });

    const updateTarget = (key: string) => {
      const targetSnap = input.targetSnapshots.get(key);
      if (!targetSnap || !targetSnap.exists) return;
      const targetData = targetSnap.data() ?? {};
      const currentMirror = parseActiveOfferingDiscount(targetData.activeDiscount);
      if (!currentMirror || currentMirror.discountId !== discountId) return;
      transaction.update(targetSnap.ref, {
        activeDiscount: nextMirror,
      });
    };

    if (Array.isArray(data.targetPackageIds)) {
      for (const id of data.targetPackageIds) {
        if (typeof id === "string" && id.trim()) updateTarget(`package:${id.trim()}`);
      }
    }
    if (Array.isArray(data.targetAddonIds)) {
      for (const id of data.targetAddonIds) {
        if (typeof id === "string" && id.trim()) updateTarget(`addon:${id.trim()}`);
      }
    }
  }
}
