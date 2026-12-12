"use server";

import {
  getAdminBookingDetails,
} from "@/lib/admin/bookings/admin-booking-service";
import type {
  AdminBookingDetailsResult,
} from "@/lib/admin/bookings/admin-booking-types";
import {
  getAdminPaymentDetails,
} from "@/lib/admin/payments/admin-payment-service";
import type {
  AdminPaymentDetailsResult,
} from "@/lib/admin/payments/admin-payment-types";
import {
  getAdminReportModule,
} from "@/lib/admin/reports/admin-report-modules-service";
import type {
  AdminReportModulePayload,
  AdminReportModuleRequest,
} from "@/lib/admin/reports/admin-report-modules-types";
import {
  createAdminReportArchive,
  deleteAdminReportArchive,
  getAdminReportArchiveDetail,
  listAdminReportArchives,
} from "@/lib/admin/reports/admin-report-archive-service";
import type {
  AdminReportArchiveDetail,
  AdminReportArchiveListFilters,
  AdminReportArchiveListItem,
  AdminReportArchiveListPayload,
  CreateAdminReportArchiveInput,
  DeleteAdminReportArchiveResult,
} from "@/lib/admin/reports/admin-report-archive-types";
import {
  getAdminReport,
} from "@/lib/admin/reports/admin-report-service";
import type {
  AdminReportFilters,
  AdminReportResult,
} from "@/lib/admin/reports/admin-report-types";

export async function loadAdminReportModuleAction(
  request: AdminReportModuleRequest,
): Promise<AdminReportModulePayload> {
  return getAdminReportModule(request);
}

export async function loadAdminReportArchivesAction(
  filters: Partial<AdminReportArchiveListFilters> = {},
): Promise<AdminReportArchiveListPayload> {
  return listAdminReportArchives(filters);
}

export async function createAdminReportArchiveAction(
  input: CreateAdminReportArchiveInput,
): Promise<AdminReportArchiveListItem> {
  return createAdminReportArchive(input);
}

export async function loadAdminReportArchiveDetailAction(
  archiveId: string,
): Promise<AdminReportArchiveDetail> {
  return getAdminReportArchiveDetail(archiveId);
}

export async function deleteAdminReportArchiveAction(
  archiveId: string,
): Promise<DeleteAdminReportArchiveResult> {
  return deleteAdminReportArchive(archiveId);
}

export async function loadAdminReportAction(
  filters: AdminReportFilters,
): Promise<AdminReportResult> {
  return getAdminReport(filters);
}

export async function loadAdminReportPaymentDetailsAction(
  paymentId: string,
): Promise<AdminPaymentDetailsResult> {
  return getAdminPaymentDetails(paymentId);
}

export async function loadAdminReportBookingDetailsAction(
  bookingId: string,
): Promise<AdminBookingDetailsResult> {
  return getAdminBookingDetails(bookingId);
}
