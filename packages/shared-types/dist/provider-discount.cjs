"use strict";
/**
 * Canonical provider package & event-service discount domain contract.
 *
 * Shared across Cloud Functions and Next.js Web. Money uses integer Philippine
 * centavos. Validity windows are stored as UTC instants (authored in Manila
 * time UTC+8 on the UI).
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MAX_DISCOUNT_BOOKINGS_CAP = exports.MAX_DISCOUNT_TARGETS_PER_PROMO = exports.MIN_DISCOUNTED_SUBTOTAL_CENTAVOS = exports.MAX_FIXED_DISCOUNT_CENTAVOS = exports.MIN_FIXED_DISCOUNT_CENTAVOS = exports.MAX_DISCOUNT_PERCENTAGE = exports.MIN_DISCOUNT_PERCENTAGE = exports.MAX_DISCOUNT_TITLE_LENGTH = exports.MIN_DISCOUNT_TITLE_LENGTH = exports.PROVIDER_DISCOUNT_TARGET_TYPES = exports.PROVIDER_DISCOUNT_DISPLAY_STATUSES = exports.PROVIDER_DISCOUNT_STORED_STATUSES = exports.PROVIDER_DISCOUNT_TYPES = exports.PROVIDER_DISCOUNT_SCHEMA_VERSION = void 0;
exports.parseProviderDiscountType = parseProviderDiscountType;
exports.parseProviderDiscountStoredStatus = parseProviderDiscountStoredStatus;
exports.parseActiveOfferingDiscount = parseActiveOfferingDiscount;
exports.isOfferingDiscountCurrentlyActive = isOfferingDiscountCurrentlyActive;
exports.remainingDiscountSlots = remainingDiscountSlots;
exports.deriveProviderDiscountDisplayStatus = deriveProviderDiscountDisplayStatus;
exports.computeOfferingDiscountCentavos = computeOfferingDiscountCentavos;
exports.formatOfferingDiscountBadge = formatOfferingDiscountBadge;
exports.parseBookingDiscountSnapshot = parseBookingDiscountSnapshot;
exports.PROVIDER_DISCOUNT_SCHEMA_VERSION = 1;
exports.PROVIDER_DISCOUNT_TYPES = [
    "percentage",
    "fixed_amount",
];
exports.PROVIDER_DISCOUNT_STORED_STATUSES = [
    "active",
    "paused",
    "ended",
];
exports.PROVIDER_DISCOUNT_DISPLAY_STATUSES = [
    "scheduled",
    "active",
    "paused",
    "limit_reached",
    "expired",
    "ended",
];
exports.PROVIDER_DISCOUNT_TARGET_TYPES = [
    "package",
    "addon",
];
exports.MIN_DISCOUNT_TITLE_LENGTH = 3;
exports.MAX_DISCOUNT_TITLE_LENGTH = 80;
exports.MIN_DISCOUNT_PERCENTAGE = 1;
exports.MAX_DISCOUNT_PERCENTAGE = 80;
exports.MIN_FIXED_DISCOUNT_CENTAVOS = 100; // ₱1.00
exports.MAX_FIXED_DISCOUNT_CENTAVOS = 500_000_000; // ₱5,000,000.00
exports.MIN_DISCOUNTED_SUBTOTAL_CENTAVOS = 100; // ₱1.00 floor
exports.MAX_DISCOUNT_TARGETS_PER_PROMO = 50;
exports.MAX_DISCOUNT_BOOKINGS_CAP = 10_000;
function readTimestampIso(value) {
    if (value === null || value === undefined)
        return null;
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
        const obj = value;
        if (typeof obj.toMillis === "function") {
            try {
                const ms = Number(obj.toMillis());
                return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
            }
            catch {
                return null;
            }
        }
        const sec = typeof obj.seconds === "number"
            ? obj.seconds
            : typeof obj._seconds === "number"
                ? obj._seconds
                : null;
        const ns = typeof obj.nanoseconds === "number"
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
function parseProviderDiscountType(value) {
    return value === "percentage" || value === "fixed_amount" ? value : null;
}
function parseProviderDiscountStoredStatus(value) {
    return value === "active" || value === "paused" || value === "ended"
        ? value
        : null;
}
function parseActiveOfferingDiscount(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
    const raw = value;
    if (raw.schemaVersion !== exports.PROVIDER_DISCOUNT_SCHEMA_VERSION)
        return null;
    const discountId = typeof raw.discountId === "string" ? raw.discountId.trim() : "";
    const title = typeof raw.title === "string" ? raw.title.trim() : "";
    const discountType = parseProviderDiscountType(raw.discountType);
    const startsAt = readTimestampIso(raw.startsAt);
    const endsAt = readTimestampIso(raw.endsAt);
    if (!discountId ||
        discountId.length > 160 ||
        title.length < exports.MIN_DISCOUNT_TITLE_LENGTH ||
        title.length > exports.MAX_DISCOUNT_TITLE_LENGTH ||
        !discountType ||
        !startsAt ||
        !endsAt) {
        return null;
    }
    const startsMs = Date.parse(startsAt);
    const endsMs = Date.parse(endsAt);
    if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs) || endsMs <= startsMs) {
        return null;
    }
    let discountPercentage = null;
    let discountAmountInCentavos = null;
    if (discountType === "percentage") {
        if (typeof raw.discountPercentage !== "number" ||
            !Number.isSafeInteger(raw.discountPercentage) ||
            raw.discountPercentage < exports.MIN_DISCOUNT_PERCENTAGE ||
            raw.discountPercentage > exports.MAX_DISCOUNT_PERCENTAGE) {
            return null;
        }
        discountPercentage = raw.discountPercentage;
    }
    else {
        if (typeof raw.discountAmountInCentavos !== "number" ||
            !Number.isSafeInteger(raw.discountAmountInCentavos) ||
            raw.discountAmountInCentavos < exports.MIN_FIXED_DISCOUNT_CENTAVOS ||
            raw.discountAmountInCentavos > exports.MAX_FIXED_DISCOUNT_CENTAVOS) {
            return null;
        }
        discountAmountInCentavos = raw.discountAmountInCentavos;
    }
    let maxBookings = null;
    if (raw.maxBookings !== null && raw.maxBookings !== undefined) {
        if (typeof raw.maxBookings !== "number" ||
            !Number.isSafeInteger(raw.maxBookings) ||
            raw.maxBookings < 1 ||
            raw.maxBookings > exports.MAX_DISCOUNT_BOOKINGS_CAP) {
            return null;
        }
        maxBookings = raw.maxBookings;
    }
    const usedBookings = typeof raw.usedBookings === "number" &&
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
function isOfferingDiscountCurrentlyActive(discount, nowMs = Date.now()) {
    if (!discount)
        return false;
    const startsMs = Date.parse(discount.startsAt);
    const endsMs = Date.parse(discount.endsAt);
    if (!Number.isFinite(startsMs) || !Number.isFinite(endsMs))
        return false;
    if (nowMs < startsMs || nowMs > endsMs)
        return false;
    if (discount.maxBookings !== null && discount.usedBookings >= discount.maxBookings) {
        return false;
    }
    return true;
}
function remainingDiscountSlots(discount) {
    if (discount.maxBookings === null)
        return null;
    return Math.max(0, discount.maxBookings - discount.usedBookings);
}
function deriveProviderDiscountDisplayStatus(input, nowMs = Date.now()) {
    if (input.status === "ended")
        return "ended";
    if (input.status === "paused")
        return "paused";
    const startsMs = typeof input.startsAt === "number" ? input.startsAt : Date.parse(input.startsAt);
    const endsMs = typeof input.endsAt === "number" ? input.endsAt : Date.parse(input.endsAt);
    if (Number.isFinite(endsMs) && nowMs > endsMs)
        return "expired";
    if (input.maxBookings !== null && input.usedBookings >= input.maxBookings) {
        return "limit_reached";
    }
    if (Number.isFinite(startsMs) && nowMs < startsMs)
        return "scheduled";
    return "active";
}
/**
 * Exact integer-centavo discount calculation with ₱1.00 floor protection.
 * Fixed peso discounts deduct once from the item's booking subtotal (never per pax).
 */
function computeOfferingDiscountCentavos(input) {
    const { originalSubtotalInCentavos, discount } = input;
    if (!Number.isSafeInteger(originalSubtotalInCentavos) ||
        originalSubtotalInCentavos <= exports.MIN_DISCOUNTED_SUBTOTAL_CENTAVOS) {
        const safeOriginal = Number.isSafeInteger(originalSubtotalInCentavos)
            ? Math.max(0, originalSubtotalInCentavos)
            : 0;
        return {
            originalSubtotalInCentavos: safeOriginal,
            discountAmountInCentavos: 0,
            discountedSubtotalInCentavos: safeOriginal,
        };
    }
    const maxAllowedDiscount = originalSubtotalInCentavos - exports.MIN_DISCOUNTED_SUBTOTAL_CENTAVOS;
    let rawDiscount = 0;
    if (discount.discountType === "percentage") {
        const pct = discount.discountPercentage ?? 0;
        if (Number.isSafeInteger(pct) &&
            pct >= exports.MIN_DISCOUNT_PERCENTAGE &&
            pct <= exports.MAX_DISCOUNT_PERCENTAGE) {
            // Exact half-up integer rounding: floor((subtotal * pct + 50) / 100)
            rawDiscount = Math.floor((originalSubtotalInCentavos * pct + 50) / 100);
        }
    }
    else {
        const fixed = discount.discountAmountInCentavos ?? 0;
        if (Number.isSafeInteger(fixed) &&
            fixed >= exports.MIN_FIXED_DISCOUNT_CENTAVOS &&
            fixed <= exports.MAX_FIXED_DISCOUNT_CENTAVOS) {
            rawDiscount = fixed;
        }
    }
    const discountAmountInCentavos = Math.max(0, Math.min(rawDiscount, maxAllowedDiscount));
    return {
        originalSubtotalInCentavos,
        discountAmountInCentavos,
        discountedSubtotalInCentavos: originalSubtotalInCentavos - discountAmountInCentavos,
    };
}
function formatOfferingDiscountBadge(discount) {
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
function parseBookingDiscountSnapshot(value) {
    if (!value || typeof value !== "object" || Array.isArray(value))
        return null;
    const raw = value;
    if (raw.schemaVersion !== exports.PROVIDER_DISCOUNT_SCHEMA_VERSION)
        return null;
    const appliedAt = readTimestampIso(raw.appliedAt);
    const original = raw.originalServiceSubtotalInCentavos;
    const totalDiscount = raw.totalDiscountInCentavos;
    const discounted = raw.discountedServiceSubtotalInCentavos;
    if (!appliedAt ||
        typeof original !== "number" ||
        !Number.isSafeInteger(original) ||
        original <= 0 ||
        typeof totalDiscount !== "number" ||
        !Number.isSafeInteger(totalDiscount) ||
        totalDiscount <= 0 ||
        typeof discounted !== "number" ||
        !Number.isSafeInteger(discounted) ||
        discounted < exports.MIN_DISCOUNTED_SUBTOTAL_CENTAVOS ||
        original - totalDiscount !== discounted ||
        !Array.isArray(raw.items) ||
        raw.items.length === 0) {
        return null;
    }
    const items = [];
    for (const entry of raw.items) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry))
            return null;
        const item = entry;
        const targetType = item.targetType === "package" || item.targetType === "addon"
            ? item.targetType
            : null;
        const discountType = parseProviderDiscountType(item.discountType);
        const targetId = typeof item.targetId === "string" ? item.targetId.trim() : "";
        const targetName = typeof item.targetName === "string" ? item.targetName.trim() : "";
        const discountId = typeof item.discountId === "string" ? item.discountId.trim() : "";
        const title = typeof item.title === "string" ? item.title.trim() : "";
        const orig = item.originalSubtotalInCentavos;
        const saved = item.discountAmountInCentavos;
        const after = item.discountedSubtotalInCentavos;
        if (!targetType ||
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
            after < exports.MIN_DISCOUNTED_SUBTOTAL_CENTAVOS ||
            orig - saved !== after) {
            return null;
        }
        const pct = discountType === "percentage" &&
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
            .filter((id) => typeof id === "string" && id.trim().length > 0)
            .map((id) => id.trim())
        : [];
    const reservationState = raw.reservationState === "released" ? "released" : "reserved";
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
        releaseReason: typeof raw.releaseReason === "string" && raw.releaseReason.trim()
            ? raw.releaseReason.trim()
            : null,
    };
}
//# sourceMappingURL=provider-discount.cjs.map