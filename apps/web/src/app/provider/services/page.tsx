import {
  requireProviderCatalogAccess,
} from "@/lib/auth/session";
import {
  getServiceCategoryOptions,
} from "@/lib/service-categories/service-category-service";

import {
  ProviderServicesClient,
} from "./provider-services-client";
import Link from "next/link";

export default async function ProviderServicesPage() {
  const account =
    await requireProviderCatalogAccess();

  if (
    !account.provider ||
    account.provider.id !==
      account.providerId
  ) {
    return null;
  }

  const provider = account.provider;

  const serviceCategoryOptions =
    await getServiceCategoryOptions();

  const assignedServiceCategoryOptions =
    serviceCategoryOptions.filter(
      (category) =>
        provider.serviceCategories.includes(
          category.code,
        ),
    );

  return (
    <div className="grid gap-6">
    {provider.providerServiceType === "both" ? (
      <nav
        aria-label="Packages and services"
        className="inline-flex w-fit flex-wrap items-center gap-1 rounded-full border border-feasta-border-soft bg-white p-1 shadow-[0_4px_16px_rgb(0_75_59/0.03)]"
      >
        <Link
          href="/provider/packages"
          className="inline-flex min-h-9 items-center rounded-full px-4 text-sm font-bold text-feasta-text-secondary transition-colors hover:bg-secondary hover:text-primary-strong"
        >
          Packages
        </Link>
        <Link
          href="/provider/services"
          aria-current="page"
          className="inline-flex min-h-9 items-center rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground transition-colors"
        >
          Event Services
        </Link>
      </nav>
    ) : null}
    <ProviderServicesClient
      providerId={account.provider.id}
      isFreelancer={provider.businessRegistrationType === "individual"}
      providerApproved={
        provider.verificationStatus === "approved" &&
        provider.isActive &&
        !provider.isSuspended
      }
      serviceCategories={
        account.provider.serviceCategories
      }
      serviceCategoryOptions={
        assignedServiceCategoryOptions
      }
    />
    </div>
  );
}
