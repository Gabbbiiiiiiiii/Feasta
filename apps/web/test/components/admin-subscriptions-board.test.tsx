import {render, screen, waitFor, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {beforeEach, describe, expect, it, vi} from "vitest";

import {ProviderSubscriptionManagementClient} from "@/components/admin/file-maintenance/provider-subscription-management-client";
import {PaymentMonitoringClient} from "@/components/admin/payments/payment-monitoring-client";
import {ProviderSubscriptionsBoard} from "@/components/admin/payments/provider-subscriptions-board";
import type {
  AdminPaymentPage,
  AdminProviderPayoutBoard,
} from "@/lib/admin/payments/admin-payment-types";
import type {
  AdminSubscriberDetails,
  AdminSubscriptionsBoard,
} from "@/lib/admin/subscriptions/admin-subscription-types";

const mocks = vi.hoisted(() => ({
  loadPayments: vi.fn(),
  loadDetails: vi.fn(),
  loadAttention: vi.fn(),
  loadPayoutBoard: vi.fn(),
  loadSubscriptionsBoard: vi.fn(),
  loadSubscriberDetails: vi.fn(),
  grantComplimentary: vi.fn(),
  revokePremium: vi.fn(),
  reconcileUncredited: vi.fn(),
  withdrawSubscription: vi.fn(),
  updateCatalog: vi.fn(),
  createPlan: vi.fn(),
  updatePlan: vi.fn(),
  archivePlan: vi.fn(),
  reactivatePlan: vi.fn(),
  deletePlan: vi.fn(),
  updateBillingDefaults: vi.fn(),
}));

vi.mock("@/app/admin/payments/actions", () => ({
  loadAdminPaymentsAction: mocks.loadPayments,
  loadAdminPaymentDetailsAction: mocks.loadDetails,
  loadAdminFinanceAttentionQueueAction: mocks.loadAttention,
  loadAdminProviderPayoutBoardAction: mocks.loadPayoutBoard,
  loadAdminSubscriptionsBoardAction: mocks.loadSubscriptionsBoard,
  loadAdminSubscriberDetailsAction: mocks.loadSubscriberDetails,
  grantAdminComplimentaryPremiumAction: mocks.grantComplimentary,
  revokeAdminPremiumSubscriptionAction: mocks.revokePremium,
  reconcileUncreditedSubscriptionPaymentsAction: mocks.reconcileUncredited,
}));

vi.mock("@/lib/admin/payments/admin-payment-client", () => ({
  requestCompanySubscriptionWithdrawal: mocks.withdrawSubscription,
  requestMockCompanyCommissionWithdrawal: vi.fn(),
  repairAmbiguousProviderPayoutSetup: vi.fn(),
  retryFailedProviderDisbursement: vi.fn(),
  releaseMockProviderDisbursement: vi.fn(),
}));

vi.mock("@/app/admin/file-maintenance/actions", () => ({
  updateAdminProviderSubscriptionCatalogAction: mocks.updateCatalog,
  createAdminSubscriptionPlanAction: mocks.createPlan,
  updateAdminSubscriptionPlanAction: mocks.updatePlan,
  archiveAdminSubscriptionPlanAction: mocks.archivePlan,
  reactivateAdminSubscriptionPlanAction: mocks.reactivatePlan,
  deleteAdminSubscriptionPlanAction: mocks.deletePlan,
  updateAdminSubscriptionBillingDefaultsAction: mocks.updateBillingDefaults,
}));

const basePage: AdminPaymentPage = {
  payments: [],
  hasMore: false,
  nextCursor: null,
  statistics: {
    confirmedVolumeInCentavos: 0,
    pendingProcessingCount: 0,
    failedPaymentCount: 0,
    failedExpiredCount: 0,
    failedPayoutCount: 0,
    reconciliationRequiredCount: 0,
    refundedAmountInCentavos: 0,
    confirmedVolumeFormatted: "₱0.00",
    refundedAmountFormatted: "₱0.00",
  },
};

const basePayoutBoard: AdminProviderPayoutBoard = {
  companyFloat: {
    availableBalanceInCentavos: 0,
    outstandingAdvanceInCentavos: 0,
    formattedAvailableBalance: "₱0.00",
    formattedOutstandingAdvance: "₱0.00",
    currency: "PHP",
    mode: "mock",
  },
  companyCommission: {
    availableBalanceInCentavos: 12000,
    transferredToFloatInCentavos: 0,
    withdrawnInCentavos: 0,
    formattedAvailableBalance: "₱120.00",
    formattedTransferredToFloat: "₱0.00",
    formattedWithdrawn: "₱0.00",
    currency: "PHP",
    mode: "mock",
  },
  commissionWithdrawals: [],
  advanceRequests: [],
  rejectedAdvanceRequests: [],
  advanceHistory: [],
  readyToPay: [],
  history: [],
};

const subscriptionsBoardFixture: AdminSubscriptionsBoard = {
  catalog: {
    catalogVersion: 4,
    billingPeriodDays: 45,
    gracePeriodDays: 5,
    basicPriceInCentavos: 0,
    formattedBasicPrice: "₱0.00",
    premiumPriceInCentavos: 149_900,
    formattedPremiumPrice: "₱1,499.00",
    premiumIntroPriceInCentavos: 79_900,
    formattedPremiumIntroPrice: "₱799.00",
    basicMaxPublishedPackages: 4,
    basicMaxPublishedAddonServices: 4,
    basicMaxPackageGalleryImages: 6,
    premiumMaxPackageGalleryImages: 40,
    premiumDiscoveryBoostWeight: 220,
    updatedAt: "2026-11-20T08:00:00.000Z",
  },
  wallet: {
    currency: "PHP",
    mode: "mock",
    availableBalanceInCentavos: 229_800,
    formattedAvailableBalance: "₱2,298.00",
    totalCollectedInCentavos: 279_800,
    formattedTotalCollected: "₱2,798.00",
    withdrawnInCentavos: 50_000,
    formattedWithdrawn: "₱500.00",
    lastCreditedAt: "2026-11-26T04:00:00.000Z",
    lastWithdrawnAt: "2026-11-25T04:00:00.000Z",
  },
  stats: {
    totalProviders: 2,
    activePremiumCount: 1,
    graceCount: 0,
    lapsedCount: 0,
    basicCount: 1,
    paidPaymentCount: 2,
    uncreditedPaidCount: 1,
  },
  subscribers: [
    {
      providerId: "prov_emerald",
      providerName: "Emerald Catering",
      ownerUid: "owner_emerald",
      providerEmail: "emerald@example.test",
      effectiveTier: "premium",
      effectiveStatus: "active",
      storedTier: "premium",
      storedStatus: "active",
      premiumFeaturesActive: true,
      currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
      currentPeriodEndAt: "2026-12-16T00:00:00.000Z",
      cancelAtPeriodEnd: false,
      canceledAt: null,
      introUsed: true,
      publishedPackageCount: 9,
      maxPublishedPackages: null,
      publishedAddonCount: 6,
      maxPublishedAddonServices: null,
      maxPackageGalleryImages: 40,
      discoveryBoostWeight: 220,
      paymentCount: 2,
      totalPaidInCentavos: 229_800,
      formattedTotalPaid: "₱2,298.00",
      lastPaymentId: "psub_002_long_reference_abcdef0123456789",
      lastAdminOverrideAction: null,
      lastAdminOverrideReason: null,
      lastAdminOverrideAt: null,
      lastAdminOverrideBy: null,
    },
    {
      providerId: "prov_basic",
      providerName: "Leyte Lights & Sound",
      ownerUid: "owner_lights",
      providerEmail: "lights@example.test",
      effectiveTier: "basic",
      effectiveStatus: "active",
      storedTier: "basic",
      storedStatus: "active",
      premiumFeaturesActive: false,
      currentPeriodStartAt: null,
      currentPeriodEndAt: null,
      cancelAtPeriodEnd: false,
      canceledAt: null,
      introUsed: false,
      publishedPackageCount: 3,
      maxPublishedPackages: 4,
      publishedAddonCount: 2,
      maxPublishedAddonServices: 4,
      maxPackageGalleryImages: 6,
      discoveryBoostWeight: 0,
      paymentCount: 0,
      totalPaidInCentavos: 0,
      formattedTotalPaid: "₱0.00",
      lastPaymentId: null,
      lastAdminOverrideAction: null,
      lastAdminOverrideReason: null,
      lastAdminOverrideAt: null,
      lastAdminOverrideBy: null,
    },
  ],
  payments: [
    {
      paymentId: "psub_002_long_reference_abcdef0123456789",
      providerId: "prov_emerald",
      providerName: "Emerald Catering",
      tier: "premium",
      usingIntro: false,
      amountInCentavos: 149_900,
      formattedAmount: "₱1,499.00",
      status: "paid",
      gatewayMode: "sandbox_mock",
      paymentMethod: "gcash",
      periodStartAt: "2026-11-01T00:00:00.000Z",
      periodEndAt: "2026-12-16T00:00:00.000Z",
      paidAt: "2026-11-01T00:00:00.000Z",
      createdAt: "2026-11-01T00:00:00.000Z",
      creditedToWallet: false,
    },
    {
      paymentId: "psub_001",
      providerId: "prov_emerald",
      providerName: "Emerald Catering",
      tier: "premium",
      usingIntro: true,
      amountInCentavos: 79_900,
      formattedAmount: "₱799.00",
      status: "expired",
      gatewayMode: "sandbox_mock",
      paymentMethod: null,
      periodStartAt: null,
      periodEndAt: null,
      paidAt: null,
      createdAt: "2026-10-30T00:00:00.000Z",
      creditedToWallet: false,
    },
  ],
  withdrawals: [
    {
      withdrawalId: "sub_wd_req12345",
      amountInCentavos: 50_000,
      formattedAmount: "₱500.00",
      destinationType: "gcash",
      accountName: "FEASTA Treasury",
      destinationSummary: "09******88",
      status: "succeeded",
      completedAt: "2026-11-25T04:00:00.000Z",
      withdrawnByAdminUid: "admin_1",
    },
  ],
  availableSubscriberTiers: ["premium", "basic"],
  availableSubscriberStatuses: ["active"],
  availablePaymentStatuses: ["paid", "expired"],
};

const subscriberDetailsFixture: AdminSubscriberDetails = {
  subscriber: subscriptionsBoardFixture.subscribers[0],
  catalog: subscriptionsBoardFixture.catalog,
  payments: subscriptionsBoardFixture.payments,
};

describe("Admin provider subscriptions tab, overrides, and catalog editor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.loadSubscriberDetails.mockResolvedValue(subscriberDetailsFixture);
    mocks.grantComplimentary.mockResolvedValue({
      providerId: "prov_emerald",
      action: "complimentary_grant",
      effectiveTier: "premium",
      effectiveStatus: "active",
      currentPeriodEndAt: "2026-12-30T00:00:00.000Z",
      walletCashImpactInCentavos: 0,
    });
    mocks.revokePremium.mockResolvedValue({
      providerId: "prov_emerald",
      action: "admin_revoke",
      effectiveTier: "basic",
      effectiveStatus: "lapsed",
      currentPeriodEndAt: "2026-12-16T00:00:00.000Z",
      walletCashImpactInCentavos: 0,
    });
    mocks.reconcileUncredited.mockResolvedValue({
      creditedCount: 1,
      creditedAmountInCentavos: 149_900,
      formattedCreditedAmount: "₱1,499.00",
    });
    mocks.withdrawSubscription.mockResolvedValue({
      withdrawalId: "sub_wd_new999",
      amountInCentavos: 229_800,
      currency: "PHP",
      status: "succeeded",
      mode: "mock",
      destination: {
        type: "gcash",
        accountName: "FEASTA Treasury",
        mobileMasked: "09******11",
        bankName: null,
        accountNumberMasked: null,
      },
      availableSubscriptionBalanceInCentavos: 0,
      completedAt: "2026-12-07T08:00:00.000Z",
    });
  });

  it("renders Provider subscriptions as the 3rd tab in /admin/payments with wallet on the tab and dynamic catalog values", async () => {
    const user = userEvent.setup();

    render(
      <PaymentMonitoringClient
        initialPage={basePage}
        initialPayoutBoard={basePayoutBoard}
        initialSubscriptionsBoard={subscriptionsBoardFixture}
      />,
    );

    const statistics = screen.getByRole("region", {name: "Payment statistics"});
    expect(within(statistics).queryByText("Subscription funds available")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("Failed provider payouts")).not.toBeInTheDocument();
    expect(within(statistics).queryByText("Financial reconciliation cases")).not.toBeInTheDocument();
    expect(within(statistics).getByRole("button", {name: "Uncredited subscription payments"}))
      .toHaveTextContent("1");

    await user.click(
      within(statistics).getByRole("button", {name: "Uncredited subscription payments"}),
    );
    const subscriptionsTab = screen.getByRole("tab", {
      name: /Provider subscriptions/i,
    });
    expect(subscriptionsTab).toHaveAttribute("aria-selected", "true");

    const subscriptionsPanel = screen.getByRole("tabpanel", {
      name: /Provider subscriptions/i,
    });
    // Amounts default to hidden; Withdraw UI and Withdrawal history tab are removed
    expect(within(subscriptionsPanel).queryByText("₱2,798.00")).not.toBeInTheDocument();
    expect(within(subscriptionsPanel).queryByText("₱2,298.00")).not.toBeInTheDocument();
    expect(
      within(subscriptionsPanel).queryByRole("button", {
        name: /Withdraw subscription funds/i,
      }),
    ).not.toBeInTheDocument();
    expect(
      within(subscriptionsPanel).queryByRole("tab", {name: /Withdrawal history/i}),
    ).not.toBeInTheDocument();

    // Reveal amounts using header Show amounts toggle
    await user.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(within(subscriptionsPanel).getByText("₱2,798.00")).toBeVisible();
    expect(within(subscriptionsPanel).getByText("₱2,298.00")).toBeVisible();

    // Reads live admin-configured price & billing period (45 days, ₱1,499.00) with zero hardcoded defaults
    expect(screen.getByText(/₱1,499\.00/u)).toBeVisible();
    expect(screen.getByText(/per 45 days/u)).toBeVisible();
    expect(
      screen.getByRole("link", {name: /Manage plan settings/i}),
    ).toHaveAttribute("href", "/admin/file-maintenance?tab=subscriptions");
    expect(
      screen.getByRole("link", {name: /Subscription reports/i}),
    ).toHaveAttribute("href", "/admin/reports?tab=subscriptions");
    expect(screen.getByText("Page 1 of 1 · Showing 1-2 of 2")).toBeVisible();
    expect(within(subscriptionsPanel).getByText("Dec 16, 2026")).toBeVisible();
    expect(
      within(subscriptionsPanel).getByRole("button", {name: "View Emerald Catering"}),
    ).toBeVisible();
    expect(
      within(subscriptionsPanel).queryByRole("button", {name: "View details"}),
    ).not.toBeInTheDocument();

    // Switch to Subscription payments -> pagination always visible & no raw sandbox_mock label
    await user.click(
      screen.getByRole("tab", {name: /Subscription payments/i}),
    );
    expect(screen.getByText("GCash")).toBeVisible();
    expect(screen.getByText("Sandbox checkout")).toBeVisible();
    expect(screen.queryByText("sandbox_mock")).not.toBeInTheDocument();
    expect(screen.getByText("Page 1 of 1 · Showing 1-2 of 2")).toBeVisible();
    expect(
      screen.queryByText("psub_002_long_reference_abcdef0123456789"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("psub_002_lon…456789")).toBeVisible();
  });

  it("supports Option B admin support overrides (custom complimentary days and immediate revoke) with audit reason and ₱0 treasury impact", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();

    render(
      <ProviderSubscriptionsBoard
        board={subscriptionsBoardFixture}
        loading={false}
        onRefresh={onRefresh}
      />,
    );

    // Dynamic filter dropdown only contains statuses present in live data ("Active")
    const statusFilter = screen.getByRole("combobox", {
      name: "Filter subscribers by status",
    });
    expect(
      within(statusFilter)
        .getAllByRole("option")
        .map((opt) => opt.textContent?.trim()),
    ).toEqual(["All statuses", "Active"]);

    // Open subscriber drawer
    const emeraldRow = screen.getByText("Emerald Catering").closest("tr")!;
    await user.click(within(emeraldRow).getByRole("button", {name: "View Emerald Catering"}));

    await waitFor(() => {
      expect(mocks.loadSubscriberDetails).toHaveBeenCalledWith("prov_emerald");
    });

    expect(screen.getByText("Published packages")).toBeVisible();
    expect(screen.queryByText(/Published add-ons/i)).not.toBeInTheDocument();

    // Open Grant complimentary Premium dialog
    await user.click(
      screen.getByRole("button", {name: /Grant \/ extend complimentary Premium/i}),
    );
    const grantDialog = screen.getByRole("dialog", {
      name: "Grant complimentary Premium days",
    });
    expect(within(grantDialog).getByText(/₱0\.00/u)).toBeVisible();

    const daysInput = within(grantDialog).getByLabelText(/Complimentary days/i);
    await user.clear(daysInput);
    await user.type(daysInput, "14");

    const reasonInput = within(grantDialog).getByLabelText(/Audit reason/i);
    await user.type(reasonInput, "Short");
    await user.click(
      within(grantDialog).getByRole("button", {
        name: /Confirm complimentary grant/i,
      }),
    );
    expect(
      within(grantDialog).getByText(
        /Audit reason must be between 8 and 500 characters/i,
      ),
    ).toBeVisible();
    expect(mocks.grantComplimentary).not.toHaveBeenCalled();

    await user.clear(reasonInput);
    await user.type(
      reasonInput,
      "Compensation for confirmed platform maintenance outage",
    );
    await user.click(
      within(grantDialog).getByRole("button", {
        name: /Confirm complimentary grant/i,
      }),
    );

    await waitFor(() => {
      expect(mocks.grantComplimentary).toHaveBeenCalledWith({
        providerId: "prov_emerald",
        days: 14,
        reason: "Compensation for confirmed platform maintenance outage",
      });
    });

    // Open Revoke Premium dialog and confirm revocation
    await user.click(
      screen.getByRole("button", {name: /Revoke Premium immediately/i}),
    );
    const revokeDialog = screen.getByRole("dialog", {
      name: "Revoke Premium subscription immediately",
    });
    const revokeReason = within(revokeDialog).getByLabelText(/Audit reason/i);
    await user.type(
      revokeReason,
      "Confirmed policy violation during compliance review",
    );
    await user.click(
      within(revokeDialog).getByRole("button", {name: /Revoke Premium now/i}),
    );

    await waitFor(() => {
      expect(mocks.revokePremium).toHaveBeenCalledWith({
        providerId: "prov_emerald",
        reason: "Confirmed policy violation during compliance review",
      });
    });
  });

  it("syncs uncredited historical checkouts, masks subscription revenue by default, and omits admin withdrawal controls", async () => {
    const user = userEvent.setup();
    const onRefresh = vi.fn();

    render(
      <ProviderSubscriptionsBoard
        board={subscriptionsBoardFixture}
        loading={false}
        onRefresh={onRefresh}
      />,
    );

    // Amounts are hidden by default and reveal on Show amounts click
    expect(screen.queryByText("₱2,798.00")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: /Withdraw subscription funds/i}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("tab", {name: /Withdrawal history/i}),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", {name: "Show amounts"}));
    expect(screen.getByText("₱2,798.00")).toBeVisible();

    // Sync uncredited checkout
    await user.click(
      screen.getByRole("button", {name: /Sync 1 uncredited checkout/i}),
    );
    await waitFor(() => {
      expect(mocks.reconcileUncredited).toHaveBeenCalledTimes(1);
    });
    expect(onRefresh).toHaveBeenCalled();
  });

  it("exposes Billing period (days) in File Maintenance and lets admins add, archive, and protect in-use subscription plans", async () => {
    const user = userEvent.setup();
    const initialCatalog = {
      schemaVersion: 2 as const,
      isPublic: true as const,
      currencyCode: "PHP" as const,
      billingPeriodDays: 30,
      gracePeriodDays: 7,
      catalogVersion: 2,
      catalogEffectiveAt: "2026-11-01T00:00:00.000Z",
      basic: {
        tier: "basic" as const,
        priceInCentavos: 0,
        introPriceInCentavos: null,
        maxPublishedPackages: 5,
        maxPublishedAddonServices: 5,
        maxPackageGalleryImages: 8,
        discoveryBoostWeight: 0,
        analyticsLevel: "basic" as const,
      },
      premium: {
        tier: "premium" as const,
        priceInCentavos: 99_900,
        introPriceInCentavos: 49_900,
        maxPublishedPackages: null,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 30,
        discoveryBoostWeight: 100,
        analyticsLevel: "detailed" as const,
      },
      plans: [
        {
          planId: "basic",
          name: "Basic",
          tagline: "Essential storefront",
          description: "Everything you need to start accepting bookings.",
          kind: "free_base" as const,
          status: "active" as const,
          displayOrder: 0,
          isFeatured: false,
          priceInCentavos: 0,
          introPriceInCentavos: null,
          maxPublishedPackages: 5,
          maxPublishedAddonServices: 5,
          maxPackageGalleryImages: 8,
          discoveryBoostWeight: 0,
          analyticsLevel: "basic" as const,
          showVerifiedBadge: false,
          badgeLabel: null,
          customHighlights: [],
        },
        {
          planId: "premium",
          name: "Premium",
          tagline: "Grow your storefront",
          description:
            "Higher package capacity, larger galleries, priority discovery, and detailed analytics.",
          kind: "paid" as const,
          status: "active" as const,
          displayOrder: 1,
          isFeatured: true,
          priceInCentavos: 99_900,
          introPriceInCentavos: 49_900,
          maxPublishedPackages: null,
          maxPublishedAddonServices: null,
          maxPackageGalleryImages: 30,
          discoveryBoostWeight: 100,
          analyticsLevel: "detailed" as const,
          showVerifiedBadge: true,
          badgeLabel: "Premium",
          customHighlights: [],
        },
      ],
      updatedAt: "2026-11-01T00:00:00.000Z",
      updatedBy: "admin_1",
    };

    const exclusivePlan = {
      planId: "exclusive",
      name: "Exclusive",
      tagline: "Priority marketplace spotlight",
      description: "Top placement across every event search.",
      kind: "paid" as const,
      status: "active" as const,
      displayOrder: 2,
      isFeatured: false,
      priceInCentavos: 199_900,
      introPriceInCentavos: 99_900,
      maxPublishedPackages: null,
      maxPublishedAddonServices: null,
      maxPackageGalleryImages: 50,
      discoveryBoostWeight: 250,
      analyticsLevel: "detailed" as const,
      showVerifiedBadge: true,
      badgeLabel: "Exclusive",
      customHighlights: [],
    };

    const initialUsage = {
      basic: {
        activeSubscriberCount: 4,
        totalSubscriberCount: 4,
        paymentCount: 0,
        canDelete: false,
      },
      premium: {
        activeSubscriberCount: 2,
        totalSubscriberCount: 2,
        paymentCount: 3,
        canDelete: false,
      },
    };

    mocks.updateBillingDefaults.mockResolvedValue({
      catalog: {...initialCatalog, billingPeriodDays: 45, catalogVersion: 3},
      planUsageById: initialUsage,
      changed: true,
    });
    mocks.createPlan.mockResolvedValue({
      catalog: {
        ...initialCatalog,
        billingPeriodDays: 45,
        catalogVersion: 4,
        plans: [...initialCatalog.plans, exclusivePlan],
      },
      planUsageById: {
        ...initialUsage,
        exclusive: {
          activeSubscriberCount: 0,
          totalSubscriberCount: 0,
          paymentCount: 0,
          canDelete: true,
        },
      },
      changed: true,
    });

    render(
      <ProviderSubscriptionManagementClient
        initialCatalog={initialCatalog}
        initialPlanUsageById={initialUsage}
      />,
    );

    const plansTable = screen.getByRole("table", {
      name: "Provider subscription plans catalog",
    });

    // Dedicated Status column + Basic default verified-provider copy and "No analytics", with no raw Plan IDs
    expect(
      within(plansTable).getByRole("columnheader", {name: "Status"}),
    ).toBeVisible();
    expect(
      within(plansTable).getByText("Default for registered & verified providers"),
    ).toBeVisible();
    expect(within(plansTable).getByText("No analytics")).toBeVisible();
    expect(within(plansTable).getByText("Featured")).toBeVisible();
    expect(screen.queryByText(/ID:\s*basic/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Order:\s*0/i)).not.toBeInTheDocument();

    // Basic has Edit only (no overflow lifecycle menu)
    expect(
      within(plansTable).getByRole("button", {name: "Edit Basic"}),
    ).toBeEnabled();
    expect(
      within(plansTable).queryByRole("button", {name: "More actions for Basic"}),
    ).not.toBeInTheDocument();

    // Premium has active subscribers/payments so Delete in its overflow menu must be disabled
    await user.click(
      within(plansTable).getByRole("button", {name: "More actions for Premium"}),
    );
    expect(screen.getByRole("menuitem", {name: "Archive"})).toBeVisible();
    const deletePremiumItem = screen.getByRole("menuitem", {
      name: /Delete/i,
    });
    expect(deletePremiumItem).toHaveAttribute("aria-disabled", "true");
    expect(deletePremiumItem).toHaveTextContent("In use — archive instead");
    await user.keyboard("{Escape}");

    // Update shared billing defaults
    const billingInput = screen.getByLabelText("Billing period (days)");
    expect(billingInput).toHaveValue("30");

    await user.clear(billingInput);
    await user.type(billingInput, "45");
    await user.type(
      screen.getByLabelText("Internal reason"),
      "Extend promotional billing period to 45 days",
    );
    await user.click(
      screen.getByRole("button", {name: "Save billing defaults"}),
    );

    await waitFor(() => {
      expect(mocks.updateBillingDefaults).toHaveBeenCalledWith(
        expect.objectContaining({
          billingPeriodDays: 45,
          gracePeriodDays: 7,
          internalReason: "Extend promotional billing period to 45 days",
        }),
      );
    });

    // Add a new Exclusive tier (Plan ID slug and Extra highlights are hidden; package limit is freely editable)
    await user.click(screen.getByRole("button", {name: "Add plan"}));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).queryByLabelText(/Plan ID/i),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).queryByLabelText(/Extra highlights/i),
    ).not.toBeInTheDocument();
    await user.type(within(dialog).getByLabelText("Plan name"), "Exclusive");
    await user.type(
      within(dialog).getByLabelText("Tagline"),
      "Priority marketplace spotlight",
    );
    await user.type(within(dialog).getByLabelText("Monthly price (₱)"), "1999");
    await user.type(
      within(dialog).getByLabelText("First-month intro price (₱, optional)"),
      "999",
    );
    // Package limit input starts enabled and editable, and checking Unlimited removes the cap
    const packageLimitInput = within(dialog).getByLabelText(
      "Published package limit",
    );
    expect(packageLimitInput).toBeEnabled();
    await user.type(packageLimitInput, "25");
    expect(packageLimitInput).toHaveValue("25");
    await user.click(
      within(dialog).getByLabelText("Unlimited published packages"),
    );
    expect(
      within(dialog).queryByLabelText("Published package limit"),
    ).not.toBeInTheDocument();

    const galleryInput = within(dialog).getByLabelText(
      "Gallery images per package",
    );
    await user.clear(galleryInput);
    await user.type(galleryInput, "50");
    const boostInput = within(dialog).getByLabelText("Discovery boost weight");
    await user.clear(boostInput);
    await user.type(boostInput, "250");
    await user.type(
      within(dialog).getByLabelText("Plan change reason (audit log)"),
      "Launch Exclusive high-visibility tier for top caterers",
    );
    await user.click(
      within(dialog).getByRole("button", {name: "Create plan"}),
    );

    await waitFor(() => {
      expect(mocks.createPlan).toHaveBeenCalledWith(
        expect.objectContaining({
          planId: "exclusive",
          name: "Exclusive",
          tagline: "Priority marketplace spotlight",
          priceInCentavos: 199_900,
          introPriceInCentavos: 99_900,
          maxPublishedPackages: null,
          maxPackageGalleryImages: 50,
          discoveryBoostWeight: 250,
          analyticsLevel: "detailed",
        }),
      );
    });

    // Newly created unused Exclusive plan appears in table and can be deleted via its overflow menu
    expect(await within(plansTable).findByText("Exclusive")).toBeVisible();
    await user.click(
      within(plansTable).getByRole("button", {
        name: "More actions for Exclusive",
      }),
    );
    const deleteExclusiveItem = screen.getByRole("menuitem", {
      name: "Delete",
    });
    expect(deleteExclusiveItem).not.toHaveAttribute("aria-disabled", "true");
    expect(deleteExclusiveItem).not.toHaveAttribute("data-disabled");
  });
});
