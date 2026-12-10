import "server-only";

import {
  DEFAULT_BASIC_PLAN_ID,
  DEFAULT_PREMIUM_PLAN_ID,
  FIRESTORE_COLLECTIONS,
  MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS,
  MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS,
  PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
  SUBSCRIPTION_PLAN_ID_PATTERN,
  buildMirroredLegacyPlans,
  defaultProviderSubscriptionEntitlement,
  getCatalogPlans,
  normalizeProviderSubscriptionCatalog,
  resolveEffectiveSubscriptionFeatures,
  slugifySubscriptionPlanId,
  sortSubscriptionPlans,
  validateProviderSubscriptionCatalogUpdate,
  validateSubscriptionBillingDefaults,
  validateSubscriptionPlanInput,
  type ProviderSubscriptionCatalog,
  type ProviderSubscriptionEntitlement,
  type ProviderSubscriptionPlan,
} from "@feasta/shared-types";
import {FieldValue} from "firebase-admin/firestore";

import {adminDb} from "@/lib/firebase/admin";
import {requireAdmin} from "@/lib/auth/session";

import type {
  AdminProviderSubscriptionCatalog,
  AdminProviderSubscriptionCatalogWithUsage,
  AdminSubscriptionCatalogMutationResult,
  AdminSubscriptionPlanUsage,
  ArchiveAdminSubscriptionPlanInput,
  CreateAdminSubscriptionPlanInput,
  DeleteAdminSubscriptionPlanInput,
  ReactivateAdminSubscriptionPlanInput,
  UpdateAdminProviderSubscriptionCatalogInput,
  UpdateAdminProviderSubscriptionCatalogResult,
  UpdateAdminSubscriptionBillingDefaultsInput,
  UpdateAdminSubscriptionPlanInput,
} from "./admin-provider-subscription-types";

const ADMIN_LOGS_COLLECTION = "adminLogs";

function catalogReference() {
  return adminDb
    .collection(FIRESTORE_COLLECTIONS.appSettings)
    .doc(PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID);
}

function requireValidInternalReason(raw: unknown): string {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (reason.length < 8 || reason.length > 500) {
    throw new Error("Internal reason must be 8–500 characters.");
  }
  return reason;
}

function requireValidPlanId(raw: unknown): string {
  const planId = typeof raw === "string" ? raw.trim() : "";
  if (!SUBSCRIPTION_PLAN_ID_PATTERN.test(planId)) {
    throw new Error("Subscription plan ID is invalid.");
  }
  return planId;
}

function sanitizeCustomHighlights(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim().slice(0, 80))
    .filter((item) => item.length > 0)
    .slice(0, MAX_SUBSCRIPTION_PLAN_HIGHLIGHTS);
}

function resolveDocPlanId(data: Record<string, unknown>): string {
  const raw = typeof data.planId === "string" ? data.planId.trim() : "";
  if (raw.length > 0 && SUBSCRIPTION_PLAN_ID_PATTERN.test(raw)) {
    if (data.tier === "basic" && raw !== DEFAULT_BASIC_PLAN_ID) {
      return DEFAULT_BASIC_PLAN_ID;
    }
    return raw;
  }
  return data.tier === "premium" ? DEFAULT_PREMIUM_PLAN_ID : DEFAULT_BASIC_PLAN_ID;
}

function generateUniquePlanId(
  name: string,
  requestedPlanId: string | undefined,
  existingPlans: readonly ProviderSubscriptionPlan[],
): string {
  const usedIds = new Set(existingPlans.map((plan) => plan.planId));
  const candidateBase =
    typeof requestedPlanId === "string" &&
    SUBSCRIPTION_PLAN_ID_PATTERN.test(requestedPlanId.trim()) &&
    requestedPlanId.trim() !== DEFAULT_BASIC_PLAN_ID
      ? requestedPlanId.trim()
      : slugifySubscriptionPlanId(name);

  let base = candidateBase;
  if (!SUBSCRIPTION_PLAN_ID_PATTERN.test(base) || base === DEFAULT_BASIC_PLAN_ID) {
    base = `plan-${slugifySubscriptionPlanId(name) || "tier"}`.slice(0, 36);
    if (!SUBSCRIPTION_PLAN_ID_PATTERN.test(base)) {
      base = "custom-plan";
    }
  }

  if (!usedIds.has(base)) {
    return base;
  }

  for (let suffix = 2; suffix <= 99; suffix += 1) {
    const suffixed = `${base.slice(0, 36)}-${suffix}`;
    if (!usedIds.has(suffixed)) {
      return suffixed;
    }
  }

  return `${base.slice(0, 30)}-${Date.now().toString(36).slice(-6)}`;
}

function toIsoString(value: unknown): string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as {toDate?: () => Date}).toDate === "function"
  ) {
    return (value as {toDate: () => Date}).toDate().toISOString();
  }
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function mapEntitlementForUsage(
  providerId: string,
  data: Record<string, unknown> | undefined,
): ProviderSubscriptionEntitlement {
  const defaults = defaultProviderSubscriptionEntitlement(providerId);
  if (!data) return defaults;
  const tier = data.tier === "premium" ? "premium" : "basic";
  return {
    ...defaults,
    tier,
    planId: resolveDocPlanId(data),
    status:
      data.status === "grace" ||
      data.status === "lapsed" ||
      data.status === "active"
        ? data.status
        : "active",
    currentPeriodStartAt: toIsoString(data.currentPeriodStartAt),
    currentPeriodEndAt: toIsoString(data.currentPeriodEndAt),
    cancelAtPeriodEnd: data.cancelAtPeriodEnd === true,
  };
}

function buildPlanUsageMap(
  catalog: ProviderSubscriptionCatalog,
  entitlementEntries: ReadonlyArray<{
    id: string;
    data: Record<string, unknown>;
  }>,
  paymentDocs: ReadonlyArray<Record<string, unknown>>,
  verifiedProviderIds: ReadonlySet<string> = new Set(),
): Record<string, AdminSubscriptionPlanUsage> {
  const plans = getCatalogPlans(catalog);
  const usage: Record<string, AdminSubscriptionPlanUsage> = {};
  for (const plan of plans) {
    usage[plan.planId] = {
      activeSubscriberCount: 0,
      totalSubscriberCount: 0,
      paymentCount: 0,
      canDelete: plan.kind !== "free_base",
    };
  }

  const nowMs = Date.now();
  const entitlementByProviderId = new Map<string, Record<string, unknown>>();
  for (const {id, data} of entitlementEntries) {
    entitlementByProviderId.set(id, data);
    const storedPlanId = resolveDocPlanId(data);
    const storedEntry = usage[storedPlanId];
    if (storedEntry) {
      storedEntry.totalSubscriberCount += 1;
    }
  }

  const countedProviderIds = new Set<string>([
    ...verifiedProviderIds,
    ...entitlementByProviderId.keys(),
  ]);

  for (const providerId of countedProviderIds) {
    const rawEntitlement = entitlementByProviderId.get(providerId);
    const entitlement = mapEntitlementForUsage(providerId, rawEntitlement);
    const features = resolveEffectiveSubscriptionFeatures(
      catalog,
      entitlement,
      nowMs,
    );

    if (features.premiumFeaturesActive) {
      const paidEntry = usage[features.effectivePlanId];
      if (paidEntry) {
        paidEntry.activeSubscriberCount += 1;
      }
    } else if (
      verifiedProviderIds.has(providerId) ||
      (verifiedProviderIds.size === 0 && rawEntitlement !== undefined)
    ) {
      const basicEntry = usage[DEFAULT_BASIC_PLAN_ID];
      if (basicEntry) {
        basicEntry.activeSubscriberCount += 1;
        if (!rawEntitlement) {
          basicEntry.totalSubscriberCount += 1;
        }
      }
    }
  }

  for (const data of paymentDocs) {
    const rawPlanId = typeof data.planId === "string" ? data.planId.trim() : "";
    const planId =
      rawPlanId.length > 0 && SUBSCRIPTION_PLAN_ID_PATTERN.test(rawPlanId)
        ? rawPlanId
        : data.tier === "basic"
          ? DEFAULT_BASIC_PLAN_ID
          : DEFAULT_PREMIUM_PLAN_ID;
    const entry = usage[planId];
    if (!entry) continue;
    entry.paymentCount += 1;
  }

  for (const plan of plans) {
    const entry = usage[plan.planId];
    if (!entry) continue;
    entry.canDelete =
      plan.kind !== "free_base" &&
      entry.totalSubscriberCount === 0 &&
      entry.paymentCount === 0;
  }

  return usage;
}

async function computePlanUsage(
  catalog: ProviderSubscriptionCatalog,
): Promise<Record<string, AdminSubscriptionPlanUsage>> {
  const [providersSnap, entitlementsSnap, paymentsSnap] = await Promise.all([
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providers)
      .limit(1000)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
      .limit(1000)
      .get(),
    adminDb
      .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
      .limit(2000)
      .get(),
  ]);

  const verifiedProviderIds = new Set<string>();
  for (const doc of providersSnap.docs) {
    const data = doc.data() as Record<string, unknown>;
    if (
      data.isDeleted !== true &&
      data.verificationStatus === "approved" &&
      data.isActive !== false
    ) {
      verifiedProviderIds.add(doc.id);
    }
  }

  return buildPlanUsageMap(
    catalog,
    entitlementsSnap.docs.map((doc) => ({
      id: doc.id,
      data: doc.data() as Record<string, unknown>,
    })),
    paymentsSnap.docs.map((doc) => doc.data() as Record<string, unknown>),
    verifiedProviderIds,
  );
}

function normalizeFeaturedFlags(
  plans: readonly ProviderSubscriptionPlan[],
  preferredFeaturedPlanId?: string | null,
): ProviderSubscriptionPlan[] {
  const sorted = sortSubscriptionPlans(plans);
  const activePaid = sorted.filter(
    (plan) => plan.kind === "paid" && plan.status === "active",
  );
  let featuredId: string | null = null;
  if (
    preferredFeaturedPlanId &&
    activePaid.some((plan) => plan.planId === preferredFeaturedPlanId)
  ) {
    featuredId = preferredFeaturedPlanId;
  } else {
    const existingFeatured = activePaid.find((plan) => plan.isFeatured);
    featuredId = existingFeatured?.planId ?? activePaid[0]?.planId ?? null;
  }

  return sorted.map((plan) => ({
    ...plan,
    isFeatured:
      plan.kind === "paid" &&
      plan.status === "active" &&
      plan.planId === featuredId,
  }));
}

function buildCatalogWritePayload(input: {
  plans: readonly ProviderSubscriptionPlan[];
  billingPeriodDays: number;
  gracePeriodDays: number;
  nextVersion: number;
  adminUid: string;
  timestamp: FieldValue;
}) {
  const orderedPlans = sortSubscriptionPlans(input.plans);
  const mirrored = buildMirroredLegacyPlans(orderedPlans);

  return {
    schemaVersion: 2 as const,
    isPublic: true as const,
    currencyCode: "PHP" as const,
    billingPeriodDays: input.billingPeriodDays,
    gracePeriodDays: input.gracePeriodDays,
    catalogVersion: input.nextVersion,
    catalogEffectiveAt: input.timestamp,
    basic: mirrored.basic,
    premium: mirrored.premium,
    plans: orderedPlans,
    updatedAt: input.timestamp,
    updatedBy: input.adminUid,
  };
}

export async function getAdminProviderSubscriptionCatalog(): Promise<AdminProviderSubscriptionCatalog> {
  const snapshot = await catalogReference().get();
  return normalizeProviderSubscriptionCatalog(
    snapshot.data() as Record<string, unknown> | undefined,
  );
}

export async function getAdminProviderSubscriptionCatalogWithUsage(): Promise<AdminProviderSubscriptionCatalogWithUsage> {
  const catalog = await getAdminProviderSubscriptionCatalog();
  const planUsageById = await computePlanUsage(catalog);
  return {catalog, planUsageById};
}

export async function createAdminSubscriptionPlan(
  input: CreateAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  const administrator = await requireAdmin();
  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );
    const currentPlans = getCatalogPlans(current);
    const resolvedPlanId = generateUniquePlanId(
      input.name,
      input.planId,
      currentPlans,
    );
    const normalizedInput = {
      ...input,
      planId: resolvedPlanId,
    };

    const validationError = validateSubscriptionPlanInput(
      normalizedInput,
      currentPlans,
      "create",
    );
    if (validationError) {
      throw new Error(validationError);
    }

    const planId = resolvedPlanId;
    const name = input.name.trim();
    const newPlan: ProviderSubscriptionPlan = {
      planId,
      name,
      tagline: input.tagline.trim(),
      description:
        typeof input.description === "string" && input.description.trim().length > 0
          ? input.description.trim()
          : null,
      kind: "paid",
      status: "active",
      displayOrder: input.displayOrder,
      isFeatured: input.isFeatured === true,
      priceInCentavos: input.priceInCentavos,
      introPriceInCentavos: input.introPriceInCentavos,
      maxPublishedPackages: input.maxPublishedPackages,
      maxPublishedAddonServices: input.maxPublishedAddonServices,
      maxPackageGalleryImages: input.maxPackageGalleryImages,
      discoveryBoostWeight: input.discoveryBoostWeight,
      analyticsLevel: input.analyticsLevel,
      showVerifiedBadge: input.showVerifiedBadge === true,
      badgeLabel:
        input.showVerifiedBadge === true
          ? (typeof input.badgeLabel === "string" &&
            input.badgeLabel.trim().length > 0
              ? input.badgeLabel.trim()
              : name)
          : null,
      customHighlights: sanitizeCustomHighlights(input.customHighlights),
    };

    const nextPlans = normalizeFeaturedFlags(
      [...currentPlans, newPlan],
      newPlan.isFeatured ? newPlan.planId : undefined,
    );

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: nextPlans,
      billingPeriodDays: current.billingPeriodDays,
      gracePeriodDays: current.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_plan_created",
      description: `Created provider subscription plan "${name}" (${planId}).`,
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      planId,
      before: null,
      after: newPlan,
      createdAt: timestamp,
    });

    return true;
  });

  const result = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...result, changed};
}

export async function updateAdminSubscriptionPlan(
  input: UpdateAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  const administrator = await requireAdmin();
  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );
    const currentPlans = getCatalogPlans(current);

    const validationError = validateSubscriptionPlanInput(
      input,
      currentPlans,
      "update",
    );
    if (validationError) {
      throw new Error(validationError);
    }

    const planId = input.planId.trim();
    const existing = currentPlans.find((plan) => plan.planId === planId);
    if (!existing) {
      throw new Error(`Subscription plan "${planId}" was not found.`);
    }

    const isFreeBase = existing.kind === "free_base";
    const name = input.name.trim();
    const updatedPlan: ProviderSubscriptionPlan = {
      planId: existing.planId,
      name,
      tagline: input.tagline.trim(),
      description:
        typeof input.description === "string" && input.description.trim().length > 0
          ? input.description.trim()
          : null,
      kind: existing.kind,
      status: isFreeBase ? "active" : existing.status,
      displayOrder: isFreeBase ? 0 : input.displayOrder,
      isFeatured:
        !isFreeBase && existing.status === "active" && input.isFeatured === true,
      priceInCentavos: input.priceInCentavos,
      introPriceInCentavos: isFreeBase ? null : input.introPriceInCentavos,
      maxPublishedPackages: input.maxPublishedPackages,
      maxPublishedAddonServices: input.maxPublishedAddonServices,
      maxPackageGalleryImages: input.maxPackageGalleryImages,
      discoveryBoostWeight: isFreeBase ? 0 : input.discoveryBoostWeight,
      analyticsLevel: isFreeBase ? "basic" : input.analyticsLevel,
      showVerifiedBadge: !isFreeBase && input.showVerifiedBadge === true,
      badgeLabel:
        !isFreeBase && input.showVerifiedBadge === true
          ? (typeof input.badgeLabel === "string" &&
            input.badgeLabel.trim().length > 0
              ? input.badgeLabel.trim()
              : name)
          : null,
      customHighlights: sanitizeCustomHighlights(input.customHighlights),
    };

    const nextRawPlans = currentPlans.map((plan) =>
      plan.planId === planId ? updatedPlan : plan,
    );
    const nextPlans = normalizeFeaturedFlags(
      nextRawPlans,
      updatedPlan.isFeatured ? updatedPlan.planId : undefined,
    );

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: nextPlans,
      billingPeriodDays: current.billingPeriodDays,
      gracePeriodDays: current.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_plan_updated",
      description: `Updated provider subscription plan "${name}" (${planId}).`,
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      planId,
      before: existing,
      after: updatedPlan,
      createdAt: timestamp,
    });

    return true;
  });

  const result = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...result, changed};
}

export async function archiveAdminSubscriptionPlan(
  input: ArchiveAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  const administrator = await requireAdmin();
  const planId = requireValidPlanId(input.planId);
  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );
    const currentPlans = getCatalogPlans(current);
    const target = currentPlans.find((plan) => plan.planId === planId);

    if (!target) {
      throw new Error(`Subscription plan "${planId}" was not found.`);
    }
    if (target.kind === "free_base") {
      throw new Error("The base Basic plan cannot be archived.");
    }
    if (target.status === "archived") {
      return false;
    }

    const updatedTarget: ProviderSubscriptionPlan = {
      ...target,
      status: "archived",
      isFeatured: false,
    };
    const nextPlans = normalizeFeaturedFlags(
      currentPlans.map((plan) =>
        plan.planId === planId ? updatedTarget : plan,
      ),
    );

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: nextPlans,
      billingPeriodDays: current.billingPeriodDays,
      gracePeriodDays: current.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_plan_archived",
      description: `Archived provider subscription plan "${target.name}" (${planId}). Existing subscribers keep their limits until period end.`,
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      planId,
      before: target,
      after: updatedTarget,
      createdAt: timestamp,
    });

    return true;
  });

  const result = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...result, changed};
}

export async function reactivateAdminSubscriptionPlan(
  input: ReactivateAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  const administrator = await requireAdmin();
  const planId = requireValidPlanId(input.planId);
  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );
    const currentPlans = getCatalogPlans(current);
    const target = currentPlans.find((plan) => plan.planId === planId);

    if (!target) {
      throw new Error(`Subscription plan "${planId}" was not found.`);
    }
    if (target.status === "active") {
      return false;
    }

    const activePaidCount = currentPlans.filter(
      (plan) => plan.kind === "paid" && plan.status === "active",
    ).length;
    if (activePaidCount >= MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS) {
      throw new Error(
        `You can have at most ${MAX_ACTIVE_PAID_SUBSCRIPTION_PLANS} active paid plans at once. Archive another plan first.`,
      );
    }

    const updatedTarget: ProviderSubscriptionPlan = {
      ...target,
      status: "active",
    };
    const nextPlans = normalizeFeaturedFlags(
      currentPlans.map((plan) =>
        plan.planId === planId ? updatedTarget : plan,
      ),
    );

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: nextPlans,
      billingPeriodDays: current.billingPeriodDays,
      gracePeriodDays: current.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_plan_reactivated",
      description: `Reactivated provider subscription plan "${target.name}" (${planId}).`,
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      planId,
      before: target,
      after: updatedTarget,
      createdAt: timestamp,
    });

    return true;
  });

  const result = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...result, changed};
}

export async function deleteAdminSubscriptionPlan(
  input: DeleteAdminSubscriptionPlanInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  const administrator = await requireAdmin();
  const planId = requireValidPlanId(input.planId);
  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const [snapshot, entitlementsSnap, paymentsSnap] = await Promise.all([
      transaction.get(settingsReference),
      transaction.get(
        adminDb
          .collection(FIRESTORE_COLLECTIONS.providerSubscriptions)
          .limit(1000),
      ),
      transaction.get(
        adminDb
          .collection(FIRESTORE_COLLECTIONS.providerSubscriptionPayments)
          .limit(2000),
      ),
    ]);

    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );
    const currentPlans = getCatalogPlans(current);
    const target = currentPlans.find((plan) => plan.planId === planId);

    if (!target) {
      throw new Error(`Subscription plan "${planId}" was not found.`);
    }
    if (target.kind === "free_base") {
      throw new Error("The base Basic plan cannot be deleted.");
    }

    const usageMap = buildPlanUsageMap(
      current,
      entitlementsSnap.docs.map((doc) => ({
        id: doc.id,
        data: doc.data() as Record<string, unknown>,
      })),
      paymentsSnap.docs.map((doc) => doc.data() as Record<string, unknown>),
    );
    const usage = usageMap[planId];
    if (usage && !usage.canDelete) {
      throw new Error(
        `"${target.name}" has existing subscriber or payment records and cannot be deleted. Archive it instead so existing providers keep their limits until period end.`,
      );
    }

    const remainingPlans = normalizeFeaturedFlags(
      currentPlans.filter((plan) => plan.planId !== planId),
    );
    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: remainingPlans,
      billingPeriodDays: current.billingPeriodDays,
      gracePeriodDays: current.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_plan_deleted",
      description: `Deleted unused provider subscription plan "${target.name}" (${planId}).`,
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      planId,
      before: target,
      after: null,
      createdAt: timestamp,
    });

    return true;
  });

  const result = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...result, changed};
}

export async function updateAdminSubscriptionBillingDefaults(
  input: UpdateAdminSubscriptionBillingDefaultsInput,
): Promise<AdminSubscriptionCatalogMutationResult> {
  const administrator = await requireAdmin();
  const validationError = validateSubscriptionBillingDefaults(input);
  if (validationError) {
    throw new Error(validationError);
  }
  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );

    if (
      snapshot.exists &&
      current.billingPeriodDays === input.billingPeriodDays &&
      current.gracePeriodDays === input.gracePeriodDays
    ) {
      return false;
    }

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: getCatalogPlans(current),
      billingPeriodDays: input.billingPeriodDays,
      gracePeriodDays: input.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
        createdAt: timestamp,
        createdBy: administrator.uid,
      });
    }

    transaction.create(adminDb.collection(ADMIN_LOGS_COLLECTION).doc(), {
      actorId: administrator.uid,
      actorRole: "admin",
      action: "provider_subscription_billing_defaults_updated",
      description: "Updated shared provider subscription billing period and grace period.",
      targetCollection: FIRESTORE_COLLECTIONS.appSettings,
      targetId: PROVIDER_SUBSCRIPTION_CATALOG_DOC_ID,
      source: "web_admin",
      reason,
      before: {
        billingPeriodDays: current.billingPeriodDays,
        gracePeriodDays: current.gracePeriodDays,
      },
      after: {
        billingPeriodDays: input.billingPeriodDays,
        gracePeriodDays: input.gracePeriodDays,
      },
      createdAt: timestamp,
    });

    return true;
  });

  const result = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...result, changed};
}

export async function updateAdminProviderSubscriptionCatalog(
  input: UpdateAdminProviderSubscriptionCatalogInput,
): Promise<UpdateAdminProviderSubscriptionCatalogResult> {
  const administrator = await requireAdmin();

  const validationError = validateProviderSubscriptionCatalogUpdate(input);
  if (validationError) {
    throw new Error(validationError);
  }

  const reason = requireValidInternalReason(input.internalReason);
  const settingsReference = catalogReference();

  const changed = await adminDb.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(settingsReference);
    const current = normalizeProviderSubscriptionCatalog(
      snapshot.data() as Record<string, unknown> | undefined,
    );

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

    const currentPlans = getCatalogPlans(current);
    const updatedPlans = currentPlans.map((plan) => {
      if (plan.kind === "free_base") {
        return {
          ...plan,
          priceInCentavos: input.basicPriceInCentavos,
          maxPublishedPackages: input.basicMaxPublishedPackages,
          maxPublishedAddonServices: input.basicMaxPublishedAddonServices,
          maxPackageGalleryImages: input.basicMaxPackageGalleryImages,
        };
      }
      if (plan.planId === DEFAULT_PREMIUM_PLAN_ID) {
        return {
          ...plan,
          priceInCentavos: input.premiumPriceInCentavos,
          introPriceInCentavos: input.premiumIntroPriceInCentavos,
          maxPackageGalleryImages: input.premiumMaxPackageGalleryImages,
          discoveryBoostWeight: input.premiumDiscoveryBoostWeight,
        };
      }
      return plan;
    });

    const timestamp = FieldValue.serverTimestamp();
    const nextVersion = snapshot.exists ? current.catalogVersion + 1 : 1;
    const nextPayload = buildCatalogWritePayload({
      plans: updatedPlans,
      billingPeriodDays: input.billingPeriodDays,
      gracePeriodDays: input.gracePeriodDays,
      nextVersion,
      adminUid: administrator.uid,
      timestamp,
    });

    if (snapshot.exists) {
      transaction.update(settingsReference, nextPayload);
    } else {
      transaction.create(settingsReference, {
        ...nextPayload,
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
        billingPeriodDays: nextPayload.billingPeriodDays,
        gracePeriodDays: nextPayload.gracePeriodDays,
        basic: nextPayload.basic,
        premium: nextPayload.premium,
        plans: nextPayload.plans,
        updatedBy: administrator.uid,
      },
      createdAt: timestamp,
    });

    return true;
  });

  const saved = await getAdminProviderSubscriptionCatalogWithUsage();
  return {...saved, changed};
}
