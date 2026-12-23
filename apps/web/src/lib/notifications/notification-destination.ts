import type {FeastaNotification} from "./notification-types";
import {resolveCustomerNotificationDestination} from "@/lib/customer/notifications/customer-notification-destination";

const SAFE_RELATED_ID = /^[A-Za-z0-9_-]{1,160}$/u;

function isProviderBookingRequestNotification(
  type: string,
  title: string,
): boolean {
  if (
    type.includes("booking_request") ||
    type.includes("new_booking_request") ||
    (
      type.includes("request") &&
      !type.includes("cancellation") &&
      !type.includes("refund") &&
      !type.includes("booking_change")
    )
  ) {
    return true;
  }

  if (type === "booking" && title) {
    return (
      title.includes("new booking request") ||
      title.includes("new add-on request") ||
      title.includes("arranged payment declined")
    );
  }

  return false;
}

export function resolveNotificationDestination(
  role: "customer" | "provider" | "admin",
  notification: Pick<
    FeastaNotification,
    "type" | "relatedCollection" | "relatedId"
  > & {title?: string | null},
): string | null {
  if (role === "customer") {
    return resolveCustomerNotificationDestination(notification);
  }

  const type = notification.type.toLowerCase();
  const title = notification.title?.trim().toLowerCase() ?? "";
  const collection =
    notification.relatedCollection?.toLowerCase() ?? "";
  const relatedId =
    notification.relatedId &&
    SAFE_RELATED_ID.test(notification.relatedId)
      ? notification.relatedId
      : null;

  // Route tax-profile events before the generic unknown-collection fallback.
  if (
    (type === "provider_tax_profile_submitted" ||
      type === "provider_verification_submitted") &&
    role === "admin"
  ) {
    return collection === "providerverifications" && relatedId
      ? `/admin/providers?selected=${encodeURIComponent(relatedId)}`
      : "/admin/providers";
  }
  if ((type === "provider_tax_profile_verified" || type === "provider_tax_profile_rejected") && role === "provider") {
    return "/provider/tax-profile";
  }

  if (
    role === "admin" &&
    (type === "provider_subscription_paid" ||
      type === "provider_subscription_canceled" ||
      collection === "providersubscriptionpayments" ||
      collection === "providersubscriptions")
  ) {
    return "/admin/payments?tab=subscriptions";
  }

  if (
    role === "provider" &&
    (collection === "providersubscriptions" ||
      collection === "providersubscriptionpayments" ||
      type.includes("subscription"))
  ) {
    return "/provider/subscription";
  }

  if (
    role === "admin" &&
    (type === "complaint_submitted" || collection === "complaints")
  ) {
    return "/admin/complaints";
  }

  if (
    role === "admin" &&
    (type === "occasion_suggestion_submitted" ||
      collection === "provideroccasionsuggestions")
  ) {
    return "/admin/file-maintenance?tab=occasions";
  }

  if (
    role === "admin" &&
    (type === "provider_payout_attention_required" ||
      collection === "providerdisbursements")
  ) {
    return "/admin/payments?tab=payouts";
  }

  if (role === "provider" && type === "special_request" && collection === "specialrequests") {
    return "/provider/requests";
  }

  if (
    role === "admin" &&
    (type === "provider_immediate_fund_requested" ||
      collection === "companyadvancerequests")
  ) {
    return "/admin/payments";
  }

  if (
    role === "provider" &&
    (type === "booking_change_requested" ||
      type === "booking_change_withdrawn")
  ) {
    return relatedId
      ? `/provider/bookings?request=${encodeURIComponent(relatedId)}`
      : "/provider/bookings";
  }

  if (
    role === "provider" &&
    (type === "provider_immediate_fund_rejected" ||
      type === "provider_immediate_fund_approved")
  ) {
    return "/provider/bookings";
  }

  if (role === "admin" && type === "customer_cancellation_requested") {
    return "/admin/bookings";
  }

  const knownCollections = [
    "chatrooms",
    "providerverifications",
    "payments",
    "reviews",
    "mainevents",
    "bookings",
    "providerrequests",
    "bookingproviderrequests",
    "companyadvancerequests",
    "providerrequestcancellationrequests",
  ];

  if (
    collection &&
    !knownCollections.includes(collection)
  ) {
    return role === "admin"
      ? "/admin/notifications"
      : null;
  }

  if (
    collection === "chatrooms" &&
    type === "new_message" &&
    relatedId
  ) {
    if (role === "provider") {
      return `/provider/messages?room=${encodeURIComponent(
        relatedId,
      )}`;
    }

    return null;
  }

  if (
    collection === "providerverifications" ||
    type.includes("verification")
  ) {
    return role === "admin"
      ? "/admin/providers"
      : "/provider/verification";
  }

  if (
    collection === "payments" ||
    type.includes("payment") ||
    type.includes("refund")
  ) {
    return role === "admin"
      ? "/admin/payments"
      : "/provider/reports?tab=payments";
  }

  if (
    collection === "reviews" ||
    type.includes("review")
  ) {
    return role === "admin"
      ? "/admin/reviews"
      : "/provider/reviews";
  }

  /*
   * Pending booking request notifications (including legacy `type: "booking"`
   * payloads titled "New Booking Request" / "New Add-on Request" /
   * "Arranged payment declined") belong in Booking Requests so the Provider
   * opens Request details directly to accept, decline, or arrange payment.
   */
  if (
    role === "provider" &&
    (collection === "providerrequests" || collection === "bookingproviderrequests") &&
    isProviderBookingRequestNotification(type, title)
  ) {
    return relatedId
      ? `/provider/requests?request=${encodeURIComponent(relatedId)}`
      : "/provider/requests";
  }

  if (
    role === "provider" &&
    collection === "providerrequests" &&
    (type === "booking" || type.includes("cancellation") || type.includes("booking_change"))
  ) {
    return relatedId
      ? `/provider/bookings?request=${encodeURIComponent(relatedId)}`
      : "/provider/bookings";
  }

  /*
   * A provider request represents work that still belongs in the
   * Booking Requests workflow. Keep this check before the broader
   * booking/type fallback below.
   */
  if (
    collection === "providerrequests" ||
    collection === "bookingproviderrequests" ||
    type.includes("booking_request") ||
    type.includes("new_booking_request") ||
    (
      type.includes("request") &&
      !type.includes("cancellation") &&
      !type.includes("refund")
    )
  ) {
    if (role === "admin") return "/admin/bookings";
    return relatedId
      ? `/provider/requests?request=${encodeURIComponent(relatedId)}`
      : "/provider/requests";
  }

  /*
   * Main events and canonical bookings belong to the provider's
   * Booking Management area rather than Booking Requests.
   */
  if (
    collection === "mainevents" ||
    collection === "bookings" ||
    type.includes("booking")
  ) {
    return role === "admin"
      ? "/admin/bookings"
      : "/provider/bookings";
  }

  return null;
}