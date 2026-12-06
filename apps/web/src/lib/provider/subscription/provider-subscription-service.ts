import "server-only";

import {
  FIRESTORE_COLLECTIONS,
  canPublishAnotherPackage,
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  resolveEffectiveSubscriptionFeatures,
  resolvePremiumCheckoutPriceInCentavos,
  resolvePublishedPackageLimit,
  type ProviderSubscriptionCatalog,
  type ProviderSubscriptionEntitlement,
  type ResolvedProviderSubscriptionFeatures,
} from "@feasta/shared-types";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";

function requireProviderId(value: unknown): string {
  if (typeof value !== "string") {
    throw new Error("The provider account could not be loaded.");
  }
  const normalized = value.trim();
  if (
    normalized.length < 1 ||
    normalized.length > 128 ||
    normalized.includes("/") ||
    !/^[A-Za-z0-9_-]+$/u.test(normalized)
  ) {
    throw new Error("The provider account could not be loaded.");
  }
  return normalized;
}

function readNonNegativeInt(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : fallback;
}

function readPositiveIntOrNull(
  value: unknown,
  fallback: number | null,
): number | null {
  if (value === null) return null;
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return value;
  }
  return fallback;
}

function mapCatalog(
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionCatalog {
  const defaults = defaultProviderSubscriptionCatalog();
  if (!data) return defaults;
  const basic = (data.basic ?? {}) as Record<string, unknown>;
  const premium = (data.premium ?? {}) as Record<string, unknown>;
  return {
    ...defaults,
    catalogVersion:
      typeof data.catalogVersion === "number" && data.catalogVersion > 0
        ? data.catalogVersion
        : 1,
    billingPeriodDays:
      typeof data.billingPeriodDays === "number" && data.billingPeriodDays > 0
        ? data.billingPeriodDays
        : defaults.billingPeriodDays,
    gracePeriodDays: readNonNegativeInt(data.gracePeriodDays, defaults.gracePeriodDays),
    basic: {
      ...defaults.basic,
      priceInCentavos: readNonNegativeInt(basic.priceInCentavos, defaults.basic.priceInCentavos),
      maxPublishedPackages: readPositiveIntOrNull(
        basic.maxPublishedPackages,
        defaults.basic.maxPublishedPackages,
      ),
      maxPublishedAddonServices: readPositiveIntOrNull(
        basic.maxPublishedAddonServices,
        defaults.basic.maxPublishedAddonServices,
      ),
      maxPackageGalleryImages:
        readPositiveIntOrNull(
          basic.maxPackageGalleryImages,
          defaults.basic.maxPackageGalleryImages,
        ) ?? defaults.basic.maxPackageGalleryImages,
      discoveryBoostWeight: 0,
      analyticsLevel: "basic",
    },
    premium: {
      ...defaults.premium,
      priceInCentavos: readNonNegativeInt(
        premium.priceInCentavos,
        defaults.premium.priceInCentavos,
      ),
      introPriceInCentavos: readNonNegativeInt(
        premium.introPriceInCentavos,
        defaults.premium.introPriceInCentavos ?? 0,
      ),
      maxPublishedPackages: null,
      maxPublishedAddonServices: null,
      maxPackageGalleryImages:
        readPositiveIntOrNull(
          premium.maxPackageGalleryImages,
          defaults.premium.maxPackageGalleryImages,
        ) ?? defaults.premium.maxPackageGalleryImages,
      discoveryBoostWeight: readNonNegativeInt(
        premium.discoveryBoostWeight,
        defaults.premium.discoveryBoostWeight,
      ),
      analyticsLevel: "detailed",
    },
  };
}

function mapEntitlement(
  providerId: string,
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionEntitlement {
  const defaults = defaultProviderSubscriptionEntitlement(providerId);
  if (!data) return defaults;
  const toIso = (value: unknown): string | null => {
    if (value && typeof value === "object" && "toDate" in value) {
      return (value as {toDate: () => Date}).toDate().toISOString();
    }
    return typeof value === "string" ? value : null;
  };
  return {
    ...defaults,
    tier: data.tier === "premium" ? "premium" : "basic",
    status:
      data.status === "grace" || data.status === "lapsed" || data.status === "active"
        ? data.status
        : "active",
    currentPeriodStartAt: toIso(data.currentPeriodStartAt),
    currentPeriodEndAt: toIso(data.currentPeriodEndAt),
    priceInCentavos:
      typeof data.priceInCentavos === "number" ? data.priceInCentavos : 0,
    introUsed: data.introUsed === true,
    catalogVersionAtPurchase:
      typeof data.catalogVersionAtPurchase === "number"
        ? data.catalogVersionAtPurchase
        : null,
    updatedAt: toIso(data.updatedAt),
  };
}

export type ProviderPremiumPromo = {
  providerId: string;
  showPremiumPromo: boolean;
  nearLimit: boolean;
  atLimit: boolean;
  publishedPackageCount: number;
  publishedPackageLimit: number | null;
  introPriceInCentavos: number;
  regularPriceInCentavos: number;
  checkoutPriceInCentavos: number;
  usingIntroPrice: boolean;
  galleryLimit: number;
  premiumGalleryLimit: number;
};

export type ProviderSubscriptionWorkspace = {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  features: ResolvedProviderSubscriptionFeatures;
  publishedPackageCount: number;
  publishedPackageLimit: number | null;
  canPublishMore: boolean;
  premiumActive: boolean;
  checkoutPriceInCentavos: number;
  usingIntroPrice: boolean;
  promo: ProviderPremiumPromo;
};

export function buildProviderPremiumPromo(
  workspace: Omit<ProviderSubscriptionWorkspace, "promo">,
  providerId: string,
): ProviderPremiumPromo {
  const limit = workspace.publishedPackageLimit;
  const atLimit = !workspace.canPublishMore;
  const nearLimit =
    limit !== null &&
    workspace.publishedPackageCount >= Math.max(1, limit - 1);
  return {
    providerId,
    showPremiumPromo: !workspace.premiumActive,
    nearLimit,
    atLimit,
    publishedPackageCount: workspace.publishedPackageCount,
    publishedPackageLimit: limit,
    introPriceInCentavos: workspace.catalog.premium.introPriceInCentavos ?? 0,
    regularPriceInCentavos: workspace.catalog.premium.priceInCentavos,
    checkoutPriceInCentavos: workspace.checkoutPriceInCentavos,
    usingIntroPrice: workspace.usingIntroPrice,
    galleryLimit: workspace.features.maxPackageGalleryImages,
    premiumGalleryLimit: workspace.catalog.premium.maxPackageGalleryImages,
  };
}

export async function getProviderSubscriptionWorkspace(): Promise<ProviderSubscriptionWorkspace> {
  const provider = await requireApprovedProvider();
  const providerId = requireProviderId(provider.providerId);

  const [catalogSnap, entitlementSnap, packagesSnap] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.appSettings)
      .doc("providerSubscriptions")
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
      .doc(providerId)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.packages)
      .where("providerId", "==", providerId)
      .limit(500)
      .get(),
  ]);

  const catalog = mapCatalog(catalogSnap.data() as Record<string, unknown> | undefined);
  const entitlement = mapEntitlement(
    providerId,
    entitlementSnap.data() as Record<string, unknown> | undefined,
  );
  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);
  const publishedPackageCount = packagesSnap.docs.filter(
    (doc) => doc.data()?.status === "published",
  ).length;
  const publishedPackageLimit = resolvePublishedPackageLimit(catalog, entitlement);
  const usingIntroPrice = !entitlement.introUsed;
  const canPublishMore = canPublishAnotherPackage({
    catalog,
    entitlement,
    publishedPackageCount,
  });
  const checkoutPriceInCentavos = resolvePremiumCheckoutPriceInCentavos({
    catalog,
    introUsed: entitlement.introUsed,
  });
  const premiumActive = features.premiumFeaturesActive;

  const workspaceWithoutPromo = {
    catalog,
    entitlement,
    features,
    publishedPackageCount,
    publishedPackageLimit,
    canPublishMore,
    premiumActive,
    checkoutPriceInCentavos,
    usingIntroPrice,
  };

  return {
    ...workspaceWithoutPromo,
    promo: buildProviderPremiumPromo(workspaceWithoutPromo, providerId),
  };
}
