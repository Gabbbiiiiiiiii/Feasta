"use client";

import {httpsCallable} from "firebase/functions";
import type {ProviderDiscountStoredStatus} from "@feasta/shared-types";

import {auth, functions, initializeBrowserAppCheck} from "@/lib/firebase/client";
import type {SaveProviderDiscountPayload} from "./provider-discount-types";

type DiscountMutationResult = {
  discountId: string;
  status: ProviderDiscountStoredStatus;
};

type DeleteDiscountResult = {
  discountId: string;
  deleted: true;
};

async function requireProviderClientAuth(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error("Please sign in again to manage your discounts.");
  }
  initializeBrowserAppCheck();
}

export async function createProviderDiscount(
  payload: Omit<SaveProviderDiscountPayload, "discountId">,
): Promise<DiscountMutationResult> {
  await requireProviderClientAuth();
  const callable = httpsCallable<
    Omit<SaveProviderDiscountPayload, "discountId">,
    DiscountMutationResult
  >(functions, "createProviderDiscount", {timeout: 30_000});
  return (await callable(payload)).data;
}

export async function updateProviderDiscount(
  payload: SaveProviderDiscountPayload & {discountId: string},
): Promise<DiscountMutationResult> {
  await requireProviderClientAuth();
  const callable = httpsCallable<
    SaveProviderDiscountPayload & {discountId: string},
    DiscountMutationResult
  >(functions, "updateProviderDiscount", {timeout: 30_000});
  return (await callable(payload)).data;
}

export type ProviderDiscountStatusAction =
  | "pause"
  | "resume"
  | "end"
  | "reactivate";

export async function setProviderDiscountStatus(input: {
  discountId: string;
  action: ProviderDiscountStatusAction;
}): Promise<DiscountMutationResult> {
  await requireProviderClientAuth();
  const callable = httpsCallable<
    {discountId: string; action: ProviderDiscountStatusAction},
    DiscountMutationResult
  >(functions, "setProviderDiscountStatus", {timeout: 30_000});
  return (await callable(input)).data;
}

export async function deleteProviderDiscount(
  discountId: string,
): Promise<DeleteDiscountResult> {
  await requireProviderClientAuth();
  const callable = httpsCallable<{discountId: string}, DeleteDiscountResult>(
    functions,
    "deleteProviderDiscount",
    {timeout: 30_000},
  );
  return (await callable({discountId})).data;
}
