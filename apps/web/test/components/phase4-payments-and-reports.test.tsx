import {describe, expect, it} from "vitest";

import {providerPaymentPresentation} from "@/components/customer/bookings/customer-booking-confirmation";
import {
  buildPrintableReportSpec,
  type BookingsReportPayload,
} from "@/lib/admin/reports/admin-report-modules-types";
import type {CustomerBookingProviderRequest} from "@/lib/customer/bookings/customer-booking-types";
import {normalizeProviderPaymentRecord} from "@/lib/provider/payments/provider-payment-normalization";
import type {ProviderPaymentsReportPayload} from "@/lib/provider/reports/provider-payments-report-types";
import {buildProviderPaymentsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import {
  buildProviderPaymentsSpreadsheetSpec,
  createProviderReportCsv,
} from "@/lib/provider/reports/provider-report-spreadsheet";

function baseBookingRequest(
  overrides: Partial<CustomerBookingProviderRequest> = {},
): CustomerBookingProviderRequest {
  return {
    id: "req_1",
    providerRequestId: "req_1",
    mainEventId: "evt_1",
    providerId: "prov_1",
    providerName: "Casa Fiesta",
    type: "catering",
    packageId: "pkg_1",
    packageName: "Fiesta Package",
    services: [],
    amount: 10020,
    downPaymentAmount: 5020,
    downPaymentPercentage: 50,
    remainingBalance: 5000,
    status: "confirmed",
    paymentStatus: "paid",
    paymentId: "pay_1",
    settlementStatus: "deposit_settled",
    grossSettledAmountInCentavos: 502000,
    outstandingAmountInCentavos: 500000,
    remainingBalanceStatus: "not_due",
    remainingBalanceDueAt: null,
    remainingBalanceGraceEndsAt: null,
    rejectionReason: null,
    cancellationReason: null,
    requestedAt: null,
    respondedAt: null,
    acceptedAt: null,
    rejectedAt: null,
    replacementStatus: null,
    confirmedAt: null,
    paidAt: "2026-12-10T02:00:00.000Z",
    refundedAt: null,
    completedAt: null,
    cancelledAt: null,
    expiresAt: null,
    checkoutOptions: [],
    reviewStatus: "unavailable",
    ...overrides,
  };
}

describe("Phase 4 — Findings 10, 11 & 12 (Payments, Exports & Report Reliability)", () => {
  it("Finding 10: distinguishes partially_paid, fully_settled, and partially_refunded payment states", () => {
    const partial = providerPaymentPresentation(
      baseBookingRequest({
        paymentStatus: "partially_paid",
        settlementStatus: "deposit_settled",
      }),
    );
    expect(partial.label).toBe("Deposit paid");
    expect(partial.status).toBe("partially_paid");
    expect(partial.description).toBe("Your initial payment is confirmed.");

    const full = providerPaymentPresentation(
      baseBookingRequest({
        paymentStatus: "paid",
        settlementStatus: "fully_settled",
      }),
    );
    expect(full.label).toBe("Full payment confirmed");
    expect(full.status).toBe("paid");
    expect(full.description).toBe("Your full payment is confirmed.");

    const partRefund = providerPaymentPresentation(
      baseBookingRequest({
        paymentStatus: "partially_refunded",
        refundedAt: "2026-12-11T05:00:00.000Z",
      }),
    );
    expect(partRefund.label).toBe("Partially refunded");
    expect(partRefund.status).toBe("partially_refunded");
    expect(partRefund.showPaidAt).toBe(true);
    expect(partRefund.showRefundedAt).toBe(true);
  });

  it("Finding 10: falls back to lastRefundCompletedAt for partial refund timestamps on provider payment normalization", () => {
    const normalized = normalizeProviderPaymentRecord({
      payment: {
        id: "pay_partial_001",
        data: {
          paymentId: "pay_partial_001",
          providerId: "prov_1",
          providerRequestId: "req_1",
          mainEventId: "evt_1",
          customerId: "cust_1",
          amountInCentavos: 500000,
          currency: "PHP",
          paymentType: "provider_down_payment",
          status: "partially_refunded",
          refundStatus: "completed",
          createdAt: "2026-12-10T01:00:00.000Z",
          paidAt: "2026-12-10T01:05:00.000Z",
          refundedAt: null,
          lastRefundCompletedAt: "2026-12-12T04:30:00.000Z",
        },
      },
      providerRequest: {
        id: "req_1",
        data: {
          providerId: "prov_1",
          mainEventId: "evt_1",
          customerId: "cust_1",
          status: "confirmed",
          eventType: "wedding",
          eventDate: "2026-12-28T08:00:00.000Z",
          packageName: "Fiesta Package",
          customerFirstName: "Ana",
          customerLastName: "Reyes",
        },
      },
      mainEvent: {
        id: "evt_1",
        data: {
          customerId: "cust_1",
          status: "confirmed",
          eventType: "wedding",
          eventDate: "2026-12-28T08:00:00.000Z",
        },
      },
      trustedProviderId: "prov_1",
    });

    expect(normalized).not.toBeNull();
    expect(normalized?.payment.refundedAt).toBe("2026-12-12T04:30:00.000Z");
  });

  it("Finding 10 & 11: Provider CSV/Excel Total row uses settled-only grossCustomerPaidInCentavos and PDF includes Payment Ref", () => {
    const payload: ProviderPaymentsReportPayload = {
      generatedAt: "2026-12-20T08:00:00.000Z",
      periodLabel: "All time",
      filters: {datePreset: "all_time", startDate: null, endDate: null, status: "all"},
      availableStatuses: ["paid", "failed"],
      summary: {
        paymentCount: 2,
        // Only the paid ₱5,000 row counts — the failed ₱8,000 row MUST NOT inflate totals!
        grossCustomerPaidInCentavos: 500000,
        providerEarnedInCentavos: 499000,
        providerReversedInCentavos: 0,
        providerNetInCentavos: 499000,
        refundAwaitingConfirmation: 0,
      },
      rows: [
        {
          paymentId: "pay_settled_001",
          providerRequestId: "req_1",
          mainEventId: "evt_1",
          customerDisplayName: "Ana Reyes",
          eventType: "wedding",
          eventDate: "2026-12-28T08:00:00.000Z",
          eventTime: "10:00",
          serviceSummary: "Fiesta Buffet",
          amount: 5000,
          amountInCentavos: 500000,
          formattedAmount: "₱5,000.00",
          commissionAmountInCentavos: 1000,
          formattedCommissionAmount: "₱10.00",
          providerNetAmountInCentavos: 499000,
          formattedProviderNetAmount: "₱4,990.00",
          currency: "PHP",
          paymentType: "provider_down_payment",
          paymentChoice: "minimum",
          status: "paid",
          refundStatus: null,
          createdAt: "2026-12-10T01:00:00.000Z",
          updatedAt: "2026-12-10T01:05:00.000Z",
          paidAt: "2026-12-10T01:05:00.000Z",
          failedAt: null,
          expiredAt: null,
          refundedAt: null,
          activityDate: "2026-12-10T01:05:00.000Z",
          providerEarnedInCentavos: 499000,
          providerReversedInCentavos: 0,
          providerNetAfterReversalsInCentavos: 499000,
        },
        {
          paymentId: "pay_failed_002",
          providerRequestId: "req_2",
          mainEventId: "evt_2",
          customerDisplayName: "Ben Cruz",
          eventType: "birthday",
          eventDate: "2026-12-29T08:00:00.000Z",
          eventTime: "14:00",
          serviceSummary: "Birthday Feast",
          amount: 8000,
          amountInCentavos: 800000,
          formattedAmount: "₱8,000.00",
          commissionAmountInCentavos: 0,
          formattedCommissionAmount: "₱0.00",
          providerNetAmountInCentavos: 0,
          formattedProviderNetAmount: "₱0.00",
          currency: "PHP",
          paymentType: "provider_down_payment",
          paymentChoice: "minimum",
          status: "failed",
          refundStatus: null,
          createdAt: "2026-12-11T01:00:00.000Z",
          updatedAt: "2026-12-11T01:05:00.000Z",
          paidAt: null,
          failedAt: "2026-12-11T01:05:00.000Z",
          expiredAt: null,
          refundedAt: null,
          activityDate: "2026-12-11T01:05:00.000Z",
          providerEarnedInCentavos: 0,
          providerReversedInCentavos: 0,
          providerNetAfterReversalsInCentavos: 0,
        },
      ],
      skippedMalformedCount: 0,
    };

    const spreadsheetSpec = buildProviderPaymentsSpreadsheetSpec(payload);
    const csv = createProviderReportCsv(spreadsheetSpec).content;
    const totalLine = csv
      .split(/\r?\n/u)
      .find((line) => /^"?Total"?,/u.test(line));
    expect(totalLine).toBeDefined();
    expect(totalLine).toContain("5000.00");
    expect(totalLine).not.toContain("13000.00");

    const pdfSpec = buildProviderPaymentsReportSpec(payload);
    expect(pdfSpec.columns.some((col) => col.key === "paymentId" && col.header === "Payment Ref")).toBe(true);
    expect(pdfSpec.rows[0]?.paymentId).toBe("pay_settled_001");
  });

  it("Finding 11: Admin Bookings PDF/Print summary strip includes Total paid and Total refunded", () => {
    const bookingsPayload: BookingsReportPayload = {
      module: "bookings",
      generatedAt: "2026-12-20T08:00:00.000Z",
      periodLabel: "Last 30 days",
      filters: {datePreset: "last_30_days", startDate: null, endDate: null, status: "all"},
      availableStatuses: ["confirmed", "cancelled"],
      summary: {
        totalBookings: 2,
        activeBookings: 1,
        completedBookings: 0,
        cancelledBookings: 1,
        expiredBookings: 0,
        rejectedBookings: 0,
      },
      rows: [
        {
          id: "evt_1",
          bookingCode: "BK-001",
          eventDateLabel: "Dec 28, 2026",
          eventTypeLabel: "Wedding",
          customerName: "Ana Reyes",
          providerNames: "Casa Fiesta",
          bookingStatusLabel: "Confirmed",
          paymentStatusLabel: "Paid",
          paidInCentavos: 1_002_000,
          refundedInCentavos: 0,
          paidFormatted: "₱10,020.00",
          refundedFormatted: "₱0.00",
        },
        {
          id: "evt_2",
          bookingCode: "BK-002",
          eventDateLabel: "Dec 29, 2026",
          eventTypeLabel: "Birthday",
          customerName: "Ben Cruz",
          providerNames: "Casa Fiesta",
          bookingStatusLabel: "Cancelled",
          paymentStatusLabel: "Refunded",
          paidInCentavos: 500_000,
          refundedInCentavos: 400_000,
          paidFormatted: "₱5,000.00",
          refundedFormatted: "₱4,000.00",
        },
      ],
    };

    const spec = buildPrintableReportSpec(bookingsPayload);
    expect(spec.summary).toContainEqual({label: "Total paid", value: "₱15,020.00"});
    expect(spec.summary).toContainEqual({label: "Total refunded", value: "₱4,000.00"});
  });
});
