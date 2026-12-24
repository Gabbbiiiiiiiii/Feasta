import {getPackageOccasionOptions} from "@/lib/provider/package-occasion-options-service";
import {providerContentCapabilities} from "@/lib/provider/provider-content-capabilities";
import Link from "next/link";

import {
  requireProviderCatalogAccess,
} from "@/lib/auth/session";
import {
  getProviderPackagePaymentPolicyBounds,
} from "@/lib/provider/provider-package-payment-policy-service";

import {
  getActiveServiceCategoryOptions,
} from "@/lib/service-categories/service-category-service";
import {getProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

import {
  ProviderPackagesClient,
} from "./provider-packages-client";

export default async function ProviderPackagesPage() {
  const account =
    await requireProviderCatalogAccess();

  if (
    !account.provider ||
    account.provider.id !==
      account.providerId
  ) {
    return null;
  }

  const providerServiceCategories =
    account.provider.serviceCategories;

  const capabilities = providerContentCapabilities(account.provider.providerServiceType, account.provider.serviceCategories);

  const [occasionCatalog, paymentPolicyBounds, activeServiceCategoryOptions, subscription] =
    await Promise.all([
      capabilities.packages ? getPackageOccasionOptions() : Promise.resolve(null),
      getProviderPackagePaymentPolicyBounds(),
      getActiveServiceCategoryOptions(),
      getProviderSubscriptionWorkspace().catch(() => null),
    ]);

  const packageCategoryOptions =
    activeServiceCategoryOptions
      .filter(
        (category) =>
          category.serviceType ===
            "catering" &&
          providerServiceCategories.includes(
            category.code,
          ),
      )
      .map((category) => ({
        code: category.code,
        name: category.name,
      }));

  return (
    <div className="grid gap-6">
    {account.provider.providerServiceType === "both" ? (
      <nav
        aria-label="Packages and services"
        className="inline-flex w-fit flex-wrap items-center gap-1 rounded-full border border-feasta-border-soft bg-white p-1 shadow-[0_4px_16px_rgb(0_75_59/0.03)]"
      >
        <Link
          href="/provider/packages"
          aria-current="page"
          className="inline-flex min-h-9 items-center rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground transition-colors"
        >
          Packages
        </Link>
        <Link
          href="/provider/services"
          className="inline-flex min-h-9 items-center rounded-full px-4 text-sm font-bold text-feasta-text-secondary transition-colors hover:bg-secondary hover:text-primary-strong"
        >
          Event Services
        </Link>
      </nav>
    ) : null}
    {capabilities.packages ? <ProviderPackagesClient
      occasionCatalog={occasionCatalog}
      packageCategoryOptions={packageCategoryOptions}
      providerServiceType={account.provider.providerServiceType}
      serviceCategories={account.provider.serviceCategories}
      providerId={account.provider.id}
      eventTypesSupported={
        account.provider.eventTypesSupported
      }
      minGuestsPerEvent={
        account.provider.minGuestsPerEvent
      }
      maxGuestsPerEvent={
        account.provider.maxGuestsPerEvent
      }
      paymentPolicyBounds={paymentPolicyBounds}
      premiumPromo={subscription?.promo ?? null}
      maxPackageGalleryImages={subscription?.features.maxPackageGalleryImages}
      providerApproved={
        account.provider.verificationStatus === "approved" &&
        account.provider.isActive &&
        !account.provider.isSuspended
      }
    /> : <section className="rounded-xl border border-border bg-card p-6"><h1 className="text-2xl font-bold">Your service catalog</h1><p className="mt-2 text-muted-foreground">Manage your service offerings in Services.</p><Link href="/provider/services" className="mt-3 inline-flex min-h-11 items-center font-bold text-primary-strong underline focus-visible:ring-2 focus-visible:ring-primary">Manage services</Link></section>}
    </div>
  );
}
