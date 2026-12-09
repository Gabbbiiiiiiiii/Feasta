import {beforeEach, describe, expect, it, vi} from "vitest";

const mocks = vi.hoisted(() => ({
  requireApprovedProvider: vi.fn(),
  paymentDocs: [] as Array<{id: string; exists?: boolean; data: () => Record<string, unknown>}>,
  earningDocs: [] as Array<{id: string; data: () => Record<string, unknown>}>,
  requestsById: new Map<string, Record<string, unknown>>(),
  eventsById: new Map<string, Record<string, unknown>>(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/auth/session", () => ({
  requireApprovedProvider: mocks.requireApprovedProvider,
}));

vi.mock("@/lib/firebase/admin", () => ({
  adminDb: {
    collection: (name: string) => {
      const chain = {
        where: () => chain,
        limit: () => chain,
        get: async () => {
          const docs =
            name === "payments"
              ? mocks.paymentDocs
              : name === "providerEarnings"
                ? mocks.earningDocs
                : [];
          return {size: docs.length, docs};
        },
        doc: (id: string) => ({
          collectionName: name,
          id,
          get: async () => {
            if (name === "payments") {
              const found = mocks.paymentDocs.find((doc) => doc.id === id);
              return found
                ? {id: found.id, exists: true, data: found.data}
                : {id, exists: false, data: () => undefined};
            }
            return {id, exists: false, data: () => undefined};
          },
        }),
      };
      return chain;
    },
    getAll: async (...refs: Array<{collectionName: string; id: string}>) =>
      refs.map((ref) => {
        const store =
          ref.collectionName === "providerRequests"
            ? mocks.requestsById
            : mocks.eventsById;
        const data = store.get(ref.id);
        return {
          id: ref.id,
          exists: Boolean(data),
          data: () => data,
        };
      }),
  },
}));

import {
  getProviderPaymentReportDetail,
  getProviderPaymentsReport,
} from "@/lib/provider/reports/provider-payments-report-service";

function makeDoc(id: string, data: Record<string, unknown>) {
  return {id, exists: true, data: () => data};
}

beforeEach(() => {
  mocks.requireApprovedProvider.mockReset();
  mocks.requireApprovedProvider.mockResolvedValue({providerId: "prov_1"});
  mocks.paymentDocs = [];
  mocks.earningDocs = [];
  mocks.requestsById = new Map();
  mocks.eventsById = new Map();
});

describe("getProviderPaymentsReport multi-payment reconciliation", () => {
  it("retains all payments sharing a providerRequestId (down payment + remaining balance) and reconciles net earnings", async () => {
    mocks.requestsById.set("req_multi", {
      providerId: "prov_1",
      mainEventId: "evt_multi",
      customerId: "cust_1",
      status: "completed",
      eventType: "wedding",
      eventDate: "2026-11-20T09:00:00.000Z",
      packageName: "Grand Wedding Buffet",
      customerFirstName: "Maria",
      customerLastName: "Santos",
    });
    mocks.eventsById.set("evt_multi", {
      customerId: "cust_1",
      status: "completed",
      eventType: "wedding",
      eventDate: "2026-11-20T09:00:00.000Z",
    });

    mocks.paymentDocs = [
      makeDoc("pay_down", {
        paymentId: "pay_down",
        providerId: "prov_1",
        providerRequestId: "req_multi",
        mainEventId: "evt_multi",
        customerId: "cust_1",
        status: "paid",
        paymentType: "provider_down_payment",
        paymentChoice: "minimum",
        refundStatus: null,
        amountInCentavos: 1_000_000,
        currency: "PHP",
        createdAt: "2026-11-01T08:00:00.000Z",
        paidAt: "2026-11-01T08:05:00.000Z",
      }),
      makeDoc("pay_balance", {
        paymentId: "pay_balance",
        providerId: "prov_1",
        providerRequestId: "req_multi",
        mainEventId: "evt_multi",
        customerId: "cust_1",
        status: "paid",
        paymentType: "provider_balance",
        paymentChoice: "remaining_balance",
        refundStatus: null,
        amountInCentavos: 980_000,
        currency: "PHP",
        createdAt: "2026-11-15T08:00:00.000Z",
        paidAt: "2026-11-15T08:05:00.000Z",
      }),
    ];

    mocks.earningDocs = [
      makeDoc("earn_down", {
        providerId: "prov_1",
        paymentId: "pay_down",
        earningAmountInCentavos: 1_000_000,
        reversedAmountInCentavos: 0,
        netEarningAmountInCentavos: 1_000_000,
      }),
      makeDoc("earn_balance", {
        providerId: "prov_1",
        paymentId: "pay_balance",
        earningAmountInCentavos: 980_000,
        reversedAmountInCentavos: 0,
        netEarningAmountInCentavos: 980_000,
      }),
    ];

    const report = await getProviderPaymentsReport();

    expect(report.summary.paymentCount).toBe(2);
    expect(report.summary.providerEarnedInCentavos).toBe(1_980_000);
    expect(report.summary.providerReversedInCentavos).toBe(0);
    expect(report.summary.providerNetInCentavos).toBe(1_980_000);
    expect(report.rows.map((row) => row.paymentId)).toEqual([
      "pay_balance",
      "pay_down",
    ]);

    // Detail loading also works on multi-payment bookings.
    const detail = await getProviderPaymentReportDetail("pay_balance");
    expect(detail.payment.paymentId).toBe("pay_balance");
    expect(detail.payment.amountInCentavos).toBe(980_000);
  });

  it("reports unmatched/orphaned providerEarnings transparently so gaps never disappear silently", async () => {
    mocks.earningDocs = [
      makeDoc("earn_orphan", {
        providerId: "prov_1",
        paymentId: "pay_deleted_legacy",
        earningAmountInCentavos: 1_800_000,
        reversedAmountInCentavos: 0,
        netEarningAmountInCentavos: 1_800_000,
        createdAt: "2026-10-01T08:00:00.000Z",
      }),
    ];

    const report = await getProviderPaymentsReport();

    expect(report.rows).toHaveLength(0);
    expect(report.unmatchedEarningsCount).toBe(1);
    expect(report.unmatchedEarningsNetInCentavos).toBe(1_800_000);
  });
});
