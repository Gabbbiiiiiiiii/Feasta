import "server-only";

import {
  AggregateField,
  FieldPath,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {
  PAYMENT_GATEWAYS,
  PAYMENT_STATUSES,
  PAYMENT_TYPES,
  type PaymentGateway,
  type PaymentStatus,
  type PaymentType,
} from "@feasta/shared-types";

import type {
  AdminCompanyAdvanceHistoryItem,
  AdminCompanyAdvanceRequestItem,
  AdminProviderPayoutBoard,
  AdminProviderPayoutHistoryItem,
  AdminReadyProviderPayoutItem,
  AdminFinanceAttentionQueue,
  AdminPayment,
  AdminPaymentAuditEntry,
  AdminPaymentDateFilter,
  AdminPaymentDetails,
  AdminPaymentDetailsResult,
  AdminPaymentProviderFinance,
  AdminPaymentFilters,
  AdminPaymentIssue,
  AdminPaymentPage,
  AdminPaymentRefundEligibility,
  AdminPaymentSortDirection,
  AdminPaymentSortField,
  AdminPaymentStatistics,
  AdminPaymentWebhookEvent,
} from "@/lib/admin/payments/admin-payment-types";
import {requireAdmin} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {countFirestoreQuery} from "@/lib/firebase/count-query";
import {computeTotalPages} from "@/lib/pagination";
import {bookingPaymentStatusMismatch, matchesAdminPaymentChoice, matchesPaymentReview} from "./payment-review";
import {hasBookingSettlement, projectBookingPayment} from "@/lib/payments/booking-payment-projection";
import {
  bookingPaymentAccounting,
  bookingFinancialStatistics,
  PARTIAL_REFUND_STATISTICS_LIMIT,
} from "@/lib/admin/bookings/booking-payment-accounting";

const COLLECTIONS = {
  payments: "payments",
  mainEvents: "mainEvents",
  providerRequests: "providerRequests",
  providers: "providers",
  users: "users",
  webhookEvents: "paymentWebhookEvents",
  adminLogs: "adminLogs",
  providerPaymentAccounts:
    "providerPaymentAccounts",
  providerPayoutAttempts:
    "providerPayoutAttempts",
  providerSettlements:
    "providerSettlements",
} as const;

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 30;
const SEARCH_RESULT_LIMIT = 30;
const DETAIL_HISTORY_LIMIT = 25;
const FINANCE_ATTENTION_PER_KIND_LIMIT = 8;
const FINANCE_ATTENTION_TOTAL_LIMIT = 12;
const STATISTICS_CACHE_MS = 30 * 1000;
const PROCESSING_STALE_MS = 30 * 60 * 1000;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const phpFormatter = new Intl.NumberFormat("en-PH", {
  style: "currency",
  currency: "PHP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

let paymentStatisticsCache: {
  expiresAt: number;
  promise: Promise<AdminPaymentStatistics>;
} | null = null;

type NormalizedFilters = {
  search: string;
  status: AdminPaymentFilters["status"];
  paymentType: AdminPaymentFilters["paymentType"];
  date: AdminPaymentDateFilter;
  issue: AdminPaymentFilters["issue"];
  sortField: AdminPaymentSortField;
  sortDirection: AdminPaymentSortDirection;
  pageSize: number;
  cursor: string | null;
};

type PaymentCursor = {
  field: AdminPaymentSortField;
  kind: "number" | "timestamp";
  value: number;
  documentId: string;
};

type PaymentRelations = {
  bookings: Map<string, DocumentSnapshot<DocumentData>>;
  providerRequests: Map<string, DocumentSnapshot<DocumentData>>;
  providers: Map<string, DocumentSnapshot<DocumentData>>;
  users: Map<string, DocumentSnapshot<DocumentData>>;
};

export async function getAdminPaymentPage(
  input: AdminPaymentFilters,
): Promise<AdminPaymentPage> {
  await requireAdmin();

  const filters = normalizeFilters(input);
  const statisticsPromise = getAdminPaymentStatistics();

  if (filters.search) {
    const documents = await searchPaymentDocuments(filters.search);
    const relations = await loadPaymentRelations(documents);

    const payments = documents
      .map((document) => mapPaymentDocument(document, relations))
      .filter((payment) => paymentMatchesFilters(payment, filters))
      .sort((left, right) => comparePayments(left, right, filters))
      .slice(0, filters.pageSize);

    return {
      payments,
      statistics: await statisticsPromise,
      nextCursor: null,
      hasMore: false,
      totalCount: payments.length,
      totalPages: 1,
    };
  }

  const effectiveSortField = resolveSortField(filters);
  const sortDirection =
    filters.sortDirection === "ascending" ? "asc" : "desc";

  let query: Query<DocumentData> = adminDb.collection(
    COLLECTIONS.payments,
  );

  query = applyPaymentFilters(query, filters);
  query = query
    .orderBy(effectiveSortField, sortDirection)
    .orderBy(FieldPath.documentId(), sortDirection);

  const countQuery = query;
  const cursor = decodeCursor(filters.cursor);

  if (cursor && cursor.field === effectiveSortField) {
    const cursorValue =
      cursor.kind === "timestamp"
        ? Timestamp.fromMillis(cursor.value)
        : cursor.value;

    query = query.startAfter(cursorValue, cursor.documentId);
  }

  let visibleDocuments: QueryDocumentSnapshot<DocumentData>[];
  let hasMore: boolean;
  let totalCount: number | null = null;

  if (filters.paymentType === "full" || filters.paymentType === "provider_down_payment") {
    // A post-query filter on just one Firestore page would cause missing rows
    // and incorrect Next-page cursors. Scan candidate pages until there are
    // pageSize + 1 matching results or the query is exhausted.
    const matching: QueryDocumentSnapshot<DocumentData>[] = [];
    const batchSize = Math.max(30, filters.pageSize + 1);
    let scanQuery = query;
    while (true) {
      const batch = await scanQuery.limit(batchSize).get();
      for (const document of batch.docs) {
        if (!matchesAdminPaymentChoice(document.data(), filters.paymentType)) continue;
        matching.push(document);
        if (matching.length > filters.pageSize) break;
      }
      if (matching.length > filters.pageSize || batch.docs.length < batchSize) break;
      const lastScanned = batch.docs.at(-1);
      if (!lastScanned) break;
      scanQuery = query.startAfter(lastScanned);
    }
    hasMore = matching.length > filters.pageSize;
    visibleDocuments = matching.slice(0, filters.pageSize);
  } else {
    const [snapshot, counted] = await Promise.all([
      query.limit(filters.pageSize + 1).get(),
      filters.issue === "all"
        ? countFirestoreQuery(countQuery)
        : Promise.resolve(null),
    ]);
    hasMore = snapshot.docs.length > filters.pageSize;
    visibleDocuments = snapshot.docs.slice(0, filters.pageSize);
    totalCount = counted;
  }

  const relations = await loadPaymentRelations(visibleDocuments);
  const payments = visibleDocuments
    .map((document) => mapPaymentDocument(document, relations))
    .filter((payment) => paymentMatchesIssueFilter(payment, filters));

  const lastDocument = visibleDocuments.at(-1) ?? null;

  return {
    payments,
    statistics: await statisticsPromise,
    nextCursor:
      hasMore && lastDocument
        ? encodeCursor(lastDocument, effectiveSortField)
        : null,
    hasMore,
    totalCount,
    totalPages: computeTotalPages(totalCount, filters.pageSize),
  };
}

type AdminFinanceAttentionCandidate =
  Omit<
    AdminFinanceAttentionQueue["items"][number],
    "payment"
  >;

export async function getAdminFinanceAttentionQueue(): Promise<
  AdminFinanceAttentionQueue
> {
  await requireAdmin();

  const [
  failedPayoutSnapshot,
  reconciliationSnapshot,
  ambiguousPayoutSetupSnapshot,
  disbursementSnapshot,
] = await Promise.all([
    adminDb
      .collection(
        COLLECTIONS
          .providerPayoutAttempts,
      )
      .where(
        "status",
        "==",
        "failed",
      )
      .limit(
        FINANCE_ATTENTION_PER_KIND_LIMIT,
      )
      .get(),

    adminDb
      .collection(
        COLLECTIONS
          .providerSettlements,
      )
      .where(
        "status",
        "==",
        "reconciliation_required",
      )
      .limit(
        FINANCE_ATTENTION_PER_KIND_LIMIT,
      )
      .get(),
    adminDb
      .collection(
        COLLECTIONS.providerPaymentAccounts,
      )
      .where(
        "inviteCreationState",
        "==",
        "ambiguous",
      )
      .limit(
        FINANCE_ATTENTION_PER_KIND_LIMIT,
      )
      .get(),
    adminDb.collection("providerDisbursements")
      .where("status", "in", ["held", "ready", "failed", "processing", "reconciliation_required"])
      .limit(FINANCE_ATTENTION_TOTAL_LIMIT).get(),
  ]);

  const failedPayoutCandidates =
    await Promise.all(
      failedPayoutSnapshot.docs.filter(document => document.data().externalAttemptId == null).map(
        mapFailedPayoutAttentionCandidate,
      ),
    );

  const reconciliationCandidates =
    reconciliationSnapshot.docs.filter(document => document.data().providerDisbursementId == null).map(
      mapReconciliationAttentionCandidate,
    );

  const ambiguousPayoutSetupCandidates =
    ambiguousPayoutSetupSnapshot.docs.map(
      mapAmbiguousPayoutSetupAttentionCandidate,
    );

  const disbursementCandidates: AdminFinanceAttentionCandidate[] = disbursementSnapshot.docs.flatMap(document => {
    const data = document.data();
    const updatedAt = isoDateValue(data.updatedAt);
    const stuck = data.status === "processing" && updatedAt && Date.now() - new Date(updatedAt).getTime() > 24 * 60 * 60 * 1000;
    if (!["held", "failed", "reconciliation_required"].includes(data.status) && !stuck &&
        !(data.status === "ready" && data.transportReady === false)) return [];
    const amount = adminCentavos(data.amountInCentavos);
    const retryEligible = data.status === "failed" && data.schemaVersion === 1 && data.policyVersion === 1 &&
      data.disbursementId === document.id && /^[A-Za-z0-9_-]{1,220}$/u.test(document.id) && data.currency === "PHP" &&
      [data.providerId, data.providerRequestId, data.mainEventId, data.customerId].every(
        id => typeof id === "string" && /^[A-Za-z0-9:_-]{1,220}$/u.test(id)) && amount !== null && amount > 0 &&
      ["completed_booking", "payment_default_compensation"].includes(data.trigger) &&
      isoDateValue(data.payoutEligibleAt) !== null &&
      isoDateValue(data.trigger === "completed_booking" ? data.completedBookingAt : data.financialFinalizedAt) !== null &&
      data.activePayoutAttemptId === null && Number.isSafeInteger(data.attemptSequence) && data.attemptSequence > 0 &&
      Array.isArray(data.sourceSettlementIds) && data.sourceSettlementIds.length > 0 && data.sourceSettlementIds.length <= 10 &&
      data.sourceSettlementIds.every((id: unknown) => typeof id === "string" && /^[A-Za-z0-9:_-]{1,220}$/u.test(id)) &&
      new Set(data.sourceSettlementIds).size === data.sourceSettlementIds.length &&
      Array.isArray(data.sourcePaymentIds) && data.sourcePaymentIds.length === data.sourceSettlementIds.length &&
      data.sourcePaymentIds.every((id: unknown) => typeof id === "string" && /^[A-Za-z0-9:_-]{1,220}$/u.test(id)) &&
      new Set(data.sourcePaymentIds).size === data.sourcePaymentIds.length;
    return [{id: `disbursement:${document.id}`, providerDisbursementId: document.id,
      canonicalDisbursementStatus: data.status, failedDisbursementRetryEligible: retryEligible, kind: data.status === "failed" ? "failed_payout" : "reconciliation_required",
      dispatchBlockReason: nullableString(data.dispatchBlockReason),
      recordState: data.schemaVersion === 1 && data.policyVersion === 1 && data.disbursementId === document.id && data.currency === "PHP" ? "valid" : "invalid",
      paymentId: nullableString(data.sourcePaymentIds?.[0]), providerId: nullableString(data.providerId),
      settlementId: null, payoutAttemptId: nullableString(data.activePayoutAttemptId),
      status: data.status === "failed" ? "failed" : "reconciliation_required",
      amountInCentavos: amount, formattedAmount: formatOptionalCentavos(amount), updatedAt,
      reason: stuck ? "Provider transfer is awaiting trusted gateway reconciliation." :
        data.status === "ready" ? "Provider amount is payable; verified payout transport or destination is unavailable." :
        data.status === "failed" ? "Provider transfer failed authoritatively; review before a new attempt." :
        "Provider payout needs financial review.", expectedUpdatedAtMillis: null}];
  });
  const candidates = [
    ...disbursementCandidates,
    ...failedPayoutCandidates,
    ...reconciliationCandidates,
    ...ambiguousPayoutSetupCandidates,
  ];

  const paymentIds =
    [...new Set(
      candidates
        .map((item) => item.paymentId)
        .filter(
          (value): value is string =>
            Boolean(value),
        ),
    )];

  const paymentSnapshots =
    await Promise.all(
      paymentIds.map(
        async (paymentId) =>
          adminDb
            .collection(
              COLLECTIONS.payments,
            )
            .doc(paymentId)
            .get(),
      ),
    );

  const existingPaymentDocuments =
    paymentSnapshots.filter(
      (document) => document.exists,
    );

  const relations =
    await loadPaymentRelations(
      existingPaymentDocuments,
    );

  const paymentById =
    new Map(
      existingPaymentDocuments.map(
        (document) => [
          document.id,
          mapPaymentDocument(
            document,
            relations,
          ),
        ] as const,
      ),
    );

  const items =
    candidates
      .map((candidate) => {
        const payment =
          candidate.paymentId
            ? paymentById.get(
                candidate.paymentId,
              ) ?? null
            : null;

        if (
          candidate.kind !==
            "ambiguous_payout_setup" &&
          candidate.recordState ===
            "valid" &&
          !payment
        ) {
          return {
            ...candidate,
            recordState:
              "invalid" as const,
            reason:
              "The linked payment record could not be found.",
            payment: null,
          };
        }

        return {
          ...candidate,
          payment,
        };
      })
      .sort(
        (left, right) =>
          attentionTimestamp(
            right.updatedAt,
          ) -
          attentionTimestamp(
            left.updatedAt,
          ),
      )
      .slice(
        0,
        FINANCE_ATTENTION_TOTAL_LIMIT,
      );

  return {items};
}

export async function getAdminProviderPayoutBoard(): Promise<
  AdminProviderPayoutBoard
> {
  await requireAdmin();

  const [
    readySnapshot,
    advanceRequestSnapshot,
    rejectedAdvanceRequestSnapshot,
    advanceHistorySnapshot,
    historySnapshot,
    commissionWithdrawalSnapshot,
    floatSnapshot,
    commissionSnapshot,
  ] = await Promise.all([
    adminDb
      .collection("providerDisbursements")
      .where("status", "==", "ready")
      .limit(50)
      .get(),
    adminDb
      .collection("companyAdvanceRequests")
      .where("status", "==", "pending")
      .limit(50)
      .get(),
    adminDb
      .collection("companyAdvanceRequests")
      .where("status", "==", "rejected")
      .limit(50)
      .get(),
    adminDb
      .collection("companyProviderAdvances")
      .limit(50)
      .get(),
    adminDb
      .collection("providerMockWithdrawals")
      .where("releaseChannel", "==", "admin_disbursement")
      .limit(50)
      .get(),
    adminDb
      .collection("companyCommissionMockWithdrawals")
      .limit(50)
      .get(),
    adminDb.collection("companyFinance").doc("float").get(),
    adminDb.collection("companyFinance").doc("commission").get(),
  ]);

  const floatData = floatSnapshot.exists ? floatSnapshot.data() ?? {} : {};
  const availableBalanceInCentavos =
    adminCentavos(floatData.availableBalanceInCentavos) ?? 0;
  const outstandingAdvanceInCentavos =
    adminCentavos(floatData.outstandingAdvanceInCentavos) ?? 0;
  const companyFloat = {
    availableBalanceInCentavos,
    outstandingAdvanceInCentavos,
    formattedAvailableBalance: formatCentavos(availableBalanceInCentavos, "PHP"),
    formattedOutstandingAdvance: formatCentavos(
      outstandingAdvanceInCentavos,
      "PHP",
    ),
    currency: "PHP" as const,
    mode: "mock" as const,
  };

  const commissionData = commissionSnapshot.exists
    ? commissionSnapshot.data() ?? {}
    : {};
  const commissionAvailableInCentavos =
    adminCentavos(commissionData.availableBalanceInCentavos) ?? 0;
  const commissionTransferredInCentavos =
    adminCentavos(commissionData.transferredToFloatInCentavos) ?? 0;
  const commissionWithdrawnInCentavos =
    adminCentavos(commissionData.withdrawnInCentavos) ?? 0;
  const companyCommission = {
    availableBalanceInCentavos: commissionAvailableInCentavos,
    transferredToFloatInCentavos: commissionTransferredInCentavos,
    withdrawnInCentavos: commissionWithdrawnInCentavos,
    formattedAvailableBalance: formatCentavos(
      commissionAvailableInCentavos,
      "PHP",
    ),
    formattedTransferredToFloat: formatCentavos(
      commissionTransferredInCentavos,
      "PHP",
    ),
    formattedWithdrawn: formatCentavos(commissionWithdrawnInCentavos, "PHP"),
    currency: "PHP" as const,
    mode: "mock" as const,
  };

  const readyBase: AdminReadyProviderPayoutItem[] = readySnapshot.docs.flatMap(
    (document) => {
      const data = document.data();
      const amount = adminCentavos(data.amountInCentavos);
      if (
        data.schemaVersion !== 1 ||
        data.policyVersion !== 1 ||
        data.disbursementId !== document.id ||
        data.currency !== "PHP" ||
        amount === null ||
        amount <= 0 ||
        typeof data.providerId !== "string" ||
        data.companyAdvanceStatus === "outstanding" ||
        data.repaymentDestination === "company_float"
      ) {
        return [];
      }

      return [{
        providerDisbursementId: document.id,
        providerId: data.providerId,
        providerName: null,
        providerRequestId: nullableString(data.providerRequestId),
        mainEventId: nullableString(data.mainEventId),
        amountInCentavos: amount,
        formattedAmount: formatCentavos(amount, "PHP"),
        transportReady: data.transportReady === true,
        dispatchBlockReason: nullableString(data.dispatchBlockReason),
        eligibleAt: isoDateValue(data.payoutEligibleAt),
        readyAt: isoDateValue(data.readyAt),
        trigger: nullableString(data.trigger),
      }];
    },
  );

  const advanceRequestDocs = advanceRequestSnapshot.docs.filter((document) => {
    const data = document.data();
    return (
      data.schemaVersion === 1 &&
      data.advanceRequestId === document.id &&
      data.status === "pending" &&
      typeof data.providerId === "string" &&
      typeof data.providerRequestId === "string"
    );
  });

  const advanceBookingSnapshots = await Promise.all(
    advanceRequestDocs.map((document) =>
      adminDb
        .collection("providerRequests")
        .doc(String(document.data().providerRequestId))
        .get(),
    ),
  );

  const advanceRequestBase: AdminCompanyAdvanceRequestItem[] =
    advanceRequestDocs.flatMap((document, index) => {
      const data = document.data();
      const booking = advanceBookingSnapshots[index]?.exists
        ? advanceBookingSnapshots[index].data() ?? {}
        : {};

      const storedGross = adminCentavos(data.grossAmountInCentavos);
      const storedCommission = adminCentavos(data.commissionAmountInCentavos);
      const storedNet = adminCentavos(data.providerNetAmountInCentavos);

      const bookingGross =
        adminCentavos(booking.grossSettledAmountInCentavos) ??
        adminCentavos(
          booking.financialSnapshot &&
            typeof booking.financialSnapshot === "object" &&
            !Array.isArray(booking.financialSnapshot)
            ? (booking.financialSnapshot as {grossAmountInCentavos?: unknown})
                .grossAmountInCentavos
            : null,
        ) ??
        (typeof booking.amount === "number" && Number.isFinite(booking.amount)
          ? Math.round(booking.amount * 100)
          : null);

      const bookingCommission =
        adminCentavos(booking.commissionAccruedInCentavos) ??
        adminCentavos(
          booking.financialSnapshot &&
            typeof booking.financialSnapshot === "object" &&
            !Array.isArray(booking.financialSnapshot)
            ? (booking.financialSnapshot as {
                platformCommissionTotalInCentavos?: unknown;
              }).platformCommissionTotalInCentavos
            : null,
        ) ??
        0;

      const gross = storedGross ?? bookingGross;
      const commission = storedCommission ?? bookingCommission;
      if (gross === null || gross <= 0 || commission < 0 || commission > gross) {
        return [];
      }

      const providerNet = storedNet ?? gross - commission;
      if (providerNet <= 0) {
        return [];
      }

      return [{
        advanceRequestId: document.id,
        providerRequestId: data.providerRequestId as string,
        providerId: data.providerId as string,
        providerName: null,
        mainEventId: nullableString(data.mainEventId),
        requestedAt:
          isoDateValue(data.requestedAt) ?? isoDateValue(data.createdAt),
        providerNote: nullableString(data.providerNote),
        providerNetAmountInCentavos: providerNet,
        formattedProviderNetAmount: formatCentavos(providerNet, "PHP"),
        commissionAmountInCentavos: commission,
        formattedCommissionAmount: formatCentavos(commission, "PHP"),
        grossAmountInCentavos: gross,
        formattedGrossAmount: formatCentavos(gross, "PHP"),
      }];
    });

  const rejectedAdvanceRequestDocs =
    rejectedAdvanceRequestSnapshot.docs.filter((document) => {
      const data = document.data();
      return (
        data.schemaVersion === 1 &&
        data.advanceRequestId === document.id &&
        data.status === "rejected" &&
        typeof data.providerId === "string" &&
        typeof data.providerRequestId === "string"
      );
    });

  const rejectedBookingSnapshots = await Promise.all(
    rejectedAdvanceRequestDocs.map((document) =>
      adminDb
        .collection("providerRequests")
        .doc(String(document.data().providerRequestId))
        .get(),
    ),
  );

  const rejectedAdvanceRequestBase =
    rejectedAdvanceRequestDocs.flatMap((document, index) => {
      const data = document.data();
      const booking = rejectedBookingSnapshots[index]?.exists
        ? rejectedBookingSnapshots[index].data() ?? {}
        : {};

      const amounts = resolveCompanyAdvanceAmounts(data, booking);
      const providerNet = amounts.providerNetAmountInCentavos;

      return [{
        advanceRequestId: document.id,
        providerRequestId: data.providerRequestId as string,
        providerId: data.providerId as string,
        providerName: null as string | null,
        providerNetAmountInCentavos: providerNet,
        formattedProviderNetAmount:
          providerNet > 0
            ? formatCentavos(providerNet, "PHP")
            : "Amount unavailable",
        rejectedAt:
          isoDateValue(data.rejectedAt) ??
          isoDateValue(data.updatedAt) ??
          isoDateValue(data.createdAt),
        status: "rejected" as const,
      }];
    });

  const advanceHistoryBase: AdminCompanyAdvanceHistoryItem[] =
    advanceHistorySnapshot.docs.flatMap((document) => {
      const data = document.data();
      const amount = adminCentavos(data.amountInCentavos);
      const outstanding = adminCentavos(data.outstandingAmountInCentavos) ?? 0;
      if (
        data.schemaVersion !== 1 ||
        data.advanceId !== document.id ||
        data.currency !== "PHP" ||
        data.mode !== "mock" ||
        amount === null ||
        amount <= 0 ||
        typeof data.providerId !== "string" ||
        typeof data.providerRequestId !== "string" ||
        typeof data.advanceRequestId !== "string" ||
        (data.status !== "outstanding" &&
          data.status !== "repaid" &&
          data.status !== "cancelled")
      ) {
        return [];
      }

      return [{
        advanceId: document.id,
        advanceRequestId: data.advanceRequestId,
        providerRequestId: data.providerRequestId,
        providerId: data.providerId,
        providerName: null,
        amountInCentavos: amount,
        formattedAmount: formatCentavos(amount, "PHP"),
        outstandingAmountInCentavos: outstanding,
        status: data.status,
        issuedAt: isoDateValue(data.issuedAt) ?? isoDateValue(data.createdAt),
        mode: "mock",
      }];
    });

  const historyBase: AdminProviderPayoutHistoryItem[] =
    historySnapshot.docs.flatMap((document) => {
      const data = document.data();
      const amount = adminCentavos(data.amountInCentavos);
      if (
        data.schemaVersion !== 1 ||
        data.mode !== "mock" ||
        data.status !== "succeeded" ||
        data.currency !== "PHP" ||
        data.withdrawalId !== document.id ||
        amount === null ||
        amount <= 0 ||
        typeof data.providerId !== "string" ||
        typeof data.providerDisbursementId !== "string"
      ) {
        return [];
      }

      return [{
        providerDisbursementId: data.providerDisbursementId,
        withdrawalId: document.id,
        providerId: data.providerId,
        providerName: null,
        amountInCentavos: amount,
        formattedAmount: formatCentavos(amount, "PHP"),
        completedAt:
          isoDateValue(data.completedAt) ?? isoDateValue(data.createdAt),
        mode: "mock",
      }];
    });

  const commissionWithdrawalsBase =
    commissionWithdrawalSnapshot.docs.flatMap((document) => {
      const data = document.data();
      const amount = adminCentavos(data.amountInCentavos);
      const destination =
        data.destination &&
        typeof data.destination === "object" &&
        !Array.isArray(data.destination)
          ? (data.destination as Record<string, unknown>)
          : null;
      const destinationType =
        destination?.type === "gcash"
          ? ("gcash" as const)
          : destination?.type === "bank"
            ? ("bank" as const)
            : null;
      const accountName = nullableString(destination?.accountName);

      if (
        data.schemaVersion !== 1 ||
        data.mode !== "mock" ||
        data.status !== "succeeded" ||
        data.currency !== "PHP" ||
        data.withdrawalId !== document.id ||
        amount === null ||
        amount <= 0 ||
        destinationType === null ||
        accountName === null
      ) {
        return [];
      }

      const destinationSummary =
        destinationType === "gcash"
          ? nullableString(destination?.mobileMasked) ?? "GCash"
          : [
              nullableString(destination?.bankName),
              nullableString(destination?.accountNumberMasked),
            ]
              .filter(Boolean)
              .join(" · ") || "Bank transfer";

      return [{
        withdrawalId: document.id,
        amountInCentavos: amount,
        formattedAmount: formatCentavos(amount, "PHP"),
        destinationType,
        accountName,
        destinationSummary,
        completedAt:
          isoDateValue(data.completedAt) ?? isoDateValue(data.createdAt),
        status: "succeeded" as const,
        mode: "mock" as const,
      }];
    });

  const providerIds = [...new Set([
    ...readyBase.map((item) => item.providerId),
    ...advanceRequestBase.map((item) => item.providerId),
    ...rejectedAdvanceRequestBase.map((item) => item.providerId),
    ...advanceHistoryBase.map((item) => item.providerId),
    ...historyBase.map((item) => item.providerId),
  ])];

  const providerSnapshots = await Promise.all(
    providerIds.map((providerId) =>
      adminDb.collection("providers").doc(providerId).get(),
    ),
  );

  const providerNames = new Map<string, string | null>();
  for (const snapshot of providerSnapshots) {
    const name = snapshot.exists
      ? nullableString(snapshot.data()?.businessName)
      : null;
    providerNames.set(snapshot.id, name);
  }

  const readyToPay = readyBase
    .map((item) => ({
      ...item,
      providerName: providerNames.get(item.providerId) ?? null,
    }))
    .sort((left, right) => {
      const leftMillis = new Date(left.eligibleAt ?? left.readyAt ?? 0).getTime();
      const rightMillis = new Date(right.eligibleAt ?? right.readyAt ?? 0).getTime();
      return leftMillis - rightMillis;
    });

  const advanceRequests = advanceRequestBase
    .map((item) => ({
      ...item,
      providerName: providerNames.get(item.providerId) ?? null,
    }))
    .sort((left, right) => {
      const leftMillis = new Date(left.requestedAt ?? 0).getTime();
      const rightMillis = new Date(right.requestedAt ?? 0).getTime();
      return leftMillis - rightMillis;
    });

  const rejectedAdvanceRequests = rejectedAdvanceRequestBase
    .map((item) => ({
      ...item,
      providerName: providerNames.get(item.providerId) ?? null,
    }))
    .sort((left, right) => {
      const leftMillis = new Date(left.rejectedAt ?? 0).getTime();
      const rightMillis = new Date(right.rejectedAt ?? 0).getTime();
      return rightMillis - leftMillis;
    });

  const advanceHistory = advanceHistoryBase
    .map((item) => ({
      ...item,
      providerName: providerNames.get(item.providerId) ?? null,
    }))
    .sort((left, right) => {
      const leftMillis = new Date(left.issuedAt ?? 0).getTime();
      const rightMillis = new Date(right.issuedAt ?? 0).getTime();
      return rightMillis - leftMillis;
    });

  const history = historyBase
    .map((item) => ({
      ...item,
      providerName: providerNames.get(item.providerId) ?? null,
    }))
    .sort((left, right) => {
      const leftMillis = new Date(left.completedAt ?? 0).getTime();
      const rightMillis = new Date(right.completedAt ?? 0).getTime();
      return rightMillis - leftMillis;
    });

  const commissionWithdrawals = commissionWithdrawalsBase.sort((left, right) => {
    const leftMillis = new Date(left.completedAt ?? 0).getTime();
    const rightMillis = new Date(right.completedAt ?? 0).getTime();
    return rightMillis - leftMillis;
  });

  return {
    companyFloat,
    companyCommission,
    commissionWithdrawals,
    advanceRequests,
    rejectedAdvanceRequests,
    advanceHistory,
    readyToPay,
    history,
  };
}

function mapAmbiguousPayoutSetupAttentionCandidate(
  document:
    QueryDocumentSnapshot<DocumentData>,
): AdminFinanceAttentionCandidate {
  const data =
    document.data();

  const providerId =
    nullableString(
      data.providerId,
    );

  const updatedAt =
    isoDateValue(
      data.updatedAt,
    );

  const expectedUpdatedAtMillis =
    data.updatedAt instanceof Timestamp
      ? data.updatedAt.toMillis()
      : null;

  const paymongoAccountId =
    nullableString(
      data.paymongoAccountId,
    );

  const invitationId =
    nullableString(
      data.invitationId,
    );

  const valid =
    data.schemaVersion === 1 &&
    providerId === document.id &&
    data.setupStatus ===
      "action_required" &&
    data.inviteCreationState ===
      "ambiguous" &&
    data.payoutReady === false &&
    paymongoAccountId === null &&
    invitationId === null &&
    expectedUpdatedAtMillis !== null;

  return {
    id:
      `ambiguous_payout_setup:${document.id}`,

    kind:
      "ambiguous_payout_setup",

    recordState:
      valid
        ? "valid"
        : "invalid",

    paymentId: null,

    providerId:
      providerId ??
      document.id,

    settlementId: null,
    payoutAttemptId: null,

    status:
      "ambiguous",

    amountInCentavos: null,
    formattedAmount: null,

    reason:
      valid
        ? "Provider payout setup has an ambiguous external account-creation result and requires Admin review."
        : "The ambiguous payout setup record did not pass FEASTA finance validation.",

    updatedAt,

    expectedUpdatedAtMillis,

  };
}

async function mapFailedPayoutAttentionCandidate(
  document:
    QueryDocumentSnapshot<DocumentData>,
): Promise<AdminFinanceAttentionCandidate> {
  const data =
    document.data();

  const payoutAttemptId =
    nullableString(
      data.payoutAttemptId,
    );

  const settlementId =
    nullableString(
      data.settlementId,
    );

  const earningId =
    nullableString(
      data.earningId,
    );

  const providerId =
    nullableString(
      data.providerId,
    );

  const amount =
    adminCentavos(
      data.amountInCentavos,
    );

  const updatedAt =
    isoDateValue(
      data.updatedAt,
    ) ??
    isoDateValue(
      data.completedAt,
    ) ??
    isoDateValue(
      data.createdAt,
    );

  const gatewayReason =
    nullableString(
      data.failureMessage,
    ) ??
    nullableString(
      data.failureCode,
    ) ??
    "Provider payout attempt failed.";

  const base = {
    id:
      `failed_payout:${document.id}`,
    kind:
      "failed_payout" as const,
    paymentId: null,
    providerId,
    settlementId,
    payoutAttemptId:
      payoutAttemptId ??
      document.id,
    status: "failed" as const,
    amountInCentavos: amount,
    formattedAmount:
      amount !== null
        ? formatCentavos(
            amount,
            "PHP",
          )
        : null,
    reason: gatewayReason,
    updatedAt,
    expectedUpdatedAtMillis: null,
  };

  if (
    data.schemaVersion !== 1 ||
    data.currency !== "PHP" ||
    data.gateway !== "paymongo" ||
    data.status !== "failed" ||
    !payoutAttemptId ||
    payoutAttemptId !==
      document.id ||
    !settlementId ||
    !earningId ||
    !providerId ||
    amount === null ||
    amount <= 0 ||
    !isAdminFinanceId(
      payoutAttemptId,
    ) ||
    !isAdminFinanceId(
      settlementId,
    )
  ) {
    return {
      ...base,
      recordState:
        "invalid",
      reason:
        "The failed payout record did not pass FEASTA finance validation.",
    };
  }

  const settlementSnapshot =
    await adminDb
      .collection(
        COLLECTIONS
          .providerSettlements,
      )
      .doc(settlementId)
      .get();

  if (!settlementSnapshot.exists) {
    return {
      ...base,
      recordState:
        "invalid",
      reason:
        "The settlement referenced by this failed payout was not found.",
    };
  }

  const settlementData =
    settlementSnapshot.data() ?? {};

  const storedSettlementId =
    nullableString(
      settlementData.settlementId,
    ) ??
    settlementSnapshot.id;

  const paymentId =
    nullableString(
      settlementData.paymentId,
    );

  const settlementEarningId =
    nullableString(
      settlementData.earningId,
    );

  const settlementProviderId =
    nullableString(
      settlementData.providerId,
    );

  if (
    settlementData.schemaVersion !== 1 ||
    settlementData.currency !== "PHP" ||
    storedSettlementId !==
      settlementId ||
    settlementEarningId !==
      earningId ||
    settlementProviderId !==
      providerId ||
    !paymentId ||
    !isAdminFinanceId(paymentId)
  ) {
    return {
      ...base,
      recordState:
        "invalid",
      reason:
        "The failed payout could not be linked safely to its settlement and payment.",
    };
  }

  return {
    ...base,
    recordState: "valid",
    paymentId,
  };
}

function mapReconciliationAttentionCandidate(
  document:
    QueryDocumentSnapshot<DocumentData>,
): AdminFinanceAttentionCandidate {
  const data =
    document.data();

  const settlementId =
    nullableString(
      data.settlementId,
    ) ??
    document.id;

  const paymentId =
    nullableString(
      data.paymentId,
    );

  const providerId =
    nullableString(
      data.providerId,
    );

  const amount =
    adminCentavos(
      data.netSettlementAmountInCentavos,
    );

  const updatedAt =
    isoDateValue(
      data.updatedAt,
    ) ??
    isoDateValue(
      data.createdAt,
    );

  const reason =
    nullableString(
      data.reconciliationReason,
    ) ??
    "Provider settlement requires reconciliation.";

  const valid =
    data.schemaVersion === 1 &&
    data.currency === "PHP" &&
    data.status ===
      "reconciliation_required" &&
    data.reconciliationRequired ===
      true &&
    Boolean(paymentId) &&
    Boolean(providerId) &&
    amount !== null &&
    isAdminFinanceId(
      settlementId,
    ) &&
    Boolean(
      paymentId &&
      isAdminFinanceId(
        paymentId,
      ),
    );

  return {
    id:
      `reconciliation:${document.id}`,
    kind:
      "reconciliation_required",
    recordState:
      valid
        ? "valid"
        : "invalid",
    paymentId:
      valid
        ? paymentId
        : null,
    providerId,
    settlementId,
    payoutAttemptId:
      nullableString(
        data.lastPayoutAttemptId,
      ),
    status:
      "reconciliation_required",
    amountInCentavos:
      amount,
    formattedAmount:
      amount !== null
        ? formatCentavos(
            amount,
            "PHP",
          )
        : null,
    reason:
      valid
        ? reason
        : "The reconciliation record did not pass FEASTA finance validation.",
    updatedAt,
    expectedUpdatedAtMillis: null,
  };
}

function attentionTimestamp(
  value: string | null,
): number {
  if (!value) {
    return 0;
  }

  const parsed =
    Date.parse(value);

  return Number.isFinite(parsed)
    ? parsed
    : 0;
}

export async function getAdminPaymentDetails(
  paymentId: string,
): Promise<AdminPaymentDetailsResult> {
  await requireAdmin();

  const normalizedPaymentId = paymentId.trim();

  if (!normalizedPaymentId) {
    throw new Error("The payment ID is required.");
  }

  const paymentReference = adminDb
    .collection(COLLECTIONS.payments)
    .doc(normalizedPaymentId);

  const paymentSnapshot = await paymentReference.get();

  if (!paymentSnapshot.exists) {
    throw new Error("The payment could not be found.");
  }

  const relations = await loadPaymentRelations([paymentSnapshot]);
  const payment = mapPaymentDocument(paymentSnapshot, relations);

  const [
    webhookSnapshot,
    auditSnapshot,
    providerFinance,
    payoutAccount,
  ] = await Promise.all([
    adminDb
      .collection(COLLECTIONS.webhookEvents)
      .where("paymentId", "==", payment.id)
      .orderBy("processedAt", "desc")
      .limit(DETAIL_HISTORY_LIMIT)
      .get(),

    adminDb
      .collection(COLLECTIONS.adminLogs)
      .where("targetCollection", "==", COLLECTIONS.payments)
      .where("targetId", "==", payment.id)
      .orderBy("createdAt", "desc")
      .limit(DETAIL_HISTORY_LIMIT)
      .get(),
      loadAdminPaymentProviderFinance(payment),

      loadAdminPaymentPayoutAccount(
        payment,
      ),
  ]);

  const bookingSnapshot = payment.mainEventId
    ? relations.bookings.get(payment.mainEventId)
    : undefined;

  const providerRequestSnapshot = payment.providerRequestId
    ? relations.providerRequests.get(payment.providerRequestId)
    : undefined;

  const bookingData = bookingSnapshot?.data() ?? {};
  const providerRequestData = providerRequestSnapshot?.data() ?? {};

  const details: AdminPaymentDetails = {
    payment,
    booking: {
      exists: bookingSnapshot?.exists === true,
      id: payment.mainEventId,
      bookingCode:
        nullableString(bookingData.bookingCode) ??
        nullableString(bookingData.referenceCode),
      eventType: nullableString(bookingData.eventType),
      eventDate: isoDateValue(bookingData.eventDate),
      status: nullableString(bookingData.status),
      paymentStatus: Array.isArray(bookingData.providerRequestIds) && bookingData.providerRequestIds.length === 1 &&
        bookingData.providerRequestIds[0] === payment.providerRequestId && hasBookingSettlement(providerRequestData)
        ? projectBookingPayment(providerRequestData) : nullableString(bookingData.paymentStatus),
    },
    providerRequest: {
      exists: providerRequestSnapshot?.exists === true,
      id: payment.providerRequestId,
      status: nullableString(providerRequestData.status),
      requestType:
        nullableString(providerRequestData.requestType) ??
        nullableString(providerRequestData.type),
    },
    financialSummary:
      mapAdminPaymentFinancialSummary({
        providerRequestSnapshot,
        payment,
      }),

    payoutAccount,

    providerFinance,
    webhooks: webhookSnapshot.docs.map(mapWebhookEvent),
    auditHistory: auditSnapshot.docs.map(mapAuditEntry),
  };

  return {details};
}

const ADMIN_REMAINING_BALANCE_STATUSES =
  new Set([
    "not_applicable",
    "not_due",
    "due_soon",
    "due",
    "grace_period",
    "overdue",
    "paid",
    "cancelled",
  ]);

const ADMIN_TAX_STATUSES =
  new Set([
    "non_vat",
    "vat_registered",
  ]);

const ADMIN_PROVIDER_TAX_VERIFICATION_STATUSES =
  new Set([
    "pending",
    "verified",
    "rejected",
  ]);

const ADMIN_PAYOUT_SETUP_STATUSES =
  new Set([
    "not_started",
    "onboarding",
    "action_required",
    "ready",
    "unavailable",
  ]);

const ADMIN_LINKED_ACCOUNT_TYPES =
  new Set([
    "consumer",
    "merchant",
  ]);

const ADMIN_SETTLEMENT_TRANSPORT_MODES =
  new Set([
    "disabled",
    "wallet_transfer",
    "workflow",
  ]);

function mapAdminPaymentFinancialSummary(
  input: {
    providerRequestSnapshot:
      DocumentSnapshot<DocumentData> |
      undefined;

    payment: AdminPayment;
  },
): AdminPaymentDetails["financialSummary"] {
  const document =
    input.providerRequestSnapshot;

  if (!document?.exists) {
    return emptyAdminPaymentFinancialSummary(
      "not_available",
    );
  }

  const data =
    document.data() ?? {};

  if (
    input.payment.providerRequestId &&
    document.id !==
      input.payment.providerRequestId
  ) {
    return emptyAdminPaymentFinancialSummary(
      "invalid",
    );
  }

  const storedProviderId =
    nullableString(
      data.providerId,
    );

  if (
    storedProviderId &&
    storedProviderId !==
      input.payment.providerId
  ) {
    return emptyAdminPaymentFinancialSummary(
      "invalid",
    );
  }

  const snapshot =
    recordValue(
      data.financialSnapshot,
    );

  const bookingValue =
    adminCentavos(
      snapshot.grossAmountInCentavos,
    );

  const commissionRate =
    adminBasisPointRate(
      snapshot
        .platformCommissionRateBps,
    );

  const platformVatRate =
    adminBasisPointRate(
      snapshot.platformVatRateBps,
    );

  const policyVersion =
    adminPositiveInteger(
      snapshot
        .financialPolicyVersion,
    );

  const platformTaxStatus =
    adminOptionalTaxStatus(
      snapshot.platformTaxStatus,
    );

  const providerTaxType =
    adminOptionalTaxStatus(
      snapshot.providerTaxType,
    );

  const providerTaxVerificationStatus =
    adminOptionalProviderTaxVerificationStatus(
      snapshot
        .providerTaxVerificationStatus,
    );

  if (
    snapshot.schemaVersion !== 1 ||
    snapshot.currency !== "PHP" ||
    bookingValue === null ||
    bookingValue <= 0 ||
    commissionRate === null ||
    platformVatRate === null ||
    policyVersion === null ||
    platformTaxStatus === null
  ) {
    return emptyAdminPaymentFinancialSummary(
      "invalid",
    );
  }

  const hasCollected =
    data.grossSettledAmountInCentavos !==
      undefined &&
    data.grossSettledAmountInCentavos !==
      null;

  const hasOutstanding =
    data.outstandingAmountInCentavos !==
      undefined &&
    data.outstandingAmountInCentavos !==
      null;

  const collected =
    hasCollected
      ? adminCentavos(
          data
            .grossSettledAmountInCentavos,
        )
      : null;

  const outstanding =
    hasOutstanding
      ? adminCentavos(
          data
            .outstandingAmountInCentavos,
        )
      : null;

  if (
    hasCollected !== hasOutstanding ||
    (hasCollected && collected === null) ||
    (hasOutstanding && outstanding === null) ||
    (
      collected !== null &&
      outstanding !== null &&
      collected + outstanding !==
        bookingValue
    )
  ) {
    return emptyAdminPaymentFinancialSummary(
      "invalid",
    );
  }

  const remainingBalanceStatusRaw =
    nullableString(
      data.remainingBalanceStatus,
    );

  if (
    remainingBalanceStatusRaw &&
    !ADMIN_REMAINING_BALANCE_STATUSES
      .has(
        remainingBalanceStatusRaw,
      )
  ) {
    return emptyAdminPaymentFinancialSummary(
      "invalid",
    );
  }

  const fullySettled =
    typeof data.fullySettled ===
      "boolean"
      ? data.fullySettled
      : null;

  if (
    data.fullySettled !== undefined &&
    data.fullySettled !== null &&
    fullySettled === null
  ) {
    return emptyAdminPaymentFinancialSummary(
      "invalid",
    );
  }

  const providerVatAccrued =
    adminOptionalCentavos(
      data
        .providerVatAccruedInCentavos,
    );

  const providerVatReversed =
    adminOptionalCentavos(
      data
        .providerVatReversedInCentavos,
    );

  const providerVatNet =
    adminOptionalCentavos(
      data
        .providerVatNetInCentavos,
    );

  const commissionAccrued =
    adminOptionalCentavos(
      data
        .commissionAccruedInCentavos,
    );

  const commissionReversed =
    adminOptionalCentavos(
      data
        .commissionReversedInCentavos,
    );

  const commissionEarned =
    adminOptionalCentavos(
      data
        .commissionEarnedInCentavos,
    );

  const platformVatAccrued =
    adminOptionalCentavos(
      data
        .platformVatAccruedInCentavos,
    );

  const platformVatReversed =
    adminOptionalCentavos(
      data
        .platformVatReversedInCentavos,
    );

  const platformVatNet =
    adminOptionalCentavos(
      data
        .platformVatNetInCentavos,
    );

  return {
    recordState: "valid",

    bookingValueInCentavos:
      bookingValue,

    collectedAmountInCentavos:
      collected,

    remainingCustomerBalanceInCentavos:
      outstanding,

    formattedBookingValue:
      formatCentavos(
        bookingValue,
        "PHP",
      ),

    formattedCollectedAmount:
      formatOptionalCentavos(
        collected,
      ),

    formattedRemainingCustomerBalance:
      formatOptionalCentavos(
        outstanding,
      ),

    remainingBalanceStatus:
      remainingBalanceStatusRaw as
        AdminPaymentDetails[
          "financialSummary"
        ]["remainingBalanceStatus"],

    remainingBalanceDueAt:
      isoDateValue(
        data.remainingBalanceDueAt,
      ),

    remainingBalanceGraceEndsAt:
      isoDateValue(
        data
          .remainingBalanceGraceEndsAt,
      ),

    fullySettled,

    providerTaxType,
    providerTaxVerificationStatus,

    providerVatAccruedInCentavos:
      providerVatAccrued,

    providerVatReversedInCentavos:
      providerVatReversed,

    providerVatNetInCentavos:
      providerVatNet,

    formattedProviderVatAccrued:
      formatOptionalCentavos(
        providerVatAccrued,
      ),

    formattedProviderVatReversed:
      formatOptionalCentavos(
        providerVatReversed,
      ),

    formattedProviderVatNet:
      formatOptionalCentavos(
        providerVatNet,
      ),

    platformCommissionRateBps:
      commissionRate,

    commissionAccruedInCentavos:
      commissionAccrued,

    commissionReversedInCentavos:
      commissionReversed,

    commissionEarnedInCentavos:
      commissionEarned,

    formattedCommissionAccrued:
      formatOptionalCentavos(
        commissionAccrued,
      ),

    formattedCommissionReversed:
      formatOptionalCentavos(
        commissionReversed,
      ),

    formattedCommissionEarned:
      formatOptionalCentavos(
        commissionEarned,
      ),

    platformTaxStatus,

    platformVatRateBps:
      platformVatRate,

    platformVatAccruedInCentavos:
      platformVatAccrued,

    platformVatReversedInCentavos:
      platformVatReversed,

    platformVatNetInCentavos:
      platformVatNet,

    formattedPlatformVatAccrued:
      formatOptionalCentavos(
        platformVatAccrued,
      ),

    formattedPlatformVatReversed:
      formatOptionalCentavos(
        platformVatReversed,
      ),

    formattedPlatformVatNet:
      formatOptionalCentavos(
        platformVatNet,
      ),

    financialPolicyVersion:
      policyVersion,
  };
}

async function loadAdminPaymentPayoutAccount(
  payment: AdminPayment,
): Promise<
  AdminPaymentDetails["payoutAccount"]
> {
  if (!payment.providerId) {
    return emptyAdminPaymentPayoutAccount(
      "invalid",
    );
  }

  const snapshot =
    await adminDb
      .collection(
        COLLECTIONS
          .providerPaymentAccounts,
      )
      .doc(payment.providerId)
      .get();

  if (!snapshot.exists) {
    return emptyAdminPaymentPayoutAccount(
      "not_available",
    );
  }

  const data =
    snapshot.data() ?? {};

  const setupStatus =
    nullableString(
      data.setupStatus,
    );

  const linkedAccountType =
    nullableString(
      data.linkedAccountType,
    );

  const transportMode =
    nullableString(
      data.settlementTransportMode,
    );

  if (
    data.schemaVersion !== 1 ||
    data.providerId !==
      payment.providerId ||
    !setupStatus ||
    !ADMIN_PAYOUT_SETUP_STATUSES
      .has(setupStatus) ||
    (
      linkedAccountType !== null &&
      !ADMIN_LINKED_ACCOUNT_TYPES
        .has(linkedAccountType)
    ) ||
    typeof data.payoutReady !==
      "boolean" ||
    !transportMode ||
    !ADMIN_SETTLEMENT_TRANSPORT_MODES
      .has(transportMode) ||
    typeof data
      .settlementTransportReady !==
      "boolean"
  ) {
    return emptyAdminPaymentPayoutAccount(
      "invalid",
    );
  }

  return {
    recordState: "valid",

    setupStatus:
      setupStatus as
        AdminPaymentDetails[
          "payoutAccount"
        ]["setupStatus"],

    linkedAccountType:
      linkedAccountType as
        AdminPaymentDetails[
          "payoutAccount"
        ]["linkedAccountType"],

    invitationStatus:
      nullableString(
        data.invitationStatus,
      ),

    activationStatus:
      nullableString(
        data.activationStatus,
      ),

    payoutReady:
      data.payoutReady,

    relationshipStatus:
      nullableString(
        data.relationshipStatus,
      ),

    settlementTransportMode:
      transportMode as
        AdminPaymentDetails[
          "payoutAccount"
        ]["settlementTransportMode"],

    settlementTransportReady:
      data
        .settlementTransportReady,

    updatedAt:
      isoDateValue(
        data.updatedAt,
      ),
  };
}

function emptyAdminPaymentFinancialSummary(
  recordState:
    AdminPaymentDetails[
      "financialSummary"
    ]["recordState"],
): AdminPaymentDetails["financialSummary"] {
  return {
    recordState,

    bookingValueInCentavos: null,
    collectedAmountInCentavos: null,
    remainingCustomerBalanceInCentavos:
      null,

    formattedBookingValue: null,
    formattedCollectedAmount: null,
    formattedRemainingCustomerBalance:
      null,

    remainingBalanceStatus: null,
    remainingBalanceDueAt: null,
    remainingBalanceGraceEndsAt: null,
    fullySettled: null,

    providerTaxType: null,
    providerTaxVerificationStatus:
      null,

    providerVatAccruedInCentavos:
      null,
    providerVatReversedInCentavos:
      null,
    providerVatNetInCentavos: null,

    formattedProviderVatAccrued:
      null,
    formattedProviderVatReversed:
      null,
    formattedProviderVatNet: null,

    platformCommissionRateBps: null,

    commissionAccruedInCentavos:
      null,
    commissionReversedInCentavos:
      null,
    commissionEarnedInCentavos:
      null,

    formattedCommissionAccrued:
      null,
    formattedCommissionReversed:
      null,
    formattedCommissionEarned:
      null,

    platformTaxStatus: null,
    platformVatRateBps: null,

    platformVatAccruedInCentavos:
      null,
    platformVatReversedInCentavos:
      null,
    platformVatNetInCentavos: null,

    formattedPlatformVatAccrued:
      null,
    formattedPlatformVatReversed:
      null,
    formattedPlatformVatNet: null,

    financialPolicyVersion: null,
  };
}

function emptyAdminPaymentPayoutAccount(
  recordState:
    AdminPaymentDetails[
      "payoutAccount"
    ]["recordState"],
): AdminPaymentDetails["payoutAccount"] {
  return {
    recordState,
    setupStatus: null,
    linkedAccountType: null,
    invitationStatus: null,
    activationStatus: null,
    payoutReady: null,
    relationshipStatus: null,
    settlementTransportMode: null,
    settlementTransportReady: null,
    updatedAt: null,
  };
}

function adminOptionalCentavos(
  value: unknown,
): number | null {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  return adminCentavos(value);
}

function formatOptionalCentavos(
  value: number | null,
): string | null {
  return value === null
    ? null
    : formatCentavos(
        value,
        "PHP",
      );
}

function adminBasisPointRate(
  value: unknown,
): number | null {
  return Number.isSafeInteger(value) &&
    (value as number) >= 0 &&
    (value as number) <= 10_000
    ? value as number
    : null;
}

function adminPositiveInteger(
  value: unknown,
): number | null {
  return Number.isSafeInteger(value) &&
    (value as number) >= 1
    ? value as number
    : null;
}

function adminOptionalTaxStatus(
  value: unknown,
): AdminPaymentDetails[
  "financialSummary"
]["providerTaxType"] {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  return typeof value === "string" &&
    ADMIN_TAX_STATUSES.has(value)
    ? value as
        AdminPaymentDetails[
          "financialSummary"
        ]["providerTaxType"]
    : null;
}

function adminOptionalProviderTaxVerificationStatus(
  value: unknown,
): AdminPaymentDetails[
  "financialSummary"
]["providerTaxVerificationStatus"] {
  if (
    value === undefined ||
    value === null
  ) {
    return null;
  }

  return typeof value === "string" &&
    ADMIN_PROVIDER_TAX_VERIFICATION_STATUSES
      .has(value)
    ? value as
        AdminPaymentDetails[
          "financialSummary"
        ]["providerTaxVerificationStatus"]
    : null;
}
const ADMIN_PROVIDER_EARNING_STATUSES =
  new Set([
    "pending",
    "available",
    "paid",
    "reversed",
  ]);

const ADMIN_PROVIDER_SETTLEMENT_STATUSES =
  new Set([
    "awaiting_availability",
    "ready",
    "reserved",
    "processing",
    "paid",
    "reconciliation_required",
    "cancelled",
  ]);

const ADMIN_PROVIDER_PAYOUT_ATTEMPT_STATUSES =
  new Set([
    "reserved",
    "dispatching",
    "submitted",
    "processing",
    "succeeded",
    "failed",
    "ambiguous",
  ]);
async function loadAdminPaymentProviderFinance(
  payment: AdminPayment,
): Promise<AdminPaymentProviderFinance> {
  const paymentIds =
    [...new Set(
      [
        payment.id,
        payment.paymentId,
      ]
        .map((value) =>
          value.trim(),
        )
        .filter(Boolean),
    )];

  const earningsReference =
    adminDb.collection(
      "providerEarnings",
    );

  const settlementsReference =
    adminDb.collection(
      "providerSettlements",
    );

  const earningPromise =
    paymentIds.length === 1
      ? earningsReference
          .where(
            "paymentId",
            "==",
            paymentIds[0],
          )
          .limit(2)
          .get()
      : earningsReference
          .where(
            "paymentId",
            "in",
            paymentIds,
          )
          .limit(3)
          .get();

  const settlementPromise =
    paymentIds.length === 1
      ? settlementsReference
          .where(
            "paymentId",
            "==",
            paymentIds[0],
          )
          .limit(2)
          .get()
      : settlementsReference
          .where(
            "paymentId",
            "in",
            paymentIds,
          )
          .limit(3)
          .get();

  const [
    earningSnapshot,
    settlementSnapshot,
  ] =
    await Promise.all([
      earningPromise,
      settlementPromise,
    ]);

  const earning =
    mapAdminProviderEarning(
      earningSnapshot.docs,
      payment,
      paymentIds,
    );

  const settlement =
    mapAdminProviderSettlement(
      settlementSnapshot.docs,
      payment,
      paymentIds,
      earning,
    );

  const payoutAttempts =
    await loadAdminProviderPayoutAttempts({
      settlement,
      payment,
    });

  return {
    earning,
    settlement,
    payoutAttempts,
  };
}

async function loadAdminProviderPayoutAttempts(
  input: {
    settlement:
      AdminPaymentProviderFinance[
        "settlement"
      ];
    payment: AdminPayment;
  },
): Promise<
  AdminPaymentProviderFinance[
    "payoutAttempts"
  ]
> {
  const settlement =
    input.settlement;

  if (
    settlement.recordState !== "valid" ||
    !settlement.settlementId ||
    !settlement.earningId
  ) {
    return {
      active:
        emptyAdminProviderPayoutAttempt(
          "not_referenced",
          null,
        ),

      last:
        emptyAdminProviderPayoutAttempt(
          "not_referenced",
          null,
        ),
    };
  }

  const activeId =
    settlement.activePayoutAttemptId;

  const lastId =
    settlement.lastPayoutAttemptId;

  const referencedIds =
    [...new Set(
      [
        activeId,
        lastId,
      ].filter(
        (value): value is string =>
          Boolean(value),
      ),
    )];

  const safeIds =
    referencedIds.filter(
      isAdminFinanceId,
    );

  const snapshots =
    await Promise.all(
      safeIds.map(
        async (attemptId) => [
          attemptId,
          await adminDb
            .collection(
              "providerPayoutAttempts",
            )
            .doc(attemptId)
            .get(),
        ] as const,
      ),
    );

  const byId =
    new Map(snapshots);

  const mapReference = (
    attemptId: string | null,
  ) => {
    if (!attemptId) {
      return emptyAdminProviderPayoutAttempt(
        "not_referenced",
        null,
      );
    }

    if (!isAdminFinanceId(attemptId)) {
      return emptyAdminProviderPayoutAttempt(
        "invalid",
        attemptId,
      );
    }

    const document =
      byId.get(attemptId);

    if (!document?.exists) {
      return emptyAdminProviderPayoutAttempt(
        "not_found",
        attemptId,
      );
    }

    return mapAdminProviderPayoutAttempt(
      document,
      attemptId,
      settlement,
      input.payment,
    );
  };

  return {
    active:
      mapReference(activeId),

    last:
      mapReference(lastId),
  };
}

function mapAdminProviderPayoutAttempt(
  document:
    DocumentSnapshot<DocumentData>,

  expectedAttemptId: string,

  settlement:
    AdminPaymentProviderFinance[
      "settlement"
    ],

  payment: AdminPayment,
): AdminPaymentProviderFinance[
  "payoutAttempts"
]["active"] {
  const data =
    document.data() ?? {};

  const payoutAttemptId =
    nullableString(
      data.payoutAttemptId,
    );

  const settlementId =
    nullableString(
      data.settlementId,
    );

  const earningId =
    nullableString(
      data.earningId,
    );

  const providerId =
    nullableString(
      data.providerId,
    );

  const status =
    nullableString(
      data.status,
    );

  const amount =
    adminCentavos(
      data.amountInCentavos,
    );

  const gatewayResourceId =
    adminOptionalFinanceText(
      data.gatewayResourceId,
    );

  const failureCode =
    adminOptionalFinanceText(
      data.failureCode,
    );

  const failureMessage =
    adminOptionalFinanceText(
      data.failureMessage,
    );

  if (
    data.schemaVersion !== 1 ||
    data.currency !== "PHP" ||
    data.gateway !== "paymongo" ||
    document.id !==
      expectedAttemptId ||
    payoutAttemptId !==
      expectedAttemptId ||
    settlementId !==
      settlement.settlementId ||
    earningId !==
      settlement.earningId ||
    !payment.providerId ||
    providerId !==
      payment.providerId ||
    amount === null ||
    amount <= 0 ||
    !status ||
    !ADMIN_PROVIDER_PAYOUT_ATTEMPT_STATUSES
      .has(status) ||
    !gatewayResourceId.valid ||
    !failureCode.valid ||
    !failureMessage.valid
  ) {
    return emptyAdminProviderPayoutAttempt(
      "invalid",
      expectedAttemptId,
    );
  }

  return {
    recordState: "valid",

    payoutAttemptId,
    settlementId,
    earningId,
    providerId,

    amountInCentavos:
      amount,

    formattedAmount:
      formatCentavos(
        amount,
        "PHP",
      ),

    status:
      status as
        AdminPaymentProviderFinance[
          "payoutAttempts"
        ]["active"]["status"],

    gateway: "paymongo",

    gatewayResourceId:
      gatewayResourceId.value,

    failureCode:
      failureCode.value,

    failureMessage:
      failureMessage.value,

    createdAt:
      isoDateValue(
        data.createdAt,
      ),

    updatedAt:
      isoDateValue(
        data.updatedAt,
      ),

    submittedAt:
      isoDateValue(
        data.submittedAt,
      ),

    completedAt:
      isoDateValue(
        data.completedAt,
      ),
  };
}

function emptyAdminProviderPayoutAttempt(
  recordState:
    AdminPaymentProviderFinance[
      "payoutAttempts"
    ]["active"]["recordState"],

  payoutAttemptId:
    string | null,
): AdminPaymentProviderFinance[
  "payoutAttempts"
]["active"] {
  return {
    recordState,

    payoutAttemptId,
    settlementId: null,
    earningId: null,
    providerId: null,

    amountInCentavos: null,
    formattedAmount: null,

    status: null,

    gateway: null,
    gatewayResourceId: null,

    failureCode: null,
    failureMessage: null,

    createdAt: null,
    updatedAt: null,
    submittedAt: null,
    completedAt: null,
  };
}

function adminOptionalFinanceText(
  value: unknown,
): {
  valid: boolean;
  value: string | null;
} {
  if (
    value === null ||
    value === undefined
  ) {
    return {
      valid: true,
      value: null,
    };
  }

  if (typeof value !== "string") {
    return {
      valid: false,
      value: null,
    };
  }

  const normalized =
    value.trim();

  return {
    valid: true,
    value:
      normalized.length > 0
        ? normalized
        : null,
  };
}

function isAdminFinanceId(
  value: string,
): boolean {
  return /^[A-Za-z0-9:_-]{1,220}$/u
    .test(value);
}
function mapAdminProviderEarning(
  documents:
    readonly DocumentSnapshot<DocumentData>[],
  payment: AdminPayment,
  paymentIds: readonly string[],
): AdminPaymentProviderFinance["earning"] {
  if (documents.length === 0) {
    return emptyAdminProviderEarning(
      "not_found",
    );
  }

  if (documents.length !== 1) {
    return emptyAdminProviderEarning(
      "ambiguous",
    );
  }

  const document =
    documents[0];

  const data =
    document.data() ?? {};

  const paymentId =
    nullableString(
      data.paymentId,
    );

  const providerRequestId =
    nullableString(
      data.providerRequestId,
    );

  const mainEventId =
    nullableString(
      data.mainEventId,
    );

  const providerId =
    nullableString(
      data.providerId,
    );

  const status =
    nullableString(
      data.status,
    );

  if (
    data.schemaVersion !== 1 ||
    !paymentId ||
    !paymentIds.includes(
      paymentId,
    ) ||
    providerId !==
      payment.providerId ||
    (
      payment.providerRequestId &&
      providerRequestId !==
        payment.providerRequestId
    ) ||
    (
      payment.mainEventId &&
      mainEventId !==
        payment.mainEventId
    ) ||
    !status ||
    !ADMIN_PROVIDER_EARNING_STATUSES
      .has(status)
  ) {
    return emptyAdminProviderEarning(
      "invalid",
    );
  }

  const earningAmount =
    adminCentavos(
      data.earningAmountInCentavos,
    );

  const pendingAmount =
    adminCentavos(
      data.pendingAmountInCentavos,
    );

  const availableAmount =
    adminCentavos(
      data.availableAmountInCentavos,
    );

  const paidAmount =
    adminCentavos(
      data.paidAmountInCentavos,
    );

  const reversedAmount =
    adminCentavos(
      data.reversedAmountInCentavos,
    );

  if (
    earningAmount === null ||
    pendingAmount === null ||
    availableAmount === null ||
    paidAmount === null ||
    reversedAmount === null
  ) {
    return emptyAdminProviderEarning(
      "invalid",
    );
  }

  const bucketTotal =
    pendingAmount +
    availableAmount +
    paidAmount +
    reversedAmount;

  if (
    !Number.isSafeInteger(
      bucketTotal,
    ) ||
    bucketTotal !==
      earningAmount
  ) {
    return emptyAdminProviderEarning(
      "invalid",
    );
  }

  return {
    recordState: "valid",

    earningId:
      nullableString(
        data.earningId,
      ) ??
      document.id,

    paymentId,
    providerRequestId,
    mainEventId,

    status:
      status as
        AdminPaymentProviderFinance[
          "earning"
        ]["status"],

    earningAmountInCentavos:
      earningAmount,

    pendingAmountInCentavos:
      pendingAmount,

    availableAmountInCentavos:
      availableAmount,

    paidAmountInCentavos:
      paidAmount,

    reversedAmountInCentavos:
      reversedAmount,

    formattedEarningAmount:
      formatCentavos(
        earningAmount,
        "PHP",
      ),

    formattedPendingAmount:
      formatCentavos(
        pendingAmount,
        "PHP",
      ),

    formattedAvailableAmount:
      formatCentavos(
        availableAmount,
        "PHP",
      ),

    formattedPaidAmount:
      formatCentavos(
        paidAmount,
        "PHP",
      ),

    formattedReversedAmount:
      formatCentavos(
        reversedAmount,
        "PHP",
      ),

    createdAt:
      isoDateValue(
        data.createdAt,
      ),

    updatedAt:
      isoDateValue(
        data.updatedAt,
      ),
  };
}

function mapAdminProviderSettlement(
  documents:
    readonly DocumentSnapshot<DocumentData>[],
  payment: AdminPayment,
  paymentIds: readonly string[],
  earning:
    AdminPaymentProviderFinance["earning"],
): AdminPaymentProviderFinance["settlement"] {
  if (documents.length === 0) {
    return emptyAdminProviderSettlement(
      "not_found",
    );
  }

  if (documents.length !== 1) {
    return emptyAdminProviderSettlement(
      "ambiguous",
    );
  }

  const document =
    documents[0];

  const data =
    document.data() ?? {};

  const paymentId =
    nullableString(
      data.paymentId,
    );

  const providerRequestId =
    nullableString(
      data.providerRequestId,
    );

  const mainEventId =
    nullableString(
      data.mainEventId,
    );

  const providerId =
    nullableString(
      data.providerId,
    );

  const earningId =
    nullableString(
      data.earningId,
    );

  const status =
    nullableString(
      data.status,
    );

  const reconciliationRequired =
    typeof data.reconciliationRequired ===
    "boolean"
      ? data.reconciliationRequired
      : null;

  if (
    data.schemaVersion !== 1 ||
    data.currency !== "PHP" ||
    !paymentId ||
    !paymentIds.includes(
      paymentId,
    ) ||
    providerId !==
      payment.providerId ||
    (
      payment.providerRequestId &&
      providerRequestId !==
        payment.providerRequestId
    ) ||
    (
      payment.mainEventId &&
      mainEventId !==
        payment.mainEventId
    ) ||
    (
      earning.recordState ===
        "valid" &&
      earning.earningId &&
      earningId !==
        earning.earningId
    ) ||
    !status ||
    !ADMIN_PROVIDER_SETTLEMENT_STATUSES
      .has(status) ||
    reconciliationRequired === null
  ) {
    return emptyAdminProviderSettlement(
      "invalid",
    );
  }

  const netAmount =
    adminCentavos(
      data.netSettlementAmountInCentavos,
    );

  const reservedAmount =
    adminCentavos(
      data.reservedAmountInCentavos,
    );

  const paidOutAmount =
    adminCentavos(
      data.paidOutAmountInCentavos,
    );

  if (
    netAmount === null ||
    reservedAmount === null ||
    paidOutAmount === null ||
    reservedAmount >
      netAmount ||
    paidOutAmount >
      netAmount ||
    reservedAmount +
      paidOutAmount >
      netAmount
  ) {
    return emptyAdminProviderSettlement(
      "invalid",
    );
  }

  return {
    recordState: "valid",

    settlementId:
      nullableString(
        data.settlementId,
      ) ??
      document.id,

    earningId,
    paymentId,
    providerRequestId,
    mainEventId,

    status:
      status as
        AdminPaymentProviderFinance[
          "settlement"
        ]["status"],

    netSettlementAmountInCentavos:
      netAmount,

    reservedAmountInCentavos:
      reservedAmount,

    paidOutAmountInCentavos:
      paidOutAmount,

    formattedNetSettlementAmount:
      formatCentavos(
        netAmount,
        "PHP",
      ),

    formattedReservedAmount:
      formatCentavos(
        reservedAmount,
        "PHP",
      ),

    formattedPaidOutAmount:
      formatCentavos(
        paidOutAmount,
        "PHP",
      ),

    reconciliationRequired,

    reconciliationReason:
      nullableString(
        data.reconciliationReason,
      ),

    activePayoutAttemptId:
      nullableString(
        data.activePayoutAttemptId,
      ),

    lastPayoutAttemptId:
      nullableString(
        data.lastPayoutAttemptId,
      ),

    createdAt:
      isoDateValue(
        data.createdAt,
      ),

    updatedAt:
      isoDateValue(
        data.updatedAt,
      ),

    paidOutAt:
      isoDateValue(
        data.paidOutAt,
      ),
  };
}

function emptyAdminProviderEarning(
  recordState:
    AdminPaymentProviderFinance[
      "earning"
    ]["recordState"],
): AdminPaymentProviderFinance["earning"] {
  return {
    recordState,

    earningId: null,
    paymentId: null,
    providerRequestId: null,
    mainEventId: null,

    status: null,

    earningAmountInCentavos: null,
    pendingAmountInCentavos: null,
    availableAmountInCentavos: null,
    paidAmountInCentavos: null,
    reversedAmountInCentavos: null,

    formattedEarningAmount: null,
    formattedPendingAmount: null,
    formattedAvailableAmount: null,
    formattedPaidAmount: null,
    formattedReversedAmount: null,

    createdAt: null,
    updatedAt: null,
  };
}

function emptyAdminProviderSettlement(
  recordState:
    AdminPaymentProviderFinance[
      "settlement"
    ]["recordState"],
): AdminPaymentProviderFinance["settlement"] {
  return {
    recordState,

    settlementId: null,
    earningId: null,
    paymentId: null,
    providerRequestId: null,
    mainEventId: null,

    status: null,

    netSettlementAmountInCentavos: null,
    reservedAmountInCentavos: null,
    paidOutAmountInCentavos: null,

    formattedNetSettlementAmount: null,
    formattedReservedAmount: null,
    formattedPaidOutAmount: null,

    reconciliationRequired: null,
    reconciliationReason: null,

    activePayoutAttemptId: null,
    lastPayoutAttemptId: null,

    createdAt: null,
    updatedAt: null,
    paidOutAt: null,
  };
}

function resolveCompanyAdvanceAmounts(
  requestData: Record<string, unknown>,
  booking: Record<string, unknown>,
): {
  grossAmountInCentavos: number;
  commissionAmountInCentavos: number;
  providerNetAmountInCentavos: number;
} {
  const storedGross = adminCentavos(requestData.grossAmountInCentavos);
  const storedCommission = adminCentavos(requestData.commissionAmountInCentavos);
  const storedNet = adminCentavos(requestData.providerNetAmountInCentavos);

  const bookingGross =
    adminCentavos(booking.grossSettledAmountInCentavos) ??
    adminCentavos(
      booking.financialSnapshot &&
        typeof booking.financialSnapshot === "object" &&
        !Array.isArray(booking.financialSnapshot)
        ? (booking.financialSnapshot as {grossAmountInCentavos?: unknown})
            .grossAmountInCentavos
        : null,
    ) ??
    (typeof booking.amount === "number" && Number.isFinite(booking.amount)
      ? Math.round(booking.amount * 100)
      : null);

  const bookingCommission =
    adminCentavos(booking.commissionAccruedInCentavos) ??
    adminCentavos(
      booking.financialSnapshot &&
        typeof booking.financialSnapshot === "object" &&
        !Array.isArray(booking.financialSnapshot)
        ? (booking.financialSnapshot as {
            platformCommissionTotalInCentavos?: unknown;
          }).platformCommissionTotalInCentavos
        : null,
    ) ??
    0;

  const gross = storedGross ?? bookingGross ?? 0;
  const commission = storedCommission ?? bookingCommission;
  const providerNet =
    storedNet ??
    (gross > 0 && commission >= 0 && commission <= gross
      ? gross - commission
      : 0);

  return {
    grossAmountInCentavos: gross > 0 ? gross : 0,
    commissionAmountInCentavos:
      commission >= 0 && (gross <= 0 || commission <= gross) ? commission : 0,
    providerNetAmountInCentavos: providerNet > 0 ? providerNet : 0,
  };
}

function adminCentavos(
  value: unknown,
): number | null {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
  )
    ? value
    : null;
}
function normalizeFilters(input: AdminPaymentFilters): NormalizedFilters {
  const requestedSortField = isSortField(input.sortField)
    ? input.sortField
    : "createdAt";

  return {
    search: stringValue(input.search).slice(0, 128),
    status:
      input.status === "all" || isPaymentStatus(input.status)
        ? input.status
        : "all",
    paymentType:
      input.paymentType === "all" || input.paymentType === "full" || isPaymentType(input.paymentType)
        ? input.paymentType
        : "all",
    date: isDateFilter(input.date) ? input.date : "all",
    issue:
      input.issue === "with_issues" ||
      input.issue === "without_issues"
        ? input.issue
        : "all",
    sortField: requestedSortField,
    sortDirection:
      input.sortDirection === "ascending"
        ? "ascending"
        : "descending",
    pageSize: Math.min(
      MAX_PAGE_SIZE,
      Math.max(
        1,
        Number.isSafeInteger(input.pageSize)
          ? input.pageSize
          : DEFAULT_PAGE_SIZE,
      ),
    ),
    cursor: nullableString(input.cursor),
  };
}

function resolveSortField(
  filters: NormalizedFilters,
): AdminPaymentSortField {
  if (filters.date !== "all") {
    return "createdAt";
  }

  if (
    filters.sortField === "paidAt" &&
    filters.status !== "paid" &&
    filters.status !== "refunded"
  ) {
    return "createdAt";
  }

  return filters.sortField;
}

function applyPaymentFilters(
  initialQuery: Query<DocumentData>,
  filters: NormalizedFilters,
): Query<DocumentData> {
  let query = initialQuery;

  if (filters.status !== "all") {
    query = query.where("status", "==", filters.status);
  }

  // Firestore stores full upfront payments as provider_down_payment.
  // Use the existing indexed paymentType query, then distinguish paymentChoice.
  const storedType = filters.paymentType === "full"
    ? "provider_down_payment"
    : filters.paymentType;
  if (storedType !== "all") {
    query = query.where("paymentType", "==", storedType);
  }

  const range = getDateRange(filters.date);

  if (range.start) {
    query = query.where(
      "createdAt",
      ">=",
      Timestamp.fromDate(range.start),
    );
  }

  if (range.end) {
    query = query.where(
      "createdAt",
      "<",
      Timestamp.fromDate(range.end),
    );
  }

  return query;
}

async function searchPaymentDocuments(
  search: string,
): Promise<DocumentSnapshot<DocumentData>[]> {
  // Booking and request references use a bounded prefix. PayMongo resource
  // IDs stay exact so a short prefix does not become a gateway-id search.
  const collection = adminDb.collection(COLLECTIONS.payments);

  const [directSnapshot, bookingId, mainEventId, providerRequestId, gatewayId] =
    await Promise.all([
      collection.doc(search).get(),
      collection
        .where("bookingId", ">=", search)
        .where("bookingId", "<=", search + "\uf8ff")
        .orderBy("bookingId")
        .limit(SEARCH_RESULT_LIMIT)
        .get(),
      collection
        .where("mainEventId", ">=", search)
        .where("mainEventId", "<=", search + "\uf8ff")
        .orderBy("mainEventId")
        .limit(SEARCH_RESULT_LIMIT)
        .get(),
      collection
        .where("providerRequestId", ">=", search)
        .where("providerRequestId", "<=", search + "\uf8ff")
        .orderBy("providerRequestId")
        .limit(SEARCH_RESULT_LIMIT)
        .get(),
      collection
        .where("paymongoResourceId", "==", search)
        .limit(SEARCH_RESULT_LIMIT)
        .get(),
    ]);

  const documents = new Map<string, DocumentSnapshot<DocumentData>>();

  for (const snapshot of [
    bookingId,
    mainEventId,
    providerRequestId,
    gatewayId,
  ]) {
    for (const document of snapshot.docs) {
      documents.set(document.id, document);
    }
  }

  if (directSnapshot.exists) {
    documents.set(directSnapshot.id, directSnapshot);
  }

  return [...documents.values()].slice(0, SEARCH_RESULT_LIMIT);
}

async function loadPaymentRelations(
  paymentDocuments: readonly DocumentSnapshot<DocumentData>[],
): Promise<PaymentRelations> {
  const bookingIds = new Set<string>();
  const providerRequestIds = new Set<string>();
  const providerIds = new Set<string>();
  const customerIds = new Set<string>();

  for (const document of paymentDocuments) {
    const data = document.data() ?? {};
    const bookingId =
      nullableString(data.mainEventId) ??
      nullableString(data.bookingId);
    const providerRequestId = nullableString(data.providerRequestId);
    const providerId = nullableString(data.providerId);
    const customerId = nullableString(data.customerId);

    if (bookingId) bookingIds.add(bookingId);
    if (providerRequestId) providerRequestIds.add(providerRequestId);
    if (providerId) providerIds.add(providerId);
    if (customerId) customerIds.add(customerId);
  }

  const [bookings, providerRequests, providers, users] = await Promise.all([
    loadDocumentsById(COLLECTIONS.mainEvents, [...bookingIds]),
    loadDocumentsById(
      COLLECTIONS.providerRequests,
      [...providerRequestIds],
    ),
    loadDocumentsById(COLLECTIONS.providers, [...providerIds]),
    loadDocumentsById(COLLECTIONS.users, [...customerIds]),
  ]);

  return {bookings, providerRequests, providers, users};
}

async function loadDocumentsById(
  collectionName: string,
  ids: readonly string[],
): Promise<Map<string, DocumentSnapshot<DocumentData>>> {
  const result = new Map<string, DocumentSnapshot<DocumentData>>();

  for (const chunk of chunkValues([...new Set(ids)], 30)) {
    if (chunk.length === 0) continue;

    const snapshot = await adminDb
      .collection(collectionName)
      .where(FieldPath.documentId(), "in", chunk)
      .get();

    for (const document of snapshot.docs) {
      result.set(document.id, document);
    }
  }

  return result;
}

function mapPaymentDocument(
  document: DocumentSnapshot<DocumentData>,
  relations: PaymentRelations,
): AdminPayment {
  const data = document.data() ?? {};
  const bookingId =
    nullableString(data.mainEventId) ??
    nullableString(data.bookingId) ??
    "";
  const providerRequestId = nullableString(data.providerRequestId);
  const providerId = nullableString(data.providerId) ?? "";
  const customerId = nullableString(data.customerId) ?? "";

  const bookingData = relations.bookings.get(bookingId)?.data() ?? {};
  const providerRequestData =
    providerRequestId
      ? relations.providerRequests.get(providerRequestId)?.data() ?? {}
      : {};
  const bookingPolicy = bookingPolicyV3Presentation(providerRequestData);
  const providerData = relations.providers.get(providerId)?.data() ?? {};
  const customerData = relations.users.get(customerId)?.data() ?? {};

  const status = paymentStatus(data.status);
  const amountInCentavos = canonicalAmountInCentavos(data);
  const currency = stringValue(data.currency).toUpperCase() || "PHP";
  const updatedAt = dateValue(data.updatedAt) ?? dateValue(data.createdAt);
  const refundRequestedAt = dateValue(data.refundRequestedAt);

  const issues: AdminPaymentIssue[] = [];

  if (amountInCentavos <= 0) {
    issues.push("invalid_amount");
  }

  if (!relations.bookings.has(bookingId)) {
    issues.push("missing_booking");
  }

  if (
    !providerRequestId ||
    !relations.providerRequests.has(providerRequestId)
  ) {
    issues.push("missing_provider_request");
  }

  if (!providerId || !relations.providers.has(providerId)) {
    issues.push("missing_provider");
  }

  const gatewayResourceId = nullableString(data.paymongoResourceId);

  if (
    (status === "paid" || status === "refunded") &&
    !gatewayResourceId
  ) {
    issues.push("missing_gateway_reference");
  }

  if (
    status === "processing" &&
    updatedAt &&
    Date.now() - updatedAt.getTime() >= PROCESSING_STALE_MS
  ) {
    issues.push("stale_processing");
  }

  const bookingPaymentStatus = hasBookingSettlement(providerRequestData)
    ? projectBookingPayment(providerRequestData)
    : nullableString(bookingData.paymentStatus);
  const requestFinancial = providerRequestData.financialSnapshot;
  const customInitial =
    typeof providerRequestData.customInitialAmountInCentavos === "number" &&
    Number.isSafeInteger(providerRequestData.customInitialAmountInCentavos) &&
    providerRequestData.customInitialAmountInCentavos > 0
      ? providerRequestData.customInitialAmountInCentavos
      : null;
  const expectedObligationAmount = data.paymentChoice === "minimum"
    ? (customInitial ?? requestFinancial?.requiredUpfrontAmountInCentavos)
    : data.paymentChoice === "full"
      ? requestFinancial?.grossAmountInCentavos
      : data.paymentChoice === "remaining_balance"
        ? (
            customInitial !== null &&
            typeof requestFinancial?.grossAmountInCentavos === "number"
              ? Math.max(0, requestFinancial.grossAmountInCentavos - customInitial)
              : requestFinancial?.remainingBalanceInCentavos
          )
        : null;
  const invalidSettlementRelation = hasBookingSettlement(providerRequestData) && (
    providerRequestData.mainEventId !== bookingId || providerRequestData.customerId !== customerId ||
    providerRequestData.providerId !== providerId ||
    !Array.isArray(bookingData.providerRequestIds) || !bookingData.providerRequestIds.includes(providerRequestId) ||
    ![providerRequestData.initialPaymentId, providerRequestData.remainingBalancePaymentId, providerRequestData.paymentId].includes(document.id) ||
    amountInCentavos > Number(providerRequestData.grossSettledAmountInCentavos) ||
    (data.paymentChoice != null && amountInCentavos !== expectedObligationAmount)
  );

  if (
    bookingPaymentStatusMismatch(relations.bookings.has(bookingId), status, bookingPaymentStatus) ||
    (status === "paid" && invalidSettlementRelation)
  ) {
    issues.push("booking_status_mismatch");
  }

  if (refundRequestedAt && status === "paid") {
    issues.push("refund_awaiting_webhook");
  }

  return {
    id: document.id,
    paymentId: nullableString(data.paymentId) ?? document.id,
    bookingPolicy,
    bookingId:
      nullableString(data.bookingId) ??
      bookingId,
    mainEventId: bookingId,
    bookingCode:
      nullableString(bookingData.bookingCode) ??
      nullableString(bookingData.referenceCode),
    providerRequestId,
    customerId,
    customerName: personName(customerData, "Unknown customer"),
    customerEmail: nullableString(customerData.email),
    providerId,
    providerName:
      nullableString(providerData.businessName) ??
      nullableString(providerRequestData.providerName) ??
      "Unknown provider",
    amountInCentavos,
    formattedAmount: formatCentavos(amountInCentavos, currency),
    commissionAmountInCentavos: (() => {
      if (
        data.financialLedgerSchemaVersion !== 1 ||
        data.financialLedgerEntryId !== document.id ||
        currency !== "PHP"
      ) {
        return null;
      }
      const commission = adminCentavos(data.commissionAccruedInCentavos);
      return commission !== null &&
        commission >= 0 &&
        commission <= amountInCentavos
        ? commission
        : null;
    })(),
    formattedCommissionAmount: (() => {
      if (
        data.financialLedgerSchemaVersion !== 1 ||
        data.financialLedgerEntryId !== document.id ||
        currency !== "PHP"
      ) {
        return null;
      }
      const commission = adminCentavos(data.commissionAccruedInCentavos);
      return commission !== null &&
        commission >= 0 &&
        commission <= amountInCentavos
        ? formatCentavos(commission, currency)
        : null;
    })(),
    currency,
    paymentType: paymentType(data.paymentType),
    paymentChoice: data.paymentChoice === "full" || data.paymentChoice === "minimum" || data.paymentChoice === "remaining_balance"
      ? data.paymentChoice : null,
    paymentMethodType: nullableString(data.paymentMethodType),
    gateway: paymentGateway(data.gateway),
    status,
    gatewayResourceId,
    gatewayCheckoutId: nullableString(data.paymongoCheckoutId),
    createdAt: isoDateValue(data.createdAt),
    updatedAt: isoDateValue(data.updatedAt),
    paidAt: isoDateValue(data.paidAt),
    failedAt: isoDateValue(data.failedAt),
    expiredAt: isoDateValue(data.expiredAt),
    refundedAt:
      isoDateValue(data.refundedAt) ??
      isoDateValue(data.lastRefundCompletedAt),
    refundedAmountFormatted: (() => {
      const accounting = bookingPaymentAccounting({
        status,
        amountInCentavos,
        refundedAmountInCentavos: data.refundedAmountInCentavos,
      });
      return accounting && accounting.refunded > 0
        ? formatCentavos(accounting.refunded, currency)
        : null;
    })(),
    refundPending: data.refundStatus === "requested" || data.refundStatus === "processing",
    lastWebhookEventId: nullableString(data.lastWebhookEventId),
    issues: [...new Set(issues)],
    refundEligibility: refundEligibility({
      status,
      amountInCentavos,
      currency,
      gatewayResourceId,
      refundRequested:
        refundRequestedAt !== null,
    }),
  };
}

function refundEligibility(input: {
  status: PaymentStatus;
  amountInCentavos: number;
  currency: string;
  gatewayResourceId: string | null;
  refundRequested: boolean;
}): AdminPaymentRefundEligibility {
  if (input.status === "refunded") {
    return {
      eligible: false,
      reason: "already_refunded",
    };
  }

  if (
    input.status === "paid" &&
    input.refundRequested
  ) {
    return {
      eligible: false,
      reason: "refund_pending",
    };
  }

  if (input.status !== "paid") {
    return {
      eligible: false,
      reason: "not_paid",
    };
  }

  if (!input.gatewayResourceId) {
    return {
      eligible: false,
      reason:
        "missing_gateway_reference",
    };
  }

  if (
    !Number.isSafeInteger(
      input.amountInCentavos,
    ) ||
    input.amountInCentavos <= 0
  ) {
    return {
      eligible: false,
      reason: "invalid_amount",
    };
  }

  if (input.currency !== "PHP") {
    return {
      eligible: false,
      reason: "invalid_currency",
    };
  }

  return {
    eligible: true,
    reason: "eligible",
  };
}

async function queryAdminPaymentStatistics(): Promise<
  AdminPaymentStatistics
> {
  const payments =
    adminDb.collection(
      COLLECTIONS.payments,
    );

  const payoutAttempts =
    adminDb.collection(
      COLLECTIONS
        .providerPayoutAttempts,
    );

  const settlements =
    adminDb.collection(
      COLLECTIONS
        .providerSettlements,
    );

  const [
    paid,
    paidCount,
    pending,
    processing,
    failed,
    expired,
    refunded,
    refundedCount,
    failedPayouts,
    reconciliationCases,
    partialCount,
    partials,
    aggregateFailed, aggregateFailedMembers, aggregateReview, aggregateReviewMembers,
  ] =
    await Promise.all([
      payments
        .where(
          "status",
          "==",
          "paid",
        )
        .aggregate({
          amountInCentavos:
            AggregateField.sum(
              "amountInCentavos",
            ),
        })
        .get(),

      payments
        .where(
          "status",
          "==",
          "paid",
        )
        .count()
        .get(),

      payments
        .where(
          "status",
          "==",
          "pending",
        )
        .count()
        .get(),

      payments
        .where(
          "status",
          "==",
          "processing",
        )
        .count()
        .get(),

      payments
        .where(
          "status",
          "==",
          "failed",
        )
        .count()
        .get(),

      payments
        .where(
          "status",
          "==",
          "expired",
        )
        .count()
        .get(),

      payments
        .where(
          "status",
          "==",
          "refunded",
        )
        .aggregate({
          amountInCentavos:
            AggregateField.sum(
              "amountInCentavos",
            ),
        })
        .get(),

      payments
        .where(
          "status",
          "==",
          "refunded",
        )
        .count()
        .get(),

      payoutAttempts
        .where(
          "status",
          "==",
          "failed",
        )
        .count()
        .get(),

      settlements
        .where(
          "status",
          "==",
          "reconciliation_required",
        )
        .count()
        .get(),
      payments.where("status", "==", "partially_refunded").count().get(),
      payments.where("status", "==", "partially_refunded")
        .limit(PARTIAL_REFUND_STATISTICS_LIMIT).get(),
      adminDb.collection("providerDisbursements").where("status", "==", "failed").count().get(),
      payoutAttempts.where("status", "==", "failed").where("externalDispatchAllowed", "==", false).count().get(),
      adminDb.collection("providerDisbursements").where("status", "==", "reconciliation_required").count().get(),
      settlements.where("status", "==", "reconciliation_required").where("externalDispatchAllowed", "==", false).count().get(),
    ]);

  const totals = bookingFinancialStatistics({
    paid: {grossPesos: aggregateNumber(paid.data().amountInCentavos) / 100},
    refunded: {grossPesos: aggregateNumber(refunded.data().amountInCentavos) / 100},
    partialCount: partialCount.data().count,
    partials: partials.docs.map((document) => {
      const data = document.data();
      return {
        status: "partially_refunded",
        amountInCentavos: canonicalAmountInCentavos(data),
        refundedAmountInCentavos: data.refundedAmountInCentavos,
      };
    }),
  });
  const confirmedVolumeInCentavos = totals.paid === null ? null : Math.round(totals.paid * 100);
  const refundedAmountInCentavos = totals.refunded === null ? null : Math.round(totals.refunded * 100);

  const failedPaymentCount =
    failed.data().count;

  const statusCounts: readonly [PaymentStatus, number][] = [
    ["pending", pending.data().count],
    ["processing", processing.data().count],
    ["paid", paidCount.data().count],
    ["failed", failedPaymentCount],
    ["expired", expired.data().count],
    ["refunded", refundedCount.data().count],
    ["partially_refunded", partialCount.data().count],
  ];
  const availableStatuses = statusCounts
    .filter(([, count]) => count > 0)
    .map(([status]) => status);

  return {
    confirmedVolumeInCentavos,

    pendingProcessingCount:
      pending.data().count +
      processing.data().count,

    failedPaymentCount,

    failedExpiredCount:
      failedPaymentCount +
      expired.data().count,

    failedPayoutCount:
      failedPayouts.data().count - aggregateFailedMembers.data().count + aggregateFailed.data().count,

    reconciliationRequiredCount:
      reconciliationCases.data().count - aggregateReviewMembers.data().count + aggregateReview.data().count,

    refundedAmountInCentavos,

    availableStatuses,

    confirmedVolumeFormatted:
      confirmedVolumeInCentavos === null ? "Unavailable" : formatCentavos(
        confirmedVolumeInCentavos,
        "PHP",
      ),

    refundedAmountFormatted:
      refundedAmountInCentavos === null ? "Unavailable" : formatCentavos(
        refundedAmountInCentavos,
        "PHP",
      ),
  };
}

function getAdminPaymentStatistics(): Promise<AdminPaymentStatistics> {
  const now = Date.now();

  if (
    paymentStatisticsCache &&
    paymentStatisticsCache.expiresAt > now
  ) {
    return paymentStatisticsCache.promise;
  }

  const promise = queryAdminPaymentStatistics();

  paymentStatisticsCache = {
    expiresAt: now + STATISTICS_CACHE_MS,
    promise,
  };

  void promise.catch(() => {
    if (paymentStatisticsCache?.promise === promise) {
      paymentStatisticsCache = null;
    }
  });

  return promise;
}

function mapWebhookEvent(
  document: QueryDocumentSnapshot<DocumentData>,
): AdminPaymentWebhookEvent {
  const data = document.data();

  return {
    id: document.id,
    eventId: nullableString(data.eventId) ?? document.id,
    eventType: nullableString(data.eventType) ?? "unknown",
    gatewayResourceId: nullableString(data.gatewayResourceId),
    status: nullableString(data.status) ?? "unknown",
    reason: nullableString(data.reason),
    processedAt: isoDateValue(data.processedAt),
  };
}

function mapAuditEntry(
  document: QueryDocumentSnapshot<DocumentData>,
): AdminPaymentAuditEntry {
  const data = document.data();
  const before = recordValue(data.before);
  const after = recordValue(data.after);

  return {
    id: document.id,
    action: nullableString(data.action) ?? "payment.activity",
    actorId: nullableString(data.actorId) ?? "system",
    actorRole: nullableString(data.actorRole) ?? "system",
    reason: nullableString(data.reason),
    source: nullableString(data.source),
    beforeStatus: nullableString(before.status),
    afterStatus: nullableString(after.status),
    createdAt: isoDateValue(data.createdAt),
  };
}

function paymentMatchesFilters(
  payment: AdminPayment,
  filters: NormalizedFilters,
): boolean {
  if (filters.status !== "all" && payment.status !== filters.status) {
    return false;
  }

  if (!matchesAdminPaymentChoice(payment, filters.paymentType)) {
    return false;
  }

  if (!paymentMatchesIssueFilter(payment, filters)) return false;

  const range = getDateRange(filters.date);
  const createdAt = payment.createdAt
    ? new Date(payment.createdAt)
    : null;

  if (range.start && (!createdAt || createdAt < range.start)) {
    return false;
  }

  if (range.end && (!createdAt || createdAt >= range.end)) {
    return false;
  }

  return true;
}

function paymentMatchesIssueFilter(
  payment: AdminPayment,
  filters: NormalizedFilters,
): boolean {
  return matchesPaymentReview(payment.issues.length, filters.issue);
}

function comparePayments(
  left: AdminPayment,
  right: AdminPayment,
  filters: NormalizedFilters,
): number {
  const field = resolveSortField(filters);
  const multiplier = filters.sortDirection === "ascending" ? 1 : -1;

  if (field === "amountInCentavos") {
    return (
      (left.amountInCentavos - right.amountInCentavos) * multiplier
    );
  }

  const leftValue = dateMilliseconds(left[field]);
  const rightValue = dateMilliseconds(right[field]);

  return (leftValue - rightValue) * multiplier;
}

function encodeCursor(
  document: QueryDocumentSnapshot<DocumentData>,
  field: AdminPaymentSortField,
): string | null {
  const rawValue = document.data()[field];
  const date = dateValue(rawValue);
  const numeric = finiteNumber(rawValue);

  const payload: PaymentCursor | null =
    field === "amountInCentavos"
      ? {
          field,
          kind: "number",
          value: numeric,
          documentId: document.id,
        }
      : date
        ? {
            field,
            kind: "timestamp",
            value: date.getTime(),
            documentId: document.id,
          }
        : null;

  return payload
    ? Buffer.from(JSON.stringify(payload), "utf8").toString("base64url")
    : null;
}

function decodeCursor(value: string | null): PaymentCursor | null {
  if (!value) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<PaymentCursor>;

    if (
      !isSortField(parsed.field) ||
      (parsed.kind !== "number" && parsed.kind !== "timestamp") ||
      typeof parsed.value !== "number" ||
      !Number.isFinite(parsed.value) ||
      typeof parsed.documentId !== "string" ||
      !parsed.documentId
    ) {
      return null;
    }

    if (
      (parsed.field === "amountInCentavos") !==
      (parsed.kind === "number")
    ) {
      return null;
    }

    return parsed as PaymentCursor;
  } catch {
    return null;
  }
}

function getDateRange(filter: AdminPaymentDateFilter): {
  start: Date | null;
  end: Date | null;
} {
  if (filter === "all") {
    return {start: null, end: null};
  }

  const now = new Date();
  const manilaNow = new Date(now.getTime() + MANILA_OFFSET_MS);
  const startOfToday = new Date(
    Date.UTC(
      manilaNow.getUTCFullYear(),
      manilaNow.getUTCMonth(),
      manilaNow.getUTCDate(),
    ) - MANILA_OFFSET_MS,
  );
  const startOfTomorrow = new Date(startOfToday.getTime() + DAY_MS);

  if (filter === "today") {
    return {start: startOfToday, end: startOfTomorrow};
  }

  const days = filter === "last_7_days" ? 7 : 30;

  return {
    start: new Date(startOfTomorrow.getTime() - days * DAY_MS),
    end: startOfTomorrow,
  };
}

function canonicalAmountInCentavos(data: DocumentData): number {
  const amountInCentavos = finiteNumber(data.amountInCentavos);

  if (Number.isSafeInteger(amountInCentavos) && amountInCentavos > 0) {
    return amountInCentavos;
  }

  const legacyAmount = finiteNumber(data.amount);

  if (legacyAmount > 0) {
    return Math.round(legacyAmount * 100);
  }

  return 0;
}

function formatCentavos(amountInCentavos: number, currency: string): string {
  if (currency !== "PHP") {
    return `${currency} ${(amountInCentavos / 100).toFixed(2)}`;
  }

  return phpFormatter.format(amountInCentavos / 100);
}

function paymentStatus(value: unknown): PaymentStatus {
  return isPaymentStatus(value) ? value : "pending";
}

function paymentType(value: unknown): PaymentType {
  return isPaymentType(value) ? value : "provider_down_payment";
}

function paymentGateway(value: unknown): PaymentGateway {
  return typeof value === "string" &&
    (PAYMENT_GATEWAYS as readonly string[]).includes(value)
    ? (value as PaymentGateway)
    : "paymongo";
}

function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === "string" &&
    (PAYMENT_STATUSES as readonly string[]).includes(value);
}

function isPaymentType(value: unknown): value is PaymentType {
  return typeof value === "string" &&
    (PAYMENT_TYPES as readonly string[]).includes(value);
}

function isSortField(value: unknown): value is AdminPaymentSortField {
  return (
    value === "createdAt" ||
    value === "paidAt" ||
    value === "amountInCentavos"
  );
}

function isDateFilter(value: unknown): value is AdminPaymentDateFilter {
  return (
    value === "all" ||
    value === "today" ||
    value === "last_7_days" ||
    value === "last_30_days"
  );
}

function personName(data: DocumentData, fallback: string): string {
  const fullName = nullableString(data.fullName);
  if (fullName) return fullName;

  const name = [
    nullableString(data.firstName),
    nullableString(data.lastName),
  ]
    .filter(Boolean)
    .join(" ");

  return name || fallback;
}

function dateValue(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date) return value;

  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof value.toDate === "function"
  ) {
    const result = value.toDate();
    return result instanceof Date && !Number.isNaN(result.getTime())
      ? result
      : null;
  }

  return null;
}

function isoDateValue(value: unknown): string | null {
  return dateValue(value)?.toISOString() ?? null;
}

function dateMilliseconds(value: string | null): number {
  if (!value) return 0;
  const milliseconds = new Date(value).getTime();
  return Number.isFinite(milliseconds) ? milliseconds : 0;
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function nullableString(value: unknown): string | null {
  const result = stringValue(value);
  return result || null;
}

function finiteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function aggregateNumber(value: unknown): number {
  const result = finiteNumber(value);
  return Number.isSafeInteger(result) && result > 0 ? result : 0;
}

function recordValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function chunkValues<T>(values: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];

  for (let index = 0; index < values.length; index += size) {
    chunks.push(values.slice(index, index + size));
  }

  return chunks;
}
import {bookingPolicyV3Presentation} from "@/lib/payments/booking-policy-v3-presentation";
