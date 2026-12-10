import {
  ArrowUpRight,
  CalendarDays,
  Check,
  PackageOpen,
  Tag,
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
import {resolveOfferingPricePresentation} from "@/lib/customer/discovery/offering-discount-display";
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
  const occasionLabels = packageRecord.eventType
    ? formatPackageOccasionLabels(packageRecord, humanizeProviderValue)
    : [];
  const pricePresentation = resolveOfferingPricePresentation({
    amount: packageRecord.price,
    activeDiscount: packageRecord.activeDiscount,
    pricingModel: packageRecord.pricingModel,
  });

  return (
    <article
      className={[
        "group relative flex h-full w-full min-w-0 flex-col overflow-hidden",
        "rounded-[18px] border border-feasta-border-soft bg-white",
        "shadow-[0_4px_16px_rgb(0_75_59/0.04)]",
        "transition-[transform,border-color,box-shadow] duration-200 ease-out",
        "z-0 hover:z-20 focus-within:z-20",
        "hover:border-primary/25",
        "md:motion-safe:hover:-translate-y-1 md:motion-safe:focus-within:-translate-y-1",
        "hover:shadow-[0_14px_28px_rgb(0_75_59/0.1)] focus-within:shadow-[0_14px_28px_rgb(0_75_59/0.1)]",
        "motion-reduce:transform-none",
      ].join(" ")}
    >
      <div className="relative grid aspect-[16/10] shrink-0 place-items-center overflow-hidden bg-feasta-surface-muted">
        {primaryImage ? (
          // Package image URLs are HTTPS-only values from the public package boundary.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={primaryImage}
            alt={`${packageRecord.name} package from ${packageRecord.providerName}`}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover transition-transform duration-slow group-hover:scale-[1.03] motion-reduce:transform-none"
          />
        ) : (
          <div className="grid justify-items-center gap-1 text-feasta-text-tertiary">
            <span className="grid size-9 place-items-center rounded-2xl bg-white/80 shadow-sm">
              <PackageOpen
                aria-hidden="true"
                className="size-4"
              />
            </span>

            <span className="text-[10px] font-semibold">
              Package image
            </span>
          </div>
        )}

        {primaryImage ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent"
          />
        ) : null}

        {occasionLabels.length > 0 ? (
          <span className="absolute left-2.5 top-2.5 max-w-[calc(100%-1.25rem)] break-words rounded-full border border-white/80 bg-white/95 px-2.5 py-1 text-[10px] font-extrabold leading-snug text-primary-strong shadow-sm backdrop-blur">
            {occasionLabels.join(", ")}
          </span>
        ) : null}

        {pricePresentation.badgeLabel ? (
          <span className="absolute bottom-2.5 left-2.5 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[10px] font-extrabold text-primary-foreground shadow-sm">
            <Tag aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate">
              {pricePresentation.badgeLabel}
              {pricePresentation.promoTitle ? ` · ${pricePresentation.promoTitle}` : ""}
            </span>
          </span>
        ) : null}
      </div>

      <div className={`flex min-w-0 flex-1 flex-col ${compact ? "gap-1.5 p-3" : "gap-3 p-4"}`}>
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <Heading
              aria-label={packageRecord.name}
              className={`${compact ? "line-clamp-2 text-sm leading-5" : "text-lg"} min-w-0 break-words font-extrabold tracking-[-0.025em] text-primary transition-colors group-hover:text-primary-pressed`}
            >
              <Link
                href={packageHref}
                aria-label={`View ${packageRecord.name} package details`}
                className={[
                  "before:absolute before:inset-0 before:rounded-[18px]",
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
              className="mt-0.5 size-4 shrink-0 text-feasta-text-tertiary transition-[color,transform] duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
            />
          </div>

          {showProvider ? (
            <p className="mt-1 line-clamp-1 text-[11px] text-feasta-text-secondary sm:text-xs">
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
          <p className={`${compact ? "line-clamp-1 text-[11px] leading-4 sm:text-xs sm:leading-5" : "line-clamp-3 text-sm leading-5"} break-words text-feasta-text-secondary`}>
            {packageRecord.description}
          </p>
        ) : null}

        {(!compact && packageRecord.eventType) || guestRange ? (
          <dl className={`grid min-w-0 ${compact ? "" : "gap-2 border-t border-feasta-divider pt-3 sm:grid-cols-2"}`}>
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
                    {occasionLabels.join(", ")}
                  </dd>
                </div>
              </div>
            ) : null}

            {guestRange ? (
              <div className={compact
                ? "inline-flex max-w-full items-center gap-1.5 text-[11px] text-feasta-text-secondary"
                : "flex min-w-0 items-start gap-2"}
              >
                <span className={compact ? "shrink-0 text-primary-strong" : "grid size-8 shrink-0 place-items-center rounded-lg bg-secondary text-primary-strong"}>
                  <UsersRound
                    aria-hidden="true"
                    className={compact ? "size-3.5" : "size-4"}
                  />
                </span>

                <div className="min-w-0">
                  <dt className={compact ? "sr-only" : "text-[11px] font-bold uppercase tracking-[0.07em] text-feasta-text-tertiary"}>
                    Guests
                  </dt>

                  <dd className={compact
                    ? "truncate font-semibold text-foreground"
                    : "mt-0.5 break-words text-xs font-bold leading-5 text-foreground"}
                  >
                    {guestRange}
                  </dd>
                </div>
              </div>
            ) : null}
          </dl>
        ) : null}

        {!compact && packageRecord.inclusions.length > 0 ? (
          <div className="border-t border-feasta-divider pt-3">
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

        <div className={`mt-auto grid ${compact ? "gap-1.5 border-t border-feasta-divider pt-2" : "gap-2 border-t border-feasta-divider pt-2.5"}`}>
          {!compact && serviceTiers.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5">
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

          <div className={compact
            ? "flex min-w-0 flex-wrap items-end justify-between gap-x-2 gap-y-1"
            : "min-w-0"}
          >
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                {serviceTiers.length > 0
                  ? "Starting from"
                  : "Package price"}
              </p>

              <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <PriceDisplay
                  amount={pricePresentation.discountedAmount}
                  suffix={priceSuffix}
                  unknownLabel={unknownPriceLabel}
                  className={compact ? "[&>span:first-child]:text-lg" : ""}
                />
                {pricePresentation.activeDiscount &&
                !pricePresentation.isFixedTotalOnPerPax &&
                pricePresentation.originalAmount !== null ? (
                  <span className="text-xs font-semibold text-feasta-text-tertiary line-through tabular-nums">
                    {new Intl.NumberFormat("en-PH", {
                      style: "currency",
                      currency: "PHP",
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    }).format(pricePresentation.originalAmount)}
                  </span>
                ) : null}
              </div>
            </div>

            {compact ? (
              <span
                aria-hidden="true"
                className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-primary-strong sm:text-xs"
              >
                View package
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
                />
              </span>
            ) : null}
          </div>

          <PackagePaymentTermsCardHint source={packageRecord} compact={compact} />

          {!compact ? (
            <span
              aria-hidden="true"
              className={[
                "relative z-10 inline-flex w-full items-center justify-center gap-1.5",
                "min-h-9 rounded-full bg-secondary px-3",
                "text-[11px] font-extrabold text-primary-strong",
                "transition-colors group-hover:bg-primary group-hover:text-primary-foreground",
                "sm:min-h-10 sm:text-xs",
              ].join(" ")}
            >
              View package

              <ArrowUpRight
                aria-hidden="true"
                className="size-3.5 transition-transform duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
              />
            </span>
          ) : null}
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
