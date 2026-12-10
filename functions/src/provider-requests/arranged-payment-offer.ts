import {randomUUID} from "node:crypto";
import {Timestamp} from "firebase-admin/firestore";
import {HttpsError} from "firebase-functions/v2/https";
import {
  computeCustomerPaidDepositUpfrontInCentavos,
  isCustomerPaidCommissionModel,
  parsePlatformCommissionModel,
} from "../payments/platform-commission-policy.js";

const HOUR_MS = 3_600_000;

export type ArrangedPaymentBalanceSchedule = "flexible" | "standard";

export type ArrangedPaymentOfferV1 = {
  schemaVersion: 1;
  id: string;
  status: "offered" | "accepted" | "declined" | "withdrawn";
  providerOwnerId: string;
  grossInCentavos: number;
  upfrontInCentavos: number;
  initialDueAt: Timestamp;
  balanceDueAt: Timestamp;
  offeredAt: Timestamp;
  respondedAt?: Timestamp;
};

export type ArrangedPaymentOfferV2 = {
  schemaVersion: 2;
  id: string;
  status: "offered" | "accepted" | "declined" | "withdrawn";
  providerOwnerId: string;
  serviceSubtotalInCentavos: number;
  platformFeeInCentavos: number;
  grossInCentavos: number;
  serviceDepositInCentavos: number;
  upfrontInCentavos: number;
  remainingBalanceInCentavos: number;
  balanceSchedule: ArrangedPaymentBalanceSchedule;
  offeredAt: Timestamp;
  respondedAt?: Timestamp;
};

export type ArrangedPaymentOffer = ArrangedPaymentOfferV1 | ArrangedPaymentOfferV2;

export function parseArrangedPaymentOffer(value: unknown): ArrangedPaymentOffer | null {
  if (value == null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new HttpsError("failed-precondition", "The saved arranged payment offer is invalid.");
  }
  const raw = value as Record<string, unknown>;
  if (raw.schemaVersion === 2) {
    const offer = raw as unknown as ArrangedPaymentOfferV2;
    const validStatus = ["offered", "accepted", "declined", "withdrawn"].includes(offer.status);
    const validSchedule = offer.balanceSchedule === "flexible" || offer.balanceSchedule === "standard";
    const validMoney =
      Number.isSafeInteger(offer.serviceSubtotalInCentavos) &&
      offer.serviceSubtotalInCentavos >= 200 &&
      Number.isSafeInteger(offer.platformFeeInCentavos) &&
      offer.platformFeeInCentavos >= 0 &&
      Number.isSafeInteger(offer.grossInCentavos) &&
      offer.grossInCentavos === offer.serviceSubtotalInCentavos + offer.platformFeeInCentavos &&
      validInstallments(offer.serviceSubtotalInCentavos, offer.serviceDepositInCentavos) &&
      Number.isSafeInteger(offer.upfrontInCentavos) &&
      offer.upfrontInCentavos === offer.serviceDepositInCentavos + offer.platformFeeInCentavos &&
      Number.isSafeInteger(offer.remainingBalanceInCentavos) &&
      offer.remainingBalanceInCentavos === offer.grossInCentavos - offer.upfrontInCentavos &&
      offer.remainingBalanceInCentavos >= 100;
    const validTimestamps =
      offer.offeredAt instanceof Timestamp &&
      (offer.status === "offered"
        ? offer.respondedAt === undefined
        : offer.respondedAt instanceof Timestamp &&
          offer.respondedAt.toMillis() >= offer.offeredAt.toMillis());
    if (!/^[\da-f-]{36}$/u.test(String(offer.id)) ||
        !validStatus ||
        typeof offer.providerOwnerId !== "string" || !offer.providerOwnerId ||
        !validSchedule || !validMoney || !validTimestamps) {
      throw new HttpsError("failed-precondition", "The saved arranged payment offer is invalid.");
    }
    return offer;
  }

  const offer = raw as unknown as ArrangedPaymentOfferV1;
  if (offer.schemaVersion !== 1 || !/^[\da-f-]{36}$/u.test(offer.id) ||
      !["offered", "accepted", "declined", "withdrawn"].includes(offer.status) ||
      typeof offer.providerOwnerId !== "string" || !offer.providerOwnerId ||
      !Number.isSafeInteger(offer.grossInCentavos) ||
      !validInstallments(offer.grossInCentavos, offer.upfrontInCentavos) ||
      !(offer.initialDueAt instanceof Timestamp) || !(offer.balanceDueAt instanceof Timestamp) ||
      !(offer.offeredAt instanceof Timestamp) ||
      offer.offeredAt.toMillis() >= offer.initialDueAt.toMillis() ||
      offer.initialDueAt.toMillis() >= offer.balanceDueAt.toMillis() ||
      (offer.status === "offered"
        ? offer.respondedAt !== undefined
        : !(offer.respondedAt instanceof Timestamp) ||
          offer.respondedAt.toMillis() < offer.offeredAt.toMillis() ||
          (offer.status === "accepted" && offer.respondedAt.toMillis() >= offer.initialDueAt.toMillis()))) {
    throw new HttpsError("failed-precondition", "The saved arranged payment offer is invalid.");
  }
  return offer;
}

export function isFlexibleArrangedBalance(request: Readonly<Record<string, unknown>>): boolean {
  try {
    const offer = parseArrangedPaymentOffer(request.arrangedPaymentOffer);
    return offer?.schemaVersion === 2 &&
      offer.status === "accepted" &&
      offer.balanceSchedule === "flexible";
  } catch {
    return false;
  }
}

export function resolveRequestArrangedFeeBreakdown(
  requestData: Readonly<Record<string, unknown>>,
  grossInCentavos: number,
): {serviceSubtotalInCentavos: number; platformFeeInCentavos: number; grossInCentavos: number} {
  if (!Number.isSafeInteger(grossInCentavos) || grossInCentavos <= 0) {
    throw new HttpsError("failed-precondition", "The booking total is invalid.");
  }
  const model = parsePlatformCommissionModel(requestData.platformCommissionModel);
  if (isCustomerPaidCommissionModel(model)) {
    const subtotal = requestData.serviceSubtotalInCentavos;
    const fee = requestData.platformFeeInCentavos;
    if (
      typeof subtotal !== "number" || !Number.isSafeInteger(subtotal) || subtotal <= 0 ||
      typeof fee !== "number" || !Number.isSafeInteger(fee) || fee < 0 ||
      subtotal + fee !== grossInCentavos
    ) {
      throw new HttpsError("failed-precondition", "The booking service fee breakdown is invalid.");
    }
    return {
      serviceSubtotalInCentavos: subtotal,
      platformFeeInCentavos: fee,
      grossInCentavos,
    };
  }
  return {
    serviceSubtotalInCentavos: grossInCentavos,
    platformFeeInCentavos: 0,
    grossInCentavos,
  };
}

export function makeArrangedPaymentOfferV2(input: {
  serviceSubtotalInCentavos: number;
  platformFeeInCentavos: number;
  grossInCentavos: number;
  serviceDepositInCentavos: unknown;
  balanceSchedule: unknown;
  providerOwnerId: string;
  now: Date;
  hardPaymentDeadlineAt: Date;
}): ArrangedPaymentOfferV2 {
  if (
    !Number.isSafeInteger(input.serviceSubtotalInCentavos) ||
    input.serviceSubtotalInCentavos <= 0 ||
    !Number.isSafeInteger(input.platformFeeInCentavos) ||
    input.platformFeeInCentavos < 0 ||
    input.serviceSubtotalInCentavos + input.platformFeeInCentavos !== input.grossInCentavos
  ) {
    throw new HttpsError("failed-precondition", "The booking service fee breakdown is invalid.");
  }
  if (input.now >= input.hardPaymentDeadlineAt) {
    throw new HttpsError(
      "failed-precondition",
      "Arranged payment is no longer available because the booking acceptance deadline has passed.",
    );
  }
  if (input.balanceSchedule !== "flexible" && input.balanceSchedule !== "standard") {
    throw new HttpsError(
      "invalid-argument",
      "Choose either a flexible or standard remaining balance schedule.",
    );
  }
  if (!validInstallments(input.serviceSubtotalInCentavos, input.serviceDepositInCentavos)) {
    throw new HttpsError(
      "invalid-argument",
      "Enter a custom deposit of at least ₱1 that leaves at least ₱1 for the remaining balance.",
    );
  }
  const upfrontInCentavos = computeCustomerPaidDepositUpfrontInCentavos({
    serviceSubtotalInCentavos: input.serviceSubtotalInCentavos,
    platformFeeInCentavos: input.platformFeeInCentavos,
    serviceDepositInCentavos: input.serviceDepositInCentavos,
  });
  const remainingBalanceInCentavos = input.grossInCentavos - upfrontInCentavos;
  return {
    schemaVersion: 2,
    id: randomUUID(),
    status: "offered",
    providerOwnerId: input.providerOwnerId,
    serviceSubtotalInCentavos: input.serviceSubtotalInCentavos,
    platformFeeInCentavos: input.platformFeeInCentavos,
    grossInCentavos: input.grossInCentavos,
    serviceDepositInCentavos: input.serviceDepositInCentavos,
    upfrontInCentavos,
    remainingBalanceInCentavos,
    balanceSchedule: input.balanceSchedule,
    offeredAt: Timestamp.fromDate(input.now),
  };
}

export function makeArrangedPaymentOffer(input: {
  grossInCentavos: number; upfrontInCentavos: unknown; initialDueAt: unknown; balanceDueAt: unknown;
  providerOwnerId: string; now: Date; standardBalanceDueAt: Date;
}): ArrangedPaymentOfferV1 {
  const parseManilaDate = (value: unknown) =>
    typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(value)
      ? new Date(value + ":00+08:00") : new Date(Number.NaN);
  const initial = parseManilaDate(input.initialDueAt);
  const balance = parseManilaDate(input.balanceDueAt);
  const isCalendarDate = (date: Date, value: unknown) => Number.isFinite(date.getTime()) &&
    new Date(date.getTime() + 8 * HOUR_MS).toISOString().slice(0, 16) === value;
  if (!validInstallments(input.grossInCentavos, input.upfrontInCentavos)) {
    throw new HttpsError("invalid-argument", "Enter a first payment of at least ₱1 that leaves at least ₱1 for the balance.");
  }
  if (input.now >= input.standardBalanceDueAt) {
    throw new HttpsError("failed-precondition", "Arranged payment is no longer available because fewer than 48 hours remain before the event.");
  }
  if (!isCalendarDate(initial, input.initialDueAt) || !isCalendarDate(balance, input.balanceDueAt) ||
      initial <= input.now || balance <= initial || balance > input.standardBalanceDueAt) {
    throw new HttpsError("invalid-argument", "Choose a future first payment deadline, then a later balance due date no later than 48 hours before the event.");
  }
  return {
    schemaVersion: 1, id: randomUUID(), status: "offered", providerOwnerId: input.providerOwnerId,
    grossInCentavos: input.grossInCentavos, upfrontInCentavos: input.upfrontInCentavos,
    initialDueAt: Timestamp.fromDate(initial), balanceDueAt: Timestamp.fromDate(balance),
    offeredAt: Timestamp.fromDate(input.now),
  };
}

function validInstallments(gross: number, upfront: unknown): upfront is number {
  return typeof upfront === "number" && Number.isSafeInteger(upfront) &&
    upfront >= 100 && gross - upfront >= 100;
}

export function requireArrangedPaymentEligibility(request: Readonly<Record<string, unknown>>, depositAllowed: boolean) {
  const submitted = (request.initialPaymentEligibility as {submittedAt?: unknown} | null)?.submittedAt;
  if (request.type !== "catering" || !request.packageId || request.remainingBalanceTimingSchemaVersion !== 3 ||
      (request.initialPaymentEligibilitySchemaVersion !== 2 &&
        request.initialPaymentEligibilitySchemaVersion !== 3) ||
      request.paymentStatus !== "unpaid" ||
      (request.settlementStatus != null && request.settlementStatus !== "unpaid") ||
      request.paymentId != null || request.initialPaymentId != null || request.financialSnapshot != null ||
      request.activeCancellationRequestId != null || request.approvedCancellationRequestId != null ||
      request.refundExecutionLock != null || request.reconciliationRequired === true ||
      !depositAllowed || !(submitted instanceof Timestamp) || !(request.eventStartAt instanceof Timestamp)) {
    throw new HttpsError("failed-precondition", "Arranged payment is available for unpaid catering requests where down payments are allowed.");
  }
}
