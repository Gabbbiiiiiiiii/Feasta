import type {
  ProviderPayment,
  ProviderPaymentFilter,
  ProviderPaymentStatus,
} from "@/lib/provider/payments/provider-payment-types";

import {
  DEFAULT_PROVIDER_REPORT_DATE_FILTER,
  type ProviderReportDateFilter,
} from "./provider-report-dates";

export type ProviderPaymentsReportFilters = ProviderReportDateFilter & {
  status: ProviderPaymentFilter;
};

export const DEFAULT_PROVIDER_PAYMENTS_REPORT_FILTERS: ProviderPaymentsReportFilters =
  {
    ...DEFAULT_PROVIDER_REPORT_DATE_FILTER,
    status: "all",
  };

export type ProviderPaymentsReportRow = ProviderPayment & {
  activityDate: string;
  providerEarnedInCentavos: number;
  providerReversedInCentavos: number;
  providerNetAfterReversalsInCentavos: number;
};

export type ProviderPaymentsReportSummary = {
  paymentCount: number;
  grossCustomerPaidInCentavos: number;
  providerEarnedInCentavos: number;
  providerReversedInCentavos: number;
  providerNetInCentavos: number;
  refundAwaitingConfirmation: number;
};

export type ProviderPaymentsReportPayload = {
  generatedAt: string;
  periodLabel: string;
  filters: ProviderPaymentsReportFilters;
  availableStatuses: ProviderPaymentStatus[];
  summary: ProviderPaymentsReportSummary;
  rows: ProviderPaymentsReportRow[];
  skippedMalformedCount: number;
  unmatchedEarningsCount?: number;
  unmatchedEarningsNetInCentavos?: number;
};
