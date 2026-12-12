import type {
  Transaction,
} from "firebase-admin/firestore";
import {
  HttpsError,
} from "firebase-functions/v2/https";

import {
  db,
} from "../shared/firestore.js";
import {
  serverTimestamp,
} from "../shared/timestamps.js";

import {
  assertProviderSettlementTransportReady,
} from "./provider-settlement-capability.js";

import {
  buildProviderSettlementPlan,
  payoutAttemptIdForSettlement,
  releaseProviderSettlementAvailability,
  reserveProviderSettlementPayout,
  settlementIdForEarning,
} from "./provider-settlement-domain.js";
import {
  isDirectProviderSplitRouting,
} from "../payments/platform-commission-policy.js";
import {
  parseDirectRemainingBalanceSettlement,
} from "../payments/payment-settlement.js";
import {
  parseStoredCustomInitialAmountInCentavos,
} from "../payments/payment-obligation.js";

type UnknownRecord =
  Readonly<Record<string, unknown>>;

/*
 * Canonical P5 requests must be fully Customer-settled before
 * service fulfillment begins.
 *
 * Historical requests without canonical settlement evidence retain
 * their existing lifecycle behavior.
 */
export function assertProviderRequestFullySettledForServiceStart(
  providerRequest: UnknownRecord,
): void {
  const hasSettlement = ["settlementSchemaVersion", "settlementStatus",
    "grossSettledAmountInCentavos", "outstandingAmountInCentavos"]
    .some((field) => providerRequest[field] != null);
  if (!hasSettlement) return;
  if (providerRequest.settlementSchemaVersion !== 1) {
    throw settlementPrecondition("The booking must be fully settled before starting service.");
  }

  fullySettledPaymentIds(
    providerRequest,
  );
  if (providerRequest.settlementStatus !== "fully_settled") {
    throw settlementPrecondition("The booking must be fully settled before starting service.");
  }
}

/*
 * Completion releases all of this Provider request's canonical
 * earnings from pending -> available.
 *
 * This is still NOT a Provider payout.
 */
export async function releaseProviderRequestEarningsForSettlementInTransaction(
  input: {
    transaction: Transaction;

    providerRequestId: string;
    providerRequest: UnknownRecord;

    mainEventId: string;
    providerId: string;
    customerId: string;

    timestamp: unknown;
  },
): Promise<{
  releasedEarningCount: number;
  companyAdvanceSettledInFull: boolean;
}> {
  if (
    input.providerRequest
      .settlementSchemaVersion !==
        1
  ) {
    /*
     * Legacy request.
     *
     * Do not invent P10 settlement history for records that
     * predate the canonical P5 settlement projection.
     */
    return {
      releasedEarningCount: 0,
      companyAdvanceSettledInFull: false,
    };
  }

  const paymentIds =
    fullySettledPaymentIds(
      input.providerRequest,
    );

  const records: Array<{
    paymentId: string;

    earningReference:
      FirebaseFirestore.DocumentReference;

    earning:
      Record<string, unknown>;

    settlementReference:
      FirebaseFirestore.DocumentReference;

    settlement:
      Record<string, unknown> | null;
  }> = [];

  /*
   * All Firestore reads happen before any writes.
   */
  for (const paymentId of paymentIds) {
    const earningReference =
      db
        .collection("providerEarnings")
        .doc(paymentId);

    const settlementReference =
      db
        .collection("providerSettlements")
        .doc(
          settlementIdForEarning(
            paymentId,
          ),
        );

    const [
      earningSnapshot,
      settlementSnapshot,
    ] = await Promise.all([
      input.transaction.get(
        earningReference,
      ),

      input.transaction.get(
        settlementReference,
      ),
    ]);

    if (!earningSnapshot.exists) {
      throw settlementPrecondition(
        "Provider earning records are incomplete.",
      );
    }

    const earning =
      earningSnapshot.data() ?? {};

    if (
      earning.earningId !== paymentId ||
      earning.paymentId !== paymentId ||
      earning.providerRequestId !==
        input.providerRequestId ||
      earning.mainEventId !==
        input.mainEventId ||
      earning.providerId !==
        input.providerId ||
      earning.customerId !==
        input.customerId
    ) {
      throw settlementPrecondition(
        "Provider earning linkage is invalid.",
      );
    }

    records.push({
      paymentId,

      earningReference,

      earning,

      settlementReference,

      settlement:
        settlementSnapshot.exists
          ? settlementSnapshot.data() ?? {}
          : null,
    });
  }

  const verifiedAdvance = await loadVerifiedCompanyAdvanceForCompletion({
    transaction: input.transaction,
    providerRequestId: input.providerRequestId,
    providerRequest: input.providerRequest,
    providerId: input.providerId,
    records,
  });

  const companyAdvanceSettledInFull =
    verifiedAdvance?.status === "repaid" &&
    verifiedAdvance.coversAllRecords;

  let releasedEarningCount = 0;

  for (const record of records) {
    if (
      isDirectProviderSplitRouting(
        record.earning.settlementRoutingMode,
      )
    ) {
      /*
       * Direct-to-provider split earnings already settled directly on
       * payment.paid. Completion verifies integrity without re-releasing
       * into an escrow availability bucket.
       */
      if (
        (record.earning.status !== "paid" &&
          record.earning.status !== "reversed") ||
        record.earning.pendingAmountInCentavos !== 0 ||
        record.earning.availableAmountInCentavos !== 0
      ) {
        throw settlementPrecondition(
          "Direct-split provider earning requires reconciliation.",
        );
      }

      if (!record.settlement) {
        const backfill =
          buildProviderSettlementPlan({
            earningId: record.paymentId,
            earning: record.earning,
            timestamp: input.timestamp,
          });

        if (backfill.settlementRecord.reconciliationRequired) {
          throw settlementPrecondition(
            "Direct-split provider settlement requires reconciliation.",
          );
        }

        input.transaction.create(
          record.settlementReference,
          backfill.settlementRecord,
        );
      } else if (
        record.settlement.reconciliationRequired === true ||
        (record.settlement.status !== "paid" &&
          record.settlement.status !== "cancelled")
      ) {
        throw settlementPrecondition(
          "Direct-split provider settlement requires reconciliation.",
        );
      }

      continue;
    }

    if (
      verifiedAdvance &&
      record.earning.companyAdvanceId === verifiedAdvance.advanceId &&
      record.earning.companyAdvanceAvailabilityReleasedAt != null
    ) {
      reconcileCompanyAdvanceReleasedEarningInTransaction({
        transaction: input.transaction,
        record,
        advance: verifiedAdvance,
        timestamp: input.timestamp,
      });

      continue;
    }

    let settlement =
      record.settlement;

    let creatingSettlement = false;

    if (!settlement) {
      const backfill =
        buildProviderSettlementPlan({
          earningId:
            record.paymentId,

          earning:
            record.earning,

          timestamp:
            input.timestamp,
        });

      settlement =
        backfill.settlementRecord;

      creatingSettlement = true;
    }

    let release;

    try {
      release =
        releaseProviderSettlementAvailability({
          settlement,

          earning:
            record.earning,

          timestamp:
            input.timestamp,
        });
    } catch {
      throw settlementPrecondition(
        "Provider settlement cannot be released.",
      );
    }

    input.transaction.update(
      record.earningReference,
      release.earningUpdate,
    );

    if (creatingSettlement) {
      input.transaction.create(
        record.settlementReference,
        {
          ...settlement,
          ...release.settlementUpdate,
        },
      );
    } else {
      input.transaction.update(
        record.settlementReference,
        release.settlementUpdate,
      );
    }

    releasedEarningCount += 1;
  }

  return {
    releasedEarningCount,
    companyAdvanceSettledInFull,
  };
}

type CompletionSettlementRecord = {
  paymentId: string;
  earningReference: FirebaseFirestore.DocumentReference;
  earning: Record<string, unknown>;
  settlementReference: FirebaseFirestore.DocumentReference;
  settlement: Record<string, unknown> | null;
};

type VerifiedCompanyAdvanceCompletionContext = {
  advanceId: string;
  advancePayoutId: string;
  status: "repaid" | "outstanding";
  amountInCentavos: number;
  issuedAt: unknown;
  coversAllRecords: boolean;
};

async function loadVerifiedCompanyAdvanceForCompletion(input: {
  transaction: Transaction;
  providerRequestId: string;
  providerRequest: UnknownRecord;
  providerId: string;
  records: readonly CompletionSettlementRecord[];
}): Promise<VerifiedCompanyAdvanceCompletionContext | null> {
  const rawAdvanceId =
    typeof input.providerRequest.companyAdvanceId === "string"
      ? input.providerRequest.companyAdvanceId.trim()
      : "";

  if (
    input.providerRequest.companyAdvanceRequestStatus !== "approved" ||
    !rawAdvanceId
  ) {
    return null;
  }

  const advanceReleasedRecords = input.records.filter(
    (record) =>
      record.earning.companyAdvanceId === rawAdvanceId &&
      record.earning.companyAdvanceAvailabilityReleasedAt != null,
  );

  if (advanceReleasedRecords.length === 0) {
    return null;
  }

  const advanceSnapshot = await input.transaction.get(
    db.collection("companyProviderAdvances").doc(rawAdvanceId),
  );

  if (!advanceSnapshot.exists) {
    throw settlementPrecondition(
      "Company advance record is missing for completion.",
    );
  }

  const advance = advanceSnapshot.data() ?? {};
  const advanceStatus = advance.status;
  const advancePayoutId =
    typeof advance.advancePayoutId === "string"
      ? advance.advancePayoutId.trim()
      : "";

  if (
    advance.advanceId !== rawAdvanceId ||
    advance.providerRequestId !== input.providerRequestId ||
    advance.providerId !== input.providerId ||
    advance.currency !== "PHP" ||
    (advanceStatus !== "repaid" && advanceStatus !== "outstanding") ||
    !advancePayoutId
  ) {
    throw settlementPrecondition(
      "Company advance linkage is invalid for completion.",
    );
  }

  const amountInCentavos = nonNegativeMoney(advance.amountInCentavos);
  if (amountInCentavos <= 0) {
    throw settlementPrecondition(
      "Company advance amount is invalid for completion.",
    );
  }

  if (advanceStatus === "repaid") {
    const repaidAmount = nonNegativeMoney(advance.repaidAmountInCentavos);
    const outstandingAmount = nonNegativeMoney(
      advance.outstandingAmountInCentavos,
    );
    if (outstandingAmount !== 0 || repaidAmount !== amountInCentavos) {
      throw settlementPrecondition(
        "Repaid company advance balances do not reconcile.",
      );
    }
  }

  const payoutSnapshot = await input.transaction.get(
    db.collection("companyAdvancePayouts").doc(advancePayoutId),
  );

  if (!payoutSnapshot.exists) {
    throw settlementPrecondition(
      "Company advance payout evidence is missing for completion.",
    );
  }

  const payout = payoutSnapshot.data() ?? {};
  if (
    payout.advancePayoutId !== advancePayoutId ||
    payout.advanceId !== rawAdvanceId ||
    payout.providerRequestId !== input.providerRequestId ||
    payout.providerId !== input.providerId ||
    payout.status !== "succeeded" ||
    payout.amountInCentavos !== amountInCentavos
  ) {
    throw settlementPrecondition(
      "Company advance payout evidence does not reconcile.",
    );
  }

  let advanceReleasedNetTotal = 0;
  for (const record of advanceReleasedRecords) {
    const earningAmount = nonNegativeMoney(
      record.earning.earningAmountInCentavos,
    );
    const reversed = nonNegativeMoney(record.earning.reversedAmountInCentavos);
    const pending = nonNegativeMoney(record.earning.pendingAmountInCentavos);
    const available = nonNegativeMoney(
      record.earning.availableAmountInCentavos,
    );
    const paid = nonNegativeMoney(record.earning.paidAmountInCentavos);
    const netEarning = earningAmount - reversed;

    if (
      netEarning < 0 ||
      pending !== 0 ||
      available + paid !== netEarning
    ) {
      throw settlementPrecondition(
        "Company advance provider earning buckets require reconciliation.",
      );
    }

    advanceReleasedNetTotal += netEarning;
  }

  const coversAllRecords =
    advanceReleasedRecords.length === input.records.length;

  if (
    advanceStatus === "repaid" &&
    (!coversAllRecords || advanceReleasedNetTotal !== amountInCentavos)
  ) {
    throw settlementPrecondition(
      "Repaid company advance does not match booking provider earnings.",
    );
  }

  return {
    advanceId: rawAdvanceId,
    advancePayoutId,
    status: advanceStatus,
    amountInCentavos,
    issuedAt: advance.issuedAt ?? null,
    coversAllRecords,
  };
}

function reconcileCompanyAdvanceReleasedEarningInTransaction(input: {
  transaction: Transaction;
  record: CompletionSettlementRecord;
  advance: VerifiedCompanyAdvanceCompletionContext;
  timestamp: unknown;
}): void {
  const {record, advance} = input;
  const earningAmount = nonNegativeMoney(
    record.earning.earningAmountInCentavos,
  );
  const reversed = nonNegativeMoney(record.earning.reversedAmountInCentavos);
  const pending = nonNegativeMoney(record.earning.pendingAmountInCentavos);
  const available = nonNegativeMoney(record.earning.availableAmountInCentavos);
  const paid = nonNegativeMoney(record.earning.paidAmountInCentavos);
  const netEarning = earningAmount - reversed;

  if (pending !== 0 || netEarning < 0 || available + paid !== netEarning) {
    throw settlementPrecondition(
      "Company advance provider earning requires reconciliation.",
    );
  }

  if (advance.status === "repaid") {
    /*
     * Legacy company advance already paid the provider's full net share out of
     * company float and marked the advance repaid. Close the earning and
     * settlement as paid without exposing a duplicate withdrawal or payout.
     */
    const paidAt = advance.issuedAt ?? input.timestamp;
    const expectedEarningStatus = netEarning === 0 ? "reversed" : "paid";

    if (
      available > 0 ||
      paid !== netEarning ||
      record.earning.status !== expectedEarningStatus
    ) {
      input.transaction.update(record.earningReference, {
        status: expectedEarningStatus,
        pendingAmountInCentavos: 0,
        availableAmountInCentavos: 0,
        paidAmountInCentavos: netEarning,
        paidAt,
        updatedAt: input.timestamp,
      });
    }

    const expectedSettlementStatus = netEarning === 0 ? "cancelled" : "paid";

    if (!record.settlement) {
      const backfill = buildProviderSettlementPlan({
        earningId: record.paymentId,
        earning: record.earning,
        timestamp: input.timestamp,
      });

      input.transaction.create(record.settlementReference, {
        ...backfill.settlementRecord,
        status: expectedSettlementStatus,
        reservedAmountInCentavos: 0,
        paidOutAmountInCentavos: netEarning,
        activePayoutAttemptId: null,
        reconciliationRequired: false,
        reconciliationReason: null,
        paidOutAt: expectedSettlementStatus === "paid" ? paidAt : null,
        companyAdvanceId: advance.advanceId,
        companyAdvancePayoutId: advance.advancePayoutId,
        updatedAt: input.timestamp,
      });
      return;
    }

    if (
      record.settlement.reconciliationRequired === true ||
      Number(record.settlement.reservedAmountInCentavos ?? 0) !== 0 ||
      record.settlement.activePayoutAttemptId != null
    ) {
      throw settlementPrecondition(
        "Company advance provider settlement requires reconciliation.",
      );
    }

    if (
      record.settlement.status === expectedSettlementStatus &&
      Number(record.settlement.paidOutAmountInCentavos ?? 0) === netEarning
    ) {
      return;
    }

    if (
      record.settlement.status === "ready" ||
      record.settlement.status === "awaiting_availability"
    ) {
      input.transaction.update(record.settlementReference, {
        status: expectedSettlementStatus,
        paidOutAmountInCentavos: netEarning,
        paidOutAt: expectedSettlementStatus === "paid" ? paidAt : null,
        companyAdvanceId: advance.advanceId,
        companyAdvancePayoutId: advance.advancePayoutId,
        updatedAt: input.timestamp,
      });
      return;
    }

    throw settlementPrecondition(
      "Company advance provider settlement requires reconciliation.",
    );
  }

  /*
   * Outstanding advance: earnings remain available and settlement must be
   * ready so disbursement reconciliation can divert repayment to company float.
   */
  if (paid !== 0 || available !== netEarning) {
    throw settlementPrecondition(
      "Outstanding company advance earning requires reconciliation.",
    );
  }

  const expectedStatus = netEarning === 0 ? "cancelled" : "ready";

  if (!record.settlement) {
    const backfill = buildProviderSettlementPlan({
      earningId: record.paymentId,
      earning: record.earning,
      timestamp: input.timestamp,
    });

    if (backfill.settlementRecord.reconciliationRequired) {
      throw settlementPrecondition(
        "Outstanding company advance settlement requires reconciliation.",
      );
    }

    input.transaction.create(
      record.settlementReference,
      backfill.settlementRecord,
    );
    return;
  }

  if (
    record.settlement.reconciliationRequired === true ||
    Number(record.settlement.reservedAmountInCentavos ?? 0) !== 0 ||
    Number(record.settlement.paidOutAmountInCentavos ?? 0) !== 0 ||
    record.settlement.activePayoutAttemptId != null
  ) {
    throw settlementPrecondition(
      "Outstanding company advance settlement requires reconciliation.",
    );
  }

  if (record.settlement.status === expectedStatus) {
    return;
  }

  if (record.settlement.status === "awaiting_availability") {
    input.transaction.update(record.settlementReference, {
      status: expectedStatus,
      netSettlementAmountInCentavos: netEarning,
      availableAt:
        record.earning.companyAdvanceAvailabilityReleasedAt ?? input.timestamp,
      updatedAt: input.timestamp,
    });
    return;
  }

  throw settlementPrecondition(
    "Outstanding company advance settlement requires reconciliation.",
  );
}

/*
 * P10-C will call this trusted internal boundary after checking
 * the actual PayMongo capability/configuration available to FEASTA.
 *
 * This transaction ONLY reserves money and creates an attempt.
 * It does not claim that PayMongo has received or paid anything.
 */
export async function reserveProviderSettlementForPayout(
  input: {
    settlementId: string;
    attemptSequence: number;
  },
): Promise<{
  settlementId: string;
  payoutAttemptId: string;
  amountInCentavos: number;
}> {
  const settlementId =
    requireId(
      input.settlementId,
      "Provider settlement",
    );

  if (
    !Number.isSafeInteger(
      input.attemptSequence,
    ) ||
    input.attemptSequence < 1
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Payout attempt sequence is invalid.",
    );
  }

  const settlementReference =
    db
      .collection("providerSettlements")
      .doc(settlementId);

  return db.runTransaction(
    async (transaction) => {
      const settlementSnapshot =
        await transaction.get(
          settlementReference,
        );

      if (!settlementSnapshot.exists) {
        throw new HttpsError(
          "not-found",
          "The Provider settlement was not found.",
        );
      }

      const settlement =
        settlementSnapshot.data() ?? {};

      const earningId =
        requireId(
          settlement.earningId,
          "Provider earning",
        );

      const providerId =
        requireId(
          settlement.providerId,
          "Provider",
        );

      const paymentAccountReference =
        db
          .collection(
            "providerPaymentAccounts",
          )
          .doc(providerId);

      const paymentAccountSnapshot =
        await transaction.get(
          paymentAccountReference,
        );

      let capability;

      try {
        capability =
          assertProviderSettlementTransportReady(
            paymentAccountSnapshot.exists
              ? paymentAccountSnapshot.data() ?? {}
              : null,
          );
      } catch {
        throw new HttpsError(
          "failed-precondition",
          "Provider settlement transport is not available.",
          {
            reason:
              "provider_settlement_transport_unavailable",
          },
        );
      }

      const earningReference =
        db
          .collection("providerEarnings")
          .doc(earningId);

      const paymentReference =
        db
          .collection("payments")
          .doc(
            requireId(
              settlement.paymentId,
              "Payment",
            ),
          );

      const payoutAttemptId =
        payoutAttemptIdForSettlement(
          settlementId,
          input.attemptSequence,
        );

      const payoutAttemptReference =
        db
          .collection(
            "providerPayoutAttempts",
          )
          .doc(payoutAttemptId);

      const [
        earningSnapshot,
        paymentSnapshot,
        payoutAttemptSnapshot,
      ] = await Promise.all([
        transaction.get(
          earningReference,
        ),

        transaction.get(
          paymentReference,
        ),

        transaction.get(
          payoutAttemptReference,
        ),
      ]);

      if (!earningSnapshot.exists) {
        throw settlementPrecondition(
          "The Provider earning was not found.",
        );
      }

      if (!paymentSnapshot.exists) {
        throw settlementPrecondition(
          "The settlement payment was not found.",
        );
      }

      const payment =
        paymentSnapshot.data() ?? {};

      if (
        payment.providerEarningSchemaVersion !==
          1 ||
        payment.providerEarningId !==
          earningId
      ) {
        throw settlementPrecondition(
          "The settlement payment earning linkage is invalid.",
        );
      }

      const rawRefundReserved =
        payment
          .refundReservedAmountInCentavos;

      let refundReserved =
        0;

      if (
        rawRefundReserved !==
          undefined &&
        rawRefundReserved !==
          null
      ) {
        if (
          typeof rawRefundReserved !==
            "number" ||
          !Number.isSafeInteger(
            rawRefundReserved,
          ) ||
          rawRefundReserved < 0
        ) {
          throw settlementPrecondition(
            "The settlement payment refund accounting is invalid.",
          );
        }

        refundReserved =
          rawRefundReserved;
      }

      if (
        refundReserved > 0 ||
        (
          payment.refundExecutionLock !==
            undefined &&
          payment.refundExecutionLock !==
            null
        )
      ) {
        throw settlementPrecondition(
          "A Customer refund is already reserved for this payment.",
        );
      }

      if (payoutAttemptSnapshot.exists) {
        throw new HttpsError(
          "already-exists",
          "This payout attempt already exists.",
        );
      }

      let reservation;

      try {
        reservation =
          reserveProviderSettlementPayout({
            settlement,

            earning:
              earningSnapshot.data() ?? {},

            attemptSequence:
              input.attemptSequence,

            timestamp:
              serverTimestamp(),
          });
      } catch {
        throw settlementPrecondition(
          "The Provider settlement is not ready for payout.",
        );
      }

      if (
        reservation.payoutAttemptId !==
          payoutAttemptId
      ) {
        throw settlementPrecondition(
          "Payout attempt identity is inconsistent.",
        );
      }

      transaction.update(
        settlementReference,
        reservation
          .settlementUpdate,
      );

      transaction.update(
        earningReference,
        reservation
          .earningUpdate,
      );

      transaction.create(
        payoutAttemptReference,
        {
          ...reservation
            .payoutAttemptRecord,

          settlementTransportMode:
            capability
              .transportMode,

          settlementTransportSchemaVersion:
            1,
        },
      );

      return {
        settlementId,

        payoutAttemptId,

        amountInCentavos:
          reservation
            .payoutAttemptRecord
            .amountInCentavos,
      };
    },
  );
}

export function fullySettledPaymentIds(
  providerRequest: UnknownRecord,
): string[] {
  const financialSnapshot =
    recordValue(
      providerRequest
        .financialSnapshot,
    );

  if (
    !financialSnapshot ||
    financialSnapshot.schemaVersion !== 1 ||
    financialSnapshot.currency !==
      "PHP"
  ) {
    throw settlementPrecondition(
      "The booking financial snapshot is invalid.",
    );
  }

  const gross =
    nonNegativeMoney(
      financialSnapshot
        .grossAmountInCentavos,
    );

  if (gross <= 0) {
    throw settlementPrecondition(
      "The booking gross amount is invalid.",
    );
  }

  if (
    providerRequest
      .outstandingAmountInCentavos !==
        0 ||
    providerRequest
      .grossSettledAmountInCentavos !==
        gross
  ) {
    throw new HttpsError(
      "failed-precondition",
      "Complete the Customer's remaining payment before starting this service.",
      {
        reason:
          "customer_balance_outstanding",
      },
    );
  }

  const choice =
    providerRequest
      .initialPaymentChoice;

  if (
    choice !== "minimum" &&
    choice !== "full"
  ) {
    throw settlementPrecondition(
      "The initial payment choice is invalid.",
    );
  }

  const initialPaymentId =
    requireId(
      providerRequest.initialPaymentId,
      "Initial payment",
    );

  const ids =
    [initialPaymentId];

  let customInitial: number | null = null;
  try {
    customInitial = parseStoredCustomInitialAmountInCentavos(providerRequest);
  } catch {
    throw settlementPrecondition("The custom initial payment amount is invalid.");
  }

  const remainingBalance =
    customInitial !== null
      ? nonNegativeMoney(gross - customInitial)
      : nonNegativeMoney(
          financialSnapshot
            .remainingBalanceInCentavos,
        );

  const storedBalanceId =
    providerRequest
      .remainingBalancePaymentId;

  if (choice === "full") {
    if (
      storedBalanceId !== undefined &&
      storedBalanceId !== null
    ) {
      throw settlementPrecondition(
        "Full-payment booking has an unexpected balance payment.",
      );
    }

    return ids;
  }

  if (remainingBalance > 0) {
    const directSettlement =
      providerRequest.directRemainingBalanceSettlement !== undefined &&
      providerRequest.directRemainingBalanceSettlement !== null
        ? parseDirectRemainingBalanceSettlement(
            providerRequest.directRemainingBalanceSettlement,
            remainingBalance,
          )
        : null;

    if (!directSettlement) {
      ids.push(
        requireId(
          storedBalanceId,
          "Remaining-balance payment",
        ),
      );
    }
  } else if (
    storedBalanceId !== undefined &&
    storedBalanceId !== null
  ) {
    throw settlementPrecondition(
      "Booking has an unexpected remaining-balance payment.",
    );
  }

  if (
    new Set(ids).size !==
      ids.length
  ) {
    throw settlementPrecondition(
      "Provider payment identities are duplicated.",
    );
  }

  return ids;
}

function recordValue(
  value: unknown,
): Record<string, unknown> | null {
  return value &&
    typeof value === "object" &&
    !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function nonNegativeMoney(
  value: unknown,
): number {
  if (
    !Number.isSafeInteger(value) ||
    (value as number) < 0
  ) {
    throw settlementPrecondition(
      "Provider settlement money is invalid.",
    );
  }

  return value as number;
}

function requireId(
  value: unknown,
  label: string,
): string {
  if (
    typeof value !== "string" ||
    !/^[A-Za-z0-9:_-]{1,220}$/u
      .test(value)
  ) {
    throw settlementPrecondition(
      `${label} identity is invalid.`,
    );
  }

  return value;
}

function settlementPrecondition(
  message: string,
): HttpsError {
  return new HttpsError(
    "failed-precondition",
    message,
    {
      reason:
        "provider_settlement_invalid",
    },
  );
}