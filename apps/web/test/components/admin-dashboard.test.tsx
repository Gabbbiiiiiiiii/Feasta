import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Timestamp } from "firebase-admin/firestore";

const database = vi.hoisted(() => ({ rows: {} as Record<string, Record<string, unknown>[] > }));
vi.mock("@/lib/auth/session", () => ({ requireRole: vi.fn(), requireAdmin: vi.fn() }));
vi.mock("firebase-admin/firestore", async (importOriginal) => ({
  ...await importOriginal<typeof import("firebase-admin/firestore")>(),
  AggregateField: { sum: (field: string) => ({ field }) },
}));
vi.mock("@/lib/firebase/admin", () => {
  const comparable = (value: unknown): number | string => {
    if (value && typeof value === "object" && "toMillis" in value) {
      return (value as { toMillis(): number }).toMillis();
    }
    return value as number | string;
  };
  function query(rows: Record<string, unknown>[]) {
    return {
      where(field: string, operator: string, expected: unknown) {
        return query(rows.filter((row) => {
          if (operator === "==") return row[field] === expected;
          if (operator === "in") return (expected as unknown[]).includes(row[field]);
          if (operator === ">=") return comparable(row[field]) >= comparable(expected);
          if (operator === "<") return comparable(row[field]) < comparable(expected);
          throw new Error("Unexpected query operator");
        }));
      },
      select(...fields: string[]) {
        return query(rows.map((row) => ({ id: row.id, ...Object.fromEntries(
          fields.filter((field) => field in row).map((field) => [field, row[field]]),
        ) })));
      },
      orderBy() { return query(rows); },
      limit(count: number) { return query(rows.slice(0, count)); },
      doc(id: string) { return { get: async () => ({ data: () => rows.find((row) => row.id === id) }) }; },
      count() { return { get: async () => ({ data: () => ({ count: rows.length }) }) }; },
      aggregate(fields: Record<string, { field: string }>) {
        // Firestore aggregates include only documents with every aggregated field.
        const eligible = rows.filter((row) => Object.values(fields).every(({ field }) => field in row));
        return { get: async () => ({ data: () => Object.fromEntries(
          Object.entries(fields).map(([name, { field }]) => [name,
            eligible.reduce((sum, row) => sum + (typeof row[field] === "number" ? row[field] : 0), 0),
          ]),
        ) }) };
      },
      async get() { return { docs: rows.map((row) => ({ id: row.id, data: () => row })) }; },
    };
  }
  return { adminDb: { collection: (name: string) => query(database.rows[name] ?? []) } };
});
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  LineChart: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CartesianGrid: () => null,
  XAxis: () => null,
  YAxis: ({ domain, tickFormatter }: { domain: number[]; tickFormatter: (value: number) => string }) => (
    <div data-testid="revenue-axis" data-min={domain[0]}>{tickFormatter(100000)}</div>
  ),
  Tooltip: () => null,
  Line: () => null,
}));

import { getAdminDashboardData } from "@/lib/admin/dashboard/admin-dashboard-data";
import AdminPage from "@/app/admin/page";

function entry(id: string, date: string, amount: number, refund = false) {
  return {
    id, ledgerEntryId: id, schemaVersion: 1, currency: "PHP",
    paymentId: "payment-one", providerRequestId: "request-one",
    mainEventId: "event-one", providerId: "provider-one",
    createdAt: Timestamp.fromDate(new Date(date)),
    ...(refund ? {
      entryType: "refund_completed", refundAmountInCentavos: amount * 20,
      commissionReversedInCentavos: amount, providerVatReversedInCentavos: 0,
      platformVatReversedInCentavos: 0, withholdingReversedInCentavos: 0,
    } : {
      entryType: "payment_settled", grossAmountInCentavos: amount * 20 || 10000,
      commissionAccruedInCentavos: amount, providerVatInCentavos: 0,
      platformVatInCentavos: 0, withholdingInCentavos: 0,
    }),
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-09-28T04:00:00.000Z"));
  database.rows = {
    users: [
      { role: "customer", isActive: true }, { role: "customer", isActive: false },
      { role: "provider", isActive: true }, { role: "provider", isActive: false },
      { role: "admin", isActive: true },
    ],
    mainEvents: [
      { status: "confirmed", eventDate: Timestamp.fromDate(new Date("2026-10-01T00:00:00.000Z")) },
      { status: "completed" },
      { status: "cancelled" },
    ],
    providerRequests: [{ mainEventId: "event-one" }, { mainEventId: "event-one" }],
    providerVerifications: [{ status: "submitted" }, { status: "under_review" }, { status: "approved" }],
    payments: [
      { status: "paid", amountInCentavos: 1000000 },
      { status: "pending", amountInCentavos: 2000000 },
      { status: "failed", amountInCentavos: 3000000 },
    ],
    financialLedgerEntries: [entry("settlement", "2026-09-26T16:00:00.000Z", 50000)],
  };
});
afterEach(() => vi.useRealTimers());

describe("Admin dashboard financial and population metrics", () => {
  it("uses the recorded PHP500 fee from a PHP10,000 payment and counts all customers, providers and non-draft events", async () => {
    database.rows.mainEvents.push({ status: "draft" });
    const dashboard = await getAdminDashboardData();
    expect(dashboard.statistics).toEqual({
      feastaRevenueInCentavos: 50000, totalUsers: 4, totalBookings: 3, activeBookings: 1, completedBookings: 1,
      verificationQueue: 2, revenueLast30DaysInCentavos: 50000, customerAccounts: 2, providerAccounts: 2,
      submittedApprovals: 1, underReviewApprovals: 1,
    });
    expect(dashboard.operationsOverview).toMatchObject({
      pendingProcessingPayments: 1, failedExpiredPayments: 1,
    });
    database.rows.appSettings = [{ id: "platform", platformCommissionRateBps: 9000 }];
    expect((await getAdminDashboardData()).statistics.feastaRevenueInCentavos).toBe(50000);
  });

  it("subtracts completed partial and full fee reversals on their ledger dates, even for old payments", async () => {
    database.rows.financialLedgerEntries = [
      entry("old-payment", "2024-01-01T00:00:00Z", 50000),
      entry("partial-refund", "2026-09-26T16:00:00Z", 10000, true),
      entry("remaining-refund", "2026-09-27T16:00:00Z", 40000, true),
    ];
    database.rows.payments[0].status = "refunded";
    const dashboard = await getAdminDashboardData();
    expect(dashboard.statistics.feastaRevenueInCentavos).toBe(0);
    expect(dashboard.revenueByRange["7D"].slice(-2)).toEqual([
      { label: "Sep 27", revenueInCentavos: -10000 },
      { label: "Sep 28", revenueInCentavos: -40000 },
    ]);
    expect(dashboard.revenueByRange["1Y"].at(-1)?.revenueInCentavos).toBe(-50000);
  });

  it("preserves Manila midnight boundaries and 7/30 daily and 3/12 monthly buckets", async () => {
    database.rows.financialLedgerEntries = [
      entry("before-midnight", "2026-09-26T15:59:59.999Z", 10000),
      entry("at-midnight", "2026-09-26T16:00:00.000Z", 20000),
      entry("before-month", "2026-08-31T15:59:59.999Z", 30000),
      entry("at-month", "2026-08-31T16:00:00.000Z", 40000),
      entry("outside-year", "2025-09-30T15:59:59.999Z", 50000),
      entry("inside-year", "2025-09-30T16:00:00.000Z", 60000),
    ];
    const { revenueByRange, statistics } = await getAdminDashboardData();
    expect(Object.values(revenueByRange).map((points) => points.length)).toEqual([7, 30, 3, 12]);
    expect(revenueByRange["7D"].slice(-3)).toEqual([
      { label: "Sep 26", revenueInCentavos: 10000 },
      { label: "Sep 27", revenueInCentavos: 20000 },
      { label: "Sep 28", revenueInCentavos: 0 },
    ]);
    expect(revenueByRange["3M"].map((point) => point.revenueInCentavos)).toEqual([0, 30000, 70000]);
    expect(revenueByRange["1Y"][0]).toEqual({ label: "Oct 25", revenueInCentavos: 60000 });
    expect(statistics.feastaRevenueInCentavos).toBe(210000);
  });

  it("handles leap days and year transitions using the existing rolling ranges", async () => {
    vi.setSystemTime(new Date("2024-03-01T04:00:00Z"));
    database.rows.financialLedgerEntries = [entry("leap-day", "2024-02-28T16:00:00Z", 12345)];
    let result = await getAdminDashboardData();
    expect(result.revenueByRange["7D"].at(-2)).toEqual({ label: "Feb 29", revenueInCentavos: 12345 });
    vi.setSystemTime(new Date("2025-01-01T04:00:00Z"));
    result = await getAdminDashboardData();
    expect(result.revenueByRange["3M"].map((point) => point.label)).toEqual(["Nov 24", "Dec 24", "Jan 25"]);
  });

  it("supports genuine zero commission and empty ledgers without substituting customer payments", async () => {
    database.rows.financialLedgerEntries = [entry("no-fee", "2026-09-27T16:00:00Z", 0)];
    expect((await getAdminDashboardData()).statistics.feastaRevenueInCentavos).toBe(0);
    database.rows.financialLedgerEntries = [];
    const result = await getAdminDashboardData();
    expect(result.statistics.feastaRevenueInCentavos).toBe(0);
    expect(result.revenueByRange["1Y"].every((point) => point.revenueInCentavos === 0)).toBe(true);
  });

  it("fails rather than silently treating missing fee evidence as zero", async () => {
    delete (database.rows.financialLedgerEntries[0] as Record<string, unknown>).commissionAccruedInCentavos;
    await expect(getAdminDashboardData()).rejects.toThrow("invalid financial ledger entry");
  });

  it("renders four linked cards without the FEASTA revenue chart or operations overview", async () => {
    database.rows.financialLedgerEntries.push(entry("earlier-fee", "2026-09-01T00:00:00Z", 625025));
    render(await AdminPage());
    const summary = screen.getByRole("region", { name: "Platform summary" });
    expect(within(summary).getAllByRole("region")).toHaveLength(4);
    expect(within(summary).getByText("2 customers · 2 providers")).toBeInTheDocument();
    const bookings = within(summary).getByRole("link", { name: /Total bookings/ });
    expect(within(bookings).getByText("3")).toBeInTheDocument();
    expect(bookings).toHaveTextContent("All time");
    expect(bookings).not.toHaveTextContent(/this month/i);
    expect(bookings).toHaveTextContent("1 active");
    expect(bookings).not.toHaveTextContent(/pending/i);
    expect(bookings).toHaveTextContent("1 completed · 1 cancelled");
    expect(bookings).not.toHaveTextContent(/expired/i);
    expect(within(summary).queryByRole("button", { name: /How it works/i })).not.toBeInTheDocument();
    expect(within(summary).getByText("1 submitted · 1 under review")).toBeInTheDocument();
    expect(within(summary).queryByRole("link", { name: /FEASTA Revenue/i })).not.toBeInTheDocument();
    expect(within(summary).getByRole("link", { name: /Total users/ })).toHaveAttribute("href", "/admin/users");
    expect(bookings).toHaveAttribute("href", "/admin/bookings");
    expect(within(summary).getByRole("link", { name: /Pending provider verifications/ })).toHaveAttribute("href", "/admin/providers");
    expect(within(summary).getByRole("link", { name: /Open complaints/i })).toHaveAttribute("href", "/admin/complaints");
    expect(screen.queryByText("FEASTA Revenue")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Operations Overview" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "1M" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("revenue-axis")).not.toBeInTheDocument();
  });

  it("ranks active providers by distinct completed events, resolves categories and ratings, and renders Provider Performance", async () => {
    database.rows.serviceCategories = [
      { id: "catering", code: "catering", name: "Catering" },
      { id: "decor", code: "decor", name: "Event Styling" },
    ];
    database.rows.providers = [
      { id: "provider-a", ownerId: "owner-a", businessName: "Alpha Catering", providerCategory: "catering", providerServiceType: "catering", isActive: true, ratingAverage: 4.9, reviewCount: 4, completedBookings: 999 },
      { id: "provider-b", ownerId: "owner-b", businessName: "Beta Events", providerCategory: "decor", providerServiceType: "decorations", isActive: true, ratingAverage: 4.5, reviewCount: 2 },
      { id: "inactive", businessName: "Inactive", isActive: false },
      { id: "no-completions", businessName: "No completions", isActive: true, completedBookings: 99999 },
    ];
    database.rows.providerRequests = [
      { providerId: "provider-a", mainEventId: "event-a", status: "completed" },
      { providerId: "provider-a", mainEventId: "event-a", status: "completed" },
      { providerId: "provider-a", mainEventId: "event-cancelled", status: "cancelled" },
      { providerId: "provider-a", status: "completed" },
      { providerId: "provider-b", mainEventId: "event-a", status: "completed" },
      { providerId: "provider-b", mainEventId: "event-b", status: "completed" },
      { providerId: "inactive", mainEventId: "event-a", status: "completed" },
    ];
    database.rows.providerVerifications.push(
      { id: "application-b-old", providerId: "provider-b", ownerId: "owner-b", createdAt: new Date("2026-01-01") },
      { id: "application-b-current", providerId: "provider-b", ownerId: "owner-b", updatedAt: new Date("2026-09-01") },
      { id: "application-wrong-owner", providerId: "provider-b", ownerId: "other-owner", updatedAt: new Date("2026-09-28") },
    );
    const dashboard = await getAdminDashboardData();
    expect(dashboard.topProviders.map(({ id, completedBookings, href }) => ({ id, completedBookings, href }))).toEqual([
      { id: "provider-b", completedBookings: 2, href: "/admin/providers?selected=application-b-current" },
      { id: "provider-a", completedBookings: 1, href: "/admin/providers?q=Alpha%20Catering" },
    ]);
    expect(dashboard.providerPerformance.activeProvidersCount).toBe(3);
    expect(dashboard.providerPerformance.highestRatedProvider?.id).toBe("provider-a");

    render(await AdminPage());
    const panel = screen.getByRole("region", { name: "Provider Performance" });
    expect(within(panel).getByRole("heading", { name: "Provider Performance" })).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: "View full report" })).toHaveAttribute("href", "/admin/reports");
    expect(within(panel).getAllByText("Beta Events").length).toBeGreaterThan(0);
    expect(within(panel).getAllByText("Alpha Catering").length).toBeGreaterThan(0);
    expect(within(panel).getByText("Event Styling")).toBeInTheDocument();
    expect(within(panel).getByText("Catering")).toBeInTheDocument();
    expect(within(panel).getAllByText("4.9").length).toBeGreaterThan(0);
  });

  it("limits the provider ranking to five with deterministic ties", async () => {
    database.rows.providers = Array.from({ length: 7 }, (_, index) => ({
      id: "provider-" + index, businessName: "Provider " + index, isActive: true,
    })).reverse();
    database.rows.providerRequests = database.rows.providers.map((provider) => ({
      providerId: provider.id, mainEventId: "event-one", status: "completed",
    }));
    const dashboard = await getAdminDashboardData();
    expect(dashboard.topProviders.map((provider) => provider.id)).toEqual([
      "provider-0", "provider-1", "provider-2", "provider-3", "provider-4",
    ]);
  });

  it("replaces operations overview with cleaned recent activity and preserves keyboard order", async () => {
    database.rows.users.push({ id: "admin-1", role: "admin", firstName: "Gabby", lastName: "Admin" });
    database.rows.complaints = [{ status: "submitted" }, { status: "escalated" }, { status: "resolved" }];
    database.rows.adminLogs = [
      { id: "noisy-log", action: "booking.service_start_automatic", actorId: "system", actorRole: "system", targetCollection: "providerRequests", createdAt: new Date() },
      { id: "log-1", action: "provider_verification_approved", actorId: "admin-1", actorRole: "admin", targetCollection: "providers", createdAt: new Date() },
    ];
    const user = userEvent.setup();
    render(await AdminPage());

    expect(screen.queryByRole("region", { name: "Operations Overview" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Reported reviews/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Quick Actions/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Platform Health" })).not.toBeInTheDocument();

    const summary = screen.getByRole("region", { name: "Platform summary" });
    const complaintLink = within(summary).getByRole("link", { name: /Open complaints/i });
    expect(complaintLink).toHaveAttribute("href", "/admin/complaints");
    expect(within(complaintLink).getByText("2")).toBeInTheDocument();
    expect(complaintLink.querySelector(".border-amber-300")).not.toBeNull();

    const activityPanel = screen.getByRole("region", { name: "Recent Activity" });
    expect(within(activityPanel).getByRole("link", { name: "View all" })).toHaveAttribute("href", "/admin/audit-logs");
    expect(within(activityPanel).getByText("Approved provider verification")).toBeInTheDocument();
    expect(within(activityPanel).getByText("Gabby Admin · Providers")).toBeInTheDocument();
    expect(within(activityPanel).queryByText(/service start automatic/i)).not.toBeInTheDocument();

    for (let i = 0; i < 4; i++) await user.tab();
    expect(complaintLink).toHaveFocus();
  });

  it("computes exact per-status booking breakdown and Manila calendar-month counts while excluding drafts, rejected from pending, and past-dated active events", async () => {
    database.rows.mainEvents = [
      { status: "pending_provider_approval", createdAt: Timestamp.fromDate(new Date("2026-08-31T15:59:59.999Z")) },
      { status: "needs_provider_replacement", createdAt: Timestamp.fromDate(new Date("2026-08-31T16:00:00.000Z")) },
      { status: "rejected", createdAt: Timestamp.fromDate(new Date("2026-09-05T02:00:00.000Z")) },
      { status: "waiting_for_down_payment", createdAt: Timestamp.fromDate(new Date("2026-09-10T02:00:00.000Z")) },
      // Confirmed for today in Asia/Manila (Sep 28 00:00 Manila = Sep 27 16:00Z) -> active
      { status: "confirmed", eventDate: Timestamp.fromDate(new Date("2026-09-27T16:00:00.000Z")), createdAt: Timestamp.fromDate(new Date("2026-09-15T06:00:00.000Z")) },
      // Confirmed for yesterday in Asia/Manila (Sep 27 23:59:59.999 Manila = Sep 27 15:59:59.999Z) -> pastDateBookings
      { status: "confirmed", eventDate: Timestamp.fromDate(new Date("2026-09-27T15:59:59.999Z")), createdAt: Timestamp.fromDate(new Date("2026-08-10T00:00:00.000Z")) },
      // In progress for upcoming date -> active
      { status: "in_progress", eventDate: Timestamp.fromDate(new Date("2026-09-29T00:00:00.000Z")), createdAt: Timestamp.fromDate(new Date("2026-07-01T00:00:00.000Z")) },
      { status: "completed", createdAt: Timestamp.fromDate(new Date("2026-06-01T00:00:00.000Z")) },
      { status: "cancelled", createdAt: Timestamp.fromDate(new Date("2026-09-20T00:00:00.000Z")) },
      { status: "expired", createdAt: Timestamp.fromDate(new Date("2026-05-01T00:00:00.000Z")) },
      { status: "draft", createdAt: Timestamp.fromDate(new Date("2026-09-25T00:00:00.000Z")) },
    ];

    const dashboard = await getAdminDashboardData();
    expect(dashboard.bookingSummary).toEqual({
      totalBookings: 10,
      activeBookings: 2,
      pendingBookings: 2,
      pastDateBookings: 1,
      confirmedBookings: 2,
      inProgressBookings: 1,
      completedBookings: 1,
      rejectedBookings: 2,
      closedBookings: 2,
      draftBookings: 1,
      bookingsThisMonth: 5,
      currentMonthLabel: "Sep 2026",
      byStatus: {
        pending_provider_approval: 1,
        needs_provider_replacement: 1,
        waiting_for_down_payment: 1,
        confirmed: 2,
        in_progress: 1,
        completed: 1,
        rejected: 1,
        cancelled: 1,
        expired: 1,
      },
    });
    expect(
      dashboard.bookingSummary.activeBookings +
      dashboard.bookingSummary.pastDateBookings +
      dashboard.bookingSummary.pendingBookings +
      dashboard.bookingSummary.completedBookings +
      dashboard.bookingSummary.rejectedBookings +
      dashboard.bookingSummary.closedBookings,
    ).toBe(dashboard.bookingSummary.totalBookings);
    expect(dashboard.statistics.totalBookings).toBe(10);
    expect(dashboard.statistics.activeBookings).toBe(2);
    expect(dashboard.statistics.completedBookings).toBe(1);
  });

  it("counts only today/upcoming confirmed and in_progress as active bookings and shows rejected and past-date counts separately", async () => {
    database.rows.mainEvents = [
      { status: "pending_provider_approval", createdAt: Timestamp.fromDate(new Date("2026-09-02T00:00:00.000Z")) },
      { status: "waiting_for_down_payment", createdAt: Timestamp.fromDate(new Date("2026-09-05T00:00:00.000Z")) },
      { status: "rejected", createdAt: Timestamp.fromDate(new Date("2026-08-05T00:00:00.000Z")) },
      { status: "needs_provider_replacement", createdAt: Timestamp.fromDate(new Date("2026-08-06T00:00:00.000Z")) },
      { status: "confirmed", eventDate: Timestamp.fromDate(new Date("2026-10-05T00:00:00.000Z")), createdAt: Timestamp.fromDate(new Date("2026-09-12T00:00:00.000Z")) },
      { status: "confirmed", eventDate: Timestamp.fromDate(new Date("2026-09-01T00:00:00.000Z")), createdAt: Timestamp.fromDate(new Date("2026-08-15T00:00:00.000Z")) },
      { status: "in_progress", eventDate: Timestamp.fromDate(new Date("2026-09-28T02:00:00.000Z")), createdAt: Timestamp.fromDate(new Date("2026-08-20T00:00:00.000Z")) },
      { status: "completed", createdAt: Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z")) },
      { status: "cancelled", createdAt: Timestamp.fromDate(new Date("2026-08-09T00:00:00.000Z")) },
      { status: "expired", createdAt: Timestamp.fromDate(new Date("2026-08-10T00:00:00.000Z")) },
      { status: "draft", createdAt: Timestamp.fromDate(new Date("2026-09-20T00:00:00.000Z")) },
    ];

    render(await AdminPage());

    const summary = screen.getByRole("region", { name: "Platform summary" });
    const bookingsLink = within(summary).getByRole("link", { name: /Total bookings/ });
    expect(within(bookingsLink).getByText("10")).toBeInTheDocument();
    expect(bookingsLink).toHaveTextContent("All time · +3 this month");
    expect(bookingsLink).toHaveTextContent("2 active · 2 pending · 1 past date");
    expect(bookingsLink).toHaveTextContent("1 completed · 2 rejected");
    expect(bookingsLink).toHaveTextContent("1 cancelled · 1 expired");
    expect(within(summary).queryByRole("button", { name: /How it works/i })).not.toBeInTheDocument();
  });

  it("omits zero-count status segments dynamically when they have no bookings", async () => {
    database.rows.mainEvents = [
      { status: "confirmed", eventDate: Timestamp.fromDate(new Date("2026-10-05T00:00:00.000Z")), createdAt: Timestamp.fromDate(new Date("2026-09-12T00:00:00.000Z")) },
      { status: "completed", createdAt: Timestamp.fromDate(new Date("2026-08-01T00:00:00.000Z")) },
      { status: "rejected", createdAt: Timestamp.fromDate(new Date("2026-08-05T00:00:00.000Z")) },
    ];

    render(await AdminPage());

    const summary = screen.getByRole("region", { name: "Platform summary" });
    const bookingsLink = within(summary).getByRole("link", { name: /Total bookings/ });
    expect(within(bookingsLink).getByText("3")).toBeInTheDocument();
    expect(bookingsLink).toHaveTextContent("1 active");
    expect(bookingsLink).toHaveTextContent("1 completed · 1 rejected");
    expect(bookingsLink).not.toHaveTextContent(/pending/i);
    expect(bookingsLink).not.toHaveTextContent(/past date/i);
    expect(bookingsLink).not.toHaveTextContent(/cancelled/i);
    expect(bookingsLink).not.toHaveTextContent(/expired/i);
  });

  it("renders clean zero-booking copy when no bookings exist", async () => {
    database.rows.mainEvents = [];
    render(await AdminPage());

    const summary = screen.getByRole("region", { name: "Platform summary" });
    const bookingsLink = within(summary).getByRole("link", { name: /Total bookings/ });
    expect(within(bookingsLink).getByText("0")).toBeInTheDocument();
    expect(bookingsLink).toHaveTextContent("All time");
    expect(bookingsLink).not.toHaveTextContent(/this month/i);
    expect(bookingsLink).toHaveTextContent("No bookings yet");
    expect(bookingsLink).not.toHaveTextContent(/pending|active|completed|rejected|cancelled/i);
  });

});
