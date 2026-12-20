import "server-only";
import { createHash } from "node:crypto";
import {hasBookingSettlement, projectBookingPayment} from "@/lib/payments/booking-payment-projection";
import {bookingFinancialStatistics, bookingPaymentTotals, PARTIAL_REFUND_STATISTICS_LIMIT} from "./booking-payment-accounting";
import {bookingOutstanding} from "./booking-outstanding";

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
  MAIN_EVENT_STATUSES,
  PAYMENT_STATUSES,
  PROVIDER_REQUEST_STATUSES,
  PROVIDER_REQUEST_TYPES,
  type MainEventStatus,
  type PaymentStatus,
  type ProviderRequestStatus,
  type ProviderRequestType,
} from "@feasta/shared-types";

import type {
  AdminBooking,
  AdminBookingChangeRecord,
  AdminBookingCompletionHold,
  AdminBookingCustomer,
  AdminBookingDetailsResult,
  AdminBookingFilters,
  AdminBookingOverallPaymentStatus,
  AdminBookingPage,
  AdminBookingPayment,
  AdminBookingPaymentFilterStatus,
  AdminBookingProviderRequest,
  AdminBookingSortDirection,
  AdminBookingSortField,
  AdminBookingStatistics,
} from "@/lib/admin/bookings/admin-booking-types";
import { requireAdmin } from "@/lib/auth/session";
import { isValidPhilippineDateKey } from "@/lib/dates/philippine-date";
import { adminDb } from "@/lib/firebase/admin";
import { countFirestoreQuery } from "@/lib/firebase/count-query";
import { computeTotalPages } from "@/lib/pagination";

const COLLECTIONS = {
  mainEvents: "mainEvents",
  providerRequests: "providerRequests",
  payments: "payments",
  providers: "providers",
  providerEarnings: "providerEarnings",
  providerSettlements: "providerSettlements",
  companyProviderAdvances: "companyProviderAdvances",
  companyAdvancePayouts: "companyAdvancePayouts",
  complaints: "complaints",
  users: "users",
} as const;

const WHERE_IN_LIMIT = 30;
const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 30;
const AVAILABLE_PAYMENT_STATUS_SCAN_LIMIT = 300;
const MAX_PAYMENT_FILTER_SCAN_BATCHES = 10;
const ADMIN_BOOKING_PAYMENT_FILTER_STATUSES: readonly AdminBookingPaymentFilterStatus[] = [
  "unpaid",
  "pending",
  "processing",
  "partially_paid",
  "paid",
  "failed",
  "expired",
  "refunded",
];
const DAY_MS = 24 * 60 * 60 * 1000;
const BOOKING_STATISTICS_CACHE_MS =
  30 * 1000;

let bookingStatisticsCache: {
  expiresAt: number;
  promise: Promise<AdminBookingStatistics>;
} | null = null;

type NormalizedFilters = {
  search: string;
  status: AdminBookingFilters["status"];
  paymentStatus: AdminBookingFilters["paymentStatus"];
  eventDateFrom: string;
  eventDateTo: string;
  sortField: AdminBookingSortField;
  sortDirection: AdminBookingSortDirection;
  pageSize: number;
  cursor: string | null;
};

type BookingCursor = {
  field: AdminBookingSortField;
  milliseconds: number;
  documentId: string;
};

type ProviderSummary = {
  ownerId: string | null;
  businessName: string;
  isActive: boolean;
  isDeleted: boolean;
  isSuspended: boolean;
  verificationStatus: string | null;
};

type BookingRelations = {
  requestsByMainEventId: Map<
    string,
    AdminBookingProviderRequest[]
  >;
  paymentsByMainEventId: Map<
    string,
    AdminBookingPayment[]
  >;
  requestDocsById: Map<string, QueryDocumentSnapshot<DocumentData>>;
  paymentDocsByRequestId: Map<string, QueryDocumentSnapshot<DocumentData>[]>;
  providersById: Map<string, ProviderSummary>;
};

export async function getAdminBookingPage(
  input: AdminBookingFilters,
  options?: {freshStatistics?: boolean},
): Promise<AdminBookingPage> {
  await requireAdmin();

  const filters = normalizeFilters(input);
  if (options?.freshStatistics) bookingStatisticsCache = null;
  const statisticsPromise =
    getAdminBookingStatistics();

  if (filters.search) {
    const bookings = await searchBookings(filters);

    return {
      bookings,
      statistics: await statisticsPromise,
      nextCursor: null,
      hasMore: false,
      totalCount: bookings.length,
      totalPages: 1,
    };
  }

  let query: Query<DocumentData> = adminDb.collection(
    COLLECTIONS.mainEvents,
  );

  query = applyBookingFilters(query, filters);

/*
 * Firestore range queries must order by
 * the field used by the range filter.
 */
const sortField =
  filters.eventDateFrom || filters.eventDateTo
    ? "eventDate"
    : filters.sortField;

const sortDirection =
  filters.sortDirection === "ascending"
    ? "asc"
    : "desc";

  query = query
    .orderBy(sortField, sortDirection)
    .orderBy(
      FieldPath.documentId(),
      sortDirection,
    );

  const countQuery = query;
  const cursor = decodeCursor(filters.cursor);

  if (cursor && cursor.field === sortField) {
    query = query.startAfter(
      Timestamp.fromMillis(cursor.milliseconds),
      cursor.documentId,
    );
  }

  if (filters.paymentStatus !== "all") {
    const batchSize = Math.max(WHERE_IN_LIMIT, filters.pageSize + 1);
    let scanQuery = query;
    const matches: {
      document: QueryDocumentSnapshot<DocumentData>;
      booking: AdminBooking;
    }[] = [];
    let exhausted = false;
    let lastScanned: QueryDocumentSnapshot<DocumentData> | null = null;

    for (
      let batchIndex = 0;
      batchIndex < MAX_PAYMENT_FILTER_SCAN_BATCHES;
      batchIndex += 1
    ) {
      const batch = await scanQuery.limit(batchSize).get();
      if (batch.docs.length === 0) {
        exhausted = true;
        break;
      }

      lastScanned = batch.docs.at(-1) ?? null;

      const relations = await loadBookingRelations(
        batch.docs.map((document) => document.id),
      );
      await hydrateCompletionHoldDiagnostics(batch.docs, relations);

      for (const document of batch.docs) {
        const booking = mapBookingDocument(document, relations);
        if (booking.paymentStatus === filters.paymentStatus) {
          matches.push({document, booking});
          if (matches.length > filters.pageSize) {
            break;
          }
        }
      }

      if (matches.length > filters.pageSize) {
        break;
      }

      if (batch.docs.length < batchSize || !lastScanned) {
        exhausted = true;
        break;
      }

      if (batchIndex + 1 < MAX_PAYMENT_FILTER_SCAN_BATCHES) {
        scanQuery = query.startAfter(lastScanned);
      }
    }

    const hasExtraMatch = matches.length > filters.pageSize;
    const visibleMatches = hasExtraMatch
      ? matches.slice(0, filters.pageSize)
      : matches;
    const hasMore = hasExtraMatch || (!exhausted && lastScanned !== null);
    const cursorDocument = hasExtraMatch
      ? (visibleMatches.at(-1)?.document ?? null)
      : !exhausted
        ? lastScanned
        : null;

    return {
      bookings: visibleMatches.map((entry) => entry.booking),
      statistics: await statisticsPromise,
      nextCursor:
        hasMore && cursorDocument
          ? encodeCursor(cursorDocument, sortField)
          : null,
      hasMore,
    };
  }

  const [snapshot, totalCount] = await Promise.all([
    query.limit(filters.pageSize + 1).get(),
    countFirestoreQuery(countQuery),
  ]);

  const hasMore =
    snapshot.docs.length > filters.pageSize;

  const visibleDocuments = hasMore
    ? snapshot.docs.slice(0, filters.pageSize)
    : snapshot.docs;

  const relations = await loadBookingRelations(
    visibleDocuments.map((document) => document.id),
  );
  await hydrateCompletionHoldDiagnostics(visibleDocuments, relations);

  const bookings = visibleDocuments.map((document) =>
    mapBookingDocument(document, relations),
  );

  const lastDocument =
    visibleDocuments.at(-1) ?? null;

  return {
    bookings,
    statistics: await statisticsPromise,
    nextCursor:
      hasMore && lastDocument
        ? encodeCursor(lastDocument, sortField)
        : null,
    hasMore,
    totalCount,
    totalPages: computeTotalPages(totalCount, filters.pageSize),
  };
}

export async function getAdminBookingDetails(
  bookingId: string,
): Promise<AdminBookingDetailsResult> {
  await requireAdmin();

  const normalizedBookingId = bookingId.trim();

  if (!normalizedBookingId) {
    throw new Error("The booking ID is required.");
  }

  const reference = adminDb
    .collection(COLLECTIONS.mainEvents)
    .doc(normalizedBookingId);

  const snapshot = await reference.get();

  if (!snapshot.exists) {
    throw new Error(
      "The booking could not be found.",
    );
  }

  const relations = await loadBookingRelations([
    normalizedBookingId,
  ]);
  await hydrateCompletionHoldDiagnostics([snapshot], relations);

  const changeRequests = await loadBookingChangeRecords(
    normalizedBookingId,
    relations.requestsByMainEventId.get(normalizedBookingId) ?? [],
  );

  return {
    booking: {
      ...mapBookingDocument(
        snapshot,
        relations,
      ),
      changeRequests,
    },
  };
}

function normalizeFilters(
  input: AdminBookingFilters,
): NormalizedFilters {
  const pageSize =
    Number.isInteger(input.pageSize) &&
    input.pageSize > 0
      ? Math.min(input.pageSize, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;

  const rawFrom = normalizeDateKey(input.eventDateFrom);
  const rawTo = normalizeDateKey(input.eventDateTo);
  const [eventDateFrom, eventDateTo] =
    rawFrom && rawTo && rawFrom > rawTo
      ? [rawTo, rawFrom]
      : [rawFrom, rawTo];

  return {
    search: stringValue(input.search).toUpperCase(),

    status:
      input.status === "all" ||
      isMainEventStatus(input.status)
        ? input.status
        : "all",

    paymentStatus:
      input.paymentStatus === "all" ||
      isOverallPaymentStatus(
        input.paymentStatus,
      )
        ? input.paymentStatus
        : "all",

    eventDateFrom,
    eventDateTo,

    sortField:
      input.sortField === "eventDate"
        ? "eventDate"
        : "createdAt",

    sortDirection:
      input.sortDirection === "ascending"
        ? "ascending"
        : "descending",

    pageSize,
    cursor:
      typeof input.cursor === "string" &&
      input.cursor.trim()
        ? input.cursor.trim()
        : null,
  };
}

function applyBookingFilters(
  source: Query<DocumentData>,
  filters: NormalizedFilters,
): Query<DocumentData> {
  let query = source;

  if (filters.status !== "all") {
    query = query.where(
      "status",
      "==",
      filters.status,
    );
  }

  const range = getDateRange(filters.eventDateFrom, filters.eventDateTo);

  if (range.start) {
    query = query.where(
      "eventDate",
      ">=",
      Timestamp.fromDate(range.start),
    );
  }

  if (range.end) {
    query = query.where(
      "eventDate",
      "<",
      Timestamp.fromDate(range.end),
    );
  }

  return query;
}

async function searchBookings(
  filters: NormalizedFilters,
): Promise<AdminBooking[]> {
  // Indexed booking-code prefix. Status and date filters apply to this page.
  // Search does not continue past pageSize, so hasMore stays false.
  const directDocumentPromise = adminDb
    .collection(COLLECTIONS.mainEvents)
    .doc(filters.search)
    .get();

  const bookingCodePromise = adminDb
    .collection(COLLECTIONS.mainEvents)
    .where("bookingCode", ">=", filters.search)
    .where("bookingCode", "<=", filters.search + "\uf8ff")
    .orderBy("bookingCode")
    .limit(filters.pageSize)
    .get();

  const [
    directDocument,
    bookingCodeSnapshot,
  ] = await Promise.all([
    directDocumentPromise,
    bookingCodePromise,
  ]);

  const documents =
    new Map<
      string,
      QueryDocumentSnapshot<DocumentData>
    >();

  if (directDocument.exists) {
    documents.set(
      directDocument.id,
      directDocument as QueryDocumentSnapshot<DocumentData>,
    );
  }

  for (const document of bookingCodeSnapshot.docs) {
    documents.set(document.id, document);
  }

  const matchingDocuments = [
    ...documents.values(),
  ].filter((document) =>
    documentMatchesFilters(document, filters),
  );

  const relations = await loadBookingRelations(
    matchingDocuments.map((document) => document.id),
  );
  await hydrateCompletionHoldDiagnostics(matchingDocuments, relations);

  const bookings = matchingDocuments.map((document) =>
    mapBookingDocument(document, relations),
  );

  return filters.paymentStatus === "all"
    ? bookings
    : bookings.filter(
        (booking) => booking.paymentStatus === filters.paymentStatus,
      );
}

function documentMatchesFilters(
  document: QueryDocumentSnapshot<DocumentData>,
  filters: NormalizedFilters,
): boolean {
  const data = document.data() ?? {};

  if (
    filters.status !== "all" &&
    data.status !== filters.status
  ) {
    return false;
  }

  const range = getDateRange(filters.eventDateFrom, filters.eventDateTo);
  const eventDate = dateValue(data.eventDate);

  if (
    range.start &&
    (
      !eventDate ||
      eventDate < range.start
    )
  ) {
    return false;
  }

  if (
    range.end &&
    (
      !eventDate ||
      eventDate >= range.end
    )
  ) {
    return false;
  }

  return true;
}

async function loadBookingRelations(
  mainEventIds: readonly string[],
): Promise<BookingRelations> {
  if (mainEventIds.length === 0) {
    return {
      requestsByMainEventId: new Map(),
      paymentsByMainEventId: new Map(),
      requestDocsById: new Map(),
      paymentDocsByRequestId: new Map(),
      providersById: new Map(),
    };
  }

  const chunks = chunkValues(
    [...new Set(mainEventIds)],
    WHERE_IN_LIMIT,
  );

  const [
    requestSnapshots,
    paymentSnapshots,
  ] = await Promise.all([
    Promise.all(
      chunks.map((chunk) =>
        adminDb
          .collection(
            COLLECTIONS.providerRequests,
          )
          .where("mainEventId", "in", chunk)
          .get(),
      ),
    ),

    Promise.all(
      chunks.map((chunk) =>
        adminDb
          .collection(COLLECTIONS.payments)
          .where("mainEventId", "in", chunk)
          .get(),
      ),
    ),
  ]);

  const requestDocuments =
    requestSnapshots.flatMap(
      (snapshot) => snapshot.docs,
    );

  const paymentDocuments =
    paymentSnapshots.flatMap(
      (snapshot) => snapshot.docs,
    );

  const providerIds = [
    ...new Set(
      requestDocuments
        .map((document) =>
          stringValue(
            document.data().providerId,
          ),
        )
        .filter(Boolean),
    ),
  ];

  const providers = await loadProviders(
    providerIds,
  );

  const requestsByMainEventId =
    new Map<
      string,
      AdminBookingProviderRequest[]
    >();

  const requestDocsById = new Map<string, QueryDocumentSnapshot<DocumentData>>();
  for (const document of requestDocuments) {
    requestDocsById.set(document.id, document);
    const request = mapProviderRequest(
      document,
      providers,
    );

    appendMapValue(
      requestsByMainEventId,
      request.mainEventId,
      request,
    );
  }

  const paymentsByMainEventId =
    new Map<
      string,
      AdminBookingPayment[]
    >();
  const paymentDocsByRequestId = new Map<
    string,
    QueryDocumentSnapshot<DocumentData>[]
  >();

  for (const document of paymentDocuments) {
    const payment =
      mapPaymentDocument(document);

    appendMapValue(
      paymentsByMainEventId,
      payment.mainEventId,
      payment,
    );
    if (payment.providerRequestId) {
      appendMapValue(
        paymentDocsByRequestId,
        payment.providerRequestId,
        document,
      );
    }
  }

  for (const requests of requestsByMainEventId.values()) {
    requests.sort(compareProviderRequests);
  }

  for (const payments of paymentsByMainEventId.values()) {
    payments.sort(comparePayments);
  }

  return {
    requestsByMainEventId,
    paymentsByMainEventId,
    requestDocsById,
    paymentDocsByRequestId,
    providersById: providers,
  };
}

async function loadProviders(
  providerIds: readonly string[],
): Promise<Map<string, ProviderSummary>> {
  const providers =
    new Map<string, ProviderSummary>();

  if (providerIds.length === 0) {
    return providers;
  }

  const references = providerIds.map((providerId) =>
    adminDb
      .collection(COLLECTIONS.providers)
      .doc(providerId),
  );

  const snapshots =
    await adminDb.getAll(...references);

  for (const snapshot of snapshots) {
    if (!snapshot.exists) {
      continue;
    }

    const data = snapshot.data() ?? {};

    providers.set(snapshot.id, {
      ownerId: nullableString(data.ownerId),

      businessName:
        stringValue(data.businessName) ||
        "Unnamed provider",
      isActive: data.isActive === true,
      isDeleted: data.isDeleted === true,
      isSuspended: data.isSuspended === true,
      verificationStatus: nullableString(data.verificationStatus),
    });
  }

  return providers;
}

function mapBookingDocument(
  document: DocumentSnapshot<DocumentData>,
  relations: BookingRelations,
): AdminBooking {
  const data = document.data() ?? {};

  const providerRequests =
    relations.requestsByMainEventId.get(
      document.id,
    ) ?? [];

  const payments =
    relations.paymentsByMainEventId.get(
      document.id,
    ) ?? [];

  const totalAmount =
    finiteNumber(
      data.estimatedEventTotal,
      finiteNumber(data.totalAmount),
    );

  const {paid: totalPaidAmount, refunded: totalRefundedAmount} = bookingPaymentTotals(payments);

  const customer =
    mapBookingCustomer(data);

  return {
    id: document.id,

    reference:
      stringValue(data.bookingCode) ||
      document.id,

    status: normalizeMainEventStatus(
      data.status,
    ),

    paymentStatus: deriveBookingOverallPaymentStatus(
      data.paymentStatus,
      providerRequests,
      payments,
    ),

    customerId:
      stringValue(data.customerId),

    customer,

    eventType:
      stringValue(data.eventType) ||
      "Unspecified event",

    eventDate:
      isoDateValue(data.eventDate),

    eventTime:
      nullableString(data.eventTime),

    guestCount:
      integerValue(data.guestCount),

    venueName:
      nullableString(data.eventLocation),

    venueAddress:
      stringValue(data.eventAddress),

    city:
      stringValue(data.city),

    notes:
      nullableString(data.specialRequest),

    providerRequestCount:
      integerValue(
        data.providerRequestCount,
        providerRequests.length,
      ),

    pendingProviderRequestCount:
      integerValue(
        data.pendingProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "pending",
        ),
      ),

    acceptedProviderRequestCount:
      integerValue(
        data.acceptedProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "accepted",
        ),
      ),

    waitingPaymentProviderRequestCount:
      integerValue(
        data.waitingPaymentProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "waiting_for_down_payment",
        ),
      ),

    paymentProcessingProviderRequestCount:
      integerValue(
        data.paymentProcessingProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "payment_processing",
        ),
      ),

    confirmedProviderRequestCount:
      integerValue(
        data.confirmedProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "confirmed",
        ),
      ),

    inProgressProviderRequestCount:
      integerValue(
        data.inProgressProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "in_progress",
        ),
      ),

    completedProviderRequestCount:
      integerValue(
        data.completedProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "completed",
        ),
      ),

    rejectedProviderRequestCount:
      integerValue(
        data.rejectedProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "rejected",
        ),
      ),

    cancelledProviderRequestCount:
      integerValue(
        data.cancelledProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "cancelled",
        ),
      ),

    expiredProviderRequestCount:
      integerValue(
        data.expiredProviderRequestCount,
        countRequestStatus(
          providerRequests,
          "expired",
        ),
      ),

    totalAmount,
    totalPaidAmount,
    totalRefundedAmount,

    outstandingAmount: bookingOutstanding(normalizeMainEventStatus(data.status), totalAmount, providerRequests, payments),

    providerRequests,
    payments,
    hasDivergedProviderSchedules: data.hasDivergedProviderSchedules === true,

    createdAt:
      isoDateValue(data.createdAt),

    updatedAt:
      isoDateValue(data.updatedAt),

    confirmedAt:
      isoDateValue(data.confirmedAt),

    completedAt:
      isoDateValue(data.completedAt),

    cancelledAt:
      isoDateValue(data.cancelledAt),
  };
}

function mapBookingCustomer(
  data: DocumentData,
): AdminBookingCustomer {
  const firstName =
    stringValue(data.customerFirstName);

  const lastName =
    stringValue(data.customerLastName);

  return {
    id: stringValue(data.customerId),

    fullName:
      `${firstName} ${lastName}`.trim() ||
      "Unnamed customer",

    email:
      stringValue(data.customerEmail),

    phoneNumber:
      stringValue(
        data.customerPhoneNumber,
      ),
  };
}

function mapProviderRequest(
  document: QueryDocumentSnapshot<DocumentData>,
  providers: ReadonlyMap<
    string,
    ProviderSummary
  >,
): AdminBookingProviderRequest {
  const data = document.data();
  const providerId =
    stringValue(data.providerId);

  const provider =
    providers.get(providerId);

  const status = normalizeProviderRequestStatus(data.status);

  return {
    bookingPolicy: bookingPolicyV3Presentation(data),
    completionHold: projectAdminBookingCompletionHold(data, status),
    id: document.id,

    mainEventId:
      stringValue(data.mainEventId),

    providerId,

    providerOwnerId:
      provider?.ownerId ?? null,

    providerName:
      stringValue(
        data.providerBusinessName,
      ) ||
      provider?.businessName ||
      "Unnamed provider",

    requestType:
      normalizeProviderRequestType(
        data.type,
      ),

    status,

    packageId:
      nullableString(data.packageId),

    packageName:
      nullableString(data.packageName),

    subtotal:
      finiteNumber(data.amount),

    downPaymentPercentage:
      finiteNumber(
        data.downPaymentPercentage,
      ),

    downPaymentAmount:
      finiteNumber(
        data.downPaymentAmount,
      ),

    paymentId:
      nullableString(data.paymentId),

    paymentStatus: projectAdminProviderRequestPaymentStatus(data),

    acceptedAt:
      isoDateValue(data.acceptedAt),

    confirmedAt:
      isoDateValue(data.confirmedAt),

    completedAt:
      isoDateValue(data.completedAt),

    rejectedAt:
      isoDateValue(data.rejectedAt),

    cancelledAt:
      isoDateValue(data.cancelledAt),

    eventDate:
      isoDateValue(data.eventDate),

    eventTime:
      nullableString(data.eventTime),

    rescheduleCount:
      typeof data.rescheduleCount === "number" &&
      Number.isSafeInteger(data.rescheduleCount) &&
      data.rescheduleCount > 0
        ? data.rescheduleCount
        : 0,

    originalScheduleEventDate: (() => {
      const orig = data.originalSchedule;
      if (!orig || typeof orig !== "object" || Array.isArray(orig)) return null;
      const rec = orig as Record<string, unknown>;
      return nullableString(rec.eventDateKey) ?? isoDateValue(rec.eventDate);
    })(),

    originalScheduleEventTime: (() => {
      const orig = data.originalSchedule;
      if (!orig || typeof orig !== "object" || Array.isArray(orig)) return null;
      const rec = orig as Record<string, unknown>;
      return nullableString(rec.eventTime);
    })(),

    cancellationReason:
      nullableString(data.cancellationReason),

    createdAt:
      isoDateValue(data.createdAt),

    updatedAt:
      isoDateValue(data.updatedAt),
  };
}

function mapPaymentDocument(
  document: QueryDocumentSnapshot<DocumentData>,
): AdminBookingPayment {
  const data = document.data();

  const amount =
    finiteNumber(data.amount);

  const amountInCentavos =
    integerValue(
      data.amountInCentavos,
      Math.round(amount * 100),
    );

  return {
    id: document.id,

    mainEventId:
      stringValue(data.mainEventId) ||
      stringValue(data.bookingId),

    providerRequestId:
      stringValue(data.providerRequestId),

    providerId:
      stringValue(data.providerId),

    customerId:
      stringValue(data.customerId),

    amount,
    amountInCentavos,
    refundedAmountInCentavos: typeof data.refundedAmountInCentavos === "number" ? data.refundedAmountInCentavos : null,

    currency:
      stringValue(data.currency) || "PHP",

    status:
      normalizePaymentStatus(data.status) ??
      "pending",

    gateway:
      stringValue(data.gateway) ||
      "paymongo",

    paymentType:
      stringValue(data.paymentType),

    refundStatus:
      nullableString(data.refundStatus),

    refundId:
      nullableString(data.refundId),

    refundReason:
      nullableString(data.refundReason),

    createdAt:
      isoDateValue(data.createdAt),

    updatedAt:
      isoDateValue(data.updatedAt),

    paidAt:
      isoDateValue(data.paidAt),

    failedAt:
      isoDateValue(data.failedAt),

    expiredAt:
      isoDateValue(data.expiredAt),

    refundedAt:
      isoDateValue(data.refundedAt),

    refundRequestedAt:
      isoDateValue(
        data.refundRequestedAt,
      ),
  };
}

async function queryAdminBookingStatistics(): Promise<AdminBookingStatistics> {
  const mainEvents = adminDb.collection(
    COLLECTIONS.mainEvents,
  );

  const providerRequests = adminDb.collection(
    COLLECTIONS.providerRequests,
  );

  const payments = adminDb.collection(
    COLLECTIONS.payments,
  );

  const [
    totalBookings,
    draft,
    pendingApproval,
    waitingForPayment,
    confirmed,
    inProgress,
    completed,
    rejected,
    needsReplacement,
    cancelled,
    expired,
    totalRequests,
    pendingRequests,
    confirmedRequests,
    financialTotals,
  ] = await Promise.all([
    mainEvents.count().get(),
    mainEvents.where("status", "==", "draft").count().get(),

    mainEvents
      .where(
        "status",
        "==",
        "pending_provider_approval",
      )
      .count()
      .get(),

    mainEvents
      .where(
        "status",
        "==",
        "waiting_for_down_payment",
      )
      .count()
      .get(),

    mainEvents
      .where("status", "==", "confirmed")
      .count()
      .get(),

    mainEvents
      .where("status", "==", "in_progress")
      .count()
      .get(),

    mainEvents
      .where("status", "==", "completed")
      .count()
      .get(),

    mainEvents
      .where("status", "==", "rejected")
      .count()
      .get(),

    mainEvents
      .where(
        "status",
        "==",
        "needs_provider_replacement",
      )
      .count()
      .get(),

    mainEvents
      .where("status", "==", "cancelled")
      .count()
      .get(),

    mainEvents
      .where("status", "==", "expired")
      .count()
      .get(),

    providerRequests.count().get(),

    providerRequests
      .where("status", "==", "pending")
      .count()
      .get(),

    providerRequests
      .where("status", "==", "confirmed")
      .count()
      .get(),

    queryBookingFinancialStatistics(payments),
  ]);

  const statusCounts = {
    draft: draft.data().count,
    pending_provider_approval: pendingApproval.data().count,
    needs_provider_replacement: needsReplacement.data().count,
    waiting_for_down_payment: waitingForPayment.data().count,
    confirmed: confirmed.data().count,
    in_progress: inProgress.data().count,
    completed: completed.data().count,
    rejected: rejected.data().count,
    cancelled: cancelled.data().count,
    expired: expired.data().count,
  };

  const totalBookingCount = totalBookings.data().count;
  const availablePaymentStatuses =
    await queryAvailablePaymentStatuses(totalBookingCount);

  return {
    totalBookings: totalBookingCount,
    availableStatuses: MAIN_EVENT_STATUSES.filter((status) => statusCounts[status] > 0),
    availablePaymentStatuses,

    pendingApproval:
      pendingApproval.data().count,

    waitingForPayment:
      waitingForPayment.data().count,

    confirmed:
      confirmed.data().count,

    inProgress:
      inProgress.data().count,

    completed:
      completed.data().count,

    rejected:
      rejected.data().count,

    needsProviderReplacement:
      needsReplacement.data().count,

    cancelledOrExpired:
      cancelled.data().count +
      expired.data().count,

    totalProviderRequests:
      totalRequests.data().count,

    pendingProviderRequests:
      pendingRequests.data().count,

    confirmedProviderRequests:
      confirmedRequests.data().count,

    totalPaidAmount: financialTotals.paid,
    totalRefundedAmount: financialTotals.refunded,
  };
}

/**
 * Platform totals stay on single-field indexes.
 * Fully paid and fully refunded amounts use the existing status sum of `amount`.
 * Partial refunds are document reads, capped at 101 so an exact total is not guessed past 100 rows.
 */
async function queryBookingFinancialStatistics(payments: Query<DocumentData>) {
  const [paidSnapshot, refundedSnapshot, partialSnapshot] = await Promise.all([
    payments.where("status", "==", "paid").aggregate({
      amount: AggregateField.sum("amount"),
    }).get(),
    payments.where("status", "==", "refunded").aggregate({
      amount: AggregateField.sum("amount"),
    }).get(),
    payments
      .where("status", "==", "partially_refunded")
      .select("amount", "amountInCentavos", "refundedAmountInCentavos", "status")
      .limit(PARTIAL_REFUND_STATISTICS_LIMIT + 1)
      .get(),
  ]);

  if (partialSnapshot.size > PARTIAL_REFUND_STATISTICS_LIMIT) {
    return {paid: null, refunded: null};
  }

  const paidPesos = readAggregatePesos(paidSnapshot.data().amount);
  const refundedPesos = readAggregatePesos(refundedSnapshot.data().amount);
  if (paidPesos === null || refundedPesos === null) return {paid: null, refunded: null};

  const partials: Pick<AdminBookingPayment, "status" | "amountInCentavos" | "refundedAmountInCentavos">[] = [];
  for (const document of partialSnapshot.docs) {
    const data = document.data();
    const amountInCentavos = partialOriginalCentavos(data);
    if (amountInCentavos === null) return {paid: null, refunded: null};
    partials.push({
      status: "partially_refunded",
      amountInCentavos,
      refundedAmountInCentavos: typeof data.refundedAmountInCentavos === "number"
        ? data.refundedAmountInCentavos
        : null,
    });
  }

  return bookingFinancialStatistics({
    paid: {grossPesos: paidPesos},
    refunded: {grossPesos: refundedPesos},
    partialCount: partials.length,
    partials,
  });
}

function readAggregatePesos(value: unknown): number | null {
  if (value == null) return 0;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** One pesos-to-centavos conversion when the canonical centavo field is absent. Invalid canonical amounts are not repaired. */
function partialOriginalCentavos(data: DocumentData): number | null {
  if (typeof data.amountInCentavos === "number") {
    return Number.isSafeInteger(data.amountInCentavos) && data.amountInCentavos >= 0
      ? data.amountInCentavos
      : null;
  }
  if (typeof data.amount !== "number" || !Number.isFinite(data.amount) || data.amount < 0) return null;
  const centavos = Math.round(data.amount * 100);
  return Number.isSafeInteger(centavos) ? centavos : null;
}

function getAdminBookingStatistics(): Promise<
  AdminBookingStatistics
> {
  const now = Date.now();

  if (
    bookingStatisticsCache &&
    bookingStatisticsCache.expiresAt > now
  ) {
    return bookingStatisticsCache.promise;
  }

  const promise =
    queryAdminBookingStatistics();

  bookingStatisticsCache = {
    expiresAt:
      now + BOOKING_STATISTICS_CACHE_MS,

    promise,
  };

  void promise.catch(() => {
    if (
      bookingStatisticsCache?.promise ===
      promise
    ) {
      bookingStatisticsCache = null;
    }
  });

  return promise;
}

async function queryAvailablePaymentStatuses(
  totalBookingCount: number,
): Promise<AdminBookingPaymentFilterStatus[]> {
  if (totalBookingCount <= 0) {
    return [];
  }

  if (totalBookingCount > AVAILABLE_PAYMENT_STATUS_SCAN_LIMIT) {
    return [...ADMIN_BOOKING_PAYMENT_FILTER_STATUSES];
  }

  const bookingSnapshot = await adminDb
    .collection(COLLECTIONS.mainEvents)
    .select("paymentStatus")
    .limit(AVAILABLE_PAYMENT_STATUS_SCAN_LIMIT + 1)
    .get();

  if (bookingSnapshot.docs.length > AVAILABLE_PAYMENT_STATUS_SCAN_LIMIT) {
    return [...ADMIN_BOOKING_PAYMENT_FILTER_STATUSES];
  }

  if (bookingSnapshot.docs.length === 0) {
    return [];
  }

  const mainEventIds = bookingSnapshot.docs.map((document) => document.id);
  const chunks = chunkValues(mainEventIds, WHERE_IN_LIMIT);

  const [requestSnapshots, paymentSnapshots] = await Promise.all([
    Promise.all(
      chunks.map((chunk) =>
        adminDb
          .collection(COLLECTIONS.providerRequests)
          .where("mainEventId", "in", chunk)
          .select(
            "mainEventId",
            "paymentStatus",
            "settlementSchemaVersion",
            "settlementStatus",
            "grossSettledAmountInCentavos",
            "outstandingAmountInCentavos",
            "financialSnapshot",
          )
          .get(),
      ),
    ),
    Promise.all(
      chunks.map((chunk) =>
        adminDb
          .collection(COLLECTIONS.payments)
          .where("mainEventId", "in", chunk)
          .select("mainEventId", "bookingId", "status")
          .get(),
      ),
    ),
  ]);

  const requestsByMainEventId = new Map<
    string,
    {paymentStatus: PaymentStatus | "partially_paid" | "unpaid" | null}[]
  >();
  for (const snapshot of requestSnapshots) {
    for (const document of snapshot.docs) {
      const data = document.data();
      const mainEventId = stringValue(data.mainEventId);
      if (!mainEventId) continue;
      const list = requestsByMainEventId.get(mainEventId) ?? [];
      list.push({
        paymentStatus: projectAdminProviderRequestPaymentStatus(data),
      });
      requestsByMainEventId.set(mainEventId, list);
    }
  }

  const paymentsByMainEventId = new Map<string, {status: PaymentStatus}[]>();
  for (const snapshot of paymentSnapshots) {
    for (const document of snapshot.docs) {
      const data = document.data();
      const mainEventId =
        stringValue(data.mainEventId) || stringValue(data.bookingId);
      if (!mainEventId) continue;
      const list = paymentsByMainEventId.get(mainEventId) ?? [];
      list.push({
        status: normalizePaymentStatus(data.status) ?? "pending",
      });
      paymentsByMainEventId.set(mainEventId, list);
    }
  }

  const observed = new Set<AdminBookingOverallPaymentStatus>();
  for (const document of bookingSnapshot.docs) {
    const data = document.data();
    const overallStatus = deriveBookingOverallPaymentStatus(
      data.paymentStatus,
      requestsByMainEventId.get(document.id) ?? [],
      paymentsByMainEventId.get(document.id) ?? [],
    );
    observed.add(overallStatus);
  }

  return ADMIN_BOOKING_PAYMENT_FILTER_STATUSES.filter((status) =>
    observed.has(status),
  );
}

function projectAdminProviderRequestPaymentStatus(
  data: DocumentData,
): PaymentStatus | "partially_paid" | "unpaid" | null {
  if (hasBookingSettlement(data)) {
    return projectBookingPayment(data);
  }

  const normalized = stringValue(data.paymentStatus).toLowerCase();
  if (normalized === "unpaid") {
    return "unpaid";
  }

  return normalizePaymentStatus(normalized);
}

function deriveBookingOverallPaymentStatus(
  rawMainEventPaymentStatus: unknown,
  providerRequests: readonly {
    paymentStatus: PaymentStatus | "partially_paid" | "unpaid" | null;
  }[],
  payments: readonly {status: PaymentStatus}[],
): AdminBookingOverallPaymentStatus {
  if (providerRequests.some((request) => request.paymentStatus === null)) {
    return "unavailable";
  }

  if (
    payments.length > 0 &&
    payments.every((payment) => payment.status === "refunded")
  ) {
    return "refunded";
  }

  if (
    providerRequests.length > 0 &&
    providerRequests.every((request) =>
      ["unpaid", "partially_paid", "paid"].includes(request.paymentStatus ?? ""),
    )
  ) {
    if (providerRequests.every((request) => request.paymentStatus === "paid")) {
      return "paid";
    }
    if (providerRequests.every((request) => request.paymentStatus === "unpaid")) {
      return "unpaid";
    }
    return "partially_paid";
  }

  return normalizeOverallPaymentStatus(rawMainEventPaymentStatus, payments);
}

function normalizeOverallPaymentStatus(
  value: unknown,
  payments: readonly {status: PaymentStatus}[],
): AdminBookingOverallPaymentStatus {
  if (payments.length > 0) {
    const statuses = new Set(payments.map((payment) => payment.status));

    if (payments.every((payment) => payment.status === "refunded")) {
      return "refunded";
    }

    if (statuses.has("processing")) {
      return "processing";
    }

    if (statuses.has("pending")) {
      return "pending";
    }

    if (payments.every((payment) => payment.status === "paid")) {
      return "paid";
    }

    if (statuses.has("paid")) {
      return "partially_paid";
    }

    if (statuses.has("failed")) {
      return "failed";
    }

    if (statuses.has("expired")) {
      return "expired";
    }
  }

  const storedValue = stringValue(value).toLowerCase();

  if (isOverallPaymentStatus(storedValue)) {
    return storedValue;
  }

  return "unpaid";
}

function normalizeMainEventStatus(
  value: unknown,
): MainEventStatus {
  const normalized =
    stringValue(value).toLowerCase();

  return isMainEventStatus(normalized)
    ? normalized
    : "draft";
}

function normalizeProviderRequestStatus(
  value: unknown,
): ProviderRequestStatus {
  const normalized =
    stringValue(value).toLowerCase();

  return (
    PROVIDER_REQUEST_STATUSES as
      readonly string[]
  ).includes(normalized)
    ? normalized as ProviderRequestStatus
    : "pending";
}

function normalizeProviderRequestType(
  value: unknown,
): ProviderRequestType {
  const normalized =
    stringValue(value).toLowerCase();

  return (
    PROVIDER_REQUEST_TYPES as
      readonly string[]
  ).includes(normalized)
    ? normalized as ProviderRequestType
    : "addon";
}

function normalizePaymentStatus(
  value: unknown,
): PaymentStatus | null {
  const normalized =
    stringValue(value).toLowerCase();

  return (
    PAYMENT_STATUSES as readonly string[]
  ).includes(normalized)
    ? normalized as PaymentStatus
    : null;
}

function isMainEventStatus(
  value: unknown,
): value is MainEventStatus {
  return (
    MAIN_EVENT_STATUSES as readonly unknown[]
  ).includes(value);
}

function isOverallPaymentStatus(
  value: unknown,
): value is AdminBookingOverallPaymentStatus {
  return [
    "unpaid",
    "pending",
    "processing",
    "partially_paid",
    "paid",
    "failed",
    "expired",
    "refunded",
  ].includes(stringValue(value).toLowerCase());
}

function normalizeDateKey(value: unknown): string {
  const normalized = stringValue(value);
  return isValidPhilippineDateKey(normalized) ? normalized : "";
}

function getDateRange(
  eventDateFrom: string,
  eventDateTo: string,
): {
  start: Date | null;
  end: Date | null;
} {
  const start = eventDateFrom
    ? new Date(`${eventDateFrom}T00:00:00+08:00`)
    : null;
  const end = eventDateTo
    ? new Date(new Date(`${eventDateTo}T00:00:00+08:00`).getTime() + DAY_MS)
    : null;

  return {
    start: start && !Number.isNaN(start.getTime()) ? start : null,
    end: end && !Number.isNaN(end.getTime()) ? end : null,
  };
}

function encodeCursor(
  document: QueryDocumentSnapshot<DocumentData>,
  field: AdminBookingSortField,
): string | null {
  const value = dateValue(
    document.data()[field],
  );

  if (!value) {
    return null;
  }

  const payload: BookingCursor = {
    field,
    milliseconds: value.getTime(),
    documentId: document.id,
  };

  return Buffer.from(
    JSON.stringify(payload),
    "utf8",
  ).toString("base64url");
}

function decodeCursor(
  value: string | null,
): BookingCursor | null {
  if (!value) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url")
        .toString("utf8"),
    ) as Partial<BookingCursor>;

    if (
      (
        parsed.field !== "createdAt" &&
        parsed.field !== "eventDate"
      ) ||
      typeof parsed.milliseconds !==
        "number" ||
      !Number.isFinite(parsed.milliseconds) ||
      typeof parsed.documentId !==
        "string" ||
      !parsed.documentId
    ) {
      return null;
    }

    return {
      field: parsed.field,
      milliseconds: parsed.milliseconds,
      documentId: parsed.documentId,
    };
  } catch {
    return null;
  }
}

function dateValue(
  value: unknown,
): Date | null {
  if (value instanceof Timestamp) {
    return value.toDate();
  }

  if (value instanceof Date) {
    return value;
  }

  if (
    typeof value === "number" &&
    Number.isFinite(value)
  ) {
    return new Date(value);
  }

  if (typeof value === "string") {
    const parsed = new Date(value);

    return Number.isNaN(parsed.getTime())
      ? null
      : parsed;
  }

  return null;
}

function isoDateValue(
  value: unknown,
): string | null {
  return dateValue(value)?.toISOString() ?? null;
}

function stringValue(value: unknown): string {
  return typeof value === "string"
    ? value.trim()
    : value == null
      ? ""
      : String(value).trim();
}

function nullableString(
  value: unknown,
): string | null {
  const result = stringValue(value);

  return result ? result : null;
}

function finiteNumber(
  value: unknown,
  fallback = 0,
): number {
  return typeof value === "number" &&
    Number.isFinite(value)
    ? value
    : fallback;
}

function integerValue(
  value: unknown,
  fallback = 0,
): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value)
    ? value
    : fallback;
}

function countRequestStatus(
  requests:
    readonly AdminBookingProviderRequest[],
  status: ProviderRequestStatus,
): number {
  return requests.reduce(
    (count, request) =>
      request.status === status
        ? count + 1
        : count,
    0,
  );
}

function appendMapValue<T>(
  map: Map<string, T[]>,
  key: string,
  value: T,
): void {
  const current = map.get(key);

  if (current) {
    current.push(value);
  } else {
    map.set(key, [value]);
  }
}

function chunkValues<T>(
  values: readonly T[],
  size: number,
): T[][] {
  const chunks: T[][] = [];

  for (
    let index = 0;
    index < values.length;
    index += size
  ) {
    chunks.push(
      values.slice(index, index + size),
    );
  }

  return chunks;
}

function compareProviderRequests(
  left: AdminBookingProviderRequest,
  right: AdminBookingProviderRequest,
): number {
  return (
    dateMilliseconds(left.createdAt) -
    dateMilliseconds(right.createdAt)
  );
}

function comparePayments(
  left: AdminBookingPayment,
  right: AdminBookingPayment,
): number {
  return (
    dateMilliseconds(right.createdAt) -
    dateMilliseconds(left.createdAt)
  );
}

function dateMilliseconds(
  value: string | null,
): number {
  if (!value) {
    return 0;
  }

  const result = new Date(value).getTime();

  return Number.isNaN(result) ? 0 : result;
}
function projectAdminBookingCompletionHold(
  data: DocumentData,
  status: ProviderRequestStatus,
): AdminBookingCompletionHold | null {
  if (["completed", "cancelled", "expired", "rejected"].includes(status)) {
    return null;
  }

  const lifecycleReconciliationRequired =
    data.lifecycleReconciliationRequired === true;
  const rawReason = nullableString(data.lifecycleReconciliationReason);
  const reconciliationRequired = data.reconciliationRequired === true;
  const hasRefundExecutionLock = data.refundExecutionLock != null;
  const enforcement =
    data.remainingBalanceEnforcement &&
    typeof data.remainingBalanceEnforcement === "object" &&
    !Array.isArray(data.remainingBalanceEnforcement)
      ? (data.remainingBalanceEnforcement as Record<string, unknown>)
      : null;
  const balanceEnforcementStatus = nullableString(enforcement?.status);
  const hasBalanceReconciliation =
    balanceEnforcementStatus === "reconciliation_required";

  if (
    !lifecycleReconciliationRequired &&
    !reconciliationRequired &&
    !hasRefundExecutionLock &&
    !hasBalanceReconciliation
  ) {
    return null;
  }

  const snapshot =
    data.financialSnapshot &&
    typeof data.financialSnapshot === "object" &&
    !Array.isArray(data.financialSnapshot)
      ? (data.financialSnapshot as Record<string, unknown>)
      : null;

  const hasProviderDisbursementEnrollment =
    snapshot !== null && snapshot.providerDisbursementPolicyVersion === 1;

  const isUnenrolledHistoricalV3 =
    data.remainingBalanceTimingSchemaVersion === 3 &&
    data.settlementSchemaVersion === 1 &&
    dateValue(data.financialSnapshotCapturedAt) !== null &&
    snapshot !== null &&
    snapshot.schemaVersion === 1 &&
    snapshot.financialPolicyVersion === 1 &&
    snapshot.currency === "PHP" &&
    !("providerDisbursementPolicyVersion" in snapshot);

  const eligibilityState =
    data.refundEligibilityState &&
    typeof data.refundEligibilityState === "object" &&
    !Array.isArray(data.refundEligibilityState)
      ? (data.refundEligibilityState as Record<string, unknown>)
      : null;

  const hasActiveCancellation =
    data.activeCancellationRequestId != null ||
    data.approvedCancellationRequestId != null ||
    eligibilityState?.activeCancellationRequestId != null;

  const remainingBalanceCheckPending =
    data.remainingBalanceNextCheckAt != null;

  const isMissingEnrollmentHold =
    lifecycleReconciliationRequired &&
    rawReason === "provider_disbursement_enrollment_missing";

  const canReconcileHistoricalCompletion =
    isMissingEnrollmentHold &&
    isUnenrolledHistoricalV3 &&
    !remainingBalanceCheckPending &&
    !reconciliationRequired &&
    !hasRefundExecutionLock &&
    !hasBalanceReconciliation &&
    !hasActiveCancellation;

  return {
    lifecycleReconciliationRequired,
    lifecycleReconciliationReason: rawReason,
    reconciliationRequired,
    hasRefundExecutionLock,
    balanceEnforcementStatus,
    remainingBalanceCheckPending,
    hasProviderDisbursementEnrollment,
    hasActiveCancellation,
    canReconcileHistoricalCompletion,
  };
}

const TERMINAL_COMPLAINT_STATUSES = new Set([
  "resolved",
  "dismissed",
  "closed",
]);
const COMPLAINT_DIAGNOSTIC_LIMIT = 100;

function diagnosticComplaintAffectsBooking(
  complaint: Readonly<Record<string, unknown>>,
  identity: {providerRequestId: string; mainEventId: string; providerId: unknown},
): boolean {
  const safeId = (value: unknown) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{8,160}$/u.test(value);
  for (const field of ["providerRequestId", "bookingId", "mainEventId"]) {
    if (complaint[field] != null && !safeId(complaint[field])) return true;
  }
  if (complaint.providerRequestId != null) {
    return complaint.providerRequestId === identity.providerRequestId;
  }
  if (complaint.bookingId != null || complaint.mainEventId != null) {
    if (
      complaint.bookingId != null &&
      complaint.mainEventId != null &&
      complaint.bookingId !== complaint.mainEventId
    ) {
      return true;
    }
    return (
      (complaint.bookingId ?? complaint.mainEventId) === identity.mainEventId &&
      (complaint.providerId == null || complaint.providerId === identity.providerId)
    );
  }
  return (
    complaint.providerId == null || complaint.providerId === identity.providerId
  );
}

function isClockValue(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/u.test(value);
}

function manilaClockMillis(day: Date, clock: string): number {
  const localDay = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(day);
  return Date.parse(`${localDay}T${clock}:00+08:00`);
}

function diagnosticSettlementIdForEarning(earningId: string): string {
  return `settlement_${createHash("sha256")
    .update(["provider-earning", earningId, "settlement", "v1"].join(":"))
    .digest("hex")
    .slice(0, 32)}`;
}

function collectEvidenceFlagBlockers(
  data: Readonly<Record<string, unknown>>,
  scopeLabel: string,
): string[] {
  const blockers: string[] = [];
  for (const key of [
    "activeCancellationRequestId",
    "approvedCancellationRequestId",
    "refundExecutionLock",
    "activeRefundRequestId",
    "activeDisputeId",
    "activeComplaintId",
  ]) {
    if (data[key] != null) {
      blockers.push(`${scopeLabel} has active lock field "${key}".`);
    }
  }
  for (const key of [
    "reconciliationRequired",
    "hasUnresolvedComplaint",
    "hasUnresolvedDispute",
  ]) {
    if (data[key] != null && data[key] !== false) {
      blockers.push(`${scopeLabel} has "${key}" set.`);
    }
  }
  for (const key of ["disputeStatus", "complaintStatus", "refundStatus"]) {
    if (
      data[key] != null &&
      !["none", "resolved", "dismissed", "closed", "not_requested"].includes(
        String(data[key]),
      )
    ) {
      blockers.push(`${scopeLabel} has ${key} = "${String(data[key])}".`);
    }
  }
  for (const key of [
    "refundedAmountInCentavos",
    "refundReservedAmountInCentavos",
  ]) {
    if (data[key] != null && data[key] !== 0) {
      blockers.push(`${scopeLabel} has non-zero ${key}.`);
    }
  }
  const eligibility = data.refundEligibilityState as {
    activeCancellationRequestId?: unknown;
  } | null;
  if (eligibility?.activeCancellationRequestId != null) {
    blockers.push(`${scopeLabel} has an active cancellation lock in refundEligibilityState.`);
  }
  return blockers;
}

/**
 * Read-only mirror of backend completion-safety checks so Admins can see the
 * exact blocker(s) behind an unclassified or parked Completion hold.
 * Runs only for requests that already carry a completion hold.
 */
async function hydrateCompletionHoldDiagnostics(
  mainEventDocs: readonly DocumentSnapshot<DocumentData>[],
  relations: BookingRelations,
): Promise<void> {
  const heldEntries: Array<{
    mainEventDoc: DocumentSnapshot<DocumentData>;
    request: AdminBookingProviderRequest;
    requestData: DocumentData;
  }> = [];

  for (const mainEventDoc of mainEventDocs) {
    const requests = relations.requestsByMainEventId.get(mainEventDoc.id) ?? [];
    for (const request of requests) {
      if (!request.completionHold) continue;
      const requestDoc = relations.requestDocsById.get(request.id);
      if (!requestDoc) continue;
      heldEntries.push({
        mainEventDoc,
        request,
        requestData: requestDoc.data(),
      });
    }
  }

  if (heldEntries.length === 0) return;

  const nowMs = Date.now();

  await Promise.all(
    heldEntries.map(async ({mainEventDoc, request, requestData}) => {
      const hold = request.completionHold;
      if (!hold) return;
      const mainEventData = mainEventDoc.data() ?? {};
      const blockers: string[] = [];

      // 1. Schedule & eventEndTime checks (mirrors trustedScheduledEventEnd + automaticCompletionAt)
      const requestDate = dateValue(requestData.eventDate);
      const parentDate = dateValue(mainEventData.eventDate);
      const requestTime = requestData.eventTime;
      const requestEndTime = requestData.eventEndTime;
      const historicalDropOff =
        typeof requestData.serviceTier === "string" &&
        requestData.serviceTier.trim().toLowerCase() === "drop_off" &&
        (requestEndTime == null || requestEndTime === "");

      if (!requestDate) {
        blockers.push("Provider request is missing a valid eventDate.");
      }
      if (!isClockValue(requestTime)) {
        blockers.push("Provider request is missing a valid start time (eventTime).");
      }
      if (!historicalDropOff && !isClockValue(requestEndTime)) {
        blockers.push("Provider request is missing a valid end time (eventEndTime).");
      }
      if (
        requestDate &&
        isClockValue(requestTime) &&
        (historicalDropOff || isClockValue(requestEndTime))
      ) {
        const startMs = manilaClockMillis(requestDate, requestTime);
        let endMs = historicalDropOff
          ? startMs
          : manilaClockMillis(requestDate, requestEndTime);
        if (!historicalDropOff && endMs <= startMs) endMs += DAY_MS;

        const frozenStart = dateValue(requestData.eventStartAt);
        if (
          requestData.remainingBalanceTimingSchemaVersion === 3 &&
          (!frozenStart || frozenStart.getTime() !== startMs)
        ) {
          blockers.push(
            "Provider request eventStartAt disagrees with eventDate + eventTime.",
          );
        }

        const parentEndMatches = historicalDropOff
          ? mainEventData.eventEndTime == null || mainEventData.eventEndTime === ""
          : mainEventData.eventEndTime === requestEndTime;
        if (
          !parentDate ||
          parentDate.getTime() !== requestDate.getTime() ||
          mainEventData.eventTime !== requestTime ||
          !parentEndMatches
        ) {
          blockers.push(
            "Provider request schedule (eventDate / eventTime / eventEndTime) disagrees with the main event.",
          );
        }

        const autoCompleteAtMs = endMs + DAY_MS;
        if (nowMs < endMs) {
          blockers.push(
            "Scheduled event end time has not been reached yet.",
          );
        } else if (nowMs < autoCompleteAtMs) {
          blockers.push(
            "24-hour automatic completion window after event end has not elapsed yet.",
          );
        }
      }

      // 2. Settlement & payment checks
      if (requestData.settlementStatus !== "fully_settled") {
        blockers.push(
          `Settlement status is "${stringValue(requestData.settlementStatus) || "missing"}" instead of "fully_settled".`,
        );
      }
      if (
        typeof requestData.outstandingAmountInCentavos !== "number" ||
        requestData.outstandingAmountInCentavos !== 0
      ) {
        blockers.push(
          `Outstanding balance is non-zero (${String(requestData.outstandingAmountInCentavos ?? "missing")} centavos).`,
        );
      }
      const linkedPaymentDocs =
        relations.paymentDocsByRequestId.get(request.id) ?? [];
      if (linkedPaymentDocs.length === 0) {
        blockers.push("No payment record is linked to this provider request.");
      } else {
        for (const paymentDoc of linkedPaymentDocs) {
          const paymentData = paymentDoc.data();
          if (paymentData.status !== "paid") {
            blockers.push(
              `Linked payment has status "${stringValue(paymentData.status) || "unknown"}" instead of "paid".`,
            );
          }
          blockers.push(
            ...collectEvidenceFlagBlockers(paymentData, "Linked payment"),
          );
        }
      }

      // 3. Request & main event safety flags (excluding request.lifecycleReconciliationRequired itself)
      blockers.push(
        ...collectEvidenceFlagBlockers(requestData, "Provider request"),
      );
      blockers.push(
        ...collectEvidenceFlagBlockers(mainEventData, "Main event"),
      );
      if (mainEventData.lifecycleReconciliationRequired === true) {
        blockers.push('Main event has "lifecycleReconciliationRequired" set.');
      }
      const eligibilityRecord =
        requestData.refundEligibilityState &&
        typeof requestData.refundEligibilityState === "object" &&
        !Array.isArray(requestData.refundEligibilityState)
          ? (requestData.refundEligibilityState as Record<string, unknown>)
          : null;
      if (
        request.status === "in_progress" &&
        eligibilityRecord &&
        eligibilityRecord.currentStage !== "service_started"
      ) {
        blockers.push(
          `Refund eligibility stage is "${stringValue(eligibilityRecord.currentStage) || "missing"}" instead of "service_started".`,
        );
      }

      // 4. Main event providerRequestIds linkage check
      const canonicalIds = mainEventData.providerRequestIds;
      const linkedRequests =
        relations.requestsByMainEventId.get(mainEventDoc.id) ?? [];
      if (
        !Array.isArray(canonicalIds) ||
        canonicalIds.length !== linkedRequests.length ||
        !canonicalIds.includes(request.id)
      ) {
        blockers.push(
          "Main event providerRequestIds linkage does not match linked provider requests.",
        );
      }

      // 5. Disbursement enrollment check
      if (!hold.hasProviderDisbursementEnrollment) {
        blockers.push(
          "Original financial snapshot does not have providerDisbursementPolicyVersion = 1 (historical pre-v1 booking).",
        );
      }

      // 5b. Provider earnings, settlements, and legacy company advance consistency
      if (requestData.settlementSchemaVersion === 1 && linkedPaymentDocs.length > 0) {
        try {
          const paymentIds = [
            ...new Set(
              [
                nullableString(requestData.initialPaymentId),
                nullableString(requestData.remainingBalancePaymentId),
                ...linkedPaymentDocs.map((doc) => doc.id),
              ].filter((id): id is string => Boolean(id)),
            ),
          ];
          const [earningSnaps, settlementSnaps] = await Promise.all([
            Promise.all(
              paymentIds.map((id) =>
                adminDb.collection(COLLECTIONS.providerEarnings).doc(id).get(),
              ),
            ),
            Promise.all(
              paymentIds.map((id) =>
                adminDb
                  .collection(COLLECTIONS.providerSettlements)
                  .doc(diagnosticSettlementIdForEarning(id))
                  .get(),
              ),
            ),
          ]);

          const requestAdvanceId =
            requestData.companyAdvanceRequestStatus === "approved"
              ? nullableString(requestData.companyAdvanceId)
              : null;
          let advanceData: DocumentData | null = null;
          let advancePayoutValid = false;
          if (requestAdvanceId) {
            const advanceSnap = await adminDb
              .collection(COLLECTIONS.companyProviderAdvances)
              .doc(requestAdvanceId)
              .get();
            if (advanceSnap.exists) {
              advanceData = advanceSnap.data() ?? null;
              const payoutId = nullableString(advanceData?.advancePayoutId);
              if (payoutId) {
                const payoutSnap = await adminDb
                  .collection(COLLECTIONS.companyAdvancePayouts)
                  .doc(payoutId)
                  .get();
                const payout = payoutSnap.exists ? payoutSnap.data() ?? null : null;
                advancePayoutValid =
                  payout !== null &&
                  payout.status === "succeeded" &&
                  payout.advanceId === requestAdvanceId &&
                  payout.amountInCentavos === advanceData?.amountInCentavos;
              }
            }
          }

          for (let index = 0; index < paymentIds.length; index += 1) {
            const paymentId = paymentIds[index];
            const earningSnap = earningSnaps[index];
            const settlementSnap = settlementSnaps[index];

            if (!earningSnap?.exists) {
              blockers.push(
                `Provider earning record for payment ${paymentId} is missing.`,
              );
              continue;
            }

            const earning = earningSnap.data() ?? {};
            const isDirectSplit =
              earning.settlementRoutingMode === "direct_provider_split_v1";
            const releasedByAdvance =
              requestAdvanceId !== null &&
              earning.companyAdvanceId === requestAdvanceId &&
              earning.companyAdvanceAvailabilityReleasedAt != null;

            if (isDirectSplit) {
              if (
                (earning.status !== "paid" && earning.status !== "reversed") ||
                earning.pendingAmountInCentavos !== 0 ||
                earning.availableAmountInCentavos !== 0
              ) {
                blockers.push(
                  `Direct-split provider earning ${paymentId} has inconsistent settlement buckets.`,
                );
              }
            } else if (releasedByAdvance) {
              if (!advanceData || !advancePayoutValid) {
                blockers.push(
                  `Legacy company advance record ${requestAdvanceId} is missing or incomplete.`,
                );
              } else if (
                advanceData.status !== "repaid" &&
                advanceData.status !== "outstanding"
              ) {
                blockers.push(
                  `Legacy company advance ${requestAdvanceId} has unexpected status "${stringValue(advanceData.status) || "unknown"}".`,
                );
              }
            } else if (
              Number(earning.availableAmountInCentavos ?? 0) !== 0 ||
              Number(earning.paidAmountInCentavos ?? 0) !== 0
            ) {
              blockers.push(
                `Provider earning ${paymentId} already contains released or paid funds without a verified company advance.`,
              );
            }

            if (settlementSnap?.exists) {
              const settlement = settlementSnap.data() ?? {};
              if (settlement.reconciliationRequired === true) {
                blockers.push(
                  `Provider settlement for payment ${paymentId} is flagged for reconciliation.`,
                );
              } else if (
                !isDirectSplit &&
                !releasedByAdvance &&
                settlement.status !== "awaiting_availability"
              ) {
                blockers.push(
                  `Provider settlement for payment ${paymentId} has status "${stringValue(settlement.status) || "unknown"}" instead of "awaiting_availability".`,
                );
              }
            }
          }
        } catch {
          blockers.push(
            "Could not verify provider earnings or settlement records.",
          );
        }
      }

      // 6. Provider & provider owner operational eligibility
      const provider = relations.providersById.get(request.providerId);
      if (!provider) {
        blockers.push("Linked provider profile could not be found.");
      } else {
        if (
          !provider.isActive ||
          provider.isDeleted ||
          provider.isSuspended ||
          provider.verificationStatus !== "approved"
        ) {
          blockers.push(
            "Provider account is not currently active and operationally approved.",
          );
        }
        const requestOwnerId = nullableString(requestData.providerOwnerId);
        if (!provider.ownerId || provider.ownerId !== requestOwnerId) {
          blockers.push(
            "Provider request ownerId does not match the provider profile ownerId.",
          );
        } else {
          try {
            const ownerSnapshot = await adminDb
              .collection(COLLECTIONS.users)
              .doc(provider.ownerId)
              .get();
            const ownerData = ownerSnapshot.data();
            if (
              !ownerSnapshot.exists ||
              !ownerData ||
              ownerData.role !== "provider" ||
              ownerData.providerId !== request.providerId ||
              ownerData.accountStatus !== "active" ||
              ownerData.isActive === false ||
              ownerData.isBlocked === true ||
              ownerData.isDeleted === true
            ) {
              blockers.push(
                "Provider owner user account is inactive, blocked, or not linked to this provider.",
              );
            }
          } catch {
            blockers.push("Could not verify provider owner user account.");
          }
        }
      }

      // 7. Complaints check (exact mirror of assertCompletionSafetyInTransaction)
      try {
        const customerId = stringValue(requestData.customerId) || stringValue(mainEventData.customerId);
        const complaintQueries = [
          adminDb
            .collection(COLLECTIONS.complaints)
            .where("providerRequestId", "==", request.id)
            .limit(COMPLAINT_DIAGNOSTIC_LIMIT + 1)
            .get(),
          adminDb
            .collection(COLLECTIONS.complaints)
            .where("bookingId", "==", mainEventDoc.id)
            .limit(COMPLAINT_DIAGNOSTIC_LIMIT + 1)
            .get(),
          adminDb
            .collection(COLLECTIONS.complaints)
            .where("mainEventId", "==", mainEventDoc.id)
            .limit(COMPLAINT_DIAGNOSTIC_LIMIT + 1)
            .get(),
          adminDb
            .collection(COLLECTIONS.complaints)
            .where("providerId", "==", request.providerId)
            .limit(COMPLAINT_DIAGNOSTIC_LIMIT + 1)
            .get(),
          ...(customerId
            ? [
                adminDb
                  .collection(COLLECTIONS.complaints)
                  .where("userId", "==", customerId)
                  .limit(COMPLAINT_DIAGNOSTIC_LIMIT + 1)
                  .get(),
              ]
            : []),
        ];
        const snapshots = await Promise.all(complaintQueries);
        const seenComplaintIds = new Set<string>();
        let unresolvedComplaints = 0;
        let missingResolutionAudit = 0;
        const unresolvedStatuses = new Set<string>();
        let overflowed = false;

        for (const snap of snapshots) {
          if (snap.size > COMPLAINT_DIAGNOSTIC_LIMIT) overflowed = true;
          for (const doc of snap.docs) {
            if (seenComplaintIds.has(doc.id)) continue;
            seenComplaintIds.add(doc.id);
            const complaint = doc.data();
            if (
              !diagnosticComplaintAffectsBooking(complaint, {
                providerRequestId: request.id,
                mainEventId: mainEventDoc.id,
                providerId: request.providerId,
              })
            ) {
              continue;
            }
            const status = String(complaint.status ?? "unknown");
            if (!TERMINAL_COMPLAINT_STATUSES.has(status)) {
              unresolvedComplaints += 1;
              unresolvedStatuses.add(status);
            } else if (
              !(complaint.resolvedAt instanceof Timestamp) ||
              typeof complaint.resolvedBy !== "string" ||
              !complaint.resolvedBy.trim()
            ) {
              missingResolutionAudit += 1;
            }
          }
        }

        if (overflowed) {
          blockers.push(
            "More than 100 linked complaints found; safety check fails closed.",
          );
        }
        if (unresolvedComplaints > 0) {
          blockers.push(
            `${unresolvedComplaints} unresolved ${unresolvedComplaints === 1 ? "complaint" : "complaints"} affecting this booking, provider, or customer (status: ${[...unresolvedStatuses].join(", ")}).`,
          );
        }
        if (missingResolutionAudit > 0) {
          blockers.push(
            `${missingResolutionAudit} closed ${missingResolutionAudit === 1 ? "complaint is" : "complaints are"} missing resolvedAt or resolvedBy metadata.`,
          );
        }
      } catch {
        blockers.push("Could not verify linked complaint records.");
      }

      hold.blockers = [...new Set(blockers)];
    }),
  );
}

async function loadBookingChangeRecords(
  mainEventId: string,
  providerRequests: readonly AdminBookingProviderRequest[],
): Promise<AdminBookingChangeRecord[]> {
  try {
    const providerNameByRequestId = new Map(
      providerRequests.map((req) => [req.id, req.providerName]),
    );
    const snap = await adminDb
      .collection("providerRequestChangeRequests")
      .where("mainEventId", "==", mainEventId)
      .limit(50)
      .get();

    const records: AdminBookingChangeRecord[] = snap.docs.map((doc) => {
      const data = doc.data() ?? {};
      const prev =
        data.previousDetails && typeof data.previousDetails === "object"
          ? (data.previousDetails as Record<string, unknown>)
          : {};
      const next =
        data.requestedDetails && typeof data.requestedDetails === "object"
          ? (data.requestedDetails as Record<string, unknown>)
          : {};
      const providerRequestId = stringValue(data.providerRequestId);
      return {
        id: doc.id,
        providerRequestId,
        providerName:
          providerNameByRequestId.get(providerRequestId) ?? "Provider",
        status: stringValue(data.status) || "pending",
        customerName: nullableString(data.customerName),
        reason: stringValue(data.reason),
        previousEventDate: nullableString(prev.eventDate),
        previousEventTime: nullableString(prev.eventTime),
        requestedEventDate: nullableString(next.eventDate),
        requestedEventTime: nullableString(next.eventTime),
        reviewedByName:
          nullableString(data.reviewedByName) ??
          nullableString(data.reviewedBy),
        declineReason: nullableString(data.declineReason),
        providerNote: nullableString(data.providerNote),
        updatedBookingStatus: nullableString(data.updatedBookingStatus),
        submittedAt: isoDateValue(data.submittedAt),
        reviewedAt: isoDateValue(data.reviewedAt),
      };
    });

    return records.sort((a, b) =>
      (b.submittedAt ?? "").localeCompare(a.submittedAt ?? ""),
    );
  } catch {
    return [];
  }
}

import {bookingPolicyV3Presentation} from "@/lib/payments/booking-policy-v3-presentation";
