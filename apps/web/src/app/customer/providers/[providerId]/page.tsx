import {getPublicReviewPage} from "@/lib/customer/providers/public-review-service";
import {notFound} from "next/navigation";

import {ProviderProfile} from "@/components/customer/providers/provider-profile";
import {parseProviderStorefrontTab} from "@/lib/customer/providers/provider-storefront-tab";
import {getOptionalAccountContext} from "@/lib/auth/session";
import {getCustomerFavoriteProviderIds} from "@/lib/customer/favorites/customer-favorite-service";
import {getPublicProviderDetail} from "@/lib/customer/providers/provider-detail-service";
import {
  parseMarketplaceReturnHref,
  providerProfileHref,
} from "@/lib/customer/providers/provider-query";
import {getServiceCategoryOptions} from "@/lib/service-categories/service-category-service";

export default async function PublicProviderDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{providerId: string}>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{providerId}, query, account] = await Promise.all([
    params,
    searchParams,
    getOptionalAccountContext(),
  ]);
  const [
    detail,
    serviceCategoryOptions,
  ] = await Promise.all([
    getPublicProviderDetail(providerId),
    getServiceCategoryOptions(),
  ]);

  if (!detail) notFound();
  const reviewPage = await getPublicReviewPage(providerId).catch(() => null);
  const backHref = parseMarketplaceReturnHref(query.returnTo);
  const initialTab = parseProviderStorefrontTab(
    typeof query.tab === "string" ? query.tab : undefined,
  );
  const directVenueCity =
    typeof query.eventVenueCity === "string" ? query.eventVenueCity.trim() : "";
  const directVenueProvince =
    typeof query.eventVenueProvince === "string"
      ? query.eventVenueProvince.trim() || undefined
      : undefined;
  const plannedVenue = directVenueCity
    ? {city: directVenueCity, province: directVenueProvince}
    : null;
  const authenticatedCustomer = account?.role === "customer" &&
    account.emailVerified;
  const favoriteProviderIds = authenticatedCustomer
    ? await getCustomerFavoriteProviderIds(account.uid, [providerId])
    : new Set<string>();

  return (
    <ProviderProfile
      detail={detail}
      reviewPage={reviewPage}
      backHref={backHref}
      initialTab={initialTab}
      plannedVenue={plannedVenue}
      serviceCategoryOptions={serviceCategoryOptions}
      favoriteState={{
        authenticated: authenticatedCustomer,
        favorited: favoriteProviderIds.has(providerId),
        loginReturnTo: providerProfileHref(providerId, backHref),
      }}
    />
  );
}
