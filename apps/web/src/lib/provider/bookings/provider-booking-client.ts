"use client";

import {FirebaseError} from "firebase/app";
import {httpsCallable} from "firebase/functions";

import {WebAuthenticationError} from "@/lib/auth/client-session";
import {
  auth,
  functions,
  initializeBrowserAppCheck,
} from "@/lib/firebase/client";

import type {DirectBalancePaymentMethod} from "./provider-booking-types";

type ProviderBookingLifecycleResult = {
  providerRequestId: string;
  mainEventId: string;
  status: "in_progress" | "completed";
  mainEventStatus: string;
  changed: boolean;
};

type CancelOverdueBookingResult = {
  providerRequestId: string;
  mainEventId: string;
  status: "cancelled";
  mainEventStatus: string;
  changed: boolean;
};

type ConfirmDirectBalanceResult = {
  providerRequestId: string;
  mainEventId: string;
  status: string;
  mainEventStatus: string;
  settlementStatus: "fully_settled";
  changed: boolean;
};

type ProviderPreparationStageResult = {
  providerRequestId: string;
  mainEventId: string;
  currentStage: "preparation_started";
  stageSequence: number;
  changed: boolean;
};

export async function markProviderPreparationStarted(input: {
  providerRequestId: string;
  evidence?: string;
  idempotencyKey: string;
}): Promise<ProviderPreparationStageResult> {
  if (!auth.currentUser) {
    throw new WebAuthenticationError("Your provider session has expired. Sign in again.");
  }
  const providerRequestId = input.providerRequestId.trim();
  const evidence = input.evidence?.trim().replace(/\s+/gu, " ") ?? "";
  if (!/^[A-Za-z0-9_-]{1,160}$/u.test(providerRequestId) ||
    input.idempotencyKey.length < 8 || input.idempotencyKey.length > 200 ||
    evidence.length > 500 || (evidence.length > 0 && evidence.length < 3)) {
    throw new Error("The preparation update is invalid.");
  }
  initializeBrowserAppCheck();
  const callable = httpsCallable<{
    providerRequestId: string;
    targetStage: "preparation_started";
    evidence?: string;
    idempotencyKey: string;
  }, ProviderPreparationStageResult>(functions, "advanceProviderRequestRefundEligibilityStage", {timeout: 30_000});
  try {
    const response = await callable({
      providerRequestId,
      targetStage: "preparation_started",
      ...(evidence ? {evidence} : {}),
      idempotencyKey: input.idempotencyKey,
    });
    return response.data;
  } catch (error) {
    throw normalizeProviderBookingError(error, "Unable to record preparation right now.");
  }
}

export async function markProviderBookingInProgress(
  providerRequestId: string,
): Promise<ProviderBookingLifecycleResult> {
  return callProviderBookingLifecycle(
    "markProviderBookingInProgress",
    providerRequestId,
    "Unable to start this event right now.",
  );
}

export async function completeProviderBooking(
  providerRequestId: string,
): Promise<ProviderBookingLifecycleResult> {
  return callProviderBookingLifecycle(
    "completeProviderBooking",
    providerRequestId,
    "Unable to complete this booking right now.",
  );
}

export async function cancelOverdueProviderBooking(input: {
  providerRequestId: string;
  note?: string;
}): Promise<CancelOverdueBookingResult> {
  if (!auth.currentUser) {
    throw new WebAuthenticationError("Your provider session has expired. Sign in again.");
  }
  const providerRequestId = input.providerRequestId.trim();
  const note = input.note?.trim().replace(/\s+/gu, " ") ?? "";
  if (!/^[A-Za-z0-9_-]{1,160}$/u.test(providerRequestId) || note.length > 500) {
    throw new Error("The cancellation details are invalid.");
  }
  initializeBrowserAppCheck();
  const callable = httpsCallable<
    {providerRequestId: string; note?: string},
    CancelOverdueBookingResult
  >(functions, "cancelOverdueProviderBooking", {timeout: 30_000});
  try {
    const response = await callable({
      providerRequestId,
      ...(note ? {note} : {}),
    });
    return response.data;
  } catch (error) {
    throw normalizeProviderBookingError(error, "Unable to cancel this booking right now.");
  }
}

export async function confirmDirectRemainingBalancePayment(input: {
  providerRequestId: string;
  paymentMethod: DirectBalancePaymentMethod;
  note?: string;
}): Promise<ConfirmDirectBalanceResult> {
  if (!auth.currentUser) {
    throw new WebAuthenticationError("Your provider session has expired. Sign in again.");
  }
  const providerRequestId = input.providerRequestId.trim();
  const note = input.note?.trim().replace(/\s+/gu, " ") ?? "";
  if (!/^[A-Za-z0-9_-]{1,160}$/u.test(providerRequestId) || note.length > 500) {
    throw new Error("The direct payment details are invalid.");
  }
  initializeBrowserAppCheck();
  const callable = httpsCallable<
    {providerRequestId: string; paymentMethod: DirectBalancePaymentMethod; note?: string},
    ConfirmDirectBalanceResult
  >(functions, "confirmDirectRemainingBalancePayment", {timeout: 30_000});
  try {
    const response = await callable({
      providerRequestId,
      paymentMethod: input.paymentMethod,
      ...(note ? {note} : {}),
    });
    return response.data;
  } catch (error) {
    throw normalizeProviderBookingError(
      error,
      "Unable to confirm the direct remaining-balance payment right now.",
    );
  }
}

async function callProviderBookingLifecycle(
  functionName: "markProviderBookingInProgress" | "completeProviderBooking",
  providerRequestId: string,
  fallbackMessage: string,
): Promise<ProviderBookingLifecycleResult> {
  if (!auth.currentUser) {
    throw new WebAuthenticationError(
      "Your provider session has expired. Sign in again.",
    );
  }

  const normalizedRequestId = providerRequestId.trim();

  if (!/^[A-Za-z0-9_-]{1,160}$/u.test(normalizedRequestId)) {
    throw new Error("This provider booking is unavailable.");
  }

  initializeBrowserAppCheck();

  const callable = httpsCallable<
    {providerRequestId: string},
    ProviderBookingLifecycleResult
  >(functions, functionName, {timeout: 30_000});

  try {
    const response = await callable({
      providerRequestId: normalizedRequestId,
    });

    return response.data;
  } catch (error) {
    throw normalizeProviderBookingError(error, fallbackMessage);
  }
}

function normalizeProviderBookingError(
  error: unknown,
  fallbackMessage: string,
): Error {
  if (error instanceof WebAuthenticationError) return error;

  if (error instanceof FirebaseError) {
    switch (error.code) {
      case "functions/unauthenticated":
        return new WebAuthenticationError(
          "Your provider session has expired. Sign in again.",
        );
      case "functions/permission-denied":
        return new Error(
          "You do not have permission to manage this booking.",
        );
      case "functions/not-found":
        return new Error(
          "This booking could not be found. It may have been removed.",
        );
      case "functions/failed-precondition":
        return new Error(
          error.message || "This booking is not eligible for that action.",
        );
      case "functions/invalid-argument":
        return new Error("This booking request is invalid.");
      case "functions/deadline-exceeded":
      case "functions/unavailable":
        return new Error(
          "FEASTA could not reach the server. Please try again.",
        );
      default:
        return new Error(error.message || fallbackMessage);
    }
  }

  return error instanceof Error ? error : new Error(fallbackMessage);
}

export type {
  CancelOverdueBookingResult,
  ConfirmDirectBalanceResult,
  ProviderBookingLifecycleResult,
  ProviderPreparationStageResult,
};
