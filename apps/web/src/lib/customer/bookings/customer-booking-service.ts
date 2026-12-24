import {arrangedPaymentView} from "@/lib/payments/arranged-payment-view";
import {parseBookingDiscountSnapshot} from "@feasta/shared-types";
import {projectInitialPaymentDeadline} from "./customer-booking-initial-payment-deadline";
import {lifecycleEvidence, linkedLifecycleEvidence} from "@/lib/presentation/booking-lifecycle";
import "server-only";
import {customerBookingServiceVat, specialOfferBreakdown} from "./customer-booking-service-vat";
import {bookingPolicyV3Presentation} from "@/lib/payments/booking-policy-v3-presentation";
import {hasBookingSettlement, projectBookingPayment} from "@/lib/payments/booking-payment-projection";
import {
  customerBookingCheckoutOptions,
  customerBookingCustomPaymentBounds,
} from "./customer-booking-checkout-options";
import {customerInitialPaymentExplanation} from "./customer-booking-initial-payment-eligibility";
import {balanceEnforcementPresentation} from "@/lib/payments/remaining-balance-enforcement";
import {parseBookingCancellationCutoffView} from "@/lib/provider/cancellation-cutoff-view";

import {createHash} from "node:crypto";

import {
  FieldPath,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {
  MAIN_EVENT_STATUSES,
  PROVIDER_REQUEST_STATUSES,
  PROVIDER_REQUEST_TYPES,
  type MainEventStatus,
  type ProviderRequestStatus,
  type ProviderRequestType,
} from "@feasta/shared-types";

import type {
  CustomerBooking,
  CustomerBookingDetailPageResult,
  CustomerBookingDetailsResult,
  CustomerBookingFilters,
  CustomerBookingPage,
  CustomerBookingResults,
  CustomerBookingProviderRequest,
  CustomerBookingService,
  CustomerRemainingBalanceStatus,
  CustomerBookingStatistics,
} from "@/lib/customer/bookings/customer-booking-types";
import {
  normalizeCustomerBookingAggregateCounts,
  normalizeCustomerBookingProviderPaymentConfirmationFields,
  normalizeCustomerBookingProviderResponseFields,
} from "@/lib/customer/bookings/customer-booking-data-normalizers";
import {
  isCanonicalOwnedProviderRequest,
  normalizeCanonicalProviderRequestIds,
} from "@/lib/customer/bookings/customer-booking-membership";
import {countPendingProviderResponses} from "./customer-booking-pending";
import {
  canCustomerReviewProviderRequest,
  normalizeCustomerBookingReviewStatus,
} from "@/lib/customer/bookings/customer-booking-review";
import type {
  PendingCustomerReviewPrompt,
} from "@/lib/customer/reviews/customer-review-prompt";
import {
  compareCustomerBookingTimelineEntries,
  normalizeCustomerBookingTimelineData,
} from "@/lib/customer/bookings/customer-booking-timeline-normalizer";
import {
  customerBookingStatusesForFilter,
  isCustomerBookingStatusFilter,
} from "@/lib/customer/bookings/customer-booking-status";
import {requireCustomer} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {countFirestoreQuery} from "@/lib/firebase/count-query";
import {computeTotalPages} from "@/lib/pagination";

const COLLECTIONS = {
  mainEvents: "mainEvents",
  providerRequests: "providerRequests",
  reviews: "reviews",
} as const;

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 30;
const MAX_TIMELINE_ENTRIES = 100;
const SAFE_DOCUMENT_ID = /^[A-Za-z0-9_-]{1,160}$/u;

type NormalizedFilters = {
  search: string;
  status: CustomerBookingFilters["status"];
  pageSize: number;
  cursor: string | null;
};

type BookingCursor = {
  createdAtMilliseconds: number;
  documentId: string;
};

export async function getCustomerBookingPage(
  input: CustomerBookingFilters,
): Promise<CustomerBookingPage> {
  const customer = await requireCustomer();
  const [results, statistics] = await Promise.all([
    getOwnedCustomerBookingResults(customer.uid, input),
    getCustomerBookingStatistics(customer.uid),
  ]);

  return {
    ...results,
    statistics,
  };
}

export async function getCustomerBookingResults(
  input: CustomerBookingFilters,
): Promise<CustomerBookingResults> {
  const customer = await requireCustomer();

  return getOwnedCustomerBookingResults(customer.uid, input);
}

/** Refresh only displayed documents; never rerun the history-scanning search path. */
export async function revalidateVisibleCustomerBookings(
  bookingIds: readonly string[],
  input: CustomerBookingFilters,
  statusChanged: boolean,
): Promise<{bookings: CustomerBooking[]; statistics?: CustomerBookingStatistics}> {
  const customer = await requireCustomer();
  const filters = normalizeFilters(input);
  const ids = [...new Set(bookingIds)].filter((id) => SAFE_DOCUMENT_ID.test(id)).slice(0, filters.pageSize);
  const documents = ids.length
    ? await adminDb.getAll(...ids.map((id) => adminDb.collection(COLLECTIONS.mainEvents).doc(id)))
    : [];
  const visible = documents.filter((document) => {
    const data = document.data();
    return document.exists && data?.customerId === customer.uid && data.isDeleted !== true &&
      statusMatchesFilter(data.status, filters.status) &&
      (filters.status !== "awaiting_provider" || countPendingProviderResponses(data) > 0) &&
      (!filters.search || document.id === filters.search ||
        stringValue(data.bookingCode).toUpperCase().startsWith(filters.search.toUpperCase()));
  });
  const bookings = await Promise.all(visible.map((document) => mapBookingWithLinkedEvidence(document)));
  return statusChanged
    ? {bookings, statistics: await getCustomerBookingStatistics(customer.uid)}
    : {bookings};
}

async function getOwnedCustomerBookingResults(
  customerId: string,
  input: CustomerBookingFilters,
): Promise<CustomerBookingResults> {
  const filters = normalizeFilters(input);

  if (filters.search) {
    const bookings = await searchOwnedBookings(customerId, filters);

    return {
      bookings,
      nextCursor: null,
      hasMore: false,
      totalCount: bookings.length,
      totalPages: 1,
    };
  }

  let query: Query<DocumentData> = adminDb
    .collection(COLLECTIONS.mainEvents)
    .where("customerId", "==", customerId);

  const statuses = customerBookingStatusesForFilter(filters.status);

  if (statuses?.length === 1) {
    query = query.where("status", "==", statuses[0]);
  } else if (statuses && statuses.length > 1) {
    query = query.where("status", "in", statuses);
  }

  query = query
    .orderBy("createdAt", "desc")
    .orderBy(FieldPath.documentId(), "desc");

  const countQuery = query;
  const cursor = decodeCursor(filters.cursor);

  if (cursor) {
    query = query.startAfter(
      Timestamp.fromMillis(cursor.createdAtMilliseconds),
      cursor.documentId,
    );
  }

  // Awaiting-provider bookings must have at least one unanswered
  // provider request. A declined-only booking is not pending.
  //
  // Scan the existing indexed status query in bounded batches.
  // Keep scanning until a full page of matching bookings is found
  // or the query is exhausted. No new Firestore index is required.
  if (filters.status === "awaiting_provider") {
    const batchSize = Math.max(30, filters.pageSize + 1);
    let scanQuery = query;

    const matchingDocuments: QueryDocumentSnapshot<DocumentData>[] = [];

    for (;;) {
      const batch = await scanQuery.limit(batchSize).get();

      for (const document of batch.docs) {
        if (countPendingProviderResponses(document.data()) > 0) {
          matchingDocuments.push(document);

          if (matchingDocuments.length > filters.pageSize) {
            break;
          }
        }
      }

      if (
        matchingDocuments.length > filters.pageSize ||
        batch.docs.length < batchSize
      ) {
        break;
      }

      const lastScanned = batch.docs.at(-1);

      if (!lastScanned) {
        break;
      }

      scanQuery = scanQuery.startAfter(lastScanned);
    }

    const hasMore = matchingDocuments.length > filters.pageSize;
    const documents = matchingDocuments.slice(0, filters.pageSize);
    const lastDocument = documents.at(-1) ?? null;

    return {
      bookings: await Promise.all(documents.map(document => mapBookingWithLinkedEvidence(document))),
      nextCursor:
        hasMore && lastDocument
          ? encodeCursor(lastDocument)
          : null,
      hasMore,
      totalCount: !cursor && !hasMore ? documents.length : null,
      totalPages: !cursor && !hasMore ? 1 : null,
    };
  }

  const [snapshot, totalCount] = await Promise.all([
    query.limit(filters.pageSize + 1).get(),
    countFirestoreQuery(countQuery),
  ]);

  const hasMore = snapshot.docs.length > filters.pageSize;
  const documents = hasMore
    ? snapshot.docs.slice(0, filters.pageSize)
    : snapshot.docs;
  const lastDocument = documents.at(-1) ?? null;

  return {
    bookings: await Promise.all(documents.map(document => mapBookingWithLinkedEvidence(document))),
    nextCursor:
      hasMore && lastDocument
        ? encodeCursor(lastDocument)
        : null,
    hasMore,
    totalCount,
    totalPages: computeTotalPages(totalCount, filters.pageSize),
  };
}

export async function getCustomerBookingDetails(
  bookingId: string,
): Promise<CustomerBookingDetailsResult> {
  const ownedBooking = await loadOwnedCustomerBooking(bookingId);
  const providerRequests = await loadOwnedProviderRequests(
    ownedBooking.id,
    ownedBooking.customerId,
    ownedBooking.providerRequestIds,
    normalizeMainEventStatus(ownedBooking.snapshot.data()?.status),
    false,
  );

  return {
    details: {
      booking: await mapBookingWithLinkedEvidence(ownedBooking.snapshot, providerRequests),
      providerRequests,
    },
  };
}

export async function getCustomerBookingDetailsWithTimeline(
  bookingId: string,
): Promise<CustomerBookingDetailPageResult> {
  const ownedBooking = await loadOwnedCustomerBooking(bookingId);
  const mainEventStatus = normalizeMainEventStatus(
    ownedBooking.snapshot.data()?.status,
  );

  const [providerRequests, timelineSnapshot] = await Promise.all([
    loadOwnedProviderRequests(
      ownedBooking.id,
      ownedBooking.customerId,
      ownedBooking.providerRequestIds,
      mainEventStatus,
      mainEventStatus === "completed",
    ),
    ownedBooking.snapshot.ref
      .collection("timeline")
      .orderBy("createdAt", "desc")
      .limit(MAX_TIMELINE_ENTRIES + 1)
      .get(),
  ]);

  const providerNames = new Map(
    providerRequests.map((request) => [
      request.providerRequestId,
      request.providerName,
    ]),
  );
  const timelineDocuments = timelineSnapshot.docs.slice(
    0,
    MAX_TIMELINE_ENTRIES,
  );
  const entries = timelineDocuments
    .flatMap((document) => {
      const entry = normalizeCustomerBookingTimelineData(
        document.id,
        document.data(),
        providerNames,
      );
      return entry ? [entry] : [];
    })
    .sort(compareCustomerBookingTimelineEntries);

  return {
    details: {
      booking: await mapBookingWithLinkedEvidence(ownedBooking.snapshot, providerRequests),
      providerRequests,
    },
    timeline: {
      entries,
      truncated: timelineSnapshot.docs.length > MAX_TIMELINE_ENTRIES,
    },
  };
}

export async function getPendingCustomerReviewPrompts(): Promise<
  PendingCustomerReviewPrompt[]
> {
  const customer = await requireCustomer();
  return getPendingCustomerReviewPromptsForUid(customer.uid);
}

/**
 * Loads up to 6 completed, unreviewed provider services from the customer's
 * most recently completed bookings using bounded direct reads.
 */
export async function getPendingCustomerReviewPromptsForUid(
  customerId: string,
): Promise<PendingCustomerReviewPrompt[]> {
  const normalizedCustomerId = customerId.trim();
  if (!SAFE_DOCUMENT_ID.test(normalizedCustomerId)) {
    return [];
  }

  const completedSnapshot = await adminDb
    .collection(COLLECTIONS.mainEvents)
    .where("customerId", "==", normalizedCustomerId)
    .where("status", "==", "completed")
    .orderBy(FieldPath.documentId(), "desc")
    .limit(10)
    .get();

  const completedBookings = completedSnapshot.docs
    .filter((document) => document.data().isDeleted !== true)
    .map((document) => ({
      booking: mapBookingDocument(document),
      providerRequestIds: normalizeCanonicalProviderRequestIds(
        document.data().providerRequestIds,
      ),
    }))
    .filter((entry) => entry.providerRequestIds.length > 0)
    .sort((left, right) => {
      const leftMs = parseIsoMillis(
        left.booking.completedAt ??
          left.booking.updatedAt ??
          left.booking.eventDate ??
          left.booking.createdAt,
      );
      const rightMs = parseIsoMillis(
        right.booking.completedAt ??
          right.booking.updatedAt ??
          right.booking.eventDate ??
          right.booking.createdAt,
      );
      if (rightMs !== leftMs) return rightMs - leftMs;
      return right.booking.id.localeCompare(left.booking.id);
    })
    .slice(0, 5);

  if (completedBookings.length === 0) {
    return [];
  }

  const requestLists = await Promise.all(
    completedBookings.map(({booking, providerRequestIds}) =>
      loadOwnedProviderRequests(
        booking.id,
        normalizedCustomerId,
        providerRequestIds,
        "completed",
        true,
      )),
  );

  const prompts: PendingCustomerReviewPrompt[] = [];
  for (let i = 0; i < completedBookings.length; i += 1) {
    const {booking} = completedBookings[i];
    const requests = requestLists[i];
    for (const request of requests) {
      if (prompts.length >= 6) break;
      if (!canCustomerReviewProviderRequest(booking, request)) continue;

      const serviceName =
        request.packageName?.trim() ||
        request.services[0]?.name?.trim() ||
        booking.packageName?.trim() ||
        "Booked service";

      prompts.push({
        providerRequestId: request.providerRequestId,
        bookingId: booking.id,
        bookingCode: booking.bookingCode,
        providerName: request.providerName,
        serviceName,
        eventType: booking.eventType,
        eventDate: booking.eventDate,
        completedAt: request.completedAt ?? booking.completedAt,
      });
    }
    if (prompts.length >= 6) break;
  }

  return prompts;
}

function parseIsoMillis(value: string | null): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export class CustomerBookingUnavailableError extends Error {
  constructor() {
    super("The booking could not be found.");
    this.name = "CustomerBookingUnavailableError";
  }
}

export function isCustomerBookingUnavailableError(
  error: unknown,
): error is CustomerBookingUnavailableError {
  return error instanceof CustomerBookingUnavailableError;
}

async function loadOwnedCustomerBooking(
  bookingId: string,
): Promise<{
  id: string;
  customerId: string;
  providerRequestIds: string[];
  snapshot: DocumentSnapshot<DocumentData>;
}> {
  const customer = await requireCustomer();
  const normalizedBookingId = normalizeOwnedBookingId(bookingId);
  const bookingSnapshot = await adminDb
    .collection(COLLECTIONS.mainEvents)
    .doc(normalizedBookingId)
    .get();
  const bookingData = bookingSnapshot.data();

  if (
    !bookingSnapshot.exists ||
    bookingData?.customerId !== customer.uid ||
    bookingData.isDeleted === true
  ) {
    throw new CustomerBookingUnavailableError();
  }

  return {
    id: normalizedBookingId,
    customerId: customer.uid,
    providerRequestIds: normalizeCanonicalProviderRequestIds(
      bookingData.providerRequestIds,
    ),
    snapshot: bookingSnapshot,
  };
}

async function loadOwnedProviderRequests(
  bookingId: string,
  customerId: string,
  providerRequestIds: readonly string[],
  mainEventStatus: MainEventStatus,
  includeReviewStatus: boolean,
): Promise<CustomerBookingProviderRequest[]> {
  if (providerRequestIds.length === 0) return [];

  const canonicalProviderRequestIds = new Set(providerRequestIds);
  const requestReferences = providerRequestIds.map((providerRequestId) =>
    adminDb
      .collection(COLLECTIONS.providerRequests)
      .doc(providerRequestId));
  const reviewReferences = includeReviewStatus
    ? providerRequestIds.map((providerRequestId) =>
        adminDb
          .collection(COLLECTIONS.reviews)
          .doc(canonicalCustomerReviewId(providerRequestId, customerId)))
    : [];
  const [requestSnapshots, reviewSnapshots] = await Promise.all([
    adminDb.getAll(...requestReferences),
    includeReviewStatus
      ? adminDb.getAll(...reviewReferences)
      : Promise.resolve([]),
  ]);
  const reviewsByProviderRequestId = new Map(
    providerRequestIds.map((providerRequestId, index) => [
      providerRequestId,
      reviewSnapshots[index],
    ]),
  );

  return requestSnapshots
    .filter((document) => {
      if (!document.exists) return false;
      const data = document.data() ?? {};

      return isCanonicalOwnedProviderRequest({
        documentId: document.id,
        storedProviderRequestId: data.providerRequestId,
        mainEventId: data.mainEventId,
        customerId: data.customerId,
      }, {
        mainEventId: bookingId,
        customerId,
        canonicalProviderRequestIds,
      });
    })
    .sort(compareProviderRequestDocuments)
    .map((document) => {
      const request = mapProviderRequestDocument(document, mainEventStatus);
      return {
        ...request,
        reviewStatus: includeReviewStatus
          ? normalizeCustomerBookingReviewStatus({
              reviewExists:
                reviewsByProviderRequestId.get(document.id)?.exists === true,
              reviewData:
                reviewsByProviderRequestId.get(document.id)?.data() ?? {},
              request,
              bookingId,
              customerId,
              mainEventStatus,
            })
          : "unavailable",
      };
    });
}

function compareProviderRequestDocuments(
  left: DocumentSnapshot<DocumentData>,
  right: DocumentSnapshot<DocumentData>,
): number {
  const leftCreatedAt = dateValue(left.data()?.createdAt)?.getTime() ??
    Number.POSITIVE_INFINITY;
  const rightCreatedAt = dateValue(right.data()?.createdAt)?.getTime() ??
    Number.POSITIVE_INFINITY;

  return leftCreatedAt - rightCreatedAt || left.id.localeCompare(right.id);
}

function normalizeFilters(
  input: CustomerBookingFilters,
): NormalizedFilters {
  const pageSize =
    Number.isInteger(input.pageSize) && input.pageSize > 0
      ? Math.min(input.pageSize, MAX_PAGE_SIZE)
      : DEFAULT_PAGE_SIZE;
  const status = isCustomerBookingStatusFilter(input.status) ?
    input.status :
    "all";

  return {
    search: stringValue(input.search),
    status,
    pageSize,
    cursor:
      typeof input.cursor === "string" && input.cursor.trim()
        ? input.cursor.trim()
        : null,
  };
}

async function searchOwnedBookings(
  customerId: string,
  filters: NormalizedFilters,
): Promise<CustomerBooking[]> {
  const prefix = filters.search.toUpperCase();
  // Prefix matching stays inside this customer's bookings. A global booking-code
  // range would read other customers and could hide this customer's match.
  const directDocumentPromise = SAFE_DOCUMENT_ID.test(filters.search)
    ? adminDb
        .collection(COLLECTIONS.mainEvents)
        .doc(filters.search)
        .get()
    : Promise.resolve(null);
  const ownedSnapshotPromise = adminDb
    .collection(COLLECTIONS.mainEvents)
    .where("customerId", "==", customerId)
    .get();
  const [directDocument, ownedSnapshot] = await Promise.all([
    directDocumentPromise,
    ownedSnapshotPromise,
  ]);
  const documents = new Map<string, DocumentSnapshot<DocumentData>>();

  for (const document of ownedSnapshot.docs) {
    const data = document.data() ?? {};
    const code = stringValue(data.bookingCode).toUpperCase();
    if (document.id === filters.search || code.startsWith(prefix)) {
      documents.set(document.id, document);
    }
  }

  if (directDocument?.exists) {
    const data = directDocument.data() ?? {};
    const code = stringValue(data.bookingCode).toUpperCase();
    if (
      data.customerId === customerId &&
      (directDocument.id === filters.search || code.startsWith(prefix))
    ) {
      documents.set(directDocument.id, directDocument);
    }
  }

  const matches = [...documents.values()]
    .filter((document) => {
      const data = document.data() ?? {};

      return (
        statusMatchesFilter(data.status, filters.status) &&
        (
          filters.status !== "awaiting_provider" ||
          countPendingProviderResponses(data) > 0
        )
      );
    })
;
  return Promise.all(matches.slice(0, filters.pageSize).map(document => mapBookingWithLinkedEvidence(document)));
}

async function getCustomerBookingStatistics(
  customerId: string,
): Promise<CustomerBookingStatistics> {
  const bookings = adminDb
    .collection(COLLECTIONS.mainEvents)
    .where("customerId", "==", customerId);
  const [
    total,
    upcoming,
    awaitingProviderRequests,
    awaitingPayment,
    confirmed,
    completed,
    cancelledOrExpired,
  ] = await Promise.all([
    bookings.count().get(),
    bookings
      .where("status", "in", ["confirmed", "in_progress"])
      .where("eventDate", ">=", Timestamp.now())
      .count()
      .get(),
    bookings
      .where("status", "in", [
        "pending_provider_approval",
        "needs_provider_replacement",
      ])
      .select("status", "pendingProviderRequestCount")
      .get(),
    bookings
      .where("status", "==", "waiting_for_down_payment")
      .count()
      .get(),
    bookings
      .where("status", "in", ["confirmed", "in_progress"])
      .count()
      .get(),
    bookings.where("status", "==", "completed").count().get(),
    bookings
      .where("status", "in", ["cancelled", "expired"])
      .count()
      .get(),
  ]);

  return {
    total: total.data().count,
    upcoming: upcoming.data().count,
    awaitingProvider: awaitingProviderRequests.docs.reduce(
      (sum, document) =>
        sum + countPendingProviderResponses(document.data()),
      0,
    ),
    awaitingPayment: awaitingPayment.data().count,
    confirmed: confirmed.data().count,
    completed: completed.data().count,
    cancelledOrExpired: cancelledOrExpired.data().count,
  };
}

function mapBookingDocument(
  document: DocumentSnapshot<DocumentData>,
): CustomerBooking {
  const data = document.data() ?? {};

  return {
    id: document.id,
    bookingId: stringValue(data.bookingId) || document.id,
    realtime: {
      customerId: stringValue(data.customerId),
      providerRequestIds: normalizeCanonicalProviderRequestIds(data.providerRequestIds),
    },
    bookingCode: stringValue(data.bookingCode) || document.id,
    lifecycle: lifecycleEvidence(data),
    eventType: stringValue(data.eventType) || "Unspecified event",
    eventDate: isoDateValue(data.eventDate),
    eventTime: stringValue(data.eventTime),
    eventEndTime: stringValue(data.eventEndTime),
    guestCount: integerValue(data.guestCount),
    eventLocation: stringValue(data.eventLocation),
    eventAddress: stringValue(data.eventAddress),
    providerId:
      stringValue(data.currentProviderId) || stringValue(data.providerId),
    providerName:
      stringValue(data.providerBusinessName) || "Provider unavailable",
    packageId: nullableString(data.packageId),
    packageName: nullableString(data.packageName),
    status: normalizeMainEventStatus(data.status),
    paymentStatus: stringValue(data.paymentStatus) || "unpaid",
    estimatedEventTotal: finiteNumber(
      data.estimatedEventTotal,
      finiteNumber(data.totalAmount),
    ),
    downPaymentAmount: finiteNumber(data.downPaymentAmount),
    remainingBalance: finiteNumber(data.remainingBalance),
    ...normalizeCustomerBookingAggregateCounts(data),
    submittedAt: isoDateValue(data.submittedAt),
    completedAt: isoDateValue(data.completedAt),
    createdAt: isoDateValue(data.createdAt),
    updatedAt: isoDateValue(data.updatedAt),
  };
}

function mapProviderRequestDocument(
  document: DocumentSnapshot<DocumentData>,
  mainEventStatus: unknown,
): CustomerBookingProviderRequest {
  const data = document.data() ?? {};

  const arrangedPayment = arrangedPaymentView(data.arrangedPaymentOffer);
  const arrangedAccepted = arrangedPayment?.status === "accepted" &&
    data.financialSnapshot?.requiredUpfrontAmountInCentavos === arrangedPayment.upfrontInCentavos &&
    data.financialSnapshot?.remainingBalanceInCentavos === arrangedPayment.grossInCentavos - arrangedPayment.upfrontInCentavos;

  return {
    id: document.id,
    providerRequestId:
      stringValue(data.providerRequestId) || document.id,
    mainEventId: stringValue(data.mainEventId),
    providerId: stringValue(data.providerId),
    providerName:
      stringValue(data.providerBusinessName) || "Provider unavailable",
    type: normalizeProviderRequestType(data.type),
    packageId: nullableString(data.packageId),
    packageName: nullableString(data.packageName),
    services: normalizeServices(data.services),
    amount: finiteNumber(data.amount),
    serviceSubtotalInCentavos:
      nullableCentavos(data.financialSnapshot?.serviceSubtotalInCentavos) ??
      nullableCentavos(data.serviceSubtotalInCentavos),
    platformFeeInCentavos:
      nullableCentavos(data.financialSnapshot?.platformCommissionTotalInCentavos) ??
      nullableCentavos(data.platformFeeInCentavos),
    platformCommissionRateBps:
      nullableCentavos(data.financialSnapshot?.platformCommissionRateBps) ??
      nullableCentavos(data.platformCommissionRateBps),
    platformCommissionModel:
      nullableString(data.financialSnapshot?.platformCommissionModel) ??
      nullableString(data.platformCommissionModel),
    serviceVat: customerBookingServiceVat(data),
    specialOffer: specialOfferBreakdown(data.acceptedSpecialOffer, Math.round(finiteNumber(data.amount) * 100), data.financialSnapshot),
    arrangedPayment,
    discountSnapshot: parseBookingDiscountSnapshot(data.discountSnapshot),
    downPaymentAmount: arrangedAccepted
      ? arrangedPayment.upfrontInCentavos / 100
      : finiteNumber(data.downPaymentAmount),
    downPaymentPercentage: arrangedAccepted
      ? finiteNumber(data.financialSnapshot?.requiredUpfrontRateBps) / 100
      : finiteNumber(data.downPaymentPercentage),
    remainingBalance: arrangedAccepted
      ? (arrangedPayment.grossInCentavos - arrangedPayment.upfrontInCentavos) / 100
      : finiteNumber(data.remainingBalance),
    status: normalizeProviderRequestStatus(data.status),
    paymentStatus: ["refunded", "partially_refunded"].includes(stringValue(data.paymentStatus)) ? stringValue(data.paymentStatus) :
      hasBookingSettlement(data) ? projectBookingPayment(data) ?? "unavailable" : stringValue(data.paymentStatus) || "unpaid",
    paymentId: nullableString(data.paymentId),
    settlementStatus:
      nullableString(
        data.settlementStatus,
      ),

    grossSettledAmountInCentavos:
      nullableCentavos(
        data.grossSettledAmountInCentavos,
      ),

    outstandingAmountInCentavos:
      nullableCentavos(
        data.outstandingAmountInCentavos,
      ),

    remainingBalanceStatus:
      normalizeRemainingBalanceStatus(
        data.remainingBalanceStatus,
      ),

    remainingBalanceDueAt:
      isoDateValue(
        data.remainingBalanceDueAt,
      ),

    remainingBalanceGraceEndsAt:
      isoDateValue(
        data.remainingBalanceGraceEndsAt,
      ),
    checkoutOptions: customerBookingCheckoutOptions(document.id, data, mainEventStatus),
    customPaymentBounds: customerBookingCustomPaymentBounds(document.id, data, mainEventStatus),
    initialPaymentExplanation: customerInitialPaymentExplanation(data),
    balanceEnforcement: balanceEnforcementPresentation(data, "customer"),
    bookingPolicy: bookingPolicyV3Presentation(data),
    lifecycle: lifecycleEvidence(data),
    rejectionReason: nullableString(data.rejectionReason),
    cancellationReason: nullableString(data.cancellationReason),
    requestedAt: isoDateValue(data.requestedAt),
    ...normalizeCustomerBookingProviderResponseFields(data),
    confirmedAt: isoDateValue(data.confirmedAt),
    ...normalizeCustomerBookingProviderPaymentConfirmationFields(data),
    completedAt: isoDateValue(data.completedAt),
    cancelledAt: isoDateValue(data.cancelledAt),
    expiresAt: isoDateValue(data.expiresAt),
    initialPaymentDeadlineAt: projectInitialPaymentDeadline({
      version: data.initialPaymentDeadlinePolicyVersion,
      deadline: isoDateValue(data.initialPaymentDeadlineAt),
      accepted: isoDateValue(data.acceptedAt),
      eventStart: isoDateValue(data.eventStartAt),
      expires: isoDateValue(data.expiresAt),
      hasExpires: data.expiresAt != null,
    }),
    cancellationCutoff: parseBookingCancellationCutoffView(data.cancellationPolicySnapshot),
    eventDate: isoDateValue(data.eventDate),
    eventTime: nullableString(data.eventTime),
    eventEndTime: nullableString(data.eventEndTime),
    rescheduleCount:
      typeof data.rescheduleCount === "number" &&
      Number.isSafeInteger(data.rescheduleCount) &&
      data.rescheduleCount > 0
        ? data.rescheduleCount
        : 0,
    latestChangeRequestStatus: nullableString(data.latestChangeRequestStatus),
    reviewStatus: "unavailable",
  };
}

function canonicalCustomerReviewId(
  providerRequestId: string,
  customerId: string,
): string {
  return `review_${createHash("sha256")
    .update(`${providerRequestId}\u0000${customerId}`)
    .digest("hex")}`;
}

function normalizeServices(value: unknown): CustomerBookingService[] {
  if (!Array.isArray(value)) return [];

  return value.slice(0, 30).flatMap((candidate) => {
    if (!candidate || typeof candidate !== "object") return [];
    const service = candidate as Record<string, unknown>;
    const id = stringValue(service.serviceId);
    const name = stringValue(service.name);

    if (!id || !name) return [];

    return [{
      id,
      name,
      category: nullableString(service.category),
      price: finiteNumber(service.price),
      downPaymentPercentage: finiteNumber(
        service.downPaymentPercentage,
      ),
      downPaymentAmount: finiteNumber(service.downPaymentAmount),
    }];
  });
}

function encodeCursor(
  document: QueryDocumentSnapshot<DocumentData>,
): string | null {
  const createdAt = dateValue(document.data().createdAt);

  if (!createdAt) return null;

  const payload: BookingCursor = {
    createdAtMilliseconds: createdAt.getTime(),
    documentId: document.id,
  };

  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeCursor(value: string | null): BookingCursor | null {
  if (!value) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(value, "base64url").toString("utf8"),
    ) as Partial<BookingCursor>;

    if (
      typeof parsed.createdAtMilliseconds !== "number" ||
      !Number.isFinite(parsed.createdAtMilliseconds) ||
      typeof parsed.documentId !== "string" ||
      !SAFE_DOCUMENT_ID.test(parsed.documentId)
    ) {
      return null;
    }

    return {
      createdAtMilliseconds: parsed.createdAtMilliseconds,
      documentId: parsed.documentId,
    };
  } catch {
    return null;
  }
}

function normalizeOwnedBookingId(value: string): string {
  const normalized = value.trim();

  if (!SAFE_DOCUMENT_ID.test(normalized)) {
    throw new CustomerBookingUnavailableError();
  }

  return normalized;
}

function normalizeMainEventStatus(value: unknown): MainEventStatus {
  const normalized = stringValue(value).toLowerCase();

  return (MAIN_EVENT_STATUSES as readonly string[]).includes(normalized)
    ? normalized as MainEventStatus
    : "draft";
}

function normalizeProviderRequestStatus(
  value: unknown,
): ProviderRequestStatus {
  const normalized = stringValue(value).toLowerCase();

  return (PROVIDER_REQUEST_STATUSES as readonly string[]).includes(normalized)
    ? normalized as ProviderRequestStatus
    : "pending";
}

function normalizeProviderRequestType(
  value: unknown,
): ProviderRequestType {
  const normalized = stringValue(value).toLowerCase();

  return (PROVIDER_REQUEST_TYPES as readonly string[]).includes(normalized)
    ? normalized as ProviderRequestType
    : "addon";
}

function statusMatchesFilter(
  status: unknown,
  filter: CustomerBookingFilters["status"],
): boolean {
  const statuses = customerBookingStatusesForFilter(filter);

  if (statuses === null) return true;

  const normalized = stringValue(status).toLowerCase();

  return (MAIN_EVENT_STATUSES as readonly string[]).includes(normalized) &&
    statuses.includes(normalized as MainEventStatus);
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeRemainingBalanceStatus(
  value: unknown,
): CustomerRemainingBalanceStatus | null {
  switch (value) {
    case "not_applicable":
    case "not_due":
    case "due_soon":
    case "due":
    case "grace_period":
    case "overdue":
    case "paid":
    case "cancelled":
      return value;

    default:
      return null;
  }
}

function nullableCentavos(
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
function nullableString(value: unknown): string | null {
  const normalized = stringValue(value);
  return normalized || null;
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;
}

function integerValue(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0
    ? value
    : fallback;
}

function dateValue(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate();
  if (value instanceof Date && Number.isFinite(value.getTime())) return value;

  if (typeof value === "string") {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) ? parsed : null;
  }

  return null;
}

function isoDateValue(value: unknown): string | null {
  return dateValue(value)?.toISOString() ?? null;
}

async function mapBookingWithLinkedEvidence(document: DocumentSnapshot<DocumentData>, knownRequests?: CustomerBookingProviderRequest[]): Promise<CustomerBooking> {
  const booking = mapBookingDocument(document);
  if (!["confirmed", "in_progress"].includes(booking.status)) return booking;
  const data = document.data() ?? {};
  const requests = knownRequests ?? await loadOwnedProviderRequests(document.id, stringValue(data.customerId),
    normalizeCanonicalProviderRequestIds(data.providerRequestIds), booking.status, false);
  return {...booking, lifecycle: linkedLifecycleEvidence(booking.lifecycle!, requests, normalizeCanonicalProviderRequestIds(data.providerRequestIds).length)};
}
