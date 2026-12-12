import ExcelJS from "exceljs";
import {describe, expect, it} from "vitest";

import {
  DEFAULT_BOOKINGS_REPORT_FILTERS,
  DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
  DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
  DEFAULT_SERVICE_FEES_FILTERS,
  DEFAULT_TOTAL_REVENUE_FILTERS,
  DEFAULT_USERS_DIRECTORY_FILTERS,
  type AdminReportModulePayload,
  type TotalRevenueReportPayload,
} from "@/lib/admin/reports/admin-report-modules-types";
import {
  createSubModuleReportCsv,
  createSubModuleReportExcel,
  escapeSpreadsheetCsvCell,
  safeExcelText,
} from "@/lib/admin/reports/admin-report-spreadsheet";

const totalRevenueFixture: TotalRevenueReportPayload = {
  module: "total_revenue",
  generatedAt: "2026-12-11T08:00:00.000Z",
  periodLabel: "Nov 12, 2026 – Dec 11, 2026",
  filters: DEFAULT_TOTAL_REVENUE_FILTERS,
  summary: {
    recordCount: 2,
    serviceFeeRecordCount: 1,
    subscriptionRecordCount: 1,
    netServiceFeesInCentavos: 13050,
    netServiceFeesFormatted: "₱130.50",
    subscriptionRevenueInCentavos: 99900,
    subscriptionRevenueFormatted: "₱999.00",
    totalRevenueInCentavos: 112950,
    totalRevenueFormatted: "₱1,129.50",
  },
  rows: [
    {
      id: "service_fee:pay_verylongreference_0123456789abcdef",
      recordId: "pay_verylongreference_0123456789abcdef",
      source: "service_fees",
      sourceLabel: "Service fee",
      dateLabel: "Dec 10, 2026",
      reference: "pay_verylongreference_0123456789abcdef",
      partyLabel: "=HYPERLINK(\"http://evil\") Catering · Maria Santos",
      detailLabel: "BK-1001 · Full payment",
      grossInCentavos: 15050,
      refundedInCentavos: 2000,
      netRevenueInCentavos: 13050,
      grossFormatted: "₱150.50",
      refundedFormatted: "₱20.00",
      netRevenueFormatted: "₱130.50",
      statusLabel: "Partially refunded",
    },
    {
      id: "subscription:sub_pay_9876543210",
      recordId: "sub_pay_9876543210",
      source: "subscriptions",
      sourceLabel: "Subscription",
      dateLabel: "Dec 9, 2026, 2:00 PM",
      reference: "sub_pay_9876543210",
      partyLabel: "Emerald Catering",
      detailLabel: "Regular rate · GCash",
      grossInCentavos: 99900,
      refundedInCentavos: 0,
      netRevenueInCentavos: 99900,
      grossFormatted: "₱999.00",
      refundedFormatted: "₱0.00",
      netRevenueFormatted: "₱999.00",
      statusLabel: "Paid",
    },
  ],
};

const allModuleFixtures: AdminReportModulePayload[] = [
  totalRevenueFixture,
  {
    module: "service_fees",
    generatedAt: "2026-12-11T08:00:00.000Z",
    periodLabel: "Nov 12, 2026 – Dec 11, 2026",
    filters: DEFAULT_SERVICE_FEES_FILTERS,
    availableStatuses: ["paid"],
    summary: {
      recordCount: 1,
      grossFeeEarnedInCentavos: 15000,
      grossFeeEarnedFormatted: "₱150.00",
      feeRefundedInCentavos: 0,
      feeRefundedFormatted: "₱0.00",
      netFeeInCentavos: 15000,
      netFeeFormatted: "₱150.00",
    },
    rows: [
      {
        id: "pay_full_id_1234567890",
        dateLabel: "Dec 10, 2026",
        bookingCode: "BK-1001",
        customerName: "Maria Santos",
        providerName: "Emerald Catering",
        paymentTypeLabel: "Full payment",
        customerPaidInCentavos: 165000,
        feeEarnedInCentavos: 15000,
        feeRefundedInCentavos: 0,
        netFeeInCentavos: 15000,
        customerPaidFormatted: "₱1,650.00",
        feeEarnedFormatted: "₱150.00",
        feeRefundedFormatted: "₱0.00",
        netFeeFormatted: "₱150.00",
        statusLabel: "Paid",
      },
    ],
  },
  {
    module: "subscriptions",
    generatedAt: "2026-12-11T08:00:00.000Z",
    periodLabel: "Nov 12, 2026 – Dec 11, 2026",
    filters: DEFAULT_PROVIDER_SUBSCRIPTIONS_FILTERS,
    availableStatuses: ["paid"],
    summary: {
      paymentCount: 1,
      activePremiumCount: 1,
      subscriptionRevenueInCentavos: 99900,
      subscriptionRevenueFormatted: "₱999.00",
      totalCollectedInCentavos: 99900,
      totalCollectedFormatted: "₱999.00",
    },
    rows: [
      {
        id: "sub_1",
        dateLabel: "Dec 9, 2026",
        reference: "sub_pay_full_reference_001",
        providerId: "prov_1",
        providerName: "Emerald Catering",
        rateLabel: "Regular rate",
        methodLabel: "GCash",
        periodLabel: "Dec 9, 2026 – Jan 8, 2027",
        amountInCentavos: 99900,
        amountFormatted: "₱999.00",
        statusLabel: "Paid",
        walletSyncLabel: "Credited to wallet",
      },
    ],
  },
  {
    module: "bookings",
    generatedAt: "2026-12-11T08:00:00.000Z",
    periodLabel: "Nov 12, 2026 – Dec 11, 2026",
    filters: DEFAULT_BOOKINGS_REPORT_FILTERS,
    availableStatuses: ["completed"],
    summary: {
      totalBookings: 1,
      activeBookings: 0,
      completedBookings: 1,
      cancelledBookings: 0,
      expiredBookings: 0,
      rejectedBookings: 0,
    },
    rows: [
      {
        id: "bk_1",
        bookingCode: "BK-1001",
        eventDateLabel: "Dec 20, 2026",
        eventTypeLabel: "Wedding",
        customerName: "Maria Santos",
        providerNames: "Emerald Catering",
        bookingStatusLabel: "Completed",
        paymentStatusLabel: "Fully paid",
        paidInCentavos: 5000000,
        refundedInCentavos: 0,
        paidFormatted: "₱50,000.00",
        refundedFormatted: "₱0.00",
      },
    ],
  },
  {
    module: "providers",
    generatedAt: "2026-12-11T08:00:00.000Z",
    periodLabel: "Nov 12, 2026 – Dec 11, 2026",
    filters: DEFAULT_PROVIDER_PERFORMANCE_FILTERS,
    availableServiceCategories: [["catering_service", "Catering"]],
    summary: {
      providerCount: 1,
      topByBookingsLabel: "Emerald Catering (10)",
      highestRatedLabel: "Emerald Catering (4.9)",
      totalCompletedEvents: 8,
    },
    rows: [
      {
        id: "prov_1",
        rank: 1,
        providerName: "Emerald Catering",
        serviceCategoryLabel: "Catering",
        totalBookings: 10,
        completedEvents: 8,
        cancelledBookings: 1,
        acceptanceRate: 90,
        acceptanceRateFormatted: "90.0%",
        ratingLabel: "4.9 (12)",
        ratingAverage: 4.9,
        reviewCount: 12,
        grossValueInCentavos: 25000000,
        grossValueFormatted: "₱250,000.00",
      },
    ],
  },
  {
    module: "users",
    generatedAt: "2026-12-11T08:00:00.000Z",
    periodLabel: "All registered accounts",
    filters: DEFAULT_USERS_DIRECTORY_FILTERS,
    availableRoles: ["customer"],
    availableStatuses: ["Active"],
    municipalities: [["ormoc_city", "Ormoc City"]],
    summary: {
      totalUsers: 1,
      customersCount: 1,
      providersCount: 0,
      activeCount: 1,
      inactiveCount: 0,
      blockedCount: 0,
    },
    rows: [
      {
        id: "user_1",
        fullName: "Maria Santos",
        roleLabel: "Customer",
        email: "maria@example.com",
        phone: "09171234567",
        municipality: "Ormoc City",
        bookingsCount: 3,
        dateJoinedLabel: "Jan 15, 2026",
        status: "Active",
      },
    ],
  },
];

describe("Admin report Excel (.xlsx) and CSV (.csv) spreadsheet exports", () => {
  it("exports real numeric cells, full references, totals row, emerald headers, and archive metadata to Excel", async () => {
    const exported = await createSubModuleReportExcel(totalRevenueFixture, {
      archiveId: "arc_2026_q4_01",
      title: "Q4 2026 Total Revenue",
      archivedAt: "2026-12-11T08:15:00.000Z",
      archivedByEmail: "admin@feasta.ph",
      retainUntilDateKey: "2029-12-11",
      retainUntilLabel: "Dec 11, 2029",
      retentionStatusLabel: "Protected",
      notes: "Quarterly accounting closeout",
    });

    expect(exported.fileName).toBe(
      "feasta-total-revenue-report-archive-arc_2026-2026-12-11.xlsx",
    );

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(exported.bytes.buffer as ArrayBuffer);
    const sheet = workbook.getWorksheet("Total Revenue");
    expect(sheet).toBeDefined();

    // Confirm archive metadata appears in workbook
    const textValues: string[] = [];
    sheet?.eachRow((row) => {
      row.eachCell((cell) => {
        if (typeof cell.value === "string") textValues.push(cell.value);
      });
    });
    expect(textValues).toContain("arc_2026_q4_01");
    expect(textValues).toContain("Dec 11, 2029");
    expect(textValues).toContain("pay_verylongreference_0123456789abcdef");
    // Formula injection neutralized
    expect(textValues).toContain(
      "'=HYPERLINK(\"http://evil\") Catering · Maria Santos",
    );

    // Confirm data rows have true numeric currency values and a Total footer row
    let foundFirstRowNet = false;
    let foundTotalRowNet = false;
    sheet?.eachRow((row) => {
      if (row.getCell(3).value === "pay_verylongreference_0123456789abcdef") {
        expect(row.getCell(6).value).toBe(150.5);
        expect(row.getCell(7).value).toBe(20);
        expect(row.getCell(8).value).toBe(130.5);
        expect(row.getCell(8).numFmt).toBe('"₱"#,##0.00');
        foundFirstRowNet = true;
      }
      if (row.getCell(1).value === "Total") {
        expect(row.getCell(6).value).toBe(1149.5);
        expect(row.getCell(7).value).toBe(20);
        expect(row.getCell(8).value).toBe(1129.5);
        foundTotalRowNet = true;
      }
    });
    expect(foundFirstRowNet).toBe(true);
    expect(foundTotalRowNet).toBe(true);
  });

  it("exports UTF-8 BOM CSV with clean numeric decimals, formula protection, and archive retention metadata", () => {
    const exported = createSubModuleReportCsv(totalRevenueFixture, {
      archiveId: "arc_2026_q4_01",
      title: "Q4 2026 Total Revenue",
      archivedAt: "2026-12-11T08:15:00.000Z",
      archivedByEmail: "admin@feasta.ph",
      retainUntilDateKey: "2029-12-11",
      retainUntilLabel: "Dec 11, 2029",
      retentionStatusLabel: "Protected",
    });

    expect(exported.fileName).toBe(
      "feasta-total-revenue-report-archive-arc_2026-2026-12-11.csv",
    );
    expect(exported.content.startsWith("\uFEFF")).toBe(true);
    expect(exported.content).toContain('"Retain until","Dec 11, 2029"');
    expect(exported.content).toContain('"Net revenue (PHP)"');
    expect(exported.content).toContain(
      '"pay_verylongreference_0123456789abcdef"',
    );
    expect(exported.content).toContain('"150.50","20.00","130.50"');
    expect(exported.content).toContain('"Total","","","","","1149.50","20.00","1129.50",""');
    expect(exported.content).toContain(
      `"'=HYPERLINK(""http://evil"") Catering · Maria Santos"`,
    );
  });

  it("generates valid Excel and CSV outputs for all 6 live Admin Report modules", async () => {
    for (const payload of allModuleFixtures) {
      const csv = createSubModuleReportCsv(payload);
      expect(csv.content.startsWith("\uFEFF")).toBe(true);
      expect(csv.fileName.endsWith(".csv")).toBe(true);

      const xlsx = await createSubModuleReportExcel(payload);
      expect(xlsx.bytes.byteLength).toBeGreaterThan(1000);
      expect(xlsx.fileName.endsWith(".xlsx")).toBe(true);
    }
  });

  it("neutralizes formula prefixes while keeping pure negative numbers numeric in CSV", () => {
    expect(safeExcelText("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(escapeSpreadsheetCsvCell("=SUM(A1)")).toBe(`"'=SUM(A1)"`);
    expect(escapeSpreadsheetCsvCell("-125.50")).toBe(`"-125.50"`);
    expect(escapeSpreadsheetCsvCell("-CMD|' /C calc'!A0")).toBe(
      `"'-CMD|' /C calc'!A0"`,
    );
  });
});
