import {render, screen} from "@testing-library/react";
import {describe, expect, it, vi} from "vitest";

import {ProviderPackageCard} from "@/app/provider/packages/provider-package-card";
import {ProviderServiceCard} from "@/app/provider/services/provider-service-card";
import {CustomerBookingProviderRequestCard} from "@/components/customer/bookings/customer-booking-provider-request-card";
import {normalizePublicPackage} from "@/lib/customer/discovery/public-package-normalization";
import type {CustomerBookingProviderRequest} from "@/lib/customer/bookings/customer-booking-types";
import {walkInInputError} from "@/lib/provider/bookings/walk-in-validation";
import {
  providerDownPaymentPesosFromRequestData,
  providerNetPesosFromRequestData,
} from "@/lib/provider/payments/provider-net-amount";
import type {ProviderPackage} from "@/lib/provider/provider-package-client";
import type {ProviderService} from "@/lib/provider/provider-service-client";

function makeCustomerPaidRequestData(params: {
  serviceSubtotalPesos: number;
  downPaymentPct: number;
  feeRateBps?: number;
  grossSettledPesos?: number;
}) {
  const rateBps = params.feeRateBps ?? 20;
  const serviceSubtotalInCentavos = Math.round(params.serviceSubtotalPesos * 100);
  const platformFeeInCentavos = Math.round((serviceSubtotalInCentavos * rateBps) / 10_000);
  const grossAmountInCentavos = serviceSubtotalInCentavos + platformFeeInCentavos;
  const serviceDepositInCentavos = Math.round((serviceSubtotalInCentavos * params.downPaymentPct) / 100);
  const requiredUpfrontAmountInCentavos = serviceDepositInCentavos + platformFeeInCentavos;
  return {
    grossPesos: grossAmountInCentavos / 100,
    depositPesos: requiredUpfrontAmountInCentavos / 100,
    data: {
      platformCommissionModel: "customer_paid_flat_v1",
      platformCommissionRateBps: rateBps,
      serviceSubtotalInCentavos,
      platformFeeInCentavos,
      grossSettledAmountInCentavos:
        params.grossSettledPesos !== undefined
          ? Math.round(params.grossSettledPesos * 100)
          : undefined,
      financialSnapshot: {
        platformCommissionModel: "customer_paid_flat_v1",
        platformCommissionRateBps: rateBps,
        serviceSubtotalInCentavos,
        platformCommissionTotalInCentavos: platformFeeInCentavos,
        grossAmountInCentavos,
        requiredUpfrontAmountInCentavos,
      },
    },
  };
}

function makeCustomerBookingRequest(
  overrides: Partial<CustomerBookingProviderRequest> = {},
): CustomerBookingProviderRequest {
  return {
    id: "req-1",
    providerRequestId: "req-1",
    mainEventId: "evt-1",
    providerId: "prov-1",
    providerName: "Fiesta Kitchen",
    type: "catering",
    packageId: "pkg-1",
    packageName: "Fiesta Buffet",
    services: [
      {
        id: "svc-1",
        name: "Buffet Catering",
        category: "catering",
        price: 10000,
        downPaymentAmount: 5000,
        downPaymentPercentage: 50,
      },
    ],
    amount: 10020,
    serviceSubtotalInCentavos: 1_000_000,
    platformFeeInCentavos: 2_000,
    platformCommissionRateBps: 20,
    platformCommissionModel: "customer_paid_flat_v1",
    downPaymentAmount: 5020,
    downPaymentPercentage: 50,
    remainingBalance: 5000,
    status: "waiting_for_down_payment",
    paymentStatus: "unpaid",
    paymentId: null,
    settlementStatus: null,
    grossSettledAmountInCentavos: null,
    outstandingAmountInCentavos: null,
    remainingBalanceStatus: "not_due",
    remainingBalanceDueAt: "2026-12-28T00:00:00.000Z",
    remainingBalanceGraceEndsAt: null,
    rejectionReason: null,
    cancellationReason: null,
    requestedAt: "2026-12-20T08:00:00.000Z",
    respondedAt: "2026-12-20T09:00:00.000Z",
    acceptedAt: "2026-12-20T09:00:00.000Z",
    rejectedAt: null,
    replacementStatus: null,
    confirmedAt: null,
    paidAt: null,
    refundedAt: null,
    completedAt: null,
    cancelledAt: null,
    expiresAt: null,
    checkoutOptions: [
      {choice: "minimum", amount: 5020},
      {choice: "full", amount: 10020},
    ],
    reviewStatus: "not_submitted",
    ...overrides,
  };
}

describe("Phase 2 — Finding 5 Pricing & Down Payment Accuracy", () => {
  it("computes exact provider net and down payment for all Capstone Test Cases 1–4 before and after partial settlement", () => {
    // Test Case 1: ₱10,000 @ 50% -> ₱5,000 down payment, ₱5,000 remaining (even after partial settlement of ₱5,020!)
    const case1 = makeCustomerPaidRequestData({
      serviceSubtotalPesos: 10_000,
      downPaymentPct: 50,
      grossSettledPesos: 5_020,
    });
    expect(providerNetPesosFromRequestData(case1.data, case1.grossPesos).providerNetPesos).toBe(10_000);
    expect(providerDownPaymentPesosFromRequestData(case1.data, case1.grossPesos, case1.depositPesos)).toBe(5_000);

    // Test Case 2: ₱14,000 @ 50% -> ₱7,000 down payment
    const case2 = makeCustomerPaidRequestData({
      serviceSubtotalPesos: 14_000,
      downPaymentPct: 50,
    });
    expect(providerNetPesosFromRequestData(case2.data, case2.grossPesos).providerNetPesos).toBe(14_000);
    expect(providerDownPaymentPesosFromRequestData(case2.data, case2.grossPesos, case2.depositPesos)).toBe(7_000);

    // Test Case 3: ₱10,000 @ 70% -> ₱7,000 down payment
    const case3 = makeCustomerPaidRequestData({
      serviceSubtotalPesos: 10_000,
      downPaymentPct: 70,
    });
    expect(providerNetPesosFromRequestData(case3.data, case3.grossPesos).providerNetPesos).toBe(10_000);
    expect(providerDownPaymentPesosFromRequestData(case3.data, case3.grossPesos, case3.depositPesos)).toBe(7_000);

    // Test Case 4: ₱10,000 @ 100% (paid in full) -> ₱10,000 upfront, ₱0 remaining
    const case4 = makeCustomerPaidRequestData({
      serviceSubtotalPesos: 10_000,
      downPaymentPct: 100,
      grossSettledPesos: 10_020,
    });
    expect(providerNetPesosFromRequestData(case4.data, case4.grossPesos).providerNetPesos).toBe(10_000);
    expect(providerDownPaymentPesosFromRequestData(case4.data, case4.grossPesos, case4.depositPesos)).toBe(10_000);

    // Dynamic service fee (e.g., admin updates fee to 1.50% = 150 bps) keeps provider amounts exact
    const dynamicFeeCase = makeCustomerPaidRequestData({
      serviceSubtotalPesos: 10_000,
      downPaymentPct: 50,
      feeRateBps: 150,
    });
    expect(providerNetPesosFromRequestData(dynamicFeeCase.data, dynamicFeeCase.grossPesos).commissionPesos).toBe(150);
    expect(providerNetPesosFromRequestData(dynamicFeeCase.data, dynamicFeeCase.grossPesos).providerNetPesos).toBe(10_000);
    expect(providerDownPaymentPesosFromRequestData(dynamicFeeCase.data, dynamicFeeCase.grossPesos, dynamicFeeCase.depositPesos)).toBe(5_000);
  });

  it("Test Case 5: rejects zero and negative agreed price in walk-in validation", () => {
    expect(walkInInputError("agreed price", "0")).toMatch(/greater than/i);
    expect(walkInInputError("agreed price", "0.00")).toMatch(/greater than/i);
    expect(walkInInputError("agreed price", "-500")).toMatch(/greater than/i);
    expect(walkInInputError("agreed price", "10000")).toBe("");
  });

  it("itemizes service subtotal, service down payment, FEASTA fee, total payable, and balance on customer booking card", () => {
    render(<CustomerBookingProviderRequestCard request={makeCustomerBookingRequest()} />);
    expect(screen.getByText("Service subtotal").closest("div")).toHaveTextContent("₱10,000.00");
    expect(screen.getByText("Service down payment (50%)").closest("div")).toHaveTextContent("₱5,000.00");
    expect(screen.getByText("FEASTA service fee (0.2%)").closest("div")).toHaveTextContent("+₱20.00");
    expect(screen.getByText("Total payable").closest("div")).toHaveTextContent("₱10,020.00");
    expect(screen.getByText("Minimum payment today").closest("div")).toHaveTextContent("₱5,020.00");
    expect(screen.getByText("Balance after down payment").closest("div")).toHaveTextContent("₱5,000.00");
  });

  it("shows ₱0.00 remaining balance for fully settled booking (Test Case 4)", () => {
    render(
      <CustomerBookingProviderRequestCard
        request={makeCustomerBookingRequest({
          status: "confirmed",
          paymentStatus: "paid",
          settlementStatus: "fully_settled",
          downPaymentAmount: 10020,
          downPaymentPercentage: 100,
          remainingBalance: 0,
          grossSettledAmountInCentavos: 1_002_000,
          outstandingAmountInCentavos: 0,
          checkoutOptions: [],
        })}
      />,
    );
    expect(screen.getByText("Remaining balance").closest("div")).toHaveTextContent("₱0.00");
  });
});

describe("Phase 2 — Finding 4 Unapproved Provider Guards & Finding 6 Description Sync", () => {
  it("disables Publish on ProviderPackageCard when provider is unapproved", () => {
    const pkg = {
      id: "pkg-draft-1",
      providerId: "prov-1",
      name: "Draft Wedding Package",
      description: "Full setup",
      eventType: "wedding",
      serviceCategoryCode: "catering",
      price: 50000,
      minimumGuests: 50,
      maximumGuests: 150,
      status: "draft",
      paymentPolicy: "deposit_then_balance",
      downPaymentPercentage: 50,
      serviceOptions: {},
      themeOptions: [],
      imageUrls: [],
    } as unknown as ProviderPackage;

    render(
      <ProviderPackageCard
        item={pkg}
        providerApproved={false}
        onEdit={vi.fn()}
        onPublish={vi.fn()}
        onArchive={vi.fn()}
        onUnarchive={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const publishButton = screen.getByRole("button", {name: /publish/i});
    expect(publishButton).toBeDisabled();
  });

  it("disables Publish on ProviderServiceCard when provider is unapproved", () => {
    const service = {
      id: "svc-draft-1",
      providerId: "prov-1",
      name: "Draft Photo Coverage",
      description: "Full-day event photography",
      category: "photography",
      pricingType: "fixed",
      price: 15000,
      status: "draft",
      inclusions: [],
      imageUrls: [],
    } as unknown as ProviderService;

    render(
      <ProviderServiceCard
        service={service}
        providerApproved={false}
        categoryLabel="Photography"
        needsGuestLimits={false}
        onEdit={vi.fn()}
        onPublish={vi.fn()}
        onArchive={vi.fn()}
        onUnarchive={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    const publishButton = screen.getByRole("button", {name: /publish/i});
    expect(publishButton).toBeDisabled();
  });

  it("preserves full package description beyond 600 chars during customer discovery normalization", () => {
    const longDescription = `${"Includes 5 main dishes, salad bar, dessert station, and full uniformed waitstaff. ".repeat(12)}End of detailed terms.`;
    expect(longDescription.length).toBeGreaterThan(600);
    const normalized = normalizePublicPackage(
      "pkg-long",
      {
        providerId: "prov-1",
        name: "Grand Reception Feast",
        description: longDescription,
        eventType: "wedding",
        serviceCategoryCode: "catering",
        status: "published",
        isActive: true,
        isPublished: true,
        providerPubliclyVisible: true,
        price: 50000,
        minGuests: 50,
        maxGuests: 200,
      },
      new Map([["prov-1", "Fiesta Kitchen"]]),
    );
    expect(normalized).not.toBeNull();
    expect(normalized?.description).toContain("End of detailed terms.");
    expect(normalized?.description?.length).toBe(longDescription.length);
  });
});
