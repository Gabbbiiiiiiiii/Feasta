"use client";

import {
  evaluateProviderServiceAreaCoverage,
  formatProviderServiceAreasSummary,
  normalizeExistingProviderServiceAreas,
} from "@feasta/shared-types";
import {doc, getDoc} from "firebase/firestore";

import {
  getCustomerProviderCalendarAvailability,
  type ProviderCalendarMonth,
} from "@/lib/customer/bookings/customer-provider-availability-client";
import {db} from "@/lib/firebase/client";

export type ProviderEventDateReadiness = {
  providerId: string;
  eventDate: string;
  status: "available" | "unavailable" | "out_of_coverage" | "unknown";
  available: boolean;
  areaCovered: boolean | null;
  label: string;
  detail: string;
};

const calendarCache = new Map<string, {month: ProviderCalendarMonth; fetchedAt: number}>();
const serviceAreasCache = new Map<string, {areas: readonly string[]; fetchedAt: number}>();
const CACHE_TTL_MS = 60_000;

export function clearEventListReadinessCache(): void {
  calendarCache.clear();
  serviceAreasCache.clear();
}

export function manilaTomorrowDateKey(): string {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const [year, month, day] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10);
}

async function resolveProviderServiceAreas(
  providerId: string,
  knownServiceAreas?: readonly string[] | null,
): Promise<readonly string[]> {
  if (Array.isArray(knownServiceAreas) && knownServiceAreas.length > 0) {
    return normalizeExistingProviderServiceAreas(knownServiceAreas).supported;
  }
  const cached = serviceAreasCache.get(providerId);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.areas;
  }
  try {
    if (!db) return [];
    const snapshot = await getDoc(doc(db, "providers", providerId));
    if (!snapshot.exists()) return [];
    const data = snapshot.data() as Record<string, unknown> | undefined;
    const areas = normalizeExistingProviderServiceAreas(data?.serviceAreas).supported;
    serviceAreasCache.set(providerId, {areas, fetchedAt: Date.now()});
    return areas;
  } catch {
    return [];
  }
}

async function resolveCalendarMonth(
  providerId: string,
  month: string,
  bypassCache = false,
): Promise<ProviderCalendarMonth | null> {
  const key = `${providerId}:${month}`;
  if (!bypassCache) {
    const cached = calendarCache.get(key);
    if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
      return cached.month;
    }
  }
  try {
    const data = await getCustomerProviderCalendarAvailability(providerId, month);
    calendarCache.set(key, {month: data, fetchedAt: Date.now()});
    return data;
  } catch {
    return null;
  }
}

/**
 * Planning readiness check only; final availability and coverage are enforced
 * authoritatively by FEASTA Cloud Functions on submission.
 */
export async function checkProviderEventDateReadiness(input: {
  providerId: string;
  providerName: string;
  eventDate: string;
  eventLocation?: string | null;
  providerServiceAreas?: readonly string[] | null;
  bypassCache?: boolean;
}): Promise<ProviderEventDateReadiness> {
  const {providerId, providerName, eventDate, eventLocation, providerServiceAreas, bypassCache} = input;
  const month = eventDate.slice(0, 7);

  const [areas, calendar] = await Promise.all([
    eventLocation ? resolveProviderServiceAreas(providerId, providerServiceAreas) : Promise.resolve([] as readonly string[]),
    /^\d{4}-\d{2}$/u.test(month)
      ? resolveCalendarMonth(providerId, month, bypassCache)
      : Promise.resolve(null),
  ]);

  let areaCovered: boolean | null = null;
  let areaLabel = "";
  if (eventLocation && areas.length > 0) {
    const coverage = evaluateProviderServiceAreaCoverage(areas, eventLocation);
    if (coverage.status === "out_of_coverage") {
      const coveredSummary = formatProviderServiceAreasSummary(coverage.providerAreas, 3);
      return {
        providerId,
        eventDate,
        status: "out_of_coverage",
        available: false,
        areaCovered: false,
        label: `Outside ${providerName}'s service area`,
        detail: `${providerName} does not serve ${coverage.eventArea.label}.${coveredSummary ? ` Covered areas: ${coveredSummary}.` : ""}`,
      };
    }
    if (coverage.status === "covered") {
      areaCovered = true;
      areaLabel = `Serves ${coverage.eventArea.city}`;
    }
  }

  if (!calendar) {
    return {
      providerId,
      eventDate,
      status: "unknown",
      available: true,
      areaCovered,
      label: areaLabel || "Availability verified on review",
      detail: "Calendar availability could not be checked right now and will be revalidated before requesting.",
    };
  }

  const dayEntry = calendar.dates.find((entry) => entry.date === eventDate);
  if (dayEntry) {
    const reason =
      dayEntry.state === "booked"
        ? "fully booked"
        : dayEntry.state === "on_hold"
          ? "temporarily on hold"
          : "unavailable";
    return {
      providerId,
      eventDate,
      status: "unavailable",
      available: false,
      areaCovered,
      label: `Unavailable on this date`,
      detail: `${providerName} is ${reason} on ${eventDate}.`,
    };
  }

  return {
    providerId,
    eventDate,
    status: "available",
    available: true,
    areaCovered,
    label: areaLabel ? `Available · ${areaLabel}` : "Available",
    detail: areaLabel
      ? `${providerName} is open on this date and serves your event area.`
      : `${providerName} is open on this date.`,
  };
}
