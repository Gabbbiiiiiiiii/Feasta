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
import {
  createProviderReportArchive,
  deleteProviderReportArchive,
  getProviderReportArchiveDetail,
  listProviderReportArchives,
} from "@/lib/provider/reports/provider-report-archive-service";
import type {
  CreateProviderReportArchiveInput,
  DeleteProviderReportArchiveResult,
  ProviderReportArchiveDetail,
  ProviderReportArchiveListFilters,
  ProviderReportArchiveListItem,
  ProviderReportArchiveListPayload,
} from "@/lib/provider/reports/provider-report-archive-types";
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

export async function loadProviderReportArchivesAction(
  filters: Partial<ProviderReportArchiveListFilters> = {},
): Promise<ProviderReportArchiveListPayload> {
  return listProviderReportArchives(filters);
}

export async function createProviderReportArchiveAction(
  input: CreateProviderReportArchiveInput,
): Promise<ProviderReportArchiveListItem> {
  return createProviderReportArchive(input);
}

export async function loadProviderReportArchiveDetailAction(
  archiveId: string,
): Promise<ProviderReportArchiveDetail> {
  return getProviderReportArchiveDetail(archiveId);
}

export async function deleteProviderReportArchiveAction(
  archiveId: string,
): Promise<DeleteProviderReportArchiveResult> {
  return deleteProviderReportArchive(archiveId);
}
