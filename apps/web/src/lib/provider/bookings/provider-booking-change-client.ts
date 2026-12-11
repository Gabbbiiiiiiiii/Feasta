"use client";

import type {
  BookingChangeStatusResponse,
  ProviderChangeAvailabilityInspection,
} from "@feasta/shared-types";
import {FirebaseError} from "firebase/app";
import {httpsCallable} from "firebase/functions";

import {WebAuthenticationError} from "@/lib/auth/client-session";
import {
  auth,
  functions,
  initializeBrowserAppCheck,
} from "@/lib/firebase/client";

export type AcceptProviderBookingChangeResult = {
  changeRequestId: string;
  providerRequestId: string;
  mainEventId: string;
  status: "approved";
  updatedEventDate: string;
  updatedEventTime: string;
  updatedEventEndTime: string | null;
  mainEventSynchronized: boolean;
  replayed: boolean;
};

export type DeclineProviderBookingChangeResult = {
  changeRequestId: string;
  providerRequestId: string;
  mainEventId: string;
  status: "declined";
  declineReason: string;
  replayed: boolean;
};

export type SetProviderDateCapacityOverrideResult = {
  providerId: string;
  date: string;
  dateCapacityOverride: number | null;
  effectiveCapacity: number;
  defaultDailyCapacity: number;
  occupiedSlots: number;
};

function requireProviderAuth() {
  if (!auth.currentUser) {
    throw new WebAuthenticationError(
      "Your provider session has expired. Sign in again.",
    );
  }
  initializeBrowserAppCheck();
}

export async function getProviderBookingChangeStatus(
  providerRequestId: string,
): Promise<BookingChangeStatusResponse> {
  requireProviderAuth();
  const callable = httpsCallable<
    {providerRequestId: string},
    BookingChangeStatusResponse
  >(functions, "getProviderRequestChangeStatus", {timeout: 30_000});

  try {
    const response = await callable({providerRequestId: providerRequestId.trim()});
    return response.data;
  } catch (error) {
    throw normalizeError(error, "Unable to load booking change request details.");
  }
}

export async function inspectProviderChangeRequestAvailability(input: {
  providerRequestId: string;
  changeRequestId: string;
}): Promise<ProviderChangeAvailabilityInspection> {
  requireProviderAuth();
  const callable = httpsCallable<
    {providerRequestId: string; changeRequestId: string},
    ProviderChangeAvailabilityInspection
  >(functions, "inspectProviderChangeRequestAvailability", {timeout: 30_000});

  try {
    const response = await callable({
      providerRequestId: input.providerRequestId.trim(),
      changeRequestId: input.changeRequestId.trim(),
    });
    return response.data;
  } catch (error) {
    throw normalizeError(error, "Unable to verify calendar availability right now.");
  }
}

export async function acceptProviderRequestChangeRequest(input: {
  providerRequestId: string;
  changeRequestId: string;
  idempotencyKey: string;
  acknowledgeLeadTimeWarning?: boolean;
  providerNote?: string;
}): Promise<AcceptProviderBookingChangeResult> {
  requireProviderAuth();
  const callable = httpsCallable<
    {
      providerRequestId: string;
      changeRequestId: string;
      idempotencyKey: string;
      acknowledgeLeadTimeWarning?: boolean;
      providerNote?: string;
    },
    AcceptProviderBookingChangeResult
  >(functions, "acceptProviderRequestChangeRequest", {timeout: 30_000});

  try {
    const response = await callable({
      providerRequestId: input.providerRequestId.trim(),
      changeRequestId: input.changeRequestId.trim(),
      idempotencyKey: input.idempotencyKey.trim(),
      ...(input.acknowledgeLeadTimeWarning ? {acknowledgeLeadTimeWarning: true} : {}),
      ...(input.providerNote?.trim() ? {providerNote: input.providerNote.trim()} : {}),
    });
    return response.data;
  } catch (error) {
    throw normalizeError(error, "Unable to accept this booking change request.");
  }
}

export async function declineProviderRequestChangeRequest(input: {
  providerRequestId: string;
  changeRequestId: string;
  declineReason: string;
  idempotencyKey: string;
}): Promise<DeclineProviderBookingChangeResult> {
  requireProviderAuth();
  const callable = httpsCallable<
    {
      providerRequestId: string;
      changeRequestId: string;
      declineReason: string;
      idempotencyKey: string;
    },
    DeclineProviderBookingChangeResult
  >(functions, "declineProviderRequestChangeRequest", {timeout: 30_000});

  try {
    const response = await callable({
      providerRequestId: input.providerRequestId.trim(),
      changeRequestId: input.changeRequestId.trim(),
      declineReason: input.declineReason.trim(),
      idempotencyKey: input.idempotencyKey.trim(),
    });
    return response.data;
  } catch (error) {
    throw normalizeError(error, "Unable to decline this booking change request.");
  }
}

export async function setProviderDateCapacityOverride(input: {
  date: string;
  maxEvents: number | null;
}): Promise<SetProviderDateCapacityOverrideResult> {
  requireProviderAuth();
  const callable = httpsCallable<
    {date: string; maxEvents: number | null},
    SetProviderDateCapacityOverrideResult
  >(functions, "setProviderDateCapacityOverride", {timeout: 30_000});

  try {
    const response = await callable(input);
    return response.data;
  } catch (error) {
    throw normalizeError(error, "Unable to update daily capacity for this date.");
  }
}

function normalizeError(error: unknown, fallbackMessage: string): Error {
  if (error instanceof WebAuthenticationError) return error;
  if (error instanceof FirebaseError) {
    if (error.code === "functions/unauthenticated") {
      return new WebAuthenticationError(
        "Your provider session has expired. Sign in again.",
      );
    }
    return new Error(error.message || fallbackMessage);
  }
  return error instanceof Error ? error : new Error(fallbackMessage);
}
