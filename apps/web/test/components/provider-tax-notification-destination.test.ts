import {describe, expect, it} from "vitest";
import {resolveNotificationDestination} from "@/lib/notifications/notification-destination";

describe("provider tax-profile notification routing", () => {
  it("opens the exact Admin review when an application ID is provided", () => {
    expect(resolveNotificationDestination("admin", {
      type: "provider_tax_profile_submitted",
      relatedCollection: "providerVerifications",
      relatedId: "verification_one",
    })).toBe("/admin/providers?selected=verification_one");
  });
  it("falls back safely when the verification application ID is not available", () => {
    expect(resolveNotificationDestination("admin", {
      type: "provider_tax_profile_submitted",
      relatedCollection: "providerTaxProfiles",
      relatedId: "provider_one",
    })).toBe("/admin/providers");
  });
  it.each(["provider_tax_profile_verified", "provider_tax_profile_rejected"])(
    "sends %s to the provider tax profile", (type) => {
      expect(resolveNotificationDestination("provider", {
        type, relatedCollection: "providerTaxProfiles", relatedId: "provider_one",
      })).toBe("/provider/tax-profile");
    },
  );
  it("does not interpret unrelated notifications as tax events", () => {
    expect(resolveNotificationDestination("admin", {
      type: "new_message", relatedCollection: "chatrooms", relatedId: "room_one",
    })).toBeNull();
  });
  it("routes immediate fund requests to Admin payments", () => {
    expect(resolveNotificationDestination("admin", {
      type: "provider_immediate_fund_requested",
      relatedCollection: "companyAdvanceRequests",
      relatedId: "advance_req_one",
    })).toBe("/admin/payments");
  });
  it("routes immediate fund rejections to Provider bookings", () => {
    expect(resolveNotificationDestination("provider", {
      type: "provider_immediate_fund_rejected",
      relatedCollection: "providerRequests",
      relatedId: "provider_request_one",
    })).toBe("/provider/bookings");
  });
  it("routes customer cancellation requests to Admin bookings", () => {
    expect(resolveNotificationDestination("admin", {
      type: "customer_cancellation_requested",
      relatedCollection: "providerRequests",
      relatedId: "provider_request_one",
    })).toBe("/admin/bookings");
  });
  it("routes provider subscription events to Admin payments subscriptions tab", () => {
    expect(resolveNotificationDestination("admin", {
      type: "provider_subscription_paid",
      relatedCollection: "providerSubscriptionPayments",
      relatedId: "psub_123",
    })).toBe("/admin/payments?tab=subscriptions");
    expect(resolveNotificationDestination("admin", {
      type: "provider_subscription_canceled",
      relatedCollection: "providerSubscriptions",
      relatedId: "provider_123",
    })).toBe("/admin/payments?tab=subscriptions");
  });
  it("routes provider verification submissions directly to the selected Admin application", () => {
    expect(resolveNotificationDestination("admin", {
      type: "provider_verification_submitted",
      relatedCollection: "providerVerifications",
      relatedId: "verification_two",
    })).toBe("/admin/providers?selected=verification_two");
  });
  it("routes complaints, occasion suggestions, and payout alerts to their Admin pages", () => {
    expect(resolveNotificationDestination("admin", {
      type: "complaint_submitted",
      relatedCollection: "complaints",
      relatedId: "complaint_one",
    })).toBe("/admin/complaints");
    expect(resolveNotificationDestination("admin", {
      type: "occasion_suggestion_submitted",
      relatedCollection: "providerOccasionSuggestions",
      relatedId: "suggestion_one",
    })).toBe("/admin/file-maintenance?tab=occasions");
    expect(resolveNotificationDestination("admin", {
      type: "provider_payout_attention_required",
      relatedCollection: "providerDisbursements",
      relatedId: "disbursement_one",
    })).toBe("/admin/payments?tab=payouts");
  });
});