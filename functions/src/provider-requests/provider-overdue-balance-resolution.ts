import {Timestamp} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {frozenBookingPolicyTimingV3} from "../bookings/booking-policy-v3.js";
import {
  classifyProviderRequestRefundPolicyEvidence,
  requireRefundEligibilityState,
} from "../bookings/booking-refund-policy.js";
import {
  legacyActiveCancellationRequestId,
  policyEvidenceInvalid,
} from "../cancellations/refund-cancellation-domain.js";
import {remainingBalanceHardDeadline} from "../payments/canonical-balance-timing.js";
import {
  effectiveRemainingBalanceInCentavos,
  paymentIdForProviderRequestChoice,
} from "../payments/payment-obligation.js";
import {
  DIRECT_BALANCE_PAYMENT_METHODS,
  parseDirectRemainingBalanceSettlement,
  type DirectBalancePaymentMethod,
} from "../payments/payment-settlement.js";
import {readTrustedProviderRequestPaymentSetInTransaction} from "../payments/provider-request-payment-reader.js";
import {storedDate} from "../payments/remaining-balance-enforcement-domain.js";
import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {
  isMainEventStatusTransitionAllowed,
  isProviderRequestStatusTransitionAllowed,
  type MainEventStatus,
  USER_ROLES,
} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {logError} from "../shared/logger.js";
import {createNotificationWithIdInTransaction} from "../shared/notifications.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {logSecurityEvent} from "../shared/security-events.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject, requireString} from "../shared/validation.js";
import {authorizeProviderRequest} from "./provider-request-authorization.js";
import {isFlexibleArrangedBalance} from "./arranged-payment-offer.js";
import {assertCanonicalProviderRequestCore} from "./provider-request-integrity.js";
import {
  requireActiveProviderRequest,
  requireProviderRequestDocuments,
} from "./provider-request-relationship-integrity.js";
import {calculateMainEventRequestSummary} from "./recalculate-main-event-status.js";

const callableOptions = {
  ...appCheckCallableOptions,
  timeoutSeconds: 30,
  memory: "256MiB" as const,
};

export const PROVIDER_CANCELLED_UNPAID_BALANCE_REASON =
  "provider_cancelled_unpaid_balance";

const ACTIVE_ONLINE_PAYMENT_STATUSES = new Set([
  "paid",
  "partially_refunded",
  "refunded",
  "pending",
  "processing",
]);

const ACTIVE_ATTEMPT_RESOLUTIONS = new Set([
  "unresolved",
  "outstanding",
  "success",
]);

const PAYMENT_METHOD_LABELS: Record<DirectBalancePaymentMethod, string> = {
  cash: "Cash",
  bank_transfer: "Bank transfer",
  e_wallet: "E-wallet",
  other: "Direct payment",
};

type RecordData = Readonly<Record<string, unknown>>;

export type CancelOverdueBookingResult = {
  providerRequestId: string;
  mainEventId: string;
  status: "cancelled";
  mainEventStatus: MainEventStatus;
  changed: boolean;
};

export type ConfirmDirectBalanceResult = {
  providerRequestId: string;
  mainEventId: string;
  status: string;
  mainEventStatus: MainEventStatus;
  settlementStatus: "fully_settled";
  changed: boolean;
};

/** Resolve the authoritative overdue boundary for a provider request. */
export function overdueBalanceDueTime(request: RecordData): Date | null {
  try {
    if (request.remainingBalanceTimingSchemaVersion === 3) {
      return frozenBookingPolicyTimingV3(request).hardPaymentDeadlineAt;
    }
    if (request.remainingBalanceTimingSchemaVersion === 2) {
      return remainingBalanceHardDeadline(request);
    }
    if (request.remainingBalanceTimingSchemaVersion === 1) {
      return (
        storedDate(request.remainingBalanceGraceEndsAt) ??
        storedDate(request.remainingBalanceDueAt)
      );
    }
  } catch {
    return null;
  }
  return null;
}

/** Verify the request is confirmed (or in_progress for flexible arranged balance), deposit-settled, and free of locks. */
export function assertOverdueBalanceActionable(
  request: RecordData,
  now: Date,
  options?: {allowFlexibleDirect?: boolean},
): {grossAmountInCentavos: number; remainingBalanceInCentavos: number; dueTime: Date} {
  if (!Number.isFinite(now.getTime())) {
    throw new HttpsError("failed-precondition", "The server clock is invalid.");
  }

  const flexibleArranged = isFlexibleArrangedBalance(request);
  const flexibleDirect = Boolean(options?.allowFlexibleDirect && flexibleArranged);

  if (flexibleArranged && !flexibleDirect) {
    throw new HttpsError(
      "failed-precondition",
      "Flexible arranged bookings cannot be cancelled for an overdue remaining balance.",
      {reason: "flexible_arranged_balance_not_cancellable"},
    );
  }

  if (request.status !== "confirmed" && !(flexibleDirect && request.status === "in_progress")) {
    throw new HttpsError(
      "failed-precondition",
      flexibleDirect
        ? "Only confirmed or in-progress bookings with an unpaid remaining balance can use this action."
        : "Only confirmed bookings with an overdue remaining balance can use this action.",
      {reason: "booking_not_confirmed"},
    );
  }

  if (request.directRemainingBalanceSettlement != null) {
    throw new HttpsError(
      "failed-precondition",
      "The remaining balance has already been marked as received directly.",
      {reason: "direct_remaining_balance_already_settled"},
    );
  }

  const financial = recordValue(request.financialSnapshot);
  const gross = financial?.grossAmountInCentavos;
  let remaining: number | null = null;
  if (financial) {
    try {
      remaining = effectiveRemainingBalanceInCentavos(request);
    } catch {
      remaining = null;
    }
  }
  const outstanding = request.outstandingAmountInCentavos;

  if (
    request.initialPaymentChoice !== "minimum" ||
    request.settlementSchemaVersion !== 1 ||
    !financial ||
    financial.schemaVersion !== 1 ||
    financial.currency !== "PHP" ||
    !positiveSafeInt(gross) ||
    !positiveSafeInt(remaining) ||
    !positiveSafeInt(outstanding) ||
    outstanding !== remaining
  ) {
    throw new HttpsError(
      "failed-precondition",
      "This booking does not have an eligible unpaid remaining balance.",
      {reason: "remaining_balance_not_eligible"},
    );
  }

  if (request.settlementStatus === "balance_payment_processing") {
    throw new HttpsError(
      "failed-precondition",
      "An online remaining-balance payment is currently in progress. Wait for it to finish before resolving manually.",
      {reason: "online_balance_payment_active"},
    );
  }

  if (request.settlementStatus !== "deposit_settled") {
    throw new HttpsError(
      "failed-precondition",
      "This booking is not awaiting a remaining balance payment.",
      {reason: "remaining_balance_not_awaiting_settlement"},
    );
  }

  const enforcement = recordValue(request.remainingBalanceEnforcement);
  if (
    request.activeCancellationRequestId != null ||
    request.approvedCancellationRequestId != null ||
    request.refundExecutionLock != null ||
    request.reconciliationRequired === true ||
    (enforcement != null && enforcement.status !== "clear")
  ) {
    throw new HttpsError(
      "failed-precondition",
      "This booking is locked by a cancellation, refund, or payment reconciliation check.",
      {reason: "booking_action_locked"},
    );
  }

  const dueTime = overdueBalanceDueTime(request);
  if (!dueTime) {
    throw new HttpsError(
      "failed-precondition",
      "The remaining-balance schedule is unavailable for this booking.",
      {reason: "remaining_balance_schedule_invalid"},
    );
  }

  if (!flexibleDirect && now.getTime() < dueTime.getTime()) {
    throw new HttpsError(
      "failed-precondition",
      "This action is only available after the remaining-balance due time has passed.",
      {reason: "remaining_balance_not_overdue"},
    );
  }

  return {
    grossAmountInCentavos: gross,
    remainingBalanceInCentavos: remaining,
    dueTime,
  };
}

/** Reject manual resolution whenever an online PayMongo remaining-balance payment is active or settled. */
export function assertNoActiveOnlineBalanceCheckout(
  balancePayment: RecordData | null,
  attemptRecords: readonly RecordData[],
): void {
  if (
    balancePayment &&
    ACTIVE_ONLINE_PAYMENT_STATUSES.has(String(balancePayment.status))
  ) {
    throw new HttpsError(
      "failed-precondition",
      "An online remaining-balance payment is already in progress or settled.",
      {reason: "online_balance_payment_active"},
    );
  }

  if (
    attemptRecords.some((attempt) =>
      ACTIVE_ATTEMPT_RESOLUTIONS.has(String(attempt.resolution)),
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "The customer has an active online payment attempt in progress. Wait for it to finish before resolving manually.",
      {reason: "online_balance_payment_active"},
    );
  }
}

export const cancelOverdueProviderBooking = onCall(
  callableOptions,
  async (request): Promise<CancelOverdueBookingResult> => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "providerBookings.cancelOverdue",
      limit: 20,
      windowSeconds: 60,
    });

    const payload = requireObject(request.data, "Request");
    rejectUnknownFields(payload, ["providerRequestId", "note"]);
    const providerRequestId = requireString(payload.providerRequestId, "providerRequestId", {
      minLength: 1,
      maxLength: 160,
    });
    const note = parseOptionalNote(payload.note);

    return executeCancelOverdueProviderBooking({
      providerRequestId,
      actorUid: actor.uid,
      note,
    });
  },
);

export const confirmDirectRemainingBalancePayment = onCall(
  callableOptions,
  async (request): Promise<ConfirmDirectBalanceResult> => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.provider]);
    await enforceCallableRateLimit(request, {
      scope: "providerBookings.confirmDirectBalance",
      limit: 20,
      windowSeconds: 60,
    });

    const payload = requireObject(request.data, "Request");
    rejectUnknownFields(payload, ["providerRequestId", "paymentMethod", "note", "referenceNumber"]);
    const providerRequestId = requireString(payload.providerRequestId, "providerRequestId", {
      minLength: 1,
      maxLength: 160,
    });
    const paymentMethod = parsePaymentMethod(payload.paymentMethod);
    const note = parseOptionalNote(payload.note);
    const referenceNumber = parseOptionalReferenceNumber(payload.referenceNumber);

    return executeConfirmDirectRemainingBalancePayment({
      providerRequestId,
      actorUid: actor.uid,
      paymentMethod,
      note,
      referenceNumber,
    });
  },
);

export async function executeCancelOverdueProviderBooking(input: {
  providerRequestId: string;
  actorUid: string;
  note?: string | null;
  now?: Date;
}): Promise<CancelOverdueBookingResult> {
  const {providerRequestId, actorUid} = input;
  const note = input.note?.trim() || null;
  const actionNow = input.now ?? new Date();

  try {
    const {providerReference, mainEventReference, providerRequestReference, providerId, mainEventId} =
      await loadRequestReferences(providerRequestId);
    const balancePaymentId = paymentIdForProviderRequestChoice(
      providerRequestId,
      "remaining_balance",
    );
    const balancePaymentRef = db.collection("payments").doc(balancePaymentId);
    const balanceAttemptsRef = balancePaymentRef.collection("checkoutAttempts");

    const result = await db.runTransaction(async (transaction) => {
      const requestSnapshot = await transaction.get(providerRequestReference);
      if (!requestSnapshot.exists) {
        throw new HttpsError("not-found", "The provider request was not found.");
      }

      const requestData = requestSnapshot.data() ?? {};
      assertStableLinkage(requestData, providerId, mainEventId);

      const allRequestsQuery = db
        .collection("providerRequests")
        .where("mainEventId", "==", mainEventId);
      const [
        providerSnapshot,
        mainEventSnapshot,
        allRequestsSnapshot,
        balancePaymentSnapshot,
        balanceAttemptsSnapshot,
      ] = await Promise.all([
        transaction.get(providerReference),
        transaction.get(mainEventReference),
        transaction.get(allRequestsQuery),
        transaction.get(balancePaymentRef),
        transaction.get(balanceAttemptsRef),
      ]);

      const authorized = authorizeProviderRequest({
        actorUid,
        providerRequestSnapshot: requestSnapshot,
        providerSnapshot,
      });

      if (!mainEventSnapshot.exists) {
        throw new HttpsError("not-found", "The main event was not found.");
      }

      const mainEvent = mainEventSnapshot.data() ?? {};
      const core = assertCanonicalProviderRequestCore({
        authorized,
        mainEventSnapshot,
      });

      if (
        authorized.status === "cancelled" &&
        authorized.requestData.cancellationReason === PROVIDER_CANCELLED_UNPAID_BALANCE_REASON
      ) {
        return {
          providerRequestId,
          mainEventId,
          status: "cancelled" as const,
          mainEventStatus: core.mainEventStatus,
          changed: false,
        };
      }

      const relations = requireProviderRequestDocuments({
        mainEventId,
        mainEvent,
        requests: allRequestsSnapshot.docs,
      });
      requireActiveProviderRequest(relations, providerRequestId);

      const evidenceClassification = classifyProviderRequestRefundPolicyEvidence(
        authorized.requestData,
      );
      if (evidenceClassification.status === "invalid") {
        throw policyEvidenceInvalid();
      }
      const activeCancellationId =
        evidenceClassification.status === "policy_backed"
          ? requireRefundEligibilityState(authorized.requestData, actionNow)
              .activeCancellationRequestId
          : legacyActiveCancellationRequestId(authorized.requestData);
      if (activeCancellationId !== null) {
        throw new HttpsError(
          "failed-precondition",
          "This booking is locked by an active cancellation request.",
          {reason: "booking_action_locked"},
        );
      }

      const actionable = assertOverdueBalanceActionable(authorized.requestData, actionNow);
      assertNoActiveOnlineBalanceCheckout(
        balancePaymentSnapshot.exists ? (balancePaymentSnapshot.data() ?? {}) : null,
        balanceAttemptsSnapshot.docs.map((doc) => doc.data() ?? {}),
      );

      const paymentSet = await readTrustedProviderRequestPaymentSetInTransaction({
        transaction,
        providerRequestId,
        providerRequest: authorized.requestData,
        mainEventId,
        customerId: authorized.customerId,
        providerId,
        mainEvent,
        invalid: () => {
          throw new HttpsError(
            "failed-precondition",
            "The booking's payment records require reconciliation.",
          );
        },
      });
      if (
        paymentSet.mode !== "p5" ||
        paymentSet.settlement.status !== "deposit_settled" ||
        paymentSet.settlement.outstandingAmountInCentavos !== actionable.remainingBalanceInCentavos ||
        paymentSet.settlement.unresolvedPaymentIds.length > 0
      ) {
        throw new HttpsError(
          "failed-precondition",
          "The booking's remaining balance is no longer unpaid or requires reconciliation.",
        );
      }

      if (!isProviderRequestStatusTransitionAllowed(authorized.status, "cancelled")) {
        throw new HttpsError(
          "failed-precondition",
          "This booking cannot be cancelled from its current status.",
        );
      }

      const summary = calculateMainEventRequestSummary(
        relations.activeRequests,
        core.mainEventStatus,
        [{providerRequestId, status: "cancelled"}],
      );
      if (
        summary.status !== core.mainEventStatus &&
        !isMainEventStatusTransitionAllowed(core.mainEventStatus, summary.status)
      ) {
        throw new HttpsError(
          "failed-precondition",
          "The event status transition is invalid.",
        );
      }

      const timestamp = serverTimestamp();
      const providerName =
        stringValue(authorized.requestData.providerBusinessName) ||
        stringValue(providerSnapshot.data()?.businessName) ||
        "Your provider";

      transaction.update(providerRequestReference, {
        status: "cancelled",
        statusUpdatedAt: timestamp,
        cancelledAt: timestamp,
        cancellationActor: "provider",
        cancellationReason: PROVIDER_CANCELLED_UNPAID_BALANCE_REASON,
        cancellationNote: note,
        remainingBalanceStatus: "cancelled",
        remainingBalanceNextCheckAt: null,
        lifecycleNextTransitionAt: null,
        lifecycleReconciliationRequired: false,
        lifecycleReconciliationReason: null,
        updatedAt: timestamp,
      });

      transaction.update(providerReference, {
        availabilityReservationUpdatedAt: timestamp,
      });

      const mainEventUpdate: Record<string, unknown> = {
        ...summary,
        updatedAt: timestamp,
      };
      if (summary.status !== core.mainEventStatus) {
        mainEventUpdate.statusUpdatedAt = timestamp;
      }
      if (summary.status === "cancelled" && core.mainEventStatus !== "cancelled") {
        mainEventUpdate.cancelledAt = timestamp;
        mainEventUpdate.cancellationActor = "provider";
        mainEventUpdate.cancellationReason = PROVIDER_CANCELLED_UNPAID_BALANCE_REASON;
      }
      transaction.update(mainEventReference, mainEventUpdate);

      transaction.create(
        mainEventReference.collection("timeline").doc(`provider_unpaid_cancel_${providerRequestId}`),
        {
          type: PROVIDER_CANCELLED_UNPAID_BALANCE_REASON,
          title: "Booking cancelled — unpaid remaining balance",
          description: note
            ? `Cancelled by ${providerName} because the overdue remaining balance was not paid. Note: ${note}`
            : `Cancelled by ${providerName} because the overdue remaining balance was not paid. The paid down payment is retained by the provider.`,
          createdAt: timestamp,
          createdByRole: "provider",
          providerRequestId,
          providerId,
          status: "cancelled",
        },
      );

      createNotificationWithIdInTransaction(
        transaction,
        `provider_unpaid_cancel_${providerRequestId}_${authorized.customerId}`,
        {
          userId: authorized.customerId,
          title: "Booking cancelled — unpaid remaining balance",
          message: `${providerName} cancelled your booking because the overdue remaining balance was not paid. The down payment already settled to the provider is non-refundable.`,
          type: "booking",
          relatedId: providerRequestId,
          relatedCollection: "providerRequests",
          metadata: {
            mainEventId,
            providerRequestId,
            cancellationReason: PROVIDER_CANCELLED_UNPAID_BALANCE_REASON,
          },
        },
      );

      writeAuditLogInTransaction(transaction, {
        actorId: actorUid,
        actorRole: "provider",
        action: "booking.provider_cancelled_unpaid_balance",
        targetCollection: "providerRequests",
        targetId: providerRequestId,
        before: {
          status: authorized.status,
          settlementStatus: authorized.requestData.settlementStatus,
          outstandingAmountInCentavos: actionable.remainingBalanceInCentavos,
        },
        after: {
          status: "cancelled",
          cancellationReason: PROVIDER_CANCELLED_UNPAID_BALANCE_REASON,
          mainEventStatus: summary.status,
        },
        metadata: {
          mainEventId,
          providerId,
          dueTime: actionable.dueTime.toISOString(),
          note,
        },
      });

      return {
        providerRequestId,
        mainEventId,
        status: "cancelled" as const,
        mainEventStatus: summary.status,
        changed: true,
      };
    });

    logSecurityEvent({
      action: "provider_booking_lifecycle",
      outcome: "succeeded",
      actorUid,
      targetId: providerRequestId,
      metadata: {
        operation: "cancel_overdue_booking",
        mainEventId: result.mainEventId,
        changed: result.changed,
        mainEventStatus: result.mainEventStatus,
      },
    });

    return result;
  } catch (error) {
    logError("Provider overdue cancellation failed", error, {
      actorUid,
      providerRequestId,
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError("internal", "Unable to cancel this booking right now.");
  }
}

export async function executeConfirmDirectRemainingBalancePayment(input: {
  providerRequestId: string;
  actorUid: string;
  paymentMethod: DirectBalancePaymentMethod;
  note?: string | null;
  referenceNumber?: string | null;
  now?: Date;
}): Promise<ConfirmDirectBalanceResult> {
  const {providerRequestId, actorUid, paymentMethod} = input;
  const note = input.note?.trim() || null;
  const referenceNumber = input.referenceNumber?.trim() || null;
  const actionNow = input.now ?? new Date();

  try {
    const {providerReference, mainEventReference, providerRequestReference, providerId, mainEventId} =
      await loadRequestReferences(providerRequestId);
    const balancePaymentId = paymentIdForProviderRequestChoice(
      providerRequestId,
      "remaining_balance",
    );
    const balancePaymentRef = db.collection("payments").doc(balancePaymentId);
    const balanceAttemptsRef = balancePaymentRef.collection("checkoutAttempts");

    const result = await db.runTransaction(async (transaction) => {
      const requestSnapshot = await transaction.get(providerRequestReference);
      if (!requestSnapshot.exists) {
        throw new HttpsError("not-found", "The provider request was not found.");
      }

      const requestData = requestSnapshot.data() ?? {};
      assertStableLinkage(requestData, providerId, mainEventId);

      const allRequestsQuery = db
        .collection("providerRequests")
        .where("mainEventId", "==", mainEventId);
      const [
        providerSnapshot,
        mainEventSnapshot,
        allRequestsSnapshot,
        balancePaymentSnapshot,
        balanceAttemptsSnapshot,
      ] = await Promise.all([
        transaction.get(providerReference),
        transaction.get(mainEventReference),
        transaction.get(allRequestsQuery),
        transaction.get(balancePaymentRef),
        transaction.get(balanceAttemptsRef),
      ]);

      const authorized = authorizeProviderRequest({
        actorUid,
        providerRequestSnapshot: requestSnapshot,
        providerSnapshot,
      });

      if (!mainEventSnapshot.exists) {
        throw new HttpsError("not-found", "The main event was not found.");
      }

      const mainEvent = mainEventSnapshot.data() ?? {};
      const core = assertCanonicalProviderRequestCore({
        authorized,
        mainEventSnapshot,
      });

      if (
        authorized.requestData.directRemainingBalanceSettlement != null &&
        authorized.requestData.settlementStatus === "fully_settled" &&
        authorized.requestData.outstandingAmountInCentavos === 0
      ) {
        let expectedDirectBalance = -1;
        try {
          expectedDirectBalance = effectiveRemainingBalanceInCentavos(
            authorized.requestData,
          );
        } catch {
          expectedDirectBalance = -1;
        }
        parseDirectRemainingBalanceSettlement(
          authorized.requestData.directRemainingBalanceSettlement,
          expectedDirectBalance,
        );
        return {
          providerRequestId,
          mainEventId,
          status: authorized.status,
          mainEventStatus: core.mainEventStatus,
          settlementStatus: "fully_settled" as const,
          changed: false,
        };
      }

      const relations = requireProviderRequestDocuments({
        mainEventId,
        mainEvent,
        requests: allRequestsSnapshot.docs,
      });
      requireActiveProviderRequest(relations, providerRequestId);

      const evidenceClassification = classifyProviderRequestRefundPolicyEvidence(
        authorized.requestData,
      );
      if (evidenceClassification.status === "invalid") {
        throw policyEvidenceInvalid();
      }
      const activeCancellationId =
        evidenceClassification.status === "policy_backed"
          ? requireRefundEligibilityState(authorized.requestData, actionNow)
              .activeCancellationRequestId
          : legacyActiveCancellationRequestId(authorized.requestData);
      if (activeCancellationId !== null) {
        throw new HttpsError(
          "failed-precondition",
          "This booking is locked by an active cancellation request.",
          {reason: "booking_action_locked"},
        );
      }

      const actionable = assertOverdueBalanceActionable(authorized.requestData, actionNow, {
        allowFlexibleDirect: true,
      });
      assertNoActiveOnlineBalanceCheckout(
        balancePaymentSnapshot.exists ? (balancePaymentSnapshot.data() ?? {}) : null,
        balanceAttemptsSnapshot.docs.map((doc) => doc.data() ?? {}),
      );

      const paymentSet = await readTrustedProviderRequestPaymentSetInTransaction({
        transaction,
        providerRequestId,
        providerRequest: authorized.requestData,
        mainEventId,
        customerId: authorized.customerId,
        providerId,
        mainEvent,
        invalid: () => {
          throw new HttpsError(
            "failed-precondition",
            "The booking's payment records require reconciliation.",
          );
        },
      });
      if (
        paymentSet.mode !== "p5" ||
        paymentSet.settlement.status !== "deposit_settled" ||
        paymentSet.settlement.outstandingAmountInCentavos !== actionable.remainingBalanceInCentavos ||
        paymentSet.settlement.unresolvedPaymentIds.length > 0
      ) {
        throw new HttpsError(
          "failed-precondition",
          "The booking's remaining balance is no longer unpaid or requires reconciliation.",
        );
      }

      const timestamp = serverTimestamp();
      const recordedAt = Timestamp.fromDate(actionNow);
      const directSettlement = {
        schemaVersion: 1 as const,
        amountInCentavos: actionable.remainingBalanceInCentavos,
        currency: "PHP" as const,
        paymentMethod,
        note,
        ...(referenceNumber ? {referenceNumber} : {}),
        recordedByUid: actorUid,
        recordedByRole: "provider" as const,
        recordedAt,
        offPlatform: true as const,
      };
      const v3 = authorized.requestData.remainingBalanceTimingSchemaVersion === 3;

      transaction.update(providerRequestReference, {
        directRemainingBalanceSettlement: directSettlement,
        settlementStatus: "fully_settled",
        grossSettledAmountInCentavos: actionable.grossAmountInCentavos,
        outstandingAmountInCentavos: 0,
        settlementUpdatedAt: timestamp,
        remainingBalanceStatus: "paid",
        remainingBalanceNextCheckAt: null,
        paymentStatus: "paid",
        lifecycleReconciliationRequired: false,
        lifecycleReconciliationReason: null,
        ...(v3 ? {lifecycleNextTransitionAt: timestamp} : {}),
        updatedAt: timestamp,
      });

      transaction.update(mainEventReference, {
        updatedAt: timestamp,
      });

      const methodLabel = PAYMENT_METHOD_LABELS[paymentMethod];
      const amountLabel = new Intl.NumberFormat("en-PH", {
        style: "currency",
        currency: "PHP",
      }).format(actionable.remainingBalanceInCentavos / 100);
      const providerName =
        stringValue(authorized.requestData.providerBusinessName) ||
        stringValue(providerSnapshot.data()?.businessName) ||
        "Your provider";

      transaction.create(
        mainEventReference.collection("timeline").doc(`provider_direct_balance_${providerRequestId}`),
        {
          type: "remaining_balance_paid_directly",
          title: "Remaining balance received directly",
          description: [
            `${providerName} confirmed receiving the remaining balance of ${amountLabel} directly (${methodLabel}).`,
            referenceNumber ? `Reference: ${referenceNumber}.` : null,
            note ? `Note: ${note}` : null,
          ]
            .filter(Boolean)
            .join(" "),
          createdAt: timestamp,
          createdByRole: "provider",
          providerRequestId,
          providerId,
          status: authorized.status,
        },
      );

      createNotificationWithIdInTransaction(
        transaction,
        `provider_direct_balance_${providerRequestId}_${authorized.customerId}`,
        {
          userId: authorized.customerId,
          title: "Remaining balance confirmed",
          message: `${providerName} confirmed receiving your remaining balance of ${amountLabel} directly (${methodLabel}). Your booking is now fully settled.`,
          type: "payment",
          relatedId: providerRequestId,
          relatedCollection: "providerRequests",
          metadata: {
            mainEventId,
            providerRequestId,
            paymentMethod,
            amountInCentavos: actionable.remainingBalanceInCentavos,
            offPlatform: true,
          },
        },
      );

      writeAuditLogInTransaction(transaction, {
        actorId: actorUid,
        actorRole: "provider",
        action: "booking.direct_remaining_balance_confirmed",
        targetCollection: "providerRequests",
        targetId: providerRequestId,
        before: {
          settlementStatus: authorized.requestData.settlementStatus,
          outstandingAmountInCentavos: actionable.remainingBalanceInCentavos,
        },
        after: {
          settlementStatus: "fully_settled",
          outstandingAmountInCentavos: 0,
          paymentMethod,
          offPlatform: true,
        },
        metadata: {
          mainEventId,
          providerId,
          amountInCentavos: actionable.remainingBalanceInCentavos,
          note,
          ...(referenceNumber ? {referenceNumber} : {}),
        },
      });

      return {
        providerRequestId,
        mainEventId,
        status: authorized.status,
        mainEventStatus: core.mainEventStatus,
        settlementStatus: "fully_settled" as const,
        changed: true,
      };
    });

    logSecurityEvent({
      action: "provider_booking_lifecycle",
      outcome: "succeeded",
      actorUid,
      targetId: providerRequestId,
      metadata: {
        operation: "confirm_direct_remaining_balance",
        mainEventId: result.mainEventId,
        changed: result.changed,
        paymentMethod,
      },
    });

    return result;
  } catch (error) {
    logError("Provider direct remaining-balance confirmation failed", error, {
      actorUid,
      providerRequestId,
    });
    if (error instanceof HttpsError) throw error;
    throw new HttpsError(
      "internal",
      "Unable to confirm the direct remaining-balance payment right now.",
    );
  }
}

async function loadRequestReferences(providerRequestId: string) {
  const providerRequestReference = db.collection("providerRequests").doc(providerRequestId);
  const snapshot = await providerRequestReference.get();
  if (!snapshot.exists) {
    throw new HttpsError("not-found", "The provider request was not found.");
  }
  const initial = snapshot.data() ?? {};
  const providerId = stringValue(initial.providerId);
  const mainEventId = stringValue(initial.mainEventId ?? initial.bookingId);
  if (!providerId || !mainEventId) {
    throw new HttpsError("failed-precondition", "The provider request linkage is invalid.");
  }
  return {
    providerRequestReference,
    providerReference: db.collection("providers").doc(providerId),
    mainEventReference: db.collection("mainEvents").doc(mainEventId),
    providerId,
    mainEventId,
  };
}

function assertStableLinkage(
  requestData: RecordData,
  providerId: string,
  mainEventId: string,
): void {
  const currentProviderId = stringValue(requestData.providerId);
  const currentMainEventId = stringValue(requestData.mainEventId ?? requestData.bookingId);
  if (currentProviderId !== providerId || currentMainEventId !== mainEventId) {
    throw new HttpsError(
      "failed-precondition",
      "The provider request changed during the operation.",
    );
  }
}

function parsePaymentMethod(value: unknown): DirectBalancePaymentMethod {
  if (
    typeof value === "string" &&
    (DIRECT_BALANCE_PAYMENT_METHODS as readonly string[]).includes(value)
  ) {
    return value as DirectBalancePaymentMethod;
  }
  throw new HttpsError(
    "invalid-argument",
    "Choose how the remaining balance was received (Cash, Bank transfer, E-wallet, or Other).",
  );
}

function parseOptionalNote(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") {
    throw new HttpsError("invalid-argument", "Note must be text.");
  }
  const trimmed = value.trim().replace(/\s+/gu, " ");
  if (trimmed.length === 0) return null;
  if (trimmed.length > 500) {
    throw new HttpsError("invalid-argument", "Note must be 500 characters or fewer.");
  }
  return trimmed;
}

function parseOptionalReferenceNumber(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") {
    throw new HttpsError("invalid-argument", "Reference number must be text.");
  }
  const trimmed = value.trim().replace(/\s+/gu, " ");
  if (trimmed.length === 0) return null;
  if (trimmed.length > 120) {
    throw new HttpsError("invalid-argument", "Reference number must be 120 characters or fewer.");
  }
  return trimmed;
}

function positiveSafeInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function recordValue(value: unknown): RecordData | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordData)
    : null;
}

function rejectUnknownFields(
  payload: RecordData,
  allowed: readonly string[],
): void {
  const allowedSet = new Set(allowed);
  const unknown = Object.keys(payload).filter((key) => !allowedSet.has(key));
  if (unknown.length > 0) {
    throw new HttpsError("invalid-argument", "Request contains unsupported fields.");
  }
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
