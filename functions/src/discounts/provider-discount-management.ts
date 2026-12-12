import {
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {
  parseActiveOfferingDiscount,
  parseProviderDiscountStoredStatus,
  parseProviderDiscountType,
  PROVIDER_DISCOUNT_SCHEMA_VERSION,
  type ProviderDiscountStoredStatus,
  type ProviderDiscountTargetType,
} from "@feasta/shared-types/provider-discount";
import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {isApprovedProviderForOperations, USER_ROLES} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {
  assertFixedDiscountFitsOffering,
  buildActiveOfferingDiscountMirror,
  hasConflictingActiveOfferingDiscount,
  minimumOfferingSubtotalInCentavos,
  readTimestampDate,
  validateProviderDiscountPayload,
} from "./provider-discount-domain.js";

const COLLECTIONS = {
  users: "users",
  providers: "providers",
  packages: "packages",
  addons: "addons",
  providerDiscounts: "providerDiscounts",
} as const;

const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{4,160}$/u;

type AuthorizedDiscountProvider = {
  providerId: string;
  ownerId: string;
  providerData: DocumentData;
};

type ValidatedTargetDoc = {
  targetType: ProviderDiscountTargetType;
  targetId: string;
  name: string;
  ref: DocumentReference<DocumentData>;
  data: DocumentData;
};

function requireDiscountId(raw: unknown): string {
  if (typeof raw !== "string" || !DOC_ID_PATTERN.test(raw.trim())) {
    throw new HttpsError("invalid-argument", "Discount ID is invalid.");
  }
  return raw.trim();
}

async function authorizeOperationalProviderInTransaction(
  transaction: Transaction,
  firestore: Firestore,
  actorUid: string,
): Promise<AuthorizedDiscountProvider> {
  const userSnap = await transaction.get(
    firestore.collection(COLLECTIONS.users).doc(actorUid),
  );
  if (!userSnap.exists) {
    throw new HttpsError("failed-precondition", "Provider user account not found.");
  }
  const providerId = userSnap.data()?.providerId;
  if (typeof providerId !== "string" || !providerId.trim()) {
    throw new HttpsError("failed-precondition", "Provider profile not found.");
  }

  const providerSnap = await transaction.get(
    firestore.collection(COLLECTIONS.providers).doc(providerId.trim()),
  );
  if (!providerSnap.exists) {
    throw new HttpsError("failed-precondition", "Provider profile not found.");
  }
  const providerData = providerSnap.data() ?? {};
  if (providerData.ownerId !== actorUid) {
    throw new HttpsError("permission-denied", "You do not own this provider account.");
  }
  if (!isApprovedProviderForOperations(providerData)) {
    throw new HttpsError(
      "failed-precondition",
      "Your provider account must be approved and active to manage discounts.",
    );
  }
  return {
    providerId: providerSnap.id,
    ownerId: actorUid,
    providerData,
  };
}

function assertPublishedTargetEligible(input: {
  targetType: ProviderDiscountTargetType;
  targetId: string;
  providerId: string;
  snap: DocumentSnapshot<DocumentData>;
  discountType: "percentage" | "fixed_amount";
  discountAmountInCentavos: number | null;
  ignoreDiscountId: string | null;
  nowMs: number;
}): ValidatedTargetDoc {
  const {
    targetType,
    targetId,
    providerId,
    snap,
    discountType,
    discountAmountInCentavos,
    ignoreDiscountId,
    nowMs,
  } = input;

  if (!snap.exists) {
    throw new HttpsError(
      "not-found",
      targetType === "package"
        ? "One of the selected packages could not be found."
        : "One of the selected event services could not be found.",
    );
  }
  const data = snap.data() ?? {};
  if (data.providerId !== providerId) {
    throw new HttpsError(
      "permission-denied",
      "You can only apply discounts to your own offerings.",
    );
  }

  const name =
    typeof data.name === "string" && data.name.trim()
      ? data.name.trim()
      : targetId;

  const isPublished =
    targetType === "package"
      ? data.status === "published" &&
        data.isActive === true &&
        data.isPublished === true &&
        data.isDeleted !== true
      : data.status === "published" &&
        data.isActive === true &&
        data.isPublished === true &&
        data.isAvailable === true &&
        data.isDeleted !== true;

  if (!isPublished) {
    throw new HttpsError(
      "failed-precondition",
      `"${name}" must be published and active before adding a discount.`,
    );
  }

  const minSubtotal = minimumOfferingSubtotalInCentavos(targetType, data);
  if (minSubtotal === null) {
    throw new HttpsError(
      "invalid-argument",
      targetType === "addon"
        ? `"${name}" uses a non-fixed or custom-quote price and cannot receive a discount.`
        : `"${name}" does not have a valid price for a discount.`,
    );
  }

  if (discountType === "fixed_amount" && discountAmountInCentavos !== null) {
    assertFixedDiscountFitsOffering({
      targetName: name,
      minSubtotalInCentavos: minSubtotal,
      discountAmountInCentavos,
    });
  }

  const overlap = hasConflictingActiveOfferingDiscount(
    data,
    ignoreDiscountId,
    nowMs,
  );
  if (overlap.conflict) {
    throw new HttpsError(
      "failed-precondition",
      `"${name}" already has an active or scheduled promo ("${overlap.existingTitle ?? "Existing promo"}"). End or pause it first to avoid double-discounting.`,
      {
        reason: "offering_discount_overlap",
        conflictingTargetId: targetId,
        conflictingDiscountId: overlap.existingDiscountId,
      },
    );
  }

  return {targetType, targetId, name, ref: snap.ref, data};
}

export async function executeCreateProviderDiscount(
  firestore: Firestore,
  actorUid: string,
  rawInput: unknown,
  now: Date = new Date(),
): Promise<{discountId: string; status: ProviderDiscountStoredStatus}> {
  const input = validateProviderDiscountPayload(rawInput, now);
  const nowMs = now.getTime();

  return firestore.runTransaction(async (transaction) => {
    const provider = await authorizeOperationalProviderInTransaction(
      transaction,
      firestore,
      actorUid,
    );

    const packageRefs = input.targetPackageIds.map((id) =>
      firestore.collection(COLLECTIONS.packages).doc(id),
    );
    const addonRefs = input.targetAddonIds.map((id) =>
      firestore.collection(COLLECTIONS.addons).doc(id),
    );

    const [packageSnaps, addonSnaps] = await Promise.all([
      Promise.all(packageRefs.map((ref) => transaction.get(ref))),
      Promise.all(addonRefs.map((ref) => transaction.get(ref))),
    ]);

    const targets: ValidatedTargetDoc[] = [
      ...packageSnaps.map((snap, idx) =>
        assertPublishedTargetEligible({
          targetType: "package",
          targetId: input.targetPackageIds[idx],
          providerId: provider.providerId,
          snap,
          discountType: input.discountType,
          discountAmountInCentavos: input.discountAmountInCentavos,
          ignoreDiscountId: null,
          nowMs,
        }),
      ),
      ...addonSnaps.map((snap, idx) =>
        assertPublishedTargetEligible({
          targetType: "addon",
          targetId: input.targetAddonIds[idx],
          providerId: provider.providerId,
          snap,
          discountType: input.discountType,
          discountAmountInCentavos: input.discountAmountInCentavos,
          ignoreDiscountId: null,
          nowMs,
        }),
      ),
    ];

    const discountRef = firestore.collection(COLLECTIONS.providerDiscounts).doc();
    const mirror = buildActiveOfferingDiscountMirror({
      discountId: discountRef.id,
      title: input.title,
      discountType: input.discountType,
      discountPercentage: input.discountPercentage,
      discountAmountInCentavos: input.discountAmountInCentavos,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      maxBookings: input.maxBookings,
      usedBookings: 0,
    });

    transaction.set(discountRef, {
      schemaVersion: PROVIDER_DISCOUNT_SCHEMA_VERSION,
      providerId: provider.providerId,
      ownerId: provider.ownerId,
      title: input.title,
      discountType: input.discountType,
      discountPercentage: input.discountPercentage,
      discountAmountInCentavos: input.discountAmountInCentavos,
      startsAt: Timestamp.fromDate(input.startsAt),
      endsAt: Timestamp.fromDate(input.endsAt),
      status: "active",
      targetPackageIds: input.targetPackageIds,
      targetAddonIds: input.targetAddonIds,
      maxBookings: input.maxBookings,
      usedBookings: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      endedAt: null,
    });

    for (const target of targets) {
      transaction.update(target.ref, {
        activeDiscount: mirror,
      });
    }

    writeAuditLogInTransaction(transaction, {
      actorId: actorUid,
      actorRole: USER_ROLES.provider,
      action: "provider_discount.create",
      targetCollection: COLLECTIONS.providerDiscounts,
      targetId: discountRef.id,
      metadata: {
        providerId: provider.providerId,
        discountType: input.discountType,
        targetPackageCount: input.targetPackageIds.length,
        targetAddonCount: input.targetAddonIds.length,
        maxBookings: input.maxBookings,
      },
    });

    return {discountId: discountRef.id, status: "active"};
  });
}

export async function executeUpdateProviderDiscount(
  firestore: Firestore,
  actorUid: string,
  rawInput: unknown,
  now: Date = new Date(),
): Promise<{discountId: string; status: ProviderDiscountStoredStatus}> {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    throw new HttpsError("invalid-argument", "Discount details are required.");
  }
  const rawRecord = rawInput as Record<string, unknown>;
  const discountId = requireDiscountId(rawRecord.discountId);
  if (
    rawRecord.reactivate !== undefined &&
    typeof rawRecord.reactivate !== "boolean"
  ) {
    throw new HttpsError("invalid-argument", "Invalid reactivate flag.");
  }
  const reactivate = rawRecord.reactivate === true;
  const input = validateProviderDiscountPayload(rawInput, now, {
    allowDiscountIdField: true,
    allowReactivateField: true,
  });
  const nowMs = now.getTime();

  return firestore.runTransaction(async (transaction) => {
    const provider = await authorizeOperationalProviderInTransaction(
      transaction,
      firestore,
      actorUid,
    );
    const discountRef = firestore
      .collection(COLLECTIONS.providerDiscounts)
      .doc(discountId);
    const discountSnap = await transaction.get(discountRef);
    if (!discountSnap.exists) {
      throw new HttpsError("not-found", "Discount not found.");
    }
    const existing = discountSnap.data() ?? {};
    if (existing.providerId !== provider.providerId) {
      throw new HttpsError("permission-denied", "You do not own this discount.");
    }
    const existingStatus = parseProviderDiscountStoredStatus(existing.status);
    if (!existingStatus) {
      throw new HttpsError("failed-precondition", "Discount status is invalid.");
    }
    if (existingStatus === "ended" && !reactivate) {
      throw new HttpsError(
        "failed-precondition",
        "Ended discounts must be reactivated when saving changes.",
      );
    }

    const usedBookings =
      typeof existing.usedBookings === "number" &&
      Number.isSafeInteger(existing.usedBookings) &&
      existing.usedBookings >= 0
        ? existing.usedBookings
        : 0;
    if (reactivate && input.maxBookings !== null && input.maxBookings <= usedBookings) {
      throw new HttpsError(
        "invalid-argument",
        `Maximum bookings must be greater than the ${usedBookings} booking(s) already using this promo, or left blank for unlimited, to activate it again.`,
      );
    }
    if (input.maxBookings !== null && input.maxBookings < usedBookings) {
      throw new HttpsError(
        "invalid-argument",
        `Maximum bookings cannot be less than the ${usedBookings} booking(s) already using this promo.`,
      );
    }

    const oldPkgIds = Array.isArray(existing.targetPackageIds)
      ? existing.targetPackageIds.filter((id): id is string => typeof id === "string")
      : [];
    const oldAddonIds = Array.isArray(existing.targetAddonIds)
      ? existing.targetAddonIds.filter((id): id is string => typeof id === "string")
      : [];

    const allPkgIds = [...new Set([...oldPkgIds, ...input.targetPackageIds])];
    const allAddonIds = [...new Set([...oldAddonIds, ...input.targetAddonIds])];

    const [pkgSnaps, addonSnaps] = await Promise.all([
      Promise.all(
        allPkgIds.map((id) =>
          transaction.get(firestore.collection(COLLECTIONS.packages).doc(id)),
        ),
      ),
      Promise.all(
        allAddonIds.map((id) =>
          transaction.get(firestore.collection(COLLECTIONS.addons).doc(id)),
        ),
      ),
    ]);

    const pkgSnapMap = new Map(allPkgIds.map((id, idx) => [id, pkgSnaps[idx]]));
    const addonSnapMap = new Map(
      allAddonIds.map((id, idx) => [id, addonSnaps[idx]]),
    );

    const validatedTargets: ValidatedTargetDoc[] = [
      ...input.targetPackageIds.map((id) =>
        assertPublishedTargetEligible({
          targetType: "package",
          targetId: id,
          providerId: provider.providerId,
          snap: pkgSnapMap.get(id)!,
          discountType: input.discountType,
          discountAmountInCentavos: input.discountAmountInCentavos,
          ignoreDiscountId: discountId,
          nowMs,
        }),
      ),
      ...input.targetAddonIds.map((id) =>
        assertPublishedTargetEligible({
          targetType: "addon",
          targetId: id,
          providerId: provider.providerId,
          snap: addonSnapMap.get(id)!,
          discountType: input.discountType,
          discountAmountInCentavos: input.discountAmountInCentavos,
          ignoreDiscountId: discountId,
          nowMs,
        }),
      ),
    ];

    const nextStatus: ProviderDiscountStoredStatus = reactivate
      ? "active"
      : existingStatus;

    const shouldMirror =
      nextStatus === "active" &&
      (input.maxBookings === null || usedBookings < input.maxBookings);

    const mirror = shouldMirror
      ? buildActiveOfferingDiscountMirror({
          discountId,
          title: input.title,
          discountType: input.discountType,
          discountPercentage: input.discountPercentage,
          discountAmountInCentavos: input.discountAmountInCentavos,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          maxBookings: input.maxBookings,
          usedBookings,
        })
      : null;

    transaction.update(discountRef, {
      title: input.title,
      discountType: input.discountType,
      discountPercentage: input.discountPercentage,
      discountAmountInCentavos: input.discountAmountInCentavos,
      startsAt: Timestamp.fromDate(input.startsAt),
      endsAt: Timestamp.fromDate(input.endsAt),
      targetPackageIds: input.targetPackageIds,
      targetAddonIds: input.targetAddonIds,
      maxBookings: input.maxBookings,
      ...(reactivate ? {status: "active", endedAt: null} : {}),
      updatedAt: serverTimestamp(),
    });

    // Clear removed targets if they still point to this discount.
    const nextPkgSet = new Set(input.targetPackageIds);
    for (const oldId of oldPkgIds) {
      if (nextPkgSet.has(oldId)) continue;
      const snap = pkgSnapMap.get(oldId);
      if (snap?.exists) {
        const current = parseActiveOfferingDiscount(snap.data()?.activeDiscount);
        if (current?.discountId === discountId) {
          transaction.update(snap.ref, {activeDiscount: null});
        }
      }
    }

    const nextAddonSet = new Set(input.targetAddonIds);
    for (const oldId of oldAddonIds) {
      if (nextAddonSet.has(oldId)) continue;
      const snap = addonSnapMap.get(oldId);
      if (snap?.exists) {
        const current = parseActiveOfferingDiscount(snap.data()?.activeDiscount);
        if (current?.discountId === discountId) {
          transaction.update(snap.ref, {activeDiscount: null});
        }
      }
    }

    // Update current targets (or clear if paused/exhausted).
    for (const target of validatedTargets) {
      if (mirror) {
        transaction.update(target.ref, {activeDiscount: mirror});
      } else {
        const current = parseActiveOfferingDiscount(target.data.activeDiscount);
        if (current?.discountId === discountId) {
          transaction.update(target.ref, {activeDiscount: null});
        }
      }
    }

    writeAuditLogInTransaction(transaction, {
      actorId: actorUid,
      actorRole: USER_ROLES.provider,
      action: reactivate ? "provider_discount.reactivate" : "provider_discount.update",
      targetCollection: COLLECTIONS.providerDiscounts,
      targetId: discountId,
      metadata: {
        providerId: provider.providerId,
        discountType: input.discountType,
        targetPackageCount: input.targetPackageIds.length,
        targetAddonCount: input.targetAddonIds.length,
        maxBookings: input.maxBookings,
        ...(reactivate ? {previousStatus: existingStatus, viaUpdate: true} : {}),
      },
    });

    return {discountId, status: nextStatus};
  });
}

export async function executeSetProviderDiscountStatus(
  firestore: Firestore,
  actorUid: string,
  rawInput: unknown,
  now: Date = new Date(),
): Promise<{discountId: string; status: ProviderDiscountStoredStatus}> {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    throw new HttpsError("invalid-argument", "Invalid discount status request.");
  }
  const data = rawInput as Record<string, unknown>;
  const discountId = requireDiscountId(data.discountId);
  const action = data.action;
  if (
    action !== "pause" &&
    action !== "resume" &&
    action !== "end" &&
    action !== "reactivate"
  ) {
    throw new HttpsError("invalid-argument", "Unsupported discount status action.");
  }
  const nowMs = now.getTime();

  return firestore.runTransaction(async (transaction) => {
    const provider = await authorizeOperationalProviderInTransaction(
      transaction,
      firestore,
      actorUid,
    );
    const discountRef = firestore
      .collection(COLLECTIONS.providerDiscounts)
      .doc(discountId);
    const discountSnap = await transaction.get(discountRef);
    if (!discountSnap.exists) {
      throw new HttpsError("not-found", "Discount not found.");
    }
    const existing = discountSnap.data() ?? {};
    if (existing.providerId !== provider.providerId) {
      throw new HttpsError("permission-denied", "You do not own this discount.");
    }
    const existingStatus = parseProviderDiscountStoredStatus(existing.status);
    if (!existingStatus) {
      throw new HttpsError("failed-precondition", "Discount status is invalid.");
    }

    const pkgIds = Array.isArray(existing.targetPackageIds)
      ? existing.targetPackageIds.filter((id): id is string => typeof id === "string")
      : [];
    const addonIds = Array.isArray(existing.targetAddonIds)
      ? existing.targetAddonIds.filter((id): id is string => typeof id === "string")
      : [];

    const [pkgSnaps, addonSnaps] = await Promise.all([
      Promise.all(
        pkgIds.map((id) =>
          transaction.get(firestore.collection(COLLECTIONS.packages).doc(id)),
        ),
      ),
      Promise.all(
        addonIds.map((id) =>
          transaction.get(firestore.collection(COLLECTIONS.addons).doc(id)),
        ),
      ),
    ]);

    if (action === "pause" || action === "end") {
      if (existingStatus === "ended") {
        return {discountId, status: "ended"};
      }
      const nextStatus: ProviderDiscountStoredStatus =
        action === "end" ? "ended" : "paused";

      transaction.update(discountRef, {
        status: nextStatus,
        updatedAt: serverTimestamp(),
        ...(action === "end" ? {endedAt: Timestamp.fromDate(now)} : {}),
      });

      for (const snap of [...pkgSnaps, ...addonSnaps]) {
        if (!snap.exists) continue;
        const current = parseActiveOfferingDiscount(snap.data()?.activeDiscount);
        if (current?.discountId === discountId) {
          transaction.update(snap.ref, {activeDiscount: null});
        }
      }

      writeAuditLogInTransaction(transaction, {
        actorId: actorUid,
        actorRole: USER_ROLES.provider,
        action: `provider_discount.${action}`,
        targetCollection: COLLECTIONS.providerDiscounts,
        targetId: discountId,
        metadata: {providerId: provider.providerId},
      });

      return {discountId, status: nextStatus};
    }

    // Resume or Reactivate action
    const isReactivate = action === "reactivate";
    if (isReactivate) {
      if (existingStatus !== "ended") {
        throw new HttpsError(
          "failed-precondition",
          existingStatus === "paused"
            ? "Paused discounts should be resumed instead."
            : "This discount is already active.",
        );
      }
    } else if (existingStatus !== "paused") {
      throw new HttpsError(
        "failed-precondition",
        existingStatus === "ended"
          ? "Ended discounts must be reactivated instead of resumed."
          : "This discount is already active.",
      );
    }

    const startsAt = readTimestampDate(existing.startsAt);
    const endsAt = readTimestampDate(existing.endsAt);
    const discountType = parseProviderDiscountType(existing.discountType);
    const title = typeof existing.title === "string" ? existing.title.trim() : "";
    if (!startsAt || !endsAt || !discountType || !title) {
      throw new HttpsError("failed-precondition", "Discount record is incomplete.");
    }
    if (endsAt.getTime() <= nowMs) {
      throw new HttpsError(
        "failed-precondition",
        isReactivate
          ? "This discount has already expired. Update the end date to make it active again."
          : "This discount has already expired. Update the end date or create a new promo.",
      );
    }

    const maxBookings =
      typeof existing.maxBookings === "number" &&
      Number.isSafeInteger(existing.maxBookings) &&
      existing.maxBookings >= 1
        ? existing.maxBookings
        : null;
    const usedBookings =
      typeof existing.usedBookings === "number" &&
      Number.isSafeInteger(existing.usedBookings) &&
      existing.usedBookings >= 0
        ? existing.usedBookings
        : 0;
    if (maxBookings !== null && usedBookings >= maxBookings) {
      throw new HttpsError(
        "failed-precondition",
        isReactivate
          ? "This discount has already reached its maximum bookings limit. Increase the booking limit to make it active again."
          : "This discount has already reached its maximum bookings limit.",
      );
    }

    const discountPercentage =
      discountType === "percentage" &&
      typeof existing.discountPercentage === "number"
        ? existing.discountPercentage
        : null;
    const discountAmountInCentavos =
      discountType === "fixed_amount" &&
      typeof existing.discountAmountInCentavos === "number"
        ? existing.discountAmountInCentavos
        : null;

    const mirror = buildActiveOfferingDiscountMirror({
      discountId,
      title,
      discountType,
      discountPercentage,
      discountAmountInCentavos,
      startsAt,
      endsAt,
      maxBookings,
      usedBookings,
    });

    const targetsToMirror: DocumentReference<DocumentData>[] = [];
    const validateActivationSnap = (
      targetType: ProviderDiscountTargetType,
      targetId: string,
      snap: DocumentSnapshot<DocumentData>,
    ) => {
      if (!snap.exists) return;
      const targetData = snap.data() ?? {};
      const published =
        targetType === "package"
          ? targetData.status === "published" &&
            targetData.isActive === true &&
            targetData.isPublished === true &&
            targetData.isDeleted !== true
          : targetData.status === "published" &&
            targetData.isActive === true &&
            targetData.isPublished === true &&
            targetData.isAvailable === true &&
            targetData.isDeleted !== true;
      if (!published) return;

      const name =
        typeof targetData.name === "string" && targetData.name.trim()
          ? targetData.name.trim()
          : targetId;

      const minSubtotal = minimumOfferingSubtotalInCentavos(targetType, targetData);
      if (minSubtotal === null) return;
      if (discountType === "fixed_amount" && discountAmountInCentavos !== null) {
        assertFixedDiscountFitsOffering({
          targetName: name,
          minSubtotalInCentavos: minSubtotal,
          discountAmountInCentavos,
        });
      }

      const overlap = hasConflictingActiveOfferingDiscount(
        targetData,
        discountId,
        nowMs,
      );
      if (overlap.conflict) {
        throw new HttpsError(
          "failed-precondition",
          isReactivate
            ? `Cannot reactivate because "${name}" now belongs to another promo ("${overlap.existingTitle ?? "Existing promo"}"). Update this promo's offerings or end the other promo first.`
            : `Cannot resume because "${name}" now belongs to another promo ("${overlap.existingTitle ?? "Existing promo"}"). Edit this promo's targets first.`,
          {
            reason: "offering_discount_overlap",
            conflictingTargetId: targetId,
            conflictingDiscountId: overlap.existingDiscountId,
          },
        );
      }
      targetsToMirror.push(snap.ref);
    };

    pkgSnaps.forEach((snap, idx) =>
      validateActivationSnap("package", pkgIds[idx], snap),
    );
    addonSnaps.forEach((snap, idx) =>
      validateActivationSnap("addon", addonIds[idx], snap),
    );

    if (targetsToMirror.length === 0) {
      throw new HttpsError(
        "failed-precondition",
        "None of this discount's assigned offerings are currently published.",
      );
    }

    transaction.update(discountRef, {
      status: "active",
      ...(isReactivate ? {endedAt: null} : {}),
      updatedAt: serverTimestamp(),
    });
    for (const ref of targetsToMirror) {
      transaction.update(ref, {activeDiscount: mirror});
    }

    writeAuditLogInTransaction(transaction, {
      actorId: actorUid,
      actorRole: USER_ROLES.provider,
      action: isReactivate
        ? "provider_discount.reactivate"
        : "provider_discount.resume",
      targetCollection: COLLECTIONS.providerDiscounts,
      targetId: discountId,
      metadata: {providerId: provider.providerId},
    });

    return {discountId, status: "active"};
  });
}

export async function executeDeleteProviderDiscount(
  firestore: Firestore,
  actorUid: string,
  rawInput: unknown,
  now: Date = new Date(),
): Promise<{discountId: string; deleted: true}> {
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    throw new HttpsError("invalid-argument", "Discount ID is required.");
  }
  const discountId = requireDiscountId((rawInput as Record<string, unknown>).discountId);

  return firestore.runTransaction(async (transaction) => {
    const provider = await authorizeOperationalProviderInTransaction(
      transaction,
      firestore,
      actorUid,
    );
    const discountRef = firestore
      .collection(COLLECTIONS.providerDiscounts)
      .doc(discountId);
    const discountSnap = await transaction.get(discountRef);
    if (!discountSnap.exists) {
      throw new HttpsError("not-found", "Discount not found.");
    }
    const existing = discountSnap.data() ?? {};
    if (existing.providerId !== provider.providerId) {
      throw new HttpsError("permission-denied", "You do not own this discount.");
    }
    const existingStatus = parseProviderDiscountStoredStatus(existing.status);
    const endsAt = readTimestampDate(existing.endsAt);
    const isEndedOrExpired =
      existingStatus === "ended" ||
      (endsAt !== null && endsAt.getTime() <= now.getTime());

    const usedBookings =
      typeof existing.usedBookings === "number" &&
      Number.isSafeInteger(existing.usedBookings)
        ? existing.usedBookings
        : 0;
    if (usedBookings > 0 && !isEndedOrExpired) {
      throw new HttpsError(
        "failed-precondition",
        "Active or paused discounts already used by bookings cannot be deleted. End the promo first, then delete it if you no longer need it.",
      );
    }

    const pkgIds = Array.isArray(existing.targetPackageIds)
      ? existing.targetPackageIds.filter((id): id is string => typeof id === "string")
      : [];
    const addonIds = Array.isArray(existing.targetAddonIds)
      ? existing.targetAddonIds.filter((id): id is string => typeof id === "string")
      : [];

    const [pkgSnaps, addonSnaps] = await Promise.all([
      Promise.all(
        pkgIds.map((id) =>
          transaction.get(firestore.collection(COLLECTIONS.packages).doc(id)),
        ),
      ),
      Promise.all(
        addonIds.map((id) =>
          transaction.get(firestore.collection(COLLECTIONS.addons).doc(id)),
        ),
      ),
    ]);

    for (const snap of [...pkgSnaps, ...addonSnaps]) {
      if (!snap.exists) continue;
      const current = parseActiveOfferingDiscount(snap.data()?.activeDiscount);
      if (current?.discountId === discountId) {
        transaction.update(snap.ref, {activeDiscount: null});
      }
    }

    transaction.delete(discountRef);

    writeAuditLogInTransaction(transaction, {
      actorId: actorUid,
      actorRole: USER_ROLES.provider,
      action: "provider_discount.delete",
      targetCollection: COLLECTIONS.providerDiscounts,
      targetId: discountId,
      metadata: {
        providerId: provider.providerId,
        previousStatus: existingStatus,
        usedBookings,
      },
    });

    return {discountId, deleted: true};
  });
}

/**
 * Helper called when archiving or deleting a package or event service so the
 * detached item is removed from its linked promo and stops holding a stale mirror.
 */
export async function readOfferingDiscountForDetach(
  transaction: Transaction,
  firestore: Firestore,
  offeringData: Readonly<Record<string, unknown>>,
): Promise<DocumentSnapshot<DocumentData> | null> {
  const mirror = parseActiveOfferingDiscount(offeringData.activeDiscount);
  if (!mirror) return null;
  return transaction.get(
    firestore.collection(COLLECTIONS.providerDiscounts).doc(mirror.discountId),
  );
}

export function applyOfferingDiscountDetachInTransaction(
  transaction: Transaction,
  input: {
    discountSnap: DocumentSnapshot<DocumentData> | null;
    targetType: ProviderDiscountTargetType;
    targetId: string;
  },
): void {
  const {discountSnap, targetType, targetId} = input;
  if (!discountSnap || !discountSnap.exists) return;
  const data = discountSnap.data() ?? {};
  const field =
    targetType === "package" ? "targetPackageIds" : "targetAddonIds";
  const currentIds = Array.isArray(data[field])
    ? data[field].filter((id): id is string => typeof id === "string")
    : [];
  const nextIds = currentIds.filter((id) => id !== targetId);
  if (nextIds.length !== currentIds.length) {
    transaction.update(discountSnap.ref, {
      [field]: nextIds,
      updatedAt: serverTimestamp(),
    });
  }
}

export const createProviderDiscount = onCall(
  {...appCheckCallableOptions, timeoutSeconds: 30},
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "discounts.createProviderDiscount",
      limit: 30,
      windowSeconds: 60 * 60,
    });
    return executeCreateProviderDiscount(db, actor.uid, request.data);
  },
);

export const updateProviderDiscount = onCall(
  {...appCheckCallableOptions, timeoutSeconds: 30},
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "discounts.updateProviderDiscount",
      limit: 40,
      windowSeconds: 60 * 60,
    });
    return executeUpdateProviderDiscount(db, actor.uid, request.data);
  },
);

export const setProviderDiscountStatus = onCall(
  {...appCheckCallableOptions, timeoutSeconds: 30},
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "discounts.setProviderDiscountStatus",
      limit: 40,
      windowSeconds: 60 * 60,
    });
    return executeSetProviderDiscountStatus(db, actor.uid, request.data);
  },
);

export const deleteProviderDiscount = onCall(
  {...appCheckCallableOptions, timeoutSeconds: 30},
  async (request) => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "discounts.deleteProviderDiscount",
      limit: 30,
      windowSeconds: 60 * 60,
    });
    return executeDeleteProviderDiscount(db, actor.uid, request.data);
  },
);
