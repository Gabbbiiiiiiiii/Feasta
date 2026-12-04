"use client";

import {ArrowLeft, ArrowRight} from "lucide-react";
import {useEffect, useMemo, useState} from "react";

import {formatPageLabel} from "@/lib/pagination";
import type {PublicPackage} from "@/lib/customer/discovery/marketplace-types";

import {PublicPackageCard} from "./public-package-card";

/** Matches marketplace density: up to 4 columns × 2 rows (8) per page. */
export const PROVIDER_PROFILE_PACKAGE_PAGE_SIZE = 8;

export type ProviderPackageGridItem = {
  key: string;
  packageRecord: PublicPackage;
  detailHref?: string;
  priceSuffix?: string;
  unknownPriceLabel?: string;
};

export function ProviderPackageGrid({
  items,
  marketplaceHref,
  pageSize = PROVIDER_PROFILE_PACKAGE_PAGE_SIZE,
}: {
  items: readonly ProviderPackageGridItem[];
  marketplaceHref: string;
  pageSize?: number;
}) {
  const safePageSize = Math.max(1, Math.trunc(pageSize));
  const totalPages = Math.max(1, Math.ceil(items.length / safePageSize));
  const [page, setPage] = useState(1);

  useEffect(() => {
    setPage((current) => Math.min(Math.max(1, current), totalPages));
  }, [totalPages]);

  const visibleItems = useMemo(() => {
    const start = (page - 1) * safePageSize;
    return items.slice(start, start + safePageSize);
  }, [items, page, safePageSize]);

  const showPagination = items.length > safePageSize;

  return (
    <div className="grid gap-4">
      <div className="grid min-w-0 auto-rows-fr grid-cols-1 items-stretch gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {visibleItems.map((item) => (
          <PublicPackageCard
            key={item.key}
            packageRecord={item.packageRecord}
            marketplaceHref={marketplaceHref}
            headingLevel="h3"
            showProvider={false}
            layout="marketplace"
            compactPreview
            detailHref={item.detailHref}
            priceSuffix={item.priceSuffix}
            unknownPriceLabel={item.unknownPriceLabel}
          />
        ))}
      </div>

      {showPagination ? (
        <nav
          aria-label="Provider packages pagination"
          className="flex flex-col gap-3 rounded-[20px] border border-feasta-border-soft bg-feasta-canvas px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5"
        >
          <div>
            <p className="text-sm font-bold text-foreground" aria-live="polite">
              {formatPageLabel(page, totalPages)}
            </p>
            <p className="mt-0.5 text-xs leading-5 text-feasta-text-secondary">
              Showing {visibleItems.length} of {items.length} packages
              {" · "}
              up to {safePageSize} per page.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              className={[
                "inline-flex min-h-10 items-center justify-center gap-2 rounded-full",
                "border border-feasta-border-strong bg-white px-3.5 text-sm font-bold text-foreground",
                "transition-[border-color,background-color,color,opacity]",
                "hover:border-primary/30 hover:bg-secondary hover:text-primary-strong",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                "disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-feasta-border-strong",
                "disabled:hover:bg-white disabled:hover:text-foreground",
              ].join(" ")}
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              Previous
            </button>

            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              className={[
                "inline-flex min-h-10 items-center justify-center gap-2 rounded-full",
                "bg-primary px-4 text-sm font-bold text-primary-foreground shadow-brand-soft",
                "transition-[transform,background-color,opacity]",
                "hover:bg-primary-hover",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
                "disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-primary",
              ].join(" ")}
            >
              Next
              <ArrowRight aria-hidden="true" className="size-4" />
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
