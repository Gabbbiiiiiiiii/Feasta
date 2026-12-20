import {
  evaluateProviderServiceAreaCoverage,
  formatProviderServiceAreasSummary,
} from "@feasta/shared-types";
import {ImageGallery} from "@/components/customer/discovery/image-gallery";
import {VisualStyleImageCarousel} from "@/components/customer/packages/visual-style-image-carousel";
import {
  ArrowRight,
  CalendarDays,
  Check,
  MapPin,
  PackageOpen,
  Tag,
  TriangleAlert,
  UsersRound,
} from "lucide-react";
import Link from "next/link";

import {ExpandablePackageDescription} from "./expandable-package-description";
import {
  DetailFact,
  packageGuestRange,
  packageRequestClassName,
  PackageBackLink,
  PackageInclusions,
  PackageProvider,
} from "./package-detail-sections";
import {CustomerAuthLink} from "@/components/customer/layout/customer-auth-provider";
import {PackagePaymentTerms} from "@/components/shared/package-payment-terms";
import {PriceDisplay} from "@/components/shared/price-display";
import {
  CATERING_PACKAGE_SERVICE_TIERS,
  cateringPackageServiceTierDescription,
  cateringPackageServiceTierLabel,
} from "@/lib/catering/catering-service-tier";
import type {
  PublicPackageDetail,
} from "@/lib/customer/discovery/marketplace-types";
import {formatPackageOccasionLabels} from "@/lib/customer/discovery/package-occasion-labels";
import {resolveOfferingPricePresentation} from "@/lib/customer/discovery/offering-discount-display";
import {
  humanizeProviderValue,
} from "@/lib/customer/providers/provider-catalog";
import {
  providerProfileHref,
} from "@/lib/customer/providers/provider-query";
import {
  PUBLIC_PACKAGE_MARKETPLACE_PATH,
} from "@/lib/customer/providers/provider-route-policy";
import {
  customerBookingPlanningQuery,
  type CustomerPlanningContext,
  type CustomerEventContext,
} from "@/lib/customer/planning/event-planning-context";
import {
  type ServiceCategoryOption,
} from "@/lib/service-categories/service-category-types";

export function PackageDetail({
  detail,
  eventContext = null,
  planningContext = null,
  bestFitReturnHref,
  serviceCategoryOptions = [],
}: {
  detail: PublicPackageDetail;
  eventContext?: CustomerEventContext | null;
  planningContext?: CustomerPlanningContext | null;
  bestFitReturnHref?: string;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
}) {
  const {
    packageRecord,
    provider,
  } = detail;

  const guestRange =
    packageGuestRange(packageRecord);

  const packageImages = packageRecord.imageUrls?.length
    ? packageRecord.imageUrls
    : packageRecord.imageUrl
      ? [packageRecord.imageUrl]
      : [];
  const galleryImages = packageImages.map((url, index) => ({
    url,
    title: `${packageRecord.name} - image ${index + 1}`,
  }));

  const inclusionGroups = [
    ...(packageRecord.foodChoiceGroups ?? []).map((group) => ({
      label: `${group.title}: choose ${group.selectionCount}`,
      items: group.options.map((option) => option.name),
    })),
    {label: "Equipment inclusions", items: packageRecord.equipmentInclusions ?? []},
    {label: "Food inclusions", items: detail.customization.foods},
    {label: "Decor inclusions", items: detail.customization.decorations},
    {label: "Furniture inclusions", items: detail.customization.furniture},
    {label: "Service inclusions", items: detail.customization.services},
  ].filter((group) => group.items.length > 0);

  const serviceOptions =
    CATERING_PACKAGE_SERVICE_TIERS.flatMap(
      (tier) => {
        const option =
          packageRecord.serviceOptions?.[tier];
        return option
          ? [{
              tier,
              option: {
                ...option,
                includedServices: [
                  ...new Set([
                    ...option.includedServices,
                    ...(option.decorInclusions ?? []),
                    ...(option.furnitureInclusions ?? []),
                    ...(option.equipmentInclusions ?? []),
                  ]),
                ],
              },
            }]
          : [];
      },
    );
  const themeOptions =
    packageRecord.themeOptions ?? [];

  const packagePath = `/customer/packages/${encodeURIComponent(
    packageRecord.id,
  )}`;
  const bookingPath = `${packagePath}/book`;
  const bookingQuery = new URLSearchParams(
    customerBookingPlanningQuery(eventContext, planningContext),
  );
  if (bestFitReturnHref) bookingQuery.set("returnTo", bestFitReturnHref);
  const eventContextQuery = bookingQuery.toString();
  const bookingHref = eventContextQuery
    ? `${bookingPath}?${eventContextQuery}`
    : bookingPath;
  const plannedVenue = planningContext?.eventVenue ?? null;
  const areaCoverage = plannedVenue
    ? evaluateProviderServiceAreaCoverage(
        provider.serviceAreas,
        plannedVenue.city,
        plannedVenue.province,
      )
    : null;
  const serviceAreaSummary = formatProviderServiceAreasSummary(
    provider.serviceAreas,
    4,
  );
  const blockedByServiceArea =
    areaCoverage?.status === "out_of_coverage" ||
    areaCoverage?.status === "unrecognized_event_area";
  const browseServingHref =
    bestFitReturnHref ?? PUBLIC_PACKAGE_MARKETPLACE_PATH;
  const hasEventFit = Boolean(
    packageRecord.eventType || guestRange || serviceAreaSummary,
  );
  const pricingUnitLabel =
    packageRecord.pricingModel === "per_pax"
      ? "per guest"
      : packageRecord.pricingModel === "per_bundle"
        ? "fixed bundle"
        : null;
  const pricePresentation = resolveOfferingPricePresentation({
    amount: packageRecord.price,
    activeDiscount: packageRecord.activeDiscount,
    pricingModel: packageRecord.pricingModel,
  });

  return (
    <article className="grid min-w-0 gap-4 [overflow-wrap:anywhere] sm:gap-5">
      {/* BACK NAVIGATION */}
      <PackageBackLink
        href={bestFitReturnHref ?? PUBLIC_PACKAGE_MARKETPLACE_PATH}
        label={bestFitReturnHref ? "Back to Best Fit" : undefined}
      />

      {/* 2-COLUMN STICKY LAYOUT ON DESKTOP; HERO → BOOKING → DETAILS ON MOBILE */}
      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-6">
        {/* HERO: TITLE + PROVIDER + PHOTO + COMPACT EVENT FIT */}
        <section className="min-w-0 overflow-hidden rounded-[22px] border border-feasta-border-soft bg-white p-4 shadow-[0_8px_28px_rgb(0_75_59/0.05)] sm:p-5 lg:col-start-1 lg:row-start-1">
          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
              Event package
            </p>

            <h1 className="mt-1 break-words text-xl font-extrabold tracking-[-0.03em] text-foreground sm:text-2xl">
              {packageRecord.name}
            </h1>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-feasta-text-secondary">
              <span>
                By{" "}
                <Link
                  href={providerProfileHref(
                    provider.id,
                    PUBLIC_PACKAGE_MARKETPLACE_PATH,
                  )}
                  className="font-bold text-primary-strong underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
                >
                  {provider.businessName}
                </Link>
              </span>

              {provider.location ? (
                <span className="inline-flex items-center gap-1 text-xs text-feasta-text-secondary sm:text-sm">
                  <MapPin
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-primary"
                  />
                  <span className="break-words">{provider.location}</span>
                </span>
              ) : null}
            </div>
          </div>

          <div className="mt-3.5">
            {galleryImages.length > 0 ? (
              <ImageGallery
                featured
                label="Package images"
                images={galleryImages}
              />
            ) : (
              <div className="flex items-center gap-2.5 rounded-xl bg-feasta-canvas px-3.5 py-2.5 text-xs text-feasta-text-tertiary">
                <PackageOpen aria-hidden="true" className="size-4 shrink-0" />
                No package images available
              </div>
            )}
          </div>

          {hasEventFit ? (
            <section
              aria-label="Event fit"
              className="mt-3.5 rounded-2xl border border-feasta-border-soft/80 bg-feasta-canvas/80 p-3 sm:p-3.5"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                {packageRecord.eventType ? (
                  <DetailFact
                    icon={<CalendarDays aria-hidden="true" />}
                    label="Event type"
                    value={formatPackageOccasionLabels(
                      packageRecord,
                      humanizeProviderValue,
                      {allLabel: "Fits All Occasions"},
                    ).join(", ")}
                  />
                ) : null}

                {guestRange ? (
                  <DetailFact
                    icon={<UsersRound aria-hidden="true" />}
                    label="Guest capacity"
                    value={guestRange}
                  />
                ) : null}

                {packageRecord.pricingModel === "per_bundle" &&
                packageRecord.maxDropOffOrderQuantity &&
                packageRecord.maxDropOffOrderQuantity > 1 ? (
                  <DetailFact
                    icon={<PackageOpen aria-hidden="true" />}
                    label="Order quantity limit"
                    value={`Up to ${packageRecord.maxDropOffOrderQuantity} packages per order`}
                  />
                ) : null}

                {serviceAreaSummary ? (
                  <DetailFact
                    icon={<MapPin aria-hidden="true" />}
                    label="Service coverage"
                    value={serviceAreaSummary}
                  />
                ) : null}
              </div>
            </section>
          ) : null}

          {packageRecord.description ? (
            <ExpandablePackageDescription
              description={packageRecord.description}
            />
          ) : null}
        </section>

        {/* STICKY BOOKING SIDEBAR (DESKTOP RIGHT / MOBILE IMMEDIATELY BELOW HERO) */}
        <aside
          aria-label="Price and booking"
          className="min-w-0 rounded-[22px] border border-feasta-border-soft bg-white p-4 shadow-[0_8px_28px_rgb(0_75_59/0.06)] sm:p-5 [overflow-wrap:anywhere] lg:sticky lg:top-24 lg:col-start-2 lg:row-span-5 lg:row-start-1"
        >
          <p className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
            {serviceOptions.length > 0
              ? "Starting from"
              : "Package price"}
          </p>

          <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
            <PriceDisplay amount={pricePresentation.discountedAmount} />
            {pricePresentation.activeDiscount &&
            !pricePresentation.isFixedTotalOnPerPax &&
            pricePresentation.originalAmount !== null ? (
              <span className="text-sm font-semibold text-feasta-text-tertiary line-through tabular-nums">
                {new Intl.NumberFormat("en-PH", {
                  style: "currency",
                  currency: "PHP",
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                }).format(pricePresentation.originalAmount)}
              </span>
            ) : null}
            {pricingUnitLabel ? (
              <span className="text-xs font-medium text-feasta-text-secondary">
                {pricingUnitLabel}
              </span>
            ) : null}
          </div>

          {pricePresentation.activeDiscount ? (
            <div className="mt-3 grid gap-1 rounded-xl border border-primary/20 bg-primary-tint/45 p-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5 font-extrabold text-primary-strong">
                <Tag aria-hidden="true" className="size-3.5 shrink-0" />
                <span>{pricePresentation.badgeLabel}</span>
                <span>·</span>
                <span>{pricePresentation.promoTitle}</span>
              </div>
              <p className="text-feasta-text-secondary">
                {pricePresentation.isFixedTotalOnPerPax
                  ? "Applied once to your package booking subtotal at checkout."
                  : "Discount applied automatically when you submit your booking."}
                {pricePresentation.endsAtLabel ? ` Valid until ${pricePresentation.endsAtLabel} (Manila).` : ""}
              </p>
              {pricePresentation.remainingSlots !== null ? (
                <p className="font-bold text-primary-strong">
                  {pricePresentation.remainingSlots} of {pricePresentation.activeDiscount.maxBookings} promo slot{pricePresentation.remainingSlots === 1 ? "" : "s"} left
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="mt-3">
            <PackagePaymentTerms compact source={packageRecord} />
          </div>

          {blockedByServiceArea && plannedVenue ? (
            <div
              role="alert"
              className="mt-3.5 grid gap-2.5 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-xs leading-5 text-foreground"
            >
              <div className="flex items-start gap-2">
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-warning"
                />
                <div>
                  <p className="font-extrabold">
                    Outside {provider.businessName}&apos;s service area
                  </p>
                  <p className="mt-0.5 text-feasta-text-secondary">
                    Does not serve{" "}
                    {areaCoverage?.status === "out_of_coverage"
                      ? areaCoverage.eventArea.label
                      : plannedVenue.city}
                    .
                    {serviceAreaSummary
                      ? ` Covered areas: ${serviceAreaSummary}.`
                      : ""}
                  </p>
                </div>
              </div>
              <Link
                href={browseServingHref}
                className={packageRequestClassName}
              >
                Browse providers serving{" "}
                {areaCoverage?.status === "out_of_coverage"
                  ? areaCoverage.eventArea.city
                  : plannedVenue.city}
                <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            </div>
          ) : (
            <CustomerAuthLink
              returnTo={bookingHref}
              href={bookingHref}
              className={packageRequestClassName}
            >
              Customize & request
              <ArrowRight
                aria-hidden="true"
                className="size-4 transition-transform duration-normal group-hover:translate-x-0.5 motion-reduce:transform-none"
              />
            </CustomerAuthLink>
          )}

          <p className="mt-3 text-[11px] leading-4 text-feasta-text-secondary">
            Requesting does not confirm a booking or charge you. The provider
            reviews your request first; payment is available after acceptance.
          </p>
        </aside>

        {/* SERVICE LEVELS — ADAPTIVE FOR 1 VS 2–3 TIERS */}
        {serviceOptions.length > 0 ? (
          <section
            aria-labelledby="package-service-options"
            className="min-w-0 rounded-[20px] border border-feasta-border-soft bg-white p-4 shadow-[0_4px_18px_rgb(0_75_59/0.03)] sm:p-5 lg:col-start-1"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
                  Catering service tiers
                </p>
                <h2
                  id="package-service-options"
                  className="mt-1 text-lg font-extrabold tracking-[-0.025em] text-foreground sm:text-xl"
                >
                  Available service levels
                </h2>
              </div>
              <p className="text-xs text-feasta-text-secondary">
                Choose your tier when customizing your request.
              </p>
            </div>

            <div
              className={
                serviceOptions.length === 1
                  ? "mt-3.5"
                  : "mt-3.5 grid gap-3 sm:grid-cols-2"
              }
            >
              {serviceOptions.map(({tier, option}) => {
                const tierPrice = resolveOfferingPricePresentation({
                  amount: option.price,
                  activeDiscount: packageRecord.activeDiscount,
                  pricingModel: packageRecord.pricingModel,
                });
                return (
                <article
                  key={tier}
                  className={
                    serviceOptions.length === 1
                      ? "grid min-w-0 gap-3.5 rounded-[16px] border border-feasta-border-soft bg-feasta-canvas/70 p-3.5 sm:grid-cols-[minmax(0,13.5rem)_minmax(0,1fr)] sm:items-start sm:p-4"
                      : "min-w-0 rounded-[16px] border border-feasta-border-soft bg-feasta-canvas/70 p-3.5 sm:p-4"
                  }
                >
                  <div className="min-w-0">
                    <h3 className="text-base font-extrabold text-foreground">
                      {cateringPackageServiceTierLabel(tier)}
                    </h3>
                    <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
                      {cateringPackageServiceTierDescription(tier)}
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-baseline gap-1.5 border-t border-feasta-divider pt-2.5">
                      <PriceDisplay amount={tierPrice.discountedAmount} />
                      {tierPrice.activeDiscount &&
                      !tierPrice.isFixedTotalOnPerPax &&
                      tierPrice.originalAmount !== null ? (
                        <span className="text-xs font-semibold text-feasta-text-tertiary line-through tabular-nums">
                          {new Intl.NumberFormat("en-PH", {
                            style: "currency",
                            currency: "PHP",
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          }).format(tierPrice.originalAmount)}
                        </span>
                      ) : null}
                      {pricingUnitLabel ? (
                        <span className="text-xs text-feasta-text-secondary">
                          {pricingUnitLabel}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {option.includedServices.length > 0 ? (
                    <ul
                      className={
                        serviceOptions.length === 1
                          ? "grid gap-1.5 sm:grid-cols-2 sm:border-l sm:border-feasta-divider sm:pl-4"
                          : "mt-3 grid gap-1.5 border-t border-feasta-divider pt-3"
                      }
                    >
                      {option.includedServices.map((service) => (
                        <li
                          key={service}
                          className="flex items-start gap-2 text-xs leading-5 text-feasta-text-secondary sm:text-[13px]"
                        >
                          <Check
                            aria-hidden="true"
                            className="mt-0.5 size-3.5 shrink-0 text-primary"
                          />
                          <span>{service}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </article>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* SCALABLE PACKAGE INCLUSIONS (RESPONSIVE 1/2/3-COL + CATEGORY TABS + SEARCH + EXPAND) */}
        {inclusionGroups.length > 0 ? (
          <div className="min-w-0 lg:col-start-1">
            <PackageInclusions inclusionGroups={inclusionGroups} />
          </div>
        ) : null}

        {/* VISUAL STYLES / THEMES */}
        {themeOptions.length > 0 ? (
          <section
            aria-labelledby="package-theme-options"
            className="min-w-0 rounded-[20px] border border-feasta-border-soft bg-white p-4 shadow-[0_4px_18px_rgb(0_75_59/0.03)] sm:p-5 lg:col-start-1"
          >
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
              Theme options
            </p>
            <h2
              id="package-theme-options"
              className="mt-1 text-lg font-extrabold tracking-[-0.025em] text-foreground sm:text-xl"
            >
              Explore the available visual styles
            </h2>

            <div className="mt-3.5 grid gap-3 sm:grid-cols-2">
              {themeOptions.map((theme) => (
                <article
                  key={theme.id}
                  className="overflow-hidden rounded-[16px] border border-feasta-border-soft bg-feasta-canvas"
                >
                  <VisualStyleImageCarousel
                    imageUrls={theme.imageUrls}
                    styleName={theme.name}
                  />
                  <div className="p-3.5">
                    <h3 className="break-words text-sm font-extrabold text-foreground">
                      {theme.name}
                    </h3>
                    {theme.description ? (
                      <p className="mt-1.5 break-words text-xs leading-5 text-feasta-text-secondary">
                        {theme.description}
                      </p>
                    ) : null}
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {/* COMPACT PROVIDER BAR */}
        <div className="min-w-0 lg:col-start-1">
          <PackageProvider
            provider={provider}
            serviceCategoryOptions={serviceCategoryOptions}
          />
        </div>
      </div>
    </article>
  );
}
