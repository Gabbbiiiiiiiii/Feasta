/**
 * Canonical provider package & event-service discount domain contract.
 *
 * Shared across Cloud Functions and Next.js Web. Money uses integer Philippine
 * centavos. Validity windows are stored as UTC instants (authored in Manila
 * time UTC+8 on the UI).
 */

export const PROVIDER_DISCOUNT_SCHEMA_VERSION = 1 as const;

export const PROVIDER_DISCOUNT_TYPES = [
  "percentage",
  "fixed_amount",
] as const;

export type ProviderDiscountType =
  (typeof PROVIDER_DISCOUNT_TYPES)[number];

export const PROVIDER_DISCOUNT_STORED_STATUSES = [
  "active",
  "paused",
  "ended",
] as const;

export type ProviderDiscountStoredStatus =
  (typeof PROVIDER_DISCOUNT_STORED_STATUSES)[number];

export const PROVIDER_DISCOUNT_DISPLAY_STATUSES = [
  "scheduled",
  "active",
  "paused",
  "limit_reached",
  "expired",
  "ended",
] as const;

export type ProviderDiscountDisplayStatus =
  (typeof PROVIDER_DISCOUNT_DISPLAY_STATUSES)[number];

export const PROVIDER_DISCOUNT_TARGET_TYPES = [
  "package",
  "addon",
] as const;

export type ProviderDiscountTargetType =
  (typeof PROVIDER_DISCOUNT_TARGET_TYPES)[number];

export const MIN_DISCOUNT_TITLE_LENGTH = 3;
export const MAX_DISCOUNT_TITLE_LENGTH = 80;
export const MIN_DISCOUNT_PERCENTAGE = 1;
export const MAX_DISCOUNT_PERCENTAGE = 80;
export const MIN_FIXED_DISCOUNT_CENTAVOS = 100; // ₱1.00
export const MAX_FIXED_DISCOUNT_CENTAVOS = 500_000_000; // ₱5,000,000.00
export const MIN_DISCOUNTED_SUBTOTAL_CENTAVOS = 100; // ₱1.00 floor
export const MAX_DISCOUNT_TARGETS_PER_PROMO = 50;
export const MAX_DISCOUNT_BOOKINGS_CAP = 10_000;

/**
 * Compact sanitized discount projection mirrored onto `packages/{id}` and
 * `addons/{id}` so customer Web & Flutter Mobile can show live badges and
 * discounted prices with zero extra reads.
 */
export type ActiveOfferingDiscount = {
  schemaVersion: 1;
  discountId: string;
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number | null;
  startsAt: string;
  endsAt: string;
  maxBookings: number | null;
  usedBookings: number;
};

export type BookingDiscountSnapshotItem = {
  targetType: ProviderDiscountTargetType;
  targetId: string;
  targetName: string;
  discountId: string;
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number;
  originalSubtotalInCentavos: number;
  discountedSubtotalInCentavos: number;
};

export type BookingDiscountReservationState = "reserved" | "released";

export type BookingDiscountSnapshot = {
  schemaVersion: 1;
  appliedAt: string;
  originalServiceSubtotalInCentavos: number;
  totalDiscountInCentavos: number;
  discountedServiceSubtotalInCentavos: number;
  items: BookingDiscountSnapshotItem[];
  reservedDiscountIds: string[];
  reservationState: BookingDiscountReservationState;
  releasedAt: string | null;
  releaseReason: string | null;
};

export type ComputedOfferingDiscount = {
  originalSubtotalInCentavos: number;
  discountAmountInCentavos: number;
  discountedSubtotalInCentavos: number;
};

function readTimestampIso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toMillis === "function") {
      try {
        const ms = Number((obj.toMillis as () => number)());
        return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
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
    const ns =
      typeof obj.nanoseconds === "number"
        ? obj.nanoseconds
        : typeof obj._nanoseconds === "number"
          ? obj._nanoseconds
          : 0;
    if (sec !== null && Number.isFinite(sec)) {
      const ms = sec * 1000 + Math.floor(ns / 1_000_000);
      return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
    }
  }
  return null;
}

export function parseProviderDiscountType(
  value: unknown,
): ProviderDiscountType | null {
  return value === "percentage" || value === "fixed_amount" ? value : null;
}

export function parseProviderDiscountStoredStatus(
  value: unknown,
): ProviderDiscountStoredStatus | null {
  return value === "active" || value === "paused" || value === "ended"
    ? value
    : null;
}

export function parseActiveOfferingDiscount(
  value: unknown,
): ActiveOfferingDiscount | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== PROVIDER_DISCOUNT_SCHEMA_VERSION) return null;
  const discountId =
    typeof raw.discountId === "string" ? raw.discountId.trim() : "";
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  const discountType = parseProviderDiscountType(raw.discountType);
  const startsAt = readTimestampIso(raw.startsAt);
  const endsAt = readTimestampIso(raw.endsAt);

  if (
    !discountId ||
    discountId.length > 160 ||
    title.length < MIN_DISCOUNT_TITLE_LENGTH ||
    title.length > MAX_DISCOUNT_TITLE_LENGTH ||
    !discountType ||
    !startsAt ||
    !endsAt
  ) {
    return null;
  }

  const startsMs = Date.parse(startsAt);
  const endsMs = Date.parse(endsAt);
  if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs) || endsMs <= startsMs) {
    return null;
  }

  let discountPercentage: number | null = null;
  let discountAmountInCentavos: number | null = null;
  if (discountType === "percentage") {
    if (
      typeof raw.discountPercentage !== "number" ||
      !Number.isSafeInteger(raw.discountPercentage) ||
      raw.discountPercentage < MIN_DISCOUNT_PERCENTAGE ||
      raw.discountPercentage > MAX_DISCOUNT_PERCENTAGE
    ) {
      return null;
    }
    discountPercentage = raw.discountPercentage;
  } else {
    if (
      typeof raw.discountAmountInCentavos !== "number" ||
      !Number.isSafeInteger(raw.discountAmountInCentavos) ||
      raw.discountAmountInCentavos < MIN_FIXED_DISCOUNT_CENTAVOS ||
      raw.discountAmountInCentavos > MAX_FIXED_DISCOUNT_CENTAVOS
    ) {
      return null;
    }
    discountAmountInCentavos = raw.discountAmountInCentavos;
  }

  let maxBookings: number | null = null;
  if (raw.maxBookings !== null && raw.maxBookings !== undefined) {
    if (
      typeof raw.maxBookings !== "number" ||
      !Number.isSafeInteger(raw.maxBookings) ||
      raw.maxBookings < 1 ||
      raw.maxBookings > MAX_DISCOUNT_BOOKINGS_CAP
    ) {
      return null;
    }
    maxBookings = raw.maxBookings;
  }

  const usedBookings =
    typeof raw.usedBookings === "number" &&
    Number.isSafeInteger(raw.usedBookings) &&
    raw.usedBookings >= 0
      ? raw.usedBookings
      : 0;

  return {
    schemaVersion: 1,
    discountId,
    title,
    discountType,
    discountPercentage,
    discountAmountInCentavos,
    startsAt,
    endsAt,
    maxBookings,
    usedBookings,
  };
}

export function isOfferingDiscountCurrentlyActive(
  discount: ActiveOfferingDiscount | null | undefined,
  nowMs: number = Date.now(),
): discount is ActiveOfferingDiscount {
  if (!discount) return false;
  const startsMs = Date.parse(discount.startsAt);
  const endsMs = Date.parse(discount.endsAt);
  if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs)) return false;
  if (nowMs < startsMs || nowMs > endsMs) return false;
  if (discount.maxBookings !== null && discount.usedBookings >= discount.maxBookings) {
    return false;
  }
  return true;
}

export function remainingDiscountSlots(
  discount: Pick<ActiveOfferingDiscount, "maxBookings" | "usedBookings">,
): number | null {
  if (discount.maxBookings === null) return null;
  return Math.max(0, discount.maxBookings - discount.usedBookings);
}

export function deriveProviderDiscountDisplayStatus(
  input: {
    status: ProviderDiscountStoredStatus;
    startsAt: string | number;
    endsAt: string | number;
    maxBookings: number | null;
    usedBookings: number;
  },
  nowMs: number = Date.now(),
): ProviderDiscountDisplayStatus {
  if (input.status === "ended") return "ended";
  if (input.status === "paused") return "paused";
  const startsMs =
    typeof input.startsAt === "number" ? input.startsAt : Date.parse(input.startsAt);
  const endsMs =
    typeof input.endsAt === "number" ? input.endsAt : Date.parse(input.endsAt);
  if (Number.isFinite(endsMs) && nowMs > endsMs) return "expired";
  if (input.maxBookings !== null && input.usedBookings >= input.maxBookings) {
    return "limit_reached";
  }
  if (Number.isFinite(startsMs) && nowMs < startsMs) return "scheduled";
  return "active";
}

/**
 * Exact integer-centavo discount calculation with ₱1.00 floor protection.
 * Fixed peso discounts deduct once from the item's booking subtotal (never per pax).
 */
export function computeOfferingDiscountCentavos(input: {
  originalSubtotalInCentavos: number;
  discount: Pick<
    ActiveOfferingDiscount,
    "discountType" | "discountPercentage" | "discountAmountInCentavos"
  >;
}): ComputedOfferingDiscount {
  const {originalSubtotalInCentavos, discount} = input;
  if (
    !Number.isSafeInteger(originalSubtotalInCentavos) ||
    originalSubtotalInCentavos <= MIN_DISCOUNTED_SUBTOTAL_CENTAVOS
  ) {
    const safeOriginal = Number.isSafeInteger(originalSubtotalInCentavos)
      ? Math.max(0, originalSubtotalInCentavos)
      : 0;
    return {
      originalSubtotalInCentavos: safeOriginal,
      discountAmountInCentavos: 0,
      discountedSubtotalInCentavos: safeOriginal,
    };
  }

  const maxAllowedDiscount =
    originalSubtotalInCentavos - MIN_DISCOUNTED_SUBTOTAL_CENTAVOS;

  let rawDiscount = 0;
  if (discount.discountType === "percentage") {
    const pct = discount.discountPercentage ?? 0;
    if (
      Number.isSafeInteger(pct) &&
      pct >= MIN_DISCOUNT_PERCENTAGE &&
      pct <= MAX_DISCOUNT_PERCENTAGE
    ) {
      // Exact half-up integer rounding: floor((subtotal * pct + 50) / 100)
      rawDiscount = Math.floor((originalSubtotalInCentavos * pct + 50) / 100);
    }
  } else {
    const fixed = discount.discountAmountInCentavos ?? 0;
    if (
      Number.isSafeInteger(fixed) &&
      fixed >= MIN_FIXED_DISCOUNT_CENTAVOS &&
      fixed <= MAX_FIXED_DISCOUNT_CENTAVOS
    ) {
      rawDiscount = fixed;
    }
  }

  const discountAmountInCentavos = Math.max(
    0,
    Math.min(rawDiscount, maxAllowedDiscount),
  );

  return {
    originalSubtotalInCentavos,
    discountAmountInCentavos,
    discountedSubtotalInCentavos:
      originalSubtotalInCentavos - discountAmountInCentavos,
  };
}

export function formatOfferingDiscountBadge(
  discount: Pick<
    ActiveOfferingDiscount,
    "discountType" | "discountPercentage" | "discountAmountInCentavos"
  >,
): string {
  if (discount.discountType === "percentage" && discount.discountPercentage !== null) {
    return `${discount.discountPercentage}% OFF`;
  }
  const centavos = discount.discountAmountInCentavos ?? 0;
  const wholePesos = centavos % 100 === 0;
  const formatted = new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: wholePesos ? 0 : 2,
    maximumFractionDigits: wholePesos ? 0 : 2,
  }).format(centavos / 100);
  return `${formatted} OFF`;
}

export function parseBookingDiscountSnapshot(
  value: unknown,
): BookingDiscountSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion !== PROVIDER_DISCOUNT_SCHEMA_VERSION) return null;

  const appliedAt = readTimestampIso(raw.appliedAt);
  const original = raw.originalServiceSubtotalInCentavos;
  const totalDiscount = raw.totalDiscountInCentavos;
  const discounted = raw.discountedServiceSubtotalInCentavos;

  if (
    !appliedAt ||
    typeof original !== "number" ||
    !Number.isSafeInteger(original) ||
    original <= 0 ||
    typeof totalDiscount !== "number" ||
    !Number.isSafeInteger(totalDiscount) ||
    totalDiscount <= 0 ||
    typeof discounted !== "number" ||
    !Number.isSafeInteger(discounted) ||
    discounted < MIN_DISCOUNTED_SUBTOTAL_CENTAVOS ||
    original - totalDiscount !== discounted ||
    !Array.isArray(raw.items) ||
    raw.items.length === 0
  ) {
    return null;
  }

  const items: BookingDiscountSnapshotItem[] = [];
  for (const entry of raw.items) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const item = entry as Record<string, unknown>;
    const targetType =
      item.targetType === "package" || item.targetType === "addon"
        ? item.targetType
        : null;
    const discountType = parseProviderDiscountType(item.discountType);
    const targetId = typeof item.targetId === "string" ? item.targetId.trim() : "";
    const targetName =
      typeof item.targetName === "string" ? item.targetName.trim() : "";
    const discountId =
      typeof item.discountId === "string" ? item.discountId.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    const orig = item.originalSubtotalInCentavos;
    const saved = item.discountAmountInCentavos;
    const after = item.discountedSubtotalInCentavos;

    if (
      !targetType ||
      !discountType ||
      !targetId ||
      !targetName ||
      !discountId ||
      !title ||
      typeof orig !== "number" ||
      !Number.isSafeInteger(orig) ||
      orig <= 0 ||
      typeof saved !== "number" ||
      !Number.isSafeInteger(saved) ||
      saved <= 0 ||
      typeof after !== "number" ||
      !Number.isSafeInteger(after) ||
      after < MIN_DISCOUNTED_SUBTOTAL_CENTAVOS ||
      orig - saved !== after
    ) {
      return null;
    }

    const pct =
      discountType === "percentage" &&
      typeof item.discountPercentage === "number" &&
      Number.isSafeInteger(item.discountPercentage)
        ? item.discountPercentage
        : null;

    items.push({
      targetType,
      targetId,
      targetName,
      discountId,
      title,
      discountType,
      discountPercentage: pct,
      discountAmountInCentavos: saved,
      originalSubtotalInCentavos: orig,
      discountedSubtotalInCentavos: after,
    });
  }

  const reservedDiscountIds = Array.isArray(raw.reservedDiscountIds)
    ? raw.reservedDiscountIds
        .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
        .map((id) => id.trim())
    : [];

  const reservationState: BookingDiscountReservationState =
    raw.reservationState === "released" ? "released" : "reserved";

  return {
    schemaVersion: 1,
    appliedAt,
    originalServiceSubtotalInCentavos: original,
    totalDiscountInCentavos: totalDiscount,
    discountedServiceSubtotalInCentavos: discounted,
    items,
    reservedDiscountIds,
    reservationState,
    releasedAt: readTimestampIso(raw.releasedAt),
    releaseReason:
      typeof raw.releaseReason === "string" && raw.releaseReason.trim()
        ? raw.releaseReason.trim()
        : null,
  };
}
