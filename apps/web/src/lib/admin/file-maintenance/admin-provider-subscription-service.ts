import "server-only";

import {
  FIRESTORE_COLLECTIONS,
  PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
  defaultProviderSubscriptionCatalog,
  validateProviderSubscriptionCatalogUpdate,
  type ProviderSubscriptionPlanDefinition,
} from "@feasta/shared-types";
import {FieldValue} from "firebase-admin/firestore";

import {adminDb} from "@/lib/firebase/admin";
import {requireAdmin} from "@/lib/auth/session";

import type {
  AdminProviderSubscriptionCatalog,
  UpdateAdminProviderSubscriptionCatalogInput,
  UpdateAdminProviderSubscriptionCatalogResult,
} from "./admin-provider-subscription-types";

const ADMIN_LOGS_COLLECTION = "adminLogs";

function catalogReference() {
  return adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID);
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

function mapPlan(
  tier: "basic" | "premium",
  data: Record<string, unknown>,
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
    maxPackageGalleryImages:
      readPositiveIntOrNull(
        data.maxPackageGalleryImages,
        defaults.maxPackageGalleryImages,
      ) ?? defaults.maxPackageGalleryImages,
    discoveryBoostWeight:
      tier === "premium"
        ? readNonNegativeInt(data.discoveryBoostWeight, defaults.discoveryBoostWeight)
        : 0,
    analyticsLevel: tier === "premium" ? "detailed" : "basic",
  };
}

function mapCatalog(
  data: Record<string, unknown> | undefined,
): AdminProviderSubscriptionCatalog {
  const defaults = defaultProviderSubscriptionCatalog();
  if (!data) return defaults;

  const basic = (data.basic ?? {}) as Record<string, unknown>;
  const premium = (data.premium ?? {}) as Record<string, unknown>;

  const toIso = (value: unknown): string | null => {
    if (value && typeof value === "object" && "toDate" in value &&
        typeof (value as {toDate: () => Date}).toDate === "function") {
      return (value as {toDate: () => Date}).toDate().toISOString();
    }
    return typeof value === "string" ? value : null;
  };

  return {
    schemaVersion: 1,
    isPublic: true,
    currencyCode: "PHP",
    billingPeriodDays:
      typeof data.billingPeriodDays === "number" &&
      Number.isSafeInteger(data.billingPeriodDays) &&
      data.billingPeriodDays > 0
        ? data.billingPeriodDays
        : defaults.billingPeriodDays,
    gracePeriodDays: readNonNegativeInt(data.gracePeriodDays, defaults.gracePeriodDays),
    catalogVersion:
      typeof data.catalogVersion === "number" &&
      Number.isSafeInteger(data.catalogVersion) &&
      data.catalogVersion > 0
        ? data.catalogVersion
        : 1,
    catalogEffectiveAt: toIso(data.catalogEffectiveAt),
    basic: mapPlan("basic", basic, defaults.basic),
    premium: mapPlan("premium", premium, defaults.premium),
    updatedAt: toIso(data.updatedAt),
    updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : null,
  };
}

export async function getAdminProviderSubscriptionCatalog(): Promise<AdminProviderSubscriptionCatalog> {
  const snapshot = await catalogReference().get();
  return mapCatalog(snapshot.data() as Record<string, unknown> | undefined);
}

export async function updateAdminProviderSubscriptionCatalog(
  input: UpdateAdminProviderSubscriptionCatalogInput,
): Promise<UpdateAdminProviderSubscriptionCatalogResult> {
  const administrator = await requireAdmin();

  const validationError = validateProviderSubscriptionCatalogUpdate(input);
  if (validationError) {
    throw new Error(validationError);
  }

  const reason = input.internalReason.trim();
  if (reason.length < 8 || reason.length > 500) {
    throw new Error("Internal reason must be 8–500 characters.");
  }

  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = mapCatalog(snapshot.data() as Record<string, unknown> | undefined);

    const unchanged =
      snapshot.exists &&
      current.basic.priceInCentavos === input.basicPriceInCentavos &&
      current.basic.maxPublishedPackages === input.basicMaxPublishedPackages &&
      current.basic.maxPublishedAddonServices === input.basicMaxPublishedAddonServices &&
      current.basic.maxPackageGalleryImages === input.basicMaxPackageGalleryImages &&
      current.premium.priceInCentavos === input.premiumPriceInCentavos &&
      current.premium.introPriceInCentavos === input.premiumIntroPriceInCentavos &&
      current.premium.maxPackageGalleryImages === input.premiumMaxPackageGalleryImages &&
      current.premium.discoveryBoostWeight === input.premiumDiscoveryBoostWeight &&
      current.billingPeriodDays === input.billingPeriodDays &&
      current.gracePeriodDays === input.gracePeriodDays;

    if (unchanged) {
      return false;
    }

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const next = {
      schemaVersion: 1 as const,
      isPublic: true as const,
      currencyCode: "PHP" as const,
      billingPeriodDays: input.billingPeriodDays,
      gracePeriodDays: input.gracePeriodDays,
      catalogVersion: nextVersion,
      catalogEffectiveAt: timestamp,
      basic: {
        tier: "basic" as const,
        priceInCentavos: input.basicPriceInCentavos,
        introPriceInCentavos: null,
        maxPublishedPackages: input.basicMaxPublishedPackages,
        maxPublishedAddonServices: input.basicMaxPublishedAddonServices,
        maxPackageGalleryImages: input.basicMaxPackageGalleryImages,
        discoveryBoostWeight: 0,
        analyticsLevel: "basic" as const,
      },
      premium: {
        tier: "premium" as const,
        priceInCentavos: input.premiumPriceInCentavos,
        introPriceInCentavos: input.premiumIntroPriceInCentavos,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: input.premiumMaxPackageGalleryImages,
        discoveryBoostWeight: input.premiumDiscoveryBoostWeight,
        analyticsLevel: "detailed" as const,
      },
      updatedAt: timestamp,
      updatedBy: administrator.uid,
    };

    if (snapshot.exists) {
      transaction.update(settingsReference, next);
    } else {
      transaction.create(settingsReference, {
        ...next,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_catalog_updated",
      description: "Updated provider subscription catalog pricing and feature limits.",
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      before: snapshot.exists ? current : null,
      after: {
        ...current,
        catalogVersion: nextVersion,
        billingPeriodDays: next.billingPeriodDays,
        gracePeriodDays: next.gracePeriodDays,
        basic: next.basic,
        premium: next.premium,
        updatedBy: administrator.uid,
      },
      createdAt: timestamp,
    });

    return true;
  });

  const saved = await getAdminProviderSubscriptionCatalog();
  return {catalog: saved, changed};
}
