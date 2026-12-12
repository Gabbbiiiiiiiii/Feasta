/**
 * Canonical provider package & event-service discount domain contract.
 *
 * Shared across Cloud Functions and Next.js Web. Money uses integer Philippine
 * centavos. Validity windows are stored as UTC instants (authored in Manila
 * time UTC+8 on the UI).
 */
export declare const PROVIDER_DISCOUNT_SCHEMA_VERSION: 1;
export declare const PROVIDER_DISCOUNT_TYPES: readonly ["percentage", "fixed_amount"];
export type ProviderDiscountType = (typeof PROVIDER_DISCOUNT_TYPES)[number];
export declare const PROVIDER_DISCOUNT_STORED_STATUSES: readonly ["active", "paused", "ended"];
export type ProviderDiscountStoredStatus = (typeof PROVIDER_DISCOUNT_STORED_STATUSES)[number];
export declare const PROVIDER_DISCOUNT_DISPLAY_STATUSES: readonly ["scheduled", "active", "paused", "limit_reached", "expired", "ended"];
export type ProviderDiscountDisplayStatus = (typeof PROVIDER_DISCOUNT_DISPLAY_STATUSES)[number];
export declare const PROVIDER_DISCOUNT_TARGET_TYPES: readonly ["package", "addon"];
export type ProviderDiscountTargetType = (typeof PROVIDER_DISCOUNT_TARGET_TYPES)[number];
export declare const MIN_DISCOUNT_TITLE_LENGTH = 3;
export declare const MAX_DISCOUNT_TITLE_LENGTH = 80;
export declare const MIN_DISCOUNT_PERCENTAGE = 1;
export declare const MAX_DISCOUNT_PERCENTAGE = 80;
export declare const MIN_FIXED_DISCOUNT_CENTAVOS = 100;
export declare const MAX_FIXED_DISCOUNT_CENTAVOS = 500000000;
export declare const MIN_DISCOUNTED_SUBTOTAL_CENTAVOS = 100;
export declare const MAX_DISCOUNT_TARGETS_PER_PROMO = 50;
export declare const MAX_DISCOUNT_BOOKINGS_CAP = 10000;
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
export declare function parseProviderDiscountType(value: unknown): ProviderDiscountType | null;
export declare function parseProviderDiscountStoredStatus(value: unknown): ProviderDiscountStoredStatus | null;
export declare function parseActiveOfferingDiscount(value: unknown): ActiveOfferingDiscount | null;
export declare function isOfferingDiscountCurrentlyActive(discount: ActiveOfferingDiscount | null | undefined, nowMs?: number): discount is ActiveOfferingDiscount;
export declare function remainingDiscountSlots(discount: Pick<ActiveOfferingDiscount, "maxBookings" | "usedBookings">): number | null;
export declare function deriveProviderDiscountDisplayStatus(input: {
    status: ProviderDiscountStoredStatus;
    startsAt: string | number;
    endsAt: string | number;
    maxBookings: number | null;
    usedBookings: number;
}, nowMs?: number): ProviderDiscountDisplayStatus;
/**
 * Exact integer-centavo discount calculation with ₱1.00 floor protection.
 * Fixed peso discounts deduct once from the item's booking subtotal (never per pax).
 */
export declare function computeOfferingDiscountCentavos(input: {
    originalSubtotalInCentavos: number;
    discount: Pick<ActiveOfferingDiscount, "discountType" | "discountPercentage" | "discountAmountInCentavos">;
}): ComputedOfferingDiscount;
export declare function formatOfferingDiscountBadge(discount: Pick<ActiveOfferingDiscount, "discountType" | "discountPercentage" | "discountAmountInCentavos">): string;
export declare function parseBookingDiscountSnapshot(value: unknown): BookingDiscountSnapshot | null;
//# sourceMappingURL=provider-discount.d.cts.map