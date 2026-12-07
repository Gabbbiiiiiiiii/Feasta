import {render, screen, within} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {useState} from "react";
import {afterEach, describe, expect, it, vi} from "vitest";

import {BookingDetailsDrawer} from "@/components/admin/bookings/booking-details-drawer";
import {PaymentDetailsDrawer} from "@/components/admin/payments/payment-details-drawer";
import {ProviderSubscriptionDetailsDrawer} from "@/components/admin/payments/provider-subscription-details-drawer";
import {ReportRecordDetailsDrawer} from "@/components/admin/reports/report-record-details-drawer";
import {DetailDrawer} from "@/components/data/detail-drawer";
import {Button} from "@/components/ui/button";
import type {AdminBooking} from "@/lib/admin/bookings/admin-booking-types";
import {buildPrintableAdminSheetHtml} from "@/lib/admin/print-admin-sheet";
import type {AdminSubscriberDetails} from "@/lib/admin/subscriptions/admin-subscription-types";

vi.mock("@/app/admin/payments/actions", () => ({
  grantAdminComplimentaryPremiumAction: vi.fn(),
  revokeAdminPremiumSubscriptionAction: vi.fn(),
}));

afterEach(() => {
  vi.restoreAllMocks();
  for (const frame of document.querySelectorAll("iframe[data-feasta-print-frame]")) {
    frame.remove();
  }
});

function ControlledDrawerHarness() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        Reopen drawer
      </Button>
      <DetailDrawer
        open={open}
        onOpenChange={setOpen}
        allowFullView
        backLabel="Back to Bookings"
        title="Sample admin record"
        description="Inspect complete details."
        footer={
          <Button type="button" onClick={() => setOpen(false)}>
            Close
          </Button>
        }
      >
        <p>Full admin detail body</p>
      </DetailDrawer>
    </>
  );
}

describe("DetailDrawer allowFullView and Admin drawer consistency", () => {
  it("toggles cleanly between side drawer and full view, preserves content, and resets to side view on close", async () => {
    const user = userEvent.setup();
    render(<ControlledDrawerHarness />);

    const dialog = screen.getByRole("dialog", {name: "Sample admin record"});
    expect(dialog).toHaveAttribute("data-drawer-mode", "side");
    expect(
      within(dialog).getByRole("button", {name: "Close dialog"}),
    ).toBeVisible();

    const fullViewButton = within(dialog).getByRole("button", {
      name: "Full view",
    });
    expect(fullViewButton).toHaveAttribute("aria-pressed", "false");

    await user.click(fullViewButton);
    expect(dialog).toHaveAttribute("data-drawer-mode", "full");
    expect(
      within(dialog).queryByRole("button", {name: "Close dialog"}),
    ).not.toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", {name: "Back to Bookings"}),
    ).toBeVisible();
    expect(within(dialog).getByText("Full admin detail body")).toBeVisible();

    const sideViewButton = within(dialog).getByRole("button", {
      name: "Side view",
    });
    expect(sideViewButton).toHaveAttribute("aria-pressed", "true");

    // Toggle back to side view without closing
    await user.click(sideViewButton);
    expect(dialog).toHaveAttribute("data-drawer-mode", "side");
    expect(within(dialog).getByText("Full admin detail body")).toBeVisible();

    // Expand again, close via footer button, then reopen -> resets to side view
    await user.click(within(dialog).getByRole("button", {name: "Full view"}));
    expect(dialog).toHaveAttribute("data-drawer-mode", "full");
    await user.click(within(dialog).getByRole("button", {name: "Close"}));
    expect(
      screen.queryByRole("dialog", {name: "Sample admin record"}),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", {name: "Reopen drawer"}));
    const reopened = screen.getByRole("dialog", {name: "Sample admin record"});
    expect(reopened).toHaveAttribute("data-drawer-mode", "side");
  });

  it("omits the toggle when allowFullView is false or fullScreen is permanently true", () => {
    const {rerender} = render(
      <DetailDrawer
        open
        onOpenChange={vi.fn()}
        title="Standard side drawer"
        description="Default behavior."
      >
        <p>Body</p>
      </DetailDrawer>,
    );

    expect(
      screen.queryByRole("button", {name: "Full view"}),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", {name: "Side view"}),
    ).not.toBeInTheDocument();

    rerender(
      <DetailDrawer
        open
        onOpenChange={vi.fn()}
        fullScreen
        backLabel="Back to Provider Verification"
        title="Full-screen drawer"
        description="Always full screen."
      >
        <p>Body</p>
      </DetailDrawer>,
    );

    expect(
      screen.getByRole("dialog", {name: "Full-screen drawer"}),
    ).toHaveAttribute("data-drawer-mode", "full");
    expect(
      screen.queryByRole("button", {name: "Side view"}),
    ).not.toBeInTheDocument();
  });

  it("exposes Full view toggle with contextual Back labels in Admin Booking, Payment, and Report drawers", async () => {
    const user = userEvent.setup();

    const {unmount: unmountBooking} = render(
      <BookingDetailsDrawer
        booking={null}
        open
        loading
        onOpenChange={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", {name: "Full view"}));
    expect(
      screen.getByRole("button", {name: "Back to Bookings"}),
    ).toBeVisible();
    unmountBooking();

    const {unmount: unmountPayment} = render(
      <PaymentDetailsDrawer
        payment={null}
        details={null}
        open
        loading={false}
        onOpenChange={vi.fn()}
        onRetry={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", {name: "Full view"}));
    expect(
      screen.getByRole("button", {name: "Back to Payments"}),
    ).toBeVisible();
    unmountPayment();

    render(
      <ReportRecordDetailsDrawer
        open
        onOpenChange={vi.fn()}
        record={{
          module: "users",
          row: {
            id: "usr_1",
            fullName: "Sophia Ranalan",
            roleLabel: "Customer",
            email: "sophia@example.test",
            phone: "09171234567",
            municipality: "Ormoc City",
            bookingsCount: 2,
            dateJoinedLabel: "Nov 1, 2026",
            status: "Active",
          },
        }}
      />,
    );
    await user.click(screen.getByRole("button", {name: "Full view"}));
    expect(screen.getByRole("button", {name: "Back to Reports"})).toBeVisible();
  });

  it("builds isolated A4 HTML sheets with strict escaping and prints Booking, Report, and Subscription records via hidden iframe", async () => {
    const user = userEvent.setup();
    const escapedHtml = buildPrintableAdminSheetHtml({
      documentTitle: "Admin Test Record",
      recordTitle: '<script>alert("xss")</script>',
      fileTitle: "FEASTA - Test",
      reference: "REF-001",
      statuses: [{label: "Paid", tone: "success"}],
      metrics: [{label: "Amount", value: "₱499.00", tone: "primary"}],
      sections: [
        {
          type: "note",
          title: "Notes",
          body: "Check <b>escaping</b> & symbols.",
        },
      ],
    });
    expect(escapedHtml).toContain("@page");
    expect(escapedHtml).toContain("size: A4 portrait;");
    expect(escapedHtml).toContain("margin: 0;");
    expect(escapedHtml).toContain('data-feasta-logo="true"');
    expect(escapedHtml).toContain(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;",
    );
    expect(escapedHtml).toContain("Check &lt;b&gt;escaping&lt;/b&gt; &amp; symbols.");
    expect(escapedHtml).not.toContain("<script>alert");

    const mainWindowPrintSpy = vi
      .spyOn(window, "print")
      .mockImplementation(() => {});
    const iframePrintSpies: ReturnType<typeof vi.fn>[] = [];
    vi.spyOn(document.body, "appendChild").mockImplementation((node: Node) => {
      const appended = Node.prototype.appendChild.call(document.body, node);
      if (node instanceof HTMLIFrameElement && node.contentWindow) {
        const framePrintSpy = vi.fn();
        iframePrintSpies.push(framePrintSpy);
        Object.defineProperty(node.contentWindow, "print", {
          value: framePrintSpy,
          configurable: true,
        });
      }
      return appended as never;
    });

    const sampleBooking: AdminBooking = {
      id: "evt_1",
      reference: "BK-A17C5743C1",
      status: "expired",
      paymentStatus: "unpaid",
      customerId: "cust_1",
      customer: {
        id: "cust_1",
        fullName: "GABRIEL PLAYSYT",
        email: "gabrielplaysyt80@gmail.com",
        phoneNumber: "+639283586680",
      },
      eventType: "other",
      eventDate: "2027-01-01T00:00:00Z",
      eventTime: "13:00",
      guestCount: 25,
      venueName: "Ormoc City, Eastern Visayas",
      venueAddress: "2J6C+X74, Alta Vista, Ormoc City, Leyte, Philippines",
      city: "Ormoc City",
      notes: null,
      providerRequestCount: 0,
      pendingProviderRequestCount: 0,
      acceptedProviderRequestCount: 0,
      waitingPaymentProviderRequestCount: 0,
      paymentProcessingProviderRequestCount: 0,
      confirmedProviderRequestCount: 0,
      inProgressProviderRequestCount: 0,
      completedProviderRequestCount: 0,
      rejectedProviderRequestCount: 0,
      cancelledProviderRequestCount: 0,
      expiredProviderRequestCount: 0,
      totalAmount: 6212,
      totalPaidAmount: 0,
      totalRefundedAmount: 0,
      outstandingAmount: 6212,
      providerRequests: [],
      payments: [],
      createdAt: "2026-12-01T00:00:00Z",
      updatedAt: "2026-12-06T00:00:00Z",
      confirmedAt: null,
      completedAt: null,
      cancelledAt: null,
    };

    const {unmount: unmountBooking} = render(
      <BookingDetailsDrawer
        booking={sampleBooking}
        open
        onOpenChange={vi.fn()}
        openBookingHref="/admin/bookings?search=BK-A17C5743C1"
      />,
    );

    const bookingDialog = screen.getByRole("dialog", {
      name: "Booking BK-A17C5743C1",
    });
    expect(within(bookingDialog).getByText("Other")).toBeVisible();
    expect(within(bookingDialog).queryByText("other")).not.toBeInTheDocument();

    await user.click(within(bookingDialog).getByRole("button", {name: "Print"}));
    expect(mainWindowPrintSpy).not.toHaveBeenCalled();
    expect(iframePrintSpies).toHaveLength(1);
    expect(iframePrintSpies[0]).toHaveBeenCalledTimes(1);

    const bookingFrame = document.querySelector<HTMLIFrameElement>(
      "iframe[data-feasta-print-frame='true']",
    )!;
    const bookingHtml = bookingFrame.contentDocument?.documentElement.outerHTML ?? "";
    expect(bookingHtml).toContain('data-feasta-logo="true"');
    expect(bookingHtml).toContain("Admin Booking Record");
    expect(bookingHtml).toContain("BK-A17C5743C1");
    expect(bookingHtml).toContain("GABRIEL PLAYSYT");
    expect(bookingHtml).toContain("₱6,212.00");
    expect(bookingHtml).not.toContain("Open in Maps");

    bookingFrame.contentWindow?.dispatchEvent(new Event("afterprint"));
    expect(
      document.querySelector("iframe[data-feasta-print-frame='true']"),
    ).toBeNull();
    unmountBooking();

    const {unmount: unmountReport} = render(
      <ReportRecordDetailsDrawer
        open
        onOpenChange={vi.fn()}
        record={{
          module: "subscriptions",
          periodLabel: "All time",
          availableToWithdrawFormatted: "₱499.00",
          row: {
            id: "psub_00b04f59cc804c9c84ef4826",
            dateLabel: "Dec 6, 2026, 10:42 PM",
            reference: "psub_00b04f59cc804c9c84ef4826",
            providerId: "prov_1",
            providerName: "bagong business",
            rateLabel: "Intro rate",
            methodLabel: "Card",
            periodLabel: "Dec 6, 2026 – Jan 5, 2027",
            amountFormatted: "₱499.00",
            statusLabel: "Paid",
            walletSyncLabel: "Credited to wallet",
          },
        }}
      />,
    );

    const reportDialog = screen.getByRole("dialog", {
      name: "Subscription payment details",
    });
    expect(
      within(reportDialog).getByText("Dec 6, 2026 – Jan 5, 2027"),
    ).toBeVisible();
    await user.click(
      within(reportDialog).getByRole("button", {name: "Full view"}),
    );
    expect(reportDialog.innerHTML).toContain("max-w-4xl");
    await user.click(within(reportDialog).getByRole("button", {name: "Print"}));
    expect(iframePrintSpies).toHaveLength(2);
    expect(iframePrintSpies[1]).toHaveBeenCalledTimes(1);

    const reportFrame = document.querySelector<HTMLIFrameElement>(
      "iframe[data-feasta-print-frame='true']",
    )!;
    const reportHtml = reportFrame.contentDocument?.documentElement.outerHTML ?? "";
    expect(reportHtml).toContain("Subscription Payment Record");
    expect(reportHtml).toContain("bagong business");
    expect(reportHtml).toContain("psub_00b04f59cc804c9c84ef4826");
    expect(reportHtml).toContain("Dec 6, 2026 – Jan 5, 2027");
    expect(reportHtml).toContain("Credited to wallet");
    unmountReport();

    const subscriberDetails: AdminSubscriberDetails = {
      subscriber: {
        providerId: "prov_1",
        providerName: "bagong business",
        ownerUid: "owner_1",
        providerEmail: "bagong@example.test",
        effectiveTier: "premium",
        effectiveStatus: "active",
        storedTier: "premium",
        storedStatus: "active",
        premiumFeaturesActive: true,
        currentPeriodStartAt: "2026-12-06T14:42:00.000Z",
        currentPeriodEndAt: "2027-01-05T14:42:00.000Z",
        cancelAtPeriodEnd: false,
        canceledAt: null,
        introUsed: true,
        publishedPackageCount: 4,
        maxPublishedPackages: null,
        publishedAddonCount: 2,
        maxPublishedAddonServices: null,
        maxPackageGalleryImages: 30,
        discoveryBoostWeight: 100,
        paymentCount: 1,
        totalPaidInCentavos: 49_900,
        formattedTotalPaid: "₱499.00",
        lastPaymentId: "psub_00b04f59cc804c9c84ef4826",
        lastAdminOverrideAction: null,
        lastAdminOverrideReason: null,
        lastAdminOverrideAt: null,
        lastAdminOverrideBy: null,
      },
      catalog: {
        catalogVersion: 2,
        billingPeriodDays: 30,
        gracePeriodDays: 7,
        basicPriceInCentavos: 0,
        formattedBasicPrice: "₱0.00",
        premiumPriceInCentavos: 99_900,
        formattedPremiumPrice: "₱999.00",
        premiumIntroPriceInCentavos: 49_900,
        formattedPremiumIntroPrice: "₱499.00",
        basicMaxPublishedPackages: 5,
        basicMaxPublishedAddonServices: 5,
        basicMaxPackageGalleryImages: 8,
        premiumMaxPackageGalleryImages: 30,
        premiumDiscoveryBoostWeight: 100,
        updatedAt: "2026-12-01T00:00:00.000Z",
      },
      payments: [
        {
          paymentId: "psub_00b04f59cc804c9c84ef4826",
          providerId: "prov_1",
          providerName: "bagong business",
          tier: "premium",
          usingIntro: true,
          amountInCentavos: 49_900,
          formattedAmount: "₱499.00",
          status: "paid",
          gatewayMode: "sandbox_mock",
          paymentMethod: "card",
          periodStartAt: "2026-12-06T14:42:00.000Z",
          periodEndAt: "2027-01-05T14:42:00.000Z",
          paidAt: "2026-12-06T14:42:00.000Z",
          createdAt: "2026-12-06T14:40:00.000Z",
          creditedToWallet: true,
        },
      ],
    };

    render(
      <ProviderSubscriptionDetailsDrawer
        subscriber={subscriberDetails.subscriber}
        details={subscriberDetails}
        open
        loading={false}
        onOpenChange={vi.fn()}
        onRetry={vi.fn()}
        onMutated={vi.fn()}
      />,
    );

    const subDialog = screen.getByRole("dialog", {name: "bagong business"});
    expect(within(subDialog).getByText("Card")).toBeVisible();
    expect(within(subDialog).queryByText("sandbox_mock")).not.toBeInTheDocument();

    await user.click(within(subDialog).getByRole("button", {name: "Print"}));
    expect(mainWindowPrintSpy).not.toHaveBeenCalled();
    expect(iframePrintSpies).toHaveLength(3);
    expect(iframePrintSpies[2]).toHaveBeenCalledTimes(1);

    const subFrame = document.querySelector<HTMLIFrameElement>(
      "iframe[data-feasta-print-frame='true']",
    )!;
    const subHtml = subFrame.contentDocument?.documentElement.outerHTML ?? "";
    expect(subHtml).toContain("Provider Subscription Record");
    expect(subHtml).toContain("bagong business");
    expect(subHtml).toContain("30 days");
    expect(subHtml).toContain("Card");
    expect(subHtml).not.toContain("Grant / extend complimentary Premium");
    expect(subHtml).not.toContain("Revoke Premium immediately");
  });
});
