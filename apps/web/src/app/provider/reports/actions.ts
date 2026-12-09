"use server";

import type {ProviderPaymentDetail} from "@/lib/provider/payments/provider-payment-types";
import {getProviderCompletedBookingsReport} from "@/lib/provider/reports/provider-completed-bookings-report-service";
import type {
  ProviderCompletedBookingsReportFilters,
  ProviderCompletedBookingsReportPayload,
} from "@/lib/provider/reports/provider-completed-bookings-report-types";
import {
  getProviderPaymentReportDetail,
  getProviderPaymentsReport,
} from "@/lib/provider/reports/provider-payments-report-service";
import type {
  ProviderPaymentsReportFilters,
  ProviderPaymentsReportPayload,
} from "@/lib/provider/reports/provider-payments-report-types";
import type {ProviderReportDateFilter} from "@/lib/provider/reports/provider-report-dates";
import {
  getProviderSubscriptionAnalytics,
  type ProviderSubscriptionAnalytics,
} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import {getProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

export async function loadProviderPaymentsReportAction(
  filters: Partial<ProviderPaymentsReportFilters> = {},
): Promise<ProviderPaymentsReportPayload> {
  return getProviderPaymentsReport(filters);
}

export async function loadProviderPaymentReportDetailAction(
  paymentId: string,
): Promise<ProviderPaymentDetail> {
  return getProviderPaymentReportDetail(paymentId);
}

export async function loadProviderCompletedBookingsReportAction(
  filters: Partial<ProviderCompletedBookingsReportFilters> = {},
): Promise<ProviderCompletedBookingsReportPayload> {
  return getProviderCompletedBookingsReport(filters);
}

export async function loadProviderAnalyticsReportAction(
  filters: Partial<ProviderReportDateFilter> = {},
): Promise<ProviderSubscriptionAnalytics> {
  const workspace = await getProviderSubscriptionWorkspace();
  return getProviderSubscriptionAnalytics(workspace, filters);
}
