"use server";

import {
  getAdminFinanceAttentionQueue,
  getAdminPaymentDetails,
  getAdminPaymentPage,
  getAdminProviderPayoutBoard,
} from "@/lib/admin/payments/admin-payment-service";
import type {
  AdminFinanceAttentionQueue,
  AdminPaymentDetailsResult,
  AdminPaymentFilters,
  AdminPaymentPage,
  AdminProviderPayoutBoard,
} from "@/lib/admin/payments/admin-payment-types";
import {
  getAdminSubscriberDetails,
  getAdminSubscriptionsBoard,
  grantComplimentaryPremiumDays,
  reconcileUncreditedSubscriptionPayments,
  revokeProviderPremiumSubscription,
} from "@/lib/admin/subscriptions/admin-subscription-service";
import type {
  AdminReconcileSubscriptionsResult,
  AdminSubscriberDetails,
  AdminSubscriptionOverrideResult,
  AdminSubscriptionsBoard,
  GrantComplimentaryPremiumInput,
  RevokePremiumSubscriptionInput,
} from "@/lib/admin/subscriptions/admin-subscription-types";

export async function loadAdminPaymentsAction(
  filters: AdminPaymentFilters,
): Promise<AdminPaymentPage> {
  return getAdminPaymentPage(filters);
}

export async function loadAdminFinanceAttentionQueueAction(): Promise<
  AdminFinanceAttentionQueue
> {
  return getAdminFinanceAttentionQueue();
}

export async function loadAdminProviderPayoutBoardAction(): Promise<
  AdminProviderPayoutBoard
> {
  return getAdminProviderPayoutBoard();
}

export async function loadAdminPaymentDetailsAction(
  paymentId: string,
): Promise<AdminPaymentDetailsResult> {
  return getAdminPaymentDetails(paymentId);
}

export async function loadAdminSubscriptionsBoardAction(): Promise<AdminSubscriptionsBoard> {
  return getAdminSubscriptionsBoard();
}

export async function loadAdminSubscriberDetailsAction(
  providerId: string,
): Promise<AdminSubscriberDetails> {
  return getAdminSubscriberDetails(providerId);
}

export async function grantAdminComplimentaryPremiumAction(
  input: GrantComplimentaryPremiumInput,
): Promise<AdminSubscriptionOverrideResult> {
  return grantComplimentaryPremiumDays(input);
}

export async function revokeAdminPremiumSubscriptionAction(
  input: RevokePremiumSubscriptionInput,
): Promise<AdminSubscriptionOverrideResult> {
  return revokeProviderPremiumSubscription(input);
}

export async function reconcileUncreditedSubscriptionPaymentsAction(): Promise<AdminReconcileSubscriptionsResult> {
  return reconcileUncreditedSubscriptionPayments();
}