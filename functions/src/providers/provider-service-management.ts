import type {Transaction} from "firebase-admin/firestore";
import {
  offerNameError, offerDescriptionError, serviceGuestLimitsError,
} from "./service-offer-policy.js";
import {prepareUniqueServiceName} from "./service-name-uniqueness.js";
import {parseServicePrice as parsePrice} from "./service-price.js";
import {requireMaintenanceOpen, recordMaintenanceAdmission} from "../shared/maintenance.js";
import {
  HttpsError,
  onCall,
} from "firebase-functions/v2/https";

import {
  writeAuditLogInTransaction,
} from "../shared/audit.js";
import {
  requireAuth,
} from "../shared/auth.js";
import {
  requireRole,
} from "../shared/authorization.js";
import {
  cloudinarySecrets,
  verifyProviderServiceImage,
  verifyServicePortfolioImage,
} from "../shared/cloudinary.js";
import {
  isApprovedProviderForOperations,
  USER_ROLES,
  type ProviderServiceType,
} from "../shared/constants.js";
import {
  db,
} from "../shared/firestore.js";
import {
  isServiceCategoryCode,
  requireActiveServiceCategoryInTransaction,
} from "../shared/service-category-policy.js";
import {
  appCheckCallableOptions,
} from "../shared/function-options.js";
import {
  enforceCallableRateLimit,
} from "../shared/rate-limit.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";
import {stableOccasionPublicationGeneration} from "../packages/occasion-publication-generation.js";
import {PACKAGE_ACTIVE_CUSTOMER_BOOKING_STATUSES} from "../packages/package-domain.js";

import {parseFreelanceServiceDetails, supportsServicePackageDetails, type FreelanceServiceDetails} from "@feasta/shared-types/freelance-service-details";
import {assertProviderCanPublishAddonService} from "../provider-subscription/provider-subscription-domain.js";
import {
  applyOfferingDiscountDetachInTransaction,
  readOfferingDiscountForDetach,
} from "../discounts/provider-discount-management.js";

const COLLECTIONS = {
  providers: "providers",
  addons: "addons",
  providerRequests: "providerRequests",
} as const;

const ADDON_PRICING_TYPES = [
  "fixed",
  "per_guest",
  "per_hour",
  "per_unit",
  "custom_quote",
] as const;

type AddonPricingType =
  (typeof ADDON_PRICING_TYPES)[number];

type ServiceInput = {
  minimumGuests: number | null;
  maximumGuests: number | null;
  name: string;
  description: string;
  freelanceDetails?: FreelanceServiceDetails | null;
  category: string;
  pricingType: AddonPricingType;
  price: number | null;
  imageUrl: string | null;
  imagePublicId: string | null;
};

type OwnedProvider = {
  id: string;
  ownerId: string;
  data: Record<string, unknown>;
  providerServiceType: ProviderServiceType;
  serviceCategories: readonly string[];
};

const CREATE_FIELDS = [
  "serviceId",
  "name",
  "description",
  "freelanceDetails",
  "portfolio",
  "category",
  "pricingType",
  "price",
  "minimumGuests", "maximumGuests",
  "imageUrl",
  "imagePublicId",
] as const;

const UPDATE_FIELDS = [
  ...CREATE_FIELDS,
  "expectedRevision",
] as const;

const SERVICE_ID_FIELDS = [
  "serviceId",
] as const;

/* ========================================================================== */
/* CREATE                                                                     */
/* ========================================================================== */

export const createProviderService = onCall(
  {
    ...appCheckCallableOptions,
    secrets: cloudinarySecrets,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor =
      requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "services.createProviderService",
        limit: 20,
        windowSeconds: 60 * 60,
      },
    );

    const rawInput =
      requireObject(request.data);

    rejectUnknownFields(
      rawInput,
      CREATE_FIELDS,
    );

    const serviceId =
    requireDocumentId(
      rawInput.serviceId,
      "serviceId",
    );

    const provider =
      await requireOwnedServiceProvider(
        actor.uid,
      );

    const input =
      parseServiceInput(rawInput, provider);

    assertServiceCategoryEnabledForProvider(
      provider,
      input.category,
    );

    const portfolio = await resolveServicePortfolio(rawInput.portfolio, provider, serviceId);
    if (portfolio) {
      const cover = portfolio.photos.find((photo) => photo.id === portfolio.coverAssetId);
      input.imageUrl = cover?.thumbnailUrl ?? null;
      input.imagePublicId = cover?.publicId ?? null;
    } else {
      await verifyProviderServiceImage({
        ownerId: actor.uid, serviceId, url: input.imageUrl,
        publicId: input.imagePublicId, maximumBytes: 5 * 1024 * 1024,
      });
    }

    const reference =
      db
        .collection(COLLECTIONS.addons)
        .doc(serviceId);

    await db.runTransaction(
      async (transaction) => {
        await requireActiveServiceCategoryInTransaction(
          transaction,
          input.category,
          provider.providerServiceType,
          "category",
        );

        const commitName=await prepareUniqueServiceName(
          transaction,db,provider.id,input.name,serviceId,
        );
        const serviceData = {
          revision: 1,
          ...(portfolio ? {portfolio} : {}),
          ...(input.freelanceDetails ? {freelanceDetails: input.freelanceDetails} : {}),
          providerId:
            provider.id,

          ownerId:
            actor.uid,

          name:
            input.name,

          description:
            input.description,

          category:
            input.category,

          pricingType:
            input.pricingType,

          price:
            input.price,
          minimumGuests: input.minimumGuests, maximumGuests: input.maximumGuests,

          imageUrl:
            input.imageUrl,

          imagePublicId:
            input.imagePublicId,

          status:
            "draft",

          isActive:
            false,

          isAvailable:
            false,

          isPublished:
            false,

          isDeleted:
            false,

          createdAt:
            serverTimestamp(),

          updatedAt:
            serverTimestamp(),
        };

        commitName();
        transaction.create(
          reference,
          serviceData,
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId:
              actor.uid,

            actorRole:
              USER_ROLES.provider,

            action:
              "provider_service.created",

            targetCollection:
              COLLECTIONS.addons,

            targetId:
              reference.id,

            source:
              "cloud_function",

            before:
              null,

            after: {
              status:
                "draft",

              category:
                input.category,

              pricingType:
                input.pricingType,

              price:
                input.price, minimumGuests: input.minimumGuests, maximumGuests: input.maximumGuests,
            },

            metadata: {
              providerId:
                provider.id,
            },
          },
        );
      },
    );

    return {
      success: true,
      serviceId: reference.id,
      status: "draft",
    };
  },
);

/* ========================================================================== */
/* UPDATE                                                                     */
/* ========================================================================== */

export const updateProviderService = onCall(
  {
    ...appCheckCallableOptions,
    secrets: cloudinarySecrets,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor =
      requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "services.updateProviderService",
        limit: 60,
        windowSeconds: 60 * 60,
      },
    );

    const rawInput =
      requireObject(request.data);

    rejectUnknownFields(
      rawInput,
      UPDATE_FIELDS,
    );

    const serviceId =
      requireDocumentId(
        rawInput.serviceId,
        "serviceId",
      );

    const provider =
      await requireOwnedServiceProvider(
        actor.uid,
      );

    const input =
      parseServiceInput(rawInput, provider);

    const portfolio = await resolveServicePortfolio(rawInput.portfolio, provider, serviceId);
    if (portfolio) {
      const cover = portfolio.photos.find((photo) => photo.id === portfolio.coverAssetId);
      input.imageUrl = cover?.thumbnailUrl ?? null;
      input.imagePublicId = cover?.publicId ?? null;
    } else {
      await verifyProviderServiceImage({
        ownerId: actor.uid, serviceId, url: input.imageUrl,
        publicId: input.imagePublicId, maximumBytes: 5 * 1024 * 1024,
      });
    }

    const reference =
      db
        .collection(COLLECTIONS.addons)
        .doc(serviceId);

    await db.runTransaction(
      async (transaction) => {
        const snapshot =
          await transaction.get(
            reference,
          );

        if (!snapshot.exists) {
          throw new HttpsError(
            "not-found",
            "The event service does not exist.",
          );
        }

        const current =
          snapshot.data() ?? {};

        assertOwnedService(
          current,
          provider.id,
          actor.uid,
        );

        if (
          current.isDeleted === true
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Deleted event services cannot be modified.",
          );
        }

        if (
          current.status !== "draft"
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Only draft event services can be edited.",
          );
        }

        const revision = typeof current.revision === "number" ? current.revision : 0;
        if (rawInput.expectedRevision !== undefined && rawInput.expectedRevision !== revision) {
          throw new HttpsError("aborted", "This service changed. Reopen the editor before saving.");
        }
        const preserveCover = !portfolio && current.portfolio !== undefined;
        assertServiceCategoryEnabledForProvider(provider,input.category);
        await requireActiveServiceCategoryInTransaction(
          transaction,input.category,provider.providerServiceType,"category",
        );
        const commitName=await prepareUniqueServiceName(
          transaction,db,provider.id,input.name,serviceId,
        );
        commitName();
        transaction.update(
          reference,
          {
            name:
              input.name,

            description:
              input.description,

            revision: revision + 1,
            ...(portfolio ? {portfolio} : {}),
            ...(input.freelanceDetails !== undefined ? {freelanceDetails: input.freelanceDetails} :
              !supportsServicePackageDetails(provider.data.businessRegistrationType, input.category) && current.freelanceDetails
                ? {freelanceDetails: null} : {}),

            category:
              input.category,

            pricingType:
              input.pricingType,

            price:
              input.price,
            minimumGuests: input.minimumGuests, maximumGuests: input.maximumGuests,

            ...(preserveCover ? {} : {imageUrl: input.imageUrl, imagePublicId: input.imagePublicId}),

            updatedAt:
              serverTimestamp(),
          },
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId:
              actor.uid,

            actorRole:
              USER_ROLES.provider,

            action:
              "provider_service.updated",

            targetCollection:
              COLLECTIONS.addons,

            targetId:
              serviceId,

            source:
              "cloud_function",

            before: {
              name:
                current.name ?? null,

              category:
                current.category ?? null,

              pricingType:
                current.pricingType ?? null,

              price:
                current.price ?? null,
            },

            after: {
              name:
                input.name,

              category:
                input.category,

              pricingType:
                input.pricingType,

              price:
                input.price, minimumGuests: input.minimumGuests, maximumGuests: input.maximumGuests,
            },

            metadata: {
              providerId:
                provider.id,
            },
          },
        );
      },
    );

    return {
      success: true,
      serviceId,
      status: "draft",
    };
  },
);

/* ========================================================================== */
/* PUBLISH                                                                    */
/* ========================================================================== */

export const publishProviderService = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor =
      requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "services.publishProviderService",
        limit: 30,
        windowSeconds: 60 * 60,
      },
    );

    const rawInput =
      requireObject(request.data);

    rejectUnknownFields(
      rawInput,
      SERVICE_ID_FIELDS,
    );

    const serviceId =
      requireDocumentId(
        rawInput.serviceId,
        "serviceId",
      );

    const provider =
      await requireOwnedServiceProvider(
        actor.uid,
      );

    if (
      !isApprovedProviderForOperations(
        provider.data,
      )
    ) {
      throw new HttpsError(
        "failed-precondition",
        "Your provider account must be approved and active before publishing event services.",
      );
    }

    const providerRef = db
      .collection(COLLECTIONS.providers)
      .doc(provider.id);

    const reference =
      db
        .collection(COLLECTIONS.addons)
        .doc(serviceId);

    await db.runTransaction(
      async (transaction) => {
        const [providerSnapshot, snapshot] = await Promise.all([
          transaction.get(providerRef),
          transaction.get(reference),
        ]);

        const liveProviderData = providerSnapshot.data();
        if (
          !providerSnapshot.exists ||
          liveProviderData?.ownerId !== actor.uid ||
          !isApprovedProviderForOperations(liveProviderData)
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Your provider account must be approved and active before publishing event services.",
          );
        }

        if (!snapshot.exists) {
          throw new HttpsError(
            "not-found",
            "The event service does not exist.",
          );
        }

        const current =
          snapshot.data() ?? {};

        assertOwnedService(
          current,
          provider.id,
          actor.uid,
        );

        if (
          current.isDeleted === true
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Deleted event services cannot be published.",
          );
        }

        if (
          current.status !== "draft"
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Only draft event services can be published.",
          );
        }

        const commitSubscriptionProjection =
          await assertProviderCanPublishAddonService({
            transaction,
            db,
            providerId: provider.id,
            serviceAlreadyPublished: false,
          });

        const category =
          parseServiceCategory(
            current.category,
          );

        assertServiceCategoryEnabledForProvider(
          provider,
          category,
        );

        await requireActiveServiceCategoryInTransaction(
          transaction,
          category,
          provider.providerServiceType,
          "category",
        );

        validatePublishableService(
          current,
        );

        const commitName=await prepareUniqueServiceName(
          transaction,db,provider.id,String(current.name),serviceId,
        );
        await requireMaintenanceOpen(transaction, db, "publication");

        // Catalog generation must be in this transaction's read set.
        // This does not grant occasion eligibility or authorize transitions.
        const occasionCatalog = await transaction.get(
          db.collection("occasionCatalog").doc("current"),
        );
        if (stableOccasionPublicationGeneration(occasionCatalog.data()) === null) {
          throw new HttpsError(
            "failed-precondition",
            "Event-service publication is unavailable during occasion maintenance.",
          );
        }

        commitSubscriptionProjection();
        commitName();
        recordMaintenanceAdmission(transaction, db);
        transaction.update(
          reference,
          {
            status:
              "published",

            isPublished:
              true,

            isActive:
              true,

            isAvailable:
              true,

            publishedAt:
              serverTimestamp(),

            updatedAt:
              serverTimestamp(),
          },
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId:
              actor.uid,

            actorRole:
              USER_ROLES.provider,

            action:
              "provider_service.published",

            targetCollection:
              COLLECTIONS.addons,

            targetId:
              serviceId,

            source:
              "cloud_function",

            before: {
              status:
                current.status ?? null,

              isPublished:
                current.isPublished === true,

              isActive:
                current.isActive === true,

              isAvailable:
                current.isAvailable === true,
            },

            after: {
              status:
                "published",

              isPublished:
                true,

              isActive:
                true,

              isAvailable:
                true,
            },

            metadata: {
              providerId:
                provider.id,

              category,
            },
          },
        );
      },
    );

    return {
      success: true,
      serviceId,
      status: "published",
    };
  },
);

/* ========================================================================== */
/* ARCHIVE                                                                    */
/* ========================================================================== */

export const archiveProviderService = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor =
      requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "services.archiveProviderService",
        limit: 30,
        windowSeconds: 60 * 60,
      },
    );

    const rawInput =
      requireObject(request.data);

    rejectUnknownFields(
      rawInput,
      SERVICE_ID_FIELDS,
    );

    const serviceId =
      requireDocumentId(
        rawInput.serviceId,
        "serviceId",
      );

    const provider =
      await requireOwnedServiceProvider(
        actor.uid,
      );

    const reference =
      db
        .collection(COLLECTIONS.addons)
        .doc(serviceId);

    await db.runTransaction(
      async (transaction) => {
        const snapshot =
          await transaction.get(
            reference,
          );

        if (!snapshot.exists) {
          throw new HttpsError(
            "not-found",
            "The event service does not exist.",
          );
        }

        const current =
          snapshot.data() ?? {};

        assertOwnedService(
          current,
          provider.id,
          actor.uid,
        );

        if (
          current.isDeleted === true
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Deleted event services cannot be archived.",
          );
        }

        if (
          current.status !== "published"
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Only published event services can be archived.",
          );
        }

        await assertNoActiveCustomerBookingsForService({
          transaction,
          providerId: provider.id,
          serviceId,
          action: "archived",
        });
        const discountSnap = await readOfferingDiscountForDetach(
          transaction,
          db,
          current,
        );
        applyOfferingDiscountDetachInTransaction(transaction, {
          discountSnap,
          targetType: "addon",
          targetId: serviceId,
        });

        transaction.update(
          reference,
          {
            status:
              "archived",

            isPublished:
              false,

            isActive:
              false,

            isAvailable:
              false,

            publishedAt:
              null,

            activeDiscount:
              null,

            archivedAt:
              serverTimestamp(),

            updatedAt:
              serverTimestamp(),

            updatedBy:
              actor.uid,
          },
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId:
              actor.uid,

            actorRole:
              USER_ROLES.provider,

            action:
              "provider_service.archived",

            targetCollection:
              COLLECTIONS.addons,

            targetId:
              serviceId,

            source:
              "cloud_function",

            before: {
              status:
                current.status ?? null,

              isPublished:
                current.isPublished === true,

              isActive:
                current.isActive === true,

              isAvailable:
                current.isAvailable === true,
            },

            after: {
              status:
                "archived",

              isPublished:
                false,

              isActive:
                false,

              isAvailable:
                false,
            },

            metadata: {
              providerId:
                provider.id,
            },
          },
        );
      },
    );

    return {
      success: true,
      serviceId,
      status: "archived",
    };
  },
);

/* ========================================================================== */
/* UNARCHIVE                                                                  */
/* ========================================================================== */

export const unarchiveProviderService = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor =
      requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "services.unarchiveProviderService",
        limit: 30,
        windowSeconds: 60 * 60,
      },
    );

    const rawInput =
      requireObject(request.data);

    rejectUnknownFields(
      rawInput,
      SERVICE_ID_FIELDS,
    );

    const serviceId =
      requireDocumentId(
        rawInput.serviceId,
        "serviceId",
      );

    const provider =
      await requireOwnedServiceProvider(
        actor.uid,
      );

    const reference =
      db
        .collection(COLLECTIONS.addons)
        .doc(serviceId);

    await db.runTransaction(
      async (transaction) => {
        const snapshot =
          await transaction.get(
            reference,
          );

        if (!snapshot.exists) {
          throw new HttpsError(
            "not-found",
            "The event service does not exist.",
          );
        }

        const current =
          snapshot.data() ?? {};

        assertOwnedService(
          current,
          provider.id,
          actor.uid,
        );

        if (
          current.isDeleted === true
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Deleted event services cannot be unarchived.",
          );
        }

        if (
          current.status !== "archived"
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Only archived event services can be unarchived.",
          );
        }

        transaction.update(
          reference,
          {
            status:
              "draft",

            isPublished:
              false,

            isActive:
              false,

            isAvailable:
              false,

            publishedAt:
              null,

            archivedAt:
              null,

            updatedAt:
              serverTimestamp(),

            updatedBy:
              actor.uid,
          },
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId:
              actor.uid,

            actorRole:
              USER_ROLES.provider,

            action:
              "provider_service.unarchived",

            targetCollection:
              COLLECTIONS.addons,

            targetId:
              serviceId,

            source:
              "cloud_function",

            before: {
              status:
                current.status ?? null,

              isPublished:
                current.isPublished === true,

              isActive:
                current.isActive === true,

              isAvailable:
                current.isAvailable === true,
            },

            after: {
              status:
                "draft",

              isPublished:
                false,

              isActive:
                false,

              isAvailable:
                false,
            },

            metadata: {
              providerId:
                provider.id,
            },
          },
        );
      },
    );

    return {
      success: true,
      serviceId,
      status: "draft" as const,
    };
  },
);

/* ========================================================================== */
/* DELETE (SOFT-DELETE FOR DRAFT OR ARCHIVED)                                 */
/* ========================================================================== */

export const deleteProviderService = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 30,
  },
  async (request) => {
    const actor =
      requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "services.deleteProviderService",
        limit: 20,
        windowSeconds: 60 * 60,
      },
    );

    const rawInput =
      requireObject(request.data);

    rejectUnknownFields(
      rawInput,
      SERVICE_ID_FIELDS,
    );

    const serviceId =
      requireDocumentId(
        rawInput.serviceId,
        "serviceId",
      );

    const provider =
      await requireOwnedServiceProvider(
        actor.uid,
      );

    const reference =
      db
        .collection(COLLECTIONS.addons)
        .doc(serviceId);

    const deletedStatus = await db.runTransaction(
      async (transaction) => {
        const snapshot =
          await transaction.get(
            reference,
          );

        if (!snapshot.exists) {
          throw new HttpsError(
            "not-found",
            "The event service does not exist.",
          );
        }

        const current =
          snapshot.data() ?? {};

        assertOwnedService(
          current,
          provider.id,
          actor.uid,
        );

        if (
          current.isDeleted === true
        ) {
          throw new HttpsError(
            "failed-precondition",
            "This event service has already been deleted.",
          );
        }

        if (
          current.status !== "draft" &&
          current.status !== "archived"
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Only draft or archived event services can be deleted.",
          );
        }

        await assertNoActiveCustomerBookingsForService({
          transaction,
          providerId: provider.id,
          serviceId,
          action: "deleted",
        });
        const discountSnap = await readOfferingDiscountForDetach(
          transaction,
          db,
          current,
        );
        applyOfferingDiscountDetachInTransaction(transaction, {
          discountSnap,
          targetType: "addon",
          targetId: serviceId,
        });

        const status = current.status;
        const deletionReason =
          status === "draft"
            ? "provider_draft_delete"
            : "provider_archived_delete";

        transaction.update(
          reference,
          {
            status,

            isDeleted:
              true,

            isPublished:
              false,

            isActive:
              false,

            isAvailable:
              false,

            publishedAt:
              null,

            activeDiscount:
              null,

            deletedAt:
              serverTimestamp(),

            deletedBy:
              actor.uid,

            deletionReason,

            updatedAt:
              serverTimestamp(),

            updatedBy:
              actor.uid,
          },
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId:
              actor.uid,

            actorRole:
              USER_ROLES.provider,

            action:
              "provider_service.deleted",

            targetCollection:
              COLLECTIONS.addons,

            targetId:
              serviceId,

            source:
              "cloud_function",

            before: {
              status,
              isDeleted: false,
            },

            after: {
              status,
              isDeleted: true,
              deletionReason,
            },

            metadata: {
              providerId:
                provider.id,
            },
          },
        );

        return status;
      },
    );

    return {
      success: true,
      serviceId,
      status: deletedStatus,
      isDeleted: true as const,
    };
  },
);

async function assertNoActiveCustomerBookingsForService(input: {
  transaction: Transaction;
  providerId: string;
  serviceId: string;
  action: "archived" | "deleted";
}): Promise<void> {
  const {transaction, providerId, serviceId, action} = input;
  const bookings = await transaction.get(
    db
      .collection(COLLECTIONS.providerRequests)
      .where("providerId", "==", providerId)
      .where("status", "in", [...PACKAGE_ACTIVE_CUSTOMER_BOOKING_STATUSES])
      .select("providerId", "status", "serviceId", "services", "selectedAddOns"),
  );

  for (const document of bookings.docs) {
    const data = (document.data() ?? {}) as Record<string, unknown>;
    if (data.providerId !== providerId) {
      continue;
    }

    if (
      !PACKAGE_ACTIVE_CUSTOMER_BOOKING_STATUSES.includes(
        data.status as (typeof PACKAGE_ACTIVE_CUSTOMER_BOOKING_STATUSES)[number],
      )
    ) {
      continue;
    }

    if (providerRequestReferencesService(data, serviceId)) {
      throw new HttpsError(
        "failed-precondition",
        action === "deleted"
          ? "This event service has active customer bookings and cannot be deleted."
          : "This event service has active customer bookings and cannot be archived.",
      );
    }
  }
}

export function providerRequestReferencesService(
  data: Record<string, unknown>,
  serviceId: string,
): boolean {
  if (data.serviceId === serviceId) {
    return true;
  }

  if (
    Array.isArray(data.services) &&
    data.services.some(
      (entry) =>
        entry !== null &&
        typeof entry === "object" &&
        (entry as Record<string, unknown>).serviceId === serviceId,
    )
  ) {
    return true;
  }

  if (
    Array.isArray(data.selectedAddOns) &&
    data.selectedAddOns.some(
      (entry) =>
        entry !== null &&
        typeof entry === "object" &&
        (entry as Record<string, unknown>).addonId === serviceId,
    )
  ) {
    return true;
  }

  return false;
}

/* ========================================================================== */
/* PROVIDER AUTHORIZATION                                                     */
/* ========================================================================== */

async function requireOwnedServiceProvider(
  uid: string,
): Promise<OwnedProvider> {
  const snapshot =
    await db
      .collection(
        COLLECTIONS.providers,
      )
      .where(
        "ownerId",
        "==",
        uid,
      )
      .limit(2)
      .get();

  if (snapshot.empty) {
    throw new HttpsError(
      "failed-precondition",
      "A provider profile is required.",
    );
  }

  if (snapshot.size !== 1) {
    throw new HttpsError(
      "failed-precondition",
      "The provider account configuration is invalid.",
    );
  }

  const document =
    snapshot.docs[0];

  const data =
    document.data();

  if (
    data.ownerId !== uid
  ) {
    throw new HttpsError(
      "permission-denied",
      "You do not own this provider account.",
    );
  }

  const providerServiceType =
    parseProviderServiceType(
      data.providerServiceType,
    );

  if (
    providerServiceType !== "addon" &&
    providerServiceType !== "both"
  ) {
    throw new HttpsError(
      "permission-denied",
      "This provider account does not manage event services.",
    );
  }

  const serviceCategories =
    parseProviderServiceCategories(
      data.serviceCategories,
    );

  return {
    id:
      document.id,

    ownerId:
      uid,

    data,

    providerServiceType,

    serviceCategories,
  };
}

function assertOwnedService(
  service: Record<string, unknown>,
  providerId: string,
  uid: string,
): void {
  if (
    service.providerId !== providerId ||
    service.ownerId !== uid
  ) {
    throw new HttpsError(
      "permission-denied",
      "You cannot manage this event service.",
    );
  }
}

/* ========================================================================== */
/* CATEGORY POLICY                                                            */
/* ========================================================================== */

function assertServiceCategoryEnabledForProvider(
  provider: OwnedProvider,
  category: string,
): void {
  if (
    !provider.serviceCategories.includes(
      category,
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "This service category is not enabled for your provider profile.",
    );
  }
}

function parseProviderServiceCategories(
  value: unknown,
): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return [
    ...new Set(
      value.flatMap(
        (entry) => {
          const category =
            parseServiceCategoryOrNull(
              entry,
            );

          return category
            ? [category]
            : [];
        },
      ),
    ),
  ];
}

function parseServiceCategory(
  value: unknown,
): string {
  const category =
    parseServiceCategoryOrNull(
      value,
    );

  if (!category) {
    throw new HttpsError(
      "invalid-argument",
      "The service category is invalid.",
    );
  }

  return category;
}

function parseServiceCategoryOrNull(
  value: unknown,
): string | null {
  return isServiceCategoryCode(value)
    ? value
    : null;
}

function parseProviderServiceType(
  value: unknown,
): ProviderServiceType {
  if (
    value === "catering" ||
    value === "addon" ||
    value === "both"
  ) {
    return value;
  }

  throw new HttpsError(
    "failed-precondition",
    "The provider service type is invalid.",
  );
}

/* ========================================================================== */
/* INPUT VALIDATION                                                           */
/* ========================================================================== */

async function resolveServicePortfolio(value: unknown, provider: OwnedProvider, serviceId: string) {
  if (value === undefined) return undefined;
  if (provider.data.businessRegistrationType !== "individual") {
    throw new HttpsError("permission-denied", "Portfolio galleries require an individual provider profile.");
  }
  const input = requireObject(value);
  const {coverAssetId, photos} = input;
  if (!Array.isArray(photos) || photos.length > 20) {
    throw new HttpsError("invalid-argument", "A portfolio can contain up to 20 photos.");
  }
  const entries = photos.map((entry) => {
    const {id, altText} = requireObject(entry);
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/u.test(id) ||
        typeof altText !== "string" || !altText.trim() || altText.length > 200) {
      throw new HttpsError("invalid-argument", "Each portfolio photo needs a short image description.");
    }
    return {id, altText: altText.trim()};
  });
  if (new Set(entries.map(({id}) => id)).size !== entries.length ||
      (entries.length ? !entries.some(({id}) => id === coverAssetId) : coverAssetId !== null)) {
    throw new HttpsError("invalid-argument", "Select a cover photo from the portfolio.");
  }
  return {coverAssetId, photos: await Promise.all(entries.map(async (entry) => ({
    ...entry, ...await verifyServicePortfolioImage(provider.ownerId, serviceId, entry.id),
  })))};
}

function parseServiceInput(
  data: Record<string, unknown>,
  provider: OwnedProvider,
): ServiceInput {
  const category =
    parseServiceCategory(
      data.category,
    );

  const pricingType =
    parsePricingType(
      data.pricingType,
    );

  const name=typeof data.name==="string"?data.name.trim():"";
  if (data.description!==undefined && typeof data.description!=="string") {
    throw new HttpsError("invalid-argument","About this package must be text.");
  }
  const description=typeof data.description==="string"?data.description.trim():"";
  const minimumGuests=pricingType==="per_guest"?data.minimumGuests:null;
  const maximumGuests=pricingType==="per_guest"?data.maximumGuests:null;
  const invalid=offerNameError(name) || offerDescriptionError(description) ||
    serviceGuestLimitsError(pricingType,minimumGuests,maximumGuests);
  if (invalid) throw new HttpsError("invalid-argument",invalid);
  let freelanceDetails: FreelanceServiceDetails | null | undefined;
  if (Object.hasOwn(data, "freelanceDetails")) {
    if (!supportsServicePackageDetails(provider.data.businessRegistrationType, category)) {
      throw new HttpsError("permission-denied", "Package details are unavailable for this service category.");
    }
    try {
      freelanceDetails = parseFreelanceServiceDetails(data.freelanceDetails);
    } catch (error) {
      throw new HttpsError("invalid-argument", (error as Error).message);
    }
  }

  return {
    freelanceDetails,
    minimumGuests: minimumGuests as number | null,
    maximumGuests: maximumGuests as number | null,
    name,

    description,

    category,

    pricingType,

    price:
      parsePrice(
        data.price,
        pricingType,
      ),

    ...parseServiceImage(
      data.imageUrl,
      data.imagePublicId,
    ),
  };
}

function parseServiceImage(
  imageUrlValue: unknown,
  imagePublicIdValue: unknown,
): {
  imageUrl: string | null;
  imagePublicId: string | null;
} {
  const imageUrl =
    optionalServiceImageUrl(
      imageUrlValue,
    );

  const imagePublicId =
    optionalServiceImagePublicId(
      imagePublicIdValue,
    );

  if (
    (imageUrl === null) !==
    (imagePublicId === null)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The service image URL and public ID must be provided together.",
    );
  }

  return {
    imageUrl,
    imagePublicId,
  };
}

function optionalServiceImageUrl(
  value: unknown,
): string | null {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  if (
    typeof value !== "string"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The service image URL is invalid.",
    );
  }

  try {
    const url =
      new URL(
        value.trim(),
      );

    if (
      url.protocol !== "https:" ||
      url.hostname !==
        "res.cloudinary.com" ||
      !url.pathname.includes(
        "/image/upload/",
      ) ||
      url.username !== "" ||
      url.password !== "" ||
      url.port !== "" ||
      url.search !== "" ||
      url.hash !== ""
    ) {
      throw new Error();
    }

    return url.toString();
  } catch {
    throw new HttpsError(
      "invalid-argument",
      "The service image URL is invalid.",
    );
  }
}

function optionalServiceImagePublicId(
  value: unknown,
): string | null {
  if (
    value === null ||
    value === undefined ||
    value === ""
  ) {
    return null;
  }

  if (
    typeof value !== "string"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The service image public ID is invalid.",
    );
  }

  const normalized =
    value.trim();

  if (
    normalized.length < 1 ||
    normalized.length > 500
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The service image public ID is invalid.",
    );
  }

  return normalized;
}

function parsePricingType(
  value: unknown,
): AddonPricingType {
  if (
    typeof value === "string" &&
    ADDON_PRICING_TYPES.includes(
      value as AddonPricingType,
    )
  ) {
    return value as AddonPricingType;
  }

  throw new HttpsError(
    "invalid-argument",
    "The pricing type is invalid.",
  );
}


function validatePublishableService(
  service: Record<string, unknown>,
): void {
  if (service.description!==undefined && typeof service.description!=="string") {
    throw new HttpsError("failed-precondition","About this package must be text.");
  }
  const invalid=offerNameError(typeof service.name==="string"?service.name:"") ||
    offerDescriptionError(typeof service.description==="string"?service.description:"") ||
    serviceGuestLimitsError(
      String(service.pricingType),service.minimumGuests,service.maximumGuests,
    );
  if (invalid) throw new HttpsError("failed-precondition",invalid);

  parseServiceCategory(
    service.category,
  );

  const pricingType =
    parsePricingType(
      service.pricingType,
    );

  parsePrice(
    service.price,
    pricingType,
  );

  if (service.portfolio !== undefined) {
    const portfolio = requireObject(service.portfolio);
    if (!Array.isArray(portfolio.photos) || portfolio.photos.length > 20) {
      throw new HttpsError("failed-precondition", "The portfolio is invalid.");
    }
    if (portfolio.photos.length) {
      const cover = portfolio.photos.find((photo) => photo?.id === portfolio.coverAssetId);
      if (!cover || cover.thumbnailUrl !== service.imageUrl || cover.publicId !== service.imagePublicId) {
        throw new HttpsError("failed-precondition", "The portfolio cover is invalid.");
      }
      return;
    }
  }
  parseServiceImage(service.imageUrl, service.imagePublicId);
}

function requireObject(
  value: unknown,
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The event service data is invalid.",
    );
  }

  return value as
    Record<string, unknown>;
}

function rejectUnknownFields(
  input: Record<string, unknown>,
  allowedFields: readonly string[],
): void {
  const allowed =
    new Set(allowedFields);

  for (
    const field of Object.keys(
      input,
    )
  ) {
    if (!allowed.has(field)) {
      throw new HttpsError(
        "invalid-argument",
        `Unknown field: ${field}.`,
      );
    }
  }
}

function requireDocumentId(
  value: unknown,
  field: string,
): string {
  if (
    typeof value !== "string"
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  const normalized =
    value.trim();

  if (
    normalized.length < 1 ||
    normalized.length > 128 ||
    normalized.includes("/") ||
    !/^[A-Za-z0-9_-]+$/u.test(
      normalized,
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  return normalized;
}
