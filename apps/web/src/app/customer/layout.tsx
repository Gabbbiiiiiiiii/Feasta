import type {Metadata} from "next";
import {getActiveOccasionOptions} from "@/lib/customer/planning/active-occasion-options-service";
import {headers} from "next/headers";
import {
  CUSTOMER_PAYMENT_RETURN_HEADER,
  isCustomerPaymentReturnPath,
} from "@/lib/customer/payments/payment-return-route-policy";

import {CustomerMarketplaceShell} from "@/components/customer/layout/customer-marketplace-shell";
import {PublicProviderMarketplaceShell} from "@/components/customer/layout/public-provider-marketplace-shell";
import {loadAccountManagementProfile} from "@/lib/auth/account-management";
import {getPendingCustomerReviewPromptsForUid} from "@/lib/customer/bookings/customer-booking-service";
import {
  getOptionalAccountContext,
  requireCustomer,
  requireVerifiedEmail,
} from "@/lib/auth/session";
import {
  PUBLIC_PROVIDER_MARKETPLACE_REQUEST_HEADER,
  PUBLIC_PROVIDER_MARKETPLACE_RETURN_HEADER,
  PUBLIC_PROVIDER_MARKETPLACE_PATH,
} from "@/lib/customer/providers/provider-route-policy";
import {
  getActiveServiceCategoryOptions,
} from "@/lib/service-categories/service-category-service";

export const metadata: Metadata = {
  title: {
    default: "FEASTA",
    template: "%s | FEASTA",
  },
  description:
    "Discover catering and event service providers through the FEASTA.",
};

export default async function CustomerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [
    requestHeaders,
    serviceCategoryOptions,
    occasionOptions,
  ] = await Promise.all([
    headers(),
    getActiveServiceCategoryOptions(),
    getActiveOccasionOptions(),
  ]);

  const publicMarketplaceRequest =
    requestHeaders.get(PUBLIC_PROVIDER_MARKETPLACE_REQUEST_HEADER) === "1";

  const marketplaceReturnTo =
    requestHeaders.get(PUBLIC_PROVIDER_MARKETPLACE_RETURN_HEADER) ??
    PUBLIC_PROVIDER_MARKETPLACE_PATH;

  if (publicMarketplaceRequest) {
    const account = await getOptionalAccountContext();

    if (account?.role === "customer" && account.emailVerified) {
      const [identity, pendingReviewPrompts] = await Promise.all([
        customerHeaderIdentity(account),
        getPendingCustomerReviewPromptsForUid(account.uid).catch(() => []),
      ]);
      return (
        <CustomerMarketplaceShell
          accountUid={account.uid}
          accountLabel={account.email ?? account.uid}
          isPhoneVerified={account.isPhoneVerified}
          initialPhoneNumber={account.phoneNumber}
          serviceCategoryOptions={serviceCategoryOptions}
          occasionOptions={occasionOptions}
          pendingReviewPrompts={pendingReviewPrompts}
          {...identity}
        >
          {children}
        </CustomerMarketplaceShell>
      );
    }

    return (
      <PublicProviderMarketplaceShell
        authReturnTo={marketplaceReturnTo}
        serviceCategoryOptions={serviceCategoryOptions}
          occasionOptions={occasionOptions}
      >
        {children}
      </PublicProviderMarketplaceShell>
    );
  }

  const paymentReturnTo = requestHeaders.get(CUSTOMER_PAYMENT_RETURN_HEADER);
  const user = requireVerifiedEmail(
    await (isCustomerPaymentReturnPath(paymentReturnTo)
      ? requireCustomer({returnTo: paymentReturnTo})
      : requireCustomer()),
  );
  const [identity, pendingReviewPrompts] = await Promise.all([
    customerHeaderIdentity(user),
    getPendingCustomerReviewPromptsForUid(user.uid).catch(() => []),
  ]);

  return (
    <CustomerMarketplaceShell
      accountUid={user.uid}
      accountLabel={user.email ?? user.uid}
      isPhoneVerified={user.isPhoneVerified}
      initialPhoneNumber={user.phoneNumber}
      serviceCategoryOptions={serviceCategoryOptions}
      occasionOptions={occasionOptions}
      pendingReviewPrompts={pendingReviewPrompts}
      {...identity}
    >
      {children}
    </CustomerMarketplaceShell>
  );
}

async function customerHeaderIdentity(account: Awaited<ReturnType<typeof requireCustomer>>) {
  const profile = await loadAccountManagementProfile(account).catch(() => null);
  return {
    accountFirstName: profile?.firstName ?? "",
    accountLastName: profile?.lastName ?? "",
    accountEmail: profile?.email || account.email || "",
  };
}
