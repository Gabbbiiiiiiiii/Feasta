import type {BookingChangeStatusResponse} from "@feasta/shared-types";
import {render, screen} from "@testing-library/react";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  customerGetChangeStatus: vi.fn(),
  providerGetChangeStatus: vi.fn(),
  cancelOptions: vi.fn(),
  cancelStatus: vi.fn(),
  replace: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/customer/messages",
  useRouter: () => ({replace: mocks.replace, push: mocks.push, refresh: mocks.refresh}),
}));

vi.mock("@/lib/customer/bookings/customer-booking-change-client", () => ({
  getCustomerBookingChangeStatus: (...args: unknown[]) => mocks.customerGetChangeStatus(...args),
  withdrawCustomerBookingChangeRequest: vi.fn(),
}));

vi.mock("@/lib/provider/bookings/provider-booking-change-client", () => ({
  getProviderBookingChangeStatus: (...args: unknown[]) => mocks.providerGetChangeStatus(...args),
  inspectProviderChangeRequestAvailability: vi.fn(),
  acceptProviderRequestChangeRequest: vi.fn(),
  declineProviderRequestChangeRequest: vi.fn(),
  setProviderDateCapacityOverride: vi.fn(),
}));

vi.mock("@/lib/customer/bookings/customer-cancellation-client", () => ({
  getCustomerProviderRequestCancellationOptions: (...args: unknown[]) => mocks.cancelOptions(...args),
  getCustomerProviderRequestCancellationStatus: (...args: unknown[]) => mocks.cancelStatus(...args),
}));

vi.mock("@/lib/customer/messages/customer-chat-client", () => ({
  CUSTOMER_CHAT_MESSAGE_MAX_LENGTH: 4_000,
  sendCustomerChatMessage: vi.fn(),
  markCustomerChatRoomRead: vi.fn().mockResolvedValue({chatRoomId: "room_1", changed: false}),
  subscribeToCustomerChatMessages: vi.fn().mockResolvedValue(() => {}),
}));

vi.mock("@/app/customer/messages/actions", () => ({
  loadCustomerChatRoomsAction: vi.fn(),
  loadCustomerChatRoomAction: vi.fn(),
  loadCustomerChatMessagesAction: vi.fn(),
}));

vi.mock("@/components/feedback/toast", () => ({
  feastaToast: {success: vi.fn(), error: vi.fn()},
}));

import {CustomerMessagesClient} from "@/app/customer/messages/customer-messages-client";
import {CustomerBookingCancellationStatus} from "@/components/customer/bookings/customer-booking-cancellation-status";
import {CustomerBookingChangeStatus} from "@/components/customer/bookings/customer-booking-change-status";
import {CustomerBookingProviderRequestCard} from "@/components/customer/bookings/customer-booking-provider-request-card";
import {CustomerCancellationAction} from "@/components/customer/bookings/customer-cancellation-action";
import {normalizeCustomerBookingTimelineData} from "@/lib/customer/bookings/customer-booking-timeline-normalizer";
import type {CustomerBookingProviderRequest} from "@/lib/customer/bookings/customer-booking-types";
import {resolveCustomerNotificationDestination} from "@/lib/customer/notifications/customer-notification-destination";
import {resolveNotificationDestination} from "@/lib/notifications/notification-destination";

const changeHistoryStatus: BookingChangeStatusResponse = {
  providerRequestId: "req_001",
  mainEventId: "evt_001",
  providerId: "prov_001",
  providerName: "Casa Fiesta Catering",
  serviceTier: "full_service",
  isMultiProvider: false,
  eligible: true,
  ineligibleReason: null,
  ineligibleMessage: null,
  approvedChangeCount: 1,
  maxApprovedChanges: 2,
  remainingChangesAllowed: 1,
  currentDetails: {
    eventDate: "2026-12-27",
    eventTime: "16:00",
    eventEndTime: "20:00",
    eventLocation: "Ormoc City",
    eventAddress: "123 Real St",
    specialRequest: "",
  },
  providerServiceAreas: ["Ormoc City"],
  activeRequest: null,
  latestRequest: {
    id: "bchg_hist_1",
    providerRequestId: "req_001",
    mainEventId: "evt_001",
    providerId: "prov_001",
    customerId: "cust_001",
    customerName: "Ana Reyes",
    status: "approved",
    reason: "Family guest travel delayed by one week.",
    changedFields: ["eventDate"],
    previousDetails: {
      eventDate: "2026-12-20",
      eventTime: "16:00",
      eventEndTime: "20:00",
      eventLocation: "Ormoc City",
      eventAddress: "123 Real St",
      specialRequest: "",
    },
    requestedDetails: {
      eventDate: "2026-12-27",
      eventTime: "16:00",
      eventEndTime: "20:00",
      eventLocation: "Ormoc City",
      eventAddress: "123 Real St",
      specialRequest: "",
    },
    declineReason: null,
    providerNote: "Happy to adjust.",
    reviewedBy: "prov_owner_1",
    reviewedByName: "Casa Fiesta Catering",
    updatedBookingStatus: "confirmed",
    submittedAt: "2026-12-10T02:00:00.000Z",
    reviewedAt: "2026-12-10T05:30:00.000Z",
    withdrawnAt: null,
    updatedAt: "2026-12-10T05:30:00.000Z",
    initialAvailabilityStatus: "available",
    initialAvailabilityIssueCodes: [],
  },
  history: [
    {
      id: "bchg_hist_1",
      providerRequestId: "req_001",
      mainEventId: "evt_001",
      providerId: "prov_001",
      customerId: "cust_001",
      customerName: "Ana Reyes",
      status: "approved",
      reason: "Family guest travel delayed by one week.",
      changedFields: ["eventDate"],
      previousDetails: {
        eventDate: "2026-12-20",
        eventTime: "16:00",
        eventEndTime: "20:00",
        eventLocation: "Ormoc City",
        eventAddress: "123 Real St",
        specialRequest: "",
      },
      requestedDetails: {
        eventDate: "2026-12-27",
        eventTime: "16:00",
        eventEndTime: "20:00",
        eventLocation: "Ormoc City",
        eventAddress: "123 Real St",
        specialRequest: "",
      },
      declineReason: null,
      providerNote: "Happy to adjust.",
      reviewedBy: "prov_owner_1",
      reviewedByName: "Casa Fiesta Catering",
      updatedBookingStatus: "confirmed",
      submittedAt: "2026-12-10T02:00:00.000Z",
      reviewedAt: "2026-12-10T05:30:00.000Z",
      withdrawnAt: null,
      updatedAt: "2026-12-10T05:30:00.000Z",
      initialAvailabilityStatus: "available",
      initialAvailabilityIssueCodes: [],
    },
  ],
};

describe("Phase 3 — Findings 7, 8 & 9 (Rescheduling, Cancellations & Chat Bridge)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("Finding 7: renders full rescheduling transaction audit history including post-confirmation statuses", async () => {
    mocks.customerGetChangeStatus.mockResolvedValueOnce(changeHistoryStatus);

    render(
      <CustomerBookingChangeStatus
        providerRequestId="req_001"
        requestStatus="completed"
        hasChangeHistory
        triggerId="chg-trigger"
        canMessageProvider={false}
        onOpenDialog={vi.fn()}
        onMessageProvider={vi.fn()}
        onStatusChanged={vi.fn()}
      />,
    );

    expect(await screen.findByText(/Rescheduling & change history \(1\)/i)).toBeVisible();
    expect(screen.getByText(/Ana Reyes/)).toBeInTheDocument();
    expect(screen.getByText(/Family guest travel delayed by one week\./)).toBeInTheDocument();
    expect(screen.getByText(/Updated booking status:/i)).toBeInTheDocument();
  });

  it("Finding 7: normalizes booking_change timeline entries instead of dropping types to null", () => {
    const entry = normalizeCustomerBookingTimelineData("t1", {
      type: "booking_change_approved",
      title: "Booking Change Approved",
      description: "Casa Fiesta approved moving the date.",
      createdByRole: "provider",
      createdAt: "2026-12-10T05:30:00.000Z",
    });
    expect(entry).not.toBeNull();
    expect(entry?.type).toBe("booking_change_approved");
    expect(entry?.title).toBe("Booking Change Approved");
  });

  it("Finding 8: displays inline cutoff-passed banner before clicking Cancellation options (Decision 3A)", async () => {
    mocks.cancelOptions.mockResolvedValueOnce({
      providerRequestId: "req_cutoff_1",
      cancellationAllowed: false,
      reasonCode: "CANCELLATION_CUTOFF_PASSED",
      cancellationCutoffAt: "2026-12-18T06:00:00.000Z",
      cancellationCutoffHours: 48,
      activeCancellation: null,
      policy: null,
      refundPreview: null,
    });

    render(
      <CustomerCancellationAction
        providerRequestId="req_cutoff_1"
        providerName="Casa Fiesta"
        triggerId="cancel-trigger"
        onOpen={vi.fn()}
      />,
    );

    expect(await screen.findByText("Cancellation closed — cutoff passed")).toBeVisible();
    expect(screen.getByRole("button", {name: /Cancellation status for Casa Fiesta/i})).toBeVisible();
  });

  it("Finding 8: hides Cancellation options on already-cancelled requests and shows cancellation reference/reason", async () => {
    mocks.cancelStatus.mockResolvedValueOnce({
      providerRequestId: "req_cancel_1",
      cancellation: {
        cancellationRequestId: "cr_ref_12345",
        status: "rejected",
        policyEvidenceStatus: "policy_backed",
        frozenStage: "preparation_started",
        manualReviewRequired: false,
        decisionStatus: "rejected",
        reason: "Schedule conflict with family event.",
        decisionReason: "Preparation has already been finalized.",
        refund: {status: "none", amountInCentavos: null, completedAmountInCentavos: null, currency: null},
        submittedAt: "2026-12-10T01:00:00.000Z",
        updatedAt: "2026-12-10T02:00:00.000Z",
      },
    });

    const cancelledReq = {
      id: "req_cancel_1",
      providerRequestId: "req_cancel_1",
      mainEventId: "evt_001",
      providerId: "prov_001",
      providerName: "Casa Fiesta",
      type: "catering",
      packageId: "pkg_1",
      packageName: "Fiesta Package",
      services: [],
      amount: 10000,
      downPaymentAmount: 5000,
      downPaymentPercentage: 50,
      remainingBalance: 5000,
      status: "cancelled",
      paymentStatus: "refunded",
      paymentId: null,
      settlementStatus: null,
      grossSettledAmountInCentavos: null,
      outstandingAmountInCentavos: null,
      remainingBalanceStatus: null,
      remainingBalanceDueAt: null,
      remainingBalanceGraceEndsAt: null,
      rejectionReason: null,
      cancellationReason: "Schedule conflict with family event.",
      requestedAt: null,
      respondedAt: null,
      acceptedAt: null,
      rejectedAt: null,
      replacementStatus: null,
      confirmedAt: null,
      paidAt: null,
      refundedAt: null,
      completedAt: null,
      cancelledAt: "2026-12-10T02:00:00.000Z",
      expiresAt: null,
      checkoutOptions: [],
      reviewStatus: "unavailable",
    } as CustomerBookingProviderRequest;

    render(
      <CustomerBookingProviderRequestCard
        request={cancelledReq}
        cancellationAction={<button type="button">Cancellation options</button>}
        cancellationStatus={
          <CustomerBookingCancellationStatus
            providerRequestId="req_cancel_1"
            providerName="Casa Fiesta"
          />
        }
      />,
    );

    expect(screen.queryByRole("button", {name: "Cancellation options"})).not.toBeInTheDocument();
    expect(await screen.findByText(/cr_ref_12345/)).toBeVisible();
    expect(screen.getByText(/Preparation has already been finalized\./)).toBeVisible();
  });

  it("Finding 8: routes provider cancellation and customer refund notifications cleanly", () => {
    expect(
      resolveNotificationDestination("provider", {
        type: "booking",
        relatedCollection: "providerRequests",
        relatedId: "req_cancel_1",
      }),
    ).toBe("/provider/bookings?request=req_cancel_1");

    expect(
      resolveCustomerNotificationDestination({
        type: "payment",
        relatedCollection: "providerRequests",
        relatedId: "req_cancel_1",
      }),
    ).toBe("/customer/payments");
  });

  it("Finding 9 (Decision 1A): displays formal transaction reminder and Open booking link inside active chat", () => {
    const selectedRoom = {
      id: "room_1",
      context: {
        providerRequestId: "req_001",
        mainEventId: "evt_001",
        requestType: "catering" as const,
        requestStatus: "confirmed" as const,
        providerBusinessName: "Casa Fiesta Catering",
        eventType: "wedding",
        eventDate: "2026-12-27T10:00:00.000Z",
        serviceSummary: "Fiesta Package",
      },
      lastMessage: "Hi",
      lastMessageAt: "2026-12-10T02:00:00.000Z",
      lastMessageFrom: "customer" as const,
      unreadCount: 0,
      isActive: true,
      canSendMessages: true,
      createdAt: "2026-12-09T02:00:00.000Z",
      updatedAt: "2026-12-10T02:00:00.000Z",
    };

    render(
      <CustomerMessagesClient
        initialFilters={{pageSize: 10, cursor: null}}
        initialPage={{rooms: [selectedRoom], nextCursor: null, hasMore: false, skippedMalformedCount: 0}}
        initialRoom={selectedRoom}
        initialMessages={{chatRoomId: "room_1", messages: [], nextCursor: null, hasMore: false, skippedMalformedCount: 0}}
        initialSelectionError={false}
      />,
    );

    expect(screen.getByText(/Messages are for coordination only/i)).toBeVisible();
    const link = screen.getByRole("link", {name: /Open booking/i});
    expect(link).toHaveAttribute("href", "/customer/bookings/evt_001");
  });
});
