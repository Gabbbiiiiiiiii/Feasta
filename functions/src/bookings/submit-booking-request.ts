import {assertNoCustomerBookingRestriction} from "./customer-booking-restriction.js";
import {readFreelanceServiceDetails, supportsServicePackageDetails} from "@feasta/shared-types/freelance-service-details";
import {bookingOutcomeId, rejectAcknowledgementInTransaction, assertNoRejectedSubmission} from "./submission-outcome.js";
import {occasionDependencyEntryPath} from "../admin/occasion-dependency-registry.js";
import {requireCustomerPackageV2} from "../packages/customer-package-v2.js";
import {resolveOfferV2} from "../packages/offer-v2-validation.js";
import {parseFoodChoiceSelections, resolveFoodChoiceSelections} from "./food-choice-selection.js";
import {requireMaintenanceOpen, recordMaintenanceAdmission} from "../shared/maintenance.js";
import {readInitialPaymentRollout, initialPaymentEnrollment} from "../payments/initial-payment-rollout.js";
import {loadBookingPaymentPolicySnapshot} from "./load-booking-payment-policy.js";
import {evaluateSubmissionPaymentEligibility} from "../payments/initial-payment-eligibility.js";
import {bookingPolicyV3Evidence, bookingSubmissionDeadlinePassedV3} from "./booking-policy-v3.js";
import {
  buildBookingPaymentAgreement,
  bookingPaymentAgreementDisclosure,
} from "./booking-payment-agreement.js";
import {
  buildCancellationPolicySnapshot,
  CANCELLATION_POLICY_SETTINGS_DOC_ID,
  parseStoredAdminCancellationPolicy,
  parseStoredProviderCancellationPolicy,
  resolveEffectiveCancellationPolicy,
} from "../cancellations/cancellation-policy-domain.js";
import {createHash} from "node:crypto";
import {isLegacyOccasionPackage} from "../packages/legacy-occasion-publication-guard.js";
import {stableOccasionPublicationGeneration} from "../packages/occasion-publication-generation.js";
import {activeOccasionAuthority} from "../packages/occasion-publication-generation.js";

import {getAuth} from "firebase-admin/auth";
import {
  Timestamp,
  type FieldValue,
} from "firebase-admin/firestore";
import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";

import {
  writeAuditLogInTransaction,
} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {
  requireRole,
} from "../shared/authorization.js";
import {
  isApprovedProviderForOperations,
  isProviderPubliclyEligible,
  PROVIDER_EVENT_TYPES,
} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {
  isServiceCategoryCode,
  requireActiveServiceCategoryInTransaction,
} from "../shared/service-category-policy.js";
import {
  appCheckCallableOptions,
} from "../shared/function-options.js";
import {logError} from "../shared/logger.js";
import {
  createNotificationInTransaction,
} from "../shared/notifications.js";
import {
  enforceCallableRateLimit,
} from "../shared/rate-limit.js";
import {
  logSecurityEvent,
} from "../shared/security-events.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";
import {
  buildBookingDiscountSnapshot,
  readOfferingActiveDiscountId,
  type FirestoreBookingDiscountSnapshot,
} from "../discounts/provider-discount-domain.js";
import {
  loadBookingDiscountsInTransaction,
  resolveOfferingDiscountFromLoaded,
} from "../discounts/booking-discount-resolver.js";
import {
  applyDiscountReservationWritesInTransaction,
} from "../discounts/provider-discount-slot-release.js";
import type {BookingDiscountSnapshotItem} from "@feasta/shared-types/provider-discount";
import {
  assertBookingSubmissionAllowed,
} from "./booking-authorization.js";
import {
  buildPackagePaymentTermsSnapshot,
} from "../payments/package-payment-terms.js";
import {
  computeCustomerPaidDepositUpfrontInCentavos,
  computeCustomerPaidPlatformFeeInCentavos,
  PLATFORM_COMMISSION_MODEL_CUSTOMER_PAID_FLAT_V1,
  resolvePlatformCommissionRateBps,
} from "../payments/platform-commission-policy.js";
import {
  validateBookingPackage,
  type BookingPackageValidation,
} from "./booking-contract.js";
import {
  bookingOfferFingerprintFields,
  parseBookingPackageOfferInput,
  rejectClientBookingFinancialAuthority,
  resolveBookingPackageOffer,
} from "./booking-package-offer.js";
import {
  FULL_PAYMENT_PERCENTAGE,
  FULL_PAYMENT_RATE_BPS,
  requireNewBookingCanonicalPaymentTerms,
} from "./canonical-booking-payment-policy.js";
import {
  assertRefundPolicyAcknowledgements,
  buildProviderRequestRefundPolicyEvidence,
  parseBookingRefundPolicyRollout,
  parseRefundPolicyAcknowledgements,
  rejectClientRefundPolicyAuthority,
  resolveBookingRefundPolicies,
  REFUND_POLICY_ROLLOUT_DOCUMENT_ID,
  type BookingRefundPolicyRelationship,
  type ProviderRequestRefundPolicyEvidence,
} from "./booking-refund-policy.js";
import {
  normalizeCateringSchedule,
} from "./catering-schedule.js";
import {
  AVAILABILITY_COUNTED_REQUEST_STATUSES,
  manilaDateRange,
  validateProviderAvailability,
  type ProviderAvailabilityResult,
} from "../provider-availability/validate-provider-availability.js";

type UnknownRecord = Record<string, unknown>;

type AddOnSource =
  | "catering_provider"
  | "feasta_addon_provider";

type SelectedAddOn = {
  addonId: string;
  providerId: string;
  ownerId: string;
  name: string;
  category: string;
  price: number;
  downPaymentPercentage: number;
  source: AddOnSource;
};

type MarketplaceProvider = {
  providerId: string;
  ownerId: string;
  businessName: string;
  data: UnknownRecord;
};

type ProviderRequestService = {
  serviceId: string;
  name: string;
  category: string;
  price: number;
  downPaymentPercentage: number;
  downPaymentAmount: number;
};

type CateringSelectionType = "package" | "custom_menu";

type CustomMenuSelectionInput = {
  menuItemId: string;
  servingOptionId: string;
};

type ResolvedCustomMenuSelection = {
  menuItemId: string;
  menuItemName: string;
  category: string;
  servingOptionId: string;
  servingOptionName: string;
  servingDescription: string;
  minimumGuests: number;
  maximumGuests: number;
  price: number;
};

const COLLECTIONS = {
  users: "users",
  customers: "customers",
  providers: "providers",
  packages: "packages",
  addons: "addons",
  appSettings: "appSettings",
  mainEvents: "mainEvents",
  providerRequests: "providerRequests",
} as const;

/**
 * Creates the overall event and one request for each
 * selected provider.
 *
 * Prices, providers, packages, and add-ons are validated
 * and calculated exclusively on the server.
 */
function assertBeforeSubmissionPaymentDeadline(eventStartAt: Date): void {
  if (bookingSubmissionDeadlinePassedV3(eventStartAt, new Date())) {
    throw new HttpsError(
      "failed-precondition",
      "The payment deadline has passed. Choose an event date and start time more than 24 hours away.",
      {reason: "booking_submission_payment_deadline_passed"},
    );
  }
}

export const submitBookingRequest = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  (request) => handleBookingSelection(request, false),
);

export const getBookingPaymentAgreementDisclosures = onCall(
  {...appCheckCallableOptions, timeoutSeconds: 30},
  (request) => handleBookingSelection(request, true),
);

async function handleBookingSelection(request: CallableRequest, disclosureOnly: boolean) {
    const actor = requireAuth(request);

    await requireRole(actor.uid, ["customer"]);

    await enforceCallableRateLimit(request, {
      scope: disclosureOnly ? "bookings.paymentAgreementDisclosure" : "bookings.submit",
      limit: disclosureOnly ? 30 : 8,
      windowSeconds: 10 * 60,
    });

    try {
      const input = asRecord(request.data);
      const selectionFields = new Set(["clientRequestId", "providerId", "packageId", "cateringSelectionType",
        "serviceTier", "orderQuantity", "packageThemeId", "eventType", "eventDate", "eventTime", "eventEndTime", "eventLocation", "eventAddress",
        "sharedContractVersion", "expectedPackageRevision", "guestCount", "foodChoiceSelections",
        "selectedFoods", "selectedDecorations", "selectedFurniture", "menuSelections",
        "addonIds", "specialRequest",
        "willArrangeOwnAddOns", "customerArrangedAddOnsNote", "policyAcknowledgements", "agreementAcknowledgements"]);
      if (Object.keys(input).some(field => !selectionFields.has(field))) {
        throw new HttpsError("invalid-argument", "Booking selection contains unsupported fields.");
      }

      const hasV2Metadata = Object.hasOwn(input, "sharedContractVersion") ||
        Object.hasOwn(input, "expectedPackageRevision");
      if (hasV2Metadata && (input.sharedContractVersion !== 2 ||
          !Number.isSafeInteger(input.expectedPackageRevision) ||
          Number(input.expectedPackageRevision) < 1)) {
        throw new HttpsError("invalid-argument", "Invalid package version.");
      }
      rejectClientBookingFinancialAuthority(
        input,
      );

      const cateringSelectionType =
        parseCateringSelectionType(
          input.cateringSelectionType,
        );

      if (hasV2Metadata && cateringSelectionType !== "package") {
        throw new HttpsError("invalid-argument", "V2 metadata is only valid for package bookings.");
      }

      assertCateringSelectionShape(
        input,
        cateringSelectionType,
      );

      const {
        serviceTier,
        packageThemeId,
        orderQuantity,
      } = cateringSelectionType === "package"
        ? parseBookingPackageOfferInput(
            input,
          )
        : {
            serviceTier: null,
            packageThemeId: null,
            orderQuantity: null,
          };

      const clientRequestId = requireId(
        input,
        "clientRequestId",
      );

      const cateringProviderId = requireId(
        input,
        "providerId",
      );

      const packageId = cateringSelectionType === "package"
        ? requireId(
            input,
            "packageId",
          )
        : null;

      const menuSelections = cateringSelectionType === "custom_menu"
        ? requireCustomMenuSelections(
            input.menuSelections,
          )
        : [];

      const eventType = requireEventType(
        input,
        "eventType",
      );

      const rawEventTime = requireText(
        input,
        "eventTime",
        1,
        40,
      );

      let eventTime = rawEventTime;
      let eventEndTime: string | null;

      if (cateringSelectionType === "custom_menu") {
        eventEndTime = customMenuEventEndTime(rawEventTime);
      } else {
        const schedule = normalizeCateringSchedule({
          serviceTier,
          eventTime: rawEventTime,
          eventEndTime: input.eventEndTime,
        });
        if (!schedule.ok) {
          throw new HttpsError(
            "invalid-argument",
            schedule.message,
          );
        }
        eventTime = schedule.value.eventTime;
        eventEndTime = schedule.value.eventEndTime;
      }

      const eventLocation = requireText(
        input,
        "eventLocation",
        1,
        180,
      );

      const eventAddress = requireText(
        input,
        "eventAddress",
        1,
        500,
      );

      const specialRequest = optionalText(
        input,
        "specialRequest",
        1_000,
      );

      const customerArrangedAddOnsNote =
        optionalText(
          input,
          "customerArrangedAddOnsNote",
          500,
        );

      const guestCount = cateringSelectionType === "package"
        ? requireInteger(
            input,
            "guestCount",
            1,
            10_000,
          )
        : null;

      const eventDate = requireFutureDate(
        input.eventDate,
      );

      const submissionTime = new Date();

      const foodChoiceSelections = parseFoodChoiceSelections(input.foodChoiceSelections);
      const selectedFoods = cateringSelectionType === "package"
        ? requireStringList(
            input,
            "selectedFoods",
            50,
            120,
          )
        : [];

      const selectedDecorations = cateringSelectionType === "package"
        ? requireStringList(
            input,
            "selectedDecorations",
            50,
            120,
          )
        : [];

      const selectedFurniture = cateringSelectionType === "package"
        ? requireStringList(
            input,
            "selectedFurniture",
            50,
            120,
          )
        : [];

      const addonIds = [
        ...new Set(
          requireStringList(
            input,
            "addonIds",
            20,
            160,
          ),
        ),
      ];

      const willArrangeOwnAddOns =
        input.willArrangeOwnAddOns === true;

      rejectClientRefundPolicyAuthority(
        input,
      );

      const policyAcknowledgements =
        parseRefundPolicyAcknowledgements(
          input.policyAcknowledgements,
        );

      const authUser = await getAuth().getUser(
        actor.uid,
      );

      const bookingId = bookingOutcomeId(actor.uid, clientRequestId);

      const bookingCode =
        `BK-${bookingId
          .slice(0, 10)
          .toUpperCase()}`;

      const submissionFingerprint =
        createSubmissionFingerprint({
          customerId: actor.uid,
          cateringProviderId,
          packageId,
          eventType,
          eventDate:
            eventDate.toISOString(),
          eventTime,
          eventEndTime,
          eventLocation,
          eventAddress,
          guestCount,
          selectedFoods,
          ...(input.sharedContractVersion === 2 ? {sharedContractVersion: 2,
            expectedPackageRevision: input.expectedPackageRevision} : {}),
          ...(foodChoiceSelections.length ? {foodChoiceSelections} : {}),
          selectedDecorations,
          selectedFurniture,
          addonIds: [...addonIds].sort(),
          specialRequest,
          willArrangeOwnAddOns,
          customerArrangedAddOnsNote,
          ...(cateringSelectionType === "package"
            ? bookingOfferFingerprintFields({
                serviceTier,
                packageThemeId,
                orderQuantity,
              })
            : {
                cateringSelectionType,
                menuSelections,
              }),
        });

      const bookingReference = db
        .collection(COLLECTIONS.mainEvents)
        .doc(bookingId);

      const outcomeReference = db.collection("bookingSubmissionOutcomes").doc(bookingId);

      const userReference = db
        .collection(COLLECTIONS.users)
        .doc(actor.uid);

      const customerReference = db
        .collection(COLLECTIONS.customers)
        .doc(actor.uid);

      const cateringProviderReference = db
        .collection(COLLECTIONS.providers)
        .doc(cateringProviderId);

      const packageReference = packageId
        ? db
            .collection(COLLECTIONS.packages)
            .doc(packageId)
        : cateringProviderReference
            .collection("catalog")
            .doc("menu");

      const refundPolicyRolloutReference = db
        .collection(COLLECTIONS.appSettings)
        .doc(
          REFUND_POLICY_ROLLOUT_DOCUMENT_ID,
        );

      const cancellationPolicyReference = db
        .collection(COLLECTIONS.appSettings)
        .doc(
          CANCELLATION_POLICY_SETTINGS_DOC_ID,
        );

      const platformSettingsReference = db
        .collection(COLLECTIONS.appSettings)
        .doc("platform");

      const addonReferences = addonIds.map(
        (addonId) =>
          db
            .collection(COLLECTIONS.addons)
            .doc(addonId),
      );

      const result = await db.runTransaction(
        async (transaction) => {
          const [
            existingSnapshot,
            userSnapshot,
            customerSnapshot,
            cateringProviderSnapshot,
            packageSnapshot,
            refundPolicyRolloutSnapshot,
            cancellationPolicySettingsSnapshot,
            platformSettingsSnapshot,
            ...addonSnapshots
          ] = await Promise.all([
            transaction.get(bookingReference),
            transaction.get(userReference),
            transaction.get(customerReference),
            transaction.get(
              cateringProviderReference,
            ),
            transaction.get(packageReference),
            transaction.get(
              refundPolicyRolloutReference,
            ),
            transaction.get(
              cancellationPolicyReference,
            ),
            transaction.get(
              platformSettingsReference,
            ),
            ...addonReferences.map((reference) =>
              transaction.get(reference),
            ),
          ]);

          if (existingSnapshot.exists) {
            const existing =
              existingSnapshot.data() ?? {};

            if (
              existing.customerId !== actor.uid
            ) {
              throw new HttpsError(
                "permission-denied",
                "Booking ownership is invalid.",
              );
            }

            if (
              typeof existing
                .submissionFingerprint ===
                "string" &&
              existing.submissionFingerprint !==
                submissionFingerprint
            ) {
              throw new HttpsError(
                "already-exists",
                "This request identifier was already used for another booking.",
              );
            }

            return {
              bookingId,
              mainEventId: bookingId,
              providerRequestIds:
                normalizeStringArray(
                  existing.providerRequestIds,
                ),
              created: false,
            };
          }

          const outcomeSnapshot = await transaction.get(outcomeReference);
          assertNoRejectedSubmission(outcomeSnapshot.data(), actor.uid, clientRequestId, submissionFingerprint);

          await requireMaintenanceOpen(transaction, db, "intake");

          // A catalog transition must conflict with every NEW booking transaction.
          // Existing idempotent booking replays remain accessible above this gate.
          const occasionCatalogSnapshot = await transaction.get(
            db.collection("occasionCatalog").doc("current"),
          );
          if (stableOccasionPublicationGeneration(occasionCatalogSnapshot.data()) === null) {
            throw new HttpsError(
              "failed-precondition",
              "New booking submissions are unavailable during occasion maintenance.",
            );
          }

          const occasionSnapshot = await transaction.get(db.collection("occasions").doc(eventType));
          if (!activeOccasionAuthority(occasionSnapshot.data(), eventType)) {
            throw new HttpsError("failed-precondition",
              "This occasion is no longer available for new bookings.",
              {reason: "OCCASION_UNAVAILABLE"});
          }

          const initialPaymentRollout = await readInitialPaymentRollout(transaction);

          if (!userSnapshot.exists) {
            throw new HttpsError(
              "permission-denied",
              "Account is unavailable.",
            );
          }

          const user = userSnapshot.data() ?? {};

          if (!disclosureOnly) await assertNoCustomerBookingRestriction(transaction, db, actor.uid);

          assertBookingSubmissionAllowed(
            user,
            request.auth?.token
              .email_verified === true,
            authUser.phoneNumber,
          );

          if (!customerSnapshot.exists) {
            throw new HttpsError(
              "not-found",
              "Customer profile was not found.",
            );
          }

          const customer =
            customerSnapshot.data() ?? {};

          const refundPolicyRolloutMode =
            parseBookingRefundPolicyRollout({
              exists:
                refundPolicyRolloutSnapshot
                  .exists,
              data:
                refundPolicyRolloutSnapshot
                  .data(),
            });

          const customerPhoneNumber =
            stringValue(user.phoneNumber);

          if (!customerPhoneNumber) {
            throw new HttpsError(
              "failed-precondition",
              "A verified customer phone number is required.",
            );
          }

          if (
            !cateringProviderSnapshot.exists
          ) {
            throw new HttpsError(
              "failed-precondition",
              "Catering provider is unavailable.",
            );
          }

          const cateringProvider =
            cateringProviderSnapshot.data() ?? {};

          if (
            !isApprovedProviderForOperations(
              cateringProvider,
            )
          ) {
            throw new HttpsError(
              "failed-precondition",
              "Catering provider is unavailable.",
            );
          }

          const cateringProviderOwnerId =
            stringValue(
              cateringProvider.ownerId,
            );

          if (!cateringProviderOwnerId) {
            throw new HttpsError(
              "failed-precondition",
              "Catering provider ownership is invalid.",
            );
          }

          let packageData: UnknownRecord | null = null;
          let foodChoiceSnapshot: ReturnType<typeof resolveFoodChoiceSelections> = [];
          let storedPackageName = "Custom menu";
          let packagePrice = 0;
          let resolvedMenuSelections:
            ResolvedCustomMenuSelection[] = [];
          let resolvedPackageOffer:
            ReturnType<typeof resolveBookingPackageOffer>;
          let packagePaymentTerms:
            ReturnType<typeof requireNewBookingCanonicalPaymentTerms>;

          if (cateringSelectionType === "package") {
            if (!packageSnapshot.exists) {
              throw new HttpsError(
                "failed-precondition",
                "Package is unavailable.",
              );
            }

            if (guestCount === null) {
              throw new HttpsError(
                "invalid-argument",
                "Guest count is invalid.",
              );
            }

            packageData =
              packageSnapshot.data() ?? {};

            let verifiedV2 = false;
            if (packageData.occasionSchemaVersion === 2 && input.sharedContractVersion === 2) {
              await requireCustomerPackageV2(transaction, packageData, "booking");
              if (packageData.revision !== input.expectedPackageRevision) {
                throw new HttpsError("aborted", "Package changed. Reload your selections.",
                  {reason: "REVISION_CONFLICT"});
              }
              verifiedV2 = true;
            }
            if (!verifiedV2 && (input.sharedContractVersion === 2 ||
              !isLegacyOccasionPackage(packageData))) {
              throw new HttpsError(
                "failed-precondition",
                "This package needs verified occasion compatibility before booking.",
              );
            }

            assertBookingPackageValid(
              validateBookingPackage({
                packageData,
                verifiedV2,
                expectedProviderId:
                  cateringProviderId,
                submittedEventType:
                  eventType,
                guestCount,
              }),
            );

            foodChoiceSnapshot = resolveFoodChoiceSelections(packageData, foodChoiceSelections);

            validatePackageSelections(
              selectedFoods,
              packageData.foodInclusions,
              "selectedFoods",
            );

            const tierInclusions = verifiedV2 ? resolveOfferV2(Object.fromEntries(
              ["offerSchemaVersion", "serviceOptions", "serviceInclusions", "decorInclusions",
                "furnitureInclusions", "foodInclusions", "price", "equipmentInclusions",
                "pricingModel", "foodChoiceGroups"].filter(k => Object.hasOwn(packageData!, k))
                .map(k => [k, packageData![k]])), serviceTier) : null;
            validatePackageSelections(
              selectedDecorations,
              tierInclusions?.decorInclusions ?? packageData.decorInclusions,
              "selectedDecorations",
            );

            validatePackageSelections(
              selectedFurniture,
              tierInclusions?.furnitureInclusions ?? packageData.furnitureInclusions,
              "selectedFurniture",
            );

            storedPackageName = stringValue(
              packageData.name,
            );

            resolvedPackageOffer =
              resolveBookingPackageOffer({
                guestCount,
                packageData,
                serviceTier,
                packageThemeId,
                orderQuantity,
              });

            packagePrice =
              resolvedPackageOffer.basePrice;

            packagePaymentTerms =
              requireNewBookingCanonicalPaymentTerms(
                buildPackagePaymentTermsSnapshot(
                  packageData,
                ),
              );
          } else {
            if (!packageSnapshot.exists) {
              throw new HttpsError(
                "failed-precondition",
                "Provider menu is unavailable.",
              );
            }

            resolvedMenuSelections =
              resolveCustomMenuSelections(
                packageSnapshot.data()?.images,
                menuSelections,
              );

            packagePrice = calculateCustomMenuTotal(
              resolvedMenuSelections,
            );

            resolvedPackageOffer = {
              basePrice: packagePrice,
              selection: {
                serviceTier: null,
                serviceTierLabel: null,
                serviceTierIncludedServices: [],
                packageThemeId: null,
                packageThemeName: null,
                packageThemeDescription: null,
                packageThemeImageUrls: [],
              },
            };

            // Menu bookings have no package terms. They still
            // follow the current full-payment booking policy.
            packagePaymentTerms =
              requireNewBookingCanonicalPaymentTerms({
                schemaVersion: 1,
                source: "canonical_package",
                paymentPolicy: "full_payment",
                depositRateBps:
                  FULL_PAYMENT_RATE_BPS,
                balanceDueDaysBeforeEvent: null,
                usesLegacyPaymentTerms: false,
              });
          }

          const resolvedGuestCount = guestCount ??
            Math.max(
              ...resolvedMenuSelections.map(
                (selection) =>
                  selection.maximumGuests,
              ),
            );

          // The custom-menu contract has no category; its full-payment terms
          // need no deposit eligibility policy or fabricated category evidence.
          const bookingPaymentPolicySnapshot = cateringSelectionType === "package"
            ? await loadBookingPaymentPolicySnapshot({transaction, packageId, packageData})
            : null;
          const submissionEligibility = evaluateSubmissionPaymentEligibility({eventDate, eventTime,
            submissionTime, packagePaymentTerms, bookingPaymentPolicySnapshot});

          // Reject expired schedules before disclosing terms or creating requests.
          assertBeforeSubmissionPaymentDeadline(submissionEligibility.eventStartAt);
          const canonicalPolicyEvidence = {...bookingPolicyV3Evidence(submissionEligibility.eventStartAt, Timestamp.fromDate),
            lifecycleNextTransitionAt: null, remainingBalanceNextCheckAt: null};
          const initialPaymentEligibilityEvidence = {
            initialPaymentEligibilitySchemaVersion: 3,
            initialPaymentEligibility: {...submissionEligibility,
              evaluatedAt: Timestamp.fromDate(submissionTime), submittedAt: Timestamp.fromDate(submissionTime),
              eventStartAt: Timestamp.fromDate(submissionEligibility.eventStartAt)},
          };

          const packageDownPaymentPercentage =
            packagePaymentTerms.depositRateBps / 100;

          const alreadyLoadedTargets = new Map<
            string,
            typeof packageSnapshot
          >();
          if (cateringSelectionType === "package" && packageId && packageSnapshot.exists) {
            alreadyLoadedTargets.set(`package:${packageId}`, packageSnapshot);
          }
          for (const addonSnap of addonSnapshots) {
            if (addonSnap.exists) {
              alreadyLoadedTargets.set(`addon:${addonSnap.id}`, addonSnap);
            }
          }

          const loadedDiscounts = await loadBookingDiscountsInTransaction(
            transaction,
            db,
            {
              discountIds: [
                cateringSelectionType === "package" && packageData
                  ? readOfferingActiveDiscountId(packageData)
                  : null,
                ...addonSnapshots.map((snap) =>
                  snap.exists ? readOfferingActiveDiscountId(snap.data()) : null,
                ),
              ],
              loadCappedTargetMirrors: !disclosureOnly,
              alreadyLoadedTargets,
            },
          );

          const appliedAtTimestamp = Timestamp.fromDate(submissionTime);
          const cateringDiscountItems: BookingDiscountSnapshotItem[] = [];
          let originalPackagePrice = packagePrice;
          if (cateringSelectionType === "package" && packageId && packageData) {
            const origPkgCentavos = Math.round(packagePrice * 100);
            const resolvedPkgDiscount = resolveOfferingDiscountFromLoaded({
              loaded: loadedDiscounts,
              offeringData: packageData,
              targetType: "package",
              targetId: packageId,
              targetName: storedPackageName || "Catering package",
              originalSubtotalInCentavos: origPkgCentavos,
              now: submissionTime,
            });
            if (resolvedPkgDiscount.item) {
              cateringDiscountItems.push(resolvedPkgDiscount.item);
              originalPackagePrice = origPkgCentavos / 100;
              packagePrice =
                resolvedPkgDiscount.discountedSubtotalInCentavos / 100;
            }
          }

          const marketplaceDiscountItemsByProvider = new Map<
            string,
            {
              items: BookingDiscountSnapshotItem[];
              originalSubtotalCentavos: number;
              discountedSubtotalCentavos: number;
            }
          >();
          let cateringOriginalAddonsCentavos = 0;
          let cateringDiscountedAddonsCentavos = 0;

          const selectedAddOns =
            addonSnapshots.map(
              (snapshot): SelectedAddOn => {
                if (!snapshot.exists) {
                  throw new HttpsError(
                    "failed-precondition",
                    "An add-on is unavailable.",
                  );
                }

                const addon =
                  snapshot.data() ?? {};

                if (
                  addon.isActive !== true ||
                  addon.isAvailable !== true ||
                  addon.isPublished !== true ||
                  addon.status !== "published" ||
                  addon.isDeleted === true
                ) {
                  throw new HttpsError(
                    "failed-precondition",
                    "An add-on is unavailable.",
                  );
                }

                const addonProviderId =
                  stringValue(addon.providerId);

                const addonOwnerId =
                  stringValue(addon.ownerId);

                if (
                  !addonProviderId ||
                  !addonOwnerId
                ) {
                  throw new HttpsError(
                    "failed-precondition",
                    "An add-on provider is invalid.",
                  );
                }

                const addonPricingType =
                  typeof addon.pricingType === "string"
                    ? addon.pricingType.trim()
                    : "fixed";
                if (addonPricingType === "custom_quote") {
                  throw new HttpsError(
                    "failed-precondition",
                    "Custom-quote add-ons cannot be booked directly without a confirmed quote.",
                  );
                }

                const rawPrice =
                  requireStoredMoney(
                    addon.price,
                    "Add-on price",
                  );

                const addonName =
                  stringValue(addon.name) ||
                  "Unnamed add-on";

                const unitAddonCentavos = Math.round(rawPrice * 100);
                let origAddonCentavos = unitAddonCentavos;
                if (addonPricingType === "per_guest") {
                  if (guestCount === null || guestCount < 1) {
                    throw new HttpsError(
                      "invalid-argument",
                      "Guest count is required for per-guest add-on services.",
                    );
                  }
                  origAddonCentavos = unitAddonCentavos * guestCount;
                }
                const resolvedAddonDiscount = resolveOfferingDiscountFromLoaded({
                  loaded: loadedDiscounts,
                  offeringData: addon,
                  targetType: "addon",
                  targetId: snapshot.id,
                  targetName: addonName,
                  originalSubtotalInCentavos: origAddonCentavos,
                  now: submissionTime,
                });
                const price =
                  resolvedAddonDiscount.discountedSubtotalInCentavos / 100;

                const source: AddOnSource =
                  addonProviderId ===
                  cateringProviderId
                    ? "catering_provider"
                    : "feasta_addon_provider";

                if (source === "catering_provider") {
                  cateringOriginalAddonsCentavos += origAddonCentavos;
                  cateringDiscountedAddonsCentavos +=
                    resolvedAddonDiscount.discountedSubtotalInCentavos;
                  if (resolvedAddonDiscount.item) {
                    cateringDiscountItems.push(resolvedAddonDiscount.item);
                  }
                } else {
                  const bucket = marketplaceDiscountItemsByProvider.get(
                    addonProviderId,
                  ) ?? {
                    items: [],
                    originalSubtotalCentavos: 0,
                    discountedSubtotalCentavos: 0,
                  };
                  bucket.originalSubtotalCentavos += origAddonCentavos;
                  bucket.discountedSubtotalCentavos +=
                    resolvedAddonDiscount.discountedSubtotalInCentavos;
                  if (resolvedAddonDiscount.item) {
                    bucket.items.push(resolvedAddonDiscount.item);
                  }
                  marketplaceDiscountItemsByProvider.set(
                    addonProviderId,
                    bucket,
                  );
                }

                return {
                  addonId: snapshot.id,
                  providerId:
                    addonProviderId,
                  ownerId:
                    addonOwnerId,
                  name: addonName,
                  category:
                    stringValue(
                      addon.category,
                    ) || "event_service",
                  price,
                  downPaymentPercentage:
                    FULL_PAYMENT_PERCENTAGE,
                  source,
                };
              },
            );

          const cateringDiscountSnapshot = buildBookingDiscountSnapshot({
            items: cateringDiscountItems,
            originalServiceSubtotalInCentavos:
              Math.round(originalPackagePrice * 100) +
              cateringOriginalAddonsCentavos,
            discountedServiceSubtotalInCentavos:
              Math.round(packagePrice * 100) +
              cateringDiscountedAddonsCentavos,
            appliedAt: appliedAtTimestamp,
          });

          const marketplaceDiscountSnapshotsByProvider = new Map<
            string,
            FirestoreBookingDiscountSnapshot
          >();
          for (const [mpProviderId, bucket] of marketplaceDiscountItemsByProvider.entries()) {
            const snap = buildBookingDiscountSnapshot({
              items: bucket.items,
              originalServiceSubtotalInCentavos: bucket.originalSubtotalCentavos,
              discountedServiceSubtotalInCentavos: bucket.discountedSubtotalCentavos,
              appliedAt: appliedAtTimestamp,
            });
            if (snap) {
              marketplaceDiscountSnapshotsByProvider.set(mpProviderId, snap);
            }
          }

          const allAppliedDiscountIds: string[] = [
            ...(cateringDiscountSnapshot?.reservedDiscountIds ?? []),
            ...[...marketplaceDiscountSnapshotsByProvider.values()].flatMap(
              (snap) => snap.reservedDiscountIds,
            ),
          ];

          const cateringAddOns =
            selectedAddOns.filter(
              (addon) =>
                addon.source ===
                "catering_provider",
            );

          const marketplaceAddOns =
            selectedAddOns.filter(
              (addon) =>
                addon.source ===
                "feasta_addon_provider",
            );

          const marketplaceAddOnsByProvider =
            groupAddOnsByProvider(
              marketplaceAddOns,
            );

          const marketplaceProviderIds = [
            ...marketplaceAddOnsByProvider.keys(),
          ];

          const marketplaceProviderSnapshots =
            await Promise.all(
              marketplaceProviderIds.map(
                (providerId) =>
                  transaction.get(
                    db
                      .collection(
                        COLLECTIONS.providers,
                      )
                      .doc(providerId),
                  ),
              ),
            );

          const marketplaceProviders =
            new Map<
              string,
              MarketplaceProvider
            >();

          for (
            const providerSnapshot of
            marketplaceProviderSnapshots
          ) {
            if (!providerSnapshot.exists) {
              throw new HttpsError(
                "failed-precondition",
                "An add-on provider is unavailable.",
              );
            }

            const provider =
              providerSnapshot.data() ?? {};

            if (
              !isApprovedProviderForOperations(
                provider,
              )
            ) {
              throw new HttpsError(
                "failed-precondition",
                "An add-on provider is unavailable.",
              );
            }

            const ownerId = stringValue(
              provider.ownerId,
            );

            if (!ownerId) {
              throw new HttpsError(
                "failed-precondition",
                "An add-on provider owner is invalid.",
              );
            }

            marketplaceProviders.set(
              providerSnapshot.id,
              {
                providerId:
                  providerSnapshot.id,
                ownerId,
                businessName:
                  stringValue(
                    provider.businessName,
                  ) || "Unnamed provider",
                data: provider,
              },
            );
          }

          const providerOwnerIds = [
            ...new Set([
              cateringProviderOwnerId,
              ...[
                ...marketplaceProviders.values(),
              ].map(
                  (provider) =>
                    provider.ownerId,
                ),
            ]),
          ];

          const providerOwnerSnapshots =
            await Promise.all(
              providerOwnerIds.map(
                (ownerId) =>
                  transaction.get(
                    db
                      .collection(
                        COLLECTIONS.users,
                      )
                      .doc(ownerId),
                  ),
              ),
            );

          const providerOwners = new Map(
            providerOwnerSnapshots.map(
              (snapshot) => [
                snapshot.id,
                snapshot.exists ?
                  snapshot.data() ?? {} :
                  {},
              ],
            ),
          );

          if (
            !isProviderPubliclyEligible(
              {
                ...cateringProvider,
                id: cateringProviderId,
              },
              providerOwners.get(
                cateringProviderOwnerId,
              ) ?? {},
            )
          ) {
            throw new HttpsError(
              "failed-precondition",
              "Catering provider is unavailable.",
            );
          }

          for (
            const provider of
            marketplaceProviders.values()
          ) {
            if (
              !isProviderPubliclyEligible(
                {
                  ...provider.data,
                  id: provider.providerId,
                },
                providerOwners.get(
                  provider.ownerId,
                ) ?? {},
              )
            ) {
              throw new HttpsError(
                "failed-precondition",
                "An add-on provider is unavailable.",
              );
            }
          }

          const checkedAddOnCategories = new Set<string>();
          for (const addon of selectedAddOns) {
            const expectedOwnerId =
              addon.providerId ===
                cateringProviderId ?
                cateringProviderOwnerId :
                marketplaceProviders.get(
                  addon.providerId,
                )?.ownerId;

            if (
              !expectedOwnerId ||
              addon.ownerId !==
                expectedOwnerId ||
              !isServiceCategoryCode(addon.category)
            ) {
              throw new HttpsError(
                "failed-precondition",
                "An add-on is unavailable.",
              );
            }

            if (!checkedAddOnCategories.has(addon.category)) {
              await requireActiveServiceCategoryInTransaction(
                transaction,
                addon.category,
                "addon",
              );
              checkedAddOnCategories.add(addon.category);
            }
          }

          const refundPolicyEvidence =
            new Map<
              string,
              ProviderRequestRefundPolicyEvidence<FieldValue>
            >();

          if (refundPolicyRolloutMode === "required") {
            const relationships:
              BookingRefundPolicyRelationship[] = [
                {
                  providerId:
                    cateringProviderId,
                  providerName:
                    stringValue(
                      cateringProvider
                        .businessName,
                    ),
                  providerData:
                    cateringProvider,
                  packageRecord:
                    packageId && packageData
                      ? {
                          packageId,
                          data: packageData,
                        }
                      : null,
                },
                ...[
                  ...marketplaceProviders
                    .values(),
                ].map(
                  (provider) => ({
                    providerId:
                      provider.providerId,
                    providerName:
                      provider.businessName,
                    providerData:
                      provider.data,
                    packageRecord: null,
                  }),
                ),
              ];
            const policies =
              resolveBookingRefundPolicies(
                relationships,
              );

            if (!disclosureOnly) {
              const rejection = rejectAcknowledgementInTransaction(transaction, outcomeReference,
                {customerId: actor.uid, clientRequestId, submissionFingerprint},
                () => assertRefundPolicyAcknowledgements(policies, policyAcknowledgements));
              if (rejection) return {rejection};
            }

            const evidenceTimestamp =
              serverTimestamp();

            for (
              const policy of policies.values()
            ) {
              refundPolicyEvidence.set(
                policy.providerId,
                buildProviderRequestRefundPolicyEvidence(
                  policy,
                  evidenceTimestamp,
                ),
              );
            }
          }

          const cateringServices:
            ProviderRequestService[] = [
              ...(cateringSelectionType === "package"
                ? [{
                    serviceId: packageId ?? "",
                    name:
                      storedPackageName ||
                      "Catering package",
                    category:
                      "catering_package",
                    price: packagePrice,
                    downPaymentPercentage:
                      packageDownPaymentPercentage,
                    downPaymentAmount:
                      calculateDownPayment(
                        packagePrice,
                        packageDownPaymentPercentage,
                      ),
                  }]
                : resolvedMenuSelections.map(
                    customMenuSelectionService,
                  )),
              ...cateringAddOns.map(
                (addon) =>
                  serviceFromAddOn(addon),
              ),
            ];

          const platformCommissionRateBps =
            resolvePlatformCommissionRateBps(
              platformSettingsSnapshot.exists
                ? platformSettingsSnapshot.data()
                : null,
            );

          const cateringSubtotal =
            calculateServiceTotal(
              cateringServices,
            );

          const cateringServiceDownPaymentAmount =
            calculateServiceDownPayment(
              cateringServices,
            );

          const cateringServiceSubtotalCentavos =
            Math.round(cateringSubtotal * 100);
          const cateringPlatformFeeCentavos =
            computeCustomerPaidPlatformFeeInCentavos(
              cateringServiceSubtotalCentavos,
              platformCommissionRateBps,
            );
          const cateringGrossCentavos =
            cateringServiceSubtotalCentavos +
            cateringPlatformFeeCentavos;
          const cateringGrossAmount =
            cateringGrossCentavos / 100;

          // Front-load the full FEASTA service fee on the first payment:
          // service deposit + entire fee; remaining balance is service only.
          const cateringRequiredUpfrontCentavos =
            computeCustomerPaidDepositUpfrontInCentavos({
              serviceSubtotalInCentavos: cateringServiceSubtotalCentavos,
              platformFeeInCentavos: cateringPlatformFeeCentavos,
              serviceDepositInCentavos: Math.round(
                cateringServiceDownPaymentAmount * 100,
              ),
            });

          const cateringDownPaymentAmount =
            cateringRequiredUpfrontCentavos / 100;
          const cateringRemainingBalance =
            (cateringGrossCentavos - cateringRequiredUpfrontCentavos) / 100;

          // Display/compatibility projection of the gross customer-payable amounts.
          // Payment authority remains the financial snapshot in centavos.
          const cateringDownPaymentPercentage =
            cateringGrossCentavos === 0
              ? 0
              : roundCurrency(
                  (cateringRequiredUpfrontCentavos / cateringGrossCentavos) *
                    100,
                );

          const marketplaceAddOnsTotal =
            calculateServiceTotal(
              marketplaceAddOns.map(
                (addon) =>
                  serviceFromAddOn(addon),
              ),
            );

          const providerRequestIds: string[] =
            [];

          const cateringRequestId =
            createProviderRequestId(
              bookingId,
              "catering",
              cateringProviderId,
            );

          providerRequestIds.push(
            cateringRequestId,
          );

          const marketplaceRequestEntries = [
            ...marketplaceAddOnsByProvider
              .entries(),
          ];

          const marketplaceFinancialsByProvider = new Map(
            marketplaceRequestEntries.map(([providerId, addons]) => {
              const services = addons.map(serviceFromAddOn);
              const serviceSubtotalCentavos = Math.round(
                calculateServiceTotal(services) * 100,
              );
              const platformFeeCentavos =
                computeCustomerPaidPlatformFeeInCentavos(
                  serviceSubtotalCentavos,
                  platformCommissionRateBps,
                );
              const grossCentavos =
                serviceSubtotalCentavos + platformFeeCentavos;
              return [
                providerId,
                {
                  serviceSubtotalCentavos,
                  platformFeeCentavos,
                  grossCentavos,
                },
              ];
            }),
          );

          const totalMarketplaceGrossAmount = roundCurrency(
            [...marketplaceFinancialsByProvider.values()].reduce(
              (sum, item) => sum + item.grossCentavos,
              0,
            ) / 100,
          );

          const estimatedEventTotal =
            roundCurrency(
              cateringGrossAmount +
                totalMarketplaceGrossAmount,
            );

          const agreements = [
            buildBookingPaymentAgreement({customerId: actor.uid, providerId: cateringProviderId,
              providerName: stringValue(cateringProvider.businessName),
              serviceNames:
                cateringServices.map(
                  (service) => service.name,
                ),

              serviceTierLabel:
                resolvedPackageOffer
                  .selection
                  .serviceTierLabel ??
                null,
              selection: {cateringSelectionType, packageId, services: cateringServices,
                offer: resolvedPackageOffer.selection, guestCount: resolvedGuestCount,
                ...(foodChoiceSnapshot.length ? {foodChoiceSelections: foodChoiceSnapshot} : {}),
                selectedFoods, selectedDecorations, selectedFurniture},
              eventStartAt: submissionEligibility.eventStartAt,
              eventEndTime: eventEndTime ?? "",
              grossAmountInCentavos: cateringGrossCentavos,
              requiredUpfrontAmountInCentavos: cateringRequiredUpfrontCentavos,
              serviceSubtotalInCentavos: cateringServiceSubtotalCentavos,
              platformFeeInCentavos: cateringPlatformFeeCentavos,
              platformCommissionRateBps,
              depositEligible: submissionEligibility.depositEligible,
              eligibilityReason: submissionEligibility.reason,
              paymentPolicy: {packagePaymentTerms, bookingPaymentPolicySnapshot},
              refundPolicy: refundPolicyEvidence.get(cateringProviderId)?.refundPolicySnapshot ?? null}),
            ...marketplaceRequestEntries.map(([providerId, addons]) => {
              const marketplaceFinancial =
                marketplaceFinancialsByProvider.get(providerId)!;
              return buildBookingPaymentAgreement({
                customerId: actor.uid, providerId, providerName: marketplaceProviders.get(providerId)!.businessName,
                serviceNames:
                  addons
                    .map(serviceFromAddOn)
                    .map(
                      (service) =>
                        service.name,
                    ),

                serviceTierLabel: null,
                selection: {services: addons.map(serviceFromAddOn)}, eventStartAt: submissionEligibility.eventStartAt,
                eventEndTime: eventEndTime ?? "",
                grossAmountInCentavos: marketplaceFinancial.grossCentavos,
                requiredUpfrontAmountInCentavos: marketplaceFinancial.grossCentavos,
                serviceSubtotalInCentavos: marketplaceFinancial.serviceSubtotalCentavos,
                platformFeeInCentavos: marketplaceFinancial.platformFeeCentavos,
                platformCommissionRateBps,
                depositEligible: false, paymentPolicy: {paymentPolicy: "full_payment"},
                refundPolicy: refundPolicyEvidence.get(providerId)?.refundPolicySnapshot ?? null});
            }),
          ];
          if (disclosureOnly) {
            recordMaintenanceAdmission(transaction, db);
            return {
              bookingId,
              mainEventId:
                bookingId,

              providerRequestIds: [],

              created: false,

              agreements:
                agreements.map(
                  bookingPaymentAgreementDisclosure,
                ),
            };
          }
          const frozenAgreement = (providerId: string) => ({bookingPaymentAgreement: {
            ...agreements.find(agreement => agreement.providerId === providerId)!,
            agreedAt: Timestamp.fromDate(submissionTime),
          }});

          const adminCancellationPolicy = parseStoredAdminCancellationPolicy(
            cancellationPolicySettingsSnapshot.exists
              ? cancellationPolicySettingsSnapshot.data()
              : null,
          );
          const submittedTimestamp = Timestamp.fromDate(submissionTime);
          const frozenCancellationSnapshot = (providerData: Record<string, unknown>) =>
            buildCancellationPolicySnapshot({
              effective: resolveEffectiveCancellationPolicy(
                parseStoredProviderCancellationPolicy(providerData.cancellationPolicy),
                adminCancellationPolicy,
              ),
              eventStartAt: submissionEligibility.eventStartAt,
              submittedAt: submissionTime,
              capturedAt: submittedTimestamp,
            });

          for (
            const [
              marketplaceProviderId,
            ] of marketplaceRequestEntries
          ) {
            providerRequestIds.push(
              createProviderRequestId(
                bookingId,
                "addon",
                marketplaceProviderId,
              ),
            );
          }

          const providerRequestCount =
            providerRequestIds.length;

          const eventDateRange =
            manilaDateRange(eventDate);

          if (!eventDateRange) {
            throw new HttpsError(
              "invalid-argument",
              "The event date is invalid.",
            );
          }

          const availabilityCandidates = [
            {
              providerId:
                cateringProviderId,
              providerRequestId:
                cateringRequestId,
              type: "catering" as const,
              providerData:
                cateringProvider,
              services:
                cateringServices,
            },
            ...marketplaceRequestEntries.map(
              ([providerId, addons]) => ({
                providerId,
                providerRequestId:
                  createProviderRequestId(
                    bookingId,
                    "addon",
                    providerId,
                  ),
                type: "addon" as const,
                providerData:
                  marketplaceProviders.get(
                    providerId,
                  )?.data ?? {},
                services:
                  addons.map(
                    (addon) =>
                      serviceFromAddOn(
                        addon,
                      ),
                  ),
              }),
            ),
          ];

          const availabilitySnapshots =
            await Promise.all(
              availabilityCandidates.map(
                (candidate) =>
                  transaction.get(
                    db
                      .collection(
                        COLLECTIONS
                          .providerRequests,
                      )
                      .where(
                        "providerId",
                        "==",
                        candidate.providerId,
                      )
                      .where(
                        "eventDate",
                        ">=",
                        Timestamp.fromDate(
                          eventDateRange.start,
                        ),
                      )
                      .where(
                        "eventDate",
                        "<",
                        Timestamp.fromDate(
                          eventDateRange.end,
                        ),
                      )
                      .where(
                        "status",
                        "in",
                        [
                          ...AVAILABILITY_COUNTED_REQUEST_STATUSES,
                        ],
                      ),
                  ),
              ),
            );

          availabilityCandidates.forEach(
            (candidate, index) => {
              const snapshot =
                availabilitySnapshots[index];

              if (!snapshot) {
                throw new HttpsError(
                  "failed-precondition",
                  "Booking conditions changed; refresh and try again.",
                );
              }

              assertProviderAvailable(
                validateProviderAvailability({
                  providerData:
                    candidate.providerData,
                  request: {
                    providerRequestId:
                      candidate
                        .providerRequestId,
                    type:
                      candidate.type,
                    eventDate,
                    eventTime,
                    eventEndTime,
                    serviceTier,
                    guestCount:
                      resolvedGuestCount,
                    services:
                      candidate.services,
                    eventLocation,
                  },
                  existingBookings:
                    snapshot.docs.map(
                      (document) => ({
                        ...document.data(),
                        providerRequestId:
                          document.id,
                        status:
                          document.data()
                            .status,
                        eventTime:
                          document.data()
                            .eventTime,
                        eventEndTime:
                          document.data()
                            .eventEndTime,
                        serviceTier:
                          document.data()
                            .serviceTier,
                        expiresAt:
                          document.data()
                            .expiresAt,
                        acceptedAt:
                          document.data()
                            .acceptedAt,
                      }),
                    ),
                  now: submissionTime,
                }),
              );
            },
          );

          // Recheck immediately before writing because the transaction may
          // have crossed the deadline while validating the booking.
          assertBeforeSubmissionPaymentDeadline(submissionEligibility.eventStartAt);

          recordMaintenanceAdmission(transaction, db);

          // Register the submitted booking under its occasion in the same
          // transaction as the canonical mainEvent and providerRequests.
          // This registry is not authoritative until historical coverage
          // and all dependency writers have been independently verified.
          const occasionDependencyEntry = {
            schemaVersion: 1 as const,
            kind: "submitted_booking" as const,
            occasionId: eventType,
            sourceId: bookingId,
            sourcePath: bookingReference.path,
          };

          transaction.create(
            db.doc(occasionDependencyEntryPath(occasionDependencyEntry)),
            occasionDependencyEntry,
          );

          transaction.create(
            bookingReference,
            {
              bookingId,
              mainEventId: bookingId,
              bookingCode,
              customerViolationPolicyVersion: 1,
              clientRequestId,
              submissionFingerprint,

              customerId: actor.uid,
              customerFirstName:
                stringValue(
                  customer.firstName,
                ),
              customerLastName:
                stringValue(customer.lastName),
              customerEmail:
                stringValue(customer.email),
              customerPhoneNumber,

              providerId:
                cateringProviderId,
              currentProviderId:
                cateringProviderId,
              originalProviderId:
                cateringProviderId,
              providerBusinessName:
                stringValue(
                  cateringProvider
                    .businessName,
                ),

              cateringSelectionType,
              packageId,
              packageName: storedPackageName,

              ...resolvedPackageOffer.selection,

              packagePaymentTerms,
              ...initialPaymentEligibilityEvidence,
              ...canonicalPolicyEvidence,
              ...frozenAgreement(cateringProviderId),
              ...(bookingPaymentPolicySnapshot ? {
                bookingPaymentPolicySnapshot,
                bookingPaymentPolicyCapturedAt: serverTimestamp(),
                bookingPaymentPolicyCapturedAtStage: "submission",
              } : {}),

              menuSelections:
                cateringSelectionType ===
                  "custom_menu"
                  ? resolvedMenuSelections
                  : [],

              eventType,
              eventDate:
                Timestamp.fromDate(
                  eventDate,
                ),
              eventTime,
              eventEndTime,
              guestCount: resolvedGuestCount,
              eventLocation,
              eventAddress,

              selectedFoods,
              ...(foodChoiceSnapshot.length ? {foodChoiceSelections: foodChoiceSnapshot} : {}),
              selectedDecorations,
              selectedFurniture,
              selectedAddOns: selectedAddOns.map((addon, index) => {
                const serviceProvider = addon.source === "catering_provider"
                  ? cateringProvider : marketplaceProviders.get(addon.providerId)?.data;
                const terms = supportsServicePackageDetails(serviceProvider?.businessRegistrationType, addon.category)
                  ? readFreelanceServiceDetails(addonSnapshots[index].get("freelanceDetails"))
                  : null;
                if (!terms) return addon;
                const {deliverables, collaboration, collaborationNotes, coverageMinutes, inclusions, planning, crewSize, clientRequirements} = terms;
                if (!deliverables.length && !collaboration && !collaborationNotes && !coverageMinutes &&
                    !inclusions?.length && !planning && !crewSize && !clientRequirements) return addon;
                return {...addon, freelanceFulfillment: {deliverables, collaboration, collaborationNotes,
                  ...(coverageMinutes ? {coverageMinutes} : {}), ...(inclusions?.length ? {inclusions} : {}),
                  ...(planning ? {planning} : {}), ...(crewSize ? {crewSize} : {}),
                  ...(clientRequirements ? {clientRequirements} : {})}};
              }),

              willArrangeOwnAddOns,
              customerArrangedAddOnsNote,
              outsidePlatformServicesMonitored:
                false,

              specialRequest,

              packagePrice,
              cateringAddOnsTotal:
                roundCurrency(
                  cateringSubtotal -
                    packagePrice,
                ),
              marketplaceAddOnsTotal,
              cateringSubtotal,
              estimatedEventTotal,

              // Compatibility fields used by the
              // current catering payment workflow.
              addOnsTotal:
                roundCurrency(
                  cateringSubtotal -
                    packagePrice,
                ),
              serviceSubtotalInCentavos:
                cateringServiceSubtotalCentavos,
              ...(cateringDiscountSnapshot ? {discountSnapshot: cateringDiscountSnapshot} : {}),
              platformFeeInCentavos:
                cateringPlatformFeeCentavos,
              platformCommissionRateBps,
              platformCommissionModel:
                PLATFORM_COMMISSION_MODEL_CUSTOMER_PAID_FLAT_V1,
              totalAmount:
                cateringGrossAmount,
              downPaymentPercentage:
                cateringDownPaymentPercentage,
              downPaymentAmount:
                cateringDownPaymentAmount,
              remainingBalance:
                cateringRemainingBalance,

              status:
                "pending_provider_approval",
              paymentStatus: "unpaid",
              recoveryStatus: "none",
              cancellationStatus: "none",
              refundStatus: "none",
              refundAmount: 0,

              providerRequestIds,
              providerRequestCount,
              pendingProviderRequestCount:
                providerRequestCount,
              confirmedProviderRequestCount: 0,
              rejectedProviderRequestCount: 0,
              completedProviderRequestCount: 0,

              rejectedByProviderIds: [],

              submittedAt: serverTimestamp(),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          );

          transaction.create(
            bookingReference
              .collection("timeline")
              .doc(),
            {
              status:
                "pending_provider_approval",
              title:
                "Booking Request Submitted",
              description:
                "Customer submitted booking requests to the selected providers.",
              createdBy: actor.uid,
              createdByRole: "customer",
              createdAt: serverTimestamp(),
            },
          );

          transaction.create(
            db
              .collection(
                COLLECTIONS.providerRequests,
              )
              .doc(cateringRequestId),
            {
              providerRequestId:
                cateringRequestId,
              mainEventId: bookingId,
              bookingId,

              customerId: actor.uid,
              customerFirstName:
                stringValue(
                  customer.firstName,
                ),
              customerLastName:
                stringValue(customer.lastName),
              customerEmail:
                stringValue(customer.email),
              customerPhoneNumber,

              providerId:
                cateringProviderId,
              providerBusinessName:
                stringValue(
                  cateringProvider
                    .businessName,
                ),

              type: "catering",

              cateringSelectionType,
              packageId,
              packageName: storedPackageName,

              ...resolvedPackageOffer.selection,

              packagePaymentTerms,
              ...initialPaymentEligibilityEvidence,
              ...canonicalPolicyEvidence,
              ...(bookingPaymentPolicySnapshot ? {
                bookingPaymentPolicySnapshot,
                bookingPaymentPolicyCapturedAt: serverTimestamp(),
                bookingPaymentPolicyCapturedAtStage: "submission",
              } : {}),

              menuSelections:
                cateringSelectionType ===
                  "custom_menu"
                  ? resolvedMenuSelections
                  : [],

              services: cateringServices,

              serviceSubtotalInCentavos:
                cateringServiceSubtotalCentavos,
              ...(cateringDiscountSnapshot ? {discountSnapshot: cateringDiscountSnapshot} : {}),
              platformFeeInCentavos:
                cateringPlatformFeeCentavos,
              platformCommissionRateBps,
              platformCommissionModel:
                PLATFORM_COMMISSION_MODEL_CUSTOMER_PAID_FLAT_V1,
              amount: cateringGrossAmount,
              downPaymentPercentage:
                cateringDownPaymentPercentage,
              downPaymentAmount:
                cateringDownPaymentAmount,
              remainingBalance:
                cateringRemainingBalance,

              status: "pending",
              paymentStatus: "unpaid",
              // Provenance from document birth; never add this to recovered historical requests.
              ...initialPaymentEnrollment(initialPaymentRollout),

              eventType,
              eventDate:
                Timestamp.fromDate(
                  eventDate,
                ),
              eventTime,
              eventEndTime,
              eventLocation,
              eventAddress,
              guestCount: resolvedGuestCount,

              rejectionReason: null,
              cancellationReason: null,

              requestedAt: serverTimestamp(),
              respondedAt: null,
              confirmedAt: null,
              completedAt: null,
              cancelledAt: null,
              expiresAt: null,

              paymentId: null,
              paidAt: null,

              ...requiredRefundPolicyEvidence(
                refundPolicyRolloutMode,
                refundPolicyEvidence,
                cateringProviderId,
              ),
              cancellationPolicySnapshot: frozenCancellationSnapshot(cateringProvider),

              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          );

          createNotificationInTransaction(
            transaction,
            {
              userId:
                cateringProviderOwnerId,
              title: "New Booking Request",
              message:
                "A customer sent a catering booking request.",
              type: "booking",
              relatedId:
                cateringRequestId,
              relatedCollection:
                COLLECTIONS.providerRequests,
            },
          );

          for (
            const [
              marketplaceProviderId,
              providerAddOns,
            ] of marketplaceRequestEntries
          ) {
            const marketplaceProvider =
              marketplaceProviders.get(
                marketplaceProviderId,
              );

            if (!marketplaceProvider) {
              throw new HttpsError(
                "failed-precondition",
                "An add-on provider is unavailable.",
              );
            }

            const providerRequestId =
              createProviderRequestId(
                bookingId,
                "addon",
                marketplaceProviderId,
              );

            const services =
              providerAddOns.map(
                (addon) =>
                  serviceFromAddOn(addon),
              );

            const marketplaceFinancial =
              marketplaceFinancialsByProvider.get(
                marketplaceProviderId,
              )!;

            const amount =
              marketplaceFinancial.grossCentavos / 100;

            const providerDownPaymentAmount = amount;

            const providerRefundPolicyEvidence =
              requiredRefundPolicyEvidence(
                refundPolicyRolloutMode,
                refundPolicyEvidence,
                marketplaceProviderId,
              );

            transaction.create(
              db
                .collection(
                  COLLECTIONS
                    .providerRequests,
                )
                .doc(providerRequestId),
              {
                providerRequestId,
                mainEventId: bookingId,
                bookingId,

                customerId: actor.uid,
                customerFirstName:
                  stringValue(
                    customer.firstName,
                  ),
                customerLastName:
                  stringValue(
                    customer.lastName,
                  ),
                customerEmail:
                  stringValue(
                    customer.email,
                  ),
                customerPhoneNumber,

                providerId:
                  marketplaceProvider
                    .providerId,
                providerBusinessName:
                  marketplaceProvider
                    .businessName,

                type: "addon",
                ...canonicalPolicyEvidence,
                ...frozenAgreement(marketplaceProvider.providerId),
                packageId: null,
                packageName: null,

                packagePaymentTerms:
                  null,

                services,

                serviceSubtotalInCentavos:
                  marketplaceFinancial.serviceSubtotalCentavos,
                ...(marketplaceDiscountSnapshotsByProvider.has(marketplaceProviderId)
                  ? {discountSnapshot: marketplaceDiscountSnapshotsByProvider.get(marketplaceProviderId)}
                  : {}),
                platformFeeInCentavos:
                  marketplaceFinancial.platformFeeCentavos,
                platformCommissionRateBps,
                platformCommissionModel:
                  PLATFORM_COMMISSION_MODEL_CUSTOMER_PAID_FLAT_V1,
                amount,
                downPaymentPercentage:
                  FULL_PAYMENT_PERCENTAGE,
                downPaymentAmount:
                  providerDownPaymentAmount,
                remainingBalance: 0,

                status: "pending",
                paymentStatus: "unpaid",
                ...initialPaymentEnrollment(initialPaymentRollout),

                eventType,
                eventDate:
                  Timestamp.fromDate(
                    eventDate,
                  ),
                eventTime,
                eventEndTime,
                eventLocation,
                eventAddress,
                guestCount: resolvedGuestCount,

                rejectionReason: null,
                cancellationReason: null,

                requestedAt:
                  serverTimestamp(),
                respondedAt: null,
                confirmedAt: null,
                completedAt: null,
                cancelledAt: null,
                expiresAt: null,

                paymentId: null,
                paidAt: null,

                ...providerRefundPolicyEvidence,
                cancellationPolicySnapshot: frozenCancellationSnapshot(marketplaceProvider.data),

                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              },
            );

            createNotificationInTransaction(
              transaction,
              {
                userId:
                  marketplaceProvider.ownerId,
                title:
                  "New Add-on Request",
                message:
                  "A customer requested your services for an event.",
                type: "booking",
                relatedId:
                  providerRequestId,
                relatedCollection:
                  COLLECTIONS.providerRequests,
              },
            );
          }

          if (allAppliedDiscountIds.length > 0) {
            applyDiscountReservationWritesInTransaction(transaction, {
              appliedDiscountIds: allAppliedDiscountIds,
              discountSnapshots: loadedDiscounts.discountSnapshots,
              targetSnapshots: loadedDiscounts.targetSnapshots,
            });
          }

          writeAuditLogInTransaction(
            transaction,
            {
              actorId: actor.uid,
              actorRole: "customer",
              action: "booking.submitted",
              targetCollection:
                COLLECTIONS.mainEvents,
              targetId: bookingId,
              after: {
                status:
                  "pending_provider_approval",
                providerRequestCount,
                estimatedEventTotal,
              },
              metadata: {
                providerRequestIds,
              },
            },
          );

          return {
            bookingId,
            mainEventId: bookingId,
            providerRequestIds,
            created: true,
          };
        },
      );

      // Throw only AFTER the rejection receipt commits. Failed commits stay uncertain.
      if ("rejection" in result) throw result.rejection;

      logSecurityEvent({
        action: "booking_submission",
        outcome: "succeeded",
        actorUid: actor.uid,
        targetId: result.bookingId,
        metadata: {
          created: result.created,
          providerRequestCount:
            result.providerRequestIds.length,
        },
      });

      return result;
    } catch (error) {
      if (error instanceof HttpsError) {
        throw error;
      }

      logError(
        "Booking submission failed",
        error,
        {
          actorUid: actor.uid,
        },
      );

      throw new HttpsError(
        "internal",
        "Unable to submit booking.",
      );
    }
}

function parseCateringSelectionType(
  value: unknown,
): CateringSelectionType {
  if (
    value === undefined ||
    value === "package"
  ) {
    return "package";
  }

  if (value === "custom_menu") {
    return "custom_menu";
  }

  throw new HttpsError(
    "invalid-argument",
    "Catering selection type is invalid.",
  );
}

function assertCateringSelectionShape(
  input: UnknownRecord,
  type: CateringSelectionType,
): void {
  if (type === "package") {
    if ("menuSelections" in input) {
      throw new HttpsError(
        "invalid-argument",
        "Package booking data is invalid.",
      );
    }

    return;
  }

  if (
    "packageId" in input ||
    "selectedFoods" in input ||
    "foodChoiceSelections" in input ||
    "selectedDecorations" in input ||
    "selectedFurniture" in input ||
    "serviceTier" in input ||
    "orderQuantity" in input ||
    "packageThemeId" in input ||
    "eventEndTime" in input ||
    "guestCount" in input
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Custom menu booking data is invalid.",
    );
  }
}

function customMenuEventEndTime(
  eventTime: string,
): string {
  // The event list records a start time only. Occupy the
  // rest of the day so the booking still conflicts with
  // later events on the same date.
  if (
    !/^([01]\d|2[0-3]):[0-5]\d$/u.test(eventTime) ||
    eventTime >= "23:59"
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The requested time is invalid.",
    );
  }

  return "23:59";
}

function requireCustomMenuSelections(
  value: unknown,
): CustomMenuSelectionInput[] {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 24
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Menu selections are invalid.",
    );
  }

  const seenMenuItems = new Set<string>();

  return value.map((candidate, index): CustomMenuSelectionInput => {
    if (
      !candidate ||
      typeof candidate !== "object" ||
      Array.isArray(candidate)
    ) {
      throw new HttpsError(
        "invalid-argument",
        `Menu selection ${index + 1} is invalid.`,
      );
    }

    const record = candidate as UnknownRecord;
    const keys = Object.keys(record).sort();

    if (
      keys.length !== 2 ||
      keys[0] !== "menuItemId" ||
      keys[1] !== "servingOptionId"
    ) {
      throw new HttpsError(
        "invalid-argument",
        `Menu selection ${index + 1} is invalid.`,
      );
    }

    const menuItemId = requireMenuIdentifier(
      record.menuItemId,
      `Menu selection ${index + 1}`,
    );
    const servingOptionId = requireMenuIdentifier(
      record.servingOptionId,
      `Menu selection ${index + 1}`,
    );

    if (seenMenuItems.has(menuItemId)) {
      throw new HttpsError(
        "invalid-argument",
        "A menu item can only be selected once.",
      );
    }

    seenMenuItems.add(menuItemId);

    return {menuItemId, servingOptionId};
  });
}

function requireMenuIdentifier(
  value: unknown,
  label: string,
): string {
  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      `${label} is invalid.`,
    );
  }

  const normalized = value.trim();

  if (!/^[a-zA-Z0-9_-]{1,128}$/u.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${label} is invalid.`,
    );
  }

  return normalized;
}

function resolveCustomMenuSelections(
  imagesValue: unknown,
  requested: readonly CustomMenuSelectionInput[],
): ResolvedCustomMenuSelection[] {
  if (!Array.isArray(imagesValue)) {
    throw new HttpsError(
      "failed-precondition",
      "Provider menu is unavailable.",
    );
  }

  return requested.map((selection) => {
    const rawMenuItem = imagesValue.find((candidate) =>
      candidate !== null &&
      typeof candidate === "object" &&
      !Array.isArray(candidate) &&
      (candidate as UnknownRecord).id === selection.menuItemId
    );

    if (
      !rawMenuItem ||
      typeof rawMenuItem !== "object" ||
      Array.isArray(rawMenuItem)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "A selected menu item is no longer available.",
        {reason: "menu-item-unavailable"},
      );
    }

    const menuItem = rawMenuItem as UnknownRecord;

    if (menuItem.isPublished !== true) {
      throw new HttpsError(
        "failed-precondition",
        "A selected menu item is no longer published.",
        {reason: "menu-item-unavailable"},
      );
    }

    const menuItemName = stringValue(menuItem.title);

    if (!menuItemName || menuItemName.length > 80) {
      throw new HttpsError(
        "failed-precondition",
        "A selected menu item is invalid.",
      );
    }

    const category = menuItem.category === undefined
      ? ""
      : stringValue(menuItem.category);

    if (category.length > 80) {
      throw new HttpsError(
        "failed-precondition",
        "A selected menu item is invalid.",
      );
    }

    if (!Array.isArray(menuItem.servingOptions)) {
      throw new HttpsError(
        "failed-precondition",
        "A selected menu item has no available serving sizes.",
        {reason: "serving-option-unavailable"},
      );
    }

    const rawOption = menuItem.servingOptions.find((candidate) =>
      candidate !== null &&
      typeof candidate === "object" &&
      !Array.isArray(candidate) &&
      (candidate as UnknownRecord).id === selection.servingOptionId
    );

    if (
      !rawOption ||
      typeof rawOption !== "object" ||
      Array.isArray(rawOption)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "A selected serving size is no longer available.",
        {reason: "serving-option-unavailable"},
      );
    }

    const option = rawOption as UnknownRecord;
    const servingOptionName = stringValue(option.name);

    if (!servingOptionName || servingOptionName.length > 80) {
      throw new HttpsError(
        "failed-precondition",
        "A selected serving size is invalid.",
      );
    }

    if (
      typeof option.description !== "string" ||
      option.description.length > 160
    ) {
      throw new HttpsError(
        "failed-precondition",
        "A selected serving size is invalid.",
      );
    }

    const range = resolveServingGuestRange(option);
    const price = requireStoredMoney(
      option.price,
      "Menu serving price",
    );

    if (price <= 0 || price > 100_000_000) {
      throw new HttpsError(
        "failed-precondition",
        "Menu serving price is invalid.",
      );
    }

    return {
      menuItemId: selection.menuItemId,
      menuItemName,
      category,
      servingOptionId: selection.servingOptionId,
      servingOptionName,
      servingDescription: option.description.trim(),
      minimumGuests: range.minimumGuests,
      maximumGuests: range.maximumGuests,
      price,
    };
  });
}

function resolveServingGuestRange(
  option: UnknownRecord,
): {minimumGuests: number; maximumGuests: number} {
  const hasMinimum = "minimumGuests" in option;
  const hasMaximum = "maximumGuests" in option;
  const hasLegacy = "guestCount" in option;
  let minimumGuests: number;
  let maximumGuests: number;

  if (hasMinimum || hasMaximum) {
    if (
      !hasMinimum ||
      !hasMaximum ||
      hasLegacy ||
      typeof option.minimumGuests !== "number" ||
      typeof option.maximumGuests !== "number" ||
      !Number.isSafeInteger(option.minimumGuests) ||
      !Number.isSafeInteger(option.maximumGuests)
    ) {
      throw new HttpsError(
        "failed-precondition",
        "A selected serving size has an invalid guest range.",
      );
    }

    minimumGuests = option.minimumGuests;
    maximumGuests = option.maximumGuests;
  } else if (
    typeof option.guestCount !== "number" ||
    !Number.isSafeInteger(option.guestCount)
  ) {
    throw new HttpsError(
      "failed-precondition",
      "A selected serving size has an invalid guest range.",
    );
  } else {
    minimumGuests = option.guestCount;
    maximumGuests = option.guestCount;
  }

  if (
    minimumGuests < 1 ||
    maximumGuests < minimumGuests ||
    maximumGuests > 1_000_000
  ) {
    throw new HttpsError(
      "failed-precondition",
      "A selected serving size has an invalid guest range.",
    );
  }

  return {minimumGuests, maximumGuests};
}

function customMenuSelectionService(
  selection: ResolvedCustomMenuSelection,
): ProviderRequestService {
  return {
    serviceId:
      `menu:${selection.menuItemId}:${selection.servingOptionId}`,
    name:
      `${selection.menuItemName} - ${selection.servingOptionName}`,
    category: "catering_package",
    price: selection.price,
    downPaymentPercentage: FULL_PAYMENT_PERCENTAGE,
    downPaymentAmount: roundCurrency(selection.price),
  };
}

function calculateCustomMenuTotal(
  selections: readonly ResolvedCustomMenuSelection[],
): number {
  return roundCurrency(
    selections.reduce(
      (total, selection) => total + selection.price,
      0,
    ),
  );
}

function asRecord(
  value: unknown,
): UnknownRecord {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Request is invalid.",
    );
  }

  return value as UnknownRecord;
}

function requireId(
  data: UnknownRecord,
  field: string,
): string {
  const value = requireText(
    data,
    field,
    8,
    160,
  );

  if (!/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  return value;
}

function requireText(
  data: UnknownRecord,
  field: string,
  minimum: number,
  maximum: number,
): string {
  const value = data[field];

  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      `${field} is required.`,
    );
  }

  const normalized = value.trim();

  if (
    normalized.length < minimum ||
    normalized.length > maximum
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  return normalized;
}

function requireEventType(
  input: UnknownRecord,
  field: string,
): string {
  const value = requireText(
    input,
    field,
    1,
    80,
  ).toLowerCase();

  if (
    !(input.sharedContractVersion === 2 && /^[a-z][a-z0-9_]{1,63}$/.test(value)) &&
    !(
      PROVIDER_EVENT_TYPES as
        readonly string[]
    ).includes(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Event type is not supported.",
    );
  }

  return value;
}

function optionalText(
  data: UnknownRecord,
  field: string,
  maximum: number,
): string {
  const value = data[field];

  if (value == null) {
    return "";
  }

  if (
    typeof value !== "string" ||
    value.trim().length > maximum
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  return value.trim();
}

function requireInteger(
  data: UnknownRecord,
  field: string,
  minimum: number,
  maximum: number,
): number {
  const value = data[field];

  if (
    !Number.isSafeInteger(value) ||
    (value as number) < minimum ||
    (value as number) > maximum
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  return value as number;
}

function requireFutureDate(
  value: unknown,
): Date {
  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      "eventDate is invalid.",
    );
  }

  const normalized = value.trim();

  const parsed = /^\d{4}-\d{2}-\d{2}$/u.test(
    normalized,
  )
    ? new Date(
      `${normalized}T00:00:00+08:00`,
    )
    : new Date(normalized);

  if (!Number.isFinite(parsed.getTime())) {
    throw new HttpsError(
      "invalid-argument",
      "eventDate is invalid.",
    );
  }

  const manilaToday =
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

  const eventDay =
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Manila",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(parsed);

  if (eventDay < manilaToday) {
    throw new HttpsError(
      "failed-precondition",
      "The event date cannot be in the past.",
    );
  }

  return parsed;
}

function requireStringList(
  data: UnknownRecord,
  field: string,
  maximumItems: number,
  maximumLength: number,
): string[] {
  const value = data[field];

  if (
    !Array.isArray(value) ||
    value.length > maximumItems
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} is invalid.`,
    );
  }

  return value.map((item) => {
    if (
      typeof item !== "string" ||
      item.trim().length === 0 ||
      item.trim().length > maximumLength
    ) {
      throw new HttpsError(
        "invalid-argument",
        `${field} is invalid.`,
      );
    }

    return item.trim();
  });
}

function validatePackageSelections(
  selectedValues: readonly string[],
  storedValues: unknown,
  field: string,
): void {
  if (selectedValues.length === 0) {
    return;
  }

  if (!Array.isArray(storedValues)) {
    throw new HttpsError(
      "failed-precondition",
      "Package customization options are unavailable.",
    );
  }

  const allowedValues = new Set(
    storedValues.flatMap((value) => {
      if (typeof value !== "string") {
        return [];
      }

      const normalized = value.trim();

      return normalized ? [normalized] : [];
    }),
  );

  if (
    selectedValues.some(
      (value) => !allowedValues.has(value),
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${field} contains an option that is not available for this package.`,
    );
  }
}

function assertBookingPackageValid(
  validation: BookingPackageValidation,
): void {
  if (validation.valid) {
    return;
  }

  switch (validation.code) {
  case "PACKAGE_UNAVAILABLE":
    throw new HttpsError(
      "failed-precondition",
      "Package is unavailable.",
      {reason: "package-unavailable"},
    );

  case "GUEST_COUNT_BELOW_MINIMUM":
  case "GUEST_COUNT_ABOVE_MAXIMUM":
    throw new HttpsError(
      "failed-precondition",
      "Guest count is outside the selected package range.",
      {reason: "guest-count-outside-package-range"},
    );

  case "EVENT_TYPE_NOT_SUPPORTED":
    throw new HttpsError(
      "failed-precondition",
      "Event type is not supported by the selected package.",
      {reason: "event-type-not-supported"},
    );

  case "PACKAGE_CONDITIONS_INVALID":
    throw new HttpsError(
      "failed-precondition",
      "Booking conditions changed; refresh and try again.",
      {reason: "booking-conditions-changed"},
    );
  }
}

function assertProviderAvailable(
  availability:
    ProviderAvailabilityResult,
): void {
  if (availability.available) {
    return;
  }

  const outOfServiceArea = availability.issues.find(
    (entry) => entry.code === "OUT_OF_SERVICE_AREA",
  );
  if (outOfServiceArea) {
    throw new HttpsError(
      "failed-precondition",
      outOfServiceArea.message,
      {
        reason: "provider-out-of-service-area",
        code: "PROVIDER_OUT_OF_SERVICE_AREA",
      },
    );
  }

  if (
    availability.issues.some(
      (entry) =>
        entry.code ===
          "EVENT_TIME_INVALID",
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The event time range is invalid.",
      {reason: "event-time-invalid"},
    );
  }

  if (
    availability.issues.some(
      (entry) =>
        entry.code ===
          "PROVIDER_SCHEDULE_INVALID",
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Booking conditions changed; refresh and try again.",
      {reason: "booking-conditions-changed"},
    );
  }

  throw new HttpsError(
    "failed-precondition",
    "Provider unavailable for the selected schedule.",
    {reason: "provider-unavailable"},
  );
}

function stringValue(
  value: unknown,
): string {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function requireStoredMoney(
  value: unknown,
  label: string,
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    throw new HttpsError(
      "failed-precondition",
      `${label} is invalid.`,
    );
  }

  return roundCurrency(value);
}

function roundCurrency(
  value: number,
): number {
  return Math.round(
    (value + Number.EPSILON) * 100,
  ) / 100;
}

function calculateDownPayment(
  amount: number,
  percentage: number,
): number {
  return roundCurrency(
    amount * (percentage / 100),
  );
}

function serviceFromAddOn(
  addon: SelectedAddOn,
): ProviderRequestService {
  return {
    serviceId: addon.addonId,
    name: addon.name,
    category: addon.category,
    price: addon.price,
    downPaymentPercentage:
      addon.downPaymentPercentage,
    downPaymentAmount:
      calculateDownPayment(
        addon.price,
        addon.downPaymentPercentage,
      ),
  };
}

function calculateServiceTotal(
  services:
    readonly ProviderRequestService[],
): number {
  return roundCurrency(
    services.reduce(
      (total, service) =>
        total + service.price,
      0,
    ),
  );
}

function calculateServiceDownPayment(
  services:
    readonly ProviderRequestService[],
): number {
  return roundCurrency(
    services.reduce(
      (total, service) =>
        total +
        service.downPaymentAmount,
      0,
    ),
  );
}

function groupAddOnsByProvider(
  addons: readonly SelectedAddOn[],
): Map<string, SelectedAddOn[]> {
  const grouped =
    new Map<string, SelectedAddOn[]>();

  for (const addon of addons) {
    const existing =
      grouped.get(addon.providerId) ?? [];

    existing.push(addon);

    grouped.set(
      addon.providerId,
      existing,
    );
  }

  return grouped;
}

function createProviderRequestId(
  bookingId: string,
  type: "catering" | "addon",
  providerId: string,
): string {
  return createHash("sha256")
    .update(
      `${bookingId}:${type}:${providerId}`,
    )
    .digest("hex")
    .slice(0, 40);
}

function createSubmissionFingerprint(
  value: UnknownRecord,
): string {
  return createHash("sha256")
    .update(JSON.stringify(value))
    .digest("hex");
}

function normalizeStringArray(
  value: unknown,
): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter(
    (item): item is string =>
      typeof item === "string" &&
      item.length > 0,
  );
}

function requiredRefundPolicyEvidence(
  rolloutMode: "off" | "required",
  evidence: ReadonlyMap<
    string,
    ProviderRequestRefundPolicyEvidence<FieldValue>
  >,
  providerId: string,
):
  ProviderRequestRefundPolicyEvidence<FieldValue> |
  Record<string, never> {
  if (rolloutMode === "off") {
    return {};
  }

  const providerEvidence =
    evidence.get(providerId);

  if (!providerEvidence) {
    throw new HttpsError(
      "failed-precondition",
      "Provider refund policy evidence is unavailable.",
      {
        reason: "REFUND_POLICY_INVALID",
        refreshRefundPolicies: false,
      },
    );
  }

  return providerEvidence;
}
