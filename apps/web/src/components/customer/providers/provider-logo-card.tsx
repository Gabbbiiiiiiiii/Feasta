import {formatProviderServiceAreasSummary} from "@feasta/shared-types";
import {ProviderRating} from "./provider-rating";
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  LoaderCircle,
  MapPin,
  Store,
  TriangleAlert,
  UsersRound,
} from "lucide-react";
import Link from "next/link";

import {ProviderFavoriteControl} from "@/components/customer/favorites/provider-favorite-control";
import {Badge} from "@/components/ui/badge";
import type {CustomerProviderAvailability} from "@/lib/customer/bookings/customer-provider-availability-client";
import {providerServiceTypeLabel} from "@/lib/customer/providers/provider-catalog";
import {providerProfileHref} from "@/lib/customer/providers/provider-query";
import type {PublicProvider} from "@/lib/customer/providers/provider-types";
import {
  serviceCategoryName,
  type ServiceCategoryOption,
} from "@/lib/service-categories/service-category-types";
import {cn} from "@/lib/utils";

export type ProviderCardAreaCoverage = {
  status: "covered" | "out_of_coverage";
  eventAreaLabel: string;
  coveredSummary: string | null;
};

const FIT_CHIP_LIMIT = 3;

function fitChipLabel(explanation: string): string {
  if (explanation === "Free on your selected date") return "Free on date";
  if (explanation === "Offers the service you selected") return "Offers service";
  if (explanation === "Serves your event area") return "Serves area";
  const handles = /^Handles (.+) events$/u.exec(explanation);
  if (handles) return `Handles ${handles[1]}`;
  const fits = /^Fits (.+) guests$/u.exec(explanation);
  if (fits) return `Fits ${fits[1]}`;
  return explanation;
}

export function ProviderLogoCard({
  provider,
  marketplaceHref,
  favoriteState,
  availability = null,
  availabilityLoading = false,
  serviceCategoryOptions = [],
  fitExplanations,
  preliminaryFit = false,
  areaCoverage = null,
}: {
  provider: PublicProvider;
  fitExplanations?: readonly string[];
  preliminaryFit?: boolean;
  areaCoverage?: ProviderCardAreaCoverage | null;
  marketplaceHref?: string;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
  favoriteState?: {
    authenticated: boolean;
    favorited: boolean;
  };
  availability?: CustomerProviderAvailability | null;
  availabilityLoading?: boolean;
}) {
  const profileHref = providerProfileHref(provider.id, marketplaceHref);
  const serviceAreaSummary = formatProviderServiceAreasSummary(provider.serviceAreas, 2);
  const category = provider.primaryCategory ?? provider.categories[0] ?? null;
  const imageUrl = provider.logoUrl ?? provider.coverImageUrl;
  const usingLogo = Boolean(provider.logoUrl);
  const categoryLabel = category
    ? serviceCategoryName(category, serviceCategoryOptions)
    : providerServiceTypeLabel(provider.serviceType);
  const guestRange =
    provider.minimumGuests &&
    provider.maximumGuests &&
    provider.minimumGuests <= provider.maximumGuests
      ? `${provider.minimumGuests.toLocaleString("en-PH")}–${provider.maximumGuests.toLocaleString("en-PH")} guests`
      : provider.maximumGuests
        ? `Up to ${provider.maximumGuests.toLocaleString("en-PH")} guests`
        : provider.minimumGuests
          ? `From ${provider.minimumGuests.toLocaleString("en-PH")} guests`
          : null;
  const hasLeadTime =
    provider.bookingLeadTimeDays !== null && provider.bookingLeadTimeDays > 0;
  const confirmedAvailable = availability?.available === true;
  const fitChips = (fitExplanations ?? [])
    .filter((explanation) =>
      !(confirmedAvailable && explanation === "Free on your selected date"),
    )
    .slice(0, FIT_CHIP_LIMIT)
    .map((explanation) => ({
      full: explanation,
      short: fitChipLabel(explanation),
    }));
  const hasServesFitChip = fitChips.some((chip) => chip.full === "Serves your event area");
  const locationMentionsEventArea = Boolean(
    areaCoverage &&
    provider.location &&
    provider.location.toLowerCase().includes(areaCoverage.eventAreaLabel.toLowerCase()),
  );
  const showCoveredInline =
    areaCoverage?.status === "covered" && !hasServesFitChip && !locationMentionsEventArea;

  return (
    <article
      aria-label={`${provider.businessName}, approved event service provider`}
      className="group relative z-0 h-full min-w-0 transition-[transform,filter] duration-300 ease-in-out hover:z-20 hover:brightness-110 focus-within:z-20 focus-within:brightness-110 md:motion-safe:hover:scale-105 md:motion-safe:hover:-translate-y-[10px] md:motion-safe:focus-within:scale-105 md:motion-safe:focus-within:-translate-y-[10px] motion-reduce:transform-none"
    >
      {favoriteState ? (
        <ProviderFavoriteControl
          providerId={provider.id}
          providerName={provider.businessName}
          initialFavorited={favoriteState.favorited}
          authenticated={favoriteState.authenticated}
          loginReturnTo={profileHref}
          className="absolute left-2 top-2 z-30 size-9 border border-white/80 bg-white/95 p-0 shadow-sm backdrop-blur"
        />
      ) : null}

      <Link
        href={profileHref}
        aria-label={`View ${provider.businessName} public provider profile`}
        className={[
          "relative flex h-full min-w-0 flex-col overflow-hidden rounded-[18px]",
          "border border-feasta-border-soft bg-white",
          "shadow-[0_1px_2px_rgb(0_0_0/0.08),0_4px_12px_rgb(0_0_0/0.05)] outline-none",
          "transition-[box-shadow] duration-300 ease-[cubic-bezier(0.2,0,0,1)]",
          "hover:shadow-[0_20px_25px_rgba(0,0,0,0.3)] focus-visible:shadow-[0_20px_25px_rgba(0,0,0,0.3)]",
          "focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
          "motion-reduce:transition-none",
        ].join(" ")}
      >
        <div className="relative grid aspect-[5/4] w-full shrink-0 place-items-center overflow-hidden bg-feasta-canvas sm:aspect-[3/2]">
          {imageUrl ? (
            // Verified public FEASTA media URL.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrl}
              alt={`${provider.businessName} ${usingLogo ? "logo" : "cover image"}`}
              loading="lazy"
              decoding="async"
              className={cn(
                "absolute inset-0 size-full origin-center transition-transform duration-500 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transform-none motion-reduce:transition-none",
                usingLogo
                  ? "object-contain p-4 group-hover:scale-[1.045] sm:p-5"
                  : "object-cover group-hover:scale-[1.08]",
              )}
            />
          ) : (
            <div className="grid justify-items-center gap-1.5 px-3 text-center text-feasta-text-tertiary">
              <span className="grid size-12 place-items-center rounded-2xl bg-white shadow-sm">
                <Store aria-hidden="true" className="size-6" />
              </span>
              <span className="line-clamp-2 break-words text-[11px] font-bold">
                {provider.businessName}
              </span>
            </div>
          )}

          <Badge
            tone={provider.isPremiumSubscriber ? "info" : "success"}
            className="absolute right-2 top-2 z-20 border border-white/80 bg-white/95 px-2 py-0.5 text-[10px] font-extrabold shadow-sm backdrop-blur"
          >
            {provider.isPremiumSubscriber
              ? provider.subscriptionBadgeLabel || "Premium"
              : provider.approvalLabel}
          </Badge>

          {availabilityLoading ? (
            <span
              role="status"
              className="absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-full border border-white/80 bg-white/95 px-2 py-0.5 text-[10px] font-bold text-feasta-text-secondary shadow-sm backdrop-blur"
            >
              <LoaderCircle aria-hidden="true" className="size-3 animate-spin motion-reduce:animate-none" />
              Checking…
            </span>
          ) : availability ? (
            <span
              aria-label={
                availability.available
                  ? `Available. ${availability.message}`
                  : `Unavailable. ${availability.message}`
              }
              className={cn(
                "absolute bottom-2 left-2 z-20 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-extrabold shadow-sm backdrop-blur",
                availability.available
                  ? "border-success/25 bg-success/10 text-success"
                  : "border-warning/30 bg-warning/15 text-foreground",
              )}
            >
              {availability.available ? (
                <CheckCircle2 aria-hidden="true" className="size-3 shrink-0" />
              ) : (
                <TriangleAlert aria-hidden="true" className="size-3 shrink-0 text-warning" />
              )}
              {availability.available ? "Available" : "Unavailable"}
            </span>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5 text-left sm:p-3">
          <p className="line-clamp-1 break-words text-[10px] font-extrabold uppercase tracking-[0.11em] text-primary-strong">
            {categoryLabel}
          </p>

          <div className="min-w-0">
            <h3 className="line-clamp-2 break-words text-sm font-extrabold leading-snug tracking-[-0.02em] text-primary transition-colors group-hover:text-primary-pressed">
              {provider.businessName}
            </h3>
            <ProviderRating summary={provider.reviewSummary} />
          </div>

          {fitChips.length > 0 ? (
            <ul
              aria-label="Why this provider matches"
              className="flex flex-wrap gap-1"
            >
              {fitChips.map((chip) => (
                <li key={chip.full} aria-label={chip.full}>
                  <span
                    title={chip.full}
                    className="inline-flex rounded-full bg-primary-tint px-2 py-0.5 text-[10px] font-semibold leading-4 text-primary-strong"
                  >
                    {chip.short}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {preliminaryFit ? (
            <p className="text-[10px] font-semibold leading-4 text-feasta-text-secondary">
              Date availability not checked yet.
            </p>
          ) : null}

          {provider.location || showCoveredInline || serviceAreaSummary ? (
            <p className="flex min-w-0 items-start gap-1 text-[11px] leading-4 text-feasta-text-secondary">
              {provider.location ? (
                <MapPin aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-primary" />
              ) : null}
              <span className="min-w-0 break-words">
                {provider.location ? (
                  <span className="line-clamp-1">{provider.location}</span>
                ) : null}
                {showCoveredInline && areaCoverage ? (
                  <span className={cn("font-semibold text-success", provider.location && "mt-0.5 block")}>
                    Serves {areaCoverage.eventAreaLabel}
                  </span>
                ) : null}
                {!areaCoverage && serviceAreaSummary ? (
                  <span className={cn("text-feasta-text-tertiary", provider.location && "mt-0.5 block")}>
                    Serves: {serviceAreaSummary}
                  </span>
                ) : null}
              </span>
            </p>
          ) : null}

          {areaCoverage?.status === "out_of_coverage" ? (
            <p
              aria-label={`Outside ${areaCoverage.eventAreaLabel}${
                areaCoverage.coveredSummary ? `. Serves ${areaCoverage.coveredSummary}` : ""
              }`}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-bold leading-4 text-foreground"
            >
              <TriangleAlert aria-hidden="true" className="size-3 shrink-0 text-warning" />
              <span className="min-w-0 truncate">
                {areaCoverage.coveredSummary
                  ? `Serves ${areaCoverage.coveredSummary}`
                  : `Outside ${areaCoverage.eventAreaLabel}`}
              </span>
            </p>
          ) : null}

          {guestRange || hasLeadTime ? (
            <dl className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-bold text-foreground">
              {guestRange ? (
                <div className="flex min-w-0 items-center gap-1">
                  <UsersRound aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
                  <dt className="sr-only">Capacity</dt>
                  <dd className="min-w-0 break-words">{guestRange}</dd>
                </div>
              ) : null}
              {hasLeadTime ? (
                <div className="flex min-w-0 items-center gap-1">
                  <CalendarClock aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
                  <dt className="sr-only">Lead time</dt>
                  <dd>
                    {provider.bookingLeadTimeDays}{" "}
                    {provider.bookingLeadTimeDays === 1 ? "day" : "days"}
                  </dd>
                </div>
              ) : null}
            </dl>
          ) : null}

          <div className="mt-auto flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-feasta-divider pt-2">
            {availability?.available === false ? (
              <span className="min-w-0 text-[11px] font-semibold text-feasta-text-tertiary">
                Browsing only for this event
              </span>
            ) : (
              <span className="sr-only">Open provider profile</span>
            )}
            <span className="ml-auto inline-flex items-center gap-1 text-[11px] font-extrabold text-primary-strong">
              View provider
              <ArrowUpRight aria-hidden="true" className="size-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none" />
            </span>
          </div>
        </div>
      </Link>
    </article>
  );
}
