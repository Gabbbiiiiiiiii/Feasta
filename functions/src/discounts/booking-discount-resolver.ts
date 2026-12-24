import {
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import type {
  BookingDiscountSnapshotItem,
  ProviderDiscountTargetType,
} from "@feasta/shared-types/provider-discount";
import {
  buildBookingDiscountSnapshot,
  evaluateAuthoritativeDiscountForOffering,
  readOfferingActiveDiscountId,
  type FirestoreBookingDiscountSnapshot,
} from "./provider-discount-domain.js";
import type {TrustedMultiProviderPackage} from "../bookings/multi-provider-transaction-reader.js";
import type {TrustedMixedProviderRow} from "../bookings/multi-provider-mixed-transaction-reader.js";

const COLLECTIONS = {
  providerDiscounts: "providerDiscounts",
  packages: "packages",
  addons: "addons",
} as const;

export type LoadedBookingDiscounts = {
  discountSnapshots: Map<string, DocumentSnapshot<DocumentData>>;
  targetSnapshots: Map<string, DocumentSnapshot<DocumentData>>;
};

/**
 * Loads every `providerDiscounts/{id}` referenced by `activeDiscount` on any
 * offering in a booking transaction, plus target offering docs for capped
 * promos so mirror updates can occur atomically without post-write reads.
 */
export async function loadBookingDiscountsInTransaction(
  transaction: Transaction,
  firestore: Firestore,
  input: {
    discountIds: readonly (string | null | undefined)[];
    loadCappedTargetMirrors: boolean;
    alreadyLoadedTargets?: ReadonlyMap<string, DocumentSnapshot<DocumentData>>;
  },
): Promise<LoadedBookingDiscounts> {
  const uniqueIds = [
    ...new Set(
      input.discountIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      ),
    ),
  ];

  const discountSnapshots = new Map<string, DocumentSnapshot<DocumentData>>();
  const targetSnapshots = new Map<string, DocumentSnapshot<DocumentData>>(
    input.alreadyLoadedTargets ?? [],
  );

  if (uniqueIds.length === 0) {
    return {discountSnapshots, targetSnapshots};
  }

  const docs = await Promise.all(
    uniqueIds.map((id) =>
      transaction.get(
        firestore.collection(COLLECTIONS.providerDiscounts).doc(id),
      ),
    ),
  );

  const refsToLoad = new Map<string, DocumentReference<DocumentData>>();

  for (const snap of docs) {
    discountSnapshots.set(snap.id, snap);
    if (!input.loadCappedTargetMirrors || !snap.exists) continue;
    const data = snap.data() ?? {};
    const maxBookings =
      typeof data.maxBookings === "number" &&
      Number.isSafeInteger(data.maxBookings) &&
      data.maxBookings >= 1
        ? data.maxBookings
        : null;
    if (maxBookings === null) continue;

    if (Array.isArray(data.targetPackageIds)) {
      for (const id of data.targetPackageIds) {
        if (typeof id === "string" && id.trim()) {
          const key = `package:${id.trim()}`;
          if (!targetSnapshots.has(key)) {
            refsToLoad.set(key, firestore.collection(COLLECTIONS.packages).doc(id.trim()));
          }
        }
      }
    }
    if (Array.isArray(data.targetAddonIds)) {
      for (const id of data.targetAddonIds) {
        if (typeof id === "string" && id.trim()) {
          const key = `addon:${id.trim()}`;
          if (!targetSnapshots.has(key)) {
            refsToLoad.set(key, firestore.collection(COLLECTIONS.addons).doc(id.trim()));
          }
        }
      }
    }
  }

  if (refsToLoad.size > 0) {
    const entries = [...refsToLoad.entries()];
    const loadedTargets = await Promise.all(
      entries.map(([, ref]) => transaction.get(ref)),
    );
    entries.forEach(([key], idx) => {
      targetSnapshots.set(key, loadedTargets[idx]);
    });
  }

  return {discountSnapshots, targetSnapshots};
}

export type ResolvedOfferingDiscountSummary = {
  discountedSubtotalInCentavos: number;
  discountAmountInCentavos: number;
  item: BookingDiscountSnapshotItem | null;
  discountId: string | null;
};

export function resolveOfferingDiscountFromLoaded(input: {
  loaded: LoadedBookingDiscounts;
  offeringData: Readonly<Record<string, unknown>>;
  targetType: ProviderDiscountTargetType;
  targetId: string;
  targetName: string;
  originalSubtotalInCentavos: number;
  now: Date;
}): ResolvedOfferingDiscountSummary {
  const discountId = readOfferingActiveDiscountId(input.offeringData);
  const snap = discountId
    ? input.loaded.discountSnapshots.get(discountId)
    : undefined;
  const result = evaluateAuthoritativeDiscountForOffering({
    offeringData: input.offeringData,
    discountId,
    discountDocData: snap?.exists ? (snap.data() ?? null) : null,
    targetType: input.targetType,
    targetId: input.targetId,
    targetName: input.targetName,
    originalSubtotalInCentavos: input.originalSubtotalInCentavos,
    now: input.now,
  });

  if (!result.applied) {
    return {
      discountedSubtotalInCentavos: result.discountedSubtotalInCentavos,
      discountAmountInCentavos: 0,
      item: null,
      discountId: null,
    };
  }

  return {
    discountedSubtotalInCentavos: result.discountedSubtotalInCentavos,
    discountAmountInCentavos: result.discountAmountInCentavos,
    item: result.item,
    discountId: result.discountId,
  };
}

export type MultiProviderDiscountResolution<TRow> = {
  rows: TRow[];
  discountSnapshotsByProvider: Map<string, FirestoreBookingDiscountSnapshot>;
  appliedDiscountIds: string[];
  loadedDiscounts: LoadedBookingDiscounts;
};

export async function resolveMultiProviderPackageDiscounts(
  transaction: Transaction,
  firestore: Firestore,
  rows: readonly TrustedMultiProviderPackage[],
  now: Date,
  loadCappedTargetMirrors = true,
): Promise<MultiProviderDiscountResolution<TrustedMultiProviderPackage>> {
  const loaded = await loadBookingDiscountsInTransaction(transaction, firestore, {
    discountIds: rows.map((row) => readOfferingActiveDiscountId(row.packageData)),
    loadCappedTargetMirrors,
  });

  const appliedAt = Timestamp.fromDate(now);
  const discountSnapshotsByProvider = new Map<
    string,
    FirestoreBookingDiscountSnapshot
  >();
  const appliedDiscountIds: string[] = [];

  const updatedRows = rows.map((row) => {
    const originalCentavos = Math.round(row.resolved.basePrice * 100);
    const resolved = resolveOfferingDiscountFromLoaded({
      loaded,
      offeringData: row.packageData,
      targetType: "package",
      targetId: row.resolved.packageId,
      targetName: row.resolved.packageName,
      originalSubtotalInCentavos: originalCentavos,
      now,
    });

    if (!resolved.item || !resolved.discountId) {
      return row;
    }

    const snapshot = buildBookingDiscountSnapshot({
      items: [resolved.item],
      originalServiceSubtotalInCentavos: originalCentavos,
      discountedServiceSubtotalInCentavos: resolved.discountedSubtotalInCentavos,
      appliedAt,
    });
    if (snapshot) {
      discountSnapshotsByProvider.set(row.providerId, snapshot);
      appliedDiscountIds.push(resolved.discountId);
    }

    return {
      ...row,
      resolved: {
        ...row.resolved,
        basePrice: resolved.discountedSubtotalInCentavos / 100,
      },
    };
  });

  return {
    rows: updatedRows,
    discountSnapshotsByProvider,
    appliedDiscountIds,
    loadedDiscounts: loaded,
  };
}

export async function resolveMixedProviderDiscounts(
  transaction: Transaction,
  firestore: Firestore,
  rows: readonly TrustedMixedProviderRow[],
  now: Date,
  loadCappedTargetMirrors = true,
): Promise<MultiProviderDiscountResolution<TrustedMixedProviderRow>> {
  const loaded = await loadBookingDiscountsInTransaction(transaction, firestore, {
    discountIds: rows.map((row) =>
      row.kind === "catering_package"
        ? readOfferingActiveDiscountId(row.packageData)
        : readOfferingActiveDiscountId(row.service.serviceData),
    ),
    loadCappedTargetMirrors,
  });

  const appliedAt = Timestamp.fromDate(now);
  const discountSnapshotsByProvider = new Map<
    string,
    FirestoreBookingDiscountSnapshot
  >();
  const appliedDiscountIds: string[] = [];

  const updatedRows: TrustedMixedProviderRow[] = rows.map((row) => {
    if (row.kind === "catering_package") {
      const originalCentavos = Math.round(row.resolved.basePrice * 100);
      const resolved = resolveOfferingDiscountFromLoaded({
        loaded,
        offeringData: row.packageData,
        targetType: "package",
        targetId: row.resolved.packageId,
        targetName: row.resolved.packageName,
        originalSubtotalInCentavos: originalCentavos,
        now,
      });
      if (!resolved.item || !resolved.discountId) return row;

      const snapshot = buildBookingDiscountSnapshot({
        items: [resolved.item],
        originalServiceSubtotalInCentavos: originalCentavos,
        discountedServiceSubtotalInCentavos: resolved.discountedSubtotalInCentavos,
        appliedAt,
      });
      if (snapshot) {
        discountSnapshotsByProvider.set(row.providerId, snapshot);
        appliedDiscountIds.push(resolved.discountId);
      }

      return {
        ...row,
        resolved: {
          ...row.resolved,
          basePrice: resolved.discountedSubtotalInCentavos / 100,
        },
      };
    }

    const originalCentavos = row.service.priceInCentavos;
    const resolved = resolveOfferingDiscountFromLoaded({
      loaded,
      offeringData: row.service.serviceData,
      targetType: "addon",
      targetId: row.service.serviceId,
      targetName: row.service.name,
      originalSubtotalInCentavos: originalCentavos,
      now,
    });
    if (!resolved.item || !resolved.discountId) return row;

    const snapshot = buildBookingDiscountSnapshot({
      items: [resolved.item],
      originalServiceSubtotalInCentavos: originalCentavos,
      discountedServiceSubtotalInCentavos: resolved.discountedSubtotalInCentavos,
      appliedAt,
    });
    if (snapshot) {
      discountSnapshotsByProvider.set(row.providerId, snapshot);
      appliedDiscountIds.push(resolved.discountId);
    }

    return {
      ...row,
      service: {
        ...row.service,
        priceInCentavos: resolved.discountedSubtotalInCentavos,
      },
    };
  });

  return {
    rows: updatedRows,
    discountSnapshotsByProvider,
    appliedDiscountIds,
    loadedDiscounts: loaded,
  };
}
