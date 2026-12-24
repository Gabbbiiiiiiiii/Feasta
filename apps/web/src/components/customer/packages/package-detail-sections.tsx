import {formatProviderServiceAreasSummary} from "@feasta/shared-types";
import {ImageGallery} from "@/components/customer/discovery/image-gallery";
import {ExpandablePackageDescription} from "./expandable-package-description";
import {PackageInclusionsPanel, type PackageInclusionGroup} from "./package-inclusions-panel";
import {ArrowLeft, ArrowRight, MapPin, PackageOpen, Store} from "lucide-react";
import Link from "next/link";
import type {ReactNode} from "react";

import {providerServiceTypeLabel} from "@/lib/customer/providers/provider-catalog";
import {providerProfileHref} from "@/lib/customer/providers/provider-query";
import {PUBLIC_PACKAGE_MARKETPLACE_PATH} from "@/lib/customer/providers/provider-route-policy";
import type {PublicProvider} from "@/lib/customer/providers/provider-types";
import {serviceCategoryName, type ServiceCategoryOption} from "@/lib/service-categories/service-category-types";

export function PackageBackLink({href, label = "Back to packages"}: {href: string; label?: string}) {
  return (
    <Link
      href={href}
      className={[
        "group inline-flex min-h-10 w-fit items-center gap-1.5",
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

      {label}
    </Link>
  );
}

export function PackageHero({name, description, provider, images, booking}: {
  name: string;
  description: string | null;
  provider: Pick<PublicProvider, "id" | "businessName" | "location"> & {
    serviceAreas?: readonly string[];
  };
  images: readonly {url: string; title: string}[];
  booking: ReactNode;
}) {
  const serviceAreaSummary = provider.serviceAreas?.length
    ? formatProviderServiceAreasSummary(provider.serviceAreas, 4)
    : null;
  return (
    <section className="overflow-hidden rounded-[22px] border border-feasta-border-soft bg-white shadow-[0_8px_28px_rgb(0_75_59/0.05)]">
      <div className="grid gap-5 p-4 sm:p-5 lg:grid-cols-[minmax(0,1fr)_19.5rem] lg:items-start">
        <div className="min-w-0 space-y-3">
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
              Event package
            </p>

            <h1 className="mt-1 break-words text-xl font-extrabold tracking-[-0.03em] text-foreground sm:text-2xl">
              {name}
            </h1>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-feasta-text-secondary">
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

            {serviceAreaSummary ? (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-feasta-border-soft bg-feasta-canvas px-2.5 py-0.5 text-xs font-semibold text-foreground">
                <MapPin aria-hidden="true" className="size-3 text-primary" />
                Serves: {serviceAreaSummary}
              </p>
            ) : null}
          </div>

          {images.length > 0 ? (
            <ImageGallery featured label="Package images" images={images} />
          ) : (
            <div className="flex items-center gap-2.5 rounded-xl bg-feasta-canvas px-3.5 py-2.5 text-xs text-feasta-text-tertiary">
              <PackageOpen aria-hidden="true" className="size-4 shrink-0" />
              No package images available
            </div>
          )}

          {description ? (
            <ExpandablePackageDescription
              description={description}
            />
          ) : null}
        </div>

        <aside
          aria-label="Price and booking"
          className="min-w-0 rounded-[18px] border border-feasta-border-soft bg-feasta-canvas p-4 [overflow-wrap:anywhere]"
        >
          {booking}
        </aside>
      </div>
    </section>
  );
}

export function PackageInclusions({inclusionGroups = [], children}: {
  inclusionGroups?: readonly PackageInclusionGroup[];
  children?: ReactNode;
}) {
  return (
    <PackageInclusionsPanel inclusionGroups={inclusionGroups}>
      {children}
    </PackageInclusionsPanel>
  );
}

export function PackageProvider({provider, serviceCategoryOptions}: {
  provider: Pick<PublicProvider, "id" | "businessName" | "serviceType" | "categories" | "location">;
  serviceCategoryOptions: readonly ServiceCategoryOption[];
}) {
  return (
    <section
      aria-labelledby="package-provider"
      className="rounded-[20px] border border-feasta-border-soft bg-white p-4 shadow-[0_4px_18px_rgb(0_75_59/0.03)] sm:p-5"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary-strong">
            <Store
              aria-hidden="true"
              className="size-5"
            />
          </span>

          <div className="min-w-0">
            <p className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-primary-strong">
              Package provider
            </p>

            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
              <h2
                id="package-provider"
                className="break-words text-base font-extrabold text-foreground"
              >
                {provider.businessName}
              </h2>
              <span className="text-xs font-semibold text-feasta-text-secondary">
                &middot; {providerServiceTypeLabel(provider.serviceType)}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {provider.categories.map((category) => (
                <span
                  key={category}
                  className="inline-flex rounded-full border border-primary/10 bg-secondary px-2.5 py-0.5 text-[11px] font-bold text-primary-strong"
                >
                  {serviceCategoryName(category, serviceCategoryOptions)}
                </span>
              ))}

              {provider.location ? (
                <span className="inline-flex items-center gap-1 text-xs text-feasta-text-secondary">
                  <MapPin
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-primary"
                  />
                  <span>{provider.location}</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <Link
          href={providerProfileHref(
            provider.id,
            PUBLIC_PACKAGE_MARKETPLACE_PATH,
          )}
          className={[
            "group inline-flex min-h-10 shrink-0 items-center justify-center gap-1.5",
            "rounded-full border border-feasta-border-strong bg-white px-4",
            "text-xs font-bold text-foreground sm:text-sm",
            "transition-[transform,border-color,background-color,color]",
            "hover:-translate-y-0.5 hover:border-primary/25",
            "hover:bg-secondary hover:text-primary-strong",
            "focus-visible:outline-none focus-visible:ring-2",
            "focus-visible:ring-primary focus-visible:ring-offset-2",
            "motion-reduce:transform-none",
          ].join(" ")}
        >
          View provider

          <ArrowRight
            aria-hidden="true"
            className="size-3.5 transition-transform duration-normal group-hover:translate-x-0.5 motion-reduce:transform-none"
          />
        </Link>
      </div>
    </section>
  );
}

export function DetailFact({
  icon,
  label,
  value,
}: {
  icon: ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-white text-primary-strong shadow-xs [&_svg]:size-4">
        {icon}
      </span>

      <div className="min-w-0">
        <p className="text-[10px] font-extrabold uppercase tracking-[0.08em] text-feasta-text-tertiary">
          {label}
        </p>

        <p className="mt-0.5 break-words text-xs font-bold leading-4 text-foreground sm:text-[13px]">
          {value}
        </p>
      </div>
    </div>
  );
}

export const packageRequestClassName = [
  "group mt-4 inline-flex min-h-11 w-full items-center justify-center gap-2",
  "rounded-full bg-primary px-5",
  "text-sm font-bold text-primary-foreground",
  "shadow-brand-soft",
  "transition-[transform,background-color,box-shadow]",
  "hover:-translate-y-0.5 hover:bg-primary-hover",
  "hover:shadow-brand",
  "focus-visible:outline-none focus-visible:ring-2",
  "focus-visible:ring-primary focus-visible:ring-offset-2",
  "motion-reduce:transform-none",
].join(" ");

export function packageGuestRange(
  packageRecord: Pick<PublicProvider, "minimumGuests" | "maximumGuests">,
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
