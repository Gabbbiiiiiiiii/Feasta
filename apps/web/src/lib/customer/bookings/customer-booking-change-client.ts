"use client";

import type {
  BookingChangeRequestProjection,
  BookingChangeRequestedFields,
  BookingChangeStatusResponse,
} from "@feasta/shared-types";
import {FirebaseError} from "firebase/app";
import {httpsCallable} from "firebase/functions";

import {
  auth,
  functions,
  initializeBrowserAppCheck,
} from "@/lib/firebase/client";

export type CustomerBookingChangeSubmissionResult = {
  changeRequest: BookingChangeRequestProjection;
  created: boolean;
  advisoryAvailability: {
    status: "available" | "conflict_detected" | "lead_time_warning";
    issueCodes: string[];
    message: string;
  };
};

export type CustomerBookingChangeWithdrawResult = {
  changeRequestId: string;
  providerRequestId: string;
  status: "withdrawn";
};

function requireCustomerAuth() {
  if (!auth.currentUser) {
    throw new Error("Your session has expired. Sign in again to manage this booking.");
  }
  initializeBrowserAppCheck();
}

export function createCustomerBookingChangeIdempotencyKey(
  providerRequestId: string,
): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  return `cust_bchg_${providerRequestId.slice(0, 40)}_${random}`.slice(0, 200);
}

export async function getCustomerBookingChangeStatus(
  providerRequestId: string,
): Promise<BookingChangeStatusResponse> {
  requireCustomerAuth();
  const callable = httpsCallable<
    {providerRequestId: string},
    BookingChangeStatusResponse
  >(functions, "getProviderRequestChangeStatus", {timeout: 30_000});

  try {
    const response = await callable({providerRequestId: providerRequestId.trim()});
    return response.data;
  } catch (error) {
    throw normalizeCustomerChangeError(
      error,
      "We couldn't load booking change options right now. Please try again.",
    );
  }
}

export async function submitCustomerBookingChangeRequest(input: {
  providerRequestId: string;
  reason: string;
  requestedChanges: BookingChangeRequestedFields;
  idempotencyKey: string;
}): Promise<CustomerBookingChangeSubmissionResult> {
  requireCustomerAuth();
  const callable = httpsCallable<
    {
      providerRequestId: string;
      reason: string;
      requestedChanges: BookingChangeRequestedFields;
      idempotencyKey: string;
    },
    CustomerBookingChangeSubmissionResult
  >(functions, "submitProviderRequestChangeRequest", {timeout: 30_000});

  try {
    const response = await callable({
      providerRequestId: input.providerRequestId.trim(),
      reason: input.reason.trim(),
      requestedChanges: input.requestedChanges,
      idempotencyKey: input.idempotencyKey.trim(),
    });
    return response.data;
  } catch (error) {
    throw normalizeCustomerChangeError(
      error,
      "We couldn't send your booking change request. Your entries are saved — check your connection and try again.",
    );
  }
}

export async function withdrawCustomerBookingChangeRequest(input: {
  providerRequestId: string;
  changeRequestId: string;
}): Promise<CustomerBookingChangeWithdrawResult> {
  requireCustomerAuth();
  const callable = httpsCallable<
    {providerRequestId: string; changeRequestId: string},
    CustomerBookingChangeWithdrawResult
  >(functions, "withdrawProviderRequestChangeRequest", {timeout: 30_000});

  try {
    const response = await callable({
      providerRequestId: input.providerRequestId.trim(),
      changeRequestId: input.changeRequestId.trim(),
    });
    return response.data;
  } catch (error) {
    throw normalizeCustomerChangeError(
      error,
      "We couldn't withdraw your booking change request right now. Please try again.",
    );
  }
}

function normalizeCustomerChangeError(
  error: unknown,
  fallbackMessage: string,
): Error {
  if (error instanceof FirebaseError) {
    if (error.code === "functions/unauthenticated") {
      return new Error("Your session has expired. Sign in again to continue.");
    }
    if (error.code === "functions/deadline-exceeded" || error.code === "functions/unavailable") {
      return new Error(
        "We couldn't confirm this request. Check your connection and refresh your booking before trying again.",
      );
    }
    return new Error(error.message || fallbackMessage);
  }
  return error instanceof Error ? error : new Error(fallbackMessage);
}
