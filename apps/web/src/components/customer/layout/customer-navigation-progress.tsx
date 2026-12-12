"use client";

import {usePathname, useSearchParams} from "next/navigation";
import {useEffect, useSyncExternalStore} from "react";

import {ProviderDirectoryLoading} from "@/components/customer/providers/provider-directory-loading";
import {
  clearCustomerNavigationPending,
  getCustomerNavigationPending,
  subscribeCustomerNavigationPending,
} from "@/lib/customer/navigation/customer-navigation-pending";
import {cn} from "@/lib/utils";

/**
 * Imperative customer navigations (Event Finder, router.push/replace):
 * thin top bar + providers directory skeleton until the destination settles.
 * Route Link clicks still rely on Next.js loading.tsx skeletons.
 */
export function CustomerNavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pending = useSyncExternalStore(
    subscribeCustomerNavigationPending,
    getCustomerNavigationPending,
    () => false,
  );

  useEffect(() => {
    clearCustomerNavigationPending();
  }, [pathname, searchParams]);

  // Same-URL router.push may not change search params; never leave the skeleton stuck.
  useEffect(() => {
    if (!pending) return;
    const timeoutId = window.setTimeout(() => {
      clearCustomerNavigationPending();
    }, 10_000);
    return () => window.clearTimeout(timeoutId);
  }, [pending]);

  return (
    <>
      <div
        aria-hidden={!pending}
        className="pointer-events-none fixed inset-x-0 top-0 z-[120] h-0.5 overflow-hidden"
      >
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={pending ? "Loading page" : undefined}
          className={cn(
            "h-full w-full origin-left bg-primary transition-opacity duration-200 motion-reduce:transition-none",
            pending
              ? "animate-pulse opacity-100 motion-reduce:animate-none"
              : "opacity-0",
          )}
        />
        {pending ? <span className="sr-only">Loading page</span> : null}
      </div>

      {pending ? (
        <div
          className={[
            "fixed inset-x-0 bottom-0 z-[110] overflow-y-auto overscroll-contain bg-feasta-canvas",
            "top-[var(--feasta-marketplace-header-height,5.5rem)]",
            "px-4 py-6 sm:px-6 lg:px-8",
            "pb-[max(7.5rem,calc(5.75rem+env(safe-area-inset-bottom)))] md:pb-10",
          ].join(" ")}
        >
          <div className="mx-auto w-full max-w-[80rem] min-w-0">
            <ProviderDirectoryLoading
              embedded
              label="Loading providers"
            />
          </div>
        </div>
      ) : null}
    </>
  );
}
