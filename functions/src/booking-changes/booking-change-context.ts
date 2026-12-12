import {
  Timestamp,
  type DocumentData,
  type DocumentReference,
  type Transaction,
} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";

import {canonicalRequestLinkageReason} from "../payments/payment-lifecycle.js";
import {
  AVAILABILITY_COUNTED_REQUEST_STATUSES,
  computeProviderDateOccupancy,
  manilaDateFromKey,
  manilaDateRange,
  providerRequestOccupiesAvailability,
  validateProviderAvailability,
  type ExistingProviderBooking,
} from "../provider-availability/validate-provider-availability.js";
import {parseProviderRequestType} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {
  classifyAvailabilityIssuesForChangeRequest,
  trimmedString,
  type BookingChangeScheduleDetails,
} from "./booking-change-domain.js";

export const CHANGE_REQUESTS_COLLECTION = "providerRequestChangeRequests";

export type LoadedBookingChangeParticipantContext = {
  providerRequestId: string;
  mainEventId: string;
  providerId: string;
  customerId: string;
  providerOwnerId: string;
  providerName: string;
  isMultiProvider: boolean;
  providerRequestRef: DocumentReference<DocumentData>;
  mainEventRef: DocumentReference<DocumentData>;
  providerRef: DocumentReference<DocumentData>;
  providerRequest: Record<string, unknown>;
  mainEvent: Record<string, unknown>;
  providerData: Record<string, unknown>;
};

export async function loadBookingChangeParticipantContext(input: {
  transaction?: Transaction;
  providerRequestId: string;
  actorUid: string;
  actorRole: "customer" | "provider";
}): Promise<LoadedBookingChangeParticipantContext> {
  const providerRequestRef = db
    .collection("providerRequests")
    .doc(input.providerRequestId);
  const requestSnap = input.transaction
    ? await input.transaction.get(providerRequestRef)
    : await providerRequestRef.get();

  if (!requestSnap.exists) {
    throw new HttpsError("not-found", "The booking request was not found.");
  }

  const providerRequest = (requestSnap.data() ?? {}) as Record<string, unknown>;
  const mainEventId = trimmedString(
    providerRequest.mainEventId ?? providerRequest.bookingId,
  );
  const providerId = trimmedString(providerRequest.providerId);
  const customerId = trimmedString(providerRequest.customerId);

  if (!mainEventId || !providerId || !customerId) {
    throw new HttpsError(
      "failed-precondition",
      "The booking relationship is incomplete.",
    );
  }

  const mainEventRef = db.collection("mainEvents").doc(mainEventId);
  const providerRef = db.collection("providers").doc(providerId);

  const [mainEventSnap, providerSnap] = input.transaction
    ? await input.transaction.getAll(mainEventRef, providerRef)
    : await Promise.all([mainEventRef.get(), providerRef.get()]);

  if (!mainEventSnap.exists || !providerSnap.exists) {
    throw new HttpsError(
      "failed-precondition",
      "The booking or provider record is unavailable.",
    );
  }

  const mainEvent = (mainEventSnap.data() ?? {}) as Record<string, unknown>;
  const providerData = (providerSnap.data() ?? {}) as Record<string, unknown>;
  const providerOwnerId = trimmedString(providerData.ownerId);

  if (!providerOwnerId) {
    throw new HttpsError(
      "failed-precondition",
      "The provider account ownership record is invalid.",
    );
  }

  if (
    canonicalRequestLinkageReason({
      providerRequestId: input.providerRequestId,
      mainEventId,
      customerId,
      providerId,
      providerRequest,
      mainEvent,
    })
  ) {
    throw new HttpsError(
      "permission-denied",
      "This booking relationship cannot be verified.",
    );
  }

  if (input.actorRole === "customer" && customerId !== input.actorUid) {
    throw new HttpsError(
      "permission-denied",
      "You do not have access to this booking.",
    );
  }

  if (input.actorRole === "provider" && providerOwnerId !== input.actorUid) {
    throw new HttpsError(
      "permission-denied",
      "You do not own the provider assigned to this booking.",
    );
  }

  const providerRequestIds = Array.isArray(mainEvent.providerRequestIds)
    ? mainEvent.providerRequestIds.filter(
      (id): id is string => typeof id === "string" && id.trim().length > 0,
    )
    : [];

  return {
    providerRequestId: input.providerRequestId,
    mainEventId,
    providerId,
    customerId,
    providerOwnerId,
    providerName:
      trimmedString(
        providerRequest.providerBusinessName ?? providerData.businessName,
      ) || "Provider",
    isMultiProvider: providerRequestIds.length > 1,
    providerRequestRef,
    mainEventRef,
    providerRef,
    providerRequest,
    mainEvent,
    providerData,
  };
}

export async function evaluateLiveAvailabilityForChange(input: {
  transaction?: Transaction;
  context: LoadedBookingChangeParticipantContext;
  requestedDetails: BookingChangeScheduleDetails;
  now: Date;
}) {
  const parsedDate = manilaDateFromKey(input.requestedDetails.eventDate);
  const dateRange = parsedDate ? manilaDateRange(parsedDate) : null;
  if (!parsedDate || !dateRange) {
    throw new HttpsError("invalid-argument", "Requested event date is invalid.");
  }

  const sameDayQuery = db
    .collection("providerRequests")
    .where("providerId", "==", input.context.providerId)
    .where("eventDate", ">=", Timestamp.fromDate(dateRange.start))
    .where("eventDate", "<", Timestamp.fromDate(dateRange.end))
    .where("status", "in", [...AVAILABILITY_COUNTED_REQUEST_STATUSES]);

  const sameDaySnapshot = input.transaction
    ? await input.transaction.get(sameDayQuery)
    : await sameDayQuery.get();

  const existingBookings: ExistingProviderBooking[] = sameDaySnapshot.docs.map(
    (doc) => {
      const data = doc.data();
      return {
        ...data,
        providerRequestId: doc.id,
        status: data.status,
        eventTime: data.eventTime,
        eventEndTime: data.eventEndTime,
        serviceTier: data.serviceTier,
        expiresAt: data.expiresAt,
        acceptedAt: data.acceptedAt,
      };
    },
  );

  const occupyingBookings = existingBookings.filter(
    (booking) =>
      booking.providerRequestId !== input.context.providerRequestId &&
      providerRequestOccupiesAvailability({
        ...booking,
        status: booking.status,
        expiresAt: booking.expiresAt,
        acceptedAt: booking.acceptedAt,
        now: input.now,
      }),
  );

  const requestType =
    parseProviderRequestType(input.context.providerRequest.type) ?? "catering";
  const guestCount =
    typeof input.context.providerRequest.guestCount === "number" &&
    Number.isSafeInteger(input.context.providerRequest.guestCount)
      ? input.context.providerRequest.guestCount
      : typeof input.context.mainEvent.guestCount === "number" &&
          Number.isSafeInteger(input.context.mainEvent.guestCount)
        ? input.context.mainEvent.guestCount
        : 1;

  const availability = validateProviderAvailability({
    providerData: input.context.providerData,
    request: {
      providerRequestId: input.context.providerRequestId,
      mainEventId: input.context.mainEventId,
      type: requestType,
      eventDate: parsedDate,
      eventTime: input.requestedDetails.eventTime,
      eventEndTime: input.requestedDetails.eventEndTime,
      serviceTier: input.context.providerRequest.serviceTier,
      guestCount,
      services: input.context.providerRequest.services,
      eventLocation: input.requestedDetails.eventLocation,
      eventProvince: input.context.mainEvent.province,
    },
    existingBookings,
    now: input.now,
  });

  const occupancy = computeProviderDateOccupancy({
    providerData: input.context.providerData,
    dateKey: dateRange.dateKey,
    occupyingBookings,
    now: input.now,
  });

  const classified = classifyAvailabilityIssuesForChangeRequest(
    availability.issues,
  );

  return {
    dateKey: dateRange.dateKey,
    availability,
    occupancy,
    classified,
  };
}
