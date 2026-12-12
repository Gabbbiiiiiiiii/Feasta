import {FieldValue} from "firebase-admin/firestore";
import {parsePackageClassification} from "./package-classification.js";
import {preparePackageServiceName} from "../providers/service-name-uniqueness.js";
import {requireLegacyPackageOccasionAuthority} from "./legacy-package-occasion-authority.js";
import {occasionDependencyEntryPath, validOccasionDependencyEntry} from "../admin/occasion-dependency-registry.js";
import {
  isLegacyOccasionPackage,
  isLegacyPackageDraft,
} from "./legacy-occasion-publication-guard.js";
import {assertLegacyPackagePublication} from "./legacy-package-publication-guard.js";
import {BALANCE_DUE_HOURS_BEFORE_EVENT} from "../payments/canonical-balance-timing.js";
import {cloudinarySecrets} from "../shared/cloudinary.js";
import {
  HttpsError,
  onCall,
} from "firebase-functions/v2/https";

import {requireAuth} from "../shared/auth.js";
import {
  requireRole,
} from "../shared/authorization.js";
import {
  isProviderPubliclyEligible,
  USER_ROLES,
} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {
  appCheckCallableOptions,
} from "../shared/function-options.js";
import {
  recordMaintenanceAdmission,
  requireMaintenanceOpen,
} from "../shared/maintenance.js";
import {
  enforceCallableRateLimit,
} from "../shared/rate-limit.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";
import {
  requireActiveServiceCategoryInTransaction,
} from "../shared/service-category-policy.js";

import {
  assertCanonicalPackagePaymentTerms,
  assertCanonicalPackageServiceCategory,
  assertEditablePackage,
  assertPackageMatchesProviderCapabilities,
  assertPackageOfferConfigured,
  assertPackagePaymentTermsWithinPolicy,
  assertPackagePublishable,
  assertStrictPackageGuestRange,
  authorizeOwnedPackage,
  authorizeProviderForPackageManagement,
  parseCanonicalPackageWrite,
  verifyPackageImages,
} from "./package-domain.js";
import {
  packagePaymentPolicyBoundsFromData,
  packagePaymentPolicySettingsReference,
} from "./package-payment-policy.js";
import {assertProviderPackageGalleryWithinLimit} from "../provider-subscription/provider-subscription-domain.js";

const ALLOWED_FIELDS = [
  "packageId",
  "name",
  "description",
  "eventType",
  "serviceCategoryCode",
  "offerStructure",
  "packageStyle",
  "pricingModel",
  "price",
  "serviceOptions",
  "themeOptions",
  "paymentPolicy",
  "fullPaymentAllowed",
  "customAmountAllowed",
  "depositPercentage",
  "balanceDueDaysBeforeEvent",
  "downPaymentPercentage",
  "minimumGuests",
  "maximumGuests",
  "imageUrl",
  "imageUrls",
  "foodInclusions",
  "decorInclusions",
  "furnitureInclusions",
  "serviceInclusions",
] as const;

export const updateProviderPackage = onCall(
  {
    ...appCheckCallableOptions,
    timeoutSeconds: 60,
    secrets: cloudinarySecrets,
  },
  async (request) => {
    const actor = requireAuth(request);

    await requireRole(
      actor.uid,
      [USER_ROLES.provider],
    );

    await enforceCallableRateLimit(
      request,
      {
        scope:
          "packages.updateProviderPackage",
        limit: 60,
        windowSeconds: 60 * 60,
      },
    );

    const input = requireObject(
      request.data,
    );

    rejectUnknownFields(
      input,
      ALLOWED_FIELDS,
    );

    const packageId = requireDocumentId(
      input.packageId,
      "packageId",
    );

    const classification = parsePackageClassification(input);
    const validated = parseCanonicalPackageWrite({
      name: input.name,
      description: input.description,
      eventType: input.eventType,
      serviceCategoryCode:
        input.serviceCategoryCode,
      ...(input.pricingModel !== undefined ? {pricingModel: input.pricingModel} : {}),
      price: input.price,
      serviceOptions:
        input.serviceOptions,
      themeOptions:
        input.themeOptions,

      paymentPolicy:
        input.paymentPolicy,
      ...(input.fullPaymentAllowed !== undefined
        ? {fullPaymentAllowed: input.fullPaymentAllowed}
        : {}),
      ...(input.customAmountAllowed !== undefined
        ? {customAmountAllowed: input.customAmountAllowed}
        : {}),

      depositPercentage:
        input.depositPercentage,

      balanceDueDaysBeforeEvent:
        null,

      /*
       * Optional compatibility input is accepted
       * only when it agrees with canonical terms.
       */
      downPaymentPercentage:
        input.downPaymentPercentage,

      minimumGuests:
        input.minimumGuests,
      maximumGuests:
        input.maximumGuests,
      imageUrl: input.imageUrl,
      imageUrls: input.imageUrls,
      foodInclusions:
        input.foodInclusions,
      decorInclusions:
        input.decorInclusions,
      furnitureInclusions:
        input.furnitureInclusions,
      serviceInclusions:
        input.serviceInclusions,
    });

    assertCanonicalPackageServiceCategory(
      validated,
    );

    assertCanonicalPackagePaymentTerms(
      validated,
    );
    assertPackageOfferConfigured(
      validated,
    );
    assertStrictPackageGuestRange(
      validated,
    );

    const userReference = db
      .collection("users")
      .doc(actor.uid);

    const packageReference = db
      .collection("packages")
      .doc(packageId);

    const paymentPolicyReference =
      packagePaymentPolicySettingsReference();

    return db.runTransaction(
      async (transaction) => {
        const userSnapshot =
          await transaction.get(
            userReference,
          );

        if (!userSnapshot.exists) {
          throw new HttpsError(
            "permission-denied",
            "The provider account was not found.",
          );
        }

        const user =
          userSnapshot.data() ?? {};

        if (
          user.role !==
            USER_ROLES.provider ||
          typeof user.providerId !==
            "string" ||
          user.providerId.trim() === ""
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Provider business setup is incomplete.",
          );
        }

        const providerId =
          user.providerId.trim();

        const providerReference = db
          .collection("providers")
          .doc(providerId);

        const [
          providerSnapshot,
          packageSnapshot,
          paymentPolicySnapshot,
        ] = await Promise.all([
          transaction.get(
            providerReference,
          ),

          transaction.get(
            packageReference,
          ),

          transaction.get(
            paymentPolicyReference,
          ),
        ]);

        const provider =
          authorizeProviderForPackageManagement(
            {
              actorUid: actor.uid,
              providerSnapshot,
            },
          );

        const packageRecord =
          authorizeOwnedPackage({
            providerId:
              provider.providerId,
            packageSnapshot,
          });

        assertEditablePackage(
          packageRecord,
        );

        const isPublishedPackage =
          packageRecord.status === "published";

        // Check stored data after ownership/lifecycle authorization. A scalar caller
        // must never edit a V2 or partially migrated package, even when it sends
        // no V2 fields itself. Publication's stricter pricing fence is separate.
        if (!isLegacyPackageDraft(packageRecord.packageData)) {
          throw new HttpsError("failed-precondition",
            "This package requires a compatible V2 writer.",
            {reason: "CLIENT_UPGRADE_REQUIRED"});
        }

        if (isPublishedPackage) {
          assertLegacyPackagePublication(packageRecord.packageData);
          if (!isLegacyOccasionPackage(packageRecord.packageData)) {
            throw new HttpsError(
              "failed-precondition",
              "V2 occasion packages require verified customer compatibility before publishing.",
            );
          }
          const nextPublishedRecord: Record<string, unknown> = {
            ...packageRecord.packageData,
            ...validated,
            ...classification,
            ...(validated.pricingModel !== undefined ? {pricingModel: validated.pricingModel} : {}),
          };
          if (validated.pricingModel === undefined) {
            delete nextPublishedRecord.pricingModel;
          }
          assertLegacyPackagePublication(nextPublishedRecord);
          assertPackagePublishable(nextPublishedRecord);

          if (
            !isProviderPubliclyEligible(
              {
                ...provider.providerData,
                id: provider.providerId,
              },
              user,
            )
          ) {
            throw new HttpsError(
              "failed-precondition",
              "Complete your approved public provider profile before updating published packages.",
              {reason: "PROVIDER_INELIGIBLE"},
            );
          }

          await requireMaintenanceOpen(transaction, db, "publication");
        }

        assertPackageMatchesProviderCapabilities(
          provider.providerData,
          validated,
        );

        await requireActiveServiceCategoryInTransaction(
          transaction,
          validated.serviceCategoryCode,
          "catering",
          "serviceCategoryCode",
        );

        const paymentPolicyBounds =
          packagePaymentPolicyBoundsFromData(
            paymentPolicySnapshot.data(),
          );

        assertPackagePaymentTermsWithinPolicy(
          validated,
          paymentPolicyBounds,
        );

        await requireLegacyPackageOccasionAuthority(
          transaction,
          validated.eventType,
          validated.serviceCategoryCode,
        );
        await verifyPackageImages(validated, actor.uid, packageRecord.packageData);

        const previousImageCount = Array.isArray(packageRecord.packageData.imageUrls)
          ? packageRecord.packageData.imageUrls.length
          : typeof packageRecord.packageData.imageUrl === "string" &&
              packageRecord.packageData.imageUrl.trim()
            ? 1
            : 0;
        const nextImageCount = Array.isArray(validated.imageUrls)
          ? validated.imageUrls.length
          : typeof validated.imageUrl === "string" && validated.imageUrl.trim()
            ? 1
            : 0;
        await assertProviderPackageGalleryWithinLimit({
          transaction,
          db,
          providerId: provider.providerId,
          nextImageCount,
          previousImageCount,
        });

        // Registry maintenance is provisional until complete historical
        // coverage and all package writers are independently verified.
        // Read every relevant registry document before any transaction write.
        const previousOccasionId = packageRecord.packageData.eventType;

        if (typeof previousOccasionId !== "string") {
          throw new Error("OCCASION_PACKAGE_DEPENDENCY_REQUIRES_REVIEW");
        }

        const registryEntryFor = (occasionId: string) => ({
          schemaVersion: 1 as const,
          kind: "package" as const,
          occasionId,
          sourceId: packageReference.id,
          sourcePath: packageReference.path,
        });

        const previousEntry = registryEntryFor(previousOccasionId);
        const nextEntry = registryEntryFor(validated.eventType);

        const previousRef = db.doc(
          occasionDependencyEntryPath(previousEntry),
        );

        const nextRef = db.doc(
          occasionDependencyEntryPath(nextEntry),
        );

        const changedOccasion =
          previousOccasionId !== validated.eventType;

        const previousSnapshot = await transaction.get(previousRef);

        const nextSnapshot = changedOccasion ?
          await transaction.get(nextRef) : previousSnapshot;

        const requireMatchingEntry = (
          data: unknown,
          expected: typeof nextEntry,
        ) => {
          if (!validOccasionDependencyEntry(data) ||
              data.kind !== expected.kind ||
              data.occasionId !== expected.occasionId ||
              data.sourceId !== expected.sourceId ||
              data.sourcePath !== expected.sourcePath) {
            throw new Error("OCCASION_DEPENDENCY_ENTRY_INVALID");
          }
        };

        if (previousSnapshot.exists) {
          requireMatchingEntry(previousSnapshot.data(), previousEntry);
        }

        if (nextSnapshot.exists) {
          requireMatchingEntry(nextSnapshot.data(), nextEntry);
        }

        const commitName = await preparePackageServiceName(
          transaction, db, provider.providerId, validated.name, packageRecord.packageData.name,
        );
        commitName?.();
        if (changedOccasion && previousSnapshot.exists) {
          transaction.delete(previousRef);
        }

        if (!nextSnapshot.exists) {
          transaction.create(nextRef, nextEntry);
        }

        if (isPublishedPackage) {
          recordMaintenanceAdmission(transaction, db);
        }

        transaction.update(
          packageReference,
          {
            name:
              validated.name,

            description:
              validated.description,

            ...classification,
            eventType:
              validated.eventType,

            serviceCategoryCode:
              validated.serviceCategoryCode,

            ...(validated.pricingModel !== undefined ? {pricingModel: validated.pricingModel} : {}),
            price:
              validated.price,

            serviceOptions:
              validated.serviceOptions,

            themeOptions:
              validated.themeOptions,

            paymentTermsSchemaVersion: 2,
            balanceDueHoursBeforeEvent: validated.paymentPolicy === "deposit_then_balance" ?
              BALANCE_DUE_HOURS_BEFORE_EVENT : null,
            paymentPolicy:
              validated.paymentPolicy,
            fullPaymentAllowed:
              validated.paymentPolicy === "deposit_then_balance" &&
              validated.fullPaymentAllowed !== undefined
                ? validated.fullPaymentAllowed
                : FieldValue.delete(),
            customAmountAllowed:
              validated.paymentPolicy === "deposit_then_balance" &&
              validated.customAmountAllowed !== undefined
                ? validated.customAmountAllowed
                : FieldValue.delete(),

            depositPercentage:
              validated
                .depositPercentage,

            balanceDueDaysBeforeEvent:
              validated
                .balanceDueDaysBeforeEvent,

            downPaymentPercentage:
              validated
                .downPaymentPercentage,

            minimumGuests:
              validated.minimumGuests,

            maximumGuests:
              validated.maximumGuests,

            imageUrl:
              validated.imageUrl,
            ...(validated.imageUrls !== undefined ? {imageUrls: validated.imageUrls} : {}),

            foodInclusions:
              validated.foodInclusions,

            decorInclusions:
              validated.decorInclusions,

            furnitureInclusions:
              validated
                .furnitureInclusions,

            serviceInclusions:
              validated
                .serviceInclusions,

            ...(isPublishedPackage ? {
              status: "published",
              isActive: true,
              isPublished: true,
              providerPubliclyVisible: true,
              publishedAt: packageRecord.packageData.publishedAt ?? serverTimestamp(),
            } : {
              /*
               * Draft editing must never
               * make the package public.
               */
              status: "draft",
              isActive: false,
              isPublished: false,
              providerPubliclyVisible:
                false,
              publishedAt: null,
            }),

            updatedAt:
              serverTimestamp(),

            updatedBy:
              actor.uid,
          },
        );

        return {
          success: true,
          packageId,
          status: isPublishedPackage ? ("published" as const) : ("draft" as const),
        };
      },
    );
  },
);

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
      "Package data is invalid.",
    );
  }

  return value as Record<
    string,
    unknown
  >;
}

function requireDocumentId(
  value: unknown,
  field: string,
): string {
  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      `${field} is required.`,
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

function rejectUnknownFields(
  input: Readonly<
    Record<string, unknown>
  >,
  allowed:
    readonly string[],
): void {
  const unknown =
    Object.keys(input).filter(
      (field) =>
        !allowed.includes(field),
    );

  if (unknown.length === 0) {
    return;
  }

  throw new HttpsError(
    "invalid-argument",
    `Unsupported package fields: ${unknown
      .sort()
      .join(", ")}.`,
  );
}
