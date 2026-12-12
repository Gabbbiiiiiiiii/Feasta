import "server-only";

import {
  FIRESTORE_COLLECTIONS,
  parseActiveOfferingDiscount,
  parseProviderDiscountStoredStatus,
  parseProviderDiscountType,
} from "@feasta/shared-types";
import {Timestamp} from "firebase-admin/firestore";

import {requireApprovedProvider} from "@/lib/auth/session";
import {CATERING_PACKAGE_SERVICE_TIERS} from "@/lib/catering/catering-service-tier";
import {adminDb} from "@/lib/firebase/admin";

import type {
  ProviderDiscountableOffering,
  ProviderDiscountRecord,
  ProviderDiscountsWorkspace,
} from "./provider-discount-types";

function toIso(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  return null;
}

function formatPhp(centavos: number): string {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(centavos / 100);
}

function extractPackagePricing(
  data: Record<string, unknown>,
): {
  unitPriceInCentavos: number;
  minSubtotalInCentavos: number;
  isPerPax: boolean;
  minimumGuests: number | null;
  pricingLabel: string;
} | null {
  const prices: number[] = [];
  const options = data.serviceOptions;
  if (options && typeof options === "object" && !Array.isArray(options)) {
    const map = options as Record<string, unknown>;
    for (const tier of CATERING_PACKAGE_SERVICE_TIERS) {
      const opt = map[tier];
      if (opt && typeof opt === "object" && !Array.isArray(opt)) {
        const price = (opt as Record<string, unknown>).price;
        if (typeof price === "number" && Number.isFinite(price) && price > 0) {
          prices.push(price);
        }
      }
    }
  }
  if (prices.length === 0) {
    if (typeof data.price === "number" && Number.isFinite(data.price) && data.price > 0) {
      prices.push(data.price);
    }
  }
  if (prices.length === 0) return null;

  const minUnitCents = Math.round(Math.min(...prices) * 100);
  if (!Number.isSafeInteger(minUnitCents) || minUnitCents <= 0) return null;

  const isPerPax = data.pricingModel === "per_pax";
  const minGuests =
    typeof data.minimumGuests === "number" &&
    Number.isSafeInteger(data.minimumGuests) &&
    data.minimumGuests >= 1
      ? data.minimumGuests
      : null;

  const minSubtotalInCentavos =
    isPerPax && minGuests ? minUnitCents * minGuests : minUnitCents;

  const pricingLabel = isPerPax
    ? `From ${formatPhp(minUnitCents)}/guest${minGuests ? ` (min ${minGuests} guests · ${formatPhp(minSubtotalInCentavos)})` : ""}`
    : prices.length > 1
      ? `From ${formatPhp(minUnitCents)}`
      : formatPhp(minUnitCents);

  return {
    unitPriceInCentavos: minUnitCents,
    minSubtotalInCentavos,
    isPerPax,
    minimumGuests: minGuests,
    pricingLabel,
  };
}

function parseDiscountDoc(
  id: string,
  data: Record<string, unknown>,
): ProviderDiscountRecord | null {
  const providerId = typeof data.providerId === "string" ? data.providerId : "";
  const title = typeof data.title === "string" ? data.title.trim() : "";
  const discountType = parseProviderDiscountType(data.discountType);
  const status = parseProviderDiscountStoredStatus(data.status);
  const startsAt = toIso(data.startsAt);
  const endsAt = toIso(data.endsAt);

  if (!providerId || !title || !discountType || !status || !startsAt || !endsAt) {
    return null;
  }

  return {
    id,
    providerId,
    title,
    discountType,
    discountPercentage:
      discountType === "percentage" && typeof data.discountPercentage === "number"
        ? data.discountPercentage
        : null,
    discountAmountInCentavos:
      discountType === "fixed_amount" &&
      typeof data.discountAmountInCentavos === "number"
        ? data.discountAmountInCentavos
        : null,
    startsAt,
    endsAt,
    status,
    targetPackageIds: Array.isArray(data.targetPackageIds)
      ? data.targetPackageIds.filter((v): v is string => typeof v === "string")
      : [],
    targetAddonIds: Array.isArray(data.targetAddonIds)
      ? data.targetAddonIds.filter((v): v is string => typeof v === "string")
      : [],
    maxBookings:
      typeof data.maxBookings === "number" &&
      Number.isSafeInteger(data.maxBookings) &&
      data.maxBookings >= 1
        ? data.maxBookings
        : null,
    usedBookings:
      typeof data.usedBookings === "number" &&
      Number.isSafeInteger(data.usedBookings) &&
      data.usedBookings >= 0
        ? data.usedBookings
        : 0,
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
    endedAt: toIso(data.endedAt),
  };
}

export async function getProviderDiscountsWorkspace(): Promise<ProviderDiscountsWorkspace> {
  const account = await requireApprovedProvider();
  const providerId = account.providerId?.trim();
  if (!providerId) {
    throw new Error("The Provider account could not be loaded.");
  }
  const providerServiceType = account.provider?.providerServiceType ?? "catering";

  const [discountsSnap, packagesSnap, addonsSnap] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerDiscounts)
      .where("providerId", "==", providerId)
      .orderBy("createdAt", "desc")
      .limit(100)
      .get()
      .catch(async () => {
        // Fallback if composite index is not deployed yet in local/dev environments.
        return adminDb
          .collection(FIRESTORE_COLLECTIONS.providerDiscounts)
          .where("providerId", "==", providerId)
          .limit(100)
          .get();
      }),
    providerServiceType === "addon"
      ? Promise.resolve(null)
      : adminDb
          .collection(FIRESTORE_COLLECTIONS.packages)
          .where("providerId", "==", providerId)
          .limit(100)
          .get(),
    providerServiceType === "catering"
      ? Promise.resolve(null)
      : adminDb
          .collection(FIRESTORE_COLLECTIONS.addons)
          .where("providerId", "==", providerId)
          .limit(100)
          .get(),
  ]);

  const discounts = discountsSnap.docs
    .map((doc) => parseDiscountDoc(doc.id, doc.data()))
    .filter((item): item is ProviderDiscountRecord => item !== null)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));

  const packages: ProviderDiscountableOffering[] = (packagesSnap?.docs ?? [])
    .flatMap((doc) => {
      const data = doc.data();
      if (
        data.status !== "published" ||
        data.isActive !== true ||
        data.isPublished !== true ||
        data.isDeleted === true
      ) {
        return [];
      }
      const pricing = extractPackagePricing(data);
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (!pricing || !name) return [];
      return [
        {
          targetType: "package" as const,
          id: doc.id,
          name,
          pricingLabel: pricing.pricingLabel,
          minSubtotalInCentavos: pricing.minSubtotalInCentavos,
          unitPriceInCentavos: pricing.unitPriceInCentavos,
          isPerPax: pricing.isPerPax,
          minimumGuests: pricing.minimumGuests,
          activeDiscount: parseActiveOfferingDiscount(data.activeDiscount),
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const addons: ProviderDiscountableOffering[] = (addonsSnap?.docs ?? [])
    .flatMap((doc) => {
      const data = doc.data();
      if (
        data.status !== "published" ||
        data.isActive !== true ||
        data.isPublished !== true ||
        data.isAvailable !== true ||
        data.isDeleted === true ||
        data.pricingType !== "fixed" ||
        typeof data.price !== "number" ||
        !Number.isFinite(data.price) ||
        data.price <= 0
      ) {
        return [];
      }
      const name = typeof data.name === "string" ? data.name.trim() : "";
      const cents = Math.round(data.price * 100);
      if (!name || !Number.isSafeInteger(cents) || cents <= 0) return [];
      return [
        {
          targetType: "addon" as const,
          id: doc.id,
          name,
          pricingLabel: formatPhp(cents),
          minSubtotalInCentavos: cents,
          unitPriceInCentavos: cents,
          isPerPax: false,
          minimumGuests: null,
          activeDiscount: parseActiveOfferingDiscount(data.activeDiscount),
        },
      ];
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    providerId,
    providerServiceType,
    discounts,
    packages,
    addons,
  };
}
