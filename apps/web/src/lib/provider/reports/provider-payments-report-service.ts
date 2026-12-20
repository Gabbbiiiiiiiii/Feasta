import "server-only";

import {
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import {PAYMENT_STATUSES, type PaymentStatus} from "@feasta/shared-types";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {
  normalizeProviderPaymentRecord,
  type ProviderPaymentSourceDocument,
} from "@/lib/provider/payments/provider-payment-normalization";
import type {
  ProviderPaymentDetail,
  ProviderPaymentFilter,
} from "@/lib/provider/payments/provider-payment-types";

import {
  DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS,
  type ProviderPaymentsReportFilters,
  type ProviderPaymentsReportPayload,
  type ProviderPaymentsReportRow,
} from "./provider-payments-report-types";
import {
  isTimestampInProviderDateWindow,
  normalizeProviderDatePreset,
  normalizeProviderIsoDate,
  PROVIDER_REPORT_RECORD_LIMIT,
  resolveProviderReportDateWindow,
} from "./provider-report-dates";

const COLLECTIONS = {
  payments: "payments",
  providerEarnings: "providerEarnings",
  providerRequests: "providerRequests",
  mainEvents: "mainEvents",
} as const;

const SAFE_DOCUMENT_ID = /^[A-Za-z0-9_-]{1,160}$/u;
const GET_ALL_CHUNK_SIZE = 300;

type EarningTruth = {
  earnedInCentavos: number;
  reversedInCentavos: number;
  netInCentavos: number;
  createdAt: Date | null;
};

export async function getProviderPaymentsReport(
  input: Partial<ProviderPaymentsReportFilters> = {},
): Promise<ProviderPaymentsReportPayload> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const filters = normalizeReportFilters(input);
  const window = resolveProviderReportDateWindow(filters);

  // Single-field equality queries avoid requiring new composite Firestore indexes.
  const [paymentDocs, earningDocs] = await Promise.all([
    readBounded(
      adminDb
        .collection(COLLECTIONS.payments)
        .where("providerId", "==", providerId),
    ),
    readBounded(
      adminDb
        .collection(COLLECTIONS.providerEarnings)
        .where("providerId", "==", providerId),
    ),
  ]);

  const earningTruthByPaymentId = buildEarningTruthMap(earningDocs, providerId);

  const inWindowDocs: Array<{
    doc: QueryDocumentSnapshot<DocumentData>;
    status: PaymentStatus;
    activityMs: number;
  }> = [];
  const statusCounts = new Map<PaymentStatus, number>();

  for (const doc of paymentDocs) {
    const data = doc.data() ?? {};
    const status = canonicalPaymentStatus(data.status);
    if (!status) continue;

    const activityDate = resolveRawPaymentActivityDate(data, status);
    if (!isTimestampInProviderDateWindow(activityDate, window)) {
      continue;
    }

    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
    if (filters.status === "all" || filters.status === status) {
      inWindowDocs.push({
        doc,
        status,
        activityMs: activityDate ? activityDate.getTime() : 0,
      });
    }
  }

  const availableStatuses = PAYMENT_STATUSES.filter(
    (status) => (statusCounts.get(status) ?? 0) > 0,
  );

  const matchingDocs = inWindowDocs.map((entry) => entry.doc);
  const relations = await loadPaymentRelations(matchingDocs, providerId);

  const normalizedEntries: Array<{
    payment: ReturnType<typeof normalizeProviderPaymentRecord>;
    rawData: DocumentData;
  }> = [];

  for (const doc of matchingDocs) {
    const paymentSource = sourceDocument(doc);
    const providerRequestId = optionalDocumentId(
      paymentSource.data.providerRequestId,
    );
    const mainEventId = optionalDocumentId(
      paymentSource.data.mainEventId ?? paymentSource.data.bookingId,
    );
    const providerRequest = providerRequestId
      ? relations.providerRequests.get(providerRequestId) ?? null
      : null;
    const mainEvent = mainEventId
      ? relations.mainEvents.get(mainEventId) ?? null
      : null;

    let detail = normalizeProviderPaymentRecord({
      payment: paymentSource,
      providerRequest,
      mainEvent,
      trustedProviderId: providerId,
    });

    // Legacy payment records created before paymentId was duplicated inside the
    // document body still carry doc.id as the canonical paymentId when backed
    // by a verified providerEarnings entry for the same provider.
    if (
      !detail &&
      earningTruthByPaymentId.has(paymentSource.id) &&
      paymentSource.data.providerId === providerId &&
      !optionalDocumentId(paymentSource.data.paymentId)
    ) {
      detail = normalizeProviderPaymentRecord({
        payment: {
          id: paymentSource.id,
          data: {
            ...paymentSource.data,
            paymentId: paymentSource.id,
          },
        },
        providerRequest,
        mainEvent,
        trustedProviderId: providerId,
      });
    }

    normalizedEntries.push({payment: detail, rawData: paymentSource.data});
  }

  const validDetails = normalizedEntries.filter(
    (entry): entry is {
      payment: NonNullable<ReturnType<typeof normalizeProviderPaymentRecord>>;
      rawData: DocumentData;
    } => entry.payment !== null,
  );

  // Deduplicate strictly by paymentId (never by providerRequestId) so bookings
  // with multiple payments (e.g. down payment + remaining balance, or retry
  // attempts after a failed/expired checkout) are never dropped from reports.
  const seenPaymentIds = new Set<string>();
  const dedupedDetails = validDetails.filter((entry) => {
    const id = entry.payment.payment.paymentId;
    if (seenPaymentIds.has(id)) return false;
    seenPaymentIds.add(id);
    return true;
  });

  const rows: ProviderPaymentsReportRow[] = dedupedDetails.map(
    ({payment: detail, rawData}) => {
      const payment = detail.payment;
      const activityDate = resolveNormalizedActivityIso(payment);
      const earningTruth = earningTruthByPaymentId.get(payment.paymentId);

      let providerEarnedInCentavos = 0;
      let providerReversedInCentavos = 0;
      let providerNetAfterReversalsInCentavos = 0;

      if (earningTruth) {
        providerEarnedInCentavos = earningTruth.earnedInCentavos;
        providerReversedInCentavos = earningTruth.reversedInCentavos;
        providerNetAfterReversalsInCentavos = earningTruth.netInCentavos;
      } else if (
        payment.status === "paid" ||
        payment.status === "partially_refunded" ||
        payment.status === "refunded"
      ) {
        const baseShare =
          payment.providerNetAmountInCentavos ?? payment.amountInCentavos;
        providerEarnedInCentavos = baseShare;
        if (payment.status === "refunded") {
          providerReversedInCentavos = baseShare;
        } else if (payment.status === "partially_refunded") {
          const rawRefunded = safeNonNegativeInt(rawData.refundedAmountInCentavos);
          providerReversedInCentavos = Math.min(baseShare, rawRefunded);
        }
        providerNetAfterReversalsInCentavos = Math.max(
          0,
          providerEarnedInCentavos - providerReversedInCentavos,
        );
      }

      return {
        ...payment,
        activityDate,
        providerEarnedInCentavos,
        providerReversedInCentavos,
        providerNetAfterReversalsInCentavos,
      };
    },
  );

  rows.sort((left, right) => {
    const leftMs = Date.parse(left.activityDate);
    const rightMs = Date.parse(right.activityDate);
    const safeLeft = Number.isFinite(leftMs) ? leftMs : 0;
    const safeRight = Number.isFinite(rightMs) ? rightMs : 0;
    return safeRight - safeLeft || right.paymentId.localeCompare(left.paymentId);
  });

  let grossCustomerPaidInCentavos = 0;
  let providerEarnedInCentavos = 0;
  let providerReversedInCentavos = 0;
  let providerNetInCentavos = 0;
  let refundAwaitingConfirmation = 0;

  const SETTLED_CUSTOMER_PAYMENT_STATUSES = new Set([
    "paid",
    "partially_refunded",
    "refunded",
  ]);

  for (const row of rows) {
    if (SETTLED_CUSTOMER_PAYMENT_STATUSES.has(row.status)) {
      grossCustomerPaidInCentavos += row.amountInCentavos;
    }
    providerEarnedInCentavos += row.providerEarnedInCentavos;
    providerReversedInCentavos += row.providerReversedInCentavos;
    providerNetInCentavos += row.providerNetAfterReversalsInCentavos;
    if (row.status === "paid" && row.refundStatus === "requested") {
      refundAwaitingConfirmation += 1;
    }
  }

  // Check for verified providerEarnings entries in the same window that have no
  // matching normalized payment row (e.g., orphaned/deleted legacy test bookings)
  // when viewing All statuses, so any gap against All-time summary is transparent.
  let unmatchedEarningsCount = 0;
  let unmatchedEarningsNetInCentavos = 0;
  if (filters.status === "all") {
    const includedPaymentIds = new Set(rows.map((row) => row.paymentId));
    for (const [paymentId, truth] of earningTruthByPaymentId.entries()) {
      if (includedPaymentIds.has(paymentId)) continue;
      if (!isTimestampInProviderDateWindow(truth.createdAt, window)) continue;
      if (truth.netInCentavos <= 0 && truth.earnedInCentavos <= 0) continue;
      unmatchedEarningsCount += 1;
      unmatchedEarningsNetInCentavos += truth.netInCentavos;
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    periodLabel: window.label,
    filters,
    availableStatuses,
    summary: {
      paymentCount: rows.length,
      grossCustomerPaidInCentavos,
      providerEarnedInCentavos,
      providerReversedInCentavos,
      providerNetInCentavos,
      refundAwaitingConfirmation,
    },
    rows,
    skippedMalformedCount: matchingDocs.length - rows.length,
    unmatchedEarningsCount,
    unmatchedEarningsNetInCentavos,
  };
}

export async function getProviderPaymentReportDetail(
  paymentId: string,
): Promise<ProviderPaymentDetail> {
  const account = await requireApprovedProvider();
  const providerId = requireProviderId(account.providerId);
  const normalizedPaymentId = optionalDocumentId(paymentId);
  if (!normalizedPaymentId) {
    throw new Error("The provider payment is unavailable.");
  }

  const paymentSnapshot = await adminDb
    .collection(COLLECTIONS.payments)
    .doc(normalizedPaymentId)
    .get();
  const paymentData = paymentSnapshot.data() ?? {};
  const providerRequestId = optionalDocumentId(paymentData.providerRequestId);

  if (
    !paymentSnapshot.exists ||
    paymentData.providerId !== providerId ||
    !providerRequestId
  ) {
    throw new Error("The provider payment is unavailable.");
  }

  const relations = await loadPaymentRelations([paymentSnapshot], providerId);
  const paymentSource = sourceDocument(paymentSnapshot);
  const mainEventId = optionalDocumentId(
    paymentSource.data.mainEventId ?? paymentSource.data.bookingId,
  );
  const detail = normalizeProviderPaymentRecord({
    payment: paymentSource,
    providerRequest: relations.providerRequests.get(providerRequestId) ?? null,
    mainEvent: mainEventId ? relations.mainEvents.get(mainEventId) ?? null : null,
    trustedProviderId: providerId,
  });

  if (!detail) {
    throw new Error("The provider payment is unavailable.");
  }
  return detail;
}

function buildEarningTruthMap(
  docs: readonly QueryDocumentSnapshot<DocumentData>[],
  expectedProviderId: string,
): Map<string, EarningTruth> {
  const map = new Map<string, EarningTruth>();

  for (const doc of docs) {
    const data = doc.data() ?? {};
    if (data.providerId !== expectedProviderId) continue;
    const paymentId = optionalDocumentId(data.paymentId);
    if (!paymentId) continue;

    const earned = safeNonNegativeInt(data.earningAmountInCentavos);
    const reversed = safeNonNegativeInt(data.reversedAmountInCentavos);
    const explicitNet =
      typeof data.netEarningAmountInCentavos === "number" &&
      Number.isSafeInteger(data.netEarningAmountInCentavos) &&
      data.netEarningAmountInCentavos >= 0
        ? data.netEarningAmountInCentavos
        : Math.max(0, earned - reversed);

    const createdAt = dateValue(data.createdAt ?? data.earnedAt ?? data.updatedAt);
    const existing = map.get(paymentId);
    if (existing) {
      map.set(paymentId, {
        earnedInCentavos: existing.earnedInCentavos + earned,
        reversedInCentavos: existing.reversedInCentavos + reversed,
        netInCentavos: existing.netInCentavos + explicitNet,
        createdAt: existing.createdAt ?? createdAt,
      });
    } else {
      map.set(paymentId, {
        earnedInCentavos: earned,
        reversedInCentavos: reversed,
        netInCentavos: explicitNet,
        createdAt,
      });
    }
  }

  return map;
}

async function readBounded(
  query: Query<DocumentData>,
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const snapshot = await query.limit(PROVIDER_REPORT_RECORD_LIMIT + 1).get();
  if (snapshot.size > PROVIDER_REPORT_RECORD_LIMIT) {
    throw new Error(
      "This report exceeds the 5,000-record safety limit. Narrow the date range or status filter and try again.",
    );
  }
  return snapshot.docs;
}

async function loadPaymentRelations(
  paymentDocuments: readonly DocumentSnapshot<DocumentData>[],
  expectedProviderId: string,
): Promise<{
  providerRequests: ReadonlyMap<string, ProviderPaymentSourceDocument>;
  mainEvents: ReadonlyMap<string, ProviderPaymentSourceDocument>;
}> {
  const providerRequestIds = new Set<string>();
  const mainEventIds = new Set<string>();

  for (const document of paymentDocuments) {
    const payment = document.data() ?? {};
    if (payment.providerId !== expectedProviderId) continue;

    const providerRequestId = optionalDocumentId(payment.providerRequestId);
    const mainEventId = optionalDocumentId(
      payment.mainEventId ?? payment.bookingId,
    );

    if (providerRequestId) providerRequestIds.add(providerRequestId);
    if (mainEventId) mainEventIds.add(mainEventId);
  }

  const [providerRequests, mainEvents] = await Promise.all([
    loadDocumentsChunked(COLLECTIONS.providerRequests, [...providerRequestIds]),
    loadDocumentsChunked(COLLECTIONS.mainEvents, [...mainEventIds]),
  ]);

  return {providerRequests, mainEvents};
}

async function loadDocumentsChunked(
  collection: string,
  documentIds: readonly string[],
): Promise<Map<string, ProviderPaymentSourceDocument>> {
  const documents = new Map<string, ProviderPaymentSourceDocument>();
  if (documentIds.length === 0) return documents;

  for (let offset = 0; offset < documentIds.length; offset += GET_ALL_CHUNK_SIZE) {
    const chunk = documentIds.slice(offset, offset + GET_ALL_CHUNK_SIZE);
    const snapshots = await adminDb.getAll(
      ...chunk.map((documentId) =>
        adminDb.collection(collection).doc(documentId),
      ),
    );
    for (const snapshot of snapshots) {
      if (!snapshot.exists) continue;
      documents.set(snapshot.id, sourceDocument(snapshot));
    }
  }

  return documents;
}

function resolveRawPaymentActivityDate(
  data: DocumentData,
  status: PaymentStatus,
): Date | null {
  if (status === "paid") {
    return dateValue(data.paidAt) ?? dateValue(data.updatedAt) ?? dateValue(data.createdAt);
  }
  if (status === "refunded") {
    return dateValue(data.refundedAt) ?? dateValue(data.updatedAt) ?? dateValue(data.createdAt);
  }
  if (status === "failed") {
    return dateValue(data.failedAt) ?? dateValue(data.updatedAt) ?? dateValue(data.createdAt);
  }
  if (status === "expired") {
    return dateValue(data.expiredAt) ?? dateValue(data.updatedAt) ?? dateValue(data.createdAt);
  }
  return dateValue(data.updatedAt) ?? dateValue(data.createdAt);
}

function resolveNormalizedActivityIso(payment: {
  status: PaymentStatus;
  paidAt: string | null;
  failedAt: string | null;
  expiredAt: string | null;
  refundedAt: string | null;
  updatedAt: string | null;
  createdAt: string;
}): string {
  if (payment.status === "paid" && payment.paidAt) return payment.paidAt;
  if (payment.status === "failed" && payment.failedAt) return payment.failedAt;
  if (payment.status === "expired" && payment.expiredAt) return payment.expiredAt;
  if (payment.status === "refunded" && payment.refundedAt) {
    return payment.refundedAt;
  }
  return payment.updatedAt ?? payment.createdAt;
}

function normalizeReportFilters(
  input: Partial<ProviderPaymentsReportFilters>,
): ProviderPaymentsReportFilters {
  const datePreset = normalizeProviderDatePreset(
    input.datePreset ?? DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS.datePreset,
  );
  const status: ProviderPaymentFilter =
    input.status === "all" ||
    (typeof input.status === "string" &&
      (PAYMENT_STATUSES as readonly string[]).includes(input.status))
      ? (input.status as ProviderPaymentFilter)
      : "all";

  return {
    datePreset,
    startDate:
      datePreset === "custom" ? normalizeProviderIsoDate(input.startDate) : null,
    endDate:
      datePreset === "custom" ? normalizeProviderIsoDate(input.endDate) : null,
    status,
  };
}

function sourceDocument(
  snapshot: DocumentSnapshot<DocumentData>,
): ProviderPaymentSourceDocument {
  return {
    id: snapshot.id,
    data: snapshot.data() ?? {},
  };
}

function canonicalPaymentStatus(value: unknown): PaymentStatus | null {
  return typeof value === "string" &&
    (PAYMENT_STATUSES as readonly string[]).includes(value)
    ? (value as PaymentStatus)
    : null;
}

function requireProviderId(value: unknown): string {
  const id = optionalDocumentId(value);
  if (!id) throw new Error("The approved provider profile is unavailable.");
  return id;
}

function optionalDocumentId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return SAFE_DOCUMENT_ID.test(normalized) ? normalized : null;
}

function safeNonNegativeInt(value: unknown): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : 0;
}

function dateValue(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof value.toDate === "function"
  ) {
    const result = value.toDate();
    return result instanceof Date && Number.isFinite(result.getTime())
      ? result
      : null;
  }
  if (typeof value === "string") {
    const ms = Date.parse(value);
    return Number.isFinite(ms) ? new Date(ms) : null;
  }
  return null;
}
