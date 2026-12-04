"use client";

import {usePathname, useSearchParams} from "next/navigation";
import {useEffect, useSyncExternalStore} from "react";

import {
  clearCustomerNavigationPending,
  getCustomerNavigationPending,
  subscribeCustomerNavigationPending,
} from "@/lib/customer/navigation/customer-navigation-pending";
import {cn} from "@/lib/utils";

/**
 * Thin top progress bar for imperative customer navigations (router.push/replace).
 * Route Link clicks use Next.js loading.tsx skeletons instead of inline spinners.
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

  return (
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
  );
}
