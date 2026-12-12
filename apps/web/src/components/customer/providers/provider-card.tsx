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
import {
  providerServiceTypeLabel,
} from "@/lib/customer/providers/provider-catalog";
import {providerProfileHref} from "@/lib/customer/providers/provider-query";
import type {PublicProvider} from "@/lib/customer/providers/provider-types";
import type {CustomerProviderAvailability} from "@/lib/customer/bookings/customer-provider-availability-client";
import {
  serviceCategoryName,
  type ServiceCategoryOption,
} from "@/lib/service-categories/service-category-types";
import {cn} from "@/lib/utils";

export function ProviderCard({
  provider,
  marketplaceHref,
  favoriteState,
  availability = null,
  availabilityLoading = false,
  serviceCategoryOptions = [],
}: {
  provider: PublicProvider;
  marketplaceHref?: string;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
  favoriteState?: {
    authenticated: boolean;
    favorited: boolean;
  };
  availability?: CustomerProviderAvailability | null;
  availabilityLoading?: boolean;
}) {
  const imageUrl = provider.coverImageUrl ?? provider.logoUrl;
  const isLogoOnly =
    !provider.coverImageUrl && Boolean(provider.logoUrl);

  const category =
    provider.primaryCategory ??
    provider.categories[0] ??
    null;

  const guestRange =
    provider.minimumGuests &&
    provider.maximumGuests &&
    provider.minimumGuests <= provider.maximumGuests
      ? `${provider.minimumGuests.toLocaleString(
          "en-PH",
        )}–${provider.maximumGuests.toLocaleString(
          "en-PH",
        )} guests`
      : provider.maximumGuests
        ? `Up to ${provider.maximumGuests.toLocaleString(
            "en-PH",
          )} guests`
        : provider.minimumGuests
          ? `From ${provider.minimumGuests.toLocaleString(
              "en-PH",
            )} guests`
          : null;

  const hasLeadTime =
    provider.bookingLeadTimeDays !== null;

  const profileHref = providerProfileHref(
    provider.id,
    marketplaceHref,
  );
  const serviceAreaSummary = formatProviderServiceAreasSummary(provider.serviceAreas, 2);

  return (
    <article
      aria-label={`${provider.businessName}, approved event service provider`}
      className={[
        "group relative flex h-full min-w-0 flex-col overflow-hidden",
        "rounded-[22px] border border-feasta-border-soft bg-white",
        "shadow-[0_4px_18px_rgb(0_75_59/0.035)]",
        "transition-[transform,border-color,box-shadow,filter] duration-300 ease-in-out",
        "relative z-0 hover:z-20 focus-within:z-20",
        "hover:border-primary/20 md:motion-safe:hover:scale-105 md:motion-safe:hover:-translate-y-[10px] md:motion-safe:focus-within:scale-105 md:motion-safe:focus-within:-translate-y-[10px]",
        "hover:shadow-[0_20px_25px_rgba(0,0,0,0.3)] hover:brightness-110 focus-within:shadow-[0_20px_25px_rgba(0,0,0,0.3)] focus-within:brightness-110",
        "motion-reduce:transform-none",
      ].join(" ")}
    >
      {/* ================================================================
          PROVIDER MEDIA
         ================================================================ */}

      <div className="relative grid aspect-[5/4] shrink-0 place-items-center overflow-hidden bg-feasta-surface-muted sm:aspect-[2/1]">
        {imageUrl ? (
          // Media URLs are restricted to verified FEASTA Cloudinary public IDs.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={`${provider.businessName} ${
              isLogoOnly ? "logo" : "cover image"
            }`}
            loading="lazy"
            decoding="async"
            className={cn(
              "absolute inset-0 size-full transition-transform duration-slow motion-reduce:transform-none",
              isLogoOnly
                ? "bg-feasta-canvas object-contain p-4 sm:p-6"
                : "object-cover group-hover:scale-[1.035]",
            )}
          />
        ) : (
          <div className="grid justify-items-center gap-2 text-feasta-text-tertiary">
            <span className="grid size-12 place-items-center rounded-2xl bg-white/75 shadow-sm">
              <Store
                aria-hidden="true"
                className="size-6"
              />
            </span>

            <span className="text-xs font-semibold">
              Provider image
            </span>
          </div>
        )}

        {/* Soft readability gradient */}
        {!isLogoOnly && imageUrl ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/12 via-transparent to-transparent"
          />
        ) : null}

        {/* Favorite */}
        {favoriteState ? (
          <ProviderFavoriteControl
            providerId={provider.id}
            providerName={provider.businessName}
            initialFavorited={favoriteState.favorited}
            authenticated={favoriteState.authenticated}
            loginReturnTo={profileHref}
            className="absolute left-2 top-2 z-20 size-9 border border-white/70 bg-white/95 p-0 shadow-sm backdrop-blur sm:left-3 sm:top-3 sm:size-11"
          />
        ) : null}

        {/* Approval */}
        <Badge
          tone="success"
          className="absolute right-2 top-2 z-10 border border-white/80 bg-white/95 px-2 py-0.5 text-[10px] font-extrabold text-success shadow-sm backdrop-blur sm:right-3 sm:top-3 sm:px-2.5 sm:py-1 sm:text-[11px]"
        >
          {provider.approvalLabel}
        </Badge>
      </div>

      {/* ================================================================
          PROVIDER INFORMATION
         ================================================================ */}

      <div className="flex min-w-0 flex-1 flex-col p-3.5 sm:p-4">
        {availabilityLoading ? (
          <div className="mb-3 flex items-start gap-2 rounded-xl border border-feasta-border-soft bg-feasta-canvas px-3 py-2.5 text-xs font-bold text-feasta-text-secondary" role="status">
            <LoaderCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin motion-reduce:animate-none" />
            Checking availability…
          </div>
        ) : availability ? (
          <div
            className={cn(
              "mb-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-bold",
              availability.available
                ? "border-success/20 bg-success/5 text-success"
                : "border-warning/25 bg-warning/5 text-foreground",
            )}
            aria-label={availability.available ? "Available" : "Unavailable"}
          >
            {availability.available ? (
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            ) : (
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            )}
            <span>
              <span className="block uppercase tracking-[0.08em]">
                {availability.available ? "Available" : "Unavailable"}
              </span>
              <span className="mt-0.5 block font-semibold leading-5">{availability.message}</span>
            </span>
          </div>
        ) : null}
        <div className="min-w-0">
          <div className="flex min-w-0 items-start justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <p className="line-clamp-1 break-words text-[11px] font-extrabold uppercase tracking-[0.08em] text-primary-strong sm:line-clamp-2 sm:text-xs">
                {category
                  ? serviceCategoryName(
                      category,
                      serviceCategoryOptions,
                    )
                  : providerServiceTypeLabel(
                      provider.serviceType,
                    )}
              </p>

              <h3
                aria-label={provider.businessName}
                className="mt-1 line-clamp-2 break-words text-sm font-extrabold leading-tight tracking-[-0.025em] text-primary transition-colors group-hover:text-primary-pressed sm:mt-1.5 sm:text-base"
              >
                <Link
                  href={profileHref}
                  aria-label={`View ${provider.businessName} public provider profile`}
                  className={[
                    "before:absolute before:inset-0 before:rounded-[22px]",
                    "focus-visible:outline-none",
                    "focus-visible:before:ring-2",
                    "focus-visible:before:ring-primary",
                    "focus-visible:before:ring-offset-3",
                    "focus-visible:before:ring-offset-feasta-canvas",
                  ].join(" ")}
                >
                  {provider.businessName}
                </Link>
              </h3>
              <ProviderRating summary={provider.reviewSummary} />
            </div>

            <ArrowUpRight
              aria-hidden="true"
              className="mt-1 size-[18px] shrink-0 text-feasta-text-tertiary transition-[color,transform] duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
            />
          </div>

          {provider.location ? (
            <p
              aria-label={`Location: ${provider.location}`}
              className="mt-2 flex min-w-0 items-start gap-2 text-sm text-feasta-text-secondary"
            >
              <MapPin
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-primary"
              />

              <span className="min-w-0 line-clamp-2 break-words">
                {provider.location}
              </span>
            </p>
          ) : null}

          {serviceAreaSummary ? (
            <p className="mt-1 line-clamp-2 text-xs font-semibold text-feasta-text-tertiary">
              Serves: {serviceAreaSummary}
            </p>
          ) : null}
        </div>

        {/* ==============================================================
            PLANNING DETAILS
           ============================================================== */}

        {guestRange || hasLeadTime ? (
          <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
            {guestRange ? (
              <div className="flex min-w-0 items-start gap-2">
                <span className="mt-0.5 shrink-0 text-primary-strong">
                  <UsersRound
                    aria-hidden="true"
                    className="size-4"
                  />
                </span>

                <div className="min-w-0">
                  <dt className="sr-only">
                    Capacity
                  </dt>

                  <dd className="mt-0.5 break-words text-xs font-bold leading-5 text-foreground">
                    {guestRange}
                  </dd>
                </div>
              </div>
            ) : null}

            {hasLeadTime ? (
              <div className="flex min-w-0 items-start gap-2">
                <span className="mt-0.5 shrink-0 text-primary-strong">
                  <CalendarClock
                    aria-hidden="true"
                    className="size-4"
                  />
                </span>

                <div className="min-w-0">
                  <dt className="sr-only">
                    Lead time
                  </dt>

                  <dd className="mt-0.5 text-xs font-bold leading-5 text-foreground">
                    {provider.bookingLeadTimeDays}{" "}
                    {provider.bookingLeadTimeDays === 1
                      ? "day"
                      : "days"}
                  </dd>
                </div>
              </div>
            ) : null}
          </dl>
        ) : null}

        {/* ==============================================================
            CARD FOOTER
           ============================================================== */}

        <div className="mt-auto pt-3">
          <div className="flex min-h-11 flex-wrap items-center justify-end gap-x-3 border-t border-feasta-divider">
            {availability?.available === false ? (
              <span className="mr-auto text-xs font-semibold text-feasta-text-tertiary">
                Browsing only for this event
              </span>
            ) : null}

            <span className="inline-flex items-center gap-1 text-xs font-extrabold text-primary-strong">
              View provider

              <ArrowUpRight
                aria-hidden="true"
                className="size-3.5"
              />
            </span>
          </div>
        </div>
      </div>
    </article>
  );
}
