import type {CateringPackageServiceTier} from "@/lib/catering/catering-service-tier";
import {
  cateringScheduleMode,
  type CateringScheduleMode,
} from "@/lib/catering/catering-schedule";
import {formatPhilippineDate} from "@/lib/dates/philippine-date";
import type {
  CustomerEventListConfiguration,
  CustomerEventListItem,
} from "./customer-event-list";

export type SharedEventFields = ReturnType<typeof sharedEventDetails>;

export type SharedEventCandidate = {
  event: SharedEventFields;
  signature: string;
  providerName: string;
  packageName: string;
  serviceTier: CateringPackageServiceTier | null;
};

export type SharedEventPrefillPlan = {
  values: {
    eventType?: string;
    eventDate?: string;
    eventTime?: string;
    eventEndTime?: string;
    guestCount?: string;
    eventLocation: string;
    eventAddress: string;
  };
  matchedServiceTier: CateringPackageServiceTier | null;
  skippedReasons: string[];
  summary: string;
};

/** Event fields only; saved snapshots never authorize availability. */
export function sharedEventDetails(
  event: CustomerEventListConfiguration["event"],
) {
  const {
    eventType,
    eventDate,
    eventTime,
    eventEndTime,
    guestCount,
    eventLocation,
    eventAddress,
  } = event;
  return {
    eventType,
    eventDate,
    eventTime,
    eventEndTime,
    guestCount,
    eventLocation,
    eventAddress,
  };
}

export function sharedEventCandidates(
  items: readonly CustomerEventListItem[],
  providerId: string,
  options: {includeSameProvider?: boolean} = {},
): SharedEventCandidate[] {
  const seen = new Set<string>();
  return items.flatMap((item) => {
    if (
      item.type === "custom_menu" ||
      (!options.includeSameProvider && item.providerId === providerId) ||
      !item.configuration
    ) {
      return [];
    }
    const event = sharedEventDetails(item.configuration.event);
    const serviceTier = item.configuration.serviceTier ?? null;
    const signature = JSON.stringify(event);
    if (seen.has(signature)) return [];
    seen.add(signature);
    return [
      {
        event,
        signature,
        providerName: item.providerName,
        packageName: item.packageName,
        serviceTier,
      },
    ];
  });
}

export function compatibleSharedEvent(
  event: SharedEventFields,
  options: {
    eventTypes: readonly (string | null | undefined)[];
    minimum?: number | null;
    maximum?: number | null;
    earliestDate: string;
  },
) {
  return {
    ...(options.eventTypes.includes(event.eventType)
      ? {eventType: event.eventType}
      : {}),
    ...(event.eventDate >= options.earliestDate
      ? {
          eventDate: event.eventDate,
          eventTime: event.eventTime,
          eventEndTime: event.eventEndTime,
        }
      : {}),
    ...(event.guestCount >= (options.minimum ?? 1) &&
    event.guestCount <= (options.maximum ?? 10000)
      ? {guestCount: String(event.guestCount)}
      : {}),
    eventLocation: event.eventLocation,
    eventAddress: event.eventAddress,
  };
}

export function planSharedEventPrefill(
  candidate: Pick<SharedEventCandidate, "event" | "serviceTier">,
  options: {
    eventTypes?: readonly (string | null | undefined)[];
    minimum?: number | null;
    maximum?: number | null;
    earliestDate: string;
    dateUnavailable?: boolean;
    targetScheduleMode?: CateringScheduleMode;
    selectedServiceTier?: CateringPackageServiceTier | null;
    availableTiers?: readonly CateringPackageServiceTier[];
  },
): SharedEventPrefillPlan {
  const {event} = candidate;
  const skippedReasons: string[] = [];

  const matchedServiceTier =
    !options.selectedServiceTier &&
    candidate.serviceTier &&
    options.availableTiers?.includes(candidate.serviceTier)
      ? candidate.serviceTier
      : null;

  const effectiveTargetTier =
    options.selectedServiceTier ?? matchedServiceTier ?? null;
  const sourceMode = cateringScheduleMode(candidate.serviceTier);
  const targetMode =
    options.targetScheduleMode ??
    (effectiveTargetTier ? cateringScheduleMode(effectiveTargetTier) : "event_range");

  const values: SharedEventPrefillPlan["values"] = {
    eventLocation: event.eventLocation,
    eventAddress: event.eventAddress,
  };

  if (options.eventTypes) {
    if (options.eventTypes.includes(event.eventType)) {
      values.eventType = event.eventType;
    } else if (event.eventType) {
      skippedReasons.push(
        "Your saved event type is not supported by this package — choose an event type.",
      );
    }
  }

  if (event.eventDate < options.earliestDate) {
    skippedReasons.push(
      "Your saved event date has passed — choose a future date.",
    );
  } else if (options.dateUnavailable) {
    const formattedDate = formatPhilippineDate(event.eventDate) || event.eventDate;
    skippedReasons.push(
      `${formattedDate} is unavailable for this provider — choose another date.`,
    );
  } else {
    values.eventDate = event.eventDate;
    if (sourceMode === targetMode) {
      if (event.eventTime) values.eventTime = event.eventTime;
      if (event.eventEndTime) values.eventEndTime = event.eventEndTime;
    } else if (targetMode === "drop_off_time") {
      skippedReasons.push(
        "Enter your preferred drop-off time window (your saved item used an event schedule).",
      );
    } else {
      skippedReasons.push(
        "Enter your event start and end time (your saved item used a drop-off delivery window).",
      );
    }
  }

  if (options.minimum != null || options.maximum != null) {
    const min = options.minimum ?? 1;
    const max = options.maximum ?? 10000;
    if (event.guestCount >= min && event.guestCount <= max) {
      values.guestCount = String(event.guestCount);
    } else {
      skippedReasons.push(
        `${event.guestCount} guests is outside this package's ${min}–${max} guest range — enter a valid guest count.`,
      );
    }
  }

  const summary =
    skippedReasons.length > 0
      ? `Saved event details applied where supported. ${skippedReasons.join(" ")}`
      : "Shared event details applied where supported. Review the date, guest count and venue; availability and current terms still require verification.";

  return {
    values,
    matchedServiceTier,
    skippedReasons,
    summary,
  };
}
