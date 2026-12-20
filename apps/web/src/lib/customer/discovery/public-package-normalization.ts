import {parseActiveOfferingDiscount} from "@feasta/shared-types";
import {parseFoodChoiceGroupsV2} from "@/lib/provider/food-choice-groups-v2";
import type {
  PublicPackage,
  PublicPackageCustomization,
} from "./marketplace-types";
import {
  normalizePackageServiceOptions,
  normalizePackageThemeOptions,
  packageStartingPrice,
} from "@/lib/catering/package-offer-configuration";

type UnknownRecord = Readonly<Record<string, unknown>>;

export function normalizePublicPackageCustomization(
  value: UnknownRecord,
): PublicPackageCustomization {
  return {
    foods: safeTextList(
      [value.foodInclusions],
      50,
      160,
    ),
    decorations: safeTextList(
      [value.decorInclusions],
      50,
      160,
    ),
    furniture: safeTextList(
      [value.furnitureInclusions],
      50,
      160,
    ),
    services: safeTextList(
      [value.serviceInclusions],
      50,
      160,
    ),
  };
}

const V2_OCCASION_FIELDS = [
  "occasionScope", "occasionIds", "occasionMatchIds", "occasionCatalogRevision",
  "providerEligibilityRevision", "occasionEligibilityState", "foodChoiceGroups",
] as const;

/** Legacy public readers cannot verify V2 eligibility generations. */
function isLegacyOccasionReadable(value: UnknownRecord): boolean {
  for (const field of ["occasionSchemaVersion", "offerSchemaVersion"]) {
    if (Object.prototype.hasOwnProperty.call(value, field) && value[field] !== 1) return false;
  }
  return V2_OCCASION_FIELDS.every((field) =>
    !Object.prototype.hasOwnProperty.call(value, field));
}

export function normalizePublicPackage(
  id: string,
  value: UnknownRecord,
  providerNames: ReadonlyMap<string, string>,
  verifiedV2 = false,
): PublicPackage | null {
  const providerId = safeText(value.providerId, 128);
  const name = safeText(value.name, 160);
  if (
    (!verifiedV2 && (!isLegacyOccasionReadable(value) ||
      Object.prototype.hasOwnProperty.call(value, "pricingModel"))) ||
    !providerId ||
    !name ||
    !providerNames.has(providerId) ||
    value.isActive !== true ||
    value.isPublished !== true ||
    value.providerPubliclyVisible !== true ||
    value.status !== "published" ||
    value.isDeleted === true
  ) return null;

  let foodChoiceGroups;
  if (verifiedV2 && Object.hasOwn(value, "foodChoiceGroups")) {
    try { foodChoiceGroups = parseFoodChoiceGroupsV2(value.foodChoiceGroups); }
    catch { return null; }
  }
  const minimumGuests = safeInteger(value.minimumGuests, 1, 1_000_000);
  const maximumGuests = safeInteger(value.maximumGuests, 1, 1_000_000);
  const validGuestRange = minimumGuests === null || maximumGuests === null ||
    minimumGuests <= maximumGuests;
  const inclusions = safeTextList([
    value.foodInclusions,
    value.decorInclusions,
    value.furnitureInclusions,
    value.serviceInclusions,
  ], 8, 160);

  const imageUrls = Array.isArray(value.imageUrls)
    ? value.imageUrls.slice(0, 8).flatMap((entry) => { const url = safeHttpsUrl(entry); return url ? [url] : []; })
    : [];
  const legacyImage = safeHttpsUrl(value.imageUrl);
  if (imageUrls.length === 0 && legacyImage) imageUrls.push(legacyImage);

  const serviceOptions =
    normalizePackageServiceOptions(
      value.serviceOptions,
    );
  const startingPrice =
    packageStartingPrice(
      serviceOptions,
    );
  const legacyPrice =
    safeMoney(value.price);

  return {
    id,
    ...(value.offerStructure === "fixed" || value.offerStructure === "customizable"
      ? {offerStructure: value.offerStructure} : {}),
    ...(value.paymentTermsSchemaVersion === 2 ? {
      paymentTermsSchemaVersion: 2 as const,
      balanceDueHoursBeforeEvent: value.balanceDueHoursBeforeEvent === 24 ? 24 : null,
    } : {}),
    ...(verifiedV2 ? {sharedContractVersion: 2 as const, revision: Number(value.revision),
      maxDropOffOrderQuantity: typeof value.maxDropOffOrderQuantity === "number" ? value.maxDropOffOrderQuantity : undefined,
      pricingModel: value.pricingModel as "per_pax" | "per_bundle" | undefined,
      occasionScope: value.occasionScope as "specific" | "all",
      occasionMatchIds: value.occasionMatchIds as string[], foodChoiceGroups,
      equipmentInclusions: safeTextList([value.equipmentInclusions], 50, 160)} : {}),
    ...(safeText(value.serviceCategoryCode, 128) ? {serviceCategoryCode: safeText(value.serviceCategoryCode, 128)!} : {}),
    providerId,
    providerName: providerNames.get(providerId)!,
    name,
    description: safeText(value.description, 5000),
    eventType: safeText(value.eventType, 80),
    price:
      startingPrice !== null &&
      legacyPrice === startingPrice
        ? startingPrice
        : Object.keys(serviceOptions)
            .length === 0
          ? legacyPrice
          : null,
    paymentPolicy: value.paymentPolicy === "full_payment" || value.paymentPolicy === "deposit_then_balance" ? value.paymentPolicy : null,
    ...(value.paymentPolicy === "deposit_then_balance" && typeof value.fullPaymentAllowed === "boolean"
      ? {fullPaymentAllowed: value.fullPaymentAllowed}
      : {}),
    ...(value.paymentPolicy === "deposit_then_balance" && typeof value.customAmountAllowed === "boolean"
      ? {customAmountAllowed: value.customAmountAllowed}
      : {}),
    depositPercentage: typeof value.depositPercentage === "number" && Number.isFinite(value.depositPercentage) && value.depositPercentage > 0 && value.depositPercentage <= 100 ? value.depositPercentage : null,
    balanceDueDaysBeforeEvent: value.paymentTermsSchemaVersion === 2 ? null : safeInteger(value.balanceDueDaysBeforeEvent, 1, 365),
    serviceOptions,
    themeOptions:
      normalizePackageThemeOptions(
        value.themeOptions,
      ),
    imageUrl: imageUrls[0] ?? null,
    imageUrls,
    minimumGuests: validGuestRange ? minimumGuests : null,
    maximumGuests: validGuestRange ? maximumGuests : null,
    foodInclusions: safeTextList([value.foodInclusions], 50, 160),
    inclusions,
    ...(parseActiveOfferingDiscount(value.activeDiscount)
      ? {activeDiscount: parseActiveOfferingDiscount(value.activeDiscount)}
      : {}),
  };
}

function safeText(value: unknown, maximum: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().replace(/\s+/gu, " ").slice(0, maximum);
  return normalized || null;
}

function safeMoney(value: unknown): number | null {
  return typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 100_000_000
    ? value
    : null;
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

function safeTextList(
  values: readonly unknown[],
  maximumItems: number,
  maximumLength: number,
): readonly string[] {
  const result = new Set<string>();
  for (const value of values) {
    if (!Array.isArray(value)) continue;
    for (const item of value) {
      const normalized = safeText(item, maximumLength);
      if (normalized) result.add(normalized);
      if (result.size === maximumItems) return [...result];
    }
  }
  return [...result];
}

function safeHttpsUrl(value: unknown): string | null {
  const text = safeText(value, 1000);
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" &&
        url.username === "" &&
        url.password === "" &&
        url.port === "" &&
        url.hash === ""
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
