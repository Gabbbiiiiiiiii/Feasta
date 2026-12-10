import {act, fireEvent, render, screen, waitFor, within} from "@testing-library/react";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {MAIN_EVENT_STATUSES} from "@feasta/shared-types";
import type {AdminBooking, AdminBookingFilters, AdminBookingPage} from "@/lib/admin/bookings/admin-booking-types";
import {adminBookingStatusLabels, adminBookingPaymentLabels} from "@/lib/admin/bookings/admin-booking-labels";
import {BookingMonitoringClient} from "@/components/admin/bookings/booking-monitoring-client";

const mocks = vi.hoisted(() => ({load: vi.fn(), reconcile: vi.fn()}));
vi.mock("@/app/admin/bookings/actions", () => ({loadAdminBookingsAction: mocks.load}));
vi.mock("@/lib/admin/bookings/admin-booking-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin/bookings/admin-booking-client")>()),
  reconcileHistoricalBookingCompletion: mocks.reconcile,
}));
const page: AdminBookingPage = {
  bookings: [], hasMore: false, nextCursor: null,
  statistics: {
    totalBookings: 9,
    availableStatuses: [...MAIN_EVENT_STATUSES],
    availablePaymentStatuses: ["unpaid", "pending", "processing", "partially_paid", "paid", "failed", "expired", "refunded"],
    pendingApproval: 0, waitingForPayment: 0, confirmed: 0,
    inProgress: 0, completed: 0, rejected: 0, needsProviderReplacement: 0, cancelledOrExpired: 0,
    totalProviderRequests: 0, pendingProviderRequests: 0, confirmedProviderRequests: 0,
    totalPaidAmount: 26000, totalRefundedAmount: 0,
  },
};
beforeEach(() => {
  mocks.load.mockReset().mockResolvedValue(page);
  mocks.reconcile.mockReset().mockResolvedValue({
    providerRequestId: "request-historical-1",
    mainEventId: "event-one",
    status: "completed",
    mainEventStatus: "completed",
    changed: true,
  });
});
afterEach(() => vi.useRealTimers());
const show = () => render(<BookingMonitoringClient initialPage={page} />);
const booking: AdminBooking = {
  id: "event-one", reference: "BK-001", status: "confirmed", paymentStatus: "paid", customerId: "customer-one",
  customer: {id: "customer-one", fullName: "Ana Reyes", email: "ana@example.test", phoneNumber: ""},
  eventType: "Wedding", eventDate: "2026-10-07T00:00:00Z", eventTime: "12:00", guestCount: 50,
  venueName: null, venueAddress: "Event Street", city: "Ormoc City", notes: null,
  providerRequestCount: 0, pendingProviderRequestCount: 0, acceptedProviderRequestCount: 0,
  waitingPaymentProviderRequestCount: 0, paymentProcessingProviderRequestCount: 0, confirmedProviderRequestCount: 0,
  inProgressProviderRequestCount: 0, completedProviderRequestCount: 0, rejectedProviderRequestCount: 0,
  cancelledProviderRequestCount: 0, expiredProviderRequestCount: 0,
  totalAmount: 26000, totalPaidAmount: 26000, totalRefundedAmount: 0, outstandingAmount: 0,
  providerRequests: [], payments: [], createdAt: "2026-10-01T00:00:00Z", updatedAt: null, confirmedAt: null, completedAt: null, cancelledAt: null,
};

it("keeps booking numbers visible and hides legacy document ID fallbacks", () => {
  const legacyBooking = {...booking, id: "legacy-event-doc", reference: "legacy-event-doc"};
  render(<BookingMonitoringClient initialPage={{...page, bookings: [booking, legacyBooking]}} />);

  expect(screen.getByRole("button", {name: "View booking BK-001"})).toBeInTheDocument();
  expect(screen.getAllByText("Booking number unavailable")).toHaveLength(2);
  expect(screen.queryByText(legacyBooking.id)).not.toBeInTheDocument();
  expect(screen.queryByRole("button", {name: /legacy-event-doc/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", {name: "View booking for Ana Reyes"}));
  expect(screen.getByRole("dialog", {name: "Booking details"})).toBeInTheDocument();
  expect(screen.queryByText(legacyBooking.id)).not.toBeInTheDocument();
});
async function select(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), {target: {value}});
  await waitFor(() => expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({cursor: null})));
  await waitFor(() => expect(screen.getByLabelText(label)).toBeEnabled());
}

describe("booking status filters", () => {
  it("only offers statuses present across booking history, even when the current page is empty", () => {
    render(<BookingMonitoringClient initialPage={{
      ...page,
      statistics: {...page.statistics, availableStatuses: ["confirmed", "completed"]},
    }} />);
    const statusSelect = screen.getByLabelText("Booking status");
    const options = Array.from(statusSelect.querySelectorAll("option"));
    expect(options.find((option) => option.value === "all")?.hidden).toBe(true);
    expect(
      options
        .filter((option) => !option.hidden)
        .map((option) => option.textContent),
    ).toEqual(["Confirmed", "Completed"]);
  });

  it("only offers payment statuses actually present across bookings in the database", () => {
    render(<BookingMonitoringClient initialPage={{
      ...page,
      statistics: {...page.statistics, availablePaymentStatuses: ["unpaid", "partially_paid", "paid"]},
    }} />);
    const paymentSelect = screen.getByLabelText("Payment status");
    const options = Array.from(paymentSelect.querySelectorAll("option"));
    expect(options.find((option) => option.value === "all")?.hidden).toBe(true);
    expect(
      options
        .filter((option) => !option.hidden)
        .map((option) => option.textContent),
    ).toEqual([
      "Unpaid",
      "Partially paid",
      "Paid",
    ]);
  });

  it.each(Object.entries(adminBookingStatusLabels))("passes %s unchanged and consistently displays %s", async (value, label) => {
    show();
    expect(within(screen.getByLabelText("Booking status")).getByRole("option", {name: label})).toHaveValue(value);
    await select("Booking status", value);
    expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({status: value, cursor: null}));
    expect(screen.getByText(new RegExp(`Status: ${label}`))).toBeInTheDocument();
    expect(screen.getByText("No bookings match the current search and filters.")).toBeInTheDocument();
    expect(screen.queryByText("Status: Waiting For Down Payment")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Clear filters"}));
    await waitFor(() => expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({status: "all", paymentStatus: "all", eventDateFrom: "", eventDateTo: "", cursor: null})));
  });
});

it.each(Object.entries(adminBookingPaymentLabels).filter(([value]) => !["partially_refunded", "unavailable"].includes(value)))(
  "passes payment %s unchanged and displays %s", async (value, label) => {
    show();
    expect(within(screen.getByLabelText("Payment status")).getByRole("option", {name: label})).toHaveValue(value);
    await select("Payment status", value);
    expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({paymentStatus: value}));
    expect(screen.getByText(new RegExp(`Payment: ${label}`))).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", {name: "Clear filters"}));
    await waitFor(() => expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({paymentStatus: "all", eventDateFrom: "", eventDateTo: ""})));
  },
);

it("starts with no active event date filters and supports custom from/to ranges", async () => {
  show();

  const fromInput = screen.getByLabelText("Event date from");
  const toInput = screen.getByLabelText("Event date to");
  expect(fromInput).toHaveValue("");
  expect(toInput).toHaveValue("");
  expect(screen.queryByText(/Active filters:/)).not.toBeInTheDocument();

  await act(async () => {fireEvent.change(fromInput, {target: {value: "2026-10-10"}});});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({eventDateFrom: "2026-10-10", eventDateTo: ""}));
  expect(screen.getByText(/Event date: From October 10, 2026/)).toBeInTheDocument();

  await act(async () => {fireEvent.change(toInput, {target: {value: "2026-10-15"}});});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({eventDateFrom: "2026-10-10", eventDateTo: "2026-10-15"}));
  expect(screen.getByText(/Event date: October 10, 2026 – October 15, 2026/)).toBeInTheDocument();

  await act(async () => {fireEvent.change(toInput, {target: {value: "2026-10-08"}});});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({eventDateFrom: "2026-10-08", eventDateTo: "2026-10-08"}));
});

it("keeps combined filters, unsent search text and current data through refresh and failure", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-10-06T02:00:00Z"));
  show();
  for (const [label, value] of [["Booking status", "waiting_for_down_payment"], ["Payment status", "processing"], ["Event date from", "2026-10-01"], ["Event date to", "2026-10-20"]]) {
    await act(async () => {fireEvent.change(screen.getByLabelText(label), {target: {value}});});
  }
  fireEvent.change(screen.getByLabelText("Search by booking code prefix"), {target: {value: "BK-unsent"}});
  const expected = {...mocks.load.mock.lastCall![0], search: "BK-unsent", cursor: null} as AdminBookingFilters;
  expect(expected).toMatchObject({status: "waiting_for_down_payment", paymentStatus: "processing", eventDateFrom: "2026-10-01", eventDateTo: "2026-10-20"});
  await act(async () => {await vi.advanceTimersByTimeAsync(275);});
  const readsBefore = mocks.load.mock.calls.length;
  await act(async () => {await vi.advanceTimersByTimeAsync(5_000);});
  expect(mocks.load).toHaveBeenCalledTimes(readsBefore + 1);
  expect(mocks.load).toHaveBeenLastCalledWith(expected);
  expect(screen.getByLabelText("Search by booking code prefix")).toHaveValue("BK-unsent");
  expect(screen.getByText(/Status: Awaiting payment/)).toBeInTheDocument();
  expect(screen.getByText(/Payment: Awaiting payment confirmation/)).toBeInTheDocument();
  mocks.load.mockRejectedValueOnce(new Error("offline"));
  await act(async () => {await vi.advanceTimersByTimeAsync(5_000);});
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  const statistics = screen.getByRole("region", {name: "Booking statistics"});
  expect(within(statistics).getByRole("button", {name: "Confirmed"})).toBeInTheDocument();
  expect(within(statistics).getByRole("button", {name: "Rejected"})).toBeInTheDocument();
  expect(within(statistics).getByText("Cancellations needing review")).toBeInTheDocument();
  expect(within(statistics).queryByText("Net amount paid")).not.toBeInTheDocument();
  expect(within(statistics).queryByText("Total bookings")).not.toBeInTheDocument();
});

it("preserves pagination and the open drawer while polling and clears the cursor on filter changes", async () => {
  vi.useFakeTimers();
  const populated = {...page, bookings: [booking], nextCursor: "cursor-next", hasMore: true};
  mocks.load.mockResolvedValue(populated);
  render(<BookingMonitoringClient initialPage={populated} />);
  await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Next"}));});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({cursor: "cursor-next"}));
  fireEvent.click(screen.getByRole("button", {name: "View booking BK-001"}));
  mocks.load.mockResolvedValue({...populated, bookings: [{...booking, status: "completed"}]});
  await act(async () => {await vi.advanceTimersByTimeAsync(5_000);});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({cursor: "cursor-next"}));
  const drawer = screen.getByRole("dialog", {name: "Booking BK-001"});
  expect(within(drawer).getByText("Completed")).toBeInTheDocument();
  fireEvent.click(within(drawer).getByRole("button", {name: "Close"}));
  expect(screen.getByText("Page 2")).toBeInTheDocument();
  await act(async () => {fireEvent.click(screen.getByRole("button", {name: "Previous"}));});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({cursor: null}));
  await act(async () => {fireEvent.change(screen.getByLabelText("Booking status"), {target: {value: "waiting_for_down_payment"}});});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({status: "waiting_for_down_payment", cursor: null}));
  expect(screen.getByText("Page 1")).toBeInTheDocument();
});


it("searches actual booking rows while preserving filters and auto-refresh", async () => {
  vi.useFakeTimers(); mocks.load.mockResolvedValue({...page, bookings: [booking]}); show();
  await act(async () => { fireEvent.change(screen.getByLabelText("Booking status"), {target: {value: "confirmed"}}); });
  const input = screen.getByRole("searchbox", {name: "Search by booking code prefix"});
  fireEvent.change(input, {target: {value: "BK-0"}});
  await act(async () => {await vi.advanceTimersByTimeAsync(275);});
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({search: "BK-0", status: "confirmed", cursor: null, pageSize: 10}));
  expect(screen.getAllByRole("button", {name: "View booking BK-001"}).length).toBeGreaterThan(0);
  await act(async () => {await vi.advanceTimersByTimeAsync(5000);});
  expect(mocks.load).toHaveBeenLastCalledWith(expect.objectContaining({search: "BK-0", status: "confirmed"})); expect(input).toHaveValue("BK-0");
});

it("handles missing linked provider details and net refunded payments", () => {
  const refundedBooking: AdminBooking = {
    ...booking,
    status: "needs_provider_replacement",
    paymentStatus: "refunded",
    providerRequestCount: 1,
    rejectedProviderRequestCount: 1,
    totalPaidAmount: 0,
  };

  render(<BookingMonitoringClient initialPage={{
    ...page,
    bookings: [refundedBooking],
  }} />);

  expect(screen.getByText("1 provider request")).toBeInTheDocument();
  expect(screen.getByText("Status unavailable")).toBeInTheDocument();
  expect(screen.queryByText("₱0.00")).not.toBeInTheDocument();
  expect(screen.getAllByText("₱••••••").length).toBeGreaterThan(0);

  fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
  expect(screen.getAllByText("₱0.00").length).toBeGreaterThan(0);
});
it("does not present a rejected provider as confirmed or upcoming", () => {
  const rejectedRequest: AdminBooking["providerRequests"][number] = {
    id: "request-rejected",
    mainEventId: booking.id,
    providerId: "provider-one",
    providerOwnerId: null,
    providerName: "Example Catering",
    requestType: "catering",
    status: "rejected",
    packageId: null,
    packageName: "Example Package",
    subtotal: 3000,
    downPaymentPercentage: 50,
    downPaymentAmount: 1500,
    paymentId: null,
    paymentStatus: null,
    acceptedAt: null,
    confirmedAt: null,
    completedAt: null,
    rejectedAt: null,
    cancelledAt: null,
    createdAt: null,
    updatedAt: null,
    bookingPolicy: {
      label: "Confirmed / Upcoming",
      state: "upcoming",
      dueAt: "2026-10-15T00:00:00Z",
      deadlineAt: "2026-10-16T00:00:00Z",
      preparationAt: "2026-10-16T00:00:00Z",
      eventAt: "2026-10-17T00:00:00Z",
      remainingAmountInCentavos: 0,
      readyToComplete: false,
      allocation: null,
    },
  };

  const rejectedBooking: AdminBooking = {
    ...booking,
    status: "needs_provider_replacement",
    providerRequestCount: 1,
    rejectedProviderRequestCount: 1,
    providerRequests: [rejectedRequest],
  };

  render(<BookingMonitoringClient initialPage={{
    ...page,
    bookings: [rejectedBooking],
  }} />);

  fireEvent.click(
    screen.getAllByRole("button", {name: "View booking BK-001"})[0],
  );

  const drawer = screen.getByRole("dialog", {name: "Booking BK-001"});

  expect(within(drawer).getByText("Example Catering")).toBeVisible();
  expect(within(drawer).getByText("Rejected")).toBeVisible();
  expect(within(drawer).queryByText("Confirmed / Upcoming"))
    .not.toBeInTheDocument();
});
it("keeps Net amount paid in booking details without repeating the label in the table", () => {
  render(
    <BookingMonitoringClient
      initialPage={{...page, bookings: [booking]}}
    />,
  );

  const table = screen.getByRole("table");
  expect(within(table).queryByText("₱26,000.00")).not.toBeInTheDocument();
  expect(within(table).getByText("₱••••••")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", {name: "Show amounts"}));
  expect(within(table).getByText("₱26,000.00")).toBeInTheDocument();
  expect(
    within(table).queryByText("Net amount paid", {exact: true}),
  ).not.toBeInTheDocument();

  fireEvent.click(
    screen.getAllByRole("button", {
      name: "View booking BK-001",
    })[0],
  );

  const drawer = screen.getByRole("dialog", {
    name: "Booking BK-001",
  });

  expect(
    within(drawer).getByText("Net amount paid"),
  ).toBeInTheDocument();

  expect(
    screen.queryByText("Net paid after refunds"),
  ).not.toBeInTheDocument();
});

it("shows provider names and formats event type beside the event date", () => {
  const request: AdminBooking["providerRequests"][number] = {
    id: "request-one",
    mainEventId: booking.id,
    providerId: "provider-one",
    providerOwnerId: null,
    providerName: "Test Catering",
    requestType: "catering",
    status: "confirmed",
    packageId: null,
    packageName: null,
    subtotal: 2000,
    downPaymentPercentage: 50,
    downPaymentAmount: 1000,
    paymentId: null,
    paymentStatus: null,
    acceptedAt: null,
    confirmedAt: null,
    completedAt: null,
    rejectedAt: null,
    cancelledAt: null,
    createdAt: null,
    updatedAt: null,
  };

  render(
    <BookingMonitoringClient
      initialPage={{
        ...page,
        bookings: [{
          ...booking,
          eventType: "other",
          providerRequestCount: 1,
          providerRequests: [request],
        }],
      }}
    />,
  );

  expect(screen.getByText("Test Catering")).toBeInTheDocument();
  expect(screen.queryByText("1 provider")).not.toBeInTheDocument();
  expect(screen.getByText(/12:00 PM · Other/)).toBeInTheDocument();
  expect(screen.getByRole("columnheader", {name: "Booking status"})).toBeInTheDocument();
  expect(screen.getByRole("columnheader", {name: "Provider(s)"})).toBeInTheDocument();
});

it.each([
  ["pending", "Awaiting response"],
  ["accepted", "Accepted"],
  ["in_progress", "In progress"],
  ["completed", "Completed"],
  ["rejected", "Rejected"],
  ["cancelled", "Cancelled"],
] as const)(
  "shows the actual provider status %s instead of a confirmed count",
  (status, expectedLabel) => {
    const request: AdminBooking["providerRequests"][number] = {
      id: "request-one",
      mainEventId: booking.id,
      providerId: "provider-one",
      providerOwnerId: null,
      providerName: "Test Catering",
      requestType: "catering",
      status,
      packageId: null,
      packageName: null,
      subtotal: 2000,
      downPaymentPercentage: 50,
      downPaymentAmount: 1000,
      paymentId: null,
      paymentStatus: null,
      acceptedAt: null,
      confirmedAt: null,
      completedAt: null,
      rejectedAt: null,
      cancelledAt: null,
      createdAt: null,
      updatedAt: null,
    };

    const example: AdminBooking = {
      ...booking,
      providerRequestCount: 1,
      confirmedProviderRequestCount: 0,
      pendingProviderRequestCount: 0,
      providerRequests: [request],
    };

    render(
      <BookingMonitoringClient
        initialPage={{...page, bookings: [example]}}
      />,
    );

    const providerCell = screen
      .getByText("Test Catering")
      .closest("td");

    expect(providerCell).not.toBeNull();

    expect(
      within(providerCell!).getByText(expectedLabel),
    ).toBeInTheDocument();

    expect(
      screen.queryByText(/0\s*\/\s*1 confirmed/i),
    ).not.toBeInTheDocument();
  },
);
it("formats the booking drawer event clock using AM/PM", () => {
  render(<BookingMonitoringClient initialPage={{...page, bookings: [{...booking, eventDate: "2026-10-07T00:00:00+08:00", eventTime: "06:38"}]}} />);
  fireEvent.click(screen.getAllByRole("button", {name: "View booking BK-001"})[0]);
  expect(within(screen.getByRole("dialog", {name: "Booking BK-001"})).getByText("October 7, 2026 · 6:38 AM")).toBeInTheDocument();
});
it("keeps an open booking drawer through live searches", async () => {
  vi.useFakeTimers(); render(<BookingMonitoringClient initialPage={{...page, bookings: [booking]}} />);
  fireEvent.click(screen.getAllByRole("button", {name: "View booking BK-001"})[0]);
  fireEvent.change(screen.getByRole("searchbox", {hidden: true}), {target: {value: "b"}});
  await act(async () => {await vi.advanceTimersByTimeAsync(275);});
  expect(screen.getByRole("dialog", {name: "Booking BK-001"})).toBeInTheDocument();
});

it("renders booking status badges as compact single-line rounded badges with concise copy", () => {
  render(
    <BookingMonitoringClient
      initialPage={{
        ...page,
        bookings: [{...booking, status: "needs_provider_replacement"}],
      }}
    />,
  );

  const badgeText = within(screen.getByRole("table")).getByText(
    "Provider rejected",
  );
  const badge = badgeText.parentElement;
  expect(badge?.className).toContain("rounded-md");
  expect(badge?.className).toContain("whitespace-nowrap");
  expect(badge?.className).not.toContain("rounded-pill");
  expect(badge).toHaveAttribute(
    "title",
    "Provider rejected — at least one provider request was rejected or expired.",
  );
});

it("separates Bookings and Cancellations & refunds into tabs with a pending review count", () => {
  render(
    <BookingMonitoringClient
      initialPage={{...page, bookings: [booking]}}
      initialCancellationQueue={{
        skippedMalformedCount: 0,
        items: [
          {
            cancellationRequestId: "cancellation_pending_01",
            providerRequestId: "provider_request_01",
            bookingCode: "BK-PEND-01",
            providerName: "Test Catering",
            customerName: "Ana Reyes",
            customerEmail: "ana@example.test",
            providerRequestStatus: "confirmed",
            cancellationStatus: "submitted",
            policyEvidenceStatus: "policy_backed",
            frozenStage: "preparation_not_started",
            customerReason: "Schedule changed.",
            decisionReason: null,
            calculationStatus: "pending_backend_calculation",
            refundAmountInCentavos: null,
            completedRefundAmountInCentavos: null,
            currency: null,
            paymentStatus: "paid",
            operationStatus: null,
            refundProgress: "none",
            reconciliationRequired: false,
            refundAutomaticCheckState: null,
            canApprove: true,
            canReject: true,
            canProcessRefund: false,
            canRetryRefund: false,
            submittedAt: "2026-10-01T00:00:00Z",
            updatedAt: "2026-10-01T00:00:00Z",
          },
        ],
      }}
    />,
  );

  const bookingsTab = screen.getByRole("tab", {name: /Bookings/});
  const cancellationsTab = screen.getByRole("tab", {
    name: /Cancellations & refunds.*1 need review/,
  });
  expect(bookingsTab).toHaveAttribute("aria-selected", "true");
  expect(cancellationsTab).toHaveAttribute("aria-selected", "false");

  fireEvent.click(cancellationsTab);
  expect(cancellationsTab).toHaveAttribute("aria-selected", "true");
  expect(screen.getByRole("heading", {name: "Cancellations & refunds"})).toBeVisible();
  expect(screen.getAllByText("BK-PEND-01").length).toBeGreaterThan(0);
});

it("provides direct wayfinding to /admin/reports?tab=bookings in the page header", () => {
  show();

  const reportsLink = screen.getByRole("link", {
    name: /View booking reports/i,
  });
  expect(reportsLink).toBeVisible();
  expect(reportsLink).toHaveAttribute("href", "/admin/reports?tab=bookings");
});

it("displays historical completion hold details and reconciles eligible pre-enrollment bookings", async () => {
  const heldRequest: AdminBooking["providerRequests"][number] = {
    id: "request-historical-1",
    mainEventId: booking.id,
    providerId: "provider-one",
    providerOwnerId: "owner-one",
    providerName: "Ormoc Catering",
    requestType: "catering",
    status: "in_progress",
    packageId: "pkg-1",
    packageName: "Birthday Feast",
    subtotal: 13500,
    downPaymentPercentage: 50,
    downPaymentAmount: 6750,
    paymentId: "pay-1",
    paymentStatus: "paid",
    acceptedAt: "2026-11-20T00:00:00Z",
    confirmedAt: "2026-11-20T01:00:00Z",
    completedAt: null,
    rejectedAt: null,
    cancelledAt: null,
    createdAt: "2026-11-20T00:00:00Z",
    updatedAt: "2026-11-25T04:30:00Z",
    completionHold: {
      lifecycleReconciliationRequired: true,
      lifecycleReconciliationReason: "provider_disbursement_enrollment_missing",
      reconciliationRequired: false,
      hasRefundExecutionLock: false,
      balanceEnforcementStatus: "clear",
      remainingBalanceCheckPending: false,
      hasProviderDisbursementEnrollment: false,
      hasActiveCancellation: false,
      canReconcileHistoricalCompletion: true,
    },
  };

  render(
    <BookingMonitoringClient
      initialPage={{
        ...page,
        bookings: [{...booking, status: "in_progress", providerRequests: [heldRequest]}],
      }}
    />,
  );

  fireEvent.click(screen.getAllByRole("button", {name: "View booking BK-001"})[0]);
  const drawer = screen.getByRole("dialog", {name: "Booking BK-001"});
  const holdSection = within(drawer).getByRole("region", {name: "Completion hold details"});
  expect(within(holdSection).getByText(/Missing provider disbursement enrollment/)).toBeVisible();

  const submitButton = within(holdSection).getByRole("button", {
    name: "Complete historical booking",
  });
  expect(submitButton).toBeDisabled();

  fireEvent.click(
    within(holdSection).getByLabelText(/I confirm this historical booking should be marked Completed/),
  );
  expect(submitButton).toBeDisabled();

  const reasonBox = within(holdSection).getByLabelText("Reconciliation decision reason");
  fireEvent.change(reasonBox, {target: {value: "Too short"}});
  expect(submitButton).toBeDisabled();

  const validReason = "Verified full payment and completed event delivery for this historical pre-v1 booking.";
  fireEvent.change(reasonBox, {target: {value: validReason}});
  expect(submitButton).toBeEnabled();

  await act(async () => {
    fireEvent.click(submitButton);
  });

  expect(mocks.reconcile).toHaveBeenCalledWith({
    providerRequestId: "request-historical-1",
    mainEventId: "event-one",
    reason: validReason,
  });
  expect(
    within(holdSection).getByText(
      "Historical booking marked completed under its original settlement contract.",
    ),
  ).toBeVisible();
  expect(mocks.load).toHaveBeenLastCalledWith(
    expect.any(Object),
    {freshStatistics: true},
  );
});

it("explains non-reconcilable completion holds without showing the historical reconciliation button", () => {
  const blockedRequest: AdminBooking["providerRequests"][number] = {
    id: "request-unclassified-1",
    mainEventId: booking.id,
    providerId: "provider-one",
    providerOwnerId: "owner-one",
    providerName: "Ormoc Catering",
    requestType: "catering",
    status: "in_progress",
    packageId: "pkg-1",
    packageName: "Birthday Feast",
    subtotal: 13500,
    downPaymentPercentage: 50,
    downPaymentAmount: 6750,
    paymentId: "pay-1",
    paymentStatus: "paid",
    acceptedAt: "2026-11-20T00:00:00Z",
    confirmedAt: "2026-11-20T01:00:00Z",
    completedAt: null,
    rejectedAt: null,
    cancelledAt: null,
    createdAt: "2026-11-20T00:00:00Z",
    updatedAt: "2026-11-25T04:30:00Z",
    completionHold: {
      lifecycleReconciliationRequired: true,
      lifecycleReconciliationReason: "unclassified",
      reconciliationRequired: false,
      hasRefundExecutionLock: false,
      balanceEnforcementStatus: "clear",
      remainingBalanceCheckPending: false,
      hasProviderDisbursementEnrollment: true,
      hasActiveCancellation: false,
      canReconcileHistoricalCompletion: false,
    },
  };

  render(
    <BookingMonitoringClient
      initialPage={{
        ...page,
        bookings: [{...booking, status: "in_progress", providerRequests: [blockedRequest]}],
      }}
    />,
  );

  fireEvent.click(screen.getAllByRole("button", {name: "View booking BK-001"})[0]);
  const drawer = screen.getByRole("dialog", {name: "Booking BK-001"});
  const holdSection = within(drawer).getByRole("region", {name: "Completion hold details"});
  expect(within(holdSection).getByText("Unclassified lifecycle hold")).toBeVisible();
  expect(
    within(holdSection).queryByRole("button", {name: "Complete historical booking"}),
  ).not.toBeInTheDocument();
});
