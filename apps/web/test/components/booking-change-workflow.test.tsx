import {render, screen, waitFor} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";
import type {
  BookingChangeStatusResponse,
  ProviderChangeAvailabilityInspection,
} from "@feasta/shared-types";

const mockPush = vi.fn();
const mockRefresh = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
}));

vi.mock("@/components/feedback/toast", () => ({
  feastaToast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockCustomerGetStatus = vi.fn();
const mockCustomerWithdraw = vi.fn();
const mockCustomerSubmit = vi.fn();

vi.mock("@/lib/customer/bookings/customer-booking-change-client", () => ({
  getCustomerBookingChangeStatus: (...args: unknown[]) => mockCustomerGetStatus(...args),
  withdrawCustomerBookingChangeRequest: (...args: unknown[]) => mockCustomerWithdraw(...args),
  submitCustomerBookingChangeRequest: (...args: unknown[]) => mockCustomerSubmit(...args),
  createCustomerBookingChangeIdempotencyKey: () => "cust_bchg_test_key_0001",
}));

vi.mock("@/components/customer/bookings/provider-date-picker", () => ({
  ProviderDatePicker: ({value, onChange}: {value: string; onChange: (next: string) => void}) => (
    <input
      aria-label="Mock provider date picker"
      value={value}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  ),
}));

const mockProviderGetStatus = vi.fn();
const mockInspectAvailability = vi.fn();
const mockAcceptChange = vi.fn();
const mockDeclineChange = vi.fn();
const mockSetDateCapacityOverride = vi.fn();
const mockUpdateAvailability = vi.fn();

vi.mock("@/lib/provider/bookings/provider-booking-change-client", () => ({
  getProviderBookingChangeStatus: (...args: unknown[]) => mockProviderGetStatus(...args),
  inspectProviderChangeRequestAvailability: (...args: unknown[]) => mockInspectAvailability(...args),
  acceptProviderRequestChangeRequest: (...args: unknown[]) => mockAcceptChange(...args),
  declineProviderRequestChangeRequest: (...args: unknown[]) => mockDeclineChange(...args),
  setProviderDateCapacityOverride: (...args: unknown[]) => mockSetDateCapacityOverride(...args),
}));

vi.mock("@/lib/provider/availability/provider-availability-client", () => ({
  updateProviderAvailability: (...args: unknown[]) => mockUpdateAvailability(...args),
}));

vi.mock("@/lib/messaging/messaging-client", () => ({
  openProviderRequestChat: vi.fn().mockResolvedValue({chatRoomId: "room_001"}),
}));

import {CustomerBookingChangeDialog} from "@/components/customer/bookings/customer-booking-change-dialog";
import {CustomerBookingChangeStatus} from "@/components/customer/bookings/customer-booking-change-status";
import {ProviderBookingChangeReviewPanel} from "@/components/provider/bookings/provider-booking-change-review-panel";
import {resolveNotificationDestination} from "@/lib/notifications/notification-destination";
import {
  formatManilaTime,
  formatManilaTimeRange,
  formatTwelveHourToTwentyFourHour,
  parseTwentyFourHourToTwelveHour,
} from "@/lib/presentation/event-time";

const baseStatus: BookingChangeStatusResponse = {
  providerRequestId: "req_confirmed_001",
  mainEventId: "evt_confirmed_001",
  providerId: "provider_001",
  providerName: "Casa Fiesta Catering",
  serviceTier: "full_service",
  isMultiProvider: false,
  eligible: true,
  ineligibleReason: null,
  ineligibleMessage: null,
  approvedChangeCount: 0,
  maxApprovedChanges: 2,
  remainingChangesAllowed: 2,
  currentDetails: {
    eventDate: "2026-12-31",
    eventTime: "18:00",
    eventEndTime: "21:00",
    eventLocation: "Ormoc City",
    eventAddress: "123 Real St",
    specialRequest: "",
  },
  providerServiceAreas: ["Ormoc City", "Tacloban City"],
  activeRequest: null,
  latestRequest: null,
  history: [],
};

describe("Booking change notification routing", () => {
  it("routes provider booking_change_requested notifications directly to the booking drawer", () => {
    expect(
      resolveNotificationDestination("provider", {
        type: "booking_change_requested",
        relatedCollection: "providerRequests",
        relatedId: "req_confirmed_001",
      }),
    ).toBe("/provider/bookings?request=req_confirmed_001");
  });
});

describe("CustomerBookingChangeStatus", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders Request booking change for confirmed eligible booking", async () => {
    mockCustomerGetStatus.mockResolvedValueOnce(baseStatus);
    const onOpenDialog = vi.fn();

    render(
      <CustomerBookingChangeStatus
        providerRequestId="req_confirmed_001"
        requestStatus="confirmed"
        triggerId="change-trigger"
        canMessageProvider
        onOpenDialog={onOpenDialog}
        onMessageProvider={vi.fn()}
        onStatusChanged={vi.fn()}
      />,
    );

    const button = await screen.findByRole("button", {name: /Request booking change/i});
    await userEvent.click(button);
    expect(onOpenDialog).toHaveBeenCalledWith(baseStatus);
  });

  it("shows declined recovery card with reassuring copy, Choose another date, and Message Provider", async () => {
    const declinedStatus: BookingChangeStatusResponse = {
      ...baseStatus,
      latestRequest: {
        id: "bchg_declined_1",
        providerRequestId: "req_confirmed_001",
        mainEventId: "evt_confirmed_001",
        providerId: "provider_001",
        customerId: "cust_001",
        status: "declined",
        reason: "Accidentally selected Dec 31 instead of Dec 30.",
        changedFields: ["eventDate"],
        previousDetails: baseStatus.currentDetails,
        requestedDetails: {...baseStatus.currentDetails, eventDate: "2026-12-30"},
        declineReason: "Fully booked on December 30 for another wedding.",
        providerNote: null,
        submittedAt: "2026-12-11T05:00:00.000Z",
        reviewedAt: "2026-12-11T06:00:00.000Z",
        withdrawnAt: null,
        updatedAt: "2026-12-11T06:00:00.000Z",
        initialAvailabilityStatus: "conflict_detected",
        initialAvailabilityIssueCodes: ["MAX_EVENTS_REACHED"],
      },
    };
    mockCustomerGetStatus.mockResolvedValueOnce(declinedStatus);

    const onOpenDialog = vi.fn();
    const onMessageProvider = vi.fn();

    render(
      <CustomerBookingChangeStatus
        providerRequestId="req_confirmed_001"
        requestStatus="confirmed"
        triggerId="change-trigger"
        canMessageProvider
        onOpenDialog={onOpenDialog}
        onMessageProvider={onMessageProvider}
        onStatusChanged={vi.fn()}
      />,
    );

    expect(await screen.findByText(/Booking change request declined/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Fully booked on December 30 for another wedding\./i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Your original confirmed booking for .* remains active and unchanged\./i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/your account is being rejected/i)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", {name: /Choose another date/i}));
    expect(onOpenDialog).toHaveBeenCalledWith(declinedStatus);

    await userEvent.click(screen.getByRole("button", {name: /Message Provider/i}));
    expect(onMessageProvider).toHaveBeenCalledTimes(1);
  });
});

describe("ProviderBookingChangeReviewPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("blocks Accept when capacity is full, then unlocks Accept after inline per-date capacity override", async () => {
    const pendingReq = {
      id: "bchg_pending_1",
      providerRequestId: "req_confirmed_001",
      mainEventId: "evt_confirmed_001",
      providerId: "provider_001",
      customerId: "cust_001",
      status: "pending" as const,
      reason: "Accidentally selected Dec 31 instead of Dec 30.",
      changedFields: ["eventDate" as const],
      previousDetails: baseStatus.currentDetails,
      requestedDetails: {...baseStatus.currentDetails, eventDate: "2026-12-30"},
      declineReason: null,
      providerNote: null,
      submittedAt: "2026-12-11T05:00:00.000Z",
      reviewedAt: null,
      withdrawnAt: null,
      updatedAt: "2026-12-11T05:00:00.000Z",
      initialAvailabilityStatus: "conflict_detected" as const,
      initialAvailabilityIssueCodes: ["MAX_EVENTS_REACHED"],
    };

    const fullInspection: ProviderChangeAvailabilityInspection = {
      changeRequestId: "bchg_pending_1",
      providerRequestId: "req_confirmed_001",
      requestedDateKey: "2026-12-30",
      canAcceptNow: false,
      requiresLeadTimeAck: false,
      sameDateEdit: false,
      occupancy: {
        onlineEventCount: 1,
        walkInCount: 0,
        specialOfferHoldCount: 0,
        occupiedSlots: 1,
        dailyCapacity: 1,
        defaultDailyCapacity: 1,
        dateCapacityOverride: null,
      },
      issues: [
        {
          code: "MAX_EVENTS_REACHED",
          field: "eventDate",
          message: "This provider has reached daily booking capacity.",
          fixType: "increase_capacity",
          blocksAcceptance: true,
        },
      ],
      deadlineImpact: {
        previousEventStartAt: "2026-12-31T10:00:00.000Z",
        newEventStartAt: "2026-12-30T10:00:00.000Z",
        previousRemainingBalanceDueAt: null,
        newRemainingBalanceDueAt: null,
        previousHardPaymentDeadlineAt: null,
        newHardPaymentDeadlineAt: null,
        previousCancellationCutoffAt: null,
        newCancellationCutoffAt: null,
        arrangedBalanceClamped: false,
      },
      providerSettings: {
        availabilitySettingsRevision: 3,
        maxEventsPerDay: 1,
        acceptsMultipleEventsPerDay: false,
        operatingDays: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"],
        bookingLeadTimeDays: 1,
        isRequestedDateBlocked: false,
      },
    };

    const availableInspection: ProviderChangeAvailabilityInspection = {
      ...fullInspection,
      canAcceptNow: true,
      occupancy: {
        ...fullInspection.occupancy,
        dailyCapacity: 2,
        dateCapacityOverride: 2,
      },
      issues: [],
    };

    mockProviderGetStatus.mockResolvedValue({
      ...baseStatus,
      activeRequest: pendingReq,
      latestRequest: pendingReq,
    });
    mockInspectAvailability
      .mockResolvedValueOnce(fullInspection)
      .mockResolvedValueOnce(availableInspection);
    mockSetDateCapacityOverride.mockResolvedValueOnce({
      providerId: "provider_001",
      date: "2026-12-30",
      dateCapacityOverride: 2,
      effectiveCapacity: 2,
      defaultDailyCapacity: 1,
      occupiedSlots: 1,
    });

    render(
      <ProviderBookingChangeReviewPanel
        providerRequestId="req_confirmed_001"
        bookingStatus="confirmed"
        activeChangeRequestId="bchg_pending_1"
        onChangeResolved={vi.fn()}
      />,
    );

    const acceptBtn = await screen.findByRole("button", {name: /Accept change/i});
    expect(acceptBtn).toBeDisabled();

    const saveCapacityBtn = screen.getByRole("button", {name: /Save capacity for this date/i});
    await userEvent.click(saveCapacityBtn);

    await waitFor(() => {
      expect(mockSetDateCapacityOverride).toHaveBeenCalledWith({
        date: "2026-12-30",
        maxEvents: 2,
      });
    });

    await waitFor(() => {
      expect(screen.getByRole("button", {name: /Accept change/i})).not.toBeDisabled();
    });
  });
});

describe("Standard Manila time (12-hour AM/PM) in Request Booking Change", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("converts 24-hour storage clock to 12-hour standard Manila time and back accurately", () => {
    expect(formatManilaTime("00:05")).toBe("12:05 AM PHT");
    expect(formatManilaTime("12:00")).toBe("12:00 PM PHT");
    expect(formatManilaTime("18:30")).toBe("6:30 PM PHT");
    expect(formatManilaTimeRange("18:00", "21:00")).toBe("6:00 PM–9:00 PM PHT");

    expect(parseTwentyFourHourToTwelveHour("00:00")).toEqual({
      hour12: 12,
      minute: 0,
      period: "AM",
    });
    expect(
      formatTwelveHourToTwentyFourHour({hour12: 12, minute: 0, period: "AM"}),
    ).toBe("00:00");
    expect(
      formatTwelveHourToTwentyFourHour({hour12: 4, minute: 30, period: "PM"}),
    ).toBe("16:30");
  });

  it("uses 12-hour Manila time selects instead of military time inputs and submits canonical HH:MM", async () => {
    mockCustomerSubmit.mockResolvedValueOnce({
      changeRequest: {
        id: "bchg_time_1",
      },
      advisoryAvailability: {
        status: "available",
        issueCodes: [],
        message: "Change request sent.",
      },
    });
    const onSubmitted = vi.fn();
    const onClose = vi.fn();

    render(
      <CustomerBookingChangeDialog
        statusData={baseStatus}
        onClose={onClose}
        onSubmitted={onSubmitted}
      />,
    );

    expect(screen.getByText(/6:00 PM–9:00 PM PHT/i)).toBeInTheDocument();
    expect(screen.queryByText(/18:00/)).not.toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", {name: /Also update event time, venue, or notes/i}),
    );

    expect(document.querySelector('input[type="time"]')).toBeNull();
    const startHour = screen.getByLabelText("Event Start Time hour") as HTMLSelectElement;
    const startMinute = screen.getByLabelText("Event Start Time minute") as HTMLSelectElement;
    const startPeriod = screen.getByLabelText("Event Start Time AM or PM") as HTMLSelectElement;

    expect(startHour.value).toBe("6");
    expect(startMinute.value).toBe("0");
    expect(startPeriod.value).toBe("PM");

    await userEvent.selectOptions(startHour, "4");
    await userEvent.selectOptions(startMinute, "30");
    await userEvent.selectOptions(startPeriod, "PM");

    await userEvent.type(
      screen.getByLabelText(/Reason for change/i),
      "Moving the dinner start time earlier to 4:30 PM.",
    );

    await userEvent.click(screen.getByRole("button", {name: /Send change request/i}));

    await waitFor(() => {
      expect(mockCustomerSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          providerRequestId: "req_confirmed_001",
          requestedChanges: {eventTime: "16:30"},
        }),
      );
    });
  });

  it("shows both Estimated Drop-Off Time and end time (from–to) for drop_off bookings and validates end > start", async () => {
    mockCustomerSubmit.mockResolvedValueOnce({
      changeRequest: {id: "bchg_dropoff_1"},
      advisoryAvailability: {
        status: "available",
        issueCodes: [],
        message: "Change request sent.",
      },
    });

    const dropOffStatus: BookingChangeStatusResponse = {
      ...baseStatus,
      serviceTier: "drop_off",
      currentDetails: {
        ...baseStatus.currentDetails,
        eventTime: "10:30",
        eventEndTime: "11:00",
      },
    };

    render(
      <CustomerBookingChangeDialog
        statusData={dropOffStatus}
        onClose={vi.fn()}
        onSubmitted={vi.fn()}
      />,
    );

    expect(screen.getByText(/10:30 AM–11:00 AM PHT/i)).toBeInTheDocument();

    await userEvent.click(
      screen.getByRole("button", {name: /Also update event time, venue, or notes/i}),
    );

    const dropStartHour = screen.getByLabelText("Estimated Drop-Off Time hour") as HTMLSelectElement;
    const dropStartMin = screen.getByLabelText("Estimated Drop-Off Time minute") as HTMLSelectElement;
    const dropStartPeriod = screen.getByLabelText(
      "Estimated Drop-Off Time AM or PM",
    ) as HTMLSelectElement;
    const dropEndHour = screen.getByLabelText(
      "Estimated drop-off end time hour",
    ) as HTMLSelectElement;
    const dropEndMin = screen.getByLabelText(
      "Estimated drop-off end time minute",
    ) as HTMLSelectElement;
    const dropEndPeriod = screen.getByLabelText(
      "Estimated drop-off end time AM or PM",
    ) as HTMLSelectElement;

    expect(dropStartHour.value).toBe("10");
    expect(dropStartMin.value).toBe("30");
    expect(dropStartPeriod.value).toBe("AM");
    expect(dropEndHour.value).toBe("11");
    expect(dropEndMin.value).toBe("0");
    expect(dropEndPeriod.value).toBe("AM");

    // Set start to 1:00 PM while end is still 11:00 AM -> must show validation error
    await userEvent.selectOptions(dropStartHour, "1");
    await userEvent.selectOptions(dropStartMin, "0");
    await userEvent.selectOptions(dropStartPeriod, "PM");

    await userEvent.type(
      screen.getByLabelText(/Reason for change/i),
      "Moving drop-off delivery window to early afternoon.",
    );
    await userEvent.click(screen.getByRole("button", {name: /Send change request/i}));

    expect(
      await screen.findByText(/End time must be later than the start time\./i),
    ).toBeInTheDocument();
    expect(mockCustomerSubmit).not.toHaveBeenCalled();

    // Now set end to 1:30 PM -> submits both canonical HH:MM values
    await userEvent.selectOptions(dropEndHour, "1");
    await userEvent.selectOptions(dropEndMin, "30");
    await userEvent.selectOptions(dropEndPeriod, "PM");

    await userEvent.click(screen.getByRole("button", {name: /Send change request/i}));

    await waitFor(() => {
      expect(mockCustomerSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          requestedChanges: {eventTime: "13:00", eventEndTime: "13:30"},
        }),
      );
    });
  });
});
