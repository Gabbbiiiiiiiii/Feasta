"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import type {ProviderStorefrontTabId} from "@/lib/customer/providers/provider-storefront-tab";
import {cn} from "@/lib/utils";

export type ProviderStorefrontTabItem = {
  id: ProviderStorefrontTabId;
  label: string;
  count?: number;
  content: ReactNode;
};

type StorefrontTabContextValue = {
  activeTab: ProviderStorefrontTabId;
  selectTab: (
    tabId: ProviderStorefrontTabId,
    options?: {scrollToId?: string},
  ) => void;
};

const StorefrontTabContext = createContext<StorefrontTabContextValue | null>(
  null,
);

export function ProviderReviewsJumpLink({
  className,
}: {
  className?: string;
}) {
  const context = useContext(StorefrontTabContext);

  return (
    <a
      href="#provider-reviews"
      onClick={(event) => {
        if (
          !context ||
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }

        event.preventDefault();
        context.selectTab("reviews", {scrollToId: "provider-reviews"});
      }}
      className={cn(
        "rounded text-sm font-bold text-primary-strong underline underline-offset-4 transition-colors hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2",
        className,
      )}
    >
      Read reviews
    </a>
  );
}

export function ProviderStorefrontTabs({
  tabs,
  defaultTabId,
  initialTabId,
  header,
  footer,
}: {
  tabs: readonly ProviderStorefrontTabItem[];
  defaultTabId: ProviderStorefrontTabId;
  initialTabId?: ProviderStorefrontTabId;
  header: ReactNode;
  footer?: ReactNode;
}) {
  const resolveValidTab = useCallback(
    (candidate?: ProviderStorefrontTabId): ProviderStorefrontTabId => {
      if (candidate && tabs.some((tab) => tab.id === candidate)) {
        return candidate;
      }
      if (tabs.some((tab) => tab.id === defaultTabId)) {
        return defaultTabId;
      }
      return tabs[0]?.id ?? "packages";
    },
    [tabs, defaultTabId],
  );

  const [activeTab, setActiveTab] = useState<ProviderStorefrontTabId>(() =>
    resolveValidTab(initialTabId),
  );
  const tabRefs = useRef<
    Partial<Record<ProviderStorefrontTabId, HTMLButtonElement | null>>
  >({});

  const effectiveTab = resolveValidTab(activeTab);

  const syncUrlTab = useCallback(
    (nextTab: ProviderStorefrontTabId, hash?: string) => {
      if (typeof window === "undefined") {
        return;
      }

      try {
        const url = new URL(window.location.href);
        if (nextTab === defaultTabId) {
          url.searchParams.delete("tab");
        } else {
          url.searchParams.set("tab", nextTab);
        }
        url.hash = hash ? `#${hash}` : "";
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      } catch {
        // Ignore restricted history environments.
      }
    },
    [defaultTabId],
  );

  const selectTab = useCallback(
    (
      nextTab: ProviderStorefrontTabId,
      options?: {scrollToId?: string; syncUrl?: boolean},
    ) => {
      const resolved = resolveValidTab(nextTab);
      setActiveTab(resolved);

      if (options?.syncUrl !== false) {
        syncUrlTab(resolved);
      }

      if (options?.scrollToId && typeof window !== "undefined") {
        window.requestAnimationFrame(() => {
          const target = document.getElementById(options.scrollToId!);
          target?.scrollIntoView?.({behavior: "smooth", block: "start"});
        });
      }
    },
    [resolveValidTab, syncUrlTab],
  );

  const hasReviewsTab = tabs.some((tab) => tab.id === "reviews");

  // Honor direct #provider-reviews hash navigation on mount (when no explicit
  // initialTabId was supplied) and on subsequent hashchange events.
  useEffect(() => {
    const syncFromHash = (allowInitialOverride: boolean) => {
      if (
        allowInitialOverride &&
        window.location.hash === "#provider-reviews" &&
        hasReviewsTab
      ) {
        setActiveTab("reviews");
      }
    };

    syncFromHash(!initialTabId);
    const onHashChange = () => syncFromHash(true);
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, [hasReviewsTab, initialTabId]);

  function handleTabKeyDown(
    index: number,
    event: KeyboardEvent<HTMLButtonElement>,
  ) {
    if (tabs.length <= 1) {
      return;
    }

    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (index + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (index - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    event.preventDefault();
    const targetTab = tabs[nextIndex];
    if (!targetTab) {
      return;
    }

    selectTab(targetTab.id);
    tabRefs.current[targetTab.id]?.focus();
  }

  return (
    <StorefrontTabContext.Provider value={{activeTab: effectiveTab, selectTab}}>
      {header}

      <div className="sticky top-[var(--feasta-marketplace-header-height,4rem)] z-20 min-w-0">
        <div
          role="tablist"
          aria-label="Provider storefront sections"
          className="flex min-w-0 items-center gap-1.5 overflow-x-auto rounded-[20px] border border-feasta-border-soft bg-white/95 p-1.5 shadow-[0_8px_24px_rgb(0_75_59/0.06)] backdrop-blur-md supports-[backdrop-filter]:bg-white/90"
        >
          {tabs.map((tab, index) => {
            const selected = tab.id === effectiveTab;
            return (
              <button
                key={tab.id}
                ref={(element) => {
                  tabRefs.current[tab.id] = element;
                }}
                id={`provider-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`provider-tabpanel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(index, event)}
                className={cn(
                  "inline-flex min-h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[14px] px-4 text-sm font-bold transition-[background-color,color,box-shadow] duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 motion-reduce:transition-none",
                  selected
                    ? "bg-primary text-primary-foreground shadow-brand-subtle"
                    : "text-feasta-text-secondary hover:bg-secondary hover:text-primary-strong",
                )}
              >
                <span>{tab.label}</span>
                {typeof tab.count === "number" ? (
                  <span
                    className={cn(
                      "inline-flex min-w-6 items-center justify-center rounded-full px-2 py-0.5 text-xs font-extrabold tabular-nums",
                      selected
                        ? "bg-white/20 text-primary-foreground"
                        : "bg-secondary text-primary-strong",
                    )}
                  >
                    {tab.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-w-0">
        {tabs
          .filter((tab) => tab.id === effectiveTab)
          .map((tab) => (
            <div
              key={tab.id}
              id={`provider-tabpanel-${tab.id}`}
              role="tabpanel"
              aria-labelledby={`provider-tab-${tab.id}`}
              className="min-w-0"
            >
              {tab.content}
            </div>
          ))}
      </div>

      {footer}
    </StorefrontTabContext.Provider>
  );
}
