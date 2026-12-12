import {isCurrentCustomerPackageV2, isV2PaymentPolicyValid,
  isCustomerProviderV2, isPackageWithinProviderV2} from "@feasta/shared-types/customer-package-v2";
import {parseActiveOfferingDiscount} from "@feasta/shared-types/provider-discount";
import {isDeepStrictEqual} from "node:util";
import type {Transaction} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";
import {parsePrivatePackageOccasions, type GlobalOccasion} from "@feasta/shared-types/provider-package-v2";
import {db} from "../shared/firestore.js";
import {isProviderPubliclyEligible} from "../shared/constants.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {requireMaintenanceOpen} from "../shared/maintenance.js";
import {requireActiveServiceCategoryInTransaction} from "../shared/service-category-policy.js";
import {resolveOccasionV2} from "./occasion-v2-validation.js";
import {projectPublicOccasionV2} from "./provider-package-v2-public-occasion-contract.js";
import {parseV2DraftWrite} from "./provider-package-drafts-v2.js";
import {exact, documentId, positiveRevision} from "./v2-validation.js";
const fields = ["name", "description", "serviceCategoryCode", "price", "serviceOptions",
  "themeOptions", "paymentPolicy", "fullPaymentAllowed", "customAmountAllowed", "depositPercentage", "minimumGuests", "maximumGuests",
  "imageUrl", "imageUrls", "foodInclusions", "decorInclusions", "furnitureInclusions",
  "serviceInclusions", "occasionSchemaVersion", "occasionScope", "occasionIds",
  "offerSchemaVersion",
  "sharedContractVersion", "offerStructure", "packageStyle", "pricingModel", "equipmentInclusions", "foodChoiceGroups", "maxDropOffOrderQuantity"];
function unavailable(): never {
  throw new HttpsError("failed-precondition", "This package is unavailable or changed. Reload it.",
    {reason: "PACKAGE_V2_UNAVAILABLE"});
}
/** Every mutable authority and package must be in the caller's transaction read set. */
export async function requireCustomerPackageV2(tx: Transaction,
  data: Record<string, unknown>, intent: "discovery" | "booking") {
  if (data.sharedContractVersion !== 2 || data.occasionSchemaVersion !== 2 ||
      data.offerSchemaVersion !== 2 || data.status !== "published" || data.isActive !== true ||
      data.isPublished !== true || data.providerPubliclyVisible !== true ||
      data.isDeleted !== false ||
      !data.publishedAt) unavailable();
  positiveRevision(data.revision, "CONFIG_UNAVAILABLE");
  const providerId = documentId(data.providerId, "CONFIG_UNAVAILABLE");
  const policy = (await tx.get(db.doc("contractPolicies/providerPackageV2"))).data();
  const environment = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT;
  if (!environment || !policy || policy.effectiveEnvironment !== environment ||
      policy.featureGates?.customerDiscovery !== true ||
      intent === "booking" && policy.featureGates?.customerBooking !== true) unavailable();
  positiveRevision(policy.revision, "CONFIG_UNAVAILABLE");
  await requireMaintenanceOpen(tx, db, intent === "booking" ? "intake" : "publication");
  const provider = (await tx.get(db.doc("providers/" + providerId))).data();
  const ownerId = documentId(provider?.ownerId, "CONFIG_UNAVAILABLE");
  const owner = (await tx.get(db.doc("users/" + ownerId))).data();
  if (!provider || !owner ||
      !isProviderPubliclyEligible({...provider, id: providerId}, owner) ||
      !isCustomerProviderV2(providerId, provider, owner) || !isPackageWithinProviderV2(data, provider)) unavailable();
  const payment = (await tx.get(db.doc("appSettings/platform"))).data();
  if (!isV2PaymentPolicyValid(data, payment)) unavailable();
  const catalog = (await tx.get(db.doc("occasionCatalog/current"))).data();
  if (catalog?.activationState !== "stable") unavailable();
  const category = String(data.serviceCategoryCode);
  await requireActiveServiceCategoryInTransaction(tx, category, "catering", "serviceCategoryCode");
  const rows = await tx.get(db.collection("occasions").where("active", "==", true).limit(1001));
  if (rows.size > 1000) unavailable();
  const occasions = rows.docs.map(doc => {
    projectPublicOccasionV2(doc.id, doc.data()); return doc.data() as GlobalOccasion;
  });
  const approved = occasions.filter(o => o.active === true &&
    o.moderationState === "approved" &&
    o.applicableServiceCategoryCodes.includes(category)).map(o => o.id);
  const resolved = resolveOccasionV2({occasionSchemaVersion: 2,
    occasionScope: data.occasionScope, occasionIds: data.occasionIds}, {
    catalog: occasions, serviceCategoryCode: category,
    approvedOccasionIds: approved,
    approvedActiveCategoryCodes: provider.serviceCategories,
    eligibilityMode: "global",
    catalogRevision: positiveRevision(catalog.revision, "CONFIG_UNAVAILABLE"),
    providerEligibilityRevision: 1,
    maxSpecificOccasions: policy.maxSpecificOccasions}, String(data.eventType));
  for (const field of ["eventType", "occasionMatchIds", "occasionCatalogRevision",
    "providerEligibilityRevision", "occasionEligibilityState"] as const) {
    if (!isDeepStrictEqual(data[field], resolved[field])) unavailable();
  }
  if (!isCurrentCustomerPackageV2(data, {enabled: true,
    catalogRevision: catalog.revision, providerEligibilityRevision: 1,
    maxSpecificOccasions: policy.maxSpecificOccasions, maxThemeImages: policy.maxThemeImages,
    approvedOccasionIds: approved,
    approvedCategoryCodes: provider.serviceCategories, catalog: occasions.map(o => ({...o}))})) unavailable();
  const input = Object.fromEntries(fields.filter(k => Object.hasOwn(data, k))
    .map(k => [k, data[k]]));
  const parsed = parseV2DraftWrite({...input, idempotencyKey: "server_customer_read_v2"}, false, {allowEmptyDescription: true});
  const activeDiscount = parseActiveOfferingDiscount(data.activeDiscount);
  return {...parsed.base, ...parsed.offer, ...resolved, sharedContractVersion: 2,
    ...(data.offerStructure !== undefined ? {offerStructure: data.offerStructure} : {}),
    ...(data.packageStyle !== undefined ? {packageStyle: data.packageStyle} : {}),
    ...(activeDiscount ? {activeDiscount} : {}),
    providerId, revision: data.revision, publishedAt: data.publishedAt, status: "published", isActive: true, isPublished: true,
    providerPubliclyVisible: true, isDeleted: false,
    paymentTermsSchemaVersion: data.paymentTermsSchemaVersion,
    balanceDueHoursBeforeEvent: data.balanceDueHoursBeforeEvent};
}
/** Public allowlisted projection; never returns private drafts or authority documents. */
export const getCustomerPackageV2 = onCall({...appCheckCallableOptions, timeoutSeconds: 30},
  async request => {
    await enforceCallableRateLimit(request,
      {scope: "packages.customerV2", limit: 120, windowSeconds: 60});
    const input = exact(request.data, ["packageId"], [], "UNKNOWN_FIELD");
    const id = documentId(input.packageId, "UNKNOWN_FIELD");
    return db.runTransaction(async tx => {
      const snapshot = await tx.get(db.doc("packages/" + id));
      if (!snapshot.exists) unavailable();
      const verified = await requireCustomerPackageV2(tx, snapshot.data()!, "discovery");
      let customOccasionLabels: string[] = [];
      if (verified.occasionScope === "specific" && verified.occasionMatchIds.includes("other")) {
        const customSnap = await tx.get(
          db.collection("providers").doc(verified.providerId).collection("packagePrivateOccasions").doc(id),
        );
        const rawLabels = customSnap.exists ? customSnap.get("labels") : null;
        if (Array.isArray(rawLabels) && rawLabels.length > 0) {
          try { customOccasionLabels = parsePrivatePackageOccasions(rawLabels); }
          catch { customOccasionLabels = []; }
        }
      }
      return {
        packageId: id,
        package: customOccasionLabels.length > 0
          ? {...verified, customOccasionLabels}
          : verified,
      };
    });
  });
