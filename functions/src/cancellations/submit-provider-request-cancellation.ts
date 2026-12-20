import {createHash} from "node:crypto";
import {assertNewCancellationBeforeEnd} from "./cancellation-deadline.js";
import {Timestamp} from "firebase-admin/firestore";
import {HttpsError, onCall} from "firebase-functions/v2/https";

import {
  calculateCancellationRefund,
  calculateCancellationRefundForPaymentSet,
} from "../refunds/refund-accounting-domain.js";
import {
  approveCancellation,
} from "../refunds/refund-execution.js";
import {
  cancellationPaymentSetState,
  cancellationPaymentState,
} from "./cancellation-payment-state.js";

import {
  classifyProviderRequestRefundPolicyEvidence,
  requireRefundEligibilityState,
} from "../bookings/booking-refund-policy.js";
import {
  assertCancellationSubmissionAllowed,
  assertEligibilityLifecycleInvariant,
  cancellationError,
  cancellationInitialStatus,
  cancellationRequestIdForAttempt,
  legacyActiveCancellationRequestId,
  parseProviderRequestCancellationStatus,
  parseRefundEligibilityStage,
  policyEvidenceInvalid,
  PROVIDER_REQUEST_CANCELLATION_SCHEMA_VERSION,
  REFUND_CANCELLATION_ERROR_REASONS,
  type CancellationPolicyEvidenceStatus,
  type FrozenRefundEligibility,
  type ProviderRequestCancellationStatus,
} from "./refund-cancellation-domain.js";
import {
  canonicalRequestLinkageReason,
} from "../payments/payment-lifecycle.js";
import {
  readTrustedProviderRequestPaymentSetInTransaction,
} from "../payments/provider-request-payment-reader.js";
import {listActiveAdminUserIds} from "../shared/admin-recipients.js";
import {writeAuditLogInTransaction} from "../shared/audit.js";
import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {
  USER_ROLES,
  parseProviderRequestStatus,
} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {
  createIdempotencyKey,
  executeIdempotently,
} from "../shared/idempotency.js";
import {
  createNotificationInTransaction,
  createNotificationWithIdInTransaction,
} from "../shared/notifications.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {logSecurityEvent} from "../shared/security-events.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {requireObject, requireString} from "../shared/validation.js";
import {
  assertCustomerCancellationEnabled,
  CANCELLATION_REFUND_ROLLOUT_DOCUMENT_ID,
  parseCancellationRefundRollout,
} from "./cancellation-rollout.js";

const AUTOMATIC_CANCELLATION_SYSTEM_ACTOR_ID =
  "feasta-system";

const INPUT_FIELDS = new Set([
  "providerRequestId",
  "reason",
  "idempotencyKey",
  "acknowledged",
]);

type CancellationResult = {
  cancellationRequestId: string;
  providerRequestId: string;
  status: ProviderRequestCancellationStatus;
  policyEvidenceStatus: CancellationPolicyEvidenceStatus;
  frozenEligibility: {
    stage: string;
    stageSequence: number;
  } | null;
  manualReviewRequired: boolean;
  created: boolean;
};

export const submitProviderRequestCancellation = onCall(
  {
    ...appCheckCallableOptions,
    maxInstances: 20,
    timeoutSeconds: 30,
  },
  async (request): Promise<CancellationResult> => {
    const actor = requireAuth(request);
    await requireRole(actor.uid, [USER_ROLES.customer]);
    await enforceCallableRateLimit(request, {
      scope: "providerRequestCancellation.submit",
      limit: 10,
      windowSeconds: 10 * 60,
    });

    const input = exactInput(request.data);
    if (input.acknowledged !== true) {
      throw new HttpsError("invalid-argument",
        "Acknowledge the accepted booking refund policy before submitting.");
    }
    const providerRequestId = requireString(
      input.providerRequestId,
      "providerRequestId",
      {minLength: 8, maxLength: 160},
    );
    const reason = requireString(input.reason, "reason", {
      minLength: 5,
      maxLength: 1_000,
    });
    const clientKey = requireString(
      input.idempotencyKey,
      "idempotencyKey",
      {minLength: 8, maxLength: 200},
    );
    const operation = "providerRequestCancellation.submit";
    const operationKey = createIdempotencyKey({
      operation,
      actorId: actor.uid,
      clientKey,
      payload: {providerRequestId},
    });
    const execution = await executeIdempotently<CancellationResult>({
      key: operationKey,
      operation,
      actorId: actor.uid,
      handler: async () => {
        const submitted = await submitCancellation({
          actorUid: actor.uid,
          providerRequestId,
          reason,
          operationKey,
        });

        if (
          submitted.status !== "submitted" ||
          submitted.policyEvidenceStatus !== "policy_backed"
        ) {
          return submitted;
        }

        const automaticApproval =
          await approveCancellation({
            cancellationRequestId:
              submitted.cancellationRequestId,
            actorId:
              AUTOMATIC_CANCELLATION_SYSTEM_ACTOR_ID,
            actorRole:
              "system",
            approvalMode:
              "automatic_unpaid",
          });

        if (!automaticApproval) {
          return submitted;
        }

        return {
          ...submitted,
          status:
            automaticApproval.cancellationStatus,
          manualReviewRequired:
            false,
        };
      },
    });
    // The shared idempotency key is actor-scoped. Never replay another service's result.
    if (execution.result.providerRequestId !== providerRequestId) {
      throw cancellationNotAllowed();
    }

    logSecurityEvent({
      action: "provider_request_cancellation_submission",
      outcome: "succeeded",
      actorUid: actor.uid,
      targetId: providerRequestId,
      metadata: {
        cancellationRequestId: execution.result.cancellationRequestId,
        status: execution.result.status,
        created: execution.result.created,
        replayed: execution.replayed,
      },
    });

    return execution.result;
  },
);

async function submitCancellation(input: {
  actorUid: string;
  providerRequestId: string;
  reason: string;
  operationKey: string;
}): Promise<CancellationResult> {
  const requestReference = db.collection("providerRequests")
    .doc(input.providerRequestId);
  const initial = await requestReference.get();

  if (!initial.exists) {
    throw new HttpsError("not-found", "The provider request was not found.");
  }

  const initialData = initial.data() ?? {};
  const mainEventId = stringValue(initialData.mainEventId);
  const providerId = stringValue(initialData.providerId);

  if (!mainEventId || !providerId) {
    throw cancellationNotAllowed();
  }

  const mainEventReference = db.collection("mainEvents").doc(mainEventId);
  const providerReference = db.collection("providers").doc(providerId);


  const rolloutReference = db.collection("appSettings")
    .doc(CANCELLATION_REFUND_ROLLOUT_DOCUMENT_ID);
  const cancellationRequestId =
    cancellationRequestIdForAttempt({
      providerRequestId: input.providerRequestId,
      customerId: input.actorUid,
      operationKey: input.operationKey,
    });
  const cancellationReference = db
    .collection("providerRequestCancellationRequests")
    .doc(cancellationRequestId);
  const adminIds = await listActiveAdminUserIds();

  return db.runTransaction(async (transaction) => {
    const [
      requestSnapshot,
      mainEventSnapshot,
      providerSnapshot,
      cancellationSnapshot,
      rolloutSnapshot,
    ] = await transaction.getAll(
      requestReference,
      mainEventReference,
      providerReference,
      cancellationReference,
      rolloutReference,
    );

    assertCustomerCancellationEnabled(parseCancellationRefundRollout({
      exists: rolloutSnapshot.exists,
      data: rolloutSnapshot.data(),
    }));

    if (!requestSnapshot.exists || !mainEventSnapshot.exists) {
      throw cancellationNotAllowed();
    }

    const providerRequest = requestSnapshot.data() ?? {};
    const mainEvent = mainEventSnapshot.data() ?? {};

    if (
      stringValue(providerRequest.mainEventId) !== mainEventId ||
      stringValue(providerRequest.providerId) !== providerId ||
      canonicalRequestLinkageReason({
        providerRequestId: input.providerRequestId,
        mainEventId,
        customerId: input.actorUid,
        providerId,
        providerRequest,
        mainEvent,
      })
    ) {
      throw cancellationError(
        "permission-denied",
        REFUND_CANCELLATION_ERROR_REASONS.cancellationNotAllowed,
        "You cannot cancel this provider request.",
      );
    }

    if (!providerSnapshot.exists) {
      throw cancellationNotAllowed();
    }

    const providerOwnerId = stringValue(providerSnapshot.data()?.ownerId);

    if (!providerOwnerId) {
      throw cancellationNotAllowed();
    }

    const providerRequestStatus = parseProviderRequestStatus(
      providerRequest.status,
    );

    if (!providerRequestStatus) {
      throw cancellationNotAllowed();
    }

    if (cancellationSnapshot.exists) {
      const existing = cancellationSnapshot.data() ?? {};

      if (
        existing.customerId !== input.actorUid ||
        existing.providerRequestId !== input.providerRequestId ||
        existing.mainEventId !== mainEventId
      ) {
        throw cancellationNotAllowed();
      }

      if (existing.submissionOperationKey === input.operationKey) {
        return resultFromStoredCancellation(
          cancellationRequestId,
          existing,
          false,
        );
      }
      throw cancellationNotAllowed();
    }

    assertNewCancellationBeforeEnd(providerRequest, mainEvent);
    assertCancellationSubmissionAllowed(
      providerRequestStatus,
    );

    const classification =
      classifyProviderRequestRefundPolicyEvidence(providerRequest);

    if (classification.status === "invalid") {
      throw policyEvidenceInvalid();
    }

    const policyEvidenceStatus: CancellationPolicyEvidenceStatus =
      classification.status;
    let eligibilityState = null;

    if (policyEvidenceStatus === "policy_backed") {
      eligibilityState = requireRefundEligibilityState(providerRequest);
      assertEligibilityLifecycleInvariant({
        providerRequestStatus,
        state: eligibilityState,
        timingSchemaVersion: providerRequest.remainingBalanceTimingSchemaVersion,
      });
    }

    const activeCancellationRequestId = eligibilityState
      ? eligibilityState.activeCancellationRequestId
      : legacyActiveCancellationRequestId(providerRequest);

    if (activeCancellationRequestId !== null) {
      throw cancellationError(
        "failed-precondition",
        REFUND_CANCELLATION_ERROR_REASONS.cancellationAlreadyActive,
        "A cancellation request is already active.",
        {cancellationRequestId: activeCancellationRequestId},
      );
    }

    const paymentSet =
      await readTrustedProviderRequestPaymentSetInTransaction({
        transaction,
        providerRequestId:
          input.providerRequestId,
        providerRequest,
        mainEventId,
        customerId:
          input.actorUid,
        providerId,
        mainEvent,
        invalid: (): never => {
          throw cancellationNotAllowed();
        },
      });

    const payment =
      paymentSet.currentPayment;

    const paymentState =
      paymentSet.mode === "p5"
        ? cancellationPaymentSetState(
            providerRequest,
            paymentSet.settlement,
            paymentSet.payments,
          )
        : cancellationPaymentState(
            providerRequest,
            payment,
          );
    if (paymentState === "refund_ineligible") throw cancellationNotAllowed();
    const paymentResolutionPending = paymentState === "awaiting_payment_resolution";
    // Recompute from accepted evidence inside this transaction, never the preview.
    if (eligibilityState && !paymentResolutionPending) {
      const cancellationEvidence = {
        policyEvidenceStatus,

        frozenEligibility: {
          stage:
            eligibilityState.currentStage,

          stageSequence:
            eligibilityState.stageSequence,

          frozenAt:
            Timestamp.now(),
        },
      };

      if (paymentSet.mode === "p5") {
        calculateCancellationRefundForPaymentSet({
          providerRequest,
          cancellationRequest:
            cancellationEvidence,
          settlement:
            paymentSet.settlement,
          payments:
            paymentSet.payments,
        });
      }
      else {
        calculateCancellationRefund({
          providerRequest,
          cancellationRequest:
            cancellationEvidence,
          payment,
        });
      }
    }

    const status = cancellationInitialStatus({
      policyEvidenceStatus,
      paymentResolutionPending,
    });
    const timestamp = serverTimestamp();
    const frozenEligibility: FrozenRefundEligibility<
      ReturnType<typeof serverTimestamp>
    > | null = eligibilityState
      ? {
          stage: eligibilityState.currentStage,
          stageSequence: eligibilityState.stageSequence,
          frozenAt: timestamp,
        }
      : null;

    // Recheck after asynchronous reads; transaction retries also use a fresh server clock.
    assertNewCancellationBeforeEnd(providerRequest, mainEvent);
    transaction.create(cancellationReference, {
      schemaVersion: PROVIDER_REQUEST_CANCELLATION_SCHEMA_VERSION,
      mainEventId,
      providerRequestId: input.providerRequestId,
      customerId: input.actorUid,
      providerId,
      status,
      reason: input.reason,
      acknowledgement: {
        acknowledgedAt: timestamp,
        policyKey: policyEvidenceStatus === "policy_backed"
          ? (providerRequest.refundPolicyAgreement as Record<string, unknown>).policyKey
          : null,
      },
      policyEvidenceStatus,
      frozenEligibility,
      submittedAt: timestamp,
      updatedAt: timestamp,
      decision: null,
      refundCalculation: null,
      refundOperationId: null,
      refundOperationIds: [],
      submissionOperationKey: input.operationKey,
    });

    if (eligibilityState) {
      transaction.update(requestReference, {
        latestCancellationRequestId: cancellationRequestId,
        refundEligibilityState: {
          ...eligibilityState,
          activeCancellationRequestId: cancellationRequestId,
        },
        updatedAt: timestamp,
      });
    } else {
      transaction.update(requestReference, {
        activeCancellationRequestId: cancellationRequestId,
        latestCancellationRequestId: cancellationRequestId,
        updatedAt: timestamp,
      });
    }

    transaction.create(
      mainEventReference.collection("timeline").doc(),
      {
        type: "cancellation_requested",
        status: mainEvent.status,
        title: "Provider Cancellation Requested",
        description: "The Customer submitted a cancellation request for one Provider service.",
        providerRequestId: input.providerRequestId,
        providerId,
        cancellationRequestId,
        createdBy: input.actorUid,
        createdByRole: "customer",
        createdAt: timestamp,
      },
    );
    createNotificationInTransaction(transaction, {
      userId: providerOwnerId,
      title: "Cancellation Request Submitted",
      message: "A Customer requested cancellation of one Provider service.",
      type: "booking",
      relatedId: input.providerRequestId,
      relatedCollection: "providerRequests",
      metadata: {cancellationRequestId, cancellationStatus: status},
    });
    if (status === "under_review" || status === "awaiting_payment_resolution") {
      createNotificationInTransaction(transaction, {
        userId: input.actorUid,
        title: "Cancellation Request Received",
        message:
          "Your cancellation request has been submitted for review. We will notify you once a decision and any refund are processed.",
        type: "booking",
        relatedId: mainEventId,
        relatedCollection: "mainEvents",
        metadata: {
          cancellationRequestId,
          providerRequestId: input.providerRequestId,
          cancellationStatus: status,
        },
      });
    }
    for (const adminId of adminIds) {
      createNotificationWithIdInTransaction(
        transaction,
        customerCancellationAdminNotificationId(
          cancellationRequestId,
          adminId,
        ),
        {
          userId: adminId,
          title: "Customer cancellation request",
          message:
            "A customer requested cancellation of a provider booking.",
          type: "customer_cancellation_requested",
          relatedId: input.providerRequestId,
          relatedCollection: "providerRequests",
          metadata: {
            cancellationRequestId,
            providerRequestId: input.providerRequestId,
            providerId,
            mainEventId,
            cancellationStatus: status,
          },
        },
      );
    }
    writeAuditLogInTransaction(transaction, {
      actorId: input.actorUid,
      actorRole: "customer",
      action: "cancellation_request.submitted",
      targetCollection: "providerRequestCancellationRequests",
      targetId: cancellationRequestId,
      after: {status, policyEvidenceStatus},
      metadata: {
        mainEventId,
        providerRequestId: input.providerRequestId,
        providerId,
        frozenStage: eligibilityState?.currentStage ?? null,
        frozenStageSequence: eligibilityState?.stageSequence ?? null,
      },
    });

    return cancellationResult({
      cancellationRequestId,
      providerRequestId: input.providerRequestId,
      status,
      policyEvidenceStatus,
      eligibilityState,
      created: true,
    });
  });
}

function exactInput(value: unknown): Record<string, unknown> {
  const input = requireObject(value);

  if (
    Object.keys(input).length !== INPUT_FIELDS.size ||
    Object.keys(input).some((field) => !INPUT_FIELDS.has(field)) ||
    [...INPUT_FIELDS].some((field) => !Object.hasOwn(input, field))
  ) {
    throw new HttpsError("invalid-argument", "Cancellation request is invalid.");
  }

  return input;
}

function cancellationResult(input: {
  cancellationRequestId: string;
  providerRequestId: string;
  status: ProviderRequestCancellationStatus;
  policyEvidenceStatus: CancellationPolicyEvidenceStatus;
  eligibilityState: {
    currentStage: string;
    stageSequence: number;
  } | null;
  created: boolean;
}): CancellationResult {
  return {
    cancellationRequestId: input.cancellationRequestId,
    providerRequestId: input.providerRequestId,
    status: input.status,
    policyEvidenceStatus: input.policyEvidenceStatus,
    frozenEligibility: input.eligibilityState
      ? {
          stage: input.eligibilityState.currentStage,
          stageSequence: input.eligibilityState.stageSequence,
        }
      : null,
    manualReviewRequired: input.status === "under_review",
    created: input.created,
  };
}

function resultFromStoredCancellation(
  cancellationRequestId: string,
  data: Record<string, unknown>,
  created: boolean,
): CancellationResult {
  const status = parseProviderRequestCancellationStatus(data.status);
  const policyEvidenceStatus = data.policyEvidenceStatus;

  if (
    policyEvidenceStatus !== "policy_backed" &&
    policyEvidenceStatus !== "legacy"
  ) {
    throw cancellationNotAllowed();
  }

  const frozen = storedFrozenEligibility(
    data.frozenEligibility,
    policyEvidenceStatus,
  );

  return cancellationResult({
    cancellationRequestId,
    providerRequestId: stringValue(data.providerRequestId),
    status,
    policyEvidenceStatus,
    eligibilityState: frozen,
    created,
  });
}

function storedFrozenEligibility(
  value: unknown,
  policyEvidenceStatus: CancellationPolicyEvidenceStatus,
): {currentStage: string; stageSequence: number} | null {
  if (policyEvidenceStatus === "legacy") {
    if (value !== null) {
      throw cancellationNotAllowed();
    }
    return null;
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw cancellationNotAllowed();
  }

  const frozen = value as Record<string, unknown>;
  const currentStage = parseRefundEligibilityStage(frozen.stage);
  const stageSequence = frozen.stageSequence;

  if (
    !Number.isSafeInteger(stageSequence) ||
    (stageSequence as number) < 0
  ) {
    throw cancellationNotAllowed();
  }

  return {
    currentStage,
    stageSequence: stageSequence as number,
  };
}

function customerCancellationAdminNotificationId(
  cancellationRequestId: string,
  adminId: string,
): string {
  const digest = createHash("sha256")
    .update(`customer_cancellation_requested:${cancellationRequestId}:${adminId}`)
    .digest("hex")
    .slice(0, 40);
  return `notif_${digest}`;
}

function cancellationNotAllowed(): HttpsError {
  return cancellationError(
    "failed-precondition",
    REFUND_CANCELLATION_ERROR_REASONS.cancellationNotAllowed,
    "This provider request cannot enter cancellation.",
  );
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
