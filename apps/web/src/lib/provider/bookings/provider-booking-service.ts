import {lifecycleEvidence} from "@/lib/presentation/booking-lifecycle";
import "server-only";
import {parseBookingCancellationCutoffView} from "../cancellation-cutoff-view";
import {customerBookingServiceVat, specialOfferBreakdown} from "@/lib/customer/bookings/customer-booking-service-vat";
import {bookingView, bookingMatchesView, bookingMatchesSecondary, bookingPaymentAttention, bookingScheduledStart, manilaDay} from "./provider-booking-projection";

import {hasBookingSettlement, projectBookingPayment} from "@/lib/payments/booking-payment-projection";
import {balanceEnforcementPresentation, balanceEnforcementBlocksActions} from "@/lib/payments/remaining-balance-enforcement";

import {
  FieldPath,
  Timestamp,
  type DocumentData,
  type DocumentSnapshot,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";

import {
  isDirectProviderSplitRouting,
  MAIN_EVENT_STATUSES,
  PAYMENT_STATUSES,
  PROVIDER_REQUEST_STATUSES,
  PROVIDER_REQUEST_TYPES,
  type MainEventStatus,
  type PaymentStatus,
  type ProviderRequestStatus,
  type ProviderRequestType,
} from "@feasta/shared-types";

import {requireApprovedProvider} from "@/lib/auth/session";
import {adminDb} from "@/lib/firebase/admin";
import {countFirestoreQuery} from "@/lib/firebase/count-query";
import {computeTotalPages} from "@/lib/pagination";
import {providerNetPesosFromRequestData} from "@/lib/provider/payments/provider-net-amount";

import type {
  ProviderBooking,
  ProviderBookingFilter,
  ProviderBookingFilters,
  ProviderBookingPage,
  ProviderBookingPayment,
  ProviderBookingService,

  ProviderBookingTimeline,
  ProviderBookingTimelineEntry,
} from "./provider-booking-types";

const COLLECTIONS = {
  mainEvents: "mainEvents",
  providerRequests: "providerRequests",
  payments: "payments",
} as const;

const DEFAULT_PAGE_SIZE = 10;
const MAX_PAGE_SIZE = 30;
const MAX_TIMELINE_ENTRIES = 100;
const SAFE_DOCUMENT_ID = /^[A-Za-z0-9_-]{1,160}$/u;

type NormalizedFilters = {
  status: ProviderBookingFilter;
  pageSize: number;
  cursor: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
};

type BookingCursor = {
  sortField: "createdAt" | "eventDate";
  milliseconds: number;
  documentId: string;
  fingerprint: string;
  seconds: number;
  nanoseconds: number;
};

type BookingRelations = {
  mainEvents: Map<string, DocumentSnapshot<DocumentData>>;
  paymentsByProviderRequestId: Map<
    string,
    DocumentSnapshot<DocumentData>
  >;
};

export async function getProviderBookingPage(input: Partial<ProviderBookingFilters> = {}): Promise<ProviderBookingPage> {
  const account = await requireApprovedProvider();
  const providerId = normalizeDocumentId(account.providerId);
  const filters = normalizeFilters(input);
  const status = bookingView(input.dashboard === "payment" ? "waiting_payment" : input.dashboard === "completed" ? "past" : input.dashboard === "upcoming" ? "upcoming" : filters.status);
  const search = (input.search ?? "").trim().slice(0, 160).toLocaleLowerCase();
  const secondary = input.dashboard === "completed" ? "completed" : input.secondary ?? "all";
  if (secondary === "disputed") return {bookings: [], hasMore: false, nextCursor: null, skippedMalformedCount: 0, totalCount: 0, totalPages: 1};
  const fingerprint = JSON.stringify([providerId, status, search, secondary, input.dateFrom ?? null, input.dateTo ?? null, filters.pageSize]);
  const sortField = status === "upcoming" ? "eventDate" : "createdAt";
  const sortDirection = status === "upcoming" ? "asc" : "desc";
  let query: Query<DocumentData> = adminDb.collection(COLLECTIONS.providerRequests).where("providerId", "==", providerId);
  // Narrow Firestore candidates before the joined in-memory view filter. Waiting for
  // Payment used to scan every provider request (and payment join) up to the 150 cap.
  if (status === "upcoming") {
    query = query.where("status", "in", ["confirmed", "in_progress"]);
  } else if (status === "waiting_payment") {
    query = query.where("status", "in", [
      "waiting_for_down_payment",
      "payment_processing",
      "confirmed",
      "in_progress",
    ]);
  }
  query = query.orderBy(sortField, sortDirection).orderBy(FieldPath.documentId(), sortDirection);
  const canCountDirectly = (status === "all" || status === "upcoming") && secondary === "all" && !search && !filters.dateFrom && !filters.dateTo;
  const totalCountPromise = canCountDirectly ? countFirestoreQuery(query) : Promise.resolve(null);
  const cursor = decodeCursor(filters.cursor);
  if (filters.cursor && !cursor) throw new Error("Booking page expired. Start from the first page.");
  if (cursor && cursor.fingerprint !== fingerprint) throw new Error("Booking filters changed. Start from the first page.");
  if (cursor) query = query.startAfter(new Timestamp(cursor.seconds, cursor.nanoseconds), cursor.documentId);
  const bookings: ProviderBooking[] = [];
  let skippedMalformedCount = 0;
  let consumed = 0;
  let lastDocument: QueryDocumentSnapshot<DocumentData> | null = null;
  let hasMore = false;
  while (consumed < 150 && bookings.length < filters.pageSize) {
    const snapshot = await query.limit(Math.min(30, 150 - consumed) + 1).get();
    const documents = snapshot.docs.slice(0, Math.min(30, 150 - consumed));
    const relations = await loadRelations(documents, providerId);
    for (let index = 0; index < documents.length; index += 1) {
      const document = documents[index];
      consumed += 1;
      lastDocument = document;
      const booking = mapProviderBooking(document, providerId, relations);
      if (!booking) skippedMalformedCount += 1;
      else if (bookingMatchesView(status, booking) && bookingMatchesSecondary(secondary, booking) &&
        (!filters.dateFrom || manilaDay(booking.eventDate) >= manilaDay(filters.dateFrom)) &&
        (!filters.dateTo || manilaDay(booking.eventDate) <= manilaDay(filters.dateTo)) &&
        (!search || [booking.customerDisplayName, booking.providerRequestId, booking.mainEventId, booking.eventType, booking.packageName ?? "", ...booking.services.map(service => service.name)].some(value => value.toLocaleLowerCase().includes(search)))) bookings.push(booking);
      hasMore = index + 1 < snapshot.docs.length;
      if (bookings.length === filters.pageSize) break;
    }
    if (!hasMore || !lastDocument) break;
    query = query.startAfter(lastDocument.data()[sortField], lastDocument.id);
  }
  if (status === "upcoming") bookings.sort((a, b) => bookingScheduledStart(a) - bookingScheduledStart(b) || a.providerRequestId.localeCompare(b.providerRequestId));
  const totalCount = await totalCountPromise;
  return {bookings, hasMore, nextCursor: hasMore && lastDocument ? encodeCursor(lastDocument, sortField, fingerprint) : null, skippedMalformedCount, totalCount, totalPages: computeTotalPages(totalCount, filters.pageSize)};
}

export async function getProviderBooking(
  providerRequestId: string,
): Promise<ProviderBooking> {
  const account = await requireApprovedProvider();
  const providerId = normalizeDocumentId(account.providerId);
  const normalizedRequestId = normalizeDocumentId(providerRequestId);
  const requestSnapshot = await adminDb
    .collection(COLLECTIONS.providerRequests)
    .doc(normalizedRequestId)
    .get();

  if (
    !requestSnapshot.exists ||
    requestSnapshot.data()?.providerId !== providerId
  ) {
    throw unavailableBooking();
  }

  const relations = await loadRelations(
    [requestSnapshot],
    providerId,
  );
  const booking = mapProviderBooking(
    requestSnapshot,
    providerId,
    relations,
  );

  if (!booking) {
    throw unavailableBooking();
  }

  return booking;
}

export async function getProviderBookingTimeline(
  providerRequestId: string,
): Promise<ProviderBookingTimeline> {
  const account = await requireApprovedProvider();
  const providerId = normalizeDocumentId(account.providerId);
  const normalizedRequestId = normalizeDocumentId(providerRequestId);
  const requestSnapshot = await adminDb
    .collection(COLLECTIONS.providerRequests)
    .doc(normalizedRequestId)
    .get();
  const requestData = requestSnapshot.data() ?? {};
  const mainEventId = optionalDocumentId(
    requestData.mainEventId ?? requestData.bookingId,
  );
  const customerId = optionalDocumentId(requestData.customerId);

  if (
    !requestSnapshot.exists ||
    requestData.providerId !== providerId ||
    !mainEventId ||
    !customerId
  ) {
    throw unavailableTimeline();
  }

  const mainEventReference = adminDb
    .collection(COLLECTIONS.mainEvents)
    .doc(mainEventId);
  const mainEventSnapshot = await mainEventReference.get();

  if (
    !mainEventSnapshot.exists ||
    mainEventSnapshot.data()?.customerId !== customerId
  ) {
    throw unavailableTimeline();
  }

  const timelineSnapshot = await mainEventReference
    .collection("timeline")
    .orderBy("createdAt", "desc")
    .limit(MAX_TIMELINE_ENTRIES)
    .get();

  return {
    providerRequestId: normalizedRequestId,
    mainEventId,
    entries: timelineSnapshot.docs.flatMap((document) => {
      const entry = mapTimelineEntry(document, normalizedRequestId);
      return entry ? [entry] : [];
    }),
  };
}

async function loadRelations(
  requestDocuments: readonly DocumentSnapshot<DocumentData>[],
  expectedProviderId: string,
): Promise<BookingRelations> {
  const mainEventIds = new Set<string>();
  const providerRequestIds = new Set<string>();

  for (const document of requestDocuments) {
    const data = document.data() ?? {};

    if (data.providerId !== expectedProviderId) {
      continue;
    }

    const mainEventId = optionalDocumentId(
      data.mainEventId ?? data.bookingId,
    );

    if (mainEventId) mainEventIds.add(mainEventId);
    providerRequestIds.add(document.id);
  }

  const [mainEventSnapshots, paymentSnapshots] = await Promise.all([
    getDocuments(COLLECTIONS.mainEvents, [...mainEventIds]),
    loadPayments(
      [...providerRequestIds],
      expectedProviderId,
    ),
  ]);

  return {
    mainEvents: new Map(
      mainEventSnapshots.map((snapshot) => [snapshot.id, snapshot]),
    ),
    paymentsByProviderRequestId: paymentSnapshots,
  };
}

async function loadPayments(
  providerRequestIds: readonly string[],
  expectedProviderId: string,
): Promise<
  Map<string, DocumentSnapshot<DocumentData>>
> {
  const payments = new Map<
    string,
    DocumentSnapshot<DocumentData>
  >();
  const ambiguousRequestIds = new Set<string>();

  const paymentSnapshots = await Promise.all(
    chunkValues(providerRequestIds, 30).map((chunk) =>
      adminDb
        .collection(COLLECTIONS.payments)
        .where("providerRequestId", "in", chunk)
        .get(),
    ),
  );

  for (const snapshot of paymentSnapshots) {
    for (const document of snapshot.docs) {
      const data = document.data();
      const providerRequestId = optionalDocumentId(
        data.providerRequestId,
      );

      if (
        !providerRequestId ||
        !providerRequestIds.includes(providerRequestId) ||
        data.providerId !== expectedProviderId ||
        ambiguousRequestIds.has(providerRequestId)
      ) {
        continue;
      }

      if (payments.has(providerRequestId)) {
        payments.delete(providerRequestId);
        ambiguousRequestIds.add(providerRequestId);
        continue;
      }

      payments.set(providerRequestId, document);
    }
  }

  return payments;
}

async function getDocuments(
  collection: string,
  documentIds: readonly string[],
): Promise<DocumentSnapshot<DocumentData>[]> {
  if (documentIds.length === 0) return [];

  const references = documentIds.map((documentId) =>
    adminDb.collection(collection).doc(documentId),
  );

  return adminDb.getAll(...references);
}

function mapProviderBooking(
  requestSnapshot: DocumentSnapshot<DocumentData>,
  expectedProviderId: string,
  relations: BookingRelations,
): ProviderBooking | null {
  const request = requestSnapshot.data() ?? {};
  const providerRequestId = requestSnapshot.id;
  const storedRequestId = optionalDocumentId(request.providerRequestId);
  const providerId = optionalDocumentId(request.providerId);
  const mainEventId = optionalDocumentId(
    request.mainEventId ?? request.bookingId,
  );
  const customerId = optionalDocumentId(request.customerId);
  const requestStatus = normalizeProviderRequestStatus(request.status);
  const requestType = normalizeProviderRequestType(request.type);

  if (
    providerId !== expectedProviderId ||
    (storedRequestId && storedRequestId !== providerRequestId) ||
    !mainEventId ||
    !customerId ||
    !requestStatus ||
    !requestType
  ) {
    return null;
  }

  const mainEventSnapshot = relations.mainEvents.get(mainEventId);
  const mainEvent = mainEventSnapshot?.data() ?? null;
  const mainEventStatus = normalizeMainEventStatus(mainEvent?.status);

  if (
    !mainEventSnapshot?.exists ||
    !mainEvent ||
    mainEvent.customerId !== customerId ||
    !mainEventStatus
  ) {
    return null;
  }

  const eventDate = timestampIso(request.eventDate ?? mainEvent.eventDate);
  const createdAt = timestampIso(request.createdAt);

  if (!eventDate || !createdAt) {
    return null;
  }

  const paymentId = optionalDocumentId(request.paymentId);
  const relatedPayment =
    relations.paymentsByProviderRequestId.get(
      providerRequestId,
    );
  const paymentSnapshot =
    paymentId && relatedPayment?.id !== paymentId
      ? undefined
      : relatedPayment;
  const payment = mapPayment(
    paymentSnapshot,
    {
      providerRequestId,
      mainEventId,
      providerId,
      customerId,
    },
  );
  const services = normalizeServices(request.services);
  const packageId = optionalDocumentId(request.packageId);
  const packageName = optionalText(request.packageName, 160);
  const customerDisplayName = [
    optionalText(
      request.customerFirstName ?? mainEvent.customerFirstName,
      120,
    ),
    optionalText(
      request.customerLastName ?? mainEvent.customerLastName,
      120,
    ),
  ].filter(Boolean).join(" ") || "FEASTA customer";
  const eventLocation = optionalText(
    request.eventLocation ?? mainEvent.eventLocation,
    200,
  );
  const eventAddress = optionalText(
    request.eventAddress ?? mainEvent.eventAddress,
    500,
  ) ?? "";
  const requestedAmount = nonNegativeMoney(request.amount);
  const acceptedGross = request.acceptedAt
    ? nonNegativeMoney(request.acceptedAmount ?? request.amount)
    : requestedAmount;
  const netMoney = providerNetPesosFromRequestData(request, acceptedGross);
  const advanceRequestStatus =
    request.companyAdvanceRequestStatus === "pending" ||
    request.companyAdvanceRequestStatus === "approved" ||
    request.companyAdvanceRequestStatus === "rejected" ||
    request.companyAdvanceRequestStatus === "cancelled"
      ? request.companyAdvanceRequestStatus
      : null;
  const advanceMaxAttempts =
    typeof request.companyAdvanceRequestMaxAttempts === "number" &&
    Number.isSafeInteger(request.companyAdvanceRequestMaxAttempts) &&
    request.companyAdvanceRequestMaxAttempts > 0
      ? request.companyAdvanceRequestMaxAttempts
      : 3;
  const advanceAttemptCount =
    typeof request.companyAdvanceRequestAttemptCount === "number" &&
    Number.isSafeInteger(request.companyAdvanceRequestAttemptCount) &&
    request.companyAdvanceRequestAttemptCount > 0
      ? request.companyAdvanceRequestAttemptCount
      : advanceRequestStatus
        ? 1
        : 0;
  const advanceRemainingAttempts = Math.max(
    0,
    advanceMaxAttempts - advanceAttemptCount,
  );
  const advanceStatus =
    request.companyAdvanceStatus === "outstanding" ||
    request.companyAdvanceStatus === "repaid" ||
    request.companyAdvanceStatus === "cancelled"
      ? request.companyAdvanceStatus
      : null;

  const bookingPolicy = bookingPolicyV3Presentation(request);
  const arrangedPayment = arrangedPaymentView(request.arrangedPaymentOffer);
  const flexibleArranged = isFlexibleArrangedPayment(arrangedPayment);
  const directRemainingBalanceSettlement = parseDirectRemainingBalanceSettlementView(
    request.directRemainingBalanceSettlement,
  );
  const refundEligibilityBase = mapRefundEligibility(request, requestStatus, payment);
  const canCancelOverdueBalance = !flexibleArranged && isProviderOverdueBalanceResolvable({
    request,
    mainEvent,
    requestStatus,
    bookingPolicy,
    activeCancellationLocked: refundEligibilityBase.activeCancellationLocked,
  });
  const canConfirmDirectBalance = canCancelOverdueBalance || (
    flexibleArranged &&
    isProviderFlexibleDirectBalanceResolvable({
      request,
      mainEvent,
      requestStatus,
      activeCancellationLocked: refundEligibilityBase.activeCancellationLocked,
    })
  );
  const canResolveOverdueBalance = canCancelOverdueBalance;

  return {
    providerRequestId,
    mainEventId,
    providerId,
    customerId,
    providerRequestStatus: requestStatus,
    lifecycle: {...lifecycleEvidence(request), cancellation: lifecycleEvidence(request).cancellation || lifecycleEvidence(mainEvent).cancellation, reconciliation: lifecycleEvidence(request).reconciliation || lifecycleEvidence(mainEvent).reconciliation},
    paymentAttention: bookingPaymentAttention(request, mainEvent, new Date()),
    automaticLifecycle: request.remainingBalanceTimingSchemaVersion === 3,
    bookingPolicy,
    balanceEnforcement: balanceEnforcementPresentation(request, "provider"),
    arrangedPayment,
    discountSnapshot: parseBookingDiscountSnapshot(request.discountSnapshot),
    canResolveOverdueBalance,
    canConfirmDirectBalance,
    canCancelOverdueBalance,
    directRemainingBalanceSettlement,
    mainEventStatus,
    paymentStatus: hasBookingSettlement(request) && projectBookingPayment(request) === null ? null :
      payment && ["refunded", "partially_refunded"].includes(payment.status) ? payment.status :
        hasBookingSettlement(request) ? projectBookingPayment(request) : payment?.status ?? null,
    canStartEvent: canStartProviderEvent(request, mainEvent, requestStatus, payment),
    canCompleteEvent: requestStatus === "in_progress" &&
      ["pending_provider_approval", "needs_provider_replacement", "waiting_for_down_payment", "in_progress"].includes(mainEventStatus) &&
      mapRefundEligibility(request, requestStatus, payment).evidenceStatus !== "invalid" &&
      !mapRefundEligibility(request, requestStatus, payment).activeCancellationLocked &&
      !lifecycleEvidence(request).reconciliation && !lifecycleEvidence(mainEvent).reconciliation && !lifecycleEvidence(mainEvent).cancellation &&
      !balanceEnforcementBlocksActions(request) &&
      (!hasBookingSettlement(request) || projectBookingPayment(request) === "paid"),
    requestType,
    eventType: optionalText(
      request.eventType ?? mainEvent.eventType,
      100,
    ) ?? "Event",
    eventDate,
    eventTime:
      optionalText(request.eventTime, 40) ??
      optionalText(mainEvent.eventTime, 40),
    eventEndTime:
      optionalText(request.eventEndTime, 40) ??
      optionalText(mainEvent.eventEndTime, 40),
    guestCount: nonNegativeInteger(
      request.guestCount ?? mainEvent.guestCount,
    ),
    venueAddress: eventAddress,
    locationSummary: [eventLocation, eventAddress]
      .filter(Boolean)
      .join(" · "),
    customerDisplayName,
    packageId,
    packageName,
    services,
    serviceSummary: packageName ?? (
      services.map((service) => service.name).join(", ") ||
      (requestType === "catering" ? "Catering service" : "Event service")
    ),
    serviceCategory: optionalText(request.serviceCategory, 120) ??
      services.find((service) => service.category)?.category ??
      null,
    requestedAmount: netMoney.providerNetPesos,
    acceptedAmount: request.acceptedAt ? netMoney.providerNetPesos : null,
    downPaymentAmount: (() => {
      const ratio =
        acceptedGross > 0
          ? nonNegativeMoney(request.downPaymentAmount) / acceptedGross
          : 0;
      return Math.round(netMoney.providerNetPesos * ratio * 100) / 100;
    })(),
    paymentAmount: payment?.amount ?? null,
    providerNetAmount: netMoney.providerNetPesos,
    commissionAmount: netMoney.commissionPesos,
    isCustomerPaidFee: netMoney.isCustomerPaid,
    isDirectProviderSplit:
      isDirectProviderSplitRouting(
        recordValue(request.financialSnapshot)?.settlementRoutingMode,
      ) || netMoney.isCustomerPaid,
    specialOffer: specialOfferBreakdown(request.acceptedSpecialOffer, Math.round(acceptedGross * 100), request.financialSnapshot),
    specialOfferVat: request.acceptedSpecialOffer ? customerBookingServiceVat(request) : undefined,
    companyAdvanceRequestStatus: advanceRequestStatus,
    companyAdvanceRequestAttemptCount: advanceAttemptCount,
    companyAdvanceRequestMaxAttempts: advanceMaxAttempts,
    companyAdvanceRequestRemainingAttempts: advanceRemainingAttempts,
    companyAdvanceStatus: advanceStatus,
    remainingBalance: requestStatus === "cancelled" || payment?.status === "refunded" ? 0 :
      hasBookingSettlement(request) ? (projectBookingPayment(request) === null ? null : nonNegativeMoney(request.outstandingAmountInCentavos) / 100) : nonNegativeMoney(request.remainingBalance),
    currency: payment?.currency ?? optionalText(request.currency, 8) ?? "PHP",
    payment,
    createdAt,
    updatedAt: timestampIso(request.updatedAt),
    acceptedAt: timestampIso(request.acceptedAt),
    confirmedAt: timestampIso(request.confirmedAt),
    startedAt: timestampIso(request.startedAt),
    completedAt: timestampIso(request.completedAt),
    cancelledAt: timestampIso(request.cancelledAt),
    rejectionReason: optionalText(
      request.rejectionReason ?? request.rejectedReason,
      500,
    ),
    cancellationReason: optionalText(request.cancellationReason, 500),
    cancellationActor: optionalText(request.cancellationActor, 80),
    cancellationCutoff: parseBookingCancellationCutoffView(request.cancellationPolicySnapshot),
    activeChangeRequestId: optionalDocumentId(request.activeChangeRequestId),
    latestChangeRequestStatus:
      ["pending", "approved", "declined", "withdrawn", "expired"].includes(
        String(request.latestChangeRequestStatus ?? ""),
      )
        ? (request.latestChangeRequestStatus as ProviderBooking["latestChangeRequestStatus"])
        : null,
    rescheduleCount:
      typeof request.rescheduleCount === "number" &&
      Number.isSafeInteger(request.rescheduleCount) &&
      request.rescheduleCount >= 0
        ? request.rescheduleCount
        : 0,
    refundEligibility: {...mapRefundEligibility(request, requestStatus, payment),
      reconciliationLocked: mapRefundEligibility(request, requestStatus, payment).reconciliationLocked || lifecycleEvidence(mainEvent).reconciliation,
      activeCancellationLocked: mapRefundEligibility(request, requestStatus, payment).activeCancellationLocked || lifecycleEvidence(mainEvent).cancellation,
      canMarkPreparationStarted: mapRefundEligibility(request, requestStatus, payment).canMarkPreparationStarted && !lifecycleEvidence(mainEvent).reconciliation && !lifecycleEvidence(mainEvent).cancellation},
    timelineCount: null,
  };
}

function canStartProviderEvent(request: DocumentData, mainEvent: DocumentData, status: ProviderRequestStatus, payment: ProviderBookingPayment | null): boolean {
  if (request.remainingBalanceTimingSchemaVersion === 3) return false;
  const eligibility = mapRefundEligibility(request, status, payment);
  if (status !== "confirmed" || !["pending_provider_approval", "needs_provider_replacement", "waiting_for_down_payment", "confirmed", "in_progress"].includes(mainEvent.status) ||
    eligibility.evidenceStatus === "invalid" || eligibility.activeCancellationLocked || eligibility.reconciliationLocked ||
    balanceEnforcementBlocksActions(request) ||
    (hasBookingSettlement(request) &&
      (request.settlementSchemaVersion !== 1 || projectBookingPayment(request) !== "paid"))) return false;
  if (hasBookingSettlement(request)) {
    const financial = recordValue(request.financialSnapshot);
    const remaining = financial?.remainingBalanceInCentavos;
    const validId = (value: unknown) => typeof value === "string" && /^[A-Za-z0-9:_-]{1,220}$/u.test(value);
    const choice = request.initialPaymentChoice;
    const balanceId = request.remainingBalancePaymentId;
    const directSettled = parseDirectRemainingBalanceSettlementView(
      request.directRemainingBalanceSettlement,
    );
    if (financial?.schemaVersion !== 1 || financial.currency !== "PHP" ||
      !Number.isSafeInteger(remaining) || Number(remaining) < 0 ||
      !["minimum", "full"].includes(choice) || !validId(request.initialPaymentId) ||
      (choice === "minimum" && Number(remaining) > 0
        ? (!directSettled && (!validId(balanceId) || balanceId === request.initialPaymentId))
        : balanceId != null)) return false;
  }
  const date = dateValue(request.eventDate);
  const time = request.eventTime;
  if (!date || typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/u.test(time)) return false;
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit"}).formatToParts(date);
  const part = (key: string) => parts.find((item) => item.type === key)?.value;
  const start = new Date(`${part("year")}-${part("month")}-${part("day")}T${time}:00+08:00`);
  return Number.isFinite(start.getTime()) && Date.now() >= start.getTime();
}

function parseDirectRemainingBalanceSettlementView(
  value: unknown,
): ProviderBooking["directRemainingBalanceSettlement"] {
  const record = recordValue(value);
  if (!record) return null;
  const amount = record.amountInCentavos;
  const method = record.paymentMethod;
  const recordedAt = timestampIso(record.recordedAt);
  if (
    record.schemaVersion !== 1 ||
    record.offPlatform !== true ||
    record.currency !== "PHP" ||
    typeof amount !== "number" ||
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    !["cash", "bank_transfer", "e_wallet", "other"].includes(String(method)) ||
    !recordedAt
  ) {
    return null;
  }
  return {
    amountInCentavos: amount,
    paymentMethod: method as "cash" | "bank_transfer" | "e_wallet" | "other",
    note: optionalText(record.note, 500),
    recordedAt,
  };
}

function isProviderOverdueBalanceResolvable(input: {
  request: DocumentData;
  mainEvent: DocumentData;
  requestStatus: ProviderRequestStatus;
  bookingPolicy: ProviderBooking["bookingPolicy"];
  activeCancellationLocked: boolean;
}): boolean {
  const {request, mainEvent, requestStatus, bookingPolicy, activeCancellationLocked} = input;
  if (
    requestStatus !== "confirmed" ||
    request.initialPaymentChoice !== "minimum" ||
    request.settlementSchemaVersion !== 1 ||
    request.settlementStatus !== "deposit_settled" ||
    request.directRemainingBalanceSettlement != null ||
    typeof request.outstandingAmountInCentavos !== "number" ||
    !Number.isSafeInteger(request.outstandingAmountInCentavos) ||
    request.outstandingAmountInCentavos <= 0 ||
    activeCancellationLocked ||
    request.activeCancellationRequestId != null ||
    request.approvedCancellationRequestId != null ||
    request.refundExecutionLock != null ||
    request.reconciliationRequired === true ||
    lifecycleEvidence(mainEvent).cancellation
  ) {
    return false;
  }
  const enforcement = recordValue(request.remainingBalanceEnforcement);
  if (enforcement && enforcement.status !== "clear") {
    return false;
  }
  const now = Date.now();
  if (request.remainingBalanceTimingSchemaVersion === 3) {
    if (bookingPolicy?.state === "overdue") return true;
    const hard = dateValue(request.hardPaymentDeadlineAt);
    return hard !== null && now >= hard.getTime();
  }
  if (request.remainingBalanceTimingSchemaVersion === 2) {
    const due = dateValue(request.remainingBalanceDueAt);
    return due !== null && now >= due.getTime();
  }
  if (request.remainingBalanceTimingSchemaVersion === 1) {
    const grace = dateValue(request.remainingBalanceGraceEndsAt) ?? dateValue(request.remainingBalanceDueAt);
    return grace !== null && now >= grace.getTime();
  }
  return false;
}

function isProviderFlexibleDirectBalanceResolvable(input: {
  request: DocumentData;
  mainEvent: DocumentData;
  requestStatus: ProviderRequestStatus;
  activeCancellationLocked: boolean;
}): boolean {
  const {request, mainEvent, requestStatus, activeCancellationLocked} = input;
  if (
    !["confirmed", "in_progress"].includes(requestStatus) ||
    request.initialPaymentChoice !== "minimum" ||
    request.settlementSchemaVersion !== 1 ||
    request.settlementStatus !== "deposit_settled" ||
    request.directRemainingBalanceSettlement != null ||
    typeof request.outstandingAmountInCentavos !== "number" ||
    !Number.isSafeInteger(request.outstandingAmountInCentavos) ||
    request.outstandingAmountInCentavos <= 0 ||
    activeCancellationLocked ||
    request.activeCancellationRequestId != null ||
    request.approvedCancellationRequestId != null ||
    request.refundExecutionLock != null ||
    request.reconciliationRequired === true ||
    lifecycleEvidence(mainEvent).cancellation
  ) {
    return false;
  }
  const enforcement = recordValue(request.remainingBalanceEnforcement);
  return !enforcement || enforcement.status === "clear";
}

function mapRefundEligibility(
  request: DocumentData,
  requestStatus: ProviderRequestStatus,
  payment: ProviderBookingPayment | null,
): ProviderBooking["refundEligibility"] {
  const snapshotPresent = request.refundPolicySnapshot !== undefined && request.refundPolicySnapshot !== null;
  const agreementPresent = request.refundPolicyAgreement !== undefined && request.refundPolicyAgreement !== null;
  const statePresent = request.refundEligibilityState !== undefined && request.refundEligibilityState !== null;
  const presentCount = [snapshotPresent, agreementPresent, statePresent].filter(Boolean).length;

  if (presentCount === 0) {
    return {
      evidenceStatus: "legacy",
      currentStage: null,
      activeCancellationLocked: request.activeCancellationRequestId != null,
      canMarkPreparationStarted: false,
    };
  }

  const state = recordValue(request.refundEligibilityState);
  const stage = refundEligibilityStage(state?.currentStage);
  const sequence = state?.stageSequence;
  const activeCancellationId = state?.activeCancellationRequestId === null
    ? null
    : optionalDocumentId(state?.activeCancellationRequestId);
  const stageSequenceValid = stage === "preparation_not_started"
    ? sequence === 0
    : stage === "preparation_started"
      ? sequence === 1
      : stage === "service_started" && (sequence === 1 || sequence === 2);

  if (presentCount !== 3 || !stage || !stageSequenceValid ||
    (state?.activeCancellationRequestId !== null && !activeCancellationId)) {
    return {
      evidenceStatus: "invalid",
      currentStage: null,
      activeCancellationLocked: lifecycleEvidence(request).cancellation,
      reconciliationLocked: true,
      canMarkPreparationStarted: false,
    };
  }

  const cancellationLocked = activeCancellationId !== null || request.activeCancellationRequestId != null ||
    request.approvedCancellationRequestId != null;
  const reconciliationLocked = lifecycleEvidence(request).reconciliation;
  const paymentReady = nonNegativeMoney(request.downPaymentAmount) === 0 || (
    request.paymentStatus === "paid" &&
    payment?.status === "paid" &&
    dateValue(request.paidAt) !== null
  );

  return {
    evidenceStatus: "policy_backed",
    currentStage: stage,
    activeCancellationLocked: cancellationLocked,
    reconciliationLocked,
    canMarkPreparationStarted:
      request.remainingBalanceTimingSchemaVersion !== 3 &&
      stage === "preparation_not_started" &&
      !cancellationLocked && !reconciliationLocked &&
      requestStatus === "confirmed" &&
      !balanceEnforcementBlocksActions(request) &&
      paymentReady,
  };
}

function refundEligibilityStage(value: unknown): ProviderBooking["refundEligibility"]["currentStage"] {
  return value === "preparation_not_started" || value === "preparation_started" || value === "service_started"
    ? value
    : null;
}

function recordValue(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function mapPayment(
  snapshot: DocumentSnapshot<DocumentData> | undefined,
  expected: {
    providerRequestId: string;
    mainEventId: string;
    providerId: string;
    customerId: string;
  },
): ProviderBookingPayment | null {
  if (!snapshot?.exists) return null;

  const data = snapshot.data() ?? {};
  const status = normalizePaymentStatus(data.status);
  const storedPaymentId = optionalDocumentId(data.paymentId);

  if (
    !status ||
    (storedPaymentId && storedPaymentId !== snapshot.id) ||
    data.providerRequestId !== expected.providerRequestId ||
    (data.mainEventId ?? data.bookingId) !== expected.mainEventId ||
    data.providerId !== expected.providerId ||
    data.customerId !== expected.customerId
  ) {
    return null;
  }

  return {
    id: snapshot.id,
    status,
    amount: nonNegativeMoney(data.amount),
    amountInCentavos: nonNegativeInteger(data.amountInCentavos),
    currency: optionalText(data.currency, 8) ?? "PHP",
    paymentType: optionalText(data.paymentType, 80) ?? "provider_down_payment",
    paidAt: timestampIso(data.paidAt),
    refundedAt: timestampIso(data.refundedAt),
    createdAt: timestampIso(data.createdAt),
    updatedAt: timestampIso(data.updatedAt),
  };
}

function normalizeServices(value: unknown): ProviderBookingService[] {
  if (!Array.isArray(value)) return [];

  return value.slice(0, 50).flatMap((candidate, index) => {
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
      return [];
    }

    const service = candidate as Record<string, unknown>;
    const name = optionalText(service.name, 160);

    if (!name) return [];

    const quantity = positiveInteger(service.quantity, 1);
    const unitPrice = nonNegativeMoney(service.unitPrice ?? service.price);

    return [{
      id: optionalDocumentId(service.id ?? service.serviceId) ??
        `service-${index + 1}`,
      name,
      category: optionalText(service.category, 120),
      quantity,
      unitPrice,
      totalPrice: nonNegativeMoney(
        service.totalPrice ?? service.total ?? unitPrice * quantity,
      ),
    }];
  });
}

function mapTimelineEntry(
  snapshot: QueryDocumentSnapshot<DocumentData>,
  ownedProviderRequestId: string,
): ProviderBookingTimelineEntry | null {
  const data = snapshot.data();
  const type = optionalText(data.type, 100);
  const title = optionalText(data.title, 200);
  const createdAt = timestampIso(data.createdAt);

  if (!type || !title || !createdAt) return null;

  const relatedRequestId = optionalDocumentId(data.providerRequestId);

  return {
    id: snapshot.id,
    type,
    status: normalizeMainEventStatus(data.status),
    title,
    description: optionalText(data.description, 1_000),
    createdByRole: optionalText(data.createdByRole, 40),
    relatedProviderRequestId:
      relatedRequestId === ownedProviderRequestId
        ? relatedRequestId
        : null,
    createdAt,
  };
}

function normalizeFilters(
  input: Partial<ProviderBookingFilters>,
): NormalizedFilters {
  const pageSize = Number.isInteger(input.pageSize) &&
    (input.pageSize ?? 0) > 0
    ? Math.min(input.pageSize as number, MAX_PAGE_SIZE)
    : DEFAULT_PAGE_SIZE;

  return {
    status: isProviderBookingFilter(input.status) ? input.status : "upcoming",
    pageSize,
    cursor: optionalText(input.cursor, 3_000),
    dateFrom: optionalInputDate(input.dateFrom, "dateFrom"),
    dateTo: optionalInputDate(input.dateTo, "dateTo"),
  };
}

function isProviderBookingFilter(
  value: unknown,
): value is ProviderBookingFilter {
  return [
    "waiting_payment",
    "past",
    "all",
    "pending",
    "accepted",
    "confirmed",
    "upcoming",
    "in_progress",
    "completed",
    "cancelled",
  ].includes(typeof value === "string" ? value : "");
}

function optionalInputDate(value: unknown, field: string): Date | null {
  if (value === null || value === undefined || value === "") return null;

  if (typeof value !== "string") {
    throw new Error(`${field} must be an ISO date.`);
  }

  const parsed = new Date(value);

  if (!Number.isFinite(parsed.getTime())) {
    throw new Error(`${field} must be an ISO date.`);
  }

  return parsed;
}

function encodeCursor(
  document: QueryDocumentSnapshot<DocumentData>,
  sortField: BookingCursor["sortField"],
  fingerprint: string,
): string | null {
  const stored = document.data()[sortField];
  const value = dateValue(stored);

  if (!value) return null;

  const payload: BookingCursor = {
    sortField,
    fingerprint,
    seconds: stored instanceof Timestamp ? stored.seconds : Timestamp.fromDate(value).seconds,
    nanoseconds: stored instanceof Timestamp ? stored.nanoseconds : Timestamp.fromDate(value).nanoseconds,
    milliseconds: value.getTime(),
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
      (parsed.sortField !== "createdAt" && parsed.sortField !== "eventDate") ||
      typeof parsed.fingerprint !== "string" ||
      !Number.isSafeInteger(parsed.seconds) || !Number.isInteger(parsed.nanoseconds) ||
      Number(parsed.nanoseconds) < 0 || Number(parsed.nanoseconds) >= 1_000_000_000 ||
      typeof parsed.milliseconds !== "number" ||
      !Number.isFinite(parsed.milliseconds) ||
      typeof parsed.documentId !== "string" ||
      !SAFE_DOCUMENT_ID.test(parsed.documentId)
    ) {
      return null;
    }

    return {
      sortField: parsed.sortField,
      fingerprint: parsed.fingerprint,
      seconds: parsed.seconds as number,
      nanoseconds: parsed.nanoseconds as number,
      milliseconds: parsed.milliseconds,
      documentId: parsed.documentId,
    };
  } catch {
    return null;
  }
}

function normalizeDocumentId(value: unknown): string {
  const normalized = optionalDocumentId(value);

  if (!normalized) {
    throw new Error("The provider booking is unavailable.");
  }

  return normalized;
}

function optionalDocumentId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return SAFE_DOCUMENT_ID.test(normalized) ? normalized : null;
}

function optionalText(value: unknown, maximumLength: number): string | null {
  if (typeof value !== "string") return null;

  const normalized = value.trim().replace(/\s+/gu, " ");
  return normalized ? normalized.slice(0, maximumLength) : null;
}

function normalizeProviderRequestStatus(
  value: unknown,
): ProviderRequestStatus | null {
  return typeof value === "string" &&
    (PROVIDER_REQUEST_STATUSES as readonly string[]).includes(value)
    ? value as ProviderRequestStatus
    : null;
}

function normalizeProviderRequestType(
  value: unknown,
): ProviderRequestType | null {
  return typeof value === "string" &&
    (PROVIDER_REQUEST_TYPES as readonly string[]).includes(value)
    ? value as ProviderRequestType
    : null;
}

function normalizeMainEventStatus(value: unknown): MainEventStatus | null {
  return typeof value === "string" &&
    (MAIN_EVENT_STATUSES as readonly string[]).includes(value)
    ? value as MainEventStatus
    : null;
}

function normalizePaymentStatus(value: unknown): PaymentStatus | null {
  return typeof value === "string" &&
    (PAYMENT_STATUSES as readonly string[]).includes(value)
    ? value as PaymentStatus
    : null;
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

function timestampIso(value: unknown): string | null {
  return dateValue(value)?.toISOString() ?? null;
}

function nonNegativeMoney(value: unknown): number {
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100_000_000
    ? Math.round(value * 100) / 100
    : 0;
}

function nonNegativeInteger(value: unknown): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : 0;
}

function positiveInteger(value: unknown, fallback: number): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
    ? value
    : fallback;
}

function unavailableTimeline(): Error {
  return new Error("The provider booking timeline is unavailable.");
}

function unavailableBooking(): Error {
  return new Error("The provider booking is unavailable.");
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
    chunks.push(values.slice(index, index + size));
  }

  return chunks;
}
import {bookingPolicyV3Presentation} from "@/lib/payments/booking-policy-v3-presentation";
import {arrangedPaymentView, isFlexibleArrangedPayment} from "@/lib/payments/arranged-payment-view";
import {parseBookingDiscountSnapshot} from "@feasta/shared-types";
