import {
  ArrowUpRight,
  CalendarDays,
  Check,
  PackageOpen,
  UsersRound,
} from "lucide-react";
import Link from "next/link";

import {PackagePaymentTermsCardHint} from "@/components/shared/package-payment-terms";
import {PriceDisplay} from "@/components/shared/price-display";
import {
  CATERING_PACKAGE_SERVICE_TIERS,
  cateringPackageServiceTierLabel,
} from "@/lib/catering/catering-service-tier";
import type {PublicPackage} from "@/lib/customer/discovery/marketplace-types";
import {formatPackageOccasionLabels} from "@/lib/customer/discovery/package-occasion-labels";
import {humanizeProviderValue} from "@/lib/customer/providers/provider-catalog";
import {providerProfileHref} from "@/lib/customer/providers/provider-query";
import {
  customerEventContextFromHref,
  customerBookingPlanningQuery,
  parseCustomerPlanningContext,
} from "@/lib/customer/planning/event-planning-context";

export function PublicPackageCard({
  packageRecord,
  marketplaceHref,
  headingLevel = "h2",
  showProvider = true,
  compactPreview = false,
  layout = "marketplace",
  detailHref,
  priceSuffix,
  unknownPriceLabel,
}: {
  packageRecord: PublicPackage;
  marketplaceHref: string;
  headingLevel?: "h2" | "h3";
  showProvider?: boolean;
  compactPreview?: boolean;
  layout?: "marketplace" | "provider-profile";
  detailHref?: string;
  priceSuffix?: string;
  unknownPriceLabel?: string;
}) {
  const queryStart = marketplaceHref.indexOf("?");
  const planningContext = queryStart === -1 ? null : parseCustomerPlanningContext(
    Object.fromEntries(new URLSearchParams(marketplaceHref.slice(queryStart + 1))), "",
  );
  const eventContextQuery = customerBookingPlanningQuery(
    // Preserve supplied context across hydration; destination queries validate dates.
    customerEventContextFromHref(marketplaceHref, ""), planningContext,
  );
  const packagePath = `/customer/packages/${encodeURIComponent(packageRecord.id)}`;
  const packageHref = detailHref ?? (eventContextQuery ? `${packagePath}?${eventContextQuery}` : packagePath);
  const primaryImage = packageRecord.imageUrls?.[0] ?? packageRecord.imageUrl;
  const Heading = headingLevel;
  const guestRange = packageGuestRange(packageRecord);
  const compact = compactPreview || layout === "provider-profile" || layout === "marketplace";
  const inclusionLimit = 2;
  const serviceTiers =
    CATERING_PACKAGE_SERVICE_TIERS.filter(
      (tier) =>
        packageRecord.serviceOptions?.[tier] !==
        undefined,
    );

  return (
    <article
      className={[
        "group relative flex w-full min-w-0 flex-col overflow-hidden",
        "rounded-[18px] border border-feasta-border-soft bg-white sm:rounded-[22px]",
        "shadow-[0_4px_18px_rgb(0_75_59/0.035)]",
        "transition-[transform,border-color,box-shadow,filter] duration-300 ease-in-out",
        "relative z-0 hover:z-20 focus-within:z-20",
        "hover:border-primary/20 md:motion-safe:hover:scale-105 md:motion-safe:hover:-translate-y-[10px] md:motion-safe:focus-within:scale-105 md:motion-safe:focus-within:-translate-y-[10px]",
        "hover:shadow-[0_20px_25px_rgba(0,0,0,0.3)] hover:brightness-110 focus-within:shadow-[0_20px_25px_rgba(0,0,0,0.3)] focus-within:brightness-110",
        "motion-reduce:transform-none",
      ].join(" ")}
    >
      {/* Package image */}

      <div className={`relative grid shrink-0 ${compact ? "aspect-[16/10] sm:aspect-[3/1]" : "aspect-[16/9]"} place-items-center overflow-hidden bg-feasta-surface-muted`}>
        {primaryImage ? (
          // Package image URLs are HTTPS-only values from the public package boundary.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={primaryImage}
            alt={`${packageRecord.name} package from ${packageRecord.providerName}`}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover transition-transform duration-slow group-hover:scale-[1.035] motion-reduce:transform-none"
          />
        ) : (
          <div className="grid justify-items-center gap-1.5 text-feasta-text-tertiary sm:gap-2">
            <span className="grid size-10 place-items-center rounded-2xl bg-white/75 shadow-sm sm:size-12">
              <PackageOpen
                aria-hidden="true"
                className="size-5 sm:size-6"
              />
            </span>

            <span className="text-[10px] font-semibold sm:text-xs">
              Package image
            </span>
          </div>
        )}

        {primaryImage ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/15 via-transparent to-transparent"
          />
        ) : null}

        {packageRecord.eventType ? (
          <span className="absolute left-2 right-2 top-2 w-fit max-w-[calc(100%-1rem)] break-words rounded-full border border-white/70 bg-white/95 px-2 py-1 text-[10px] font-extrabold text-primary-strong shadow-sm backdrop-blur sm:left-3 sm:right-3 sm:top-3 sm:max-w-[calc(100%-1.5rem)] sm:px-3 sm:py-1.5 sm:text-[11px]">
            {formatPackageOccasionLabels(packageRecord, humanizeProviderValue).join(", ")}
          </span>
        ) : null}
      </div>

      {/* Package content */}

      <div className={`flex min-w-0 flex-1 flex-col ${compact ? "p-2.5 sm:p-3" : "p-3"}`}>
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2 sm:gap-4">
            <Heading aria-label={packageRecord.name} className={`${compact ? "line-clamp-2 text-[13px] sm:text-base" : "text-lg"} min-w-0 break-words font-extrabold leading-tight tracking-[-0.025em] text-primary transition-colors group-hover:text-primary-pressed`}>
              <Link
                href={packageHref}
                aria-label={`View ${packageRecord.name} package details`}
                className={[
                  "before:absolute before:inset-0 before:rounded-[18px] sm:before:rounded-[22px]",
                  "focus-visible:outline-none",
                  "focus-visible:before:ring-2",
                  "focus-visible:before:ring-primary",
                  "focus-visible:before:ring-offset-3",
                  "focus-visible:before:ring-offset-feasta-canvas",
                ].join(" ")}
              >
                {packageRecord.name}
              </Link>
            </Heading>

            <ArrowUpRight
              aria-hidden="true"
              className="mt-0.5 size-4 shrink-0 text-feasta-text-tertiary transition-[color,transform] duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary sm:size-[18px]"
            />
          </div>

          {showProvider ? (
            <p className="mt-1 line-clamp-1 text-[11px] text-feasta-text-secondary sm:text-sm">
              By{" "}
              <Link
                href={providerProfileHref(
                  packageRecord.providerId,
                  marketplaceHref,
                )}
                className="relative z-10 font-bold text-primary-strong underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
              >
                {packageRecord.providerName}
              </Link>
            </p>
          ) : null}
        </div>

        {packageRecord.description ? (
          <p className={`${compact ? "mt-1 line-clamp-1 text-[11px] leading-4 sm:line-clamp-2 sm:text-sm sm:leading-5" : "mt-3 line-clamp-3 text-sm leading-5"} break-words text-feasta-text-secondary`}>
            {packageRecord.description}
          </p>
        ) : null}

        {/* Planning information */}

        {(!compact && packageRecord.eventType) || guestRange ? (
          <dl className={`mt-2 grid min-w-0 gap-2 sm:mt-3 sm:gap-3 ${compact ? "" : "border-t border-feasta-divider pt-3 sm:grid-cols-2"}`}>
            {!compact && packageRecord.eventType ? (
              <div className="flex min-w-0 items-start gap-2">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary-strong">
                  <CalendarDays
                    aria-hidden="true"
                    className="size-4"
                  />
                </span>

                <div className="min-w-0">
                  <dt className="text-[11px] font-bold uppercase tracking-[0.07em] text-feasta-text-tertiary">
                    Event
                  </dt>

                  <dd className="mt-0.5 break-words text-xs font-bold leading-5 text-foreground">
                    {formatPackageOccasionLabels(packageRecord, humanizeProviderValue).join(", ")}
                  </dd>
                </div>
              </div>
            ) : null}

            {guestRange ? (
              <div className="flex min-w-0 items-start gap-1.5 sm:gap-2">
                <span className={compact ? "mt-0.5 shrink-0 text-primary-strong" : "grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary-strong"}>
                  <UsersRound
                    aria-hidden="true"
                    className="size-3.5 sm:size-4"
                  />
                </span>

                <div className="min-w-0">
                  <dt className={compact ? "sr-only" : "text-[11px] font-bold uppercase tracking-[0.07em] text-feasta-text-tertiary"}>
                    Guests
                  </dt>

                  <dd className="mt-0.5 break-words text-[11px] font-bold leading-4 text-foreground sm:text-xs sm:leading-5">
                    {guestRange}
                  </dd>
                </div>
              </div>
            ) : null}
          </dl>
        ) : null}

        {/* Inclusion highlights */}

        {!compact && packageRecord.inclusions.length > 0 ? (
          <div className="mt-3 border-t border-feasta-divider pt-3">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
              What&apos;s included
            </p>

            <ul className="mt-2 grid min-w-0 gap-1.5 text-sm">
              {packageRecord.inclusions
                .slice(0, inclusionLimit)
                .map((inclusion) => (
                  <li
                    key={inclusion}
                    className="flex min-w-0 items-start gap-2"
                  >
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-secondary text-primary-strong">
                      <Check
                        aria-hidden="true"
                        className="size-3"
                      />
                    </span>

                    <span className="min-w-0 break-words leading-5 text-feasta-text-secondary">
                      {inclusion}
                    </span>
                  </li>
                ))}
            </ul>

            {packageRecord.inclusions.length > inclusionLimit ? (
              <p className="mt-2 pl-7 text-xs font-semibold text-feasta-text-tertiary">
                +{packageRecord.inclusions.length - inclusionLimit} more
                {packageRecord.inclusions.length - inclusionLimit === 1 ? " inclusion" : " inclusions"}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Price */}

        <div className={layout === "provider-profile" ? "mt-auto pt-8" : "mt-auto pt-1.5 sm:pt-2"}>
          {!compact && serviceTiers.length > 0 ? (
            <ul className="mb-3 flex flex-wrap gap-1.5">
              {serviceTiers.map((tier) => (
                <li
                  key={tier}
                  className="rounded-full bg-secondary px-2.5 py-1 text-[11px] font-bold text-primary-strong"
                >
                  {cateringPackageServiceTierLabel(tier)}
                </li>
              ))}
            </ul>
          ) : null}
          <div className={`flex gap-2 border-t border-feasta-divider pt-2 sm:gap-3 sm:pt-3 ${layout === "provider-profile" ? "flex-col" : "flex-col sm:flex-row sm:flex-wrap sm:items-end sm:justify-between"}`}>
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-feasta-text-tertiary sm:text-[11px]">
                {serviceTiers.length > 0
                  ? "Starting from"
                  : "Package price"}
              </p>

              <PriceDisplay
                amount={packageRecord.price}
                suffix={priceSuffix}
                unknownLabel={unknownPriceLabel}
                className={`mt-0.5 sm:mt-1 ${compact ? "[&>span:first-child]:text-base sm:[&>span:first-child]:text-xl" : ""}`}
              />
              <PackagePaymentTermsCardHint source={packageRecord} compact={compact} />
            </div>

            <span
              aria-hidden="true"
              className="inline-flex min-h-8 items-center gap-1 text-[11px] font-extrabold text-primary-strong sm:min-h-11 sm:text-xs"
            >
              View package

              <ArrowUpRight
                aria-hidden="true"
                className="size-3.5 transition-transform duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
              />
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}

function packageGuestRange(
  packageRecord: PublicPackage,
): string | null {
  const {
    minimumGuests,
    maximumGuests,
  } = packageRecord;

  if (
    minimumGuests !== null &&
    maximumGuests !== null
  ) {
    return minimumGuests === maximumGuests
      ? `${minimumGuests.toLocaleString("en-PH")} guests`
      : `${minimumGuests.toLocaleString(
          "en-PH",
        )}–${maximumGuests.toLocaleString(
          "en-PH",
        )} guests`;
  }

  if (maximumGuests !== null) {
    return `Up to ${maximumGuests.toLocaleString(
      "en-PH",
    )} guests`;
  }

  return minimumGuests !== null
    ? `From ${minimumGuests.toLocaleString(
        "en-PH",
      )} guests`
    : null;
}
