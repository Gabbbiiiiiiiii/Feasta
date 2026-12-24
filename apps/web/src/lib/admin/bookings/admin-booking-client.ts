"use client";

import type {MainEventStatus} from "@feasta/shared-types";
import {FirebaseError} from "firebase/app";
import {httpsCallable} from "firebase/functions";

import {WebAuthenticationError} from "@/lib/auth/client-session";
import {auth, functions, initializeBrowserAppCheck} from "@/lib/firebase/client";

export const HISTORICAL_COMPLETION_ACKNOWLEDGEMENT =
  "complete_without_provider_disbursement_enrollment" as const;

export const HISTORICAL_COMPLETION_REASON_MIN_LENGTH = 20;
export const HISTORICAL_COMPLETION_REASON_MAX_LENGTH = 1000;

export type HistoricalCompletionReconciliationInput = {
  providerRequestId: string;
  mainEventId: string;
  reason: string;
};

export type HistoricalCompletionReconciliationResult = {
  providerRequestId: string;
  mainEventId: string;
  status: "completed";
  mainEventStatus: MainEventStatus;
  changed: boolean;
};

const SAFE_ID = /^[A-Za-z0-9_-]{8,160}$/u;

export async function reconcileHistoricalBookingCompletion(
  input: HistoricalCompletionReconciliationInput,
): Promise<HistoricalCompletionReconciliationResult> {
  const providerRequestId = normalizedId(
    input.providerRequestId,
    "This provider request reference is unavailable.",
  );
  const mainEventId = normalizedId(
    input.mainEventId,
    "This booking reference is unavailable.",
  );
  const normalizedReason = input.reason.trim().replace(/\s+/gu, " ");
  if (
    normalizedReason.length < HISTORICAL_COMPLETION_REASON_MIN_LENGTH ||
    normalizedReason.length > HISTORICAL_COMPLETION_REASON_MAX_LENGTH
  ) {
    throw new Error(
      `Enter a decision reason between ${HISTORICAL_COMPLETION_REASON_MIN_LENGTH} and ${HISTORICAL_COMPLETION_REASON_MAX_LENGTH} characters.`,
    );
  }

  if (!auth.currentUser) {
    throw new WebAuthenticationError(
      "Your Admin session has expired. Sign in again.",
    );
  }

  initializeBrowserAppCheck();

  try {
    const response = await httpsCallable<
      {
        providerRequestId: string;
        mainEventId: string;
        acknowledgement: typeof HISTORICAL_COMPLETION_ACKNOWLEDGEMENT;
        reason: string;
      },
      HistoricalCompletionReconciliationResult
    >(functions, "reconcileHistoricalBookingCompletion", {
      timeout: 30_000,
    })({
      providerRequestId,
      mainEventId,
      acknowledgement: HISTORICAL_COMPLETION_ACKNOWLEDGEMENT,
      reason: normalizedReason,
    });

    return response.data;
  } catch (error) {
    throw normalizeReconciliationError(error);
  }
}

function normalizedId(value: string, message: string): string {
  const normalized = value.trim();
  if (!SAFE_ID.test(normalized)) {
    throw new Error(message);
  }
  return normalized;
}

function normalizeReconciliationError(error: unknown): Error {
  if (error instanceof WebAuthenticationError) return error;
  if (!(error instanceof FirebaseError)) {
    return error instanceof Error
      ? error
      : new Error("The historical completion reconciliation could not be completed.");
  }

  switch (error.code) {
    case "functions/unauthenticated":
      return new WebAuthenticationError(
        "Your Admin session has expired. Sign in again.",
      );
    case "functions/permission-denied":
      return new Error(
        "Only an authorized FEASTA Admin can complete a historical booking reconciliation.",
      );
    case "functions/not-found":
      return new Error("This booking record could not be found.");
    case "functions/invalid-argument":
      return new Error(
        cleanFirebaseMessage(error.message) ||
          "Check the confirmation and decision reason, then try again.",
      );
    case "functions/resource-exhausted":
      return new Error(
        "Too many historical completion reconciliations were submitted. Wait a moment and try again.",
      );
    case "functions/deadline-exceeded":
    case "functions/unavailable":
      return new Error(
        "FEASTA could not reach the booking completion service. Try again.",
      );
    case "functions/failed-precondition":
      return new Error(
        cleanFirebaseMessage(error.message) ||
          "This booking cannot be completed through historical reconciliation in its current state.",
      );
    default:
      return new Error(
        "The historical completion reconciliation could not be completed safely.",
      );
  }
}

function cleanFirebaseMessage(message: string): string {
  return message.replace(/^Firebase:\s*/u, "").trim();
}
