import {Timestamp} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";
import {
  computeOfferingDiscountCentavos,
  MAX_DISCOUNT_BOOKINGS_CAP,
  MAX_DISCOUNT_PERCENTAGE,
  MAX_DISCOUNT_TARGETS_PER_PROMO,
  MAX_DISCOUNT_TITLE_LENGTH,
  MAX_FIXED_DISCOUNT_CENTAVOS,
  MIN_DISCOUNT_PERCENTAGE,
  MIN_DISCOUNT_TITLE_LENGTH,
  MIN_DISCOUNTED_SUBTOTAL_CENTAVOS,
  MIN_FIXED_DISCOUNT_CENTAVOS,
  parseActiveOfferingDiscount,
  parseProviderDiscountStoredStatus,
  parseProviderDiscountType,
  PROVIDER_DISCOUNT_SCHEMA_VERSION,
  type BookingDiscountSnapshotItem,
  type ProviderDiscountTargetType,
  type ProviderDiscountType,
} from "@feasta/shared-types/provider-discount";
import {CATERING_PACKAGE_SERVICE_TIERS} from "../packages/package-domain.js";

const DOC_ID_PATTERN = /^[A-Za-z0-9_-]{4,160}$/u;

export type ValidatedProviderDiscountInput = {
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number | null;
  startsAt: Date;
  endsAt: Date;
  maxBookings: number | null;
  targetPackageIds: string[];
  targetAddonIds: string[];
};

export type FirestoreActiveDiscountMirror = {
  schemaVersion: 1;
  discountId: string;
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number | null;
  startsAt: Timestamp;
  endsAt: Timestamp;
  maxBookings: number | null;
  usedBookings: number;
};

export type FirestoreBookingDiscountSnapshot = {
  schemaVersion: 1;
  appliedAt: Timestamp;
  originalServiceSubtotalInCentavos: number;
  totalDiscountInCentavos: number;
  discountedServiceSubtotalInCentavos: number;
  items: BookingDiscountSnapshotItem[];
  reservedDiscountIds: string[];
  reservationState: "reserved";
  releasedAt: null;
  releaseReason: null;
};

export function readTimestampDate(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : null;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toMillis === "function") {
      try {
        const ms = Number((obj.toMillis as () => number)());
        return Number.isFinite(ms) ? new Date(ms) : null;
      } catch {
        return null;
      }
    }
    const sec =
      typeof obj.seconds === "number"
        ? obj.seconds
        : typeof obj._seconds === "number"
          ? obj._seconds
          : null;
    if (sec !== null && Number.isFinite(sec)) {
      const ns =
        typeof obj.nanoseconds === "number"
          ? obj.nanoseconds
          : typeof obj._nanoseconds === "number"
            ? obj._nanoseconds
            : 0;
      return new Date(sec * 1000 + Math.floor(ns / 1_000_000));
    }
  }
  return null;
}

function parseUniqueTargetIds(value: unknown, fieldName: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) {
    throw new HttpsError("invalid-argument", `${fieldName} must be an array.`);
  }
  const seen = new Set<string>();
  const ids: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !DOC_ID_PATTERN.test(item.trim())) {
      throw new HttpsError("invalid-argument", `${fieldName} contains an invalid ID.`);
    }
    const id = item.trim();
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function validateProviderDiscountPayload(
  raw: unknown,
  now: Date,
  options?: {allowDiscountIdField?: boolean; allowReactivateField?: boolean},
): ValidatedProviderDiscountInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new HttpsError("invalid-argument", "Discount details are required.");
  }
  const data = raw as Record<string, unknown>;
  const allowed = new Set<string>([
    "title",
    "discountType",
    "discountPercentage",
    "discountAmountInCentavos",
    "startsAt",
    "endsAt",
    "maxBookings",
    "targetPackageIds",
    "targetAddonIds",
    ...(options?.allowDiscountIdField ? ["discountId"] : []),
    ...(options?.allowReactivateField ? ["reactivate"] : []),
  ]);
  for (const key of Object.keys(data)) {
    if (!allowed.has(key)) {
      throw new HttpsError("invalid-argument", `Unsupported discount field: ${key}.`);
    }
  }

  const title = typeof data.title === "string" ? data.title.trim() : "";
  if (
    title.length < MIN_DISCOUNT_TITLE_LENGTH ||
    title.length > MAX_DISCOUNT_TITLE_LENGTH
  ) {
    throw new HttpsError(
      "invalid-argument",
      `Promo name must be between ${MIN_DISCOUNT_TITLE_LENGTH} and ${MAX_DISCOUNT_TITLE_LENGTH} characters.`,
    );
  }

  const discountType = parseProviderDiscountType(data.discountType);
  if (!discountType) {
    throw new HttpsError(
      "invalid-argument",
      "Choose either a percentage or fixed peso discount.",
    );
  }

  let discountPercentage: number | null = null;
  let discountAmountInCentavos: number | null = null;
  if (discountType === "percentage") {
    if (
      typeof data.discountPercentage !== "number" ||
      !Number.isSafeInteger(data.discountPercentage) ||
      data.discountPercentage < MIN_DISCOUNT_PERCENTAGE ||
      data.discountPercentage > MAX_DISCOUNT_PERCENTAGE
    ) {
      throw new HttpsError(
        "invalid-argument",
        `Percentage discount must be a whole number between ${MIN_DISCOUNT_PERCENTAGE}% and ${MAX_DISCOUNT_PERCENTAGE}%.`,
      );
    }
    discountPercentage = data.discountPercentage;
  } else {
    if (
      typeof data.discountAmountInCentavos !== "number" ||
      !Number.isSafeInteger(data.discountAmountInCentavos) ||
      data.discountAmountInCentavos < MIN_FIXED_DISCOUNT_CENTAVOS ||
      data.discountAmountInCentavos > MAX_FIXED_DISCOUNT_CENTAVOS
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Fixed discount must be at least ₱1.00.",
      );
    }
    discountAmountInCentavos = data.discountAmountInCentavos;
  }

  const startsAt = readTimestampDate(data.startsAt);
  const endsAt = readTimestampDate(data.endsAt);
  if (!startsAt || !endsAt) {
    throw new HttpsError(
      "invalid-argument",
      "Enter valid start and end dates for this discount.",
    );
  }
  if (endsAt.getTime() <= startsAt.getTime()) {
    throw new HttpsError(
      "invalid-argument",
      "End date and time must be later than the start date and time.",
    );
  }
  if (endsAt.getTime() <= now.getTime()) {
    throw new HttpsError(
      "invalid-argument",
      "End date and time must be in the future.",
    );
  }

  let maxBookings: number | null = null;
  if (data.maxBookings !== undefined && data.maxBookings !== null && data.maxBookings !== "") {
    if (
      typeof data.maxBookings !== "number" ||
      !Number.isSafeInteger(data.maxBookings) ||
      data.maxBookings < 1 ||
      data.maxBookings > MAX_DISCOUNT_BOOKINGS_CAP
    ) {
      throw new HttpsError(
        "invalid-argument",
        `Maximum bookings must be a whole number from 1 to ${MAX_DISCOUNT_BOOKINGS_CAP}, or left blank for unlimited.`,
      );
    }
    maxBookings = data.maxBookings;
  }

  const targetPackageIds = parseUniqueTargetIds(
    data.targetPackageIds,
    "targetPackageIds",
  );
  const targetAddonIds = parseUniqueTargetIds(
    data.targetAddonIds,
    "targetAddonIds",
  );
  const totalTargets = targetPackageIds.length + targetAddonIds.length;
  if (totalTargets < 1) {
    throw new HttpsError(
      "invalid-argument",
      "Select at least one published package or event service for this discount.",
    );
  }
  if (totalTargets > MAX_DISCOUNT_TARGETS_PER_PROMO) {
    throw new HttpsError(
      "invalid-argument",
      `A single discount can apply to at most ${MAX_DISCOUNT_TARGETS_PER_PROMO} offerings.`,
    );
  }

  return {
    title,
    discountType,
    discountPercentage,
    discountAmountInCentavos,
    startsAt,
    endsAt,
    maxBookings,
    targetPackageIds,
    targetAddonIds,
  };
}

/**
 * Computes the lowest valid booking subtotal (in integer centavos) for a
 * package or addon so fixed peso discounts cannot make an item ₱0 or negative.
 */
export function minimumOfferingSubtotalInCentavos(
  targetType: ProviderDiscountTargetType,
  data: Readonly<Record<string, unknown>>,
): number | null {
  if (targetType === "addon") {
    if (data.pricingType !== "fixed") return null;
    const price = data.price;
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
      return null;
    }
    const cents = Math.round(price * 100);
    return Number.isSafeInteger(cents) && cents > 0 ? cents : null;
  }

  const prices: number[] = [];
  const options = data.serviceOptions;
  if (options && typeof options === "object" && !Array.isArray(options)) {
    const map = options as Record<string, unknown>;
    for (const tier of CATERING_PACKAGE_SERVICE_TIERS) {
      const opt = map[tier];
      if (opt && typeof opt === "object" && !Array.isArray(opt)) {
        const p = (opt as Record<string, unknown>).price;
        if (typeof p === "number" && Number.isFinite(p) && p > 0) {
          prices.push(p);
        }
      }
    }
  }
  if (prices.length === 0) {
    const fallback = data.price;
    if (typeof fallback === "number" && Number.isFinite(fallback) && fallback > 0) {
      prices.push(fallback);
    }
  }
  if (prices.length === 0) return null;

  const minUnitPrice = Math.min(...prices);
  const unitCents = Math.round(minUnitPrice * 100);
  if (!Number.isSafeInteger(unitCents) || unitCents <= 0) return null;

  if (data.pricingModel === "per_pax") {
    const minGuests =
      typeof data.minimumGuests === "number" &&
      Number.isSafeInteger(data.minimumGuests) &&
      data.minimumGuests >= 1
        ? data.minimumGuests
        : 1;
    const total = unitCents * minGuests;
    return Number.isSafeInteger(total) && total > 0 ? total : null;
  }

  return unitCents;
}

export function assertFixedDiscountFitsOffering(input: {
  targetName: string;
  minSubtotalInCentavos: number;
  discountAmountInCentavos: number;
}): void {
  if (
    input.minSubtotalInCentavos - input.discountAmountInCentavos <
    MIN_DISCOUNTED_SUBTOTAL_CENTAVOS
  ) {
    const maxPeso = ((input.minSubtotalInCentavos - MIN_DISCOUNTED_SUBTOTAL_CENTAVOS) / 100)
      .toFixed(2);
    throw new HttpsError(
      "invalid-argument",
      `Fixed discount is too high for "${input.targetName}". Maximum allowed discount for its minimum subtotal is ₱${maxPeso}.`,
      {reason: "discount_exceeds_offering_price"},
    );
  }
}

export function buildActiveOfferingDiscountMirror(input: {
  discountId: string;
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number | null;
  startsAt: Date;
  endsAt: Date;
  maxBookings: number | null;
  usedBookings: number;
}): FirestoreActiveDiscountMirror {
  return {
    schemaVersion: PROVIDER_DISCOUNT_SCHEMA_VERSION,
    discountId: input.discountId,
    title: input.title,
    discountType: input.discountType,
    discountPercentage: input.discountPercentage,
    discountAmountInCentavos: input.discountAmountInCentavos,
    startsAt: Timestamp.fromDate(input.startsAt),
    endsAt: Timestamp.fromDate(input.endsAt),
    maxBookings: input.maxBookings,
    usedBookings: input.usedBookings,
  };
}

/**
 * Returns true if the offering already holds a live or scheduled discount
 * belonging to a different promo ID. Expired or limit-reached mirrors do not
 * block creating a new promo.
 */
export function hasConflictingActiveOfferingDiscount(
  offeringData: Readonly<Record<string, unknown>>,
  ignoreDiscountId: string | null,
  nowMs: number,
): {conflict: boolean; existingDiscountId: string | null; existingTitle: string | null} {
  const active = parseActiveOfferingDiscount(offeringData.activeDiscount);
  if (!active) {
    return {conflict: false, existingDiscountId: null, existingTitle: null};
  }
  if (ignoreDiscountId && active.discountId === ignoreDiscountId) {
    return {conflict: false, existingDiscountId: null, existingTitle: null};
  }
  const endsMs = Date.parse(active.endsAt);
  if (!Number.isFinite(endsMs) || endsMs < nowMs) {
    return {conflict: false, existingDiscountId: null, existingTitle: null};
  }
  if (active.maxBookings !== null && active.usedBookings >= active.maxBookings) {
    return {conflict: false, existingDiscountId: null, existingTitle: null};
  }
  return {
    conflict: true,
    existingDiscountId: active.discountId,
    existingTitle: active.title,
  };
}

export function readOfferingActiveDiscountId(
  offeringData: Readonly<Record<string, unknown>> | null | undefined,
): string | null {
  if (!offeringData) return null;
  const parsed = parseActiveOfferingDiscount(offeringData.activeDiscount);
  return parsed?.discountId ?? null;
}

export type AuthoritativeOfferingDiscountResult =
  | {
      applied: false;
      originalSubtotalInCentavos: number;
      discountAmountInCentavos: 0;
      discountedSubtotalInCentavos: number;
    }
  | {
      applied: true;
      originalSubtotalInCentavos: number;
      discountAmountInCentavos: number;
      discountedSubtotalInCentavos: number;
      discountId: string;
      maxBookings: number | null;
      usedBookings: number;
      item: BookingDiscountSnapshotItem;
    };

/**
 * Server-authoritative discount verification during booking submission /
 * disclosure calculation. Uses only freshly read `providerDiscounts/{id}`
 * records and the server clock `now`.
 */
export function evaluateAuthoritativeDiscountForOffering(input: {
  offeringData: Readonly<Record<string, unknown>>;
  discountId: string | null;
  discountDocData: Readonly<Record<string, unknown>> | null;
  targetType: ProviderDiscountTargetType;
  targetId: string;
  targetName: string;
  originalSubtotalInCentavos: number;
  now: Date;
}): AuthoritativeOfferingDiscountResult {
  const {
    offeringData,
    discountId,
    discountDocData,
    targetType,
    targetId,
    targetName,
    originalSubtotalInCentavos,
    now,
  } = input;

  const noDiscount: AuthoritativeOfferingDiscountResult = {
    applied: false,
    originalSubtotalInCentavos,
    discountAmountInCentavos: 0,
    discountedSubtotalInCentavos: originalSubtotalInCentavos,
  };

  if (
    !discountId ||
    !discountDocData ||
    !Number.isSafeInteger(originalSubtotalInCentavos) ||
    originalSubtotalInCentavos <= MIN_DISCOUNTED_SUBTOTAL_CENTAVOS
  ) {
    return noDiscount;
  }

  const offeringProviderId =
    typeof offeringData.providerId === "string" ? offeringData.providerId : "";
  if (
    !offeringProviderId ||
    discountDocData.providerId !== offeringProviderId
  ) {
    return noDiscount;
  }

  const status = parseProviderDiscountStoredStatus(discountDocData.status);
  if (status !== "active") return noDiscount;

  const startsAt = readTimestampDate(discountDocData.startsAt);
  const endsAt = readTimestampDate(discountDocData.endsAt);
  const nowMs = now.getTime();
  if (
    !startsAt ||
    !endsAt ||
    nowMs < startsAt.getTime() ||
    nowMs > endsAt.getTime()
  ) {
    return noDiscount;
  }

  const targetIds =
    targetType === "package"
      ? discountDocData.targetPackageIds
      : discountDocData.targetAddonIds;
  if (!Array.isArray(targetIds) || !targetIds.includes(targetId)) {
    return noDiscount;
  }

  const maxBookings =
    typeof discountDocData.maxBookings === "number" &&
    Number.isSafeInteger(discountDocData.maxBookings) &&
    discountDocData.maxBookings >= 1
      ? discountDocData.maxBookings
      : null;
  const usedBookings =
    typeof discountDocData.usedBookings === "number" &&
    Number.isSafeInteger(discountDocData.usedBookings) &&
    discountDocData.usedBookings >= 0
      ? discountDocData.usedBookings
      : 0;

  if (maxBookings !== null && usedBookings >= maxBookings) {
    return noDiscount;
  }

  const discountType = parseProviderDiscountType(discountDocData.discountType);
  const title =
    typeof discountDocData.title === "string" ? discountDocData.title.trim() : "";
  if (!discountType || !title) return noDiscount;

  const discountPercentage =
    discountType === "percentage" &&
    typeof discountDocData.discountPercentage === "number" &&
    Number.isSafeInteger(discountDocData.discountPercentage)
      ? discountDocData.discountPercentage
      : null;
  const discountAmountInCentavos =
    discountType === "fixed_amount" &&
    typeof discountDocData.discountAmountInCentavos === "number" &&
    Number.isSafeInteger(discountDocData.discountAmountInCentavos)
      ? discountDocData.discountAmountInCentavos
      : null;

  const computed = computeOfferingDiscountCentavos({
    originalSubtotalInCentavos,
    discount: {
      discountType,
      discountPercentage,
      discountAmountInCentavos,
    },
  });

  if (computed.discountAmountInCentavos <= 0) {
    return noDiscount;
  }

  return {
    applied: true,
    originalSubtotalInCentavos: computed.originalSubtotalInCentavos,
    discountAmountInCentavos: computed.discountAmountInCentavos,
    discountedSubtotalInCentavos: computed.discountedSubtotalInCentavos,
    discountId,
    maxBookings,
    usedBookings,
    item: {
      targetType,
      targetId,
      targetName,
      discountId,
      title,
      discountType,
      discountPercentage,
      discountAmountInCentavos: computed.discountAmountInCentavos,
      originalSubtotalInCentavos: computed.originalSubtotalInCentavos,
      discountedSubtotalInCentavos: computed.discountedSubtotalInCentavos,
    },
  };
}

export function buildBookingDiscountSnapshot(input: {
  items: readonly BookingDiscountSnapshotItem[];
  originalServiceSubtotalInCentavos: number;
  discountedServiceSubtotalInCentavos: number;
  appliedAt: Timestamp;
}): FirestoreBookingDiscountSnapshot | null {
  if (input.items.length === 0) return null;
  const totalDiscountInCentavos =
    input.originalServiceSubtotalInCentavos -
    input.discountedServiceSubtotalInCentavos;
  if (totalDiscountInCentavos <= 0) return null;

  const reservedDiscountIds = [
    ...new Set(input.items.map((item) => item.discountId)),
  ];

  return {
    schemaVersion: PROVIDER_DISCOUNT_SCHEMA_VERSION,
    appliedAt: input.appliedAt,
    originalServiceSubtotalInCentavos: input.originalServiceSubtotalInCentavos,
    totalDiscountInCentavos,
    discountedServiceSubtotalInCentavos: input.discountedServiceSubtotalInCentavos,
    items: [...input.items],
    reservedDiscountIds,
    reservationState: "reserved",
    releasedAt: null,
    releaseReason: null,
  };
}
