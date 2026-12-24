import {defineSecret} from "firebase-functions/params";
import {retrievePayMongoRefund} from "./paymongo-client.js";
import {balanceEnforcementPaymentOutcomeUpdate} from "./remaining-balance-enforcement-domain.js";
import {isFlexibleArrangedBalance} from "../provider-requests/arranged-payment-offer.js";
import {
  FieldValue,
} from "firebase-admin/firestore";

import {
  MAIN_EVENT_STATUSES,
  type MainEventStatus,
  type ProviderRequestStatus,
} from "../shared/constants.js";
import {
  writeAuditLogInTransaction,
} from "../shared/audit.js";
import {
  db,
} from "../shared/firestore.js";
import {
  createNotificationInTransaction,
} from "../shared/notifications.js";
import {
  logSecurityEvent,
} from "../shared/security-events.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";
import {
  calculateMainEventRequestSummary,
} from "../provider-requests/recalculate-main-event-status.js";
import {
  parsePayMongoPaymentEvent,
  parsePayMongoWebhookEvent,
  statusForPayMongoEvent,
  validateTrustedPaymentUpdate,
} from "./payment-security.js";
import {
  reconcileGatewayRefund,
} from "../refunds/refund-execution.js";
import {
  applyCompanyFloatCommissionCreditInTransaction,
  applyCompanyFloatPaymentSideEffectsInTransaction,
} from "../provider-finance/company-provider-advance.js";
import {
  COMPANY_COMMISSION_DOC_PATH,
  COMPANY_FLOAT_DOC_PATH,
  companyAdvanceRequestIdForProviderRequest,
  companyFloatCommissionLedgerId,
  companyProviderAdvanceIdForRequest,
} from "../provider-finance/company-float-domain.js";
import {
  classifyProviderRequestRefundPolicyEvidence,
  requireRefundEligibilityState,
} from "../bookings/booking-refund-policy.js";
import {
  assertCancellationStatusTransition,
  legacyActiveCancellationRequestId,
  parseProviderRequestCancellationStatus,
} from "../cancellations/refund-cancellation-domain.js";
import {
  canonicalPaymentLinkageReason,
  providerOperationalReason,
  webhookLifecycleConflictReason,
} from "./payment-lifecycle.js";
import {recordAttemptEvidence} from "./payment-attempt-evidence.js";
import {
  providerRequestPaymentReadPlan,
} from "./provider-request-payment-set.js";
import {
  providerRequestSettlementUpdateForPaymentOutcome,
} from "./payment-settlement.js";
import {
  buildSuccessfulPaymentFinancialLedgerPlan,
} from "./financial-ledger.js";
import {
  buildSuccessfulPaymentProviderEarningPlan,
} from "../provider-finance/provider-earning-domain.js";
import {
  buildProviderSettlementPlan,
  settlementIdForEarning,
} from "../provider-finance/provider-settlement-domain.js";
import {
  isDirectProviderSplitRouting,
  parsePaymentSettlementRoutingMode,
} from "./platform-commission-policy.js";
import {
  depositReceivedNotification,
  customerNotificationMessageForPaymentLifecycle,
  customerNotificationTitleForPaymentLifecycle,
  paymentLifecycleChoice,
  providerNotificationMessageForPaymentLifecycle,
  providerNotificationTitleForPaymentLifecycle,
  timelineMessageForPaymentLifecycle,
} from "./payment-lifecycle-messaging.js";

type WebhookResult = {
  duplicate: boolean;
  applied: boolean;
  reason?: string;
  conflict?: boolean;
};

const refundReconciliationSecret = defineSecret("PAYMONGO_SECRET_KEY");

type ProviderRequestPaymentUpdate = {
  update: Record<string, unknown>;
  statusOverride?: ProviderRequestStatus;
};

function providerRequestSetIntegrityReason(
  mainEvent: Record<string, unknown>,
  providerRequestIds: readonly string[],
): string | null {
  const canonicalIds =
    mainEvent.providerRequestIds;

  if (
    !Array.isArray(canonicalIds) ||
    canonicalIds.length === 0 ||
    canonicalIds.some(
      (value) =>
        typeof value !== "string" ||
        value.trim().length === 0,
    )
  ) {
    return "provider_request_set_mismatch";
  }

  const canonicalSet =
    new Set(canonicalIds);

  if (
    canonicalSet.size !== canonicalIds.length ||
    canonicalIds.length !== providerRequestIds.length ||
    providerRequestIds.some(
      (id) => !canonicalSet.has(id),
    )
  ) {
    return "provider_request_set_mismatch";
  }

  return null;
}

export async function processPayMongoWebhook(
  rawBody: Buffer,
): Promise<WebhookResult> {
  const parsedEvent = parsePayMongoWebhookEvent(rawBody);

  if (parsedEvent.kind === "refund") {
    if (
      parsedEvent.eventType !== "refund.succeeded" &&
      parsedEvent.eventType !== "payment.refunded" &&
      parsedEvent.eventType !== "payment.refund.updated"
    ) {
      logSecurityEvent({
        action: "payment_webhook",
        outcome: "denied",
        actorUid: "paymongo",
        targetId: parsedEvent.paymentId,
        correlationId: parsedEvent.eventId,
        reasonCode: "unsupported_refund_event",
        metadata: {eventType: parsedEvent.eventType},
      });
      return {
        duplicate: false,
        applied: false,
        reason: "unsupported_event",
      };
    }
    const result = await reconcileGatewayRefund({
      paymentId: parsedEvent.paymentId,
      refundOperationId: parsedEvent.refundOperationId,
      refund: parsedEvent.refund,
      actorId: "paymongo",
      source: "paymongo_webhook",
      webhookEventId: parsedEvent.eventId,
      webhookEventType: parsedEvent.eventType,
    });
    const webhookResult = {
      duplicate: result.replayed,
      applied: !result.replayed,
      ...(result.status === "failed" ? {reason: "gateway_refund_failed"} : {}),
    };
    logSecurityEvent({
      action: "payment_webhook",
      outcome: result.replayed ? "replayed" : result.status === "failed"
        ? "denied"
        : "succeeded",
      actorUid: "paymongo",
      targetId: parsedEvent.paymentId,
      correlationId: parsedEvent.eventId,
      reasonCode: result.status,
      metadata: {eventType: parsedEvent.eventType},
    });
    return webhookResult;
  }

  const event = parsedEvent;

  const nextStatus =
    statusForPayMongoEvent(event.eventType);

  const eventReference = db
    .collection("paymentWebhookEvents")
    .doc(event.eventId);

  const paymentReference = db
    .collection("payments")
    .doc(event.paymentId);

  // The payment event is a trigger, never refund authority. Retrieve the actual
  // refund and retain every transactional operation/accounting linkage check.
  if (event.eventType === "payment.refunded") {
    const [seen, snapshot] = await Promise.all([
      eventReference.get(), paymentReference.get(),
    ]);
    if (seen.exists) return {
      duplicate: true, applied: false, reason: "webhook_already_processed",
    };
    const payment = snapshot.data() ?? {};
    if (payment.refundAccountingSchemaVersion !== undefined ||
      payment.refundedAmountInCentavos !== undefined ||
      payment.refundReservedAmountInCentavos !== undefined) {
      const operations = await paymentReference.collection("refunds").get();
      const processing = operations.docs.filter((doc) => doc.data().status === "processing");
      const candidate = processing.length === 1 ? processing[0] : null;
      const operation = candidate?.data();
      if (candidate && operation &&
        typeof operation.gatewayRefundId === "string" &&
        operation.gatewayPaymentId === event.gatewayResourceId &&
        payment.paymongoResourceId === event.gatewayResourceId &&
        event.amountInCentavos === payment.amountInCentavos &&
        event.currency === "PHP" &&
        operation.gatewayExecutionKey === `feasta-policy-${candidate.id}`) {
        const refund = await retrievePayMongoRefund(
          refundReconciliationSecret.value(), operation.gatewayRefundId,
        );
        const reconciled = await reconcileGatewayRefund({
          paymentId: event.paymentId, refundOperationId: candidate.id, refund,
          actorId: "paymongo", source: "paymongo_webhook",
          webhookEventId: event.eventId, webhookEventType: event.eventType,
        });
        logSecurityEvent({
          action: "payment_webhook",
          outcome: reconciled.replayed ? "replayed" : reconciled.status === "failed" ? "denied" : "succeeded",
          actorUid: "paymongo", targetId: event.paymentId,
          correlationId: event.eventId, reasonCode: reconciled.status,
          metadata: {eventType: event.eventType},
        });
        return {
          duplicate: reconciled.replayed, applied: !reconciled.replayed,
          ...(reconciled.status === "failed" ? {reason: "gateway_refund_failed"} : {}),
        };
      }
      // Missing or ambiguous evidence falls through to the existing durable
      // refund_operation_required rejection without any financial mutation.
    }
  }

  const result = await db.runTransaction(
    async (transaction): Promise<WebhookResult> => {
      const [
        eventSnapshot,
        paymentSnapshot,
      ] = await transaction.getAll(
        eventReference,
        paymentReference,
      );

      if (eventSnapshot.exists) {
        return {
          duplicate: true,
          applied: false,
          reason: "webhook_already_processed",
        };
      }

      if (
        !paymentSnapshot.exists ||
        !nextStatus
      ) {
        const reason = nextStatus
          ? "payment_not_found"
          : "unsupported_event";

        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "ignored",
            reason,
          ),
        );

        return {
          duplicate: false,
          applied: false,
          reason,
        };
      }

      const payment =
        paymentSnapshot.data() ?? {};

      const lifecyclePaymentChoice =
        paymentLifecycleChoice(
          payment.paymentChoice,
        );

      const bookingId = readNonEmptyString(
        payment.mainEventId,
      ) ?? readNonEmptyString(
        payment.bookingId,
      );

      const providerRequestId =
        readNonEmptyString(
          payment.providerRequestId,
        );

      const providerId =
        readNonEmptyString(
          payment.providerId,
        );

      const customerId =
        readNonEmptyString(
          payment.customerId,
        );

      if (
        !bookingId ||
        !providerRequestId ||
        !providerId ||
        !customerId
      ) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "rejected",
            "invalid_payment_linkage",
          ),
        );

        return {
          duplicate: false,
          applied: false,
          reason: "invalid_payment_linkage",
        };
      }

      const bookingReference = db
        .collection("mainEvents")
        .doc(bookingId);

      const providerRequestReference = db
        .collection("providerRequests")
        .doc(providerRequestId);

      const providerReference = db
        .collection("providers")
        .doc(providerId);

      const [
        providerRequestSnapshot,
        bookingSnapshot,
        providerSnapshot,
      ] = await transaction.getAll(
        providerRequestReference,
        bookingReference,
        providerReference,
      );

      const providerRequest =
        providerRequestSnapshot.data() ?? {};

      const booking =
        bookingSnapshot.data() ?? {};

      const provider =
        providerSnapshot.data() ?? {};

      if (
        !providerRequestSnapshot.exists ||
        !bookingSnapshot.exists ||
        !providerSnapshot.exists ||
        typeof provider.ownerId !==
          "string" ||
        provider.ownerId.trim().length === 0
      ) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "rejected",
            "ownership_mismatch",
          ),
        );

        return {
          duplicate: false,
          applied: false,
          reason: "ownership_mismatch",
        };
      }

      const providerOwnerSnapshot =
        await transaction.get(
          db.collection("users")
            .doc(provider.ownerId.trim()),
        );

      /*
       * The aggregate query and provider-owner read occur before all
       * transaction writes. The status override below keeps the parent
       * counters consistent with the request update in the same commit.
       */
      const providerRequestsSnapshot =
        await transaction.get(
          db
            .collection("providerRequests")
            .where(
              "mainEventId",
              "==",
              bookingId,
            ),
        );

      const providerRequestSetReason =
      providerRequestSetIntegrityReason(
        booking,
        providerRequestsSnapshot.docs.map(
          (document) => document.id,
        ),
      );

      const policyEvidence = classifyProviderRequestRefundPolicyEvidence(
        providerRequest,
      );
      const activeCancellationRequestId = policyEvidence.status === "policy_backed"
        ? requireRefundEligibilityState(providerRequest)
          .activeCancellationRequestId
        : policyEvidence.status === "legacy"
          ? legacyActiveCancellationRequestId(providerRequest)
          : null;
      const activeCancellationReference = activeCancellationRequestId
        ? db.collection("providerRequestCancellationRequests")
          .doc(activeCancellationRequestId)
        : null;
      const activeCancellationSnapshot = activeCancellationReference
        ? await transaction.get(activeCancellationReference)
        : null;
      const [attemptsSnapshot, successesSnapshot] = await Promise.all([
        transaction.get(paymentReference.collection("checkoutAttempts")),
        transaction.get(paymentReference.collection("gatewayPayments")),
      ]);

      const financialLedgerReference =
        nextStatus === "paid"
          ? db
              .collection("financialLedgerEntries")
              .doc(event.paymentId)
          : null;

      const financialLedgerSnapshot =
        financialLedgerReference
          ? await transaction.get(
              financialLedgerReference,
            )
          : null;

      const companyFloatReference =
        nextStatus === "paid"
          ? db
              .collection(COMPANY_FLOAT_DOC_PATH.collection)
              .doc(COMPANY_FLOAT_DOC_PATH.document)
          : null;

      const companyCommissionReference =
        nextStatus === "paid"
          ? db
              .collection(COMPANY_COMMISSION_DOC_PATH.collection)
              .doc(COMPANY_COMMISSION_DOC_PATH.document)
          : null;

      const companyFloatCommissionLedgerReference =
        nextStatus === "paid"
          ? db
              .collection("companyFloatLedgerEntries")
              .doc(companyFloatCommissionLedgerId(event.paymentId))
          : null;

      const companyFloatSnapshot =
        companyFloatReference
          ? await transaction.get(companyFloatReference)
          : null;

      const companyCommissionSnapshot =
        companyCommissionReference
          ? await transaction.get(companyCommissionReference)
          : null;

      const companyFloatCommissionLedgerSnapshot =
        companyFloatCommissionLedgerReference
          ? await transaction.get(companyFloatCommissionLedgerReference)
          : null;

      const companyAdvanceReference =
        nextStatus === "paid"
          ? db
              .collection("companyProviderAdvances")
              .doc(
                companyProviderAdvanceIdForRequest(
                  companyAdvanceRequestIdForProviderRequest(providerRequestId),
                ),
              )
          : null;

      const companyAdvanceSnapshot =
        companyAdvanceReference
          ? await transaction.get(companyAdvanceReference)
          : null;

      const providerEarningReference =
        nextStatus === "paid"
          ? db
              .collection("providerEarnings")
              .doc(event.paymentId)
          : null;

      const providerSettlementReference =
        nextStatus === "paid"
          ? db
              .collection("providerSettlements")
              .doc(
                settlementIdForEarning(
                  event.paymentId,
                ),
              )
          : null;

      const providerEarningSnapshot =
        providerEarningReference
          ? await transaction.get(
              providerEarningReference,
            )
          : null;

      const providerSettlementSnapshot =
        providerSettlementReference
          ? await transaction.get(
              providerSettlementReference,
            )
          : null;

      const paymentLinkageReason =
        canonicalPaymentLinkageReason({
          paymentId: event.paymentId,
          providerRequestId,
          mainEventId: bookingId,
          customerId,
          providerId,
          payment,
          providerRequest,
          mainEvent: booking,
        });

      if (paymentLinkageReason) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "rejected",
            paymentLinkageReason,
          ),
        );

        return {
          duplicate: false,
          applied: false,
          reason: paymentLinkageReason,
        };
      }

      const linkedPaymentId =
        readNonEmptyString(
          providerRequest.paymentId,
        );

      if (
        linkedPaymentId &&
        linkedPaymentId !== event.paymentId
      ) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "rejected",
            "provider_request_payment_mismatch",
          ),
        );

        return {
          duplicate: false,
          applied: false,
          reason:
            "provider_request_payment_mismatch",
        };
      }

      if (
        nextStatus === "refunded" &&
        (
          payment.refundAccountingSchemaVersion !== undefined ||
          payment.refundedAmountInCentavos !== undefined ||
          payment.refundReservedAmountInCentavos !== undefined
        )
      ) {
        transaction.set(
          eventReference,
          webhookRecord(event, "rejected", "refund_operation_required"),
        );
        return {
          duplicate: false,
          applied: false,
          reason: "refund_operation_required",
        };
      }

      if (
        nextStatus === "refunded" &&
        !validLegacyRefundExecutionLock(payment)
      ) {
        transaction.set(
          eventReference,
          webhookRecord(event, "rejected", "refund_authority_missing"),
        );
        return {
          duplicate: false,
          applied: false,
          reason: "refund_authority_missing",
        };
      }

      const validationReason =
        validateTrustedPaymentUpdate({
          currentStatus: payment.status,
          nextStatus,

          expectedAmountInCentavos:
            payment.amountInCentavos,

          actualAmountInCentavos:
            event.amountInCentavos,

          expectedCurrency:
            payment.currency,

          actualCurrency:
            event.currency,

          allowFailedToPaidRecovery:
            nextStatus === "paid",
        });

      // Validate money even for an already-applied/terminal logical payment.
      // Delivery deduplication must not hide a second distinct financial charge.
      let evidenceConflict: string | null = null;
      if (nextStatus !== "refunded" && payment.amountInCentavos === event.amountInCentavos &&
        payment.currency === "PHP" && event.currency === "PHP") {
        evidenceConflict = recordAttemptEvidence({transaction, paymentRef: paymentReference,
          payment, attempts: attemptsSnapshot, successes: successesSnapshot, event,
          source: "webhook"});
      }
      if (evidenceConflict) {
        transaction.set(eventReference, webhookRecord(event,
          "processed_with_conflict", evidenceConflict));
        return {duplicate: false, applied: false, conflict: true, reason: evidenceConflict};
      }

      if (validationReason) {
        const webhookStatus =
          validationReason ===
            "already_applied"
            ? "duplicate"
            : "rejected";

        transaction.set(
          eventReference,
          webhookRecord(
            event,
            webhookStatus,
            validationReason,
          ),
        );

        return {
          duplicate:
            validationReason ===
            "already_applied",

          applied: false,
          reason: validationReason,
        };
      }

      if (payment.attemptSchemaVersion === 1 &&
        (nextStatus === "failed" || nextStatus === "expired")) {
        const current = attemptsSnapshot.docs.find(
          (item) => item.id === payment.currentCheckoutAttemptId);
        const data = current?.data();
        const targetsCurrent = current && (event.checkoutAttemptId === current.id ||
          (event.checkoutId && event.checkoutId === data?.paymongoCheckoutId) ||
          (event.paymentIntentId &&
            data?.paymongoPaymentIntentIds?.includes(event.paymentIntentId)) ||
          data?.paymongoPaymentIds?.includes(event.gatewayResourceId));
        if (!targetsCurrent) {
          const reason = "historical_attempt_notification";
          transaction.set(eventReference, webhookRecord(event, "ignored", reason));
          return {duplicate: false, applied: false, reason};
        }
      }

      const timestamp =
        serverTimestamp();

      const paymentReadPlan =
        nextStatus === "paid"
          ? providerRequestPaymentReadPlan(
              providerRequestId,
              providerRequest,
            )
          : null;

      const financialLedgerPlan =
        nextStatus === "paid" &&
        paymentReadPlan?.mode === "p5"
          ? buildSuccessfulPaymentFinancialLedgerPlan({
              paymentId:
                event.paymentId,

              mainEventId:
                bookingId,

              providerRequestId,

              providerId,

              customerId,

              paymentChoice:
                payment.paymentChoice,

              paymentAmountInCentavos:
                payment.amountInCentavos as number,

              providerRequest,

              webhookEventId:
                event.eventId,

              timestamp,
            })
          : null;

      const financialSnapshotRecord =
        providerRequest.financialSnapshot &&
        typeof providerRequest.financialSnapshot === "object" &&
        !Array.isArray(providerRequest.financialSnapshot)
          ? (providerRequest.financialSnapshot as Record<string, unknown>)
          : null;

      const settlementRoutingMode =
        parsePaymentSettlementRoutingMode(
          financialSnapshotRecord?.settlementRoutingMode,
        );

      const directProviderSplit =
        isDirectProviderSplitRouting(settlementRoutingMode);

      const providerEarningPlan =
        financialLedgerPlan
          ? buildSuccessfulPaymentProviderEarningPlan({
              paymentId:
                event.paymentId,

              mainEventId:
                bookingId,

              providerRequestId,

              providerId,

              customerId,

              financialLedgerRecord:
                financialLedgerPlan
                  .ledgerRecord,

              settlementRoutingMode,

              timestamp,
            })
          : null;

      /*
       * P10 settlement truth is created from the canonical P9
       * Provider earning, not from Customer payment status.
       *
       * A successful Customer payment can therefore coexist with:
       *
       *   Provider earning: pending
       *   Provider settlement: awaiting_availability
       *   Provider paid out: false
       */
      const providerSettlementPlan =
        providerEarningPlan
          ? buildProviderSettlementPlan({
              earningId:
                providerEarningPlan
                  .earningId,

              earning:
                providerEarningPlan
                  .earningRecord,

              timestamp,
            })
          : null;

      if (
        financialLedgerPlan &&
        financialLedgerSnapshot?.exists
      ) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "processed_with_conflict",
            "financial_ledger_conflict",
            {
              mainEventId:
                bookingId,

              providerRequestId,

              providerId,
            },
          ),
        );

        return {
          duplicate: false,
          applied: false,
          conflict: true,
          reason:
            "financial_ledger_conflict",
        };
      }

      if (
        providerEarningPlan &&
        providerEarningSnapshot?.exists
      ) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "processed_with_conflict",
            "provider_earning_conflict",
            {
              mainEventId:
                bookingId,

              providerRequestId,

              providerId,
            },
          ),
        );

        return {
          duplicate: false,
          applied: false,
          conflict: true,
          reason:
            "provider_earning_conflict",
        };
      }

      if (
        providerSettlementPlan &&
        providerSettlementSnapshot?.exists
      ) {
        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "processed_with_conflict",
            "provider_settlement_conflict",
            {
              mainEventId:
                bookingId,

              providerRequestId,

              providerId,
            },
          ),
        );

        return {
          duplicate: false,
          applied: false,
          conflict: true,
          reason:
            "provider_settlement_conflict",
        };
      }

      if (
        activeCancellationReference &&
        activeCancellationSnapshot?.exists &&
        (
          nextStatus === "paid" ||
          nextStatus === "failed" ||
          nextStatus === "expired"
        )
      ) {
        const activeCancellation = activeCancellationSnapshot.data() ?? {};
        const cancellationStatus = parseProviderRequestCancellationStatus(
          activeCancellation.status,
        );
        if (cancellationStatus === "awaiting_payment_resolution") {
          const resolvedStatus = policyEvidence.status === "policy_backed"
            ? "submitted"
            : "under_review";
          assertCancellationStatusTransition(cancellationStatus, resolvedStatus);
          transaction.update(activeCancellationReference, {
            status: resolvedStatus,
            paymentResolutionStatus: nextStatus,
            updatedAt: timestamp,
          });
        }
      }

      const paymentUpdate =
        createPaymentUpdate(
          nextStatus,
          event.gatewayResourceId,
          event.eventId,
          event.gatewayFeeInCentavos,
          timestamp,
          payment,
          event.paymentMethodType,
        );

      if (financialLedgerPlan) {
        Object.assign(
          paymentUpdate,
          financialLedgerPlan
            .paymentUpdate,
        );
      }

      if (providerEarningPlan) {
        Object.assign(
          paymentUpdate,
          providerEarningPlan
            .paymentUpdate,
        );
      }

      transaction.update(
        paymentReference,
        paymentUpdate,
      );

      const lifecycleConflict =
        webhookLifecycleConflictReason({
          providerRequestStatus:
            providerRequest.status,
          mainEventStatus:
            booking.status,
          nextPaymentStatus:
            nextStatus,
          paymentChoice:
            payment.paymentChoice,
          allowInProgressBalance:
            isFlexibleArrangedBalance(providerRequest),
        });

      const operationalConflict =
        nextStatus === "paid" &&
        payment.paymentChoice !==
          "remaining_balance" &&
        (
          !providerOwnerSnapshot.exists ||
          providerOperationalReason(
            providerId,
            provider,
            providerOwnerSnapshot.data() ?? {},
          )
        )
          ? "provider_unavailable"
          : null;

      const conflictReason =
        providerRequestSetReason ??
        lifecycleConflict ??
        operationalConflict;

      if (conflictReason) {
        if (
          financialLedgerPlan &&
          financialLedgerReference
        ) {
          transaction.create(
            financialLedgerReference,
            financialLedgerPlan
              .ledgerRecord,
          );

          transaction.update(
            providerRequestReference,
            financialLedgerPlan
              .providerRequestUpdate,
          );

          if (
            companyFloatSnapshot &&
            companyCommissionSnapshot &&
            companyFloatCommissionLedgerSnapshot
          ) {
            applyCompanyFloatCommissionCreditInTransaction({
              transaction,
              floatSnap: companyFloatSnapshot,
              commissionSnap: companyCommissionSnapshot,
              ledgerSnap: companyFloatCommissionLedgerSnapshot,
              paymentId: event.paymentId,
              providerRequestId,
              providerId,
              commissionInCentavos:
                financialLedgerPlan.ledgerRecord
                  .commissionAccruedInCentavos as number,
            });
          }
        }

        if (
          providerEarningPlan &&
          providerEarningReference
        ) {
          transaction.create(
            providerEarningReference,
            providerEarningPlan
              .earningRecord,
          );
        }

        if (
          providerSettlementPlan &&
          providerSettlementReference
        ) {
          transaction.create(
            providerSettlementReference,
            providerSettlementPlan
              .settlementRecord,
          );
        }

        transaction.update(
          bookingReference,
          {
            lastPaymentId:
              event.paymentId,
            lastPaymentStatus:
              nextStatus,
            lastPaymentUpdatedAt:
              timestamp,
            updatedAt: timestamp,
          },
        );

        transaction.set(
          bookingReference
            .collection("timeline")
            .doc(),
          {
            type:
              "payment_lifecycle_conflict",
            message:
              "Gateway payment state was recorded " +
              "without changing the incompatible " +
              "provider request.",
            mainEventId: bookingId,
            providerRequestId,
            providerId,
            paymentId: event.paymentId,
            paymentStatus: nextStatus,
            reason: conflictReason,
            source: "paymongo_webhook",
            createdAt: timestamp,
          },
        );

        transaction.set(
          eventReference,
          webhookRecord(
            event,
            "processed_with_conflict",
            conflictReason,
            {
              mainEventId: bookingId,
              providerRequestId,
              providerId,
            },
          ),
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId: "paymongo",
            actorRole: "system",
            action:
              "payment.lifecycle_conflict",
            targetCollection: "payments",
            targetId: event.paymentId,
            source: "paymongo_webhook",
            before: {
              status: payment.status,
              providerRequestStatus:
                providerRequest.status,
              mainEventStatus:
                booking.status,
            },
            after: {
              status: nextStatus,
              providerRequestStatus:
                providerRequest.status,
              mainEventStatus:
                booking.status,
            },
            reason: conflictReason,
            metadata: {
              eventId: event.eventId,
              eventType: event.eventType,
              mainEventId: bookingId,
              providerRequestId,
              providerId,
            },
          },
        );

        return {
          duplicate: false,
          applied: true,
          conflict: true,
          reason: conflictReason,
        };
      }

      const requestPaymentUpdate =
        createProviderRequestPaymentUpdate(
          nextStatus,
          providerRequestId,
          event.paymentId,
          providerRequest,
          timestamp,
        );

      if (
        financialLedgerPlan &&
        financialLedgerReference
      ) {
        transaction.create(
          financialLedgerReference,
          financialLedgerPlan
            .ledgerRecord,
        );

        if (
          companyFloatSnapshot &&
          companyCommissionSnapshot &&
          companyFloatCommissionLedgerSnapshot
        ) {
          if (directProviderSplit) {
            /*
             * Direct-to-provider instant split routes 100% of the service
             * subtotal directly to the provider and credits only FEASTA's
             * service fee to companyCommission (no Company Float side effects).
             */
            applyCompanyFloatCommissionCreditInTransaction({
              transaction,
              floatSnap: companyFloatSnapshot,
              commissionSnap: companyCommissionSnapshot,
              ledgerSnap: companyFloatCommissionLedgerSnapshot,
              paymentId: event.paymentId,
              providerRequestId,
              providerId,
              commissionInCentavos:
                financialLedgerPlan.ledgerRecord
                  .commissionAccruedInCentavos as number,
            });
          } else {
            applyCompanyFloatPaymentSideEffectsInTransaction({
              transaction,
              floatSnap: companyFloatSnapshot,
              commissionSnap: companyCommissionSnapshot,
              commissionLedgerSnap: companyFloatCommissionLedgerSnapshot,
              advanceSnap: companyAdvanceSnapshot,
              paymentId: event.paymentId,
              providerRequestId,
              providerId,
              commissionInCentavos:
                financialLedgerPlan.ledgerRecord
                  .commissionAccruedInCentavos as number,
              repayAmountInCentavos: Number(
                providerEarningPlan?.earningRecord.earningAmountInCentavos ?? 0,
              ),
              providerRequestRef: providerRequestReference,
            });
          }
        }
      }

      if (
        providerEarningPlan &&
        providerEarningReference
      ) {
        transaction.create(
          providerEarningReference,
          providerEarningPlan
            .earningRecord,
        );
      }

      if (
        providerSettlementPlan &&
        providerSettlementReference
      ) {
        transaction.create(
          providerSettlementReference,
          providerSettlementPlan
            .settlementRecord,
        );
      }

      transaction.update(
        providerRequestReference,
        {
          ...requestPaymentUpdate.update,

          ...(
            financialLedgerPlan
              ?.providerRequestUpdate ??
            {}
          ),
        },
      );

      const currentMainEventStatus =
        parseMainEventStatus(
          booking.status,
        );

      const overrides =
        requestPaymentUpdate.statusOverride
          ? [
              {
                providerRequestId,
                status:
                  requestPaymentUpdate
                    .statusOverride,
              },
            ]
          : [];

      const mainEventSummary =
        calculateMainEventRequestSummary(
          providerRequestsSnapshot.docs,
          currentMainEventStatus,
          overrides,
        );

      transaction.update(
        bookingReference,
        {
          ...mainEventSummary,

          lastPaymentId:
            event.paymentId,

          lastPaymentStatus:
            nextStatus,

          lastPaymentUpdatedAt:
            timestamp,

          updatedAt:
            timestamp,
        },
      );

      const timelineReference =
        bookingReference
          .collection("timeline")
          .doc();

      transaction.set(
        timelineReference,
        {
          type:
            timelineTypeForStatus(
              nextStatus,
            ),

          message:
            timelineMessageForPaymentLifecycle(
              nextStatus,
              lifecyclePaymentChoice,
            ),

          mainEventId: bookingId,
          providerRequestId,
          providerId,
          paymentId: event.paymentId,

          ...(lifecyclePaymentChoice
            ? {
                paymentChoice:
                  lifecyclePaymentChoice,
              }
            : {}),

          paymentStatus:
            nextStatus,

          source: "paymongo_webhook",
          createdAt: timestamp,
        },
      );

      transaction.set(
        eventReference,
        webhookRecord(
          event,
          "processed",
          null,
          {
            mainEventId: bookingId,
            providerRequestId,
            providerId,
          },
        ),
      );

      writeAuditLogInTransaction(
        transaction,
        {
          actorId: "paymongo",
          actorRole: "system",

          action:
            "payment.status_changed",

          targetCollection: "payments",
          targetId: event.paymentId,

          source: "paymongo_webhook",

          before: {
            status: payment.status,
          },

          after: {
            status: nextStatus,
          },

          metadata: {
            eventId: event.eventId,
            eventType: event.eventType,
            mainEventId: bookingId,
            providerRequestId,
            providerId,

            ...(lifecyclePaymentChoice
              ? {
                  paymentChoice:
                    lifecyclePaymentChoice,
                }
              : {}),
          },
        },
      );

      const depositNotification = depositReceivedNotification({status: nextStatus,
        paymentChoice: lifecyclePaymentChoice, providerRequest, settlementUpdate: requestPaymentUpdate.update});
      createNotificationInTransaction(
        transaction,
        {
          userId: customerId,

          title:
            depositNotification?.title ?? customerNotificationTitleForPaymentLifecycle(
              nextStatus,
              lifecyclePaymentChoice,
            ),

          message:
            depositNotification?.message ?? customerNotificationMessageForPaymentLifecycle(
              nextStatus,
              lifecyclePaymentChoice,
            ),

          type: "payment",
          relatedId: event.paymentId,
          relatedCollection: "payments",
        },
      );

      createNotificationInTransaction(
        transaction,
        {
          userId: provider.ownerId,

          title:
            providerNotificationTitleForPaymentLifecycle(
              nextStatus,
              lifecyclePaymentChoice,
            ),

          message:
            providerNotificationMessageForPaymentLifecycle(
              nextStatus,
              lifecyclePaymentChoice,
              {
                directProviderSplit,
              },
            ),

          type: "payment",
          relatedId: event.paymentId,
          relatedCollection: "payments",
        },
      );

      return {
        duplicate: false,
        applied: true,
      };
    },
  );

  logSecurityEvent({
    action: "payment_webhook",

    outcome: result.duplicate
      ? "replayed"
      : result.conflict
        ? "denied"
      : result.applied
        ? "succeeded"
        : "denied",

    actorUid: "paymongo",
    targetId: event.paymentId,
    correlationId: event.eventId,

    reasonCode:
      result.reason ??
      (
        result.applied
          ? "status_applied"
          : undefined
      ),

    metadata: {
      eventType: event.eventType,
    },
  });

  return result;
}

function createPaymentUpdate(
  status:
    NonNullable<
      ReturnType<
        typeof statusForPayMongoEvent
      >
    >,
  gatewayResourceId: string,
  webhookEventId: string,
  gatewayFeeInCentavos:
    number | null,
  timestamp: ReturnType<
    typeof serverTimestamp
  >,
  currentPayment: Record<string, unknown>,
  paymentMethodType: "card" | "gcash" | "paymaya" | null = null,
): Record<string, unknown> {
  const update: Record<string, unknown> = {
    status,
    paymongoStatus: status,

    paymongoResourceId:
      gatewayResourceId,

    lastWebhookEventId:
      webhookEventId,

    updatedAt: timestamp,
  };

  if (status === "paid") {
    update.paidAt = timestamp;
    update.failedAt = null;
    update.expiredAt = null;
    if (paymentMethodType !== null) {
      update.paymentMethodType = paymentMethodType;
    }

    /*
     * P12 gateway processing-fee evidence.
     *
     * This is deliberately stored as evidence separate from
     * FEASTA commission, VAT, Provider earnings, refunds,
     * settlements, and payouts.
     *
     * Missing evidence remains explicit "unavailable" and is
     * never fabricated as a zero fee.
     */
    update.gatewayProcessingFeeEvidence = {
      schemaVersion: 1,

      provider:
        "paymongo",

      source:
        "paymongo_payment_resource",

      status:
        gatewayFeeInCentavos === null
          ? "unavailable"
          : "observed",

      amountInCentavos:
        gatewayFeeInCentavos,

      currency:
        "PHP",

      recordedAt:
        timestamp,
    };
  } else if (status === "failed") {
    update.failedAt = timestamp;
  } else if (status === "expired") {
    update.expiredAt = timestamp;
  } else if (status === "refunded") {
    update.refundedAt = timestamp;

    update.refundStatus =
      "completed";

    update.refundCompletedAt =
      timestamp;

    if (validLegacyRefundExecutionLock(currentPayment)) {
      update.refundAccountingSchemaVersion = 1;
      update.refundedAmountInCentavos = currentPayment.amountInCentavos;
      update.refundReservedAmountInCentavos = 0;
      update.refundExecutionLock = {
        ...(currentPayment.refundExecutionLock as Record<string, unknown>),
        state: "completed",
        updatedAt: timestamp,
      };
    }
  }

  return update;
}

function validLegacyRefundExecutionLock(
  payment: Record<string, unknown>,
): boolean {
  const lock = payment.refundExecutionLock;
  return Boolean(
    lock &&
    typeof lock === "object" &&
    !Array.isArray(lock) &&
    (lock as Record<string, unknown>).kind === "legacy_admin_full_refund" &&
    (
      (lock as Record<string, unknown>).state === "reserved" ||
      (
        (lock as Record<string, unknown>).state === "gateway_accepted" &&
        typeof payment.refundId === "string" &&
        payment.refundId.length >= 3 &&
        payment.refundStatus === "requested"
      )
    ),
  );
}

function createProviderRequestPaymentUpdate(
  status:
    NonNullable<
      ReturnType<
        typeof statusForPayMongoEvent
      >
    >,
  providerRequestId: string,
  paymentId: string,
  providerRequest:
    Record<string, unknown>,
  timestamp: ReturnType<
    typeof serverTimestamp
  >,
): ProviderRequestPaymentUpdate {
  const paymentReadPlan =
    providerRequestPaymentReadPlan(
      providerRequestId,
      providerRequest,
    );

  /*
   * Historical provider payments predate the P5 immutable
   * payment-set and settlement projection.
   *
   * Preserve their original webhook lifecycle behavior.
   * New P5 payment history must pass the strict payment-set
   * validator before settlement fields are projected.
   */
  const settlementUpdate =
    paymentReadPlan.mode === "p5"
      ? providerRequestSettlementUpdateForPaymentOutcome({
          providerRequestId,
          providerRequest,
          paymentId,
          paymentStatus:
            status,
          timestamp,
        })
      : {};

  const isBalancePayment =
    providerRequest
      .remainingBalancePaymentId ===
      paymentId;

  /*
   * A balance payment is financial settlement on an
   * already-confirmed booking.
   *
   * It must never emit a provider-request status override,
   * so main-event aggregation preserves the existing
   * confirmed booking lifecycle.
   */
  if (isBalancePayment) {
    return {
      update: {
        ...balanceEnforcementPaymentOutcomeUpdate({request: providerRequest, settlementUpdate,
          status, timestamp}),
        paymentStatus:
          status,

        /*
         * paymentId remains a compatibility/current-payment
         * pointer. initialPaymentId remains immutable.
         */
        paymentId,

        ...settlementUpdate,

        updatedAt:
          timestamp,
      },
    };
  }

  if (status === "paid") {
    return {
      statusOverride:
        "confirmed",

      update: {
        status:
          "confirmed",

        paymentStatus:
          "paid",

        paymentId,

        paidAt:
          timestamp,

        confirmedAt:
          providerRequest
            .confirmedAt ??
          timestamp,

        failedAt:
          null,

        expiredAt:
          null,

        ...settlementUpdate,

        updatedAt:
          timestamp,
      },
    };
  }

  if (status === "failed") {
    return {
      statusOverride:
        "waiting_for_down_payment",

      update: {
        status:
          "waiting_for_down_payment",

        paymentStatus:
          "failed",

        paymentId,

        failedAt:
          timestamp,

        ...settlementUpdate,

        updatedAt:
          timestamp,
      },
    };
  }

  if (status === "expired") {
    return {
      statusOverride:
        "waiting_for_down_payment",

      update: {
        status:
          "waiting_for_down_payment",

        paymentStatus:
          "expired",

        paymentId,

        expiredAt:
          timestamp,

        ...settlementUpdate,

        updatedAt:
          timestamp,
      },
    };
  }

  /*
   * A refund changes financial/payment state but does not
   * silently cancel or reopen the provider request.
   */
  return {
    update: {
      paymentStatus:
        "refunded",

      paymentId,

      refundedAt:
        timestamp,

      ...settlementUpdate,

      updatedAt:
        timestamp,
    },
  };
}
function parseMainEventStatus(
  value: unknown,
): MainEventStatus {
  if (
    typeof value === "string" &&
    (
      MAIN_EVENT_STATUSES as
        readonly string[]
    ).includes(value)
  ) {
    return value as MainEventStatus;
  }

  return "pending_provider_approval";
}

function timelineTypeForStatus(
  status:
    NonNullable<
      ReturnType<
        typeof statusForPayMongoEvent
      >
    >,
): string {
  switch (status) {
    case "paid":
      return "payment_confirmed";

    case "failed":
      return "payment_failed";

    case "expired":
      return "payment_expired";

    case "refunded":
      return "payment_refunded";

    default:
      return "payment_updated";
  }
}

function readNonEmptyString(
  value: unknown,
): string | null {
  if (
    typeof value !== "string" ||
    value.trim().length === 0
  ) {
    return null;
  }

  return value.trim();
}

function webhookRecord(
  event:
    ReturnType<
      typeof parsePayMongoPaymentEvent
    >,
  status: string,
  reason: string | null,
  linkage?: {
    mainEventId: string;
    providerRequestId: string;
    providerId: string;
  },
): Record<string, unknown> {
  return {
    eventId: event.eventId,
    eventType: event.eventType,
    paymentId: event.paymentId,

    gatewayResourceId:
      event.gatewayResourceId,

    status,
    reason,

    ...(linkage ?? {}),

    processedAt:
      FieldValue.serverTimestamp(),
  };
}
