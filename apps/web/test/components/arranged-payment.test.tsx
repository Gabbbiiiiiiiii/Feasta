import {render, screen} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

const respondToArrangedPayment = vi.hoisted(() => vi.fn());
vi.mock("@/lib/payments/arranged-payment-client", () => ({
  respondToArrangedPayment,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({refresh: vi.fn()}),
}));

import {ProviderArrangedPayment} from "@/app/provider/requests/provider-arranged-payment";
import {ProviderRequestDetailDrawer} from "@/app/provider/requests/provider-request-detail-drawer";
import {CustomerArrangedPayment} from "@/components/customer/bookings/customer-arranged-payment";
import {CustomerBookingPaymentAction} from "@/components/customer/bookings/customer-booking-payment-action";
import {BookingPolicySummary} from "@/components/shared/booking-policy-summary";
import {customerInitialPaymentEligibility} from "@/lib/customer/bookings/customer-booking-initial-payment-eligibility";
import {computeSandboxDirectSplitDisplay} from "@/lib/customer/payments/sandbox-direct-split";
import {arrangedPaymentView, isFlexibleArrangedPayment} from "@/lib/payments/arranged-payment-view";
import {bookingPolicyV3Presentation} from "@/lib/payments/booking-policy-v3-presentation";
import {
  cateringPaymentPresentation,
  providerInitialPaymentPresentation,
} from "@/lib/provider/requests/provider-request-payment-presentation";
import type {CustomerBookingDetails} from "@/lib/customer/bookings/customer-booking-types";
import type {ProviderRequestListItem} from "@/lib/provider/requests/provider-request-types";

const FUTURE_INITIAL_ISO = "2027-05-10T09:00:00.000Z"; // 2027-05-10 17:00 Manila
const FUTURE_BALANCE_ISO = "2027-05-14T10:00:00.000Z"; // 2027-05-14 18:00 Manila
const FUTURE_CUTOFF_ISO = "2027-05-15T10:00:00.000Z"; // 2027-05-15 18:00 Manila (T-48h)
const FUTURE_PREP_ISO = "2027-05-16T10:00:00.000Z"; // T-24h
const FUTURE_EVENT_ISO = "2027-05-17T10:00:00.000Z"; // T-0 (18:00 Manila)
const FUTURE_EVENT_END_ISO = "2027-05-17T14:00:00.000Z"; // 22:00 Manila
const SUBMITTED_ISO = "2027-05-05T02:00:00.000Z";

function makeProviderRequest(overrides: Partial<ProviderRequestListItem> = {}): ProviderRequestListItem {
  return {
    id: "req_sophia_1",
    mainEventId: "evt_sophia_1",
    providerId: "prov_gabriel",
    type: "catering",
    status: "pending",
    customer: {
      id: "cust_sophia",
      name: "Sophia Santos",
      email: "sophia@example.com",
      phoneNumber: "09171234567",
    },
    package: {id: "pkg_fiesta", name: "Fiesta Buffet"},
    services: [],
    event: {
      eventType: "birthday",
      eventDate: "2027-05-17T00:00:00.000Z",
      eventTime: "18:00",
      guestCount: 100,
      venueAddress: "123 Rizal St",
      city: "Ormoc",
      notes: null,
    },
    amount: 5000,
    downPaymentAmount: 2500,
    paymentPolicy: "deposit_then_balance",
    downPaymentPercentage: 50,
    commissionAmount: 100,
    providerNetAmount: 5000,
    isCustomerPaidFee: true,
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossAmountInCentavos: 510_000,
    rejectionReason: null,
    createdAt: SUBMITTED_ISO,
    updatedAt: SUBMITTED_ISO,
    respondedAt: null,
    canOfferArrangedPayment: true,
    arrangedBalanceCutoffAt: FUTURE_CUTOFF_ISO,
    arrangedAcceptanceCutoffAt: FUTURE_PREP_ISO,
    arrangedPayment: null,
    ...overrides,
  };
}

function makeAcceptedFirestoreRecordV1(paymentPolicy: "deposit_then_balance" | "full_payment") {
  const depositEligible = paymentPolicy === "deposit_then_balance";
  const reason = depositEligible ? "deposit_eligible" : "package_full_payment";
  const agreement = {
    schemaVersion: 1,
    timingSchemaVersion: 3,
    channel: "booking_submission",
    initialPaymentEligibilitySchemaVersion: 2,
    customerId: "cust_sophia",
    providerId: "prov_gabriel",
    depositEligible,
    eligibilityReason: reason,
    grossAmountInCentavos: 3_000_000,
    requiredUpfrontAmountInCentavos: depositEligible ? 1_500_000 : 3_000_000,
    remainingBalanceInCentavos: depositEligible ? 1_500_000 : 0,
    agreedAt: SUBMITTED_ISO,
    eventStartAt: FUTURE_EVENT_ISO,
    depositEligibilityCutoffAt: "2027-05-14T10:00:00.000Z",
    remainingBalanceDueAt: FUTURE_CUTOFF_ISO,
    hardPaymentDeadlineAt: FUTURE_PREP_ISO,
    preparationStartsAt: FUTURE_PREP_ISO,
  };
  const eligibility = {
    authorityTimeSource: "booking_submission",
    submittedAt: SUBMITTED_ISO,
    evaluatedAt: SUBMITTED_ISO,
    eventStartAt: FUTURE_EVENT_ISO,
    depositAllowed: true,
    depositMinimumNoticeHours: 72,
    depositEligible,
    mode: depositEligible ? "minimum_or_full" : "full_only",
    reason,
  };
  const arrangedPaymentOffer = {
    schemaVersion: 1,
    id: "11111111-1111-4111-8111-111111111111",
    status: "accepted" as const,
    grossInCentavos: 3_000_000,
    upfrontInCentavos: 500_000,
    initialDueAt: FUTURE_INITIAL_ISO,
    balanceDueAt: FUTURE_BALANCE_ISO,
  };
  const arrangedHard = new Date(Date.parse(FUTURE_BALANCE_ISO) + 24 * 3_600_000).toISOString();
  const data: Record<string, unknown> = {
    providerRequestId: "req_sophia_1",
    mainEventId: "evt_sophia_1",
    bookingId: "evt_sophia_1",
    customerId: "cust_sophia",
    providerId: "prov_gabriel",
    type: "catering",
    status: "waiting_for_down_payment",
    amount: 30000,
    downPaymentAmount: depositEligible ? 15000 : 30000,
    remainingBalance: depositEligible ? 15000 : 0,
    initialPaymentEligibilitySchemaVersion: 2,
    initialPaymentEligibility: eligibility,
    remainingBalanceTimingSchemaVersion: 3,
    balanceDueHoursBeforeEvent: 48,
    eventStartAt: FUTURE_EVENT_ISO,
    depositEligibilityCutoffAt: "2027-05-14T10:00:00.000Z",
    remainingBalanceDueAt: FUTURE_BALANCE_ISO,
    hardPaymentDeadlineAt: arrangedHard,
    preparationStartsAt: FUTURE_PREP_ISO,
    bookingLifecyclePolicySnapshot: {
      schemaVersion: 3,
      providerStartsManually: false,
      requiresFullPayment: true,
      autoStartAtScheduledTime: true,
      providerConfirmsCompletion: true,
    },
    bookingPaymentAgreement: agreement,
    financialSnapshot: {
      schemaVersion: 1,
      currency: "PHP",
      grossAmountInCentavos: 3_000_000,
      requiredUpfrontAmountInCentavos: 500_000,
      remainingBalanceInCentavos: 2_500_000,
    },
    arrangedPaymentOffer,
  };
  const parent: Record<string, unknown> = {
    mainEventId: "evt_sophia_1",
    bookingId: "evt_sophia_1",
    customerId: "cust_sophia",
    providerId: "prov_gabriel",
    providerRequestIds: ["req_sophia_1"],
    initialPaymentEligibilitySchemaVersion: 2,
    initialPaymentEligibility: eligibility,
    bookingPaymentAgreement: agreement,
    eventStartAt: FUTURE_EVENT_ISO,
    depositEligibilityCutoffAt: "2027-05-14T10:00:00.000Z",
    remainingBalanceDueAt: FUTURE_CUTOFF_ISO,
    hardPaymentDeadlineAt: FUTURE_PREP_ISO,
    preparationStartsAt: FUTURE_PREP_ISO,
  };
  return {data, parent};
}

function makeAcceptedFirestoreRecordV2(
  paymentPolicy: "deposit_then_balance" | "full_payment",
  balanceSchedule: "flexible" | "standard" = "flexible",
) {
  const depositEligible = paymentPolicy === "deposit_then_balance";
  const reason = depositEligible ? "deposit_eligible" : "package_full_payment";
  const agreement = {
    schemaVersion: 1,
    timingSchemaVersion: 3,
    channel: "booking_submission",
    initialPaymentEligibilitySchemaVersion: 3,
    customerId: "cust_sophia",
    providerId: "prov_gabriel",
    depositEligible,
    eligibilityReason: reason,
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossAmountInCentavos: 510_000,
    requiredUpfrontAmountInCentavos: depositEligible ? 260_000 : 510_000,
    remainingBalanceInCentavos: depositEligible ? 250_000 : 0,
    agreedAt: SUBMITTED_ISO,
    eventStartAt: FUTURE_EVENT_ISO,
    depositEligibilityCutoffAt: "2027-05-14T10:00:00.000Z",
    remainingBalanceDueAt: FUTURE_CUTOFF_ISO,
    hardPaymentDeadlineAt: FUTURE_PREP_ISO,
    preparationStartsAt: FUTURE_PREP_ISO,
  };
  const eligibility = {
    authorityTimeSource: "booking_submission",
    submittedAt: SUBMITTED_ISO,
    evaluatedAt: SUBMITTED_ISO,
    eventStartAt: FUTURE_EVENT_ISO,
    depositAllowed: true,
    depositMinimumNoticeHours: null,
    depositEligible,
    mode: depositEligible ? "minimum_or_full" : "full_only",
    reason,
  };
  const arrangedPaymentOffer = {
    schemaVersion: 2,
    id: "22222222-2222-4222-8222-222222222222",
    status: "accepted" as const,
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    grossInCentavos: 510_000,
    serviceDepositInCentavos: 100_000,
    upfrontInCentavos: 110_000,
    remainingBalanceInCentavos: 400_000,
    balanceSchedule,
  };
  const data: Record<string, unknown> = {
    providerRequestId: "req_sophia_1",
    mainEventId: "evt_sophia_1",
    bookingId: "evt_sophia_1",
    customerId: "cust_sophia",
    providerId: "prov_gabriel",
    type: "catering",
    status: "confirmed",
    amount: 5100,
    downPaymentAmount: depositEligible ? 2600 : 5100,
    remainingBalance: depositEligible ? 2500 : 0,
    serviceSubtotalInCentavos: 500_000,
    platformFeeInCentavos: 10_000,
    platformCommissionModel: "customer_paid_flat_v1",
    eventDate: "2027-05-17T00:00:00.000Z",
    eventTime: "18:00",
    eventEndTime: "22:00",
    initialPaymentEligibilitySchemaVersion: 3,
    initialPaymentEligibility: eligibility,
    remainingBalanceTimingSchemaVersion: 3,
    balanceDueHoursBeforeEvent: 48,
    eventStartAt: FUTURE_EVENT_ISO,
    depositEligibilityCutoffAt: "2027-05-14T10:00:00.000Z",
    remainingBalanceDueAt: FUTURE_CUTOFF_ISO,
    hardPaymentDeadlineAt: FUTURE_PREP_ISO,
    preparationStartsAt: FUTURE_PREP_ISO,
    bookingLifecyclePolicySnapshot: {
      schemaVersion: 3,
      providerStartsManually: false,
      requiresFullPayment: true,
      autoStartAtScheduledTime: true,
      providerConfirmsCompletion: true,
    },
    bookingPaymentAgreement: agreement,
    financialSnapshot: {
      schemaVersion: 1,
      currency: "PHP",
      serviceSubtotalInCentavos: 500_000,
      platformCommissionTotalInCentavos: 10_000,
      platformCommissionModel: "customer_paid_flat_v1",
      settlementRoutingMode: "direct_provider_split_v1",
      grossAmountInCentavos: 510_000,
      requiredUpfrontAmountInCentavos: 110_000,
      remainingBalanceInCentavos: 400_000,
    },
    settlementSchemaVersion: 1,
    settlementStatus: "deposit_settled",
    grossSettledAmountInCentavos: 110_000,
    outstandingAmountInCentavos: 400_000,
    arrangedPaymentOffer,
  };
  const parent: Record<string, unknown> = {
    mainEventId: "evt_sophia_1",
    bookingId: "evt_sophia_1",
    customerId: "cust_sophia",
    providerId: "prov_gabriel",
    providerRequestIds: ["req_sophia_1"],
    initialPaymentEligibilitySchemaVersion: 3,
    initialPaymentEligibility: eligibility,
    bookingPaymentAgreement: agreement,
    eventStartAt: FUTURE_EVENT_ISO,
    depositEligibilityCutoffAt: "2027-05-14T10:00:00.000Z",
    remainingBalanceDueAt: FUTURE_CUTOFF_ISO,
    hardPaymentDeadlineAt: FUTURE_PREP_ISO,
    preparationStartsAt: FUTURE_PREP_ISO,
  };
  return {data, parent};
}

beforeEach(() => {
  respondToArrangedPayment.mockReset();
});

describe("arranged payment view, fee split & domain projections", () => {
  it("parses valid v2 and legacy v1 offers and rejects malformed ones", () => {
    const parsedV2 = arrangedPaymentView({
      schemaVersion: 2,
      id: "offer_v2",
      status: "accepted",
      serviceSubtotalInCentavos: 500_000,
      platformFeeInCentavos: 10_000,
      grossInCentavos: 510_000,
      serviceDepositInCentavos: 100_000,
      upfrontInCentavos: 110_000,
      remainingBalanceInCentavos: 400_000,
      balanceSchedule: "flexible",
    });
    expect(parsedV2).toEqual({
      schemaVersion: 2,
      id: "offer_v2",
      status: "accepted",
      serviceSubtotalInCentavos: 500_000,
      platformFeeInCentavos: 10_000,
      grossInCentavos: 510_000,
      serviceDepositInCentavos: 100_000,
      upfrontInCentavos: 110_000,
      remainingBalanceInCentavos: 400_000,
      balanceSchedule: "flexible",
      initialDueAt: null,
      balanceDueAt: null,
    });
    expect(isFlexibleArrangedPayment(parsedV2)).toBe(true);

    // Mismatched fee math rejected
    expect(arrangedPaymentView({
      schemaVersion: 2,
      id: "offer_v2_bad",
      status: "offered",
      serviceSubtotalInCentavos: 500_000,
      platformFeeInCentavos: 10_000,
      grossInCentavos: 510_000,
      serviceDepositInCentavos: 100_000,
      upfrontInCentavos: 100_000, // missing platform fee
      remainingBalanceInCentavos: 410_000,
      balanceSchedule: "flexible",
    })).toBeNull();

    // Legacy v1 remains supported
    const parsedV1 = arrangedPaymentView({
      schemaVersion: 1,
      id: "offer_1",
      status: "offered",
      grossInCentavos: 3_000_000,
      upfrontInCentavos: 500_000,
      initialDueAt: FUTURE_INITIAL_ISO,
      balanceDueAt: FUTURE_BALANCE_ISO,
    });
    expect(parsedV1).toEqual({
      schemaVersion: 1,
      id: "offer_1",
      status: "offered",
      grossInCentavos: 3_000_000,
      upfrontInCentavos: 500_000,
      remainingBalanceInCentavos: 2_500_000,
      balanceSchedule: "standard",
      initialDueAt: FUTURE_INITIAL_ISO,
      balanceDueAt: FUTURE_BALANCE_ISO,
    });
    expect(isFlexibleArrangedPayment(parsedV1)).toBe(false);
  });

  it("computes FEASTA Sandbox Checkout direct split with 100% front-loaded fee on first payment and ₱0 on remaining balance", () => {
    const snapshot = {
      schemaVersion: 1,
      currency: "PHP",
      serviceSubtotalInCentavos: 500_000,
      platformCommissionTotalInCentavos: 10_000,
      platformCommissionModel: "customer_paid_flat_v1",
      settlementRoutingMode: "direct_provider_split_v1",
      grossAmountInCentavos: 510_000,
      requiredUpfrontAmountInCentavos: 110_000,
      remainingBalanceInCentavos: 400_000,
    };

    const depositSplit = computeSandboxDirectSplitDisplay({
      financialSnapshot: snapshot,
      paymentChoice: "minimum",
      amountInCentavos: 110_000,
    });
    expect(depositSplit).toEqual({
      providerShareInCentavos: 100_000,
      platformFeeInCentavos: 10_000,
      providerShareFormatted: "₱1,000.00",
      platformFeeFormatted: "₱100.00",
    });

    const balanceSplit = computeSandboxDirectSplitDisplay({
      financialSnapshot: snapshot,
      paymentChoice: "remaining_balance",
      amountInCentavos: 400_000,
    });
    expect(balanceSplit).toEqual({
      providerShareInCentavos: 400_000,
      platformFeeInCentavos: 0,
      providerShareFormatted: "₱4,000.00",
      platformFeeFormatted: "₱0.00",
    });

    const fullSplit = computeSandboxDirectSplitDisplay({
      financialSnapshot: snapshot,
      paymentChoice: "full",
      amountInCentavos: 510_000,
    });
    expect(fullSplit).toEqual({
      providerShareInCentavos: 500_000,
      platformFeeInCentavos: 10_000,
      providerShareFormatted: "₱5,000.00",
      platformFeeFormatted: "₱100.00",
    });
  });

  it.each(["deposit_then_balance", "full_payment"] as const)(
    "projects v2 flexible arranged payment cleanly through Preparation, In Progress, and post-event unpaid balance (%s)",
    (paymentPolicy) => {
      const {data, parent} = makeAcceptedFirestoreRecordV2(paymentPolicy, "flexible");
      const eligibility = customerInitialPaymentEligibility(data);
      expect(eligibility).toEqual({
        kind: "canonical",
        mode: "minimum_or_full",
        reason: "arranged_payment",
        depositMinimumNoticeHours: null,
      });
      const providerSummary = cateringPaymentPresentation(data, "req_sophia_1", "evt_sophia_1", parent);
      expect(providerSummary.kind).toBe("minimum");
      expect(providerSummary.amount).toBe(1100);
      expect(providerSummary.remainingBalance).toBe(4000);
      expect(providerInitialPaymentPresentation(data).remainingBalance).toBe(4000);

      // Enters Preparation Period at T-24h without overdue banner
      const prep = bookingPolicyV3Presentation(data, new Date(FUTURE_PREP_ISO));
      expect(prep?.state).toBe("preparation");
      expect(prep?.flexibleArrangedBalance).toBe(true);

      // Enters In Progress at event start while unpaid
      const started = bookingPolicyV3Presentation(data, new Date(FUTURE_EVENT_ISO));
      expect(started?.state).toBe("in_progress");
      expect(started?.readyToComplete).toBe(false);

      // After event end while unpaid, displays calm awaiting-balance state instead of completion
      const ended = bookingPolicyV3Presentation(
        {...data, status: "in_progress"},
        new Date(Date.parse(FUTURE_EVENT_END_ISO) + 60_000),
      );
      expect(ended?.state).toBe("in_progress");
      expect(ended?.label).toBe("Event ended · Awaiting remaining balance");
      expect(ended?.readyToComplete).toBe(false);

      render(<BookingPolicySummary policy={ended} audience="provider" />);
      expect(screen.getByText("Event ended · Awaiting remaining balance")).toBeVisible();
      expect(screen.getByText(/Flexible arranged payment/)).toBeVisible();
    },
  );

  it.each(["deposit_then_balance", "full_payment"] as const)(
    "preserves legacy v1 arranged payment projections (%s)",
    (paymentPolicy) => {
      const {data, parent} = makeAcceptedFirestoreRecordV1(paymentPolicy);
      expect(customerInitialPaymentEligibility(data)).toEqual({
        kind: "canonical",
        mode: "minimum_or_full",
        reason: "arranged_payment",
        depositMinimumNoticeHours: 72,
      });
      const providerSummary = cateringPaymentPresentation(data, "req_sophia_1", "evt_sophia_1", parent);
      expect(providerSummary.kind).toBe("minimum");
      expect(providerSummary.amount).toBe(5000);
      const v3 = bookingPolicyV3Presentation(data, new Date("2027-05-11T00:00:00.000Z"));
      expect(v3?.dueAt).toBe(FUTURE_BALANCE_ISO);
    },
  );
});

describe("ProviderArrangedPayment and ProviderRequestDetailDrawer", () => {
  it("computes customer first payment with FEASTA fee automatically and sends v2 flexible payload", async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    respondToArrangedPayment.mockResolvedValueOnce(undefined);
    render(<ProviderArrangedPayment request={makeProviderRequest()} onSaved={onSaved} disabled={false} />);

    await user.click(screen.getByRole("button", {name: "Offer arranged payment"}));
    expect(screen.getByText("Your service total")).toBeVisible();
    expect(screen.getByText("FEASTA service fee (paid by customer)")).toBeVisible();

    await user.type(screen.getByLabelText("Custom deposit (your share, PHP)"), "1000");
    expect(screen.getByText(/Customer first payment:/)).toHaveTextContent("₱1,100.00");
    expect(screen.getByText(/Remaining balance:/)).toHaveTextContent("₱4,000.00");
    expect(screen.getByRole("radio", {name: /Flexible \(pay later\)/})).toBeChecked();

    await user.click(screen.getByRole("button", {name: "Send arranged payment"}));
    expect(respondToArrangedPayment).toHaveBeenCalledWith("req_sophia_1", {
      action: "offerArrangement",
      serviceDepositInCentavos: 100_000,
      balanceSchedule: "flexible",
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  it("shows active v2 offer controls, pre-fills Replace offer, withdraws, and disables Accept Request", async () => {
    const user = userEvent.setup();
    respondToArrangedPayment.mockResolvedValueOnce(undefined);
    const req = makeProviderRequest({
      arrangedPayment: {
        schemaVersion: 2,
        id: "22222222-2222-4222-8222-222222222222",
        status: "offered",
        serviceSubtotalInCentavos: 500_000,
        platformFeeInCentavos: 10_000,
        grossInCentavos: 510_000,
        serviceDepositInCentavos: 100_000,
        upfrontInCentavos: 110_000,
        remainingBalanceInCentavos: 400_000,
        balanceSchedule: "flexible",
        initialDueAt: null,
        balanceDueAt: null,
      },
    });
    render(
      <ProviderRequestDetailDrawer
        request={req}
        open
        onOpenChange={vi.fn()}
        onAccept={vi.fn()}
        onReject={vi.fn()}
      />,
    );

    expect(screen.getByText("Awaiting customer response")).toBeVisible();
    expect(screen.getByText(/₱1,000.00 custom deposit \+ ₱100.00 FEASTA service fee/)).toBeVisible();
    expect(screen.getByText(/Flexible — pay online anytime or directly with your caterer/)).toBeVisible();
    expect(screen.getByRole("button", {name: "Accept Request"})).toBeDisabled();
    expect(screen.getByText(/Withdraw the arranged payment offer above to accept with standard package terms/)).toBeVisible();

    await user.click(screen.getByRole("button", {name: "Replace offer"}));
    expect(screen.getByLabelText("Custom deposit (your share, PHP)")).toHaveValue("1000");
    await user.click(screen.getByRole("button", {name: "Cancel"}));

    await user.click(screen.getByRole("button", {name: "Withdraw offer"}));
    expect(respondToArrangedPayment).toHaveBeenCalledWith("req_sophia_1", {
      action: "withdrawArrangement",
      offerId: "22222222-2222-4222-8222-222222222222",
    });
  });

  it("shows an expired offer notice when a pending legacy v1 offer deadline has passed", () => {
    const req = makeProviderRequest({
      arrangedPayment: {
        schemaVersion: 1,
        id: "11111111-1111-4111-8111-111111111111",
        status: "offered",
        grossInCentavos: 3_000_000,
        upfrontInCentavos: 500_000,
        remainingBalanceInCentavos: 2_500_000,
        balanceSchedule: "standard",
        initialDueAt: "2020-01-01T00:00:00.000Z",
        balanceDueAt: "2020-01-05T00:00:00.000Z",
      },
    });
    render(<ProviderArrangedPayment request={req} disabled={false} />);
    expect(screen.getByText(/Your previous arranged payment offer expired without a response/)).toBeVisible();
  });
});

describe("CustomerArrangedPayment and CustomerBookingPaymentAction", () => {
  it("lets the customer accept a v2 arranged payment offer and refreshes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    respondToArrangedPayment.mockResolvedValueOnce(undefined);
    render(
      <CustomerArrangedPayment
        offer={{
          schemaVersion: 2,
          id: "22222222-2222-4222-8222-222222222222",
          status: "offered",
          serviceSubtotalInCentavos: 500_000,
          platformFeeInCentavos: 10_000,
          grossInCentavos: 510_000,
          serviceDepositInCentavos: 100_000,
          upfrontInCentavos: 110_000,
          remainingBalanceInCentavos: 400_000,
          balanceSchedule: "flexible",
          initialDueAt: null,
          balanceDueAt: null,
        }}
        requestId="req_sophia_1"
        pendingRequest
        onChange={onChange}
      />,
    );

    expect(screen.getByText("Arranged payment offer")).toBeVisible();
    expect(screen.getByText(/₱1,000.00 custom deposit \+ ₱100.00 FEASTA service fee/)).toBeVisible();
    await user.click(screen.getByRole("button", {name: "Accept payment terms"}));
    expect(respondToArrangedPayment).toHaveBeenCalledWith("req_sophia_1", {
      action: "acceptArrangement",
      offerId: "22222222-2222-4222-8222-222222222222",
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Arranged payment accepted")).toBeVisible();
  });

  it("renders arranged deposit and flexible remaining-balance copy after acceptance", async () => {
    const user = userEvent.setup();
    const onPay = vi.fn();
    const request = {
      id: "req_sophia_1",
      providerRequestId: "req_sophia_1",
      mainEventId: "evt_sophia_1",
      providerId: "prov_gabriel",
      providerName: "Gabriel Catering",
      type: "catering",
      packageId: "pkg_fiesta",
      packageName: "Fiesta Buffet",
      services: [],
      amount: 5100,
      platformCommissionModel: "customer_paid_flat_v1",
      downPaymentAmount: 1100,
      downPaymentPercentage: 21.57,
      remainingBalance: 4000,
      status: "waiting_for_down_payment",
      paymentStatus: "unpaid",
      paymentId: null,
      settlementStatus: null,
      grossSettledAmountInCentavos: null,
      outstandingAmountInCentavos: null,
      remainingBalanceStatus: "not_due",
      remainingBalanceDueAt: FUTURE_CUTOFF_ISO,
      remainingBalanceGraceEndsAt: null,
      checkoutOptions: [
        {choice: "minimum", amount: 1100},
        {choice: "full", amount: 5100},
      ],
      initialPaymentExplanation: null,
      arrangedPayment: {
        schemaVersion: 2,
        id: "22222222-2222-4222-8222-222222222222",
        status: "accepted",
        serviceSubtotalInCentavos: 500_000,
        platformFeeInCentavos: 10_000,
        grossInCentavos: 510_000,
        serviceDepositInCentavos: 100_000,
        upfrontInCentavos: 110_000,
        remainingBalanceInCentavos: 400_000,
        balanceSchedule: "flexible",
        initialDueAt: null,
        balanceDueAt: null,
      },
      rejectionReason: null,
      cancellationReason: null,
      requestedAt: SUBMITTED_ISO,
      confirmedAt: null,
      completedAt: null,
      cancelledAt: null,
      expiresAt: FUTURE_INITIAL_ISO,
      initialPaymentDeadlineAt: FUTURE_INITIAL_ISO,
      reviewStatus: "unavailable",
    } as unknown as CustomerBookingDetails["providerRequests"][number];

    render(
      <CustomerBookingPaymentAction
        request={request}
        bookingId="evt_sophia_1"
        paymentRequestId={null}
        paymentRequestChoice={null}
        onPay={onPay}
      />,
    );

    expect(screen.getByText("Pay arranged deposit")).toBeVisible();
    expect(screen.getByText("Includes your arranged deposit and the full FEASTA service fee.")).toBeVisible();
    expect(screen.getByText(/Flexible — pay online anytime or directly with your caterer/)).toBeVisible();
    await user.click(screen.getByRole("button", {name: /Pay arranged deposit/}));
    expect(onPay).toHaveBeenCalledWith("req_sophia_1", "minimum");
  });
});
