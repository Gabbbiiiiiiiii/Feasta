import {
  PROVIDER_OPERATING_DAYS,
  PROVIDER_SERVICE_TYPES,
  isServiceCategoryCode,
  type ProviderOperatingDay,
  type ServiceCategoryCode,
} from "@feasta/shared-types";

import type {PublicProvider} from "./provider-types";
import {isPublicProviderId} from "./provider-route-policy";
import {publicReviewSummary} from "./public-review-summary";

type UnknownRecord = Readonly<Record<string, unknown>>;

export function isPublicProviderRecord(
  id: string,
  provider: UnknownRecord,
  owner: UnknownRecord,
): boolean {
  if (!isPublicProviderId(id)) return false;
  const ownerId = safeText(provider.ownerId, 128);
  return provider.verificationStatus === "approved" &&
    provider.publiclyVisible === true &&
    provider.isActive === true &&
    provider.isSuspended !== true &&
    provider.isDeleted !== true &&
    ownerId !== null &&
    owner.role === "provider" &&
    owner.providerId === id &&
    owner.accountStatus === "active" &&
    owner.isActive !== false &&
    owner.isBlocked !== true;
}

export function normalizePublicProvider(
  id: string,
  provider: UnknownRecord,
  owner: UnknownRecord,
): PublicProvider | null {
  if (!isPublicProviderRecord(id, provider, owner)) return null;

  const businessName = safeText(provider.businessName, 160);
  const serviceType = allowedValue(
    provider.providerServiceType,
    PROVIDER_SERVICE_TYPES,
  );
  if (!businessName || !serviceType) return null;

  const city = safeText(provider.city, 100);
  const province = safeText(provider.province, 100);
  const address = safeText(provider.address, 250);
  const primaryCategory = serviceCategoryValue(
    provider.providerCategory,
  );
  const categories = serviceCategoryList(
    provider.serviceCategories,
    50,
  );

  return {
    reviewSummary: publicReviewSummary(provider),
    id,
    businessName,
    description: safeText(provider.description, 1200),
    serviceType,
    primaryCategory,
    categories: categories.length > 0
      ? categories
      : primaryCategory ? [primaryCategory] : [],
    location: [city, province].filter(Boolean).join(", ") || address,
    serviceAreas: safeTextList(provider.serviceAreas, 12, 100),
    eventTypes: canonicalEventTypeList(
      provider.eventTypesSupported,
      20,
    ),
    operatingDays: allowedList<ProviderOperatingDay>(
      provider.operatingDays,
      PROVIDER_OPERATING_DAYS,
      7,
    ),
    bookingLeadTimeDays: safeInteger(provider.bookingLeadTimeDays, 0, 365),
    minimumGuests: safeInteger(provider.minGuestsPerEvent, 1, 1_000_000),
    maximumGuests: safeInteger(provider.maxGuestsPerEvent, 1, 1_000_000),
    logoUrl: providerImageUrl(provider, "logo"),
    coverImageUrl: providerImageUrl(provider, "cover"),
    approvalLabel: "Approved",
    favoriteCount: safeInteger(provider.favoriteCount, 0, Number.MAX_SAFE_INTEGER),
    isPremiumSubscriber: provider.isPremiumSubscriber === true,
    subscriptionBadgeLabel: safeText(provider.subscriptionBadgeLabel, 40) || null,
    subscriptionDiscoveryBoost:
      safeInteger(provider.subscriptionDiscoveryBoost, 0, 10_000) ?? 0,
  };
}

export function providerImageUrl(
  provider: UnknownRecord,
  mediaType: "logo" | "cover",
): string | null {
  const url = safeText(
    mediaType === "logo" ? provider.logoUrl : provider.coverImageUrl,
    1000,
  );
  const publicId = safeText(
    mediaType === "logo" ? provider.logoPublicId : provider.coverPublicId,
    300,
  );
  const ownerId = safeText(provider.ownerId, 128);
  if (!url || !publicId || !ownerId || !/^[A-Za-z0-9_-]{1,128}$/u.test(ownerId)) {
    return null;
  }

  const expectedPublicId = `feasta/providers/${ownerId}/onboarding/${mediaType}`;
  if (publicId !== expectedPublicId) return null;

  try {
    const parsed = new URL(url);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "res.cloudinary.com" ||
      parsed.username !== "" ||
      parsed.password !== "" ||
      parsed.port !== "" ||
      parsed.search !== "" ||
      parsed.hash !== "" ||
      !parsed.pathname.includes("/image/upload/") ||
      !parsed.pathname.includes(`/${expectedPublicId}.`) ||
      !/\.(?:jpe?g|png|webp)$/iu.test(parsed.pathname)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function safeText(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/gu, " ").slice(0, maximum);
  return normalized || null;
}

function safeTextList(
  value: unknown,
  maximumItems: number,
  maximumLength: number,
): readonly string[] {
  if (!Array.isArray(value)) return [];
  const values = new Set<string>();
  for (const item of value) {
    const normalized = safeText(item, maximumLength);
    if (normalized) values.add(normalized);
    if (values.size === maximumItems) break;
  }
  return [...values];
}

function serviceCategoryValue(
  value: unknown,
): ServiceCategoryCode | null {
  return typeof value === "string" &&
    isServiceCategoryCode(value)
    ? value
    : null;
}

function serviceCategoryList(
  value: unknown,
  maximumItems: number,
): readonly ServiceCategoryCode[] {
  if (!Array.isArray(value)) return [];

  const categories =
    new Set<ServiceCategoryCode>();

  for (const item of value) {
    if (
      typeof item === "string" &&
      isServiceCategoryCode(item)
    ) {
      categories.add(item);
    }

    if (categories.size === maximumItems) {
      break;
    }
  }

  return [...categories];
}
function safeInteger(
  value: unknown,
  minimum: number,
  maximum: number,
): number | null {
  return typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= minimum &&
      value <= maximum
    ? value
    : null;
}

function allowedValue<TValue extends string>(
  value: unknown,
  allowed: readonly TValue[],
): TValue | null {
  return typeof value === "string" &&
      (allowed as readonly string[]).includes(value)
    ? value as TValue
    : null;
}

function canonicalEventTypeList(
  value: unknown,
  maximum: number,
): readonly string[] {
  if (!Array.isArray(value)) return [];
  const values = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const candidate = item.trim();
    if (/^[a-z][a-z0-9_]{1,63}$/u.test(candidate)) {
      values.add(candidate);
    }
    if (values.size === maximum) break;
  }
  return [...values];
}

function allowedList<TValue extends string>(
  value: unknown,
  allowed: readonly TValue[],
  maximum: number,
): readonly TValue[] {
  if (!Array.isArray(value)) return [];
  const values = new Set<TValue>();
  for (const item of value) {
    const normalized = allowedValue(item, allowed);
    if (normalized) values.add(normalized);
    if (values.size === maximum) break;
  }
  return [...values];
}
