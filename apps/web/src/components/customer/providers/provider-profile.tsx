import {
  evaluateProviderServiceAreaCoverage,
  formatProviderServiceAreasSummary,
} from "@feasta/shared-types";
import {phpFormatter} from "@/components/shared/price-display";
import {ServicePortfolioGallery} from "@/components/shared/service-portfolio-gallery";
import {FreelanceServiceSummary} from "@/components/shared/freelance-service-summary";
import {ProviderRating} from "./provider-rating";
import {ProviderPublicReviews} from "./provider-public-reviews";
import {
  ProviderReviewsJumpLink,
  ProviderStorefrontTabs,
  type ProviderStorefrontTabItem,
} from "./provider-storefront-tabs";
import type {ProviderStorefrontTabId} from "@/lib/customer/providers/provider-storefront-tab";
import type {PublicReviewPage} from "@/lib/customer/providers/public-review-types";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  MapPin,
  Sparkles,
  Store,
  TriangleAlert,
  UsersRound,
} from "lucide-react";
import Link from "next/link";
import type {ReactNode} from "react";

import {
  ProviderPackageGrid,
  type ProviderPackageGridItem,
} from "@/components/customer/packages/provider-package-grid";
import {CustomerProviderMenu} from "@/components/customer/providers/customer-provider-menu";
import {ProviderSetupGallery} from "@/components/customer/providers/provider-setup-gallery";
import {providerContentCapabilities} from "@/lib/provider/provider-content-capabilities";
import {ProviderFavoriteControl} from "@/components/customer/favorites/provider-favorite-control";
import {Badge} from "@/components/ui/badge";
import type {PublicPackage} from "@/lib/customer/discovery/marketplace-types";
import {resolveOfferingPricePresentation} from "@/lib/customer/discovery/offering-discount-display";
import {
  humanizeProviderValue,
  providerServiceTypeLabel,
} from "@/lib/customer/providers/provider-catalog";
import type {PublicProviderDetail} from "@/lib/customer/providers/provider-detail-types";
import {parseMarketplaceReturnHref} from "@/lib/customer/providers/provider-query";
import {
  isMediaPackageCategory,
  mediaPackageHref,
  PUBLIC_PACKAGE_MARKETPLACE_PATH,
} from "@/lib/customer/providers/provider-route-policy";
import {
  serviceCategoryName,
  type ServiceCategoryOption,
} from "@/lib/service-categories/service-category-types";

export function ProviderProfile({
  serviceCategoryOptions = [],
  detail,
  backHref = "/customer/providers",
  initialTab,
  favoriteState,
  reviewPage = {reviews: [], nextCursor: null},
  plannedVenue = null,
}: {
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
  detail: PublicProviderDetail;
  reviewPage?: PublicReviewPage | null;
  backHref?: string;
  initialTab?: ProviderStorefrontTabId;
  plannedVenue?: {city: string; province?: string} | null;
  favoriteState?: {
    authenticated: boolean;
    favorited: boolean;
    loginReturnTo: string;
  };
}) {
  const {provider, packages} = detail;
  const capabilities = providerContentCapabilities(
    provider.serviceType,
    provider.categories,
  );
  const safeBackHref = parseMarketplaceReturnHref(backHref);
  const backLabel = safeBackHref.startsWith(PUBLIC_PACKAGE_MARKETPLACE_PATH)
    ? "Back to packages"
    : "Back to providers";
  const resolvedVenue =
    plannedVenue ??
    extractVenueFromHref(safeBackHref) ??
    extractVenueFromHref(backHref);
  const areaCoverage = resolvedVenue
    ? evaluateProviderServiceAreaCoverage(
        provider.serviceAreas,
        resolvedVenue.city,
        resolvedVenue.province,
      )
    : null;
  const serviceAreaSummary = formatProviderServiceAreasSummary(
    provider.serviceAreas,
    4,
  );
  const isOutOfCoverage =
    areaCoverage?.status === "out_of_coverage" ||
    areaCoverage?.status === "unrecognized_event_area";
  const capacity = providerCapacity(provider);
  const hasPlanningInformation = Boolean(
    capacity ||
      serviceAreaSummary ||
      provider.bookingLeadTimeDays !== null ||
      provider.operatingDays.length > 0,
  );

  const mediaPackages = (detail.services ?? []).filter((service) =>
    isMediaPackageCategory(service.category),
  );
  const otherServices = (detail.services ?? []).filter(
    (service) => !isMediaPackageCategory(service.category),
  );
  const packageCount = packages.length + mediaPackages.length;
  const menuImages =
    capabilities.catering && detail.menuImages && detail.menuImages.length > 0
      ? detail.menuImages
      : [];
  const setups =
    capabilities.catering && detail.setups && detail.setups.length > 0
      ? detail.setups
      : [];
  const reviewCount =
    typeof provider.reviewSummary?.totalReviews === "number"
      ? provider.reviewSummary.totalReviews
      : reviewPage?.reviews.length;

  const storefrontHeader = (
    <header className="overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white shadow-[0_14px_38px_rgb(0_75_59/0.07)]">
      {/* Compact storefront cover so Packages & tabs stay above the fold */}
      <div className="relative h-[clamp(9.5rem,20vw,15rem)] overflow-hidden bg-feasta-surface-muted">
        {provider.coverImageUrl ? (
          // Provider media is restricted by the canonical public provider normalizer.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={provider.coverImageUrl}
            alt={`${provider.businessName} cover image`}
            className="size-full object-cover"
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
        ) : (
          <div
            aria-hidden="true"
            className="feasta-brand-media-placeholder size-full"
          />
        )}

        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-black/50 via-black/10 to-transparent"
        />
      </div>

      {/* Identity */}
      <div className="p-5 sm:p-6 lg:px-8 lg:py-6">
        <div className="grid min-w-0 items-start gap-4 sm:grid-cols-[auto_minmax(0,1fr)] lg:grid-cols-[auto_minmax(0,1fr)_auto]">
          <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-[20px] border-4 border-white bg-feasta-canvas shadow-[0_8px_24px_rgb(0_75_59/0.14)] sm:size-24">
            {provider.logoUrl ? (
              // Provider media is restricted by the canonical public provider normalizer.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={provider.logoUrl}
                alt={`${provider.businessName} logo`}
                className="size-full object-contain p-2"
                decoding="async"
              />
            ) : (
              <Store
                aria-hidden="true"
                className="size-9 text-feasta-text-tertiary"
              />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Badge tone="success">{provider.approvalLabel} provider</Badge>
              {provider.categories.length > 0 ? (
                provider.categories.map((category) => (
                  <span
                    key={category}
                    className="inline-flex rounded-full border border-primary/10 bg-feasta-canvas px-3 py-1 text-xs font-semibold text-feasta-text-secondary"
                  >
                    {serviceCategoryName(category, serviceCategoryOptions)}
                  </span>
                ))
              ) : (
                <span className="max-w-full break-words rounded-full bg-secondary px-3 py-1 text-xs font-bold text-primary-strong">
                  {providerServiceTypeLabel(provider.serviceType)}
                </span>
              )}
            </div>

            <h1 className="mt-2 break-words text-2xl font-extrabold leading-[1.06] tracking-[-0.04em] text-foreground sm:text-3xl lg:text-[40px]">
              {provider.businessName}
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <ProviderRating summary={provider.reviewSummary} />
              <ProviderReviewsJumpLink />
              {provider.location ? (
                <p className="flex min-w-0 items-start gap-1.5 text-sm text-feasta-text-secondary">
                  <MapPin
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-primary"
                  />
                  <span className="min-w-0 break-words">
                    {provider.location}
                  </span>
                </p>
              ) : null}
              {serviceAreaSummary ? (
                <p className="inline-flex items-center gap-1.5 rounded-full border border-feasta-border-soft bg-feasta-canvas px-3 py-1 text-xs font-bold text-foreground">
                  <MapPin aria-hidden="true" className="size-3.5 text-primary" />
                  Serves: {serviceAreaSummary}
                </p>
              ) : null}
              {areaCoverage?.status === "covered" ? (
                <Badge tone="success" className="inline-flex items-center gap-1 text-xs">
                  <CheckCircle2 aria-hidden="true" className="size-3.5" />
                  Serves {areaCoverage.eventArea.city}
                </Badge>
              ) : null}
            </div>

            {provider.description ? (
              <p className="mt-3 max-w-3xl line-clamp-2 break-words text-sm leading-6 text-feasta-text-secondary">
                {provider.description}
              </p>
            ) : null}
          </div>

          {favoriteState ? (
            <div className="sm:col-start-2 lg:col-start-3 lg:row-start-1">
              <ProviderFavoriteControl
                providerId={provider.id}
                providerName={provider.businessName}
                initialFavorited={favoriteState.favorited}
                authenticated={favoriteState.authenticated}
                loginReturnTo={favoriteState.loginReturnTo}
                showLabel
                className="w-fit whitespace-nowrap"
              />
            </div>
          ) : null}
        </div>
        {isOutOfCoverage && resolvedVenue ? (
          <div
            role="alert"
            className="mt-4 flex flex-col gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <TriangleAlert
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 text-warning"
              />
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-foreground">
                  Does not serve {areaCoverage?.status === "out_of_coverage" ? areaCoverage.eventArea.label : resolvedVenue.city}
                </p>
                <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
                  {serviceAreaSummary
                    ? `${provider.businessName} only serves ${serviceAreaSummary}. Booking requests outside these areas cannot be submitted.`
                    : `Booking requests for ${resolvedVenue.city} cannot be submitted to this provider.`}
                </p>
              </div>
            </div>
            <Link
              href={safeBackHref}
              className="inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              Browse providers serving {areaCoverage?.status === "out_of_coverage" ? areaCoverage.eventArea.city : resolvedVenue.city}
              <ArrowRight aria-hidden="true" className="size-3.5" />
            </Link>
          </div>
        ) : null}
      </div>
    </header>
  );

  const aboutTabContent = (
    <div className="grid min-w-0 items-start gap-5 md:grid-cols-[minmax(0,1fr)_18rem] md:gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid min-w-0 gap-5 sm:gap-6">
        <section className="min-w-0 rounded-[24px] border border-feasta-border-soft bg-white p-5 shadow-[0_6px_22px_rgb(0_75_59/0.035)] sm:p-6 lg:p-7">
          <div className="max-w-3xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
              About this provider
            </p>

            <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.035em] text-foreground">
              Get to know {provider.businessName}.
            </h2>

            {provider.description ? (
              <p className="mt-4 whitespace-pre-line break-words text-sm leading-7 text-feasta-text-secondary sm:text-base sm:leading-8">
                {provider.description}
              </p>
            ) : (
              <OptionalEmptyState className="mt-4">
                This provider has not added a public description yet.
              </OptionalEmptyState>
            )}
          </div>
        </section>

        <section className="min-w-0 rounded-[24px] border border-feasta-border-soft bg-white p-5 shadow-[0_6px_22px_rgb(0_75_59/0.035)] sm:p-6 lg:p-7">
          <div className="max-w-3xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
              Services for your event
            </p>

            <h2 className="mt-2 text-2xl font-extrabold tracking-[-0.035em] text-foreground">
              What this provider can bring to your celebration.
            </h2>

            <p className="mt-3 text-sm leading-6 text-feasta-text-secondary sm:text-base sm:leading-7">
              Review the public service categories, supported event types, and
              listed service areas before deciding whether this provider fits
              your plans.
            </p>
          </div>

          <div className="mt-6 border-t border-feasta-divider pt-6">
            <div className="flex items-start gap-4">
              <div className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-secondary text-primary-strong">
                <Sparkles aria-hidden="true" className="size-5" />
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold tracking-[-0.02em] text-foreground">
                  Service categories
                </h3>

                <p className="mt-1 text-sm leading-6 text-feasta-text-secondary">
                  The kinds of event services this provider publicly offers.
                </p>

                {provider.categories.length > 0 ? (
                  <ul
                    className="mt-4 flex min-w-0 flex-wrap gap-2"
                    aria-label="Provider service categories"
                  >
                    {provider.categories.map((category) => (
                      <li key={category}>
                        <span className="inline-flex rounded-full border border-primary/10 bg-secondary px-3.5 py-2 text-sm font-bold text-primary-strong">
                          {serviceCategoryName(
                            category,
                            serviceCategoryOptions,
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <OptionalEmptyState className="mt-4">
                    No additional public service categories are listed.
                  </OptionalEmptyState>
                )}
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-feasta-divider pt-6">
            <div className="flex items-start gap-4">
              <div className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-secondary text-primary-strong">
                <CalendarDays aria-hidden="true" className="size-5" />
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold tracking-[-0.02em] text-foreground">
                  Supported event types
                </h3>

                <p className="mt-1 text-sm leading-6 text-feasta-text-secondary">
                  Celebrations this provider has chosen to support publicly.
                </p>

                {(() => {
                  const labels: string[] = [];
                  const seen = new Set<string>();
                  const add = (label: string) => {
                    const key = label.trim().toLowerCase();
                    if (!key || seen.has(key)) return;
                    seen.add(key);
                    labels.push(label);
                  };
                  for (const eventType of provider.eventTypes) {
                    add(humanizeProviderValue(eventType));
                  }
                  for (const pkg of packages) {
                    for (const label of pkg.customOccasionLabels ?? []) {
                      add(label);
                    }
                  }
                  return labels.length > 0 ? (
                    <ul className="mt-4 flex min-w-0 flex-wrap gap-2">
                      {labels.map((label) => (
                        <li key={label}>
                          <span className="inline-flex rounded-full border border-feasta-border-soft bg-feasta-canvas px-3.5 py-2 text-sm font-semibold text-feasta-text-secondary">
                            {label}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <OptionalEmptyState className="mt-4">
                      No supported event types have been publicly listed yet.
                    </OptionalEmptyState>
                  );
                })()}
              </div>
            </div>
          </div>

          <div className="mt-6 border-t border-feasta-divider pt-6">
            <div className="flex items-start gap-4">
              <div className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-secondary text-primary-strong">
                <MapPin aria-hidden="true" className="size-5" />
              </div>

              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold tracking-[-0.02em] text-foreground">
                  Listed service areas
                </h3>

                <p className="mt-1 text-sm leading-6 text-feasta-text-secondary">
                  Areas this provider has identified as places they serve.
                </p>

                {provider.serviceAreas.length > 0 ? (
                  <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                    {provider.serviceAreas.map((area) => (
                      <li
                        key={area}
                        className="flex min-w-0 items-start gap-2.5 rounded-xl border border-feasta-border-soft bg-feasta-canvas px-3.5 py-3"
                      >
                        <MapPin
                          aria-hidden="true"
                          className="mt-0.5 size-4 shrink-0 text-primary"
                        />

                        <span className="min-w-0 break-words text-sm font-semibold text-feasta-text-secondary">
                          {area}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <OptionalEmptyState className="mt-4">
                    This provider has not publicly listed additional service
                    areas.
                  </OptionalEmptyState>
                )}
              </div>
            </div>
          </div>
        </section>
      </div>

      <aside className="min-w-0 md:sticky md:top-36">
        <section
          aria-labelledby="provider-planning-details"
          className="overflow-hidden rounded-[24px] border border-feasta-border-soft bg-white shadow-[0_8px_26px_rgb(0_75_59/0.045)]"
        >
          <div className="border-b border-feasta-divider p-5">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-secondary text-primary-strong">
                <CalendarClock aria-hidden="true" className="size-[18px]" />
              </span>

              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.13em] text-primary-strong">
                  Event readiness
                </p>

                <h2
                  id="provider-planning-details"
                  className="mt-1 text-xl font-extrabold tracking-[-0.03em] text-foreground"
                >
                  Plan with confidence
                </h2>
              </div>
            </div>

            <p className="mt-4 text-sm leading-6 text-feasta-text-secondary">
              Review the provider&apos;s published planning details before
              considering them for your event.
            </p>
          </div>

          {hasPlanningInformation ? (
            <dl className="grid min-w-0">
              {serviceAreaSummary ? (
                <div className="flex min-w-0 items-start gap-3 border-b border-feasta-divider p-5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-feasta-canvas text-primary-strong">
                    <MapPin aria-hidden="true" className="size-[18px]" />
                  </span>

                  <div className="min-w-0">
                    <dt className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                      Service coverage
                    </dt>

                    <dd className="mt-1 break-words text-sm font-extrabold leading-5 text-foreground">
                      {serviceAreaSummary}
                    </dd>

                    <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
                      {areaCoverage?.status === "covered"
                        ? `Covers your event area (${areaCoverage.eventArea.label}).`
                        : isOutOfCoverage && resolvedVenue
                          ? `Does not cover ${areaCoverage?.status === "out_of_coverage" ? areaCoverage.eventArea.label : resolvedVenue.city}.`
                          : "Areas in Leyte where this provider accepts bookings."}
                    </p>
                  </div>
                </div>
              ) : null}

              {capacity ? (
                <div className="flex min-w-0 items-start gap-3 border-b border-feasta-divider p-5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-feasta-canvas text-primary-strong">
                    <UsersRound aria-hidden="true" className="size-[18px]" />
                  </span>

                  <div className="min-w-0">
                    <dt className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                      Guest capacity
                    </dt>

                    <dd className="mt-1 break-words text-sm font-extrabold leading-5 text-foreground">
                      {capacity}
                    </dd>

                    <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
                      Published guest range for this provider.
                    </p>
                  </div>
                </div>
              ) : null}

              {provider.bookingLeadTimeDays !== null ? (
                <div className="flex min-w-0 items-start gap-3 border-b border-feasta-divider p-5">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-feasta-canvas text-primary-strong">
                    <CalendarClock aria-hidden="true" className="size-[18px]" />
                  </span>

                  <div className="min-w-0">
                    <dt className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                      Booking lead time
                    </dt>

                    <dd className="mt-1 break-words text-sm font-extrabold leading-5 text-foreground">
                      {provider.bookingLeadTimeDays}{" "}
                      {provider.bookingLeadTimeDays === 1 ? "day" : "days"}
                    </dd>

                    <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
                      Minimum advance planning time listed by the provider.
                    </p>
                  </div>
                </div>
              ) : null}

              {provider.operatingDays.length > 0 ? (
                <div className="min-w-0 p-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-feasta-canvas text-primary-strong">
                      <CalendarDays
                        aria-hidden="true"
                        className="size-[18px]"
                      />
                    </span>

                    <div className="min-w-0 flex-1">
                      <dt className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                        Operating days
                      </dt>

                      <dd className="mt-3">
                        <ul
                          className="flex min-w-0 flex-wrap gap-1.5"
                          aria-label="Provider operating days"
                        >
                          {provider.operatingDays.map((day) => (
                            <li key={day}>
                              <span className="inline-flex rounded-lg border border-feasta-border-soft bg-feasta-canvas px-2.5 py-1.5 text-xs font-bold text-feasta-text-secondary">
                                {humanizeProviderValue(day)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </dd>
                    </div>
                  </div>
                </div>
              ) : null}
            </dl>
          ) : (
            <div className="p-5">
              <OptionalEmptyState>
                This provider has not added public planning information yet.
              </OptionalEmptyState>
            </div>
          )}

          <div className="border-t border-feasta-divider bg-feasta-canvas px-5 py-4">
            <p className="text-xs leading-5 text-feasta-text-secondary">
              These details come from the provider&apos;s published FEASTA
              profile and can help you decide whether their service fits your
              celebration.
            </p>
          </div>
        </section>
      </aside>
    </div>
  );

  const tabs: ProviderStorefrontTabItem[] = [
    {
      id: "packages",
      label: "Packages",
      count: packageCount,
      content: (
        <PackageSection
          packages={packages}
          provider={provider}
          mediaPackages={mediaPackages}
          marketplaceHref={safeBackHref}
        />
      ),
    },
  ];

  if (otherServices.length > 0) {
    tabs.push({
      id: "services",
      label: "Services",
      count: otherServices.length,
      content: (
        <section
          aria-labelledby="provider-offerings"
          className="rounded-[24px] border border-feasta-border-soft bg-card p-5 sm:p-6"
        >
          <h2
            id="provider-offerings"
            className="text-2xl font-extrabold text-foreground"
          >
            Service offerings
          </h2>
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
            {otherServices.map((service) => (
              <article
                key={service.id}
                className="min-w-0 rounded-xl border border-feasta-border-soft p-4"
              >
                <h3 className="break-words text-base font-bold">
                  {service.name}
                </h3>
                {service.pricingType === "custom_quote" ? (
                  <p className="mt-1 text-sm font-semibold">Request a quote</p>
                ) : service.price !== undefined ? (() => {
                  const presented = resolveOfferingPricePresentation({
                    amount: service.price,
                    activeDiscount: service.activeDiscount,
                  });
                  return (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                      <span>
                        {phpFormatter.format(presented.discountedAmount ?? service.price)}
                        {service.pricingType === "per_hour"
                          ? " per hour"
                          : service.pricingType === "per_guest"
                            ? " per guest"
                            : service.pricingType === "per_unit"
                              ? " per unit"
                              : service.pricingType === "fixed"
                                ? " per booking"
                                : ""}
                      </span>
                      {presented.activeDiscount && presented.originalAmount !== null ? (
                        <>
                          <span className="text-xs font-medium text-feasta-text-tertiary line-through">
                            {phpFormatter.format(presented.originalAmount)}
                          </span>
                          <span className="rounded-full bg-primary-tint px-2 py-0.5 text-[11px] font-extrabold text-primary-strong">
                            {presented.badgeLabel}
                          </span>
                        </>
                      ) : null}
                    </div>
                  );
                })() : null}
                {service.description ? (
                  <p className="mt-2 break-words text-sm text-feasta-text-secondary">
                    {service.description}
                  </p>
                ) : null}
                {service.portfolio ? (
                  <ServicePortfolioGallery portfolio={service.portfolio} />
                ) : null}
                {service.freelanceDetails ? (
                  <FreelanceServiceSummary details={service.freelanceDetails} />
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ),
    });
  }

  if (menuImages.length > 0) {
    tabs.push({
      id: "menu",
      label: "Menu",
      count: menuImages.length,
      content: (
        <section
          aria-labelledby="provider-menu"
          className="rounded-[24px] border border-feasta-border-soft bg-card p-5 sm:p-6"
        >
          <h2
            id="provider-menu"
            className="text-2xl font-extrabold text-foreground"
          >
            Menu &amp; catalog
          </h2>
          <p className="mb-4 mt-2 text-sm text-feasta-text-secondary">
            Choose a menu item and select the serving size that fits your event.
          </p>
          <CustomerProviderMenu
            providerId={provider.id}
            providerName={provider.businessName}
            menuImages={menuImages}
          />
        </section>
      ),
    });
  }

  if (setups.length > 0) {
    tabs.push({
      id: "setups",
      label: "Setups",
      count: setups.length,
      content: <ProviderSetupGallery setups={setups} />,
    });
  }

  tabs.push(
    {
      id: "reviews",
      label: "Reviews",
      count: reviewCount,
      content: (
        <ProviderPublicReviews
          key={provider.id}
          providerId={provider.id}
          summary={provider.reviewSummary}
          initialPage={reviewPage}
        />
      ),
    },
    {
      id: "about",
      label: "About",
      content: aboutTabContent,
    },
  );

  const defaultTabId: ProviderStorefrontTabId =
    packageCount === 0 && otherServices.length > 0 ? "services" : "packages";

  const storefrontFooter = (
    <section
      className="relative min-w-0 overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white shadow-[0_10px_30px_rgb(0_75_59/0.05)]"
      aria-labelledby="provider-next-step"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-28 -top-36 size-80 rounded-full bg-primary/[0.07] blur-3xl"
      />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -left-24 size-64 rounded-full bg-secondary/70 blur-3xl"
      />

      <div className="relative grid gap-6 p-5 sm:p-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end lg:p-7">
        <div className="max-w-3xl">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-[13px] bg-secondary text-primary-strong">
              <Sparkles aria-hidden="true" className="size-5" />
            </span>

            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
              Continue planning
            </p>
          </div>

          <h2
            id="provider-next-step"
            className="mt-4 max-w-2xl text-2xl font-extrabold tracking-[-0.04em] text-foreground sm:text-3xl"
          >
            Found something that fits your celebration?
          </h2>

          <p className="mt-2.5 max-w-2xl text-sm leading-7 text-feasta-text-secondary sm:text-base">
            You&apos;ve reviewed {provider.businessName}&apos;s services,
            supported events, service areas, planning details, and published
            packages. Continue exploring FEASTA to compare the options that work
            best for your event.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col lg:items-stretch">
          <Link
            href={PUBLIC_PACKAGE_MARKETPLACE_PATH}
            className={[
              "group inline-flex min-h-12 items-center justify-center gap-2",
              "rounded-full bg-primary px-5",
              "text-sm font-bold text-primary-foreground",
              "shadow-brand-soft",
              "transition-[transform,background-color,box-shadow]",
              "hover:-translate-y-0.5 hover:bg-primary-hover",
              "hover:shadow-brand",
              "focus-visible:outline-none focus-visible:ring-2",
              "focus-visible:ring-primary focus-visible:ring-offset-2",
              "motion-reduce:transform-none",
            ].join(" ")}
          >
            Explore packages
            <ArrowRight
              aria-hidden="true"
              className="size-4 transition-transform duration-normal group-hover:translate-x-0.5 motion-reduce:transform-none"
            />
          </Link>

          <Link
            href={safeBackHref}
            className={[
              "group inline-flex min-h-12 items-center justify-center gap-2",
              "rounded-full border border-feasta-border-strong bg-white px-5",
              "text-sm font-bold text-foreground",
              "transition-[transform,border-color,background-color,color]",
              "hover:-translate-y-0.5 hover:border-primary/25",
              "hover:bg-secondary hover:text-primary-strong",
              "focus-visible:outline-none focus-visible:ring-2",
              "focus-visible:ring-primary focus-visible:ring-offset-2",
              "motion-reduce:transform-none",
            ].join(" ")}
          >
            <ArrowLeft
              aria-hidden="true"
              className="size-4 transition-transform duration-normal group-hover:-translate-x-0.5 motion-reduce:transform-none"
            />
            {backLabel}
          </Link>
        </div>
      </div>
    </section>
  );

  return (
    <article className="grid min-w-0 gap-5 sm:gap-6">
      <Link
        href={safeBackHref}
        className={[
          "group inline-flex min-h-11 w-fit items-center gap-2",
          "rounded-full px-1",
          "text-sm font-bold text-primary-strong",
          "transition-colors",
          "hover:text-primary",
          "focus-visible:outline-none focus-visible:ring-2",
          "focus-visible:ring-primary focus-visible:ring-offset-2",
        ].join(" ")}
      >
        <ArrowLeft
          aria-hidden="true"
          className="size-4 transition-transform duration-normal group-hover:-translate-x-0.5 motion-reduce:transform-none"
        />

        {backLabel}
      </Link>

      <ProviderStorefrontTabs
        key={provider.id}
        tabs={tabs}
        defaultTabId={defaultTabId}
        initialTabId={initialTab}
        header={storefrontHeader}
        footer={storefrontFooter}
      />
    </article>
  );
}

function PackageSection({
  packages,
  provider,
  mediaPackages,
  marketplaceHref,
}: {
  packages: readonly PublicPackage[];
  provider: PublicProviderDetail["provider"];
  mediaPackages: NonNullable<PublicProviderDetail["services"]>;
  marketplaceHref: string;
}) {
  const packageCount = packages.length + mediaPackages.length;
  return (
    <section
      className="relative min-w-0 overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white p-5 shadow-[0_8px_28px_rgb(0_75_59/0.04)] sm:p-6 lg:p-7"
      aria-labelledby={
        packages.length === 0 && mediaPackages.length
          ? "provider-packages-label"
          : "provider-packages"
      }
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-28 -top-32 size-72 rounded-full bg-primary/[0.04] blur-3xl"
      />

      <div className="relative">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-3xl">
            <p
              id="provider-packages-label"
              className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong"
            >
              Packages from this provider
            </p>

            <h2
              id="provider-packages"
              className="mt-1.5 text-2xl font-extrabold tracking-[-0.035em] text-foreground sm:text-3xl"
            >
              Ready-made starting points for your event.
            </h2>

            <p className="mt-2 max-w-2xl text-sm leading-6 text-feasta-text-secondary sm:text-base sm:leading-7">
              Review published packages from {provider.businessName}, including
              event type, guest capacity, and package price.
            </p>
          </div>

          {packageCount > 0 ? (
            <div className="shrink-0 rounded-xl bg-feasta-canvas px-3.5 py-2.5">
              <p className="text-xs font-semibold text-feasta-text-secondary">
                <span className="font-extrabold text-foreground">
                  {packageCount}
                </span>{" "}
                {packageCount === 1
                  ? "published package"
                  : "published packages"}
              </p>
            </div>
          ) : null}
        </div>

        {packageCount > 0 ? (
          <div className="mt-5">
            <ProviderPackageGrid
              marketplaceHref={marketplaceHref}
              items={[
                ...packages.map((packageRecord): ProviderPackageGridItem => ({
                  key: packageRecord.id,
                  packageRecord,
                })),
                ...mediaPackages.map((service): ProviderPackageGridItem => {
                  const cover = service.portfolio?.photos.find(
                    ({id}) => id === service.portfolio?.coverAssetId,
                  );
                  const fullPayment =
                    service.pricingType === "fixed" &&
                    service.price !== undefined &&
                    service.price > 0 &&
                    service.revision !== undefined;
                  const priceSuffix =
                    service.pricingType === "per_hour"
                      ? "per hour"
                      : service.pricingType === "per_guest"
                        ? "per guest"
                        : service.pricingType === "per_unit"
                          ? "per unit"
                          : undefined;
                  return {
                    key: `media-${service.id}`,
                    detailHref: mediaPackageHref(provider.id, service.id),
                    priceSuffix,
                    unknownPriceLabel:
                      service.pricingType === "custom_quote"
                        ? "Request a quote"
                        : undefined,
                    packageRecord: {
                      id: service.id,
                      providerId: provider.id,
                      providerName: provider.businessName,
                      name: service.name,
                      description: service.description,
                      imageUrl: cover?.thumbnailUrl ?? null,
                      eventType: provider.eventTypes[0] ?? null,
                      occasionMatchIds: provider.eventTypes,
                      minimumGuests: provider.minimumGuests,
                      maximumGuests: provider.maximumGuests,
                      price:
                        service.pricingType === "custom_quote"
                          ? null
                          : (service.price ?? null),
                      paymentPolicy: fullPayment ? "full_payment" : null,
                      inclusions: [],
                      ...(service.activeDiscount ? {activeDiscount: service.activeDiscount} : {}),
                    },
                  };
                }),
              ]}
            />
          </div>
        ) : (
          <div className="mt-5 grid place-items-center rounded-[20px] border border-dashed border-feasta-border-strong bg-feasta-canvas px-5 py-8 text-center">
            <div className="max-w-md">
              <span className="mx-auto grid size-12 place-items-center rounded-[14px] bg-secondary text-primary-strong">
                <Sparkles aria-hidden="true" className="size-5" />
              </span>

              <h3 className="mt-4 text-lg font-extrabold tracking-[-0.02em] text-foreground">
                No public packages currently listed.
              </h3>

              <p className="mt-2 text-sm leading-6 text-feasta-text-secondary">
                You can still review {provider.businessName}&apos;s services,
                supported events, service areas, and planning information in the
                About tab.
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function OptionalEmptyState({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <p
      className={`rounded-xl border border-dashed border-feasta-border-strong bg-feasta-canvas p-4 text-sm leading-6 text-feasta-text-secondary ${className}`}
    >
      {children}
    </p>
  );
}

function providerCapacity(
  provider: PublicProviderDetail["provider"],
): string | null {
  const minimum = provider.minimumGuests;
  const maximum = provider.maximumGuests;
  if (minimum && maximum && minimum <= maximum) {
    return `${minimum.toLocaleString("en-PH")}\u2013${maximum.toLocaleString("en-PH")} guests`;
  }
  if (maximum) return `Up to ${maximum.toLocaleString("en-PH")} guests`;
  if (minimum) return `From ${minimum.toLocaleString("en-PH")} guests`;
  return null;
}

function extractVenueFromHref(
  href: string,
): {city: string; province?: string} | null {
  const queryIndex = href.indexOf("?");
  if (queryIndex === -1) return null;
  const params = new URLSearchParams(href.slice(queryIndex + 1));
  const city = params.get("eventVenueCity")?.trim() ?? "";
  if (!city) return null;
  const province = params.get("eventVenueProvince")?.trim() || undefined;
  return {city, province};
}
