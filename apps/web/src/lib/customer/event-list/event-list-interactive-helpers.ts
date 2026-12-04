import {
  dropOffOrderLimit,
  isDropOffOrderQuantity,
} from "@feasta/shared-types/provider-package-v2";

import type {
  CustomerEventListConfiguration,
  CustomerEventListItem,
  CustomerEventListSchedule,
} from "./customer-event-list";

export function dropOffOrderLimitForConfiguration(
  configuration: Pick<CustomerEventListConfiguration, "serviceTier" | "pricingContext"> | null | undefined,
): number {
  if (!configuration || configuration.serviceTier !== "drop_off") return 1;
  const pricing = configuration.pricingContext;
  if (!pricing) return 1;
  if (pricing.pricingModel === "per_pax") return 1;
  if (pricing.pricingModel === null) {
    return isDropOffOrderQuantity(pricing.maxDropOffOrderQuantity)
      ? pricing.maxDropOffOrderQuantity
      : dropOffOrderLimit(undefined, undefined);
  }
  return dropOffOrderLimit(pricing.pricingModel, pricing.maxDropOffOrderQuantity);
}

export function canAdjustDropOffOrderQuantity(
  configuration: Pick<CustomerEventListConfiguration, "serviceTier" | "pricingContext"> | null | undefined,
): boolean {
  return dropOffOrderLimitForConfiguration(configuration) > 1;
}

export function effectiveDropOffOrderQuantity(
  configuration: Pick<CustomerEventListConfiguration, "serviceTier" | "pricingContext" | "orderQuantity"> | null | undefined,
): number {
  if (!configuration || configuration.serviceTier !== "drop_off") return 1;
  const max = dropOffOrderLimitForConfiguration(configuration);
  if (max <= 1 || !isDropOffOrderQuantity(configuration.orderQuantity)) return 1;
  return Math.min(max, configuration.orderQuantity);
}

export function recalculateDropOffConfiguration(
  configuration: CustomerEventListConfiguration,
  nextQuantity: number,
): CustomerEventListConfiguration | null {
  const max = dropOffOrderLimitForConfiguration(configuration);
  if (
    configuration.serviceTier !== "drop_off" ||
    max <= 1 ||
    !isDropOffOrderQuantity(nextQuantity) ||
    nextQuantity > max
  ) {
    return null;
  }
  const previousQty = effectiveDropOffOrderQuantity(configuration);
  const serviceSubtotal = configuration.selectedEventServices.reduce(
    (sum, service) => sum + (service.price ?? 0),
    0,
  );
  const allServicesKnown = configuration.selectedEventServices.every(
    (service) => service.price !== null,
  );
  let unitPrice: number | null = null;
  if (
    typeof configuration.pricingContext?.displayedServicePrice === "number" &&
    Number.isFinite(configuration.pricingContext.displayedServicePrice) &&
    configuration.pricingContext.displayedServicePrice >= 0
  ) {
    unitPrice = configuration.pricingContext.displayedServicePrice;
  } else if (
    typeof configuration.estimatedTotal === "number" &&
    allServicesKnown &&
    previousQty > 0
  ) {
    const inferred = (configuration.estimatedTotal - serviceSubtotal) / previousQty;
    if (Number.isFinite(inferred) && inferred >= 0) unitPrice = inferred;
  }
  const nextEstimatedTotal =
    unitPrice !== null && allServicesKnown
      ? Math.round(
          Math.round(unitPrice * 100) * nextQuantity +
            Math.round(serviceSubtotal * 100),
        ) / 100
      : null;
  return {
    ...configuration,
    orderQuantity: nextQuantity,
    estimatedTotal: nextEstimatedTotal,
  };
}

export type ActiveEventListPlan = {
  eventDate: string;
  eventTime: string | null;
  eventLocation: string | null;
  hasDateMismatch: boolean;
  distinctDates: readonly string[];
  configuredProviders: readonly {
    providerId: string;
    providerName: string;
    packageId: string;
    eventDate: string;
    eventLocation: string;
  }[];
};

export function activeEventListPlan(
  items: readonly CustomerEventListItem[],
  schedule: CustomerEventListSchedule | null,
): ActiveEventListPlan | null {
  const dates: string[] = [];
  const locations: string[] = [];
  const configuredProviders: Array<{
    providerId: string;
    providerName: string;
    packageId: string;
    eventDate: string;
    eventLocation: string;
  }> = [];
  let firstTime: string | null = null;

  for (const item of items) {
    if (!item || item.type === "custom_menu" || !item.configuration) continue;
    const {eventDate, eventTime, eventLocation} = item.configuration.event;
    if (eventDate && !dates.includes(eventDate)) dates.push(eventDate);
    if (!firstTime && eventTime) firstTime = eventTime;
    if (eventLocation && !locations.includes(eventLocation)) {
      locations.push(eventLocation);
    }
    configuredProviders.push({
      providerId: item.providerId,
      providerName: item.providerName,
      packageId: item.packageId,
      eventDate,
      eventLocation,
    });
  }

  if (schedule?.eventDate && !dates.includes(schedule.eventDate)) {
    dates.push(schedule.eventDate);
  }
  if (!firstTime && schedule?.eventTime) firstTime = schedule.eventTime;
  if (schedule?.eventLocation && !locations.includes(schedule.eventLocation)) {
    locations.push(schedule.eventLocation);
  }

  const primaryDate = dates[0] ?? null;
  if (!primaryDate) return null;

  return {
    eventDate: primaryDate,
    eventTime: firstTime,
    eventLocation: locations.length === 1 ? locations[0] : (locations[0] ?? null),
    hasDateMismatch: dates.length > 1,
    distinctDates: dates,
    configuredProviders,
  };
}
