"use client";

import {FirebaseError} from "firebase/app";
import {httpsCallable} from "firebase/functions";

import {WebAuthenticationError} from "@/lib/auth/client-session";
import {
  auth,
  functions,
  initializeBrowserAppCheck,
} from "@/lib/firebase/client";

const CREATE_CHECKOUT_FUNCTION = "createProviderSubscriptionCheckout";
const COMPLETE_SANDBOX_FUNCTION = "completeProviderSubscriptionSandboxCheckout";
const PROVIDER_SANDBOX_CHECKOUT_ORIGIN = "https://feasta-web.vercel.app";
const PROVIDER_SANDBOX_CHECKOUT_PATH = "/provider/subscription/sandbox-checkout";
const SAFE_PAYMENT_ID = /^[A-Za-z0-9_-]{8,160}$/u;

export function resolveProviderSubscriptionCheckoutTarget(
  checkoutUrl: string,
): string {
  let parsed: URL;
  try {
    parsed = new URL(checkoutUrl);
  } catch {
    return checkoutUrl;
  }

  const paymentId = parsed.searchParams.get("paymentId");
  if (
    parsed.protocol === "https:" &&
    !parsed.username &&
    !parsed.password &&
    parsed.origin === PROVIDER_SANDBOX_CHECKOUT_ORIGIN &&
    parsed.pathname === PROVIDER_SANDBOX_CHECKOUT_PATH &&
    paymentId !== null &&
    SAFE_PAYMENT_ID.test(paymentId)
  ) {
    return `${parsed.pathname}${parsed.search}`;
  }

  return checkoutUrl;
}

export type CreateProviderSubscriptionCheckoutInput = {
  planId?: string;
};

export type CreateProviderSubscriptionCheckoutResult = {
  paymentId: string;
  checkoutId: string;
  checkoutUrl: string;
  planId?: string;
  planName?: string;
  amountInCentavos: number;
  usingIntro: boolean;
  alreadyPremium: boolean;
  isPlanSwitch?: boolean;
  billingPeriodDays: number;
};

export type CompleteProviderSubscriptionSandboxCheckoutInput = {
  paymentId: string;
  outcome: "paid" | "failed";
};

export type CompleteProviderSubscriptionSandboxCheckoutResult = {
  paymentId: string;
  outcome: "paid" | "failed";
  applied: boolean;
  duplicate: boolean;
  tier: "basic" | "premium";
};

function mapCallableError(error: unknown): Error {
  if (error instanceof WebAuthenticationError) return error;
  if (error instanceof FirebaseError) {
    if (
      error.code === "functions/unauthenticated" ||
      error.code === "functions/permission-denied"
    ) {
      return new WebAuthenticationError(
        "Please sign in again to continue.",
        "session_expired",
      );
    }
    return new Error(error.message || "Subscription checkout failed.");
  }
  if (error instanceof Error) return error;
  return new Error("Subscription checkout failed.");
}

export async function createProviderSubscriptionCheckout(
  input?: CreateProviderSubscriptionCheckoutInput,
): Promise<CreateProviderSubscriptionCheckoutResult> {
  try {
    await auth.authStateReady();
    if (!auth.currentUser) {
      throw new WebAuthenticationError(
        "Please sign in again to continue.",
        "session_expired",
      );
    }

    initializeBrowserAppCheck();
    const callable = httpsCallable<
      {planId?: string},
      CreateProviderSubscriptionCheckoutResult
    >(functions, CREATE_CHECKOUT_FUNCTION, {timeout: 30_000});

    const payload =
      input?.planId && input.planId.trim().length > 0
        ? {planId: input.planId.trim()}
        : {};
    const response = await callable(payload);
    const data = response.data;
    if (
      !data ||
      typeof data !== "object" ||
      !SAFE_PAYMENT_ID.test(data.paymentId) ||
      typeof data.checkoutUrl !== "string" ||
      !data.checkoutUrl.startsWith("https://") ||
      typeof data.amountInCentavos !== "number" ||
      !Number.isSafeInteger(data.amountInCentavos) ||
      data.amountInCentavos <= 0
    ) {
      throw new Error("The subscription checkout response was invalid.");
    }
    return data;
  } catch (error: unknown) {
    throw mapCallableError(error);
  }
}

export async function completeProviderSubscriptionSandboxCheckout(
  input: CompleteProviderSubscriptionSandboxCheckoutInput,
): Promise<CompleteProviderSubscriptionSandboxCheckoutResult> {
  try {
    await auth.authStateReady();
    if (!auth.currentUser) {
      throw new WebAuthenticationError(
        "Please sign in again to continue.",
        "session_expired",
      );
    }

    if (!SAFE_PAYMENT_ID.test(input.paymentId)) {
      throw new Error("The subscription checkout is invalid.");
    }
    if (input.outcome !== "paid" && input.outcome !== "failed") {
      throw new Error("The subscription checkout is invalid.");
    }

    initializeBrowserAppCheck();
    const callable = httpsCallable<
      CompleteProviderSubscriptionSandboxCheckoutInput,
      CompleteProviderSubscriptionSandboxCheckoutResult
    >(functions, COMPLETE_SANDBOX_FUNCTION, {timeout: 30_000});

    const response = await callable({
      paymentId: input.paymentId,
      outcome: input.outcome,
    });
    const data = response.data;
    if (
      !data ||
      typeof data !== "object" ||
      data.paymentId !== input.paymentId ||
      (data.outcome !== "paid" && data.outcome !== "failed") ||
      (data.tier !== "basic" && data.tier !== "premium")
    ) {
      throw new Error("The subscription checkout response was invalid.");
    }
    return data;
  } catch (error: unknown) {
    throw mapCallableError(error);
  }
}
