"use client";

import {usePathname, useRouter} from "next/navigation";
import {Suspense, useMemo, useState, useSyncExternalStore, type ReactNode} from "react";

import {CustomerPhoneVerificationModal} from "@/components/customer/auth/customer-phone-verification-modal";
import {CustomerMarketplaceHeader} from "@/components/customer/layout/customer-marketplace-header";
import {CustomerNavigationProgress} from "@/components/customer/layout/customer-navigation-progress";
import {CustomerCompletedReviewPromptModal} from "@/components/customer/reviews/customer-completed-review-prompt-modal";
import type {ServiceCategoryOption} from "@/lib/service-categories/service-category-types";
import type {ActiveOccasionOption} from "@/lib/customer/planning/active-occasion-options-service";
import {MobileNavigation} from "@/components/layout/mobile-navigation";
import {
  dismissCustomerPhonePrompt,
  isCustomerPhonePromptDismissed,
  subscribeCustomerPhonePrompt,
} from "@/lib/auth/customer-phone-prompt";
import {
  getCustomerReviewPromptVersion,
  getHandledCustomerReviewRequestIds,
  getQueuedCustomerReviewPrompts,
  markCustomerReviewPromptsHandled,
  subscribeCustomerReviewPrompt,
  type PendingCustomerReviewPrompt,
} from "@/lib/customer/reviews/customer-review-prompt";

export function CustomerMarketplaceShell({
  accountUid = "",
  accountLabel,
  accountFirstName = "",
  accountLastName = "",
  accountEmail = "",
  isPhoneVerified = true,
  initialPhoneNumber = "",
  serviceCategoryOptions = [],
  occasionOptions = [],
  pendingReviewPrompts = [],
  children,
}: {
  accountUid?: string;
  accountLabel: string;
  accountFirstName?: string;
  accountLastName?: string;
  accountEmail?: string;
  isPhoneVerified?: boolean;
  initialPhoneNumber?: string;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
  occasionOptions?: readonly ActiveOccasionOption[];
  pendingReviewPrompts?: readonly PendingCustomerReviewPrompt[];
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const promptKey = (accountUid || accountLabel).trim();
  const onVerifyPhoneRoute =
    pathname === "/customer/verify-phone" ||
    pathname.startsWith("/customer/verify-phone/");
  const onPaymentFlowRoute =
    pathname.startsWith("/customer/payments/sandbox-checkout") ||
    pathname.endsWith("/receipt");
  const [verifiedAccountKey, setVerifiedAccountKey] = useState<string | null>(
    null,
  );

  // Return true on the server so SSR and initial hydration never render the
  // dialog before browser sessionStorage is available.
  const promptDismissed = useSyncExternalStore(
    subscribeCustomerPhonePrompt,
    () => isCustomerPhonePromptDismissed(promptKey),
    () => true,
  );

  const reviewPromptStoreVersion = useSyncExternalStore(
    subscribeCustomerReviewPrompt,
    () => getCustomerReviewPromptVersion(promptKey),
    () => -1,
  );

  const needsPhoneVerification =
    !isPhoneVerified &&
    !onVerifyPhoneRoute &&
    verifiedAccountKey !== promptKey;

  const phonePromptOpen = needsPhoneVerification && !promptDismissed;

  const activeReviewPrompts = useMemo(() => {
    if (reviewPromptStoreVersion < 0 || !promptKey) {
      return [] as PendingCustomerReviewPrompt[];
    }
    const handled = getHandledCustomerReviewRequestIds(promptKey);
    const queued = getQueuedCustomerReviewPrompts(promptKey);
    const merged = new Map<string, PendingCustomerReviewPrompt>();
    for (const item of [...queued, ...pendingReviewPrompts]) {
      if (
        item.providerRequestId &&
        !handled.has(item.providerRequestId) &&
        !merged.has(item.providerRequestId)
      ) {
        merged.set(item.providerRequestId, item);
      }
    }
    return [...merged.values()];
  }, [pendingReviewPrompts, promptKey, reviewPromptStoreVersion]);

  const reviewPromptOpen =
    !phonePromptOpen &&
    !onVerifyPhoneRoute &&
    !onPaymentFlowRoute &&
    activeReviewPrompts.length > 0;

  const safeReturnTo =
    pathname && pathname.startsWith("/customer")
      ? pathname
      : "/customer/providers";

  return (
    <div
      data-customer-marketplace-shell
      className="min-h-dvh overflow-x-clip bg-background text-foreground"
    >
      <Suspense fallback={null}>
        <CustomerNavigationProgress />
      </Suspense>

      <a
        href="#main-content"
        className="
          fixed left-4 top-3 z-[100]
          -translate-y-24
          rounded-lg
          bg-primary
          px-4 py-3
          font-bold text-primary-foreground
          shadow-floating
          transition-transform
          focus:translate-y-0
        "
      >
        Skip to main content
      </a>

      <CustomerMarketplaceHeader
        accountLabel={accountLabel}
        accountFirstName={accountFirstName}
        accountLastName={accountLastName}
        accountEmail={accountEmail}
        serviceCategoryOptions={serviceCategoryOptions}
        occasionOptions={occasionOptions}
      />

      <main
        id="main-content"
        data-customer-marketplace-content
        tabIndex={-1}
        className="
          mx-auto min-h-[calc(100dvh-7.25rem)]
          w-full max-w-[80rem]
          px-4 py-6
          pb-[max(7.5rem,calc(5.75rem+env(safe-area-inset-bottom)))]
          sm:px-6
          md:pb-10
          lg:min-h-[calc(100dvh-4rem)]
          lg:px-8
        "
      >
        {children}
      </main>

      <MobileNavigation role="customer" />

      {needsPhoneVerification ? (
        <CustomerPhoneVerificationModal
          key={promptKey}
          open={phonePromptOpen}
          initialPhoneNumber={initialPhoneNumber}
          returnTo={safeReturnTo}
          onDismiss={() => {
            dismissCustomerPhonePrompt(promptKey);
          }}
          onVerified={() => {
            setVerifiedAccountKey(promptKey);
          }}
        />
      ) : null}

      {reviewPromptOpen ? (
        <CustomerCompletedReviewPromptModal
          open={reviewPromptOpen}
          prompts={activeReviewPrompts}
          onDismissCurrent={(providerRequestId) => {
            markCustomerReviewPromptsHandled(promptKey, [providerRequestId]);
          }}
          onDismissAll={(providerRequestIds) => {
            markCustomerReviewPromptsHandled(promptKey, providerRequestIds);
          }}
          onSubmitted={(providerRequestId) => {
            markCustomerReviewPromptsHandled(promptKey, [providerRequestId]);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}
