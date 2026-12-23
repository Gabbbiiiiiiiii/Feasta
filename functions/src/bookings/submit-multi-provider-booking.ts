// Coordinated intake for 2-4 independent catering packages. Unsupported
// service contracts fail closed; deployment is a separate release action.
import {createHash} from "node:crypto";
import {assertNoCustomerBookingRestriction} from "./customer-booking-restriction.js";
import {getAuth} from "firebase-admin/auth";
import {Timestamp, type Firestore, type Transaction} from "firebase-admin/firestore";
import {HttpsError, onCall, type CallableRequest} from "firebase-functions/v2/https";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {db} from "../shared/firestore.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {requireMaintenanceOpen, recordMaintenanceAdmission} from "../shared/maintenance.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {createNotificationInTransaction} from "../shared/notifications.js";
import {writeAuditLogInTransaction} from "../shared/audit.js";
import {stableOccasionPublicationGeneration, activeOccasionAuthority} from "../packages/occasion-publication-generation.js";
import {occasionDependencyEntryPath} from "../admin/occasion-dependency-registry.js";
import {readInitialPaymentRollout, initialPaymentEnrollment} from "../payments/initial-payment-rollout.js";
import {assertBookingSubmissionAllowed} from "./booking-authorization.js";
import {bookingPolicyV3Evidence, bookingSubmissionDeadlinePassedV3} from "./booking-policy-v3.js";
import {bookingOutcomeId} from "./submission-outcome.js";
import {parseMultiProviderSubmissionEnvelope, parseMultiProviderMixedSubmissionEnvelope, MultiProviderContractError} from "./multi-provider-submission-contract.js";
import {prepareTrustedMultiProviderSubmission} from "./multi-provider-authority-bridge.js";
import {coordinateMultiProviderSubmission} from "./multi-provider-transaction-coordinator.js";
import {confirmMultiProviderRefundAcknowledgements} from "./multi-provider-refund-preparation.js";
import {REFUND_POLICY_ROLLOUT_DOCUMENT_ID} from "./booking-refund-policy.js";
import {validateAcceptanceProviderRequest} from "../provider-requests/provider-request-integrity.js";
import {
  PLATFORM_COMMISSION_MODEL_CUSTOMER_PAID_FLAT_V1,
  resolvePlatformCommissionRateBps,
} from "../payments/platform-commission-policy.js";
import {
  buildCancellationPolicySnapshot,
  CANCELLATION_POLICY_SETTINGS_DOC_ID,
  parseStoredAdminCancellationPolicy,
  parseStoredProviderCancellationPolicy,
  resolveEffectiveCancellationPolicy,
} from "../cancellations/cancellation-policy-domain.js";

import {prepareTrustedMixedProviderSubmission} from "./multi-provider-mixed-authority-bridge.js";
import {applyDiscountReservationWritesInTransaction} from "../discounts/provider-discount-slot-release.js";

type Identity = {customerId: string; emailVerified: boolean; phoneNumber: string | undefined};
type Prepared = Awaited<ReturnType<typeof prepareTrustedMultiProviderSubmission>> |
  Awaited<ReturnType<typeof prepareTrustedMixedProviderSubmission>>;

function parse(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpsError("invalid-argument", "Submission is required.");
  }
  const input = value as Record<string, unknown>;
  if (Object.keys(input).some(key => !["submission", "policyAcknowledgements", "agreementAcknowledgements"].includes(key))) {
    throw new HttpsError("invalid-argument", "Unsupported submission fields.");
  }
  try {
    return {input, envelope: (input.submission as {schemaVersion?: unknown} | null)?.schemaVersion === 2
      ? parseMultiProviderMixedSubmissionEnvelope(input.submission)
      : parseMultiProviderSubmissionEnvelope(input.submission)};
  } catch (error) {
    if (error instanceof MultiProviderContractError) throw new HttpsError("invalid-argument", error.message);
    throw error;
  }
}

// Canonical object ordering makes transport/property ordering irrelevant to retries.
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b))
    .map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

async function authorizeAndPrepare(
  transaction: Transaction, firestore: Firestore, identity: Identity,
  envelope: ReturnType<typeof parse>["envelope"], bookingId: string, now: Date,
  disclosureOnly = false,
) {
  const [user, customer] = await Promise.all([
    transaction.get(firestore.collection("users").doc(identity.customerId)),
    transaction.get(firestore.collection("customers").doc(identity.customerId)),
  ]);
  if (!user.exists) throw new HttpsError("permission-denied", "Account is unavailable.");
  assertBookingSubmissionAllowed(user.data()!, identity.emailVerified, identity.phoneNumber);
  if (!customer.exists) throw new HttpsError("not-found", "Customer profile was not found.");
  await requireMaintenanceOpen(transaction, firestore, "intake");
  const catalog = await transaction.get(firestore.collection("occasionCatalog").doc("current"));
  const occasion = await transaction.get(firestore.collection("occasions").doc(String(envelope.event.eventType)));
  if (stableOccasionPublicationGeneration(catalog.data()) === null ||
      !activeOccasionAuthority(occasion.data(), String(envelope.event.eventType))) {
    throw new HttpsError("failed-precondition", "This occasion is unavailable for new bookings.");
  }
  const [rollout, adminCancellationPolicySnap, platformSettingsSnap] = await Promise.all([
    readInitialPaymentRollout(transaction),
    transaction.get(firestore.collection("appSettings").doc(CANCELLATION_POLICY_SETTINGS_DOC_ID)),
    transaction.get(firestore.collection("appSettings").doc("platform")),
  ]);
  const adminCancellationPolicy = parseStoredAdminCancellationPolicy(
    adminCancellationPolicySnap.exists ? adminCancellationPolicySnap.data() : null,
  );
  const platformCommissionRateBps = resolvePlatformCommissionRateBps(
    platformSettingsSnap.exists ? platformSettingsSnap.data() : null,
  );
  const prepared = envelope.schemaVersion === 2
    ? await prepareTrustedMixedProviderSubmission({transaction, firestore, customerId: identity.customerId,
      bookingId, envelope, submissionTime: now, platformCommissionRateBps, loadCappedTargetMirrors: !disclosureOnly, loadRefundRollout: async tx => {
        const snapshot = await tx.get(firestore.collection("appSettings").doc(REFUND_POLICY_ROLLOUT_DOCUMENT_ID));
        return {exists: snapshot.exists, data: snapshot.data()};
      }})
    : await prepareTrustedMultiProviderSubmission({
    transaction, firestore, customerId: identity.customerId, bookingId, envelope, submissionTime: now,
    platformCommissionRateBps, loadCappedTargetMirrors: !disclosureOnly,
    loadRefundRollout: async tx => {
      const snapshot = await tx.get(firestore.collection("appSettings").doc(REFUND_POLICY_ROLLOUT_DOCUMENT_ID));
      return {exists: snapshot.exists, data: snapshot.data()};
    },
    classifyTrustedRequest: row => {
      // Current package/payment authority supports catering packages only.
      // Event services must retain their separate authoritative service contract.
      if (row.providerData.providerServiceType !== "catering") {
        throw new HttpsError("failed-precondition", "This provider's package contract is unavailable.");
      }
      return {type: "catering", services: [{serviceId: row.resolved.packageId,
        name: row.resolved.packageName, category: "catering_package", price: row.resolved.basePrice}]};
    },
  });
  assertDeadline(prepared);
  return {prepared, customer: customer.data()!, user: user.data()!, rollout, adminCancellationPolicy};
}

function providerInstructions(configuration: Readonly<Record<string, unknown>>, preferTopLevel = false): string {
  const event = configuration.event as Record<string, unknown> | undefined;
  const value = preferTopLevel && Object.prototype.hasOwnProperty.call(configuration, "specialRequest")
    ? configuration.specialRequest : event ? event.specialRequest : configuration.specialRequest;
  if (value === undefined) return "";
  if (typeof value !== "string" || value.length > 1000) {
    throw new HttpsError("invalid-argument", "Invalid provider instructions.");
  }
  return value;
}

function assertDeadline(prepared: Prepared) {
  if (prepared.eligibility.items.some(item => bookingSubmissionDeadlinePassedV3(item.initialPaymentEligibility.eventStartAt, new Date()))) {
    throw new HttpsError("failed-precondition", "The payment deadline has passed.", {reason: "booking_submission_payment_deadline_passed"});
  }
}

/** Offline-testable application boundary; identity is supplied only by the authenticated handler. */
export async function submitAuthorizedMultiProviderBooking(
  firestore: Firestore, identity: Identity, value: unknown, disclosureOnly = false,
) {
  const {input, envelope} = parse(value);
  const now = new Date();
  const customerId = identity.customerId;
  const fingerprint = createHash("sha256").update(stable({customerId, envelope})).digest("hex");
  const bookingId = bookingOutcomeId(customerId, envelope.clientRequestId);
  if (disclosureOnly) {
    return firestore.runTransaction(async transaction => {
      const {prepared, adminCancellationPolicy} = await authorizeAndPrepare(
        transaction, firestore, identity, envelope, bookingId, now, true,
      );
      const providerDataById = new Map(
        prepared.rows.map((row) => [row.providerId, row.providerData]),
      );
      return {agreements: prepared.agreements.disclosures, refundPolicies: {
        rolloutMode: prepared.refunds.mode,
        acknowledgementsRequired: prepared.refunds.mode === "required",
        policies: prepared.refunds.disclosures.map((disclosure) => {
          const providerData = providerDataById.get(disclosure.providerId);
          const effective = resolveEffectiveCancellationPolicy(
            parseStoredProviderCancellationPolicy(providerData?.cancellationPolicy),
            adminCancellationPolicy,
          );
          return {
            ...disclosure,
            cancellationCutoff: {
              sourceKind: effective.sourceKind,
              cutoffHoursBeforeEvent: effective.cutoffHoursBeforeEvent,
              guidanceNote: effective.guidanceNote,
              adminPolicyVersion: effective.adminPolicyVersion,
              providerPolicyVersion: effective.providerPolicyVersion,
            },
          };
        }),
      }};
    });
  }
  return coordinateMultiProviderSubmission({
    firestore, customerId, clientRequestId: envelope.clientRequestId, submissionFingerprint: fingerprint,
    prepare: async transaction => {
      await assertNoCustomerBookingRestriction(transaction, firestore, customerId);
      const {prepared, customer, user, rollout, adminCancellationPolicy} = await authorizeAndPrepare(transaction, firestore, identity, envelope, bookingId, now, false);
      const common = {
        bookingId, mainEventId: bookingId, customerId,
        customerFirstName: customer.firstName ?? "", customerLastName: customer.lastName ?? "",
        customerEmail: customer.email ?? "", customerPhoneNumber: user.phoneNumber,
        ...envelope.event, eventDate: Timestamp.fromDate(prepared.eventDate),
        paymentStatus: "unpaid", createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      };
      let refundEvidence: ReturnType<typeof confirmMultiProviderRefundAcknowledgements>;
      const submittedTimestamp = Timestamp.fromDate(now);
      const requests = prepared.rows.map((row, index) => {
        const financial = prepared.financials.items[index];
        const eligibility = prepared.eligibility.items[index];
        const initial = eligibility.initialPaymentEligibility;
        const agreement = prepared.agreements.agreements[index];
        const gross = financial.grossAmountInCentavos / 100;
        const serviceSubtotalCentavos =
          financial.serviceSubtotalInCentavos ?? financial.grossAmountInCentavos;
        const serviceSubtotal = serviceSubtotalCentavos / 100;
        const platformFeeCentavos = financial.platformFeeInCentavos ?? 0;
        const upfront = agreement.requiredUpfrontAmountInCentavos / 100;
        const selection = envelope.selections[index].configuration;
        const request = prepared.requests[index];
        const marketplace = "kind" in row && row.kind === "marketplace_service" ? row : null;
        const catering = "resolved" in row ? row : null;
        const percentage = financial.packagePaymentTerms
          ? (initial.depositEligible ? financial.packagePaymentTerms.depositRateBps / 100 : 100)
          : 100;
        const serviceUpfront = Math.round(serviceSubtotal * (percentage / 100) * 100) / 100;
        const services = marketplace ? [{serviceId: marketplace.service.serviceId, name: marketplace.service.name, category: marketplace.service.category, price: serviceSubtotal, downPaymentPercentage: 100, downPaymentAmount: serviceSubtotal}]
          : [{serviceId: catering!.resolved.packageId, name: catering!.resolved.packageName,
            category: "catering_package", price: serviceSubtotal, downPaymentPercentage: percentage, downPaymentAmount: serviceUpfront}];
        const selectedAddOns = marketplace ? [{addonId: marketplace.service.serviceId,
          providerId: row.providerId, ownerId: row.providerOwnerId, name: marketplace.service.name,
          category: marketplace.service.category, price: serviceSubtotal, downPaymentPercentage: 100, source: "marketplace"}] : [];
        const cancellationPolicySnapshot = buildCancellationPolicySnapshot({
          effective: resolveEffectiveCancellationPolicy(
            parseStoredProviderCancellationPolicy(row.providerData.cancellationPolicy),
            adminCancellationPolicy,
          ),
          eventStartAt: initial.eventStartAt,
          submittedAt: now,
          capturedAt: submittedTimestamp,
        });
        const customerPaidFields = financial.platformCommissionRateBps !== undefined
          ? {
              serviceSubtotalInCentavos: serviceSubtotalCentavos,
              platformFeeInCentavos: platformFeeCentavos,
              platformCommissionRateBps: financial.platformCommissionRateBps,
              platformCommissionModel: PLATFORM_COMMISSION_MODEL_CUSTOMER_PAID_FLAT_V1,
            }
          : {};
        const discountSnapshot =
          prepared.discountResolution?.discountSnapshotsByProvider.get(row.providerId) ?? null;
        const data = {
          ...common, customTheme: selection.customTheme ?? "",
          ...(discountSnapshot ? {discountSnapshot} : {}),
          themeChoice: selection.themeChoice ?? null,
          specialRequest: providerInstructions(selection, envelope.schemaVersion === 2 && marketplace !== null),
          willArrangeOwnAddOns: selection.willArrangeOwnAddOns ?? false,
          customerArrangedAddOnsNote: selection.customerArrangedAddOnsNote ?? "",
          outsidePlatformServicesMonitored: false, providerRequestId: request.providerRequestId,
          providerId: row.providerId,
          providerBusinessName: row.providerData.businessName, type: request.type,
          assignmentKind: marketplace ? "independent_marketplace_service" : "independent_package",
          packageRevision: catering?.resolved.expectedPackageRevision ?? null,
          cateringSelectionType: catering ? "package" : null,
          packageId: catering?.resolved.packageId ?? null, packageName: catering?.resolved.packageName ?? null,
          ...(catering?.resolved.offer ?? {}), packagePaymentTerms: financial.packagePaymentTerms,
          ...(marketplace ? {serviceId: marketplace.service.serviceId,
            serviceRevision: marketplace.service.serviceData.revision ?? 0, selectedAddOns} : {}),
          bookingPaymentPolicySnapshot: eligibility.bookingPaymentPolicySnapshot,
          bookingPaymentPolicyCapturedAt: serverTimestamp(), bookingPaymentPolicyCapturedAtStage: "submission",
          ...bookingPolicyV3Evidence(initial.eventStartAt, Timestamp.fromDate),
          cancellationPolicySnapshot,
          lifecycleNextTransitionAt: null, remainingBalanceNextCheckAt: null,
          initialPaymentEligibilitySchemaVersion: 3,
          initialPaymentEligibility: {...initial, evaluatedAt: submittedTimestamp, submittedAt: submittedTimestamp,
            eventStartAt: Timestamp.fromDate(initial.eventStartAt)},
          bookingPaymentAgreement: {...agreement, agreedAt: submittedTimestamp},
          ...customerPaidFields,
          selectedFoods: selection.selectedFoods ?? [], selectedDecorations: selection.selectedDecorations ?? [],
          selectedFurniture: selection.selectedFurniture ?? [], foodChoiceSelections: catering?.resolved.foodChoices ?? [],
          menuSelections: [], services, amount: gross,
          // Persist the actual upfront/gross share (includes front-loaded fee), not only the package deposit rate.
          downPaymentPercentage: gross === 0 ? 0 : Math.round((upfront / gross) * 10000) / 100,
          downPaymentAmount: upfront, remainingBalance: (financial.grossAmountInCentavos - agreement.requiredUpfrontAmountInCentavos) / 100,
          status: "pending", ...initialPaymentEnrollment(rollout),
          rejectionReason: null, cancellationReason: null, requestedAt: serverTimestamp(),
          respondedAt: null, confirmedAt: null, completedAt: null, cancelledAt: null, expiresAt: null, paymentId: null, paidAt: null,
        };
        return {reference: firestore.collection("providerRequests").doc(request.providerRequestId),
          providerId: row.providerId, type: request.type, data};
      });
      const first = requests[0].data;
      const total = prepared.financials.totalGrossAmountInCentavos / 100;
      const upfrontTotal = prepared.agreements.agreements.reduce(
        (sum, agreement) => sum + agreement.requiredUpfrontAmountInCentavos, 0,
      ) / 100;
      const booking = {reference: firestore.collection("mainEvents").doc(bookingId), data: {
        ...first, specialRequest: envelope.event.specialRequest,
        customerViolationPolicyVersion: 1,
        status: "pending_provider_approval", clientRequestId: envelope.clientRequestId, submissionFingerprint: fingerprint,
        bookingCode: `BK-${bookingId.slice(0, 10).toUpperCase()}`, currentProviderId: first.providerId, originalProviderId: first.providerId,
        // Singular package fields remain a display projection of the first
        // assignment; all financial linkage uses packageAssignments instead.
        packagePrice: typeof first.serviceSubtotalInCentavos === "number"
          ? first.serviceSubtotalInCentavos / 100
          : first.amount,
        cateringSubtotal: "cateringSubtotalInCentavos" in prepared.financials
          ? prepared.financials.cateringSubtotalInCentavos / 100 : total, amount: total, totalAmount: total, estimatedEventTotal: total,
        downPaymentAmount: upfrontTotal, remainingBalance: Math.round((total - upfrontTotal) * 100) / 100,
        downPaymentPercentage: total === 0 ? 0 : Math.round(upfrontTotal / total * 10000) / 100,
        cateringAddOnsTotal: 0,
        marketplaceAddOnsTotal: "marketplaceSubtotalInCentavos" in prepared.financials ? prepared.financials.marketplaceSubtotalInCentavos / 100 : 0,
        addOnsTotal: "marketplaceSubtotalInCentavos" in prepared.financials ? prepared.financials.marketplaceSubtotalInCentavos / 100 : 0,
        selectedAddOns: envelope.schemaVersion === 2 ? requests.flatMap(({data}) => data.selectedAddOns ?? []) : [],
        willArrangeOwnAddOns: requests.some(request => request.data.willArrangeOwnAddOns),
        customerArrangedAddOnsNote: "", outsidePlatformServicesMonitored: false,
        recoveryStatus: "none", cancellationStatus: "none", refundStatus: "none", refundAmount: 0,
        packageAssignmentVersion: envelope.schemaVersion,
        ...(envelope.schemaVersion === 2 ? {providerAssignments: requests.map(({data}, index) => ({
          kind: envelope.selections[index].kind,
          ...Object.fromEntries(["providerRequestId", "providerId", "packageId", "packageName", "packageRevision",
            "packagePaymentTerms", "services", "amount", "downPaymentAmount", "remainingBalance", "downPaymentPercentage"]
            .map(field => [field, (data as Record<string, unknown>)[field]])),
          ...(data.type === "addon" ? {serviceId: data.serviceId, selectedAddOns: data.selectedAddOns} : {}),
        }))} : {}),
        packageAssignments: requests.map(({data}) => Object.fromEntries([
          "providerRequestId", "providerId", "packageId", "packageName", "packageRevision", "services",
          "amount", "downPaymentAmount", "remainingBalance", "downPaymentPercentage", "packagePaymentTerms",
        ].map(field => [field, (data as Record<string, unknown>)[field]]))),
        providerRequestIds: requests.map(item => item.reference.id), providerRequestCount: requests.length,
        pendingProviderRequestCount: requests.length, confirmedProviderRequestCount: 0, rejectedProviderRequestCount: 0,
        completedProviderRequestCount: 0, rejectedByProviderIds: [], submittedAt: serverTimestamp(),
      }};
      // Exercise the real acceptance snapshot validator before any booking writes.
      for (const [index, request] of requests.entries()) {
        try {
          validateAcceptanceProviderRequest({
          authorized: {
            providerRequestId: request.reference.id, mainEventId: bookingId,
            customerId, providerId: request.providerId,
            providerOwnerId: prepared.rows[index].providerOwnerId,
            type: request.type, status: "pending", requestData: request.data,
            providerData: prepared.rows[index].providerData,
          },
            mainEventData: booking.data, now,
          });
        } catch (error) {
          if (!(error instanceof HttpsError)) throw error;
          throw new HttpsError(error.code, error.message, {
            reason: "MULTI_PROVIDER_ASSIGNMENT_CONTRACT_INVALID", providerId: request.providerId,
          });
        }
      }
      return {
        plan: {customerId, clientRequestId: envelope.clientRequestId, submissionFingerprint: fingerprint, booking, requests},
        validateRefundAcknowledgements: () => {
          refundEvidence = confirmMultiProviderRefundAcknowledgements(prepared.refunds, input.policyAcknowledgements, serverTimestamp());
          for (const request of requests) Object.assign(request.data, refundEvidence.get(request.providerId) ?? {});
        },
        validatePaymentAgreements: () => {
          assertDeadline(prepared);
          // All authority reads and acknowledgement checks are complete before side effects.
          recordMaintenanceAdmission(transaction, firestore);
          if (prepared.discountResolution && prepared.discountResolution.appliedDiscountIds.length > 0) {
            applyDiscountReservationWritesInTransaction(transaction, {
              appliedDiscountIds: prepared.discountResolution.appliedDiscountIds,
              discountSnapshots: prepared.discountResolution.loadedDiscounts.discountSnapshots,
              targetSnapshots: prepared.discountResolution.loadedDiscounts.targetSnapshots,
            });
          }
          const entry = {schemaVersion: 1 as const, kind: "submitted_booking" as const,
            occasionId: String(envelope.event.eventType), sourceId: bookingId, sourcePath: booking.reference.path};
          transaction.create(firestore.doc(occasionDependencyEntryPath(entry)), entry);
          transaction.create(booking.reference.collection("timeline").doc(), {
            status: "pending_provider_approval", title: "Booking Request Submitted",
            description: "Customer submitted booking requests to the selected providers.",
            createdBy: customerId, createdByRole: "customer", createdAt: serverTimestamp(),
          });
          for (const [index, row] of prepared.rows.entries()) createNotificationInTransaction(transaction, {
            userId: row.providerOwnerId, title: "New Booking Request", message: "A customer sent a booking request.",
            type: "booking", relatedId: requests[index].reference.id, relatedCollection: "providerRequests",
          });
          writeAuditLogInTransaction(transaction, {actorId: customerId, actorRole: "customer", action: "booking.submitted",
            targetCollection: "mainEvents", targetId: bookingId, after: {status: "pending_provider_approval", providerRequestCount: requests.length},
            metadata: {providerRequestIds: requests.map(item => item.reference.id)}});
        },
      };
    },
  });
}

async function handle(request: CallableRequest, disclosureOnly: boolean) {
  const actor = requireAuth(request);
  await requireRole(actor.uid, ["customer"]);
  await enforceCallableRateLimit(request, {scope: disclosureOnly ? "bookings.multiProviderDisclosure" : "bookings.submit",
    limit: disclosureOnly ? 30 : 8, windowSeconds: 600});
  const authUser = await getAuth().getUser(actor.uid);
  if (authUser.disabled) throw new HttpsError("permission-denied", "Account is unavailable.");
  return submitAuthorizedMultiProviderBooking(db, {customerId: actor.uid,
    emailVerified: request.auth?.token.email_verified === true, phoneNumber: authUser.phoneNumber}, request.data, disclosureOnly);
}

export const submitMultiProviderBookingRequest = onCall(
  {...appCheckCallableOptions, preserveExternalChanges: true, maxInstances: 20, memory: "256MiB", concurrency: 80, timeoutSeconds: 30},
  request => handle(request, false),
);
export const getMultiProviderBookingDisclosures = onCall(
  {
    ...appCheckCallableOptions,
    preserveExternalChanges: true,
    memory: "256MiB",
    concurrency: 80,
    timeoutSeconds: 30,
  },
  request => handle(request, true),
);
