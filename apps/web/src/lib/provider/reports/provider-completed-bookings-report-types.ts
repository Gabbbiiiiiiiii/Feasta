import {
  DEFAULT_PROVIDER_REPORT_DATE_FILTER,
  type ProviderReportDateFilter,
} from "./provider-report-dates";

export type ProviderCompletedBookingsReportFilters = ProviderReportDateFilter;

export const DEFAULT_PROVIDER_COMPLETED_BOOKINGS_FILTERS: ProviderCompletedBookingsReportFilters =
  {
    ...DEFAULT_PROVIDER_REPORT_DATE_FILTER,
  };

export type ProviderCompletedBookingsReportRow = {
  providerRequestId: string;
  mainEventId: string;
  customerDisplayName: string;
  eventType: string;
  packageName: string | null;
  serviceSummary: string;
  eventDate: string;
  eventTime: string | null;
  eventEndTime?: string | null;
  guestCount: number;
  providerNetAmount: number;
  completedAt: string | null;
  createdAt: string;
};

export type ProviderCompletedBookingsReportSummary = {
  completedCount: number;
  totalGuests: number;
  totalNetPesos: number;
};

export type ProviderCompletedBookingsReportPayload = {
  generatedAt: string;
  periodLabel: string;
  filters: ProviderCompletedBookingsReportFilters;
  summary: ProviderCompletedBookingsReportSummary;
  rows: ProviderCompletedBookingsReportRow[];
  skippedMalformedCount: number;
};
