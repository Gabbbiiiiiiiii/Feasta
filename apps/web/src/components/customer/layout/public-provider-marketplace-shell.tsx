import {Suspense, type ReactNode} from "react";

import {CustomerMarketplaceHeader} from "@/components/customer/layout/customer-marketplace-header";
import {CustomerNavigationProgress} from "@/components/customer/layout/customer-navigation-progress";
import type {ServiceCategoryOption} from "@/lib/service-categories/service-category-types";
import type {ActiveOccasionOption} from "@/lib/customer/planning/active-occasion-options-service";
import {CustomerAuthProvider} from "./customer-auth-provider";

export function PublicProviderMarketplaceShell({
  authReturnTo,
  serviceCategoryOptions = [],
  occasionOptions = [],
  children,
}: {
  authReturnTo: string;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
  occasionOptions?: readonly ActiveOccasionOption[];
  children: ReactNode;
}) {
  return (
    <CustomerAuthProvider>
    <div
      data-public-provider-marketplace-shell
      className="min-h-dvh overflow-x-clip bg-background text-foreground"
    >
      <Suspense fallback={null}>
        <CustomerNavigationProgress />
      </Suspense>

      <a
        href="#main-content"
        className="fixed left-4 top-3 z-[60] -translate-y-24 rounded-lg bg-primary px-4 py-3 font-bold text-primary-foreground shadow-floating transition-transform focus:translate-y-0"
      >
        Skip to main content
      </a>

      <CustomerMarketplaceHeader
        authReturnTo={authReturnTo}
        serviceCategoryOptions={serviceCategoryOptions}
        occasionOptions={occasionOptions}
      />

      <main
        id="main-content"
        data-customer-marketplace-content
        tabIndex={-1}
        className="mx-auto min-h-[calc(100dvh-7.25rem)] w-full max-w-[80rem] px-4 py-6 pb-10 sm:px-6 lg:min-h-[calc(100dvh-4rem)] lg:px-8"
      >
        {children}
      </main>
    </div>
    </CustomerAuthProvider>
  );
}
