import {requireInitialPaymentReservation} from "./initial-payment-reservation.js";
import {enforceInitialPaymentEligibility} from "./initial-payment-eligibility.js";
import {remainingBalanceHardDeadline} from "./canonical-balance-timing.js";
import {
  HttpsError,
  onCall,
} from "firebase-functions/v2/https";
import {
  defineSecret,
} from "firebase-functions/params";
import {requireActiveProviderRequest, requireProviderRequestDocuments}
  from "../provider-requests/provider-request-relationship-integrity.js";
import {createDurableCheckout} from "./checkout-attempts.js";

import {
  calculateMainEventRequestSummary,
} from "../provider-requests/recalculate-main-event-status.js";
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
  parseMainEventStatus,
  PAYMENT_CURRENCY,
  USER_ROLES,
} from "../shared/constants.js";
import {
  appCheckCallableOptions,
} from "../shared/function-options.js";
import {
  db,
} from "../shared/firestore.js";
import {
  createIdempotencyKey,
} from "../shared/idempotency.js";
import {
  enforceCallableRateLimit,
} from "../shared/rate-limit.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";
import {
  requireObject,
  requireString,
} from "../shared/validation.js";
import {
  canonicalPaymentLinkageReason,
  canonicalRequestLinkageReason,
  checkoutEligibilityReason,
  paymentIdForProviderRequest,
  providerOperationalReason,
  validStoredCheckoutReason,
} from "./payment-lifecycle.js";
import {
  initialPaymentSelectionReason,
  parseCustomerPaymentChoice,
  parseStoredCustomInitialAmountInCentavos,
  paymentIdForProviderRequestChoice,
  providerPaymentObligationForChoice,
  type InitialPaymentChoice,
  type CustomerPaymentChoice,
} from "./payment-obligation.js";
import {
  initialPaymentReservationSettlementUpdate,
  providerRequestSettlementUpdateForPaymentOutcome,
} from "./payment-settlement.js";
import {readTrustedProviderRequestPaymentSetInTransaction}
  from "./provider-request-payment-reader.js";
import {
  createPayMongoCheckout,
  payMongoFailureCertainty,
  type PayMongoFailureCertainty,
} from "./paymongo-client.js";
import {
  isSandboxMockPaymentMode,
} from "./payment-gateway-mode.js";
import {
  createSandboxMockCheckout,
} from "./sandbox-mock-checkout.js";
import {
  legacyActiveCancellationRequestId,
} from "../cancellations/refund-cancellation-domain.js";
import {
  classifyProviderRequestRefundPolicyEvidence,
  requireRefundEligibilityState,
} from "../bookings/booking-refund-policy.js";
import {
  providerPayoutReadinessReason,
} from "../provider-finance/provider-payment-account-domain.js";
import {
  remainingBalanceSchedule,
} from "./remaining-balance-domain.js";
import {
  isDirectProviderSplitRouting,
  PAYMENT_SETTLEMENT_ROUTING_DIRECT_SPLIT_V1,
} from "./platform-commission-policy.js";
import {isFlexibleArrangedBalance} from "../provider-requests/arranged-payment-offer.js";

const payMongoSecretKey = defineSecret(
  "PAYMONGO_SECRET_KEY",
);

type CheckoutCreator =
  typeof createPayMongoCheckout;

type PaymentSessionResult = {
  paymentId: string;
  providerRequestId: string;
  bookingId: string;
  checkoutUrl: string;
  created: boolean;
};

export const createPaymentSession = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    memory: "256MiB",
    concurrency: 80,
    secrets: [payMongoSecretKey],
    timeoutSeconds: 30,
  },
  async (request) => {
    const user = requireAuth(request);

    await requireRole(user.uid, [
      USER_ROLES.customer,
    ]);

    await enforceCallableRateLimit(request, {
      scope: "createPaymentSession",
      limit: 5,
      windowSeconds: 10 * 60,
    });

    const input = requireObject(
      request.data,
    );

    rejectUnknownFields(input, [
      "providerRequestId",
      "paymentChoice",
      "customAmountInCentavos",
      "idempotencyKey",
    ]);

    const providerRequestId =
      requireString(
        input.providerRequestId,
        "providerRequestId",
        {
          minLength: 8,
          maxLength: 160,
        },
      );

    const paymentChoice =
      parseCustomerPaymentChoice(
        input.paymentChoice,
      );

    if (!paymentChoice) {
      throw new HttpsError(
        "invalid-argument",
        "paymentChoice must be minimum, full, or remaining_balance.",
      );
    }

    const clientKey = requireString(
      input.idempotencyKey,
      "idempotencyKey",
      {
        minLength: 8,
        maxLength: 200,
      },
    );

    let customAmountInCentavos: number | undefined;
    if (
      input.customAmountInCentavos !== undefined &&
      input.customAmountInCentavos !== null
    ) {
      if (
        typeof input.customAmountInCentavos !== "number" ||
        !Number.isSafeInteger(input.customAmountInCentavos) ||
        input.customAmountInCentavos <= 0
      ) {
        throw new HttpsError(
          "invalid-argument",
          "Custom payment amount must be a valid positive amount.",
          {reason: "invalid_custom_amount"},
        );
      }
      if (paymentChoice === "remaining_balance") {
        throw new HttpsError(
          "invalid-argument",
          "Custom payment amount is only available for initial payments.",
          {reason: "invalid_custom_amount"},
        );
      }
      customAmountInCentavos = input.customAmountInCentavos;
    }

    return createPaymentSessionForCustomer({
      customerId: user.uid,
      providerRequestId,
      paymentChoice,
      ...(customAmountInCentavos !== undefined ? {customAmountInCentavos} : {}),
      clientKey,
      secretKey:
        isSandboxMockPaymentMode()
          ? "sk_sandbox_mock"
          : payMongoSecretKey.value(),
      successUrl: trustedRedirectUrl(
        "PAYMENT_SUCCESS_URL",
      ),
      cancelUrl: trustedRedirectUrl(
        "PAYMENT_CANCEL_URL",
      ),
    });
  },
);

export async function createPaymentSessionForCustomer(
  input: {
    customerId: string;
    providerRequestId: string;
    paymentChoice:
      CustomerPaymentChoice;
    customAmountInCentavos?: number;
    clientKey: string;
    secretKey: string;
    successUrl: string;
    cancelUrl: string;
    createCheckout?: CheckoutCreator;
  },
): Promise<PaymentSessionResult> {
  const {
    customerId,
    providerRequestId,
    paymentChoice,
    customAmountInCentavos,
  } = input;

  if (customAmountInCentavos !== undefined) {
    if (
      typeof customAmountInCentavos !== "number" ||
      !Number.isSafeInteger(customAmountInCentavos) ||
      customAmountInCentavos <= 0 ||
      paymentChoice === "remaining_balance"
    ) {
      throw new HttpsError(
        "invalid-argument",
        "Custom payment amount must be a valid positive amount for an initial payment.",
        {reason: "invalid_custom_amount"},
      );
    }
  }

  const createCheckout =
    input.createCheckout ??
    (isSandboxMockPaymentMode()
      ? createSandboxMockCheckout
      : createPayMongoCheckout);

  const requestHash =
    createIdempotencyKey({
      operation:
        "createPaymentSession",
      actorId: customerId,
      clientKey: input.clientKey,
      payload: {
        providerRequestId,
        paymentChoice,
        ...(customAmountInCentavos !== undefined ? {customAmountInCentavos} : {}),
      },
    });

  const paymentId =
    paymentIdForProviderRequestChoice(
      providerRequestId,
      paymentChoice,
    );

  const alternatePaymentChoice:
    InitialPaymentChoice =
      paymentChoice !== "full"
        ? "full"
        : "minimum";

  const alternatePaymentId =
    paymentIdForProviderRequestChoice(
      providerRequestId,
      alternatePaymentChoice,
    );

  /*
   * Historical checkout identity is read only as
   * a migration guard. New checkout identity is
   * always payment-choice specific.
   */
  const legacyPaymentId =
    paymentIdForProviderRequest(
      providerRequestId,
    );

  const paymentReference = db
    .collection("payments")
    .doc(paymentId);

  const alternatePaymentReference = db
    .collection("payments")
    .doc(alternatePaymentId);

  const legacyPaymentReference = db
    .collection("payments")
    .doc(legacyPaymentId);

  const providerRequestReference = db
    .collection("providerRequests")
    .doc(providerRequestId);

  const foundation = await db.runTransaction(
    async (transaction) => {
      const [
        paymentSnapshot,
        alternatePaymentSnapshot,
        legacyPaymentSnapshot,
        providerRequestSnapshot,
      ] = await transaction.getAll(
        paymentReference,
        alternatePaymentReference,
        legacyPaymentReference,
        providerRequestReference,
      );

      if (!providerRequestSnapshot.exists) {
        throw new HttpsError(
          "not-found",
          "The provider request was not found.",
        );
      }

      const providerRequest =
        providerRequestSnapshot.data() ?? {};

      const bookingId = stringValue(
        providerRequest.mainEventId,
      );

      const linkedBookingId = stringValue(
        providerRequest.bookingId,
      );

      const requestCustomerId = stringValue(
        providerRequest.customerId,
      );

      const providerId = stringValue(
        providerRequest.providerId,
      );

      if (
        !bookingId ||
        linkedBookingId !== bookingId ||
        !requestCustomerId ||
        !providerId
      ) {
        throw invalidLinkage();
      }

      if (requestCustomerId !== customerId) {
        throw new HttpsError(
          "permission-denied",
          "You do not own this provider request.",
        );
      }

      requireSelectedRequestPaymentSafety(providerRequest);

      const cancellationEvidence =
        classifyProviderRequestRefundPolicyEvidence(
          providerRequest,
        );

      if (cancellationEvidence.status === "invalid") {
        throw invalidLinkage();
      }

      const activeCancellationRequestId =
        cancellationEvidence.status === "policy_backed"
          ? requireRefundEligibilityState(providerRequest)
            .activeCancellationRequestId
          : legacyActiveCancellationRequestId(providerRequest);

      if (activeCancellationRequestId !== null) {
        throw new HttpsError(
          "failed-precondition",
          "Payment checkout is locked by an active cancellation request.",
        );
      }

      const bookingReference = db
        .collection("mainEvents")
        .doc(bookingId);

      const providerReference = db
        .collection("providers")
        .doc(providerId);

      const [
        bookingSnapshot,
        providerSnapshot,
      ] = await transaction.getAll(
        bookingReference,
        providerReference,
      );

      if (!bookingSnapshot.exists) {
        throw new HttpsError(
          "not-found",
          "The main event was not found.",
        );
      }

      if (!providerSnapshot.exists) {
        throw new HttpsError(
          "failed-precondition",
          "The provider was not found.",
        );
      }

      const booking =
        bookingSnapshot.data() ?? {};

      const providerRequestsSnapshot =
        await transaction.get(
          db.collection("providerRequests")
            .where("mainEventId", "==", bookingId),
        );

      const provider =
        providerSnapshot.data() ?? {};

      const relationships = requireProviderRequestDocuments({
        mainEventId: bookingId, mainEvent: booking, requests: providerRequestsSnapshot.docs,
      });
      requireActiveProviderRequest(relationships, providerRequestId);

      if (
        canonicalRequestLinkageReason({
          providerRequestId,
          mainEventId: bookingId,
          customerId,
          providerId,
          providerRequest,
          mainEvent: booking,
        })
      ) {
        throw invalidLinkage();
      }

      enforceInitialPaymentEligibility(
        providerRequest,
        paymentChoice,
        {viaCustomAmount: customAmountInCentavos !== undefined},
      );

      const snapshotRecord =
        providerRequest.financialSnapshot &&
        typeof providerRequest.financialSnapshot === "object" &&
        !Array.isArray(providerRequest.financialSnapshot)
          ? (providerRequest.financialSnapshot as Record<string, unknown>)
          : null;
      const snapshotTerms =
        snapshotRecord?.packagePaymentTerms &&
        typeof snapshotRecord.packagePaymentTerms === "object" &&
        !Array.isArray(snapshotRecord.packagePaymentTerms)
          ? (snapshotRecord.packagePaymentTerms as Record<string, unknown>)
          : null;
      const storedCustomInitialAmount =
        parseStoredCustomInitialAmountInCentavos(providerRequest);

      if (customAmountInCentavos !== undefined) {
        if (snapshotTerms?.customAmountAllowed !== true) {
          throw new HttpsError(
            "failed-precondition",
            "Custom payment amount is not enabled for this booking.",
            {reason: "custom_amount_not_allowed"},
          );
        }
        const gross = snapshotRecord?.grossAmountInCentavos;
        const upfront = snapshotRecord?.requiredUpfrontAmountInCentavos;
        if (
          typeof gross !== "number" ||
          typeof upfront !== "number" ||
          !Number.isSafeInteger(gross) ||
          !Number.isSafeInteger(upfront) ||
          upfront <= 0 ||
          upfront >= gross
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Custom payment amount is only available when a deposit is enabled.",
            {reason: "custom_amount_not_allowed"},
          );
        }
        if (customAmountInCentavos < upfront) {
          throw new HttpsError(
            "invalid-argument",
            "Custom payment amount cannot be below the required deposit amount.",
            {reason: "custom_amount_below_deposit"},
          );
        }
        if (customAmountInCentavos > gross) {
          throw new HttpsError(
            "invalid-argument",
            "Custom payment amount cannot exceed the full payment amount.",
            {reason: "custom_amount_above_full"},
          );
        }
        if (customAmountInCentavos === gross && paymentChoice !== "full") {
          throw new HttpsError(
            "invalid-argument",
            "Full payment amount must use the full payment option.",
            {reason: "invalid_custom_amount"},
          );
        }
        if (customAmountInCentavos < gross && paymentChoice !== "minimum") {
          throw new HttpsError(
            "invalid-argument",
            "Partial custom amount must use the deposit payment option.",
            {reason: "invalid_custom_amount"},
          );
        }
      }

      let selectingInitialPayment = false;
      if (paymentChoice !== "remaining_balance") {
        const selectionReason =
        initialPaymentSelectionReason({
          providerRequestId,
          providerRequest,
          paymentChoice,
        });

      if (selectionReason) {
        throw new HttpsError(
          "failed-precondition",
          selectionReason ===
            "initial_payment_choice_locked"
            ? "A different initial payment option has already been selected."
            : "The existing initial payment requires reconciliation.",
        );
      }

      /*
       * A historical payment record can represent
       * money that may already have reached the
       * gateway even when the request never stored
       * its old payment pointer. Never start a P5
       * initial payment beside such a record.
       */
      if (
        alternatePaymentSnapshot.exists ||
        legacyPaymentSnapshot.exists
      ) {
        throw new HttpsError(
          "failed-precondition",
          "An existing initial payment must be resolved before another option can be selected.",
        );
      }

      selectingInitialPayment =
        (
          providerRequest
            .initialPaymentChoice ===
            undefined ||
          providerRequest
            .initialPaymentChoice === null
        ) &&
        (
          providerRequest
            .initialPaymentId ===
            undefined ||
          providerRequest
            .initialPaymentId === null
        ) &&
        (
          providerRequest
            .paymentId ===
            undefined ||
          providerRequest
            .paymentId === null
        );

      /*
       * Selection and payment document are created
       * atomically. Any orphaned or missing side of
       * that pair fails closed.
       */
      if (
        paymentSnapshot.exists ===
          selectingInitialPayment
      ) {
        throw invalidLinkage();
      }
      } else {
        const paymentSet = await readTrustedProviderRequestPaymentSetInTransaction({
          transaction, providerRequestId, providerRequest,
          mainEventId: bookingId, customerId, providerId, mainEvent: booking,
          invalid: () => { throw invalidLinkage(); },
        });
        if (paymentSet.mode !== "p5" ||
          providerRequest.settlementSchemaVersion !== 1 ||
          providerRequest.settlementStatus !== paymentSet.settlement.status ||
          providerRequest.outstandingAmountInCentavos !==
            paymentSet.settlement.outstandingAmountInCentavos ||
          providerRequest.grossSettledAmountInCentavos !==
            paymentSet.settlement.grossSettledAmountInCentavos ||
          providerRequest.initialPaymentChoice !== "minimum" ||
          !paymentSet.settlement.settledPaymentIds.includes(
            paymentSet.plan.initialPaymentId ?? "",
          ) ||
          paymentSet.settlement.outstandingAmountInCentavos <= 0 ||
          // An already reserved pending/processing balance resumes its durable attempt.
          !(paymentSet.settlement.status === "deposit_settled" ||
            (paymentSnapshot.exists &&
              paymentSet.settlement.status === "balance_payment_processing")) ||
          paymentSnapshot.exists !== (paymentSet.plan.remainingBalancePaymentId !== null) ||
          (paymentSnapshot.exists && providerRequest.paymentId !== paymentId) ||
          alternatePaymentSnapshot.exists || legacyPaymentSnapshot.exists
        ) {
          throw invalidLinkage();
        }
        const balanceObligation = providerPaymentObligationForChoice({
          financialSnapshot: providerRequest.financialSnapshot,
          paymentChoice,
          customInitialAmountInCentavos: storedCustomInitialAmount,
        });
        if (balanceObligation.amountInCentavos !==
          paymentSet.settlement.outstandingAmountInCentavos) throw invalidLinkage();
      }

      const snapshotUpfront =
        typeof snapshotRecord?.requiredUpfrontAmountInCentavos === "number"
          ? snapshotRecord.requiredUpfrontAmountInCentavos
          : null;
      const snapshotGross =
        typeof snapshotRecord?.grossAmountInCentavos === "number"
          ? snapshotRecord.grossAmountInCentavos
          : null;

      if (
        !selectingInitialPayment &&
        paymentChoice !== "remaining_balance" &&
        customAmountInCentavos !== undefined
      ) {
        const lockedAmount =
          paymentChoice === "full"
            ? snapshotGross
            : (storedCustomInitialAmount ?? snapshotUpfront);
        if (customAmountInCentavos !== lockedAmount) {
          throw new HttpsError(
            "failed-precondition",
            "A different initial payment amount has already been selected.",
            {reason: "initial_payment_choice_locked"},
          );
        }
      }

      const effectiveCustomInitialAmount =
        paymentChoice === "full"
          ? null
          : paymentChoice === "remaining_balance"
            ? storedCustomInitialAmount
            : selectingInitialPayment
              ? (customAmountInCentavos !== undefined &&
                snapshotUpfront !== null &&
                customAmountInCentavos > snapshotUpfront
                  ? customAmountInCentavos
                  : null)
              : storedCustomInitialAmount;

      const obligation =
        providerPaymentObligationForChoice({
          financialSnapshot:
            providerRequest
              .financialSnapshot,

          paymentChoice,

          customInitialAmountInCentavos:
            effectiveCustomInitialAmount,
        });

      const providerOwnerId = stringValue(
        provider.ownerId,
      );

      if (!providerOwnerId) {
        throw providerUnavailable();
      }

      const providerOwnerSnapshot =
        await transaction.get(
          db.collection("users")
            .doc(providerOwnerId),
        );

      if (
        !providerOwnerSnapshot.exists ||
        providerOperationalReason(
          providerId,
          provider,
          providerOwnerSnapshot.data() ?? {},
        )
      ) {
        throw providerUnavailable();
      }

      const existing =
        paymentSnapshot.exists
          ? paymentSnapshot.data() ?? {}
          : null;

      // Overdue remaining balances remain payable online; only active legacy
      // cancellation/refund/reconciliation holds or direct balance settlement block checkout.
      if (paymentChoice === "remaining_balance" &&
        providerRequest.directRemainingBalanceSettlement != null) {
        throw new HttpsError("failed-precondition",
          "The remaining balance has already been marked as received directly by the provider.",
          {reason: "direct_remaining_balance_already_settled"});
      }
      const enforcementStatus =
        (providerRequest.remainingBalanceEnforcement as {status?: unknown} | null)?.status;
      if (paymentChoice === "remaining_balance" &&
        ["cancellation_pending", "refund_processing", "refunded", "reconciliation_required"]
          .includes(String(enforcementStatus))) {
        throw new HttpsError("failed-precondition",
          "Payment attempt requires reconciliation.", {reason: "CHECKOUT_RECONCILIATION_REQUIRED"});
      }

      if (
        checkoutEligibilityReason({
          providerRequest,
          mainEvent: booking,
          payment: existing,
          paymentChoice,
        })
      ) {
        throw new HttpsError(
          "failed-precondition",
          "This provider request is not awaiting payment.",
        );
      }

      const currentMainEventStatus =
        parseMainEventStatus(booking.status);

      if (!currentMainEventStatus) {
        throw new HttpsError(
          "failed-precondition",
          "The main-event status is invalid.",
        );
      }

      if (paymentChoice !== "remaining_balance" && !existing) {
        await requireInitialPaymentReservation(transaction, providerRequestId, providerRequest, new Date());
      }

      const amountInCentavos =
        obligation.amountInCentavos;

      const directSplitMetadata =
        buildDirectSplitCheckoutMetadata({
          financialSnapshot:
            providerRequest.financialSnapshot,
          paymentChoice:
            obligation.paymentChoice,
          paymentAmountInCentavos:
            amountInCentavos,
          providerId,
        });

      if (existing) {
        if (existing.reconciliationRequired) {
          throw new HttpsError("failed-precondition", "Payment requires reconciliation.");
        }
        if (existing.status === "processing" && providerRequest.paymentId !== paymentId) {
          throw invalidLinkage();
        }
        if (
          canonicalPaymentLinkageReason({
            paymentId,
            providerRequestId,
            mainEventId: bookingId,
            customerId,
            providerId,
            payment: existing,
            providerRequest,
            mainEvent: booking,
          })
        ) {
          throw new HttpsError(
            "failed-precondition",
            "Existing payment details are invalid.",
          );
        }

        if (existing.status === "processing" && existing.attemptSchemaVersion !== 1) {
          if (
            providerRequest.paymentId !==
              paymentId ||
            validStoredCheckoutReason(
              existing,
            )
          ) {
            throw new HttpsError(
              "failed-precondition",
              "The existing checkout session is invalid.",
            );
          }

          return {
            created: false,
            bookingId,
            providerId,
            amountInCentavos,
            checkoutUrl:
              existing.checkoutUrl as string,
            extraMetadata:
              directSplitMetadata,
          };
        }

        if (existing.attemptSchemaVersion !== 1) {
          throw new HttpsError("failed-precondition",
            "Legacy checkout history requires reconciliation before another dispatch.");
        }
        return {
          created: false,
          bookingId,
          providerId,
          amountInCentavos,
          checkoutUrl: null,
          extraMetadata:
            directSplitMetadata,
        };
      }

      /*
       * P10 timing and cancellation checks are intentionally after
       * existing checkout recovery.
       *
       * A previously created durable checkout remains recoverable.
       * These checks control creation/reservation of a NEW balance
       * checkout only.
       */
      if (paymentChoice === "remaining_balance") {
        const refundPolicyEvidence =
          classifyProviderRequestRefundPolicyEvidence(
            providerRequest,
          );

        if (
          refundPolicyEvidence.status ===
            "invalid"
        ) {
          throw invalidLinkage();
        }

        const activeCancellationRequestId =
          refundPolicyEvidence.status ===
            "policy_backed"
            ? requireRefundEligibilityState(
                providerRequest,
              ).activeCancellationRequestId
            : legacyActiveCancellationRequestId(
                providerRequest,
              );

        if (
          activeCancellationRequestId !== null
        ) {
          throw new HttpsError(
            "failed-precondition",
            "The remaining balance cannot be paid while a cancellation request is active.",
          );
        }

        validateRemainingBalanceTimingSnapshot({
          providerRequest,
          remainingBalanceInCentavos:
            obligation.amountInCentavos,
        });
      }

      const payoutAccountSnapshot =
        await transaction.get(
          db
            .collection(
              "providerPaymentAccounts",
            )
            .doc(
              providerId,
            ),
        );

      const payoutReadinessReason =
        providerPayoutReadinessReason({
          payoutSetupRequired:
            true,

          providerId,

          account:
            payoutAccountSnapshot.exists
              ? payoutAccountSnapshot.data() ??
                {}
              : null,
        });

      if (payoutReadinessReason) {
        throw new HttpsError(
          "failed-precondition",
          "Payment cannot start until the provider's payout setup is ready.",
          {
            reason:
              payoutReadinessReason,
          },
        );
      }

      if (selectingInitialPayment) {
        const selectionTimestamp =
          serverTimestamp();

        const initialSettlementUpdate =
          initialPaymentReservationSettlementUpdate({
            financialSnapshot:
              providerRequest
                .financialSnapshot,

            timestamp:
              selectionTimestamp,
          });

        transaction.update(
          providerRequestReference,
          {
            initialPaymentChoice:
              paymentChoice,

            ...(effectiveCustomInitialAmount !== null
              ? {customInitialAmountInCentavos: effectiveCustomInitialAmount}
              : {}),

            initialPaymentId:
              paymentId,

            /*
             * The current-payment pointer is
             * reserved before gateway dispatch.
             * This blocks the alternate initial
             * choice even during ambiguous calls.
             */
            paymentId,

            initialPaymentSelectedAt:
              selectionTimestamp,
            // Sticky evidence, committed before any durable attempt or gateway call.
            ...(providerRequest.initialPaymentWriteProtocolVersion === 1 ? {
              initialPaymentDispatchReservedAt: providerRequest.initialPaymentDispatchReservedAt ?? selectionTimestamp,
            } : {}),

            /*
             * Settlement identity and financial progress are
             * reserved in the same transaction as the immutable
             * initial payment choice.
             */
            ...initialSettlementUpdate,

            updatedAt:
              selectionTimestamp,
          },
        );
      }

      if (paymentChoice === "remaining_balance") {
        const timestamp = serverTimestamp();
        transaction.update(providerRequestReference, {
          remainingBalancePaymentId: paymentId,
          paymentId,
          paymentStatus: "pending",
          ...providerRequestSettlementUpdateForPaymentOutcome({
            providerRequestId,
            providerRequest: {...providerRequest, remainingBalancePaymentId: paymentId},
            paymentId, paymentStatus: "pending", timestamp,
          }),
          updatedAt: timestamp,
        });
      }

      transaction.create(
        paymentReference,
        {
          paymentId,
          bookingId,
          mainEventId: bookingId,
          providerRequestId,
          customerId,
          providerId,
          amount:
            amountInCentavos /
            100,

          amountInCentavos,

          currency:
            PAYMENT_CURRENCY,

          obligationSchemaVersion:
            obligation.schemaVersion,

          paymentChoice:
            obligation.paymentChoice,

          ...(effectiveCustomInitialAmount !== null &&
            paymentChoice === "minimum"
            ? {customInitialAmountInCentavos: effectiveCustomInitialAmount}
            : {}),

          obligationKey:
            obligation.obligationKey,

          obligationKind:
            obligation.obligationKind,

          paymentType:
            obligation.paymentType,

          gateway: "paymongo",
          status: "pending",
          checkoutCreationStatus:
            "pending",
          attemptSchemaVersion: 1,
          attemptCount: 0,
          currentCheckoutAttemptId: null,
          clientRequestHash:
            requestHash,
          paidAt: null,
          failedAt: null,
          expiredAt: null,
          refundedAt: null,
          checkoutUrl: null,
          paymongoCheckoutId: null,
          paymongoResourceId: null,
          createdAt:
            serverTimestamp(),
          updatedAt:
            serverTimestamp(),
        },
      );

      writeAuditLogInTransaction(
        transaction,
        {
          actorId: customerId,
          actorRole: "customer",
          action: "payment.created",
          targetCollection:
            "payments",
          targetId: paymentId,
          after: {
            status: "pending",
            providerRequestId,

            paymentChoice:
              obligation.paymentChoice,

            obligationKey:
              obligation.obligationKey,

            amountInCentavos,

            currency:
              PAYMENT_CURRENCY,
          },
        },
      );

      return {
        created: true,
        bookingId,
        providerId,
        amountInCentavos,
        checkoutUrl: null,
        extraMetadata: directSplitMetadata,
      };
    },
  );

  if (foundation.checkoutUrl) {
    return {
      paymentId,
      providerRequestId,
      bookingId: foundation.bookingId,
      checkoutUrl:
        foundation.checkoutUrl,
      created: false,
    };
  }

  let checkout:
    Awaited<ReturnType<CheckoutCreator>>;

  try {
    checkout = await createDurableCheckout({
      secretKey: input.secretKey,
      idempotencyKey: paymentId,
      paymentId,
      bookingId:
        foundation.bookingId,
      providerRequestId,
      customerId,
      amountInCentavos:
        foundation.amountInCentavos,
      currency: PAYMENT_CURRENCY,
      description:
        paymentChoice === "full"
          ? "FEASTA Booking Payment"
          : paymentChoice === "remaining_balance"
            ? "FEASTA Remaining Balance"
            : "FEASTA Booking Deposit",
      successUrl: correlatedReturnUrl(input.successUrl, paymentId),
      cancelUrl: correlatedReturnUrl(input.cancelUrl, paymentId),
      ...(foundation.extraMetadata
        ? {extraMetadata: foundation.extraMetadata}
        : {}),
    }, createCheckout);
  } catch (error) {
    if (error instanceof HttpsError && error.code === "failed-precondition") throw error;
    const recoveredCheckoutUrl =
      await recordCheckoutFailure({
        customerId,
        providerRequestId,
        paymentId,
        certainty:
          payMongoFailureCertainty(error),
      });

    if (recoveredCheckoutUrl) {
      return {
        paymentId,
        providerRequestId,
        bookingId:
          foundation.bookingId,
        checkoutUrl:
          recoveredCheckoutUrl,
        created: false,
      };
    }

    throw checkoutUnavailable();
  }

  try {
    const storedCheckoutUrl =
      await persistCheckout({
        customerId,
        providerRequestId,
        paymentId,
        bookingId:
          foundation.bookingId,
        providerId:
          foundation.providerId,
        amountInCentavos:
          foundation.amountInCentavos,
        checkout,
      });

    return {
      paymentId,
      providerRequestId,
      bookingId:
        foundation.bookingId,
      checkoutUrl:
        storedCheckoutUrl,
      created: foundation.created,
    };
  } catch {
    const recoveredCheckoutUrl =
      await recordCheckoutFailure({
        customerId,
        providerRequestId,
        paymentId,
        certainty: "ambiguous",
      });

    if (recoveredCheckoutUrl) {
      return {
        paymentId,
        providerRequestId,
        bookingId:
          foundation.bookingId,
        checkoutUrl:
          recoveredCheckoutUrl,
        created: false,
      };
    }

    throw checkoutUnavailable();
  }
}

function buildDirectSplitCheckoutMetadata(
  input: {
    financialSnapshot: unknown;
    paymentChoice: CustomerPaymentChoice;
    paymentAmountInCentavos: number;
    providerId: string;
  },
): Record<string, string> | undefined {
  if (
    !input.financialSnapshot ||
    typeof input.financialSnapshot !== "object" ||
    Array.isArray(input.financialSnapshot)
  ) {
    return undefined;
  }

  const snapshot =
    input.financialSnapshot as Record<string, unknown>;

  if (
    !isDirectProviderSplitRouting(
      snapshot.settlementRoutingMode,
    )
  ) {
    return undefined;
  }

  const gross = snapshot.grossAmountInCentavos;
  const totalFee = snapshot.platformCommissionTotalInCentavos;

  if (
    typeof gross !== "number" ||
    !Number.isSafeInteger(gross) ||
    gross <= 0 ||
    typeof totalFee !== "number" ||
    !Number.isSafeInteger(totalFee) ||
    totalFee < 0 ||
    totalFee > gross ||
    input.paymentAmountInCentavos > gross
  ) {
    return undefined;
  }

  // Customer-paid FEASTA service fee is front-loaded on the first
  // checkout (minimum or full). Remaining balance carries ₱0 fee.
  let platformFeeShare: number;
  if (
    input.paymentChoice === "full" ||
    input.paymentChoice === "minimum"
  ) {
    platformFeeShare = totalFee;
  } else {
    platformFeeShare = 0;
  }

  if (platformFeeShare > input.paymentAmountInCentavos) {
    return undefined;
  }

  const providerShare = Math.max(
    0,
    input.paymentAmountInCentavos - platformFeeShare,
  );

  return {
    feasta_settlement_routing:
      PAYMENT_SETTLEMENT_ROUTING_DIRECT_SPLIT_V1,
    feasta_provider_id: input.providerId,
    feasta_provider_share_centavos: String(providerShare),
    feasta_platform_fee_centavos: String(platformFeeShare),
  };
}

function validateRemainingBalanceTimingSnapshot(
  input: {
    providerRequest:
      Readonly<Record<string, unknown>>;

    remainingBalanceInCentavos: number;
  },
): void {
  const request =
    input.providerRequest;

  if (request.remainingBalanceTimingSchemaVersion === 2 || request.remainingBalanceTimingSchemaVersion === 3) {
    try { remainingBalanceHardDeadline(request); } catch {
      throw new HttpsError("failed-precondition", "The remaining-balance schedule is invalid.");
    }
    // Early payment is deliberately allowed for the exact frozen v2 deadline.
    return;
  }

  /*
   * P10 is intentionally fail-closed for new canonical balance
   * checkouts. Historical/legacy requests without an immutable
   * timing snapshot require reconciliation rather than silently
   * inventing a deadline from current package data.
   */
  if (
    request.remainingBalanceTimingSchemaVersion !==
      1 ||
    !Number.isSafeInteger(
      request.balanceDueDaysBeforeEvent,
    ) ||
    (request.balanceDueDaysBeforeEvent as number) <
      0 ||
    !Number.isSafeInteger(
      request.remainingBalanceDueSoonWindowDays,
    ) ||
    !Number.isSafeInteger(
      request.remainingBalanceGracePeriodDays,
    )
  ) {
    throw new HttpsError(
      "failed-precondition",
      "The remaining-balance schedule is unavailable or requires reconciliation.",
    );
  }

  const eventDate =
    timestampDate(
      request.eventDate,
    );

  const storedDueAt =
    timestampDate(
      request.remainingBalanceDueAt,
    );

  const storedGraceEndsAt =
    timestampDate(
      request.remainingBalanceGraceEndsAt,
    );

  if (
    !eventDate ||
    !storedDueAt ||
    !storedGraceEndsAt
  ) {
    throw new HttpsError(
      "failed-precondition",
      "The remaining-balance schedule is invalid.",
    );
  }

  const expected =
    remainingBalanceSchedule({
      eventDate,

      balanceDueDaysBeforeEvent:
        request
          .balanceDueDaysBeforeEvent as number,

      /*
       * Timing validation does not determine Customer payment
       * progress. P5's trusted payment set remains authoritative
       * for outstanding money.
       */
      remainingBalanceInCentavos:
        input.remainingBalanceInCentavos,

      settledBalanceInCentavos: 0,

      cancelled: false,

      now: new Date(),

      policy: {
        dueSoonWindowDays:
          request
            .remainingBalanceDueSoonWindowDays as number,

        gracePeriodDays:
          request
            .remainingBalanceGracePeriodDays as number,
      },
    });

  if (
    !expected.dueAt ||
    !expected.graceEndsAt ||
    expected.dueAt.getTime() !==
      storedDueAt.getTime() ||
    expected.graceEndsAt.getTime() !==
      storedGraceEndsAt.getTime()
  ) {
    throw new HttpsError(
      "failed-precondition",
      "The remaining-balance schedule changed and requires reconciliation.",
    );
  }

  /*
   * Early payment is deliberately allowed.
   *
   * due_soon, due, grace_period and overdue are all still payable
   * here. P10-D owns reminder and post-grace cancellation policy.
   */
}

function timestampDate(
  value: unknown,
): Date | null {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }

  const candidate =
    value as {
      toDate?: unknown;
    };

  if (
    typeof candidate.toDate !==
      "function"
  ) {
    return null;
  }

  const result =
    (
      candidate.toDate as
      () => unknown
    )();

  return result instanceof Date &&
    Number.isFinite(result.getTime())
    ? result
    : null;
}

async function persistCheckout(
  input: {
    customerId: string;
    providerRequestId: string;
    paymentId: string;
    bookingId: string;
    providerId: string;
    amountInCentavos: number;
    checkout: {
      id: string;
      checkoutUrl: string;
    };
  },
): Promise<string> {
  const paymentReference = db
    .collection("payments")
    .doc(input.paymentId);

  const requestReference = db
    .collection("providerRequests")
    .doc(input.providerRequestId);

  const bookingReference = db
    .collection("mainEvents")
    .doc(input.bookingId);

  return db.runTransaction(
    async (transaction) => {
      const [
        paymentSnapshot,
        requestSnapshot,
        bookingSnapshot,
        providerSnapshot,
      ] = await transaction.getAll(
        paymentReference,
        requestReference,
        bookingReference,
        db.collection("providers")
          .doc(input.providerId),
      );

      if (
        !paymentSnapshot.exists ||
        !requestSnapshot.exists ||
        !bookingSnapshot.exists ||
        !providerSnapshot.exists
      ) {
        throw new HttpsError(
          "not-found",
          "The payment record is unavailable.",
        );
      }

      const payment =
        paymentSnapshot.data() ?? {};
      const providerRequest =
        requestSnapshot.data() ?? {};
      const booking =
        bookingSnapshot.data() ?? {};
      const provider =
        providerSnapshot.data() ?? {};

      requireSelectedRequestPaymentSafety(providerRequest);
      const choice = parseCustomerPaymentChoice(payment.paymentChoice);
      const persistSnapshotTerms =
        providerRequest.financialSnapshot &&
        typeof providerRequest.financialSnapshot === "object" &&
        !Array.isArray(providerRequest.financialSnapshot)
          ? ((providerRequest.financialSnapshot as Record<string, unknown>)
              .packagePaymentTerms as Record<string, unknown> | undefined)
          : undefined;
      if (choice) {
        enforceInitialPaymentEligibility(providerRequest, choice, {
          viaCustomAmount:
            payment.customInitialAmountInCentavos != null ||
            (choice === "full" &&
              persistSnapshotTerms?.customAmountAllowed === true),
        });
      }
      const payout = await transaction.get(db.collection("providerPaymentAccounts").doc(input.providerId));
      if (providerPayoutReadinessReason({payoutSetupRequired: true, providerId: input.providerId,
        account: payout.exists ? payout.data() ?? {} : null})) throw providerUnavailable();
      const cancellation = classifyProviderRequestRefundPolicyEvidence(providerRequest);
      if (cancellation.status === "invalid" || (cancellation.status === "policy_backed"
        ? requireRefundEligibilityState(providerRequest).activeCancellationRequestId
        : legacyActiveCancellationRequestId(providerRequest)) !== null) throw invalidLinkage();

      if (payment.paymentChoice === "remaining_balance") {
        const paymentSet = await readTrustedProviderRequestPaymentSetInTransaction({
          transaction, providerRequestId: input.providerRequestId, providerRequest,
          mainEventId: input.bookingId, customerId: input.customerId,
          providerId: input.providerId, mainEvent: booking,
          invalid: () => { throw invalidLinkage(); },
        });
        if (paymentSet.mode !== "p5" ||
          paymentSet.currentPaymentId !== input.paymentId ||
          !paymentSet.settlement.settledPaymentIds.includes(
            paymentSet.plan.initialPaymentId ?? "",
          ) ||
          paymentSet.settlement.outstandingAmountInCentavos !== input.amountInCentavos) {
          throw invalidLinkage();
        }
      }

      if (payment.attemptSchemaVersion === 1) {
        if (payment.reconciliationRequired ||
          typeof payment.currentCheckoutAttemptId !== "string") {
          throw new HttpsError("failed-precondition", "Payment requires reconciliation.");
        }
        const attempt = (await transaction.get(paymentReference.collection("checkoutAttempts")
          .doc(payment.currentCheckoutAttemptId))).data();
        if (!attempt || attempt.paymongoCheckoutId !== input.checkout.id ||
          attempt.resolution !== "outstanding") {
          throw new HttpsError("failed-precondition", "Checkout attempt is no longer current.");
        }
      }

      const providerOwnerId =
        stringValue(provider.ownerId);

      if (!providerOwnerId) {
        throw providerUnavailable();
      }

      const providerOwnerSnapshot =
        await transaction.get(
          db.collection("users")
            .doc(providerOwnerId),
        );

      const providerRequestsSnapshot =
        await transaction.get(
          db.collection("providerRequests")
            .where(
              "mainEventId",
              "==",
              input.bookingId,
            ),
        );

      const relationships = requireProviderRequestDocuments({
        mainEventId: input.bookingId, mainEvent: booking, requests: providerRequestsSnapshot.docs,
      });
      requireActiveProviderRequest(relationships, input.providerRequestId);

      if (
        canonicalPaymentLinkageReason({
          paymentId: input.paymentId,
          providerRequestId:
            input.providerRequestId,
          mainEventId: input.bookingId,
          customerId: input.customerId,
          providerId: input.providerId,
          payment,
          providerRequest,
          mainEvent: booking,
        })
      ) {
        throw invalidLinkage();
      }

      if (
        payment.amountInCentavos !==
          input.amountInCentavos ||
        validStoredCheckoutReason({
          paymongoCheckoutId:
            input.checkout.id,
          checkoutUrl:
            input.checkout.checkoutUrl,
        }) ||
        providerOperationalReason(
          input.providerId,
          provider,
          providerOwnerSnapshot.data() ?? {},
        )
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Payment eligibility changed while checkout was created.",
        );
      }

      if (
        checkoutEligibilityReason({
          providerRequest,
          mainEvent: booking,
          payment,
        })
      ) {
        throw new HttpsError(
          "failed-precondition",
          "Payment eligibility changed while checkout was created.",
        );
      }

      if (payment.paymentChoice !== "remaining_balance") {
        await requireInitialPaymentReservation(transaction, input.providerRequestId, providerRequest, new Date());
      }

      if (payment.status === "processing") {
        if (!validStoredCheckoutReason(payment)) {
          return payment.checkoutUrl as string;
        }
      }

      const currentMainEventStatus =
        parseMainEventStatus(
          booking.status,
        );

      if (!currentMainEventStatus) {
        throw new HttpsError(
          "failed-precondition",
          "The main-event status is invalid.",
        );
      }


      const summary =
        payment.paymentChoice === "remaining_balance" ? null : calculateMainEventRequestSummary(
          relationships.activeRequests,
          currentMainEventStatus,
          [{
            providerRequestId:
              input.providerRequestId,
            status: "payment_processing",
          }],
        );

      const timestamp =
        serverTimestamp();

      const persistedPaymentChoice =
        parseCustomerPaymentChoice(
          payment.paymentChoice,
        );

      transaction.update(
        paymentReference,
        {
          status: "processing",
          checkoutCreationStatus:
            "created",
          checkoutCreationUncertainAt:
            null,
          checkoutUrl:
            input.checkout.checkoutUrl,
          paymongoCheckoutId:
            input.checkout.id,
          failedAt: null,
          updatedAt: timestamp,
        },
      );

      const remainingBalanceStatus =
        providerRequest.status === "in_progress" &&
        isFlexibleArrangedBalance(providerRequest)
          ? "in_progress"
          : "confirmed";

      transaction.update(
        requestReference,
        {
          status:
            payment.paymentChoice === "remaining_balance" ? remainingBalanceStatus : "payment_processing",
          paymentStatus:
            "processing",
          paymentId: input.paymentId,
          ...(persistedPaymentChoice
            ? providerRequestSettlementUpdateForPaymentOutcome({
              providerRequestId: input.providerRequestId, providerRequest,
              paymentId: input.paymentId, paymentStatus: "processing", timestamp,
            }) : {}),
          updatedAt: timestamp,
        },
      );

      if (summary) transaction.update(
        bookingReference,
        {
          ...summary,
          updatedAt: timestamp,
        },
      );

      if (payment.status !== "processing") {
        writeAuditLogInTransaction(
          transaction,
          {
            actorId: input.customerId,
            actorRole: "customer",
            action:
              "payment.status_changed",
            targetCollection:
              "payments",
            targetId: input.paymentId,
            before: {
              status: payment.status,
            },
            after: {
              status: "processing",
            },
            metadata: {
              providerRequestId:
                input.providerRequestId,
            },
          },
        );
      }

      return input.checkout.checkoutUrl;
    },
  );
}

async function recordCheckoutFailure(
  input: {
    customerId: string;
    providerRequestId: string;
    paymentId: string;
    certainty: PayMongoFailureCertainty;
  },
): Promise<string | null> {
  const paymentReference = db
    .collection("payments")
    .doc(input.paymentId);

  const requestReference = db
    .collection("providerRequests")
    .doc(input.providerRequestId);

  return db.runTransaction(
    async (transaction) => {
      const [
        paymentSnapshot,
        requestSnapshot,
      ] = await transaction.getAll(
        paymentReference,
        requestReference,
      );

      if (
        !paymentSnapshot.exists ||
        !requestSnapshot.exists
      ) {
        return null;
      }

      const payment =
        paymentSnapshot.data() ?? {};
      const providerRequest =
        requestSnapshot.data() ?? {};

      if (payment.paymentChoice === "remaining_balance") {
        const flexibleBalance = isFlexibleArrangedBalance(providerRequest);
        const evidence = classifyProviderRequestRefundPolicyEvidence(providerRequest);
        if (
          evidence.status === "invalid" ||
          (providerRequest.status !== "confirmed" &&
            !(flexibleBalance && providerRequest.status === "in_progress")) ||
          (evidence.status === "policy_backed"
            ? requireRefundEligibilityState(providerRequest).activeCancellationRequestId
            : legacyActiveCancellationRequestId(providerRequest)) !== null
        ) return null;
        const booking = await transaction.get(db.collection("mainEvents").doc(payment.mainEventId));
        const bookingStatus = booking.data()?.status;
        if (bookingStatus !== "confirmed" && !(flexibleBalance && bookingStatus === "in_progress")) return null;
      }

      if (
        payment.customerId !==
          input.customerId ||
        payment.providerRequestId !==
          input.providerRequestId ||
        providerRequest.customerId !==
          input.customerId ||
        (
          providerRequest.paymentId &&
          providerRequest.paymentId !==
            input.paymentId
        )
      ) {
        return null;
      }

      if (
        payment.status === "processing" &&
        !validStoredCheckoutReason(payment)
      ) {
        return payment.checkoutUrl as string;
      }

      if (
        payment.status === "paid" ||
        payment.status === "refunded"
      ) {
        return null;
      }

      const timestamp =
        serverTimestamp();

      const expectedFailureStatus = payment.paymentChoice === "remaining_balance"
        ? (providerRequest.status === "in_progress" && isFlexibleArrangedBalance(providerRequest)
          ? "in_progress"
          : "confirmed")
        : "waiting_for_down_payment";
      if (
        input.certainty === "not_sent" &&
        payment.status === "pending" &&
        !payment.checkoutUrl &&
        !payment.paymongoCheckoutId &&
        providerRequest.status === expectedFailureStatus
      ) {
        transaction.update(
          paymentReference,
          {
            checkoutCreationStatus:
              "not_sent",
            updatedAt: timestamp,
          },
        );

        writeAuditLogInTransaction(
          transaction,
          {
            actorId: "paymongo",
            actorRole: "system",
            action:
              "payment.checkout_not_sent",
            targetCollection:
              "payments",
            targetId: input.paymentId,
            before: {
              checkoutCreationStatus:
                payment.checkoutCreationStatus ??
                "pending",
            },
            after: {
              checkoutCreationStatus:
                "not_sent",
            },
            reason:
              "checkout_not_sent",
            metadata: {
              providerRequestId:
                input.providerRequestId,
            },
          },
        );

        return null;
      }

      transaction.update(
        paymentReference,
        {
          checkoutCreationStatus:
            "unknown",
          checkoutCreationUncertainAt:
            timestamp,
          updatedAt: timestamp,
        },
      );

      writeAuditLogInTransaction(
        transaction,
        {
          actorId: "paymongo",
          actorRole: "system",
          action:
            "payment.checkout_outcome_unknown",
          targetCollection:
            "payments",
          targetId: input.paymentId,
          reason:
            "checkout_creation_ambiguous",
          metadata: {
            providerRequestId:
              input.providerRequestId,
          },
        },
      );

      return null;
    },
  ).catch(() => null);
}

export function correlatedReturnUrl(base: string, paymentId: string): string {
  const url = new URL(base);
  url.searchParams.set("ref", paymentId);
  url.searchParams.delete("providerRequestId");
  url.searchParams.delete("bookingId");
  return url.toString();
}

export function trustedRedirectUrl(
  name:
    | "PAYMENT_SUCCESS_URL"
    | "PAYMENT_CANCEL_URL",
): string {
  const value =
    process.env[name]?.trim();

  if (!value) {
    throw new HttpsError(
      "failed-precondition",
      `${name} is not configured.`,
    );
  }

  const url = new URL(value);

  if (
    url.username || url.password ||
    !(url.origin === "https://feasta-web.vercel.app" ||
      (process.env.FUNCTIONS_EMULATOR === "true" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) &&
        ["http:", "https:"].includes(url.protocol)))
  ) {
    throw new HttpsError(
      "failed-precondition",
      `${name} must use the trusted FEASTA origin.`,
    );
  }

  return url.toString();
}

function stringValue(
  value: unknown,
): string {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function invalidLinkage(): HttpsError {
  return new HttpsError(
    "failed-precondition",
    "The provider-request linkage is invalid.",
  );
}

function providerUnavailable(): HttpsError {
  return new HttpsError(
    "failed-precondition",
    "The provider is unavailable.",
  );
}

function checkoutUnavailable(): HttpsError {
  return new HttpsError(
    "unavailable",
    "Payment checkout could not be " +
      "created. Please try again.",
  );
}

function rejectUnknownFields(
  input: Record<string, unknown>,
  allowedFields: readonly string[],
): void {
  const allowed = new Set(allowedFields);

  if (
    Object.keys(input).some(
      (field) => !allowed.has(field),
    )
  ) {
    throw new HttpsError(
      "invalid-argument",
      "The payment request contains unsupported fields.",
    );
  }
}

function requireSelectedRequestPaymentSafety(request: Readonly<Record<string, unknown>>): void {
  if ((request.initialPaymentReview != null && ["accepted", "waiting_for_down_payment", "payment_processing"].includes(String(request.status))) ||
    request.reconciliationRequired === true || request.lifecycleReconciliationRequired === true ||
    request.approvedCancellationRequestId != null || request.refundExecutionLock != null) {
    throw new HttpsError("failed-precondition", "The selected request requires cancellation or payment reconciliation.");
  }
}
