import {
  defaultProviderSubscriptionCatalog,
  defaultProviderSubscriptionEntitlement,
  resolveEffectiveSubscriptionFeatures,
} from "@feasta/shared-types";
import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  requireApprovedProvider: vi.fn(),
  requestDocs: [] as Array<{id: string; data: () => Record<string, unknown>}>,
  earningDocs: [] as Array<{id: string; data: () => Record<string, unknown>}>,
  collectionCalls: [] as string[],
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/auth/session", () => ({
  requireApprovedProvider: mocks.requireApprovedProvider,
}));

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: {
    collection: (name: string) => {
      mocks.collectionCalls.push(name);
      const docs =
        name === "providerRequests"
          ? mocks.requestDocs
          : name === "providerEarnings"
            ? mocks.earningDocs
            : [];
      const chain = {
        where: () => chain,
        orderBy: () => chain,
        startAfter: () => chain,
        limit: () => chain,
        get: async () => ({docs}),
      };
      return chain;
    },
  },
}));

import {getProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
import type {ProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

function makeWorkspace(premium: boolean): ProviderSubscriptionWorkspace {
  const catalog = defaultProviderSubscriptionCatalog();
  const baseEntitlement = defaultProviderSubscriptionEntitlement("prov_1");
  const entitlement = premium
    ? {
        ...baseEntitlement,
        tier: "premium" as const,
        status: "active" as const,
        currentPeriodStartAt: "2026-11-01T00:00:00.000Z",
        currentPeriodEndAt: "2026-12-01T00:00:00.000Z",
      }
    : baseEntitlement;
  const features = resolveEffectiveSubscriptionFeatures(
    catalog,
    entitlement,
    Date.parse("2026-11-15T00:00:00.000Z"),
  );
  return {
    catalog,
    entitlement,
    features,
    publishedPackageCount: 4,
    publishedPackageLimit: premium ? null : 5,
    canPublishMore: true,
    premiumActive: premium,
    checkoutPriceInCentavos: premium ? 99_900 : 49_900,
    usingIntroPrice: !premium,
    promo: {
      providerId: "prov_1",
      showPremiumPromo: !premium,
      nearLimit: false,
      atLimit: false,
      publishedPackageCount: 4,
      publishedPackageLimit: premium ? null : 5,
      introPriceInCentavos: 49_900,
      regularPriceInCentavos: 99_900,
      checkoutPriceInCentavos: premium ? 99_900 : 49_900,
      usingIntroPrice: !premium,
      galleryLimit: premium ? 10 : 5,
      premiumGalleryLimit: 10,
    },
  };
}

function fakeDoc(id: string, data: Record<string, unknown>) {
  return {id, data: () => data};
}

beforeEach(() => {
  mocks.requireApprovedProvider.mockReset();
  mocks.requireApprovedProvider.mockResolvedValue({providerId: "prov_1"});
  mocks.requestDocs = [];
  mocks.earningDocs = [];
  mocks.collectionCalls = [];
});

describe("getProviderSubscriptionAnalytics", () => {
  it("returns locked basic payload without querying Firestore when provider is on Basic", async () => {
    const result = await getProviderSubscriptionAnalytics(makeWorkspace(false));

    expect(result.available).toBe(false);
    expect(result.level).toBe("basic");
    expect(result.earningsTrend).toEqual([]);
    expect(result.bookingsTrend).toEqual([]);
    expect(mocks.collectionCalls).toEqual([]);
  });

  it("computes monotonic funnel counts and reads providerEarnings net centavos in Manila time", async () => {
    mocks.requestDocs = [
      fakeDoc("req_1", {
        status: "pending",
        packageName: "Fiesta Bilao",
        createdAt: "2026-10-15T08:00:00.000Z",
      }),
      fakeDoc("req_2", {
        status: "waiting_for_down_payment",
        packageName: "Fiesta Bilao",
        createdAt: "2026-10-20T08:00:00.000Z",
      }),
      fakeDoc("req_3", {
        status: "confirmed",
        paymentStatus: "paid",
        packageName: "Fiesta Bilao",
        createdAt: "2026-10-31T17:00:00.000Z", // 2026-11-01 01:00 Asia/Manila
      }),
      fakeDoc("req_4", {
        status: "completed",
        paymentStatus: "paid",
        packageName: "Wedding Feast",
        createdAt: "2026-11-10T08:00:00.000Z",
      }),
      fakeDoc("req_5", {
        status: "cancelled",
        paymentStatus: "partially_refunded",
        packageName: "Wedding Feast",
        createdAt: "2026-11-12T08:00:00.000Z",
      }),
    ];

    mocks.earningDocs = [
      fakeDoc("earn_1", {
        status: "paid",
        earningAmountInCentavos: 500_000,
        reversedAmountInCentavos: 0,
        createdAt: "2026-10-15T08:00:00.000Z",
      }),
      fakeDoc("earn_2", {
        status: "available",
        earningAmountInCentavos: 800_000,
        reversedAmountInCentavos: 100_000,
        createdAt: "2026-10-31T17:00:00.000Z", // 2026-11-01 Asia/Manila
      }),
      fakeDoc("earn_3", {
        status: "reversed",
        earningAmountInCentavos: 300_000,
        reversedAmountInCentavos: 300_000,
        createdAt: "2026-11-10T08:00:00.000Z",
      }),
    ];

    const result = await getProviderSubscriptionAnalytics(makeWorkspace(true));

    expect(result.available).toBe(true);
    expect(result.requestCount).toBe(5);
    expect(result.acceptedCount).toBe(4);
    expect(result.paidOrCompletedCount).toBe(3);
    expect(result.completedCount).toBe(1);
    expect(result.acceptedCount).toBeGreaterThanOrEqual(
      result.paidOrCompletedCount,
    );
    expect(result.conversionRate).toBe(60);

    expect(result.totalEarningsInCentavos).toBe(1_200_000);
    expect(result.earningsTrend).toEqual([
      {month: "2026-10", amountInCentavos: 500_000},
      {month: "2026-11", amountInCentavos: 700_000},
    ]);
    expect(result.bookingsTrend).toEqual([
      {month: "2026-10", requestCount: 2, paidCount: 0, completedCount: 0},
      {month: "2026-11", requestCount: 3, paidCount: 3, completedCount: 1},
    ]);
    expect(result.topPackages).toEqual([
      {name: "Fiesta Bilao", requestCount: 3, paidCount: 1},
      {name: "Wedding Feast", requestCount: 2, paidCount: 2},
    ]);
  });

  it("filters both requests and earnings to the same custom date window", async () => {
    mocks.requestDocs = [
      fakeDoc("req_oct", {
        status: "completed",
        paymentStatus: "paid",
        packageName: "October Package",
        createdAt: "2026-10-15T08:00:00.000Z",
      }),
      fakeDoc("req_nov", {
        status: "completed",
        paymentStatus: "paid",
        packageName: "November Package",
        createdAt: "2026-11-10T08:00:00.000Z",
      }),
    ];
    mocks.earningDocs = [
      fakeDoc("earn_oct", {
        status: "paid",
        earningAmountInCentavos: 400_000,
        reversedAmountInCentavos: 0,
        createdAt: "2026-10-15T08:00:00.000Z",
      }),
      fakeDoc("earn_nov", {
        status: "paid",
        earningAmountInCentavos: 900_000,
        reversedAmountInCentavos: 0,
        createdAt: "2026-11-10T08:00:00.000Z",
      }),
    ];

    const result = await getProviderSubscriptionAnalytics(makeWorkspace(true), {
      datePreset: "custom",
      startDate: "2026-11-01",
      endDate: "2026-11-30",
    });

    expect(result.periodLabel).toBe("Nov 1, 2026 – Nov 30, 2026");
    expect(result.requestCount).toBe(1);
    expect(result.completedCount).toBe(1);
    expect(result.totalEarningsInCentavos).toBe(900_000);
    expect(result.earningsTrend).toEqual([
      {month: "2026-11", amountInCentavos: 900_000},
    ]);
    expect(result.topPackages).toEqual([
      {name: "November Package", requestCount: 1, paidCount: 1},
    ]);
  });
});
