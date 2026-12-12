import {parsePackageClassification} from "./package-classification.js";
import {preparePackageServiceName} from "../providers/service-name-uniqueness.js";
import {requireLegacyPackageOccasionAuthority} from "./legacy-package-occasion-authority.js";
import {occasionDependencyEntryPath} from "../admin/occasion-dependency-registry.js";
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
  USER_ROLES,
} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {
  appCheckCallableOptions,
} from "../shared/function-options.js";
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
  assertPackageMatchesProviderCapabilities,
  assertPackageOfferConfigured,
  assertPackagePaymentTermsWithinPolicy,
  assertStrictPackageGuestRange,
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

export const createProviderPackage = onCall(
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
          "packages.createProviderPackage",
        limit: 20,
        windowSeconds: 60 * 60,
      },
    );

    const input = requirePackageObject(
      request.data,
    );

    rejectUnknownFields(
      input,
      ALLOWED_FIELDS,
    );

    const classification = parsePackageClassification(input);
    const validated =
      parseCanonicalPackageWrite(input);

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

    const paymentPolicyReference =
      packagePaymentPolicySettingsReference();

    return db.runTransaction(
      async (transaction) => {
        const [
          userSnapshot,
          paymentPolicySnapshot,
        ] = await Promise.all([
          transaction.get(
            userReference,
          ),

          transaction.get(
            paymentPolicyReference,
          ),
        ]);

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

        const providerSnapshot =
          await transaction.get(
            providerReference,
          );

        const provider =
          authorizeProviderForPackageManagement(
            {
              actorUid: actor.uid,
              providerSnapshot,
            },
          );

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
        await verifyPackageImages(validated, actor.uid);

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
          previousImageCount: 0,
        });

        const packageReference = db
          .collection("packages")
          .doc();

        // Register the occasion dependency in the same transaction as
        // the new package. Historical coverage is not yet attested,
        // so this entry alone cannot authorize deactivation.
        const occasionDependencyEntry = {
          schemaVersion: 1 as const,
          kind: "package" as const,
          occasionId: validated.eventType,
          sourceId: packageReference.id,
          sourcePath: packageReference.path,
        };

        const commitName = await preparePackageServiceName(
          transaction, db, provider.providerId, validated.name,
        );
        commitName?.();
        transaction.create(
          db.doc(occasionDependencyEntryPath(occasionDependencyEntry)),
          occasionDependencyEntry,
        );

        transaction.create(
          packageReference,
          {
            providerId:
              provider.providerId,

            name: validated.name,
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
            balanceDueHoursBeforeEvent: validated.paymentPolicy === "deposit_then_balance" ? BALANCE_DUE_HOURS_BEFORE_EVENT : null,
            paymentPolicy:
              validated.paymentPolicy,
            ...(validated.paymentPolicy === "deposit_then_balance" &&
              validated.fullPaymentAllowed !== undefined
              ? {fullPaymentAllowed: validated.fullPaymentAllowed}
              : {}),
            ...(validated.paymentPolicy === "deposit_then_balance" &&
              validated.customAmountAllowed !== undefined
              ? {customAmountAllowed: validated.customAmountAllowed}
              : {}),

            depositPercentage:
              validated
                .depositPercentage,

            balanceDueDaysBeforeEvent:
              validated
                .balanceDueDaysBeforeEvent,

            /*
             * Compatibility field retained until
             * booking/provider-request migration
             * is complete.
             */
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

            /*
             * Lifecycle is server-owned.
             *
             * Every newly-created package begins
             * as a non-public draft.
             */
            status: "draft",

            isActive: false,
            isPublished: false,
            providerPubliclyVisible: false,

            publishedAt: null,

            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
            deletionReason: null,

            createdAt:
              serverTimestamp(),

            updatedAt:
              serverTimestamp(),

            createdBy: actor.uid,
            updatedBy: actor.uid,
          },
        );

        return {
          success: true,
          packageId:
            packageReference.id,
          status: "draft" as const,
        };
      },
    );
  },
);

function requirePackageObject(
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

function rejectUnknownFields(
  input: Readonly<
    Record<string, unknown>
  >,
  allowed:
    readonly string[],
): void {
  const unknownFields =
    Object.keys(input).filter(
      (key) =>
        !allowed.includes(key),
    );

  if (
    unknownFields.length === 0
  ) {
    return;
  }

  throw new HttpsError(
    "invalid-argument",
    `Unsupported package fields: ${unknownFields
      .sort()
      .join(", ")}.`,
  );
}
