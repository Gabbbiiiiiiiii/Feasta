const assert = require("node:assert/strict");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "../src");
const source = (relative) => readFileSync(path.join(root, relative), "utf8");

test("v3 scheduler is bounded, server-owned and validates payment and provider authority", () => {
  const worker = source("bookings/booking-lifecycle-v3.ts");
  for (const control of ["onSchedule", "every 1 minutes", "secrets: [secret]", "limit(V3_SWEEP_LIMIT)",
    "readTrustedProviderRequestPaymentSetInTransaction", "isApprovedProviderForOperations", "requireActiveProviderRequest",
    "writeAuditLogInTransaction", "enforceRemainingBalanceDeadline"]) assert.ok(worker.includes(control), control);
  assert.doesNotMatch(worker, /onCall\(/u);
});

const policies = [
  ["listCustomerEventServices", "catalog/list-customer-event-services.ts", [
    "onCall(appCheckCallableOptions", "enforceCallableRateLimit", "EVENT_SERVICE_CANDIDATE_LIMIT",
    "EVENT_SERVICE_RESULT_LIMIT", "owner.accountStatus", "provider.verificationStatus",
    "candidate.data.ownerId !== providerRecord.ownerId", "data.isPublished !== true"]],
  ...["previewFixedPackageV2Recovery", "recoverFixedPackageV2Draft"].map(name => [name,
    "packages/provider-package-drafts-v2.ts", ["requireAuth(request)", "requireRole",
      "enforceCallableRateLimit", "appCheckCallableOptions", "authorizeOwnedPackage",
      "requireMaintenanceOpen", "assertRecoveryPreserved", "verifyPackageImages",
      "RECOVERY_SOURCE_CHANGED", "RECOVERY_PREVIEW_STALE", "providerPackageRecoveryAudits"]]),
  ...["activateAdminOccasion", "deactivateAdminOccasion", "inspectAdminOccasionAtomicReadiness"]
    .map((name) => [name, "admin/occasion-lifecycle-actions.ts", [
      "onCall(appCheckCallableOptions", "requireOccasionLifecycleActor", "db.runTransaction"]]),
  ["checkAdminOccasionDeactivationReadiness", "admin/occasion-activation-readiness.ts", [
    "requireOccasionLifecycleActor", "request.app", "appCheckCallableOptions",
    "requireOccasionLifecycleAdmin", "db.runTransaction"]],
  ["checkAdminOccasionActivationReadiness", "admin/occasion-activation-readiness.ts", [
    "requireAuth(request)", "requireRole", "request.app", "enforceCallableRateLimit",
    "appCheckCallableOptions", "requireOccasionLifecycleAdmin", "db.runTransaction",
    "RELEASE_AUTHORIZATION_UNVERIFIED", "PUBLICATION_WITHDRAWAL_UNAVAILABLE"]],
  ...["listAdminOccasions", "createAdminOccasion", "updateAdminOccasion",
    "deleteAdminOccasion", "previewAdminOccasionImpact"]
    .map((name) => [name, "admin/occasion-management.ts", ["requireAuth(request)", "requireRole",
      "enforceCallableRateLimit", "appCheckCallableOptions", "db.runTransaction", "await admin(tx, uid)"]]),
  ["listApprovedOccasions", "packages/list-approved-occasions-v2.ts", ["onCall",
    "appCheckCallableOptions", "enforceCallableRateLimit", "loadOccasionCatalogReadPolicy",
    "requireCatalogRevision", "secretKey", "consumeOccasionCatalogCandidates", "REVISION_CONFLICT"]],
  ["submitProviderOccasionSuggestion", "packages/provider-occasion-suggestions-v2.ts", ["requireAuth(request)",
    "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions",
    "db.runTransaction", "authorizeProviderForPackageManagement"]],
  ["listMyOccasionSuggestions", "packages/provider-occasion-suggestions-v2.ts", ["requireAuth(request)",
    "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions",
    "db.runTransaction", "authorizeProviderForPackageManagement"]],
  ["listOccasionSuggestionsForReview", "packages/provider-occasion-suggestions-v2.ts", ["requireAuth(request)",
    "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions",
    "db.runTransaction", "adminInTransaction"]],
  ["reviewOccasionSuggestion", "packages/provider-occasion-suggestions-v2.ts", ["requireAuth(request)",
    "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions",
    "db.runTransaction", "adminInTransaction"]],
  ["verifyProviderSettlementTransport", "provider-finance/provider-transport-verification.ts", [
    "requireAuth(request)", 'requireRole(actor.uid, ["admin"])', "enforceCallableRateLimit",
    "...appCheckCallableOptions", "secrets: [providerDisbursementTestSecret]",
    "providerTransportOwnerEligible", "settings.providerDisbursementsEnabled !== false",
  ]],
  ["retryFailedProviderDisbursement", "provider-finance/provider-disbursement-admin.ts", ["requireAuth(request)", "requireRole", "USER_ROLES.admin", "enforceCallableRateLimit", "appCheckCallableOptions", "prepareFailedProviderDisbursementRetry"]],
  ["reconcileProviderRequestRefund", "refunds/refund-execution.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "secrets: [payMongoSecretKey]", "retrievePayMongoRefund", "assertAdminReconciliationEvidence", "writeAuditLogInTransaction"]],
  ["ensureUserProfile", "auth/ensure-user-profile.ts", ["requireAuth(request)", "enforceCallableRateLimit", "appCheckCallableOptions"]],
  ["ensureProviderIdentity", "auth/ensure-provider-identity.ts", ["requireAuth(request)", "enforceCallableRateLimit", "appCheckCallableOptions", "isAuthoritativeAuthPhone", "passwordLinked", "authEmail !== submittedEmail", "requireProviderConsent"]],
  ["syncUserAuthState", "auth/sync-user-auth-state.ts", ["requireAuth(request)", "enforceCallableRateLimit", "authUser.disabled", "appCheckCallableOptions"]],
  ["syncPhoneVerification", "auth/sync-phone-verification.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "getAuth().getUser", "appCheckCallableOptions"]],
  ["prepareProviderPhoneVerification", "auth/prepare-provider-phone-verification.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "getAuth().getUser", "appCheckCallableOptions", "requirePhoneAvailableToUid"]],
  ["updateCustomerProfile", "auth/manage-customer-account.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["updateCustomerPreferences", "auth/manage-customer-account.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["deactivateCustomerAccount", "auth/manage-customer-account.ts", ["requireAuth(request)", "requireRole", "requireRecentAuthentication", "revokeRefreshTokens", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["revokeAllCustomerSessions", "auth/manage-customer-account.ts", ["requireAuth(request)", "requireRole", "requireRecentAuthentication", "revokeRefreshTokens", "appCheckCallableOptions"]],
  ["updateRoleAccountProfile", "auth/manage-role-account.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "rejectUnknownFields", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["updateAccountPreferences", "auth/manage-role-account.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "rejectUnknownFields", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["registerPushDevice", "notifications/push-notifications.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "rejectUnknownFields", "appCheckCallableOptions", "db.runTransaction", "pushDeviceDocumentId"]],
  ["unregisterPushDevice", "notifications/push-notifications.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "rejectUnknownFields", "appCheckCallableOptions", "db.runTransaction", "pushDeviceDocumentId"]],
  ["revokeAllAccountSessions", "auth/manage-role-account.ts", ["requireAuth(request)", "requireRole", "requireRecentAuthentication", "enforceCallableRateLimit", "revokeRefreshTokens", "appCheckCallableOptions"]],
  ["deactivateProviderAccount", "auth/manage-role-account.ts", ["requireAuth(request)", "requireRole", "requireRecentAuthentication", "enforceCallableRateLimit", "activeProviderRequestStatuses", "revokeRefreshTokens", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  [
    "reconcileBookingSubmission",
    "bookings/reconcile-booking-submission.ts",
    [
      "onCall(",
      "appCheckCallableOptions",
      "requireAuth(request)",
      'requireRole(actor.uid, ["customer"])',
      "enforceCallableRateLimit",
      "bookingOutcomeId(actor.uid, requestId)",
      "db.runTransaction",
      "reconcileSubmissionOutcome(actor.uid, requestId",
    ],
  ],
  ["submitBookingRequest", "bookings/submit-booking-request.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "assertBookingSubmissionAllowed", "runTransaction", "appCheckCallableOptions"]],
  ["searchCustomerBookings", "bookings/search-customer-bookings.ts", [
    "requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions",
    "enforceAppCheck: true", "requireBookingSearchReadiness", "secrets: [signingSecret]",
  ]],
  ["getBookingPaymentAgreementDisclosures", "bookings/submit-booking-request.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "disclosureOnly", "buildBookingPaymentAgreement", "bookingPaymentAgreementDisclosure"]],
  [
    "getBookingRefundPolicyDisclosures",
    "bookings/get-booking-refund-policy-disclosures.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "runTransaction",
      "appCheckCallableOptions",
      "resolveBookingRefundPolicies",
    ],
  ],
  ["getProviderAvailabilityOccasions", "providers/update-provider-availability.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "ownedProviderReference", "readAvailabilityOccasions", "db.runTransaction"]],
  ["checkCustomerProviderAvailability", "provider-availability/check-customer-provider-availability.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "rejectUnknownFields", "validateBookingPackage", "validateProviderAvailability", "isProviderPubliclyEligible"]],
  ["getCustomerProviderCalendarAvailability", "provider-availability/get-customer-provider-calendar-availability.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "parseCalendarInput", "MAX_RECORDS", "isProviderPubliclyEligible", "providerRequestOccupiesAvailability"]],
  ["checkMarketplaceProviderAvailability", "provider-availability/check-marketplace-provider-availability.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "rejectUnknownFields", "MAX_PROVIDER_IDS", "validateProviderAvailability", "isProviderPubliclyEligible"]],
  ["registerProvider", "providers/register-provider.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "beginIdempotentOperation", "writeAuditLogInTransaction", "requireTrustedProviderIdentity", "requireProviderRegistrationConsent"]],
  ["saveProviderOnboardingDraft", "providers/save-provider-onboarding-draft.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "runTransaction", "requireTrustedProviderIdentity", "EDITABLE_APPLICATION_STATUSES", "writeAuditLogInTransaction"]],
  ["submitProviderTaxProfile", "providers/provider-tax-profile.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "validateProviderTaxProfileSubmission", "runTransaction", "writeAuditLogInTransaction"]],
  ["requestProviderTaxProfileUpdate", "providers/provider-tax-profile.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "validateProviderTaxProfileUpdateRequest", "runTransaction", "writeAuditLogInTransaction"]],
  ["reviewProviderTaxProfile", "providers/provider-tax-profile.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "validateProviderTaxProfileReview", "runTransaction", "writeAuditLogInTransaction"]],
  [
    "createProviderMediaUploadSignature",
    "providers/provider-media.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "cloudinarySecrets",
      "createProviderUploadSignature",
    ],
  ],
  [
    "deleteProviderOnboardingMedia",
    "providers/provider-media.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "cloudinarySecrets",
      "requireEditableProviderOnboarding",
      "deleteProviderMedia",
    ],
  ],
  [
    "createProviderPackage",
    "packages/create-provider-package.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "authorizeProviderForPackageManagement",
      "runTransaction",
    ],
  ],
  [
    "updateProviderPackage",
    "packages/update-provider-package.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "authorizeProviderForPackageManagement",
      "authorizeOwnedPackage",
      "runTransaction",
    ],
  ],
  [
    "publishProviderPackage",
    "packages/publish-provider-package.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "authorizeProviderForPackageManagement",
      "authorizeOwnedPackage",
      "isProviderPubliclyEligible",
      "runTransaction",
    ],
  ],
  [
    "archiveProviderPackage",
    "packages/archive-provider-package.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "authorizeProviderForPackageManagement",
      "authorizeOwnedPackage",
      "runTransaction",
    ],
  ],
  [
    "unarchiveProviderPackage",
    "packages/unarchive-provider-package.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "authorizeProviderForPackageManagement",
      "authorizeOwnedPackage",
      "runTransaction",
    ],
  ],
  [
    "deleteArchivedProviderPackage",
    "packages/delete-archived-provider-package.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "authorizeProviderForPackageManagement",
      "authorizeOwnedPackage",
      "runTransaction",
    ],
  ],
  [
    "publishProviderRefundPolicy",
    "refund-policies/refund-policy-authoring.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "executeIdempotently",
      "authorizeProviderForPackageManagement",
      "runTransaction",
      "writeAuditLogInTransaction",
    ],
  ],
  [
    "setPackageRefundPolicyOverride",
    "refund-policies/refund-policy-authoring.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "executeIdempotently",
      "authorizeProviderForPackageManagement",
      "authorizeOwnedPackage",
      "runTransaction",
      "writeAuditLogInTransaction",
    ],
  ],
  [
    "createProviderService",
    "providers/provider-service-management.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "rejectUnknownFields",
      "requireOwnedServiceProvider",
      "requireActiveServiceCategoryInTransaction",
      "verifyProviderServiceImage",
      "runTransaction",
    ],
  ],
  [
    "updateProviderService",
    "providers/provider-service-management.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "rejectUnknownFields",
      "requireOwnedServiceProvider",
      "assertOwnedService",
      "requireActiveServiceCategoryInTransaction",
      "verifyProviderServiceImage",
      "runTransaction",
    ],
  ],
  [
    "publishProviderService",
    "providers/provider-service-management.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "rejectUnknownFields",
      "requireOwnedServiceProvider",
      "assertOwnedService",
      "requireActiveServiceCategoryInTransaction",
      "isApprovedProviderForOperations",
      "runTransaction",
    ],
  ],
  [
    "archiveProviderService",
    "providers/provider-service-management.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "rejectUnknownFields",
      "requireOwnedServiceProvider",
      "assertOwnedService",
      "assertNoActiveCustomerBookingsForService",
      "runTransaction",
    ],
  ],
  [
    "unarchiveProviderService",
    "providers/provider-service-management.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "rejectUnknownFields",
      "requireOwnedServiceProvider",
      "assertOwnedService",
      "runTransaction",
    ],
  ],
  [
    "deleteProviderService",
    "providers/provider-service-management.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "rejectUnknownFields",
      "requireOwnedServiceProvider",
      "assertOwnedService",
      "assertNoActiveCustomerBookingsForService",
      "runTransaction",
    ],
  ],
  [
    "createProviderServiceImageUploadSignature",
    "providers/provider-media.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "cloudinarySecrets",
      "createProviderServiceImageUploadSignature",
    ],
  ],
  [
    "deleteProviderServiceImage",
    "providers/provider-media.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "cloudinarySecrets",
      "deleteProviderServiceImage",
    ],
  ],
  [
    "moderateReview",
    "content/moderate-review.ts",
    [
      "requireAuth(request)",
      "requireRole",
      "enforceCallableRateLimit",
      "appCheckCallableOptions",
      "executeIdempotently",
      "writeAuditLogInTransaction",
      "createNotificationInTransaction",
      "runTransaction",
    ],
  ],
  ["registerVerificationDocument", "verification/register-verification-document.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "idempotentReplay", "writeAuditLogInTransaction"]],
  ["removeVerificationDocument", "verification/remove-verification-document.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "EDITABLE_STATUSES", "writeAuditLogInTransaction"]],
  ["submitProviderVerification", "verification/submit-provider-verification.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "beginIdempotentOperation", "writeAuditLogInTransaction", "requireTrustedProviderIdentity"]],
  ["reviewProviderVerification", "verification/review-provider-verification.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "beginIdempotentOperation", "writeAuditLogInTransaction", "createNotificationInTransaction", "loadApprovalOwnerAuth", "requireTrustedProviderIdentity"]],
  ["createServiceCategory", "admin/service-category-management.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "authorizeAdmin", "requireCategoryCode", "requireCategoryName", "requireCategoryServiceType", "requireCapacityCapabilities", "runTransaction", "writeAuditLogInTransaction"]],
  ["updateServiceCategory", "admin/service-category-management.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "authorizeAdmin", "requireCategoryCode", "requireCategoryName", "requireCapacityCapabilities", "categoryUsageCounts", "runTransaction", "writeAuditLogInTransaction"]],
  ["discontinueServiceCategory", "admin/service-category-management.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "authorizeAdmin", "changeCategoryStatus", "requireCategoryCode", "runTransaction", "writeAuditLogInTransaction"]],
  ["reactivateServiceCategory", "admin/service-category-management.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "authorizeAdmin", "changeCategoryStatus", "requireCategoryCode", "runTransaction", "writeAuditLogInTransaction"]],
  ["deleteServiceCategory", "admin/service-category-management.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "authorizeAdmin", "requireCategoryCode", "categoryUsageCounts", "runTransaction", "writeAuditLogInTransaction"]],
  ["createComplaint", "content/create-complaint.ts", ["requireAuth(request)", "requireActiveUser", "enforceCallableRateLimit", "executeIdempotently", "writeAuditLogInTransaction"]],
  ["submitReview", "content/submit-review.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "executeIdempotently"]],
  ["deleteReview", "content/delete-review.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "executeIdempotently", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["createPaymentSession", "payments/create-payment-session.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "defineSecret", "rejectUnknownFields", "parseCustomerPaymentChoice", "paymentIdForProviderRequestChoice", "providerPaymentObligationForChoice", "initialPaymentSelectionReason", "paymentIdForProviderRequest", "canonicalPaymentLinkageReason", "providerOperationalReason", "providerPayoutReadinessReason", "providerPaymentAccounts", "payMongoFailureCertainty", "calculateMainEventRequestSummary", "runTransaction"]],
  ["acceptProviderRequest", "provider-requests/accept-provider-request.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "authorizeProviderRequest", "assertCanonicalProviderRequestCore", "requireProviderResponseParentStatus", "validateAcceptanceProviderRequest", "validateProviderAvailability", "providerPayoutReadinessReason", "providerPaymentAccounts", "runTransaction", "writeAuditLogInTransaction", "createNotificationInTransaction", "appCheckCallableOptions"]],
  ["rejectProviderRequest", "provider-requests/reject-provider-request.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "authorizeProviderRequest", "assertCanonicalProviderRequestCore", "requireProviderResponseParentStatus", "runTransaction", "writeAuditLogInTransaction", "createNotificationInTransaction", "appCheckCallableOptions"]],
  ["markProviderBookingInProgress", "provider-requests/update-provider-booking-lifecycle.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "authorizeProviderRequest", "runTransaction", "writeAuditLogInTransaction", "createNotificationInTransaction", "appCheckCallableOptions"]],
  ["completeProviderBooking", "provider-requests/update-provider-booking-lifecycle.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "authorizeProviderRequest", "runTransaction", "writeAuditLogInTransaction", "createNotificationInTransaction", "appCheckCallableOptions"]],
  ["reconcileHistoricalBookingCompletion", "bookings/historical-completion-reconciliation.ts", ["requireAuth(request)", "requireRole", "USER_ROLES.admin", "enforceCallableRateLimit", "appCheckCallableOptions", "INPUT_FIELDS", "HISTORICAL_COMPLETION_ACKNOWLEDGEMENT", "executeProviderBookingLifecycle"]],
  ["advanceProviderRequestRefundEligibilityStage", "cancellations/advance-refund-eligibility-stage.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "exactInput", "executeIdempotently", "assertCanonicalProviderRequestCore", "readTrustedProviderRequestPaymentSetInTransaction", "assertPreparationReadyForSettlement", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["submitProviderRequestCancellation", "cancellations/submit-provider-request-cancellation.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "exactInput", "executeIdempotently", "canonicalRequestLinkageReason", "readTrustedProviderRequestPaymentSetInTransaction", "calculateCancellationRefundForPaymentSet", "runTransaction", "writeAuditLogInTransaction", "createNotificationInTransaction", "appCheckCallableOptions"]],
  ["getProviderRequestCancellationOptions", "cancellations/get-provider-request-cancellation.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "INPUT_FIELDS", "canonicalRequestLinkageReason", "canonicalPaymentLinkageReason", "parseCancellationRefundRollout", "runTransaction", "appCheckCallableOptions"]],
  ["getProviderRequestCancellationStatus", "cancellations/get-provider-request-cancellation.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "INPUT_FIELDS", "canonicalRequestLinkageReason", "canonicalPaymentLinkageReason", "participantCancellationStatus", "appCheckCallableOptions"]],
  ["updateAdminDefaultCancellationPolicy", "cancellations/cancellation-policy-authoring.ts", ["requireAuth(request)", "requireRole", "USER_ROLES.admin", "enforceCallableRateLimit", "executeIdempotently", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["saveProviderCancellationPolicy", "cancellations/cancellation-policy-authoring.ts", ["requireAuth(request)", "requireRole", "USER_ROLES.provider", "enforceCallableRateLimit", "executeIdempotently", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["approveProviderRequestCancellationRefund", "refunds/refund-execution.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "exactInput", "approveCancellation", "canonicalRequestLinkageReason", "canonicalPaymentLinkageReason", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["rejectProviderRequestCancellation", "refunds/refund-execution.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "exactInput", "rejectCancellation", "canonicalRequestLinkageReason", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["executeProviderRequestRefund", "refunds/refund-execution.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "exactInput", "defineSecret", "createPayMongoRefund", "gatewayRefundIdempotencyKey", "reconcileGatewayRefund", "appCheckCallableOptions"]],
  ["inspectProviderRequestRefundReconciliation", "refunds/inspect-refund-reconciliation.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "cancellationIdInput", "canonicalRequestLinkageReason", "canonicalPaymentLinkageReason", "appCheckCallableOptions"]],
  ["openProviderRequestChat", "messaging/provider-request-chat.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "loadCanonicalContext", "assertChatLifecycleEligible", "runTransaction"]],
  ["sendChatMessage", "messaging/provider-request-chat.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "validateSendChatMessageInput", "createNotificationInTransaction", "runTransaction"]],
  ["markChatRoomRead", "messaging/provider-request-chat.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "validateMarkChatReadInput", "runTransaction"]],
  ["updateProviderAvailability", "providers/update-provider-availability.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "isApprovedProviderForOperations", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["updateProviderAvailabilitySettings", "providers/update-provider-availability.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "isApprovedProviderForOperations", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions"]],
  ["updateProviderBusinessProfile", "providers/update-provider-business-profile.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "isApprovedProviderForOperations", "isProviderOwnerAccountActive", "validateProviderBusinessProfileUpdate", "verifyProviderMedia", "runTransaction", "writeAuditLogInTransaction", "appCheckCallableOptions", "cloudinarySecrets"]],
  ["saveProviderPayoutActivationProfile", "provider-finance/provider-payment-account-management.ts", ["requireAuth(", "requireRole", "enforceCallableRateLimit", "appCheckCallableOptions", "validateProviderPayoutActivationProfile", "rejectBrowserPayoutAuthority"]],
  ["repairAmbiguousProviderPayoutAccount", "provider-finance/repair-ambiguous-provider-payout-account.ts", ["requireAuth(request)", "requireRole", "USER_ROLES.admin", "enforceCallableRateLimit", "appCheckCallableOptions", "runTransaction", "writeAuditLogInTransaction", "planAmbiguousProviderPayoutAccountRepair"]],
  ["requestPaymentRefund", "payments/request-refund.ts", ["requireAuth(request)", "requireRole", "enforceCallableRateLimit", "executeIdempotently", "defineSecret", "writeAuditLog"]],
  ["payMongoWebhook", "payments/paymongo-webhook.ts", ["defineSecret", "verifyPayMongoSignature", "rawBody", "processPayMongoWebhook"]],
];

for (const [name, file, controls] of policies) {
  test(`${name} declares its security controls`, () => {
    const content = source(file);
    for (const control of controls) {
      assert.ok(content.includes(control), `${name} is missing ${control}`);
    }
  });
}

test("transport verification callable keeps admin, App Check, and identity-only authority", () => {
  const content = source("provider-finance/provider-transport-verification.ts");
  const start = content.indexOf("export const verifyProviderSettlementTransport = onCall({");
  const end = content.indexOf("export async function invalidateRevokedProviderTransport", start);
  assert.ok(start >= 0 && end > start);
  const callable = content.slice(start, end);
  for (const control of [
    "...appCheckCallableOptions", "requireAuth(request)", 'requireRole(actor.uid, ["admin"])',
    "enforceCallableRateLimit", "Object.keys(data).length !== 1", "Array.isArray(data)",
    'typeof data.providerDisbursementId !== "string"',
    "verifyProviderTestSettlementTransport(data.providerDisbursementId, actor.uid)",
  ]) assert.ok(callable.includes(control), `verification callable is missing ${control}`);
  assert.doesNotMatch(callable, /enforceAppCheck\s*:\s*false/u);
  const options = source("shared/function-options.ts");
  assert.match(options, /enforceAppCheck:\s*shouldEnforceAppCheck\(\)/u);
  assert.match(options, /return environment\.FUNCTIONS_EMULATOR\s*!==\s*"true"/u);

  const verification = content.slice(0, start);
  for (const control of [
    "settings.providerDisbursementsEnabled !== false", "providerTransportOwnerEligible",
    "amountInCentavos: d.amountInCentavos", "reserveProviderDisbursement",
    "account: retrievePayMongoLinkedAccount", "relationship: retrievePayMongoLinkedAccountRelationship",
    "wallet: retrievePayMongoTestSettlementWallet",
  ]) assert.ok(verification.includes(control), `verification service is missing ${control}`);
  assert.doesNotMatch(content, /dispatchProviderDisbursement|processReadyProviderDisbursement|\.dispatch\s*\(|batch_transfers/u);
});

for (const [name, document] of [
  ["invalidateProviderTransportOnProfileChange", "providers/{providerId}"],
  ["invalidateProviderTransportOnOwnerChange", "users/{userId}"],
]) test(`${name} is a Firestore-only revocation trigger with no dispatch authority`, () => {
  const content = source("provider-finance/provider-transport-verification.ts");
  const start = content.indexOf(`export const ${name} = onDocumentWritten({`);
  assert.notEqual(start, -1);
  const next = content.indexOf("export const ", start + 20);
  const trigger = content.slice(start, next === -1 ? undefined : next);
  assert.ok(trigger.includes(`document: "${document}"`));
  assert.ok(trigger.includes("region: FUNCTION_REGION"));
  assert.ok(trigger.includes("await invalidateRevokedProviderTransport("));
  assert.doesNotMatch(trigger, /onCall|onRequest|providerTransportReaders|\.dispatch\s*\(/u);
  const service = content.slice(content.indexOf("export async function invalidateRevokedProviderTransport"),
    content.indexOf("export const invalidateProviderTransportOnProfileChange"));
  assert.ok(service.includes('db.collection("providerPaymentAccounts")'));
  assert.ok(service.includes("db.runTransaction"));
  assert.ok(service.includes("!account.settlementTransportReady && !account.settlementTransportVerificationRequestId"));
  assert.ok(service.includes("providerTransportOwnerEligible(providerId, account, provider, owner)"));
  assert.ok(service.includes('transaction.update(accountRef, {...invalidateProviderTransport("provider_eligibility_revoked")'));
  assert.doesNotMatch(service, /transaction\.(?:create|set|delete)\s*\(|transaction\.update\((?!accountRef,)|providerTransportReaders|\.dispatch\s*\(/u);
});

test("payment checkout keeps provider-request authority and fail-safe gateway handling", () => {
  const checkout = source("payments/create-payment-session.ts");
  const callable = checkout.slice(
    0,
    checkout.indexOf("export async function createPaymentSessionForCustomer"),
  );
  assert.ok(callable.includes('"providerRequestId"'));
  assert.ok(callable.includes('"paymentChoice"'));
  assert.ok(callable.includes('"idempotencyKey"'));
  for (const field of ["amount", "customerId", "providerId", "bookingId", "paymentStatus", "successUrl", "cancelUrl"]) {
    assert.ok(
      !callable.includes(`input.${field}`),
      `createPaymentSession must not trust input.${field}`,
    );
  }
  assert.ok(checkout.includes("checkoutCreationStatus"));
  assert.ok(checkout.includes('certainty: "ambiguous"'));
  assert.ok(checkout.includes("activeCancellationRequestId"));
  assert.ok(checkout.includes("legacyActiveCancellationRequestId"));
  assert.ok(!checkout.includes("providerRequestCancellationRequests"));
});

test("cancellation attempt identity is server-derived and Customer-scoped", () => {
  const cancellation = source(
    "cancellations/submit-provider-request-cancellation.ts",
  );
  const domain = source("cancellations/refund-cancellation-domain.ts");
  const inputContract = cancellation.slice(
    cancellation.indexOf("const INPUT_FIELDS"),
    cancellation.indexOf("type CancellationResult"),
  );

  assert.ok(cancellation.includes("cancellationRequestIdForAttempt"));
  assert.ok(cancellation.includes("customerId: input.actorUid"));
  assert.ok(cancellation.includes("operationKey: input.operationKey"));
  assert.ok(!inputContract.includes("cancellationRequestId"));
  assert.ok(domain.includes("input.providerRequestId"));
  assert.ok(domain.includes("input.customerId"));
  assert.ok(domain.includes("input.operationKey"));
});

test("refund accounting is internal, canonical, and never browser-amount authority", () => {
  const index = source("index.ts");
  const accounting = source("refunds/refund-accounting.ts");
  const domain = source("refunds/refund-accounting-domain.ts");
  const legacyAdmin = source("payments/request-refund.ts");

  assert.ok(!index.includes("reserveCancellationRefund"));
  assert.ok(!index.includes("completeRefundAccounting"));
  assert.ok(!accounting.includes("onCall("));
  for (const control of [
    "canonicalPaymentLinkageReason",
    "paymentIdForProviderRequest",
    "approvedCancellationRequestId",
    "activeCancellationRequestId",
    "runTransaction",
    "transaction.create(operationReference",
  ]) {
    assert.ok(accounting.includes(control), `refund accounting is missing ${control}`);
  }
  assert.ok(domain.includes("BigInt(amount)"));
  assert.ok(domain.includes("refundPolicySnapshot"));
  assert.ok(domain.includes("frozenEligibility"));
  assert.ok(legacyAdmin.includes("acquireLegacyAdminRefundLock"));
  assert.ok(legacyAdmin.includes("refundExecutionLock"));
});

test("PayMongo webhook records gateway truth without resurrecting booking state", () => {
  const webhook = source("payments/process-webhook.ts");
  for (const control of [
    "canonicalPaymentLinkageReason",
    "webhookLifecycleConflictReason",
    "providerOperationalReason",
    "processed_with_conflict",
    "payment.lifecycle_conflict",
    "allowFailedToPaidRecovery",
  ]) {
    assert.ok(webhook.includes(control), `payment webhook is missing ${control}`);
  }
});

test("refund adjudication and execution never accept browser money authority", () => {
  const execution = source("refunds/refund-execution.ts");
  assert.match(
    execution,
    /exactInput\s*\(\s*request\s*,\s*\[\s*"cancellationRequestId"\s*,\s*"idempotencyKey"\s*,?\s*\]\s*\)/u,
  );
  assert.match(
    execution,
    /exactInput\s*\(\s*request\s*,\s*\[\s*"cancellationRequestId"\s*,\s*"reason"\s*,\s*"idempotencyKey"\s*,?\s*\]\s*\)/u,
  );
  assert.ok(execution.includes("calculateCancellationRefund({"));
  assert.match(
    execution,
    /amountInCentavos:\s*prepared\s*\.amountInCentavos/u,
  );
  assert.equal(execution.includes("input.refundAmount"), false);
  assert.equal(execution.includes("input.refundBasisPoints"), false);
  assert.equal(execution.includes("request.data.paymentId"), false);
});

for (const name of ["reverseGeocode", "getDirections"]) {
  test(`${name} is an authenticated, active and rate-limited Maps callable`, () => {
    const index = source("index.ts");
    const start = index.indexOf(`export const ${name} = onCall`);
    assert.notEqual(start, -1);
    const next = index.indexOf("export const ", start + 20);
    const block = index.slice(start, next === -1 ? undefined : next);
    for (const control of ["requireAuth(request)", "requireActiveUser", "enforceCallableRateLimit"]) {
      assert.ok(block.includes(control), `${name} is missing ${control}`);
    }
  });
}

for (const name of ["searchPlaces", "getPlaceDetails"]) {
  test(`${name} is a public, App Check protected and rate-limited Maps callable`, () => {
    const index = source("index.ts");
    const start = index.indexOf(`export const ${name} = onCall`);
    assert.notEqual(start, -1);
    const next = index.indexOf("export const ", start + 20);
    const block = index.slice(start, next === -1 ? undefined : next);
    assert.ok(block.includes("enforceCallableRateLimit"), `${name} is missing rate limiting`);
    assert.equal(block.includes("requireAuth(request)"), false);
    assert.equal(block.includes("requireActiveUser"), false);
    assert.ok(index.includes("const callableOptions = {"));
    assert.ok(index.includes("...appCheckCallableOptions"));
  });
}

test("all source exports remain in the reviewed inventory", () => {
  const index = source("index.ts");
  const names = new Set();
  for (const match of index.matchAll(/export const\s+(\w+)\s*=/gu)) names.add(match[1]);
  for (
    const block of index.matchAll(
      /export\s*\{([\s\S]*?)\}\s*from\s*["'][^"']+["'];/gu,
    )
  ) {
    const entries =
      block[1]
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean);

    for (const entry of entries) {
      const parsed =
        /^(?:type\s+)?(\w+)(?:\s+as\s+(\w+))?$/u.exec(
          entry,
        );

      assert.ok(
        parsed,
        `Unsupported exported symbol syntax: ${entry}`,
      );

      names.add(
        parsed[2] ?? parsed[1],
      );
    }
  }
  // Includes deployed exports and reviewed source-only functions. Deployment is scoped separately.
  assert.equal(names.has("updateProviderOccasionCapabilities"), false);
  assert.equal(names.has("activateGlobalOccasion"), false);
  assert.equal(names.has("deactivateGlobalOccasion"), false);
  assert.equal(names.has("getOccasionTransition"), false);
  assert.equal(names.has("prepareBlockedOccasionTransition"), false);
  assert.deepEqual([...names].sort(), [
  "adjudicateExpiredCustomerBooking",
  "getAdminCustomerViolations",
  "getCustomerBookingStanding",
  "getCustomerProviderTaxPreview",
  "getMultiProviderBookingDisclosures",
  "mutateCustomerEventList",
  "notifyEndedCustomerBookingRestrictions",
  "retryAdminCustomerViolationAdjudication",
  "reverseAdminCustomerViolation",
  "submitMultiProviderBookingRequest",
  "addAdminOccasionApplicableServices",
  "getCustomerPackageV2",
  "inspectIntakeMaintenance",
  "initializeProviderOccasionCapabilities",
  "setIntakeMaintenance",
  "saveProviderPackageEditorDraft",
  "getProviderPackageEditorDraft",
  "listProviderPackageEditorDrafts",
  "discardProviderPackageEditorDraft",
  "createProviderPackageV2",
  "updateProviderPackageV2",
  "completeProviderPackageEditorDraft",
  "previewFixedPackageV2Recovery",
  "recoverFixedPackageV2Draft",
  "checkAdminOccasionActivationReadiness",
  "checkAdminOccasionDeactivationReadiness",
  "activateAdminOccasion",
  "deactivateAdminOccasion",
  "inspectAdminOccasionAtomicReadiness",
  "listAdminOccasions",
  "createAdminOccasion",
  "updateAdminOccasion",
  "deleteAdminOccasion",
  "previewAdminOccasionImpact",
  "listApprovedOccasions",
  "reconcileInitialPaymentExpiration",
  "submitProviderOccasionSuggestion",
  "listMyOccasionSuggestions",
  "listOccasionSuggestionsForReview",
  "listPublicServiceCategories",
  "listCustomerEventServices",
  "reviewOccasionSuggestion",
  "acceptCurrentProviderAgreement",
  "acceptProviderRequest",
  "advanceProviderRequestRefundEligibilityStage",
  "approveProviderRequestCancellationRefund",
  "archiveProviderPackage",
  "unarchiveProviderPackage",
  "deleteArchivedProviderPackage",
  "archiveProviderService",
  "unarchiveProviderService",
  "deleteProviderService",
  "checkCustomerProviderAvailability",
  "checkMarketplaceProviderAvailability",
  "getCustomerProviderCalendarAvailability",
  "getProviderAvailabilityOccasions",
  "completeProviderBooking",
  "completeSandboxMockCheckout",
  "createAgreementTemplate",
  "createAgreementVersion",
  "createBusinessDocumentType",
  "createComplaint",
  "createPaymentSession",
  "createProviderMediaUploadSignature",
  "createProviderPackage",
  "createProviderService",
  "createProviderServiceImageUploadSignature",
  "createServiceCategory",
  "deactivateCustomerAccount",
  "deactivateProviderAccount",
  "deleteAgreementTemplate",
  "deleteAgreementVersion",
  "deleteBusinessDocumentType",
  "deleteProviderOnboardingMedia",
  "deleteProviderServiceImage",
  "deleteReview",
  "deleteServiceCategory",
  "discontinueAgreementTemplate",
  "discontinueBusinessDocumentType",
  "discontinueServiceCategory",
  "dispatchNotificationPush",
  "ensureProviderIdentity",
  "ensureUserProfile",
  "executeProviderRequestRefund",
  "getBookingRefundPolicyDisclosures",
  "getBookingPaymentAgreementDisclosures",
  "getCurrentLegalAgreement",
  "getDirections",
  "getPlaceDetails",
  "getProviderRequestCancellationOptions",
  "getProviderRequestCancellationStatus",
  "healthCheck",
  "inspectProviderRequestRefundReconciliation",
  "invalidateProviderTransportOnOwnerChange",
  "invalidateProviderTransportOnProfileChange",
  "markChatRoomRead",
  "markProviderBookingInProgress",
  "moderateReview",
  "onPromotionWrite",
  "onUserSecurityStateChanged",
  "openProviderRequestChat",
  "payMongoWebhook",
  "prepareCustomerPhoneVerification",
  "prepareProviderPhoneVerification",
  "publishAgreementVersion",
  "publishProviderPackage",
  "publishProviderRefundPolicy",
  "publishProviderService",
  "reactivateAgreementTemplate",
  "reactivateBusinessDocumentType",
  "reactivateServiceCategory",
  "reconcileProviderRequestRefund",
  "reconcileBookingPolicyV3",
  "reconcileBookingSubmission",
  "reconcileHistoricalBookingCompletion",
  "reconcileProviderDisbursements",
  "reconcileRemainingBalanceLifecycle",
  "reconcileUnresolvedRefundStatuses",
  "refreshProviderPayoutAccount",
  "registerProvider",
  "registerPushDevice",
  "registerVerificationDocument",
  "rejectProviderRequest",
  "rejectProviderRequestCancellation",
  "removeVerificationDocument",
  "repairAmbiguousProviderPayoutAccount",
  "requestPaymentRefund",
  "requestProviderTaxProfileUpdate",
  "reverseGeocode",
  "reverseGeocodePublic",
  "reviewProviderTaxProfile",
  "reviewProviderVerification",
  "retryFailedProviderDisbursement",
  "revokeAllAccountSessions",
  "revokeAllCustomerSessions",
  "saveProviderCancellationPolicy",
  "saveProviderOnboardingDraft",
  "saveProviderPayoutActivationProfile",
  "scheduleProviderDefaultCompensation",
  "searchCustomerBookings",
  "searchPlaces",
  "sendChatMessage",
  "setPackageRefundPolicyOverride",
  "startProviderPayoutOnboarding",
  "submitBookingRequest",
  "submitProviderRequestCancellation",
  "submitProviderTaxProfile",
  "submitProviderVerification",
  "submitReview",
  "syncPhoneVerification",
  "syncUserAuthState",
  "unregisterPushDevice",
  "updateAccountPreferences",
  "updateAdminDefaultCancellationPolicy",
  "updateAgreementTemplate",
  "updateAgreementType",
  "updateAgreementVersion",
  "updateBusinessDocumentType",
  "updateCustomerPreferences",
  "updateCustomerProfile",
  "updateProviderAvailability",
  "updateProviderAvailabilitySettings",
  "updateProviderBusinessProfile",
  "updateProviderPackage",
  "updateProviderService",
  "updateRoleAccountProfile",
  "updateServiceCategory",
  "verifyProviderSettlementTransport",
].sort());
  assert.equal(index.includes("onSchedule"), false);
});

test("trigger and public HTTP exports have explicit non-callable controls", () => {
  const index = source("index.ts");
  assert.ok(index.includes("sendIdempotentTopicNotification"));
  assert.ok(index.includes("executeIdempotently"));
  assert.ok(index.includes("notifications.promotionFanout"));
  assert.ok(source("system/health-check.ts").includes("status: \"ok\""));
  const push = source("notifications/push-notifications.ts");
  assert.ok(push.includes("onDocumentCreated"));
  assert.ok(push.includes("notifications/{notificationId}"));
  assert.ok(push.includes("executeIdempotently"));
  assert.ok(push.includes("evaluateRecipientPushEligibility"));
  assert.ok(push.includes("isPermanentInvalidPushTokenError"));
});

test("active-account authorization checks Firebase Auth disabled state", () => {
  const authorization = source("shared/authorization.ts");
  assert.ok(authorization.includes("getAuth().getUser(uid)"));
  assert.ok(authorization.includes("authUser.disabled"));
});

test("customer profile creation forces the customer role and trusted flags", () => {
  const content = source("auth/ensure-user-profile.ts");
  assert.ok(content.includes("role: USER_ROLES.customer"));
  assert.ok(content.includes("isEmailVerified: authUser.emailVerified"));
  assert.ok(content.includes("isPhoneVerified: false"));
  assert.ok(content.includes("accountStatus: \"active\""));
  assert.equal(content.includes("input.role"), false);
  assert.equal(content.includes("input.isEmailVerified"), false);
  assert.equal(content.includes("input.isPhoneVerified"), false);
  assert.equal(content.includes("input.phoneNumber"), false);
  assert.ok(content.includes("authoritativeFirebasePhone(authUser)"));
});

test("provider identity creation derives verification from Firebase Auth", () => {
  const content = source("auth/ensure-provider-identity.ts");
  assert.ok(content.includes("role: USER_ROLES.provider"));
  assert.ok(content.includes("isEmailVerified: authUser.emailVerified"));
  assert.ok(content.includes("isAuthoritativeAuthPhone(authUser, phoneNumber)"));
  assert.ok(content.includes("isPhoneVerified: phoneVerified"));
  assert.ok(content.includes("requireProviderConsent"));
  assert.ok(content.includes("accountStatus: \"active\""));
  assert.equal(content.includes("input.role"), false);
  assert.equal(content.includes("input.isEmailVerified"), false);
  assert.equal(content.includes("input.isPhoneVerified"), false);
  assert.equal(content.includes("input.isActive"), false);
});

test("booking and payment callables revalidate approved providers", () => {
  const bookings = source("bookings/submit-booking-request.ts");
  const payments = source("payments/create-payment-session.ts");
  const lifecycle = source("payments/payment-lifecycle.ts");
  assert.ok(
    (bookings.match(/isApprovedProviderForOperations\(\s*\w+/gu) ?? [])
      .length >= 2,
    "each selected provider must be revalidated",
  );
  assert.ok(payments.includes("providerOperationalReason"));
  assert.match(lifecycle, /isApprovedProviderForOperations\(\s*provider/u);
  assert.match(lifecycle, /isProviderOwnerAccountActive\(\s*providerId/u);
});

test("Maps proxy cache and timeout controls do not persist API keys", () => {
  const index = source("index.ts");
  assert.ok(index.includes('cacheUrl.searchParams.delete("key")'));
  assert.ok(index.includes("256 * 1024"));
  assert.ok(index.includes("new AbortController()"));
});

test("required security rejection and decision events are instrumented", () => {
  const combined = [
    source("shared/auth.ts"),
    source("shared/authorization.ts"),
    source("shared/rate-limit.ts"),
    source("shared/idempotency.ts"),
    source("payments/paymongo-webhook.ts"),
    source("verification/submit-provider-verification.ts"),
    source("verification/review-provider-verification.ts"),
  ].join("\n");
  for (const action of [
    "account_access_denied",
    "role_access_denied",
    "rate_limit_rejected",
    "idempotency_replay",
    "payment_webhook",
    "provider_verification_submission",
    "provider_verification_decision",
  ]) {
    assert.ok(combined.includes(`\"${action}\"`), `missing ${action}`);
  }
  const accountTrigger = source("auth/audit-account-security-state.ts");
  assert.ok(accountTrigger.includes("onDocumentUpdatedWithAuthContext"));
  assert.ok(accountTrigger.includes('collection("adminLogs")'));
});


test("booking agreement disclosure is sanitized before callable response", () => {
  const body = source("bookings/submit-booking-request.ts");

  assert.match(
    body,
    /bookingPaymentAgreementDisclosure/u,
  );

  assert.match(
    body,
    /agreements\s*:\s*agreements\.map\(\s*bookingPaymentAgreementDisclosure\s*,?\s*\)/su,
  );
});

test("V2 public gateway is bounded, transactional, gated and never returns raw documents", () => {
 const body = source("packages/customer-package-v2.ts");
 for (const marker of ["enforceCallableRateLimit", "appCheckCallableOptions", "db.runTransaction",
   "requireCustomerPackageV2", "limit(1001)", "isProviderPubliclyEligible", "parseV2DraftWrite",
   "requireActiveServiceCategoryInTransaction", "PACKAGE_V2_UNAVAILABLE", "isCurrentCustomerPackageV2",
   "isV2PaymentPolicyValid", "isCustomerProviderV2", "isPackageWithinProviderV2"]) {
   assert.ok(body.includes(marker), marker);
 }
 assert.match(body, /eligibilityMode:\s*"global"/u);
 assert.doesNotMatch(body, /providerEligibilityAuthorities\//u);
});
