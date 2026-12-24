import {
  computeOfferingDiscountCentavos,
  formatOfferingDiscountBadge,
  isOfferingDiscountCurrentlyActive,
  remainingDiscountSlots,
  type ActiveOfferingDiscount,
} from "@feasta/shared-types";

export type OfferingPricePresentation = {
  activeDiscount: ActiveOfferingDiscount | null;
  badgeLabel: string | null;
  promoTitle: string | null;
  endsAtLabel: string | null;
  remainingSlots: number | null;
  originalAmount: number | null;
  discountedAmount: number | null;
  savingsAmount: number;
  /** True when fixed peso discount applies to total subtotal rather than per-pax unit price. */
  isFixedTotalOnPerPax: boolean;
};

export function formatDiscountEndManila(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: "Asia/Manila",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

/**
 * Resolves live customer-facing discount display for a package unit/starting
 * price or fixed event-service price. Never mutates per-pax unit price for
 * fixed peso promos (those deduct once from the booking total).
 */
export function resolveOfferingPricePresentation(input: {
  amount: number | null | undefined;
  activeDiscount: ActiveOfferingDiscount | null | undefined;
  pricingModel?: "per_pax" | "per_bundle";
  nowMs?: number;
}): OfferingPricePresentation {
  const amount =
    typeof input.amount === "number" && Number.isFinite(input.amount) && input.amount > 0
      ? input.amount
      : null;
  const active = isOfferingDiscountCurrentlyActive(
    input.activeDiscount,
    input.nowMs,
  )
    ? input.activeDiscount
    : null;

  if (!active || amount === null) {
    return {
      activeDiscount: null,
      badgeLabel: null,
      promoTitle: null,
      endsAtLabel: null,
      remainingSlots: null,
      originalAmount: amount,
      discountedAmount: amount,
      savingsAmount: 0,
      isFixedTotalOnPerPax: false,
    };
  }

  const badgeLabel = formatOfferingDiscountBadge(active);
  const endsAtLabel = formatDiscountEndManila(active.endsAt);
  const slots = remainingDiscountSlots(active);

  if (input.pricingModel === "per_pax" && active.discountType === "fixed_amount") {
    return {
      activeDiscount: active,
      badgeLabel: `${badgeLabel} total`,
      promoTitle: active.title,
      endsAtLabel,
      remainingSlots: slots,
      originalAmount: amount,
      discountedAmount: amount,
      savingsAmount: (active.discountAmountInCentavos ?? 0) / 100,
      isFixedTotalOnPerPax: true,
    };
  }

  const origCentavos = Math.round(amount * 100);
  const computed = computeOfferingDiscountCentavos({
    originalSubtotalInCentavos: origCentavos,
    discount: active,
  });

  if (computed.discountAmountInCentavos <= 0) {
    return {
      activeDiscount: null,
      badgeLabel: null,
      promoTitle: null,
      endsAtLabel: null,
      remainingSlots: null,
      originalAmount: amount,
      discountedAmount: amount,
      savingsAmount: 0,
      isFixedTotalOnPerPax: false,
    };
  }

  return {
    activeDiscount: active,
    badgeLabel,
    promoTitle: active.title,
    endsAtLabel,
    remainingSlots: slots,
    originalAmount: amount,
    discountedAmount: computed.discountedSubtotalInCentavos / 100,
    savingsAmount: computed.discountAmountInCentavos / 100,
    isFixedTotalOnPerPax: false,
  };
}

/**
 * Resolves live booking subtotal savings for a package subtotal (already
 * multiplied by guest count or drop-off quantity) or fixed event service.
 */
export function computeBookingSubtotalDiscountPreview(input: {
  originalSubtotal: number | null;
  activeDiscount: ActiveOfferingDiscount | null | undefined;
  nowMs?: number;
}): {
  originalSubtotal: number | null;
  discountAmount: number;
  discountedSubtotal: number | null;
  activeDiscount: ActiveOfferingDiscount | null;
} {
  if (
    input.originalSubtotal === null ||
    !Number.isFinite(input.originalSubtotal) ||
    input.originalSubtotal <= 0
  ) {
    return {
      originalSubtotal: input.originalSubtotal,
      discountAmount: 0,
      discountedSubtotal: input.originalSubtotal,
      activeDiscount: null,
    };
  }

  if (!isOfferingDiscountCurrentlyActive(input.activeDiscount, input.nowMs)) {
    return {
      originalSubtotal: input.originalSubtotal,
      discountAmount: 0,
      discountedSubtotal: input.originalSubtotal,
      activeDiscount: null,
    };
  }

  const origCentavos = Math.round(input.originalSubtotal * 100);
  const computed = computeOfferingDiscountCentavos({
    originalSubtotalInCentavos: origCentavos,
    discount: input.activeDiscount,
  });

  if (computed.discountAmountInCentavos <= 0) {
    return {
      originalSubtotal: input.originalSubtotal,
      discountAmount: 0,
      discountedSubtotal: input.originalSubtotal,
      activeDiscount: null,
    };
  }

  return {
    originalSubtotal: input.originalSubtotal,
    discountAmount: computed.discountAmountInCentavos / 100,
    discountedSubtotal: computed.discountedSubtotalInCentavos / 100,
    activeDiscount: input.activeDiscount,
  };
}
