"use server";

import {revalidatePath} from "next/cache";

import {
  cancelProviderSubscription,
  completeProviderSubscriptionSandboxCheckoutServer,
  resumeProviderSubscription,
  type CancelProviderSubscriptionInput,
  type CancelProviderSubscriptionResult,
  type CompleteProviderSubscriptionSandboxInput,
  type CompleteProviderSubscriptionSandboxResult,
  type ResumeProviderSubscriptionResult,
} from "@/lib/provider/subscription/provider-subscription-service";

export async function completeProviderSubscriptionSandboxCheckoutAction(
  input: CompleteProviderSubscriptionSandboxInput,
): Promise<CompleteProviderSubscriptionSandboxResult> {
  const result = await completeProviderSubscriptionSandboxCheckoutServer(input);
  revalidatePath("/provider/subscription");
  revalidatePath("/provider/subscription/sandbox-checkout");
  revalidatePath("/provider");
  revalidatePath("/provider/packages");
  return result;
}

export async function cancelProviderSubscriptionAction(
  input: CancelProviderSubscriptionInput,
): Promise<CancelProviderSubscriptionResult> {
  const result = await cancelProviderSubscription(input);
  revalidatePath("/provider/subscription");
  revalidatePath("/provider");
  revalidatePath("/provider/packages");
  return result;
}

export async function resumeProviderSubscriptionAction(): Promise<ResumeProviderSubscriptionResult> {
  const result = await resumeProviderSubscription();
  revalidatePath("/provider/subscription");
  revalidatePath("/provider");
  revalidatePath("/provider/packages");
  return result;
}
