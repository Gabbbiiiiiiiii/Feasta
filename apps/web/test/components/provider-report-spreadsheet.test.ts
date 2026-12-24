import ExcelJS from "exceljs";
import {describe, expect, it} from "vitest";

import type {ProviderCompletedBookingsReportPayload} from "@/lib/provider/reports/provider-completed-bookings-report-types";
import type {ProviderPaymentsReportPayload} from "@/lib/provider/reports/provider-payments-report-types";
import {buildProviderPaymentsReportSpec} from "@/lib/provider/reports/provider-report-specs";
import {
  buildProviderAnalyticsSpreadsheetSpec,
  buildProviderCompletedBookingsSpreadsheetSpec,
  buildProviderPaymentsSpreadsheetSpec,
  createProviderReportCsv,
  createProviderReportExcel,
} from "@/lib/provider/reports/provider-report-spreadsheet";
import type {ProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";

const paymentsFixture: ProviderPaymentsReportPayload = {
  generatedAt: "2026-12-11T08:00:00.000Z",
  periodLabel: "Nov 12, 2026 – Dec 11, 2026",
  filters: {
    datePreset: "last_30_days",
    startDate: null,
    endDate: null,
    status: "all",
  },
  availableStatuses: ["paid", "partially_refunded"],
  summary: {
    paymentCount: 2,
    grossCustomerPaidInCentavos: 1000000,
    providerEarnedInCentavos: 900000,
    providerReversedInCentavos: 150000,
    providerNetInCentavos: 750000,
    refundAwaitingConfirmation: 0,
  },
  rows: [
    {
      paymentId: "pay_provider_full_ref_0001",
      providerRequestId: "req_1",
      mainEventId: "evt_1",
      customerDisplayName: '=HYPERLINK("http://evil") Maria Santos',
      eventType: "wedding",
      eventDate: "2026-11-20T09:00:00.000Z",
      eventTime: "10:00",
      serviceSummary: "Grand Wedding Buffet",
      amount: 8000,
      amountInCentavos: 800000,
      formattedAmount: "₱8,000.00",
      commissionAmountInCentavos: 80000,
      formattedCommissionAmount: "₱800.00",
      providerNetAmountInCentavos: 720000,
      formattedProviderNetAmount: "₱7,200.00",
      currency: "PHP",
      paymentType: "provider_down_payment",
      paymentChoice: "minimum",
      status: "paid",
      refundStatus: null,
      createdAt: "2026-11-01T08:00:00.000Z",
      updatedAt: "2026-11-01T08:05:00.000Z",
      paidAt: "2026-11-01T08:05:00.000Z",
      failedAt: null,
      expiredAt: null,
      refundedAt: null,
      activityDate: "2026-11-01T08:05:00.000Z",
      providerEarnedInCentavos: 720000,
      providerReversedInCentavos: 0,
      providerNetAfterReversalsInCentavos: 720000,
    },
    {
      paymentId: "pay_provider_partial_ref_0002",
      providerRequestId: "req_2",
      mainEventId: "evt_2",
      customerDisplayName: "Juan Dela Cruz",
      eventType: "birthday",
      eventDate: "2026-11-25T09:00:00.000Z",
      eventTime: "14:00",
      serviceSummary: "Birthday Feast",
      amount: 2000,
      amountInCentavos: 200000,
      formattedAmount: "₱2,000.00",
      commissionAmountInCentavos: 20000,
      formattedCommissionAmount: "₱200.00",
      providerNetAmountInCentavos: 180000,
      formattedProviderNetAmount: "₱1,800.00",
      currency: "PHP",
      paymentType: "provider_balance",
      paymentChoice: "full",
      status: "partially_refunded",
      refundStatus: "completed",
      createdAt: "2026-11-05T08:00:00.000Z",
      updatedAt: "2026-11-06T08:00:00.000Z",
      paidAt: "2026-11-05T08:05:00.000Z",
      failedAt: null,
      expiredAt: null,
      refundedAt: "2026-11-06T08:00:00.000Z",
      activityDate: "2026-11-06T08:00:00.000Z",
      providerEarnedInCentavos: 180000,
      providerReversedInCentavos: 150000,
      providerNetAfterReversalsInCentavos: 30000,
    },
  ],
  skippedMalformedCount: 0,
};

const completedFixture: ProviderCompletedBookingsReportPayload = {
  generatedAt: "2026-12-11T08:00:00.000Z",
  periodLabel: "Nov 12, 2026 – Dec 11, 2026",
  filters: {
    datePreset: "last_30_days",
    startDate: null,
    endDate: null,
  },
  summary: {
    completedCount: 1,
    totalGuests: 120,
    totalNetPesos: 85000,
  },
  rows: [
    {
      providerRequestId: "req_completed_1",
      mainEventId: "evt_1",
      customerDisplayName: "Maria Santos",
      eventType: "wedding",
      packageName: "Grand Wedding Buffet",
      serviceSummary: "Grand Wedding Buffet",
      eventDate: "2026-11-20T09:00:00.000Z",
      eventTime: "10:00",
      guestCount: 120,
      providerNetAmount: 85000,
      completedAt: "2026-11-20T15:00:00.000Z",
      createdAt: "2026-10-01T00:00:00.000Z",
    },
  ],
  skippedMalformedCount: 0,
};

const analyticsFixture: ProviderSubscriptionAnalytics = {
  available: true,
  level: "detailed",
  periodLabel: "Oct 2026 – Nov 2026",
  filters: {datePreset: "this_year", startDate: null, endDate: null},
  requestCount: 45,
  acceptedCount: 32,
  paidOrCompletedCount: 20,
  completedCount: 11,
  conversionRate: 44.4,
  totalEarningsInCentavos: 1250000,
  topPackages: [
    {name: "Busog Na Set", requestCount: 12, paidCount: 8},
    {name: "Filipino Birthday Feast", requestCount: 7, paidCount: 5},
  ],
  earningsTrend: [
    {month: "2026-10", amountInCentavos: 450000},
    {month: "2026-11", amountInCentavos: 800000},
  ],
  bookingsTrend: [
    {month: "2026-10", requestCount: 20, paidCount: 9, completedCount: 5},
    {month: "2026-11", requestCount: 25, paidCount: 11, completedCount: 6},
  ],
};

describe("Provider report Excel (.xlsx) and CSV (.csv) spreadsheet exports", () => {
  it("exports real numeric PHP cells, full payment IDs, totals row, formula neutralization, and archive metadata to Excel", async () => {
    const archiveMeta = {
      archiveId: "parc_2026_q4_01",
      title: "Q4 2026 Payments Closeout",
      archivedAt: "2026-12-11T08:15:00.000Z",
      archivedByEmail: "owner@emerald.ph",
      retainUntilDateKey: "2029-12-11",
      retainUntilLabel: "Dec 11, 2029",
      retentionStatusLabel: "Protected",
      notes: "Quarterly bookkeeping snapshot",
    };

    const spec = buildProviderPaymentsSpreadsheetSpec(
      paymentsFixture,
      archiveMeta,
    );
    const exported = await createProviderReportExcel(spec);

    expect(exported.fileName).toBe(
      "feasta-provider-payments-report-archive-parc_202-2026-12-11.xlsx",
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported.bytes.buffer as ArrayBuffer);
    const sheet = workbook.getWorksheet("Payments Report");
    expect(sheet).toBeDefined();

    const textValues: string[] = [];
    sheet?.eachRow((row) => {
      row.eachCell((cell) => {
        if (typeof cell.value === "string") textValues.push(cell.value);
      });
    });

    expect(textValues).toContain("parc_2026_q4_01");
    expect(textValues).toContain("Dec 11, 2029");
    expect(textValues).toContain("pay_provider_full_ref_0001");
    expect(textValues).toContain(`'=HYPERLINK("http://evil") Maria Santos`);

    let foundFirstRow = false;
    let foundTotalRow = false;
    sheet?.eachRow((row) => {
      if (row.getCell(2).value === "pay_provider_full_ref_0001") {
        expect(row.getCell(7).value).toBe(8000);
        expect(row.getCell(8).value).toBe(7200);
        expect(row.getCell(9).value).toBe(0);
        expect(row.getCell(10).value).toBe(7200);
        expect(row.getCell(10).numFmt).toBe('"₱"#,##0.00');
        foundFirstRow = true;
      }
      if (row.getCell(1).value === "Total") {
        expect(row.getCell(7).value).toBe(10000);
        expect(row.getCell(8).value).toBe(9000);
        expect(row.getCell(9).value).toBe(1500);
        expect(row.getCell(10).value).toBe(7500);
        foundTotalRow = true;
      }
    });
    expect(foundFirstRow).toBe(true);
    expect(foundTotalRow).toBe(true);
  });

  it("exports UTF-8 BOM CSV with clean decimals, formula neutralization, and archive retention metadata", () => {
    const archiveMeta = {
      archiveId: "parc_2026_q4_01",
      title: "Q4 2026 Payments Closeout",
      archivedAt: "2026-12-11T08:15:00.000Z",
      archivedByEmail: "owner@emerald.ph",
      retainUntilDateKey: "2029-12-11",
      retainUntilLabel: "Dec 11, 2029",
      retentionStatusLabel: "Protected",
    };

    const spec = buildProviderPaymentsSpreadsheetSpec(
      paymentsFixture,
      archiveMeta,
    );
    const exported = createProviderReportCsv(spec);

    expect(exported.fileName).toBe(
      "feasta-provider-payments-report-archive-parc_202-2026-12-11.csv",
    );
    expect(exported.content.startsWith("\uFEFF")).toBe(true);
    expect(exported.content).toContain('"Retain until","Dec 11, 2029"');
    expect(exported.content).toContain('"Net Earnings (PHP)"');
    expect(exported.content).toContain('"pay_provider_full_ref_0001"');
    expect(exported.content).toContain('"8000.00","7200.00","0.00","7200.00"');
    expect(exported.content).toContain(
      '"Total","","","","","","10000.00","9000.00","1500.00","7500.00",""',
    );
    expect(exported.content).toContain(
      `"'=HYPERLINK(""http://evil"") Maria Santos"`,
    );

    const pdfSpec = buildProviderPaymentsReportSpec(
      paymentsFixture,
      archiveMeta,
    );
    expect(pdfSpec.title).toBe("Provider Payments Report (Archived Snapshot)");
    expect(pdfSpec.fileSlug).toBe(
      "feasta-provider-payments-report-archive-parc_202",
    );
    expect(pdfSpec.footerLabel).toContain("parc_2026_q4_01");
    expect(pdfSpec.footerLabel).toContain("Dec 11, 2029");
  });

  it("generates valid Excel and CSV outputs for Completed Bookings and multi-section Analytics", async () => {
    const completedSpec =
      buildProviderCompletedBookingsSpreadsheetSpec(completedFixture);
    const completedCsv = createProviderReportCsv(completedSpec);
    expect(completedCsv.fileName).toBe(
      "feasta-provider-completed-bookings-report-2026-12-11.csv",
    );
    expect(completedCsv.content).toContain('"Booking Value (PHP)"');
    expect(completedCsv.content).toContain('"120","85000.00"');

    const completedExcel = await createProviderReportExcel(completedSpec);
    expect(completedExcel.bytes.byteLength).toBeGreaterThan(1000);
    expect(completedExcel.fileName).toBe(
      "feasta-provider-completed-bookings-report-2026-12-11.xlsx",
    );

    const analyticsSpec = buildProviderAnalyticsSpreadsheetSpec({
      analytics: analyticsFixture,
      generatedAt: "2026-12-11T08:00:00.000Z",
    });
    const analyticsCsv = createProviderReportCsv(analyticsSpec);
    expect(analyticsCsv.fileName).toBe(
      "feasta-provider-analytics-report-2026-12-11.csv",
    );
    expect(analyticsCsv.content).toContain('"TOP PACKAGES"');
    expect(analyticsCsv.content).toContain('"Busog Na Set","12","8","66.7"');

    const analyticsExcel = await createProviderReportExcel(analyticsSpec);
    expect(analyticsExcel.bytes.byteLength).toBeGreaterThan(1000);
    expect(analyticsExcel.fileName).toBe(
      "feasta-provider-analytics-report-2026-12-11.xlsx",
    );
  });
});
