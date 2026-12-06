import {
  PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS,
  PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
  canAddPackageGalleryImage,
  canPublishAnotherAddonService,
  canPublishAnotherPackage,
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  resolveEffectiveSubscriptionFeatures,
  resolvePremiumCheckoutPriceInCentavos,
  type ProviderSubscriptionCatalog,
  type ProviderSubscriptionEntitlement,
  type ProviderSubscriptionPlanDefinition,
  type ResolvedProviderSubscriptionFeatures,
} from "@feasta/shared-types/provider-subscription";
import {HttpsError} from "firebase-functions/v2/https";
import type {
  DocumentData,
  DocumentReference,
  Firestore,
  Transaction,
} from "firebase-admin/firestore";

import {serverTimestamp} from "../shared/timestamps.js";

const COLLECTIONS = {
  appSettings: "appSettings",
  packages: "packages",
  addons: "addons",
  providers: "providers",
  providerSubscriptions: "providerSubscriptions",
} as const;

function readNonNegativeInt(
  value: unknown,
  fallback: number,
): number {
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

function mapPlan(
  tier: "basic" | "premium",
  data: DocumentData,
  defaults: ProviderSubscriptionPlanDefinition,
): ProviderSubscriptionPlanDefinition {
  return {
    tier,
    priceInCentavos: readNonNegativeInt(data.priceInCentavos, defaults.priceInCentavos),
    introPriceInCentavos:
      tier === "premium"
        ? readNonNegativeInt(
          data.introPriceInCentavos,
          defaults.introPriceInCentavos ?? 0,
        )
        : null,
    maxPublishedPackages:
      tier === "premium"
        ? null
        : readPositiveIntOrNull(data.maxPublishedPackages, defaults.maxPublishedPackages),
    maxPublishedAddonServices:
      tier === "premium"
        ? null
        : readPositiveIntOrNull(
          data.maxPublishedAddonServices,
          defaults.maxPublishedAddonServices,
        ),
    maxPackageGalleryImages: (() => {
      const value = readPositiveIntOrNull(
        data.maxPackageGalleryImages,
        defaults.maxPackageGalleryImages,
      );
      return value ?? defaults.maxPackageGalleryImages;
    })(),
    discoveryBoostWeight:
      tier === "premium"
        ? readNonNegativeInt(data.discoveryBoostWeight, defaults.discoveryBoostWeight)
        : 0,
    analyticsLevel:
      tier === "premium"
        ? "detailed"
        : "basic",
  };
}

function mapCatalog(data: DocumentData | undefined): ProviderSubscriptionCatalog {
  const defaults = defaultProviderSubscriptionCatalog();
  if (!data) return defaults;

  const basic = (data.basic ?? {}) as DocumentData;
  const premium = (data.premium ?? {}) as DocumentData;

  return {
    schemaVersion: 1,
    isPublic: true,
    currencyCode: "PHP",
    billingPeriodDays:
      typeof data.billingPeriodDays === "number" && data.billingPeriodDays > 0
        ? data.billingPeriodDays
        : defaults.billingPeriodDays,
    gracePeriodDays: readNonNegativeInt(data.gracePeriodDays, defaults.gracePeriodDays),
    catalogVersion:
      typeof data.catalogVersion === "number" && data.catalogVersion > 0
        ? data.catalogVersion
        : 1,
    catalogEffectiveAt: null,
    basic: mapPlan("basic", basic, defaults.basic),
    premium: mapPlan("premium", premium, defaults.premium),
    updatedAt: null,
    updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : null,
  };
}

function mapEntitlement(
  providerId: string,
  data: DocumentData | undefined,
): ProviderSubscriptionEntitlement {
  const defaults = defaultProviderSubscriptionEntitlement(providerId);
  if (!data) return defaults;

  const toIso = (value: unknown): string | null => {
    if (value && typeof value === "object" && "toDate" in value) {
      return (value as {toDate: () => Date}).toDate().toISOString();
    }
    return typeof value === "string" ? value : null;
  };

  const tier = data.tier === "premium" ? "premium" : "basic";
  const status =
    data.status === "grace" || data.status === "lapsed" || data.status === "active"
      ? data.status
      : "active";

  return {
    schemaVersion: 1,
    providerId,
    tier,
    status,
    currentPeriodStartAt: toIso(data.currentPeriodStartAt),
    currentPeriodEndAt: toIso(data.currentPeriodEndAt),
    priceInCentavos:
      typeof data.priceInCentavos === "number" ? data.priceInCentavos : defaults.priceInCentavos,
    introUsed: data.introUsed === true,
    cancelAtPeriodEnd: data.cancelAtPeriodEnd === true,
    canceledAt: toIso(data.canceledAt),
    catalogVersionAtPurchase:
      typeof data.catalogVersionAtPurchase === "number"
        ? data.catalogVersionAtPurchase
        : null,
    updatedAt: toIso(data.updatedAt),
  };
}

export function subscriptionCatalogRef(db: Firestore): DocumentReference {
  return db
    .collection(COLLECTIONS.appSettings)
    .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID);
}

export function providerSubscriptionRef(
  db: Firestore,
  providerId: string,
): DocumentReference {
  return db.collection(COLLECTIONS.providerSubscriptions).doc(providerId);
}

export async function readSubscriptionCatalogInTransaction(
  transaction: Transaction,
  db: Firestore,
): Promise<ProviderSubscriptionCatalog> {
  const snapshot = await transaction.get(subscriptionCatalogRef(db));
  return mapCatalog(snapshot.data());
}

export async function readProviderEntitlementInTransaction(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
): Promise<ProviderSubscriptionEntitlement> {
  const snapshot = await transaction.get(providerSubscriptionRef(db, providerId));
  return mapEntitlement(providerId, snapshot.data());
}

export async function countPublishedPackagesInTransaction(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
): Promise<number> {
  const snapshot = await transaction.get(
    db
      .collection(COLLECTIONS.packages)
      .where("providerId", "==", providerId)
      .limit(500),
  );
  return snapshot.docs.filter((doc) => doc.data()?.status === "published").length;
}

export async function countPublishedAddonServicesInTransaction(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
): Promise<number> {
  const snapshot = await transaction.get(
    db
      .collection(COLLECTIONS.addons)
      .where("providerId", "==", providerId)
      .limit(500),
  );
  return snapshot.docs.filter((doc) => {
    const status = doc.data()?.status;
    return status === "published" || status === "active";
  }).length;
}

export async function resolveProviderSubscriptionFeaturesInTransaction(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
}): Promise<{
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
  features: ResolvedProviderSubscriptionFeatures;
}> {
  const [catalog, entitlement] = await Promise.all([
    readSubscriptionCatalogInTransaction(input.transaction, input.db),
    readProviderEntitlementInTransaction(input.transaction, input.db, input.providerId),
  ]);
  return {
    catalog,
    entitlement,
    features: resolveEffectiveSubscriptionFeatures(catalog, entitlement),
  };
}

function writeProviderSubscriptionProjection(
  transaction: Transaction,
  db: Firestore,
  providerId: string,
  features: ResolvedProviderSubscriptionFeatures,
): void {
  transaction.set(
    db.collection(COLLECTIONS.providers).doc(providerId),
    {
      isPremiumSubscriber: features.premiumFeaturesActive,
      subscriptionDiscoveryBoost: features.discoveryBoostWeight,
      subscriptionTier: features.effectiveTier,
      subscriptionUpdatedAt: serverTimestamp(),
    },
    {merge: true},
  );
}

export async function assertProviderCanPublishPackage(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  packageAlreadyPublished?: boolean;
}): Promise<void> {
  if (input.packageAlreadyPublished) return;

  const [catalog, entitlement, publishedCount] = await Promise.all([
    readSubscriptionCatalogInTransaction(input.transaction, input.db),
    readProviderEntitlementInTransaction(input.transaction, input.db, input.providerId),
    countPublishedPackagesInTransaction(input.transaction, input.db, input.providerId),
  ]);

  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);
  writeProviderSubscriptionProjection(
    input.transaction,
    input.db,
    input.providerId,
    features,
  );

  if (
    canPublishAnotherPackage({
      catalog,
      entitlement,
      publishedPackageCount: publishedCount,
    })
  ) {
    return;
  }

  const limit = catalog.basic.maxPublishedPackages ?? 5;
  throw new HttpsError(
    "failed-precondition",
    `Basic plan allows up to ${limit} published packages. Upgrade to Premium for unlimited packages.`,
    {reason: "PROVIDER_SUBSCRIPTION_PACKAGE_LIMIT"},
  );
}

export async function assertProviderCanPublishAddonService(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  serviceAlreadyPublished?: boolean;
}): Promise<void> {
  if (input.serviceAlreadyPublished) return;

  const [catalog, entitlement, publishedCount] = await Promise.all([
    readSubscriptionCatalogInTransaction(input.transaction, input.db),
    readProviderEntitlementInTransaction(input.transaction, input.db, input.providerId),
    countPublishedAddonServicesInTransaction(input.transaction, input.db, input.providerId),
  ]);

  const features = resolveEffectiveSubscriptionFeatures(catalog, entitlement);
  writeProviderSubscriptionProjection(
    input.transaction,
    input.db,
    input.providerId,
    features,
  );

  if (
    canPublishAnotherAddonService({
      catalog,
      entitlement,
      publishedAddonServiceCount: publishedCount,
    })
  ) {
    return;
  }

  const limit = catalog.basic.maxPublishedAddonServices ?? 5;
  throw new HttpsError(
    "failed-precondition",
    `Basic plan allows up to ${limit} published services. Upgrade to Premium for unlimited services.`,
    {reason: "PROVIDER_SUBSCRIPTION_ADDON_LIMIT"},
  );
}

export async function assertProviderPackageGalleryWithinLimit(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  nextImageCount: number;
  previousImageCount?: number;
}): Promise<void> {
  const previous = input.previousImageCount ?? 0;
  if (input.nextImageCount <= previous) return;

  const {catalog, entitlement, features} = await resolveProviderSubscriptionFeaturesInTransaction({
    transaction: input.transaction,
    db: input.db,
    providerId: input.providerId,
  });

  if (
    canAddPackageGalleryImage({
      catalog,
      entitlement,
      currentImageCount: previous,
      addingCount: input.nextImageCount - previous,
    })
  ) {
    return;
  }

  throw new HttpsError(
    "failed-precondition",
    `Your plan allows up to ${features.maxPackageGalleryImages} package gallery images.`,
    {reason: "PROVIDER_SUBSCRIPTION_GALLERY_LIMIT"},
  );
}

export function activatePremiumEntitlementWrite(input: {
  transaction: Transaction;
  db: Firestore;
  providerId: string;
  priceInCentavos: number;
  catalogVersion: number;
  introUsed: boolean;
  discoveryBoostWeight?: number;
  periodDays?: number;
  now?: Date;
}): void {
  const now = input.now ?? new Date();
  const days = input.periodDays ?? PROVIDER_SUBSCRIPTION_BILLING_PERIOD_DAYS;
  const periodEnd = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  const boost =
    typeof input.discoveryBoostWeight === "number" &&
    Number.isSafeInteger(input.discoveryBoostWeight) &&
    input.discoveryBoostWeight >= 0
      ? input.discoveryBoostWeight
      : 100;

  input.transaction.set(
    providerSubscriptionRef(input.db, input.providerId),
    {
      schemaVersion: 1,
      providerId: input.providerId,
      tier: "premium",
      status: "active",
      currentPeriodStartAt: now,
      currentPeriodEndAt: periodEnd,
      priceInCentavos: input.priceInCentavos,
      introUsed: input.introUsed,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      cancelReason: null,
      catalogVersionAtPurchase: input.catalogVersion,
      updatedAt: serverTimestamp(),
    },
    {merge: true},
  );

  writeProviderSubscriptionProjection(
    input.transaction,
    input.db,
    input.providerId,
    {
      effectiveTier: "premium",
      effectiveStatus: "active",
      premiumFeaturesActive: true,
      showPremiumBadge: true,
      maxPublishedPackages: null,
      maxPublishedAddonServices: null,
      maxPackageGalleryImages: 30,
      discoveryBoostWeight: boost,
      analyticsLevel: "detailed",
    },
  );
}

export function resolveCheckoutQuote(input: {
  catalog: ProviderSubscriptionCatalog;
  entitlement: ProviderSubscriptionEntitlement;
}): {
  amountInCentavos: number;
  usingIntro: boolean;
  alreadyPremium: boolean;
} {
  const features = resolveEffectiveSubscriptionFeatures(
    input.catalog,
    input.entitlement,
  );
  const usingIntro = !input.entitlement.introUsed;
  return {
    amountInCentavos: resolvePremiumCheckoutPriceInCentavos({
      catalog: input.catalog,
      introUsed: input.entitlement.introUsed,
    }),
    usingIntro,
    alreadyPremium: features.premiumFeaturesActive,
  };
}

export {mapCatalog, mapEntitlement, writeProviderSubscriptionProjection};
