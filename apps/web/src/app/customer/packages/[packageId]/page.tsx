import {parseProviderDirectoryReturnHref} from "@/lib/customer/providers/provider-query";
import type {Metadata} from "next";
import {notFound} from "next/navigation";

import {PackageDetail} from "@/components/customer/packages/package-detail";
import type {SpecialRequestAccessState} from "@/components/customer/packages/special-request-form";
import {getOptionalAccountContext} from "@/lib/auth/session";
import {getPublicPackageDetail} from "@/lib/customer/discovery/package-detail-service";
import {parseCustomerEventContext, parseCustomerPlanningContext} from "@/lib/customer/planning/event-planning-context";
import {getServiceCategoryOptions} from "@/lib/service-categories/service-category-service";

type CustomerPackageDetailPageProps = {
  params: Promise<{
    packageId: string;
  }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: CustomerPackageDetailPageProps): Promise<Metadata> {
  const {packageId} = await params;
  const detail = await getPublicPackageDetail(packageId);

  if (!detail) {
    return {
      title: "Package Not Found | FEASTA Marketplace",
    };
  }

  return {
    title: {
      absolute: `${detail.packageRecord.name} | FEASTA Marketplace`,
    },
    description:
      detail.packageRecord.description ??
      `Explore ${detail.packageRecord.name} from ${detail.provider.businessName} on FEASTA.`,
  };
}

export default async function CustomerPackageDetailPage({
  params,
  searchParams,
}: CustomerPackageDetailPageProps) {
  const [{packageId}, query] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<Record<string, string | string[] | undefined>>({}),
  ]);

  const [
    detail,
    serviceCategoryOptions,
    account,
  ] = await Promise.all([
    getPublicPackageDetail(packageId),
    getServiceCategoryOptions(),
    getOptionalAccountContext(),
  ]);

  if (!detail) {
    notFound();
  }

  const specialRequestAccess: SpecialRequestAccessState = !account
    ? "sign_in_required"
    : account.role !== "customer"
      ? "unavailable"
      : !account.emailVerified
        ? "verify_email_required"
        : !account.isPhoneVerified
          ? "verify_phone_required"
          : "ready";

  return (
    <PackageDetail
      detail={detail}
      eventContext={parseCustomerEventContext(query)}
      planningContext={parseCustomerPlanningContext(query)}
      bestFitReturnHref={query.returnTo ? parseProviderDirectoryReturnHref(query.returnTo) : undefined}
      serviceCategoryOptions={serviceCategoryOptions}
      specialRequestAccess={specialRequestAccess}
    />
  );
}
