"use client";

import {
  evaluateProviderServiceAreaCoverage,
  formatProviderServiceAreasSummary,
  normalizeEventServiceArea,
} from "@feasta/shared-types";
import {
  ArrowRight,
  Search,
  SearchX,
  SlidersHorizontal,
  Store,
} from "lucide-react";
import Link from "next/link";
import {type ComponentProps, useEffect, useMemo, useRef, useState} from "react";

import {
  providerServiceTypeLabel,
} from "@/lib/customer/providers/provider-catalog";
import {providerDiscoveryHref} from "@/lib/customer/providers/provider-query";
import {rankProviderBestFits} from "@/lib/customer/providers/provider-best-fit";
import {providerDiscoverySections} from "@/lib/customer/providers/provider-discovery-sections";
import type {
  ProviderDiscoveryFilters,
  ProviderDiscoveryPage,
  PublicProvider,
} from "@/lib/customer/providers/provider-types";
import type {CustomerProviderAvailability} from "@/lib/customer/bookings/customer-provider-availability-client";
import {
  serviceCategoryName,
  type ServiceCategoryOption,
} from "@/lib/service-categories/service-category-types";

import {ProviderBudgetPanel} from "./provider-budget-panel";
import {formatCustomerEventTime, MIN_PLANNING_BUDGET} from "@/lib/customer/planning/event-planning-context";
import {budgetOffers} from "@/lib/customer/providers/provider-budget-fit";
import type {PublicProviderDetail} from "@/lib/customer/providers/provider-detail-types";
import {ProviderIndustrySelector} from "./provider-industry-selector";
import {ProviderLogoCard, type ProviderCardAreaCoverage} from "./provider-logo-card";

export function ProviderResults({
  page,
  reviewOnly = false,
  budgetDetails = [],
  incompleteBudgetCatalog = false,
  filters,
  favoriteProviderIds = new Set<string>(),
  authenticatedCustomer = false,
  customerId,
  serviceCategoryOptions = [],
}: {
  page: ProviderDiscoveryPage;
  reviewOnly?: boolean;
  budgetDetails?: readonly PublicProviderDetail[];
  incompleteBudgetCatalog?: boolean;
  filters: ProviderDiscoveryFilters;
  favoriteProviderIds?: ReadonlySet<string>;
  authenticatedCustomer?: boolean;
  customerId?: string;
  serviceCategoryOptions?: readonly ServiceCategoryOption[];
}) {
  const providerIds = useMemo(
    () => page.providers.map((provider) => provider.id),
    [page.providers],
  );
  const [retryAttempt, setRetryAttempt] = useState(0);
  const requestKey = filters.eventContext
    ? JSON.stringify([providerIds, filters.eventContext, authenticatedCustomer, customerId, retryAttempt])
    : null;
  const generationRef = useRef(0);
  const [availabilityStatus, setAvailabilityStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [availabilityByProvider, setAvailabilityByProvider] = useState<
    ReadonlyMap<string, CustomerProviderAvailability>
  >(new Map());
  const [availabilityCheckedKey, setAvailabilityCheckedKey] = useState<string | null>(null);
  const [availabilityRequestKey, setAvailabilityRequestKey] = useState<string | null>(null);
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);

  useEffect(() => {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    const context = filters.eventContext;
    if (!context || !authenticatedCustomer || providerIds.length === 0 || !requestKey) {
      return undefined;
    }

    const storageKey = customerId && retryAttempt === 0 ? `feasta:best-fit:availability:${customerId}` : null;
    if (storageKey) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
        if (saved?.requestKey === requestKey && Array.isArray(saved.results)) {
          setAvailabilityByProvider(new Map(saved.results.map((result: CustomerProviderAvailability) => [result.providerId, result])));
          setAvailabilityCheckedKey(requestKey);
          setAvailabilityRequestKey(requestKey);
          setAvailabilityStatus("ready");
          return undefined;
        }
      } catch { /* Continue with the availability check when storage is unavailable. */ }
    }

    const timeoutId = window.setTimeout(() => {
      if (generationRef.current !== generation) return;
      setAvailabilityStatus("loading");
      setAvailabilityRequestKey(requestKey);
      setAvailabilityByProvider(new Map());
      setAvailabilityCheckedKey(null);
      setAvailabilityError(null);
      void import("@/lib/customer/providers/marketplace-provider-availability-client")
        .then(({checkMarketplaceProviderAvailability}) =>
          checkMarketplaceProviderAvailability(providerIds, context)
        )
        .then((results) => {
          if (generationRef.current !== generation) return;
          if (storageKey) {
            try { sessionStorage.setItem(storageKey, JSON.stringify({requestKey, results})); } catch {}
          }
          setAvailabilityByProvider(new Map(results.map((result) => [result.providerId, result])));
          setAvailabilityCheckedKey(requestKey);
          setAvailabilityStatus("ready");
        })
        .catch((error: unknown) => {
          if (generationRef.current !== generation) return;
          setAvailabilityError(error instanceof Error ? error.message : "Provider availability could not be checked.");
          setAvailabilityStatus("error");
        });
    }, 350);

    return () => {
      window.clearTimeout(timeoutId);
      if (generationRef.current === generation) generationRef.current += 1;
    };
  }, [authenticatedCustomer, filters.eventContext, providerIds, requestKey, customerId, retryAttempt]);

  const availabilityIsCurrent = authenticatedCustomer && availabilityStatus === "ready" &&
    availabilityCheckedKey === requestKey;
  const currentAvailabilityStatus = availabilityRequestKey === requestKey
    ? availabilityStatus
    : "idle";
  // When the selected event date/time has been checked, hide providers the
  // trusted availability callable marked unavailable (full capacity, blocked
  // date, lead time, guest limits, etc.). Unchecked pages stay browseable.
  const listedProviders = availabilityIsCurrent
    ? page.providers.filter(
      (provider) => availabilityByProvider.get(provider.id)?.available === true,
    )
    : page.providers;
  const hasEventPlanningContext = Boolean(
    filters.eventContext || filters.planningContext,
  );
  const filtered =
    filters.search.length > 0 ||
    filters.serviceType !== "all" ||
    filters.category !== "all" || Boolean(filters.categories?.length);
  const unavailableForSelectedEvent =
    availabilityIsCurrent &&
    page.providers.length > 0 &&
    listedProviders.length === 0;

  const activeFilterLabels = [
    ...(filters.categories ?? []).map((code) => serviceCategoryName(code, serviceCategoryOptions)),
    filters.search
      ? `"${filters.search}"`
      : null,
    filters.serviceType !== "all"
      ? providerServiceTypeLabel(filters.serviceType)
      : null,
    filters.category !== "all"
      ? serviceCategoryName(
          filters.category,
          serviceCategoryOptions,
        )
      : null,
  ].filter((value): value is string => value !== null);

  const fits = rankProviderBestFits(page.providers, filters, availabilityIsCurrent ? availabilityByProvider : new Map());
  const budget = filters.planningContext?.budgetMax ?? 0;
  const categoryCodes = filters.categories?.length ? filters.categories : filters.category !== "all"
    ? [filters.category] : serviceCategoryOptions.filter((option) => option.status === "active").map((option) => option.code);
  const budgetStatus = !filters.eventContext || !filters.planningContext?.eventVenue || !filters.planningContext.eventType ? "details"
    : !authenticatedCustomer ? "sign-in" : availabilityIsCurrent || !page.providers.length ? "ready"
      : currentAvailabilityStatus === "error" ? "error" : "checking";
  const resultsHref = providerDiscoveryHref(filters, filters.cursor);
  const reviewHref = resultsHref.replace("/customer/providers", "/customer/providers/best-fit-review");
  const budgetProps = {
    cap: Math.round(budget * 100),
    reviewOnly,
    resultsHref,
    reviewHref,
    sessionKey: customerId ? JSON.stringify([customerId, resultsHref]) : undefined,
    categories: categoryCodes.map((code) => {
      const categoryFits = fits.filter(({provider}) => provider.primaryCategory === code || provider.categories.includes(code));
      const available = categoryFits.filter((fit) => fit.availability === "available");
      return {
        code, name: serviceCategoryName(code, serviceCategoryOptions),
        browseHref: providerDiscoveryHref({...filters, search: "", category: code, categories: undefined, serviceType: "all", cursor: null}),
        venueUnconfirmed: available.length > 0 && available.every((fit) => fit.evidence.area !== "match"),
        unavailable: categoryFits.length > 0 && categoryFits.every((fit) => fit.availability === "unavailable"),
      };
    }),
    offers: budgetStatus === "ready" ? budgetOffers(budgetDetails, fits, filters, categoryCodes) : [],
    status: budgetStatus,
    incompleteCatalog: incompleteBudgetCatalog,
    city: filters.planningContext?.eventVenue?.city,
    guestCount: filters.eventContext?.guestCount,
    eventDetails: filters.eventContext ? [
      new Intl.DateTimeFormat("en-US", {dateStyle: "full", timeZone: "UTC"}).format(new Date(filters.eventContext.eventDate)),
      `${formatCustomerEventTime(filters.eventContext.eventTime)} – ${formatCustomerEventTime(filters.eventContext.eventEndTime)}`,
    ] : [],
  } satisfies ComponentProps<typeof ProviderBudgetPanel>;
  useEffect(() => {
    if (!customerId || budget < MIN_PLANNING_BUDGET || budgetStatus !== "ready") return;
    try { sessionStorage.setItem(`feasta:best-fit:latest:${customerId}`, resultsHref); } catch {}
  }, [budget, budgetStatus, customerId, resultsHref]);

  const budgetContext = JSON.stringify([filters.eventContext, filters.planningContext, categoryCodes, filters.serviceType]);
  const [lastBudget, setLastBudget] = useState<{
    context: string;
    request: string | null;
    search: string;
    props: ComponentProps<typeof ProviderBudgetPanel>;
  } | null>(null);
  if (budget >= MIN_PLANNING_BUDGET && budgetStatus === "ready" &&
      (lastBudget?.context !== budgetContext || lastBudget.request !== requestKey || lastBudget.search !== filters.search)) {
    setLastBudget({context: budgetContext, request: requestKey, search: filters.search, props: budgetProps});
  }
  const previousBudget = budgetStatus === "checking" && lastBudget?.context === budgetContext &&
    lastBudget.search !== filters.search ? lastBudget : null;
  const budgetPanel = budget >= MIN_PLANNING_BUDGET && categoryCodes.length > 0 ? <ProviderBudgetPanel
    key={JSON.stringify([previousBudget?.request ?? requestKey, budgetContext])}
    {...(previousBudget?.props ?? budgetProps)}
    updating={Boolean(previousBudget)} /> : null;

  if (reviewOnly) {
    return budgetPanel ?? <Link href={resultsHref}>← Back to Best Fit Recommendations</Link>;
  }

  /* ======================================================================
     EMPTY STATE
     ====================================================================== */

  if (listedProviders.length === 0) {
    const allProvidersHref = providerDiscoveryHref({
      ...filters,
      search: "",
      serviceType: "all",
      category: "all",
      categories: undefined,
      cursor: null,
      eventContext: filters.eventContext
        ? {...filters.eventContext, serviceType: "all"}
        : null,
    });
    const clearEventHref = providerDiscoveryHref({
      ...filters,
      cursor: null,
      eventContext: null,
      planningContext: null,
    });
    const hasIndustryChoices = serviceCategoryOptions.some(
      (option) => option.status === "active",
    );
    const emptyTitle = unavailableForSelectedEvent
      ? "No providers available for this date."
      : filtered
        ? "No providers match those filters."
        : "No public providers yet.";
    const emptyDescription = unavailableForSelectedEvent
      ? "Providers on this page are at capacity, blocked, or otherwise unavailable for your selected schedule. Try another date or browse without an event date."
      : filtered
        ? "Try broadening your search or removing one of the active filters."
        : "Approved public event providers will appear here when they become available.";
    return (
      <section className="grid min-w-0 gap-5" aria-labelledby="provider-results-title">
        {budgetPanel}
        {budgetPanel ? (
          <div className="grid min-w-0 gap-1 border-t border-feasta-divider pt-5">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
              Optional browsing
            </p>
            <h2 className="text-xl font-extrabold tracking-tight text-foreground">
              Browse more providers
            </h2>
            <p className="text-sm text-feasta-text-secondary">
              Explore beyond your Best Fit plan without changing your selected matches above.
            </p>
          </div>
        ) : null}
        <ProviderIndustrySelector
          filters={filters}
          serviceCategoryOptions={serviceCategoryOptions}
        />
        <section
          aria-label="Provider results"
          className="relative grid min-h-[360px] place-items-center overflow-hidden rounded-[26px] border border-feasta-border-soft bg-white px-6 py-12 text-center shadow-[0_8px_28px_rgb(0_75_59/0.035)]"
        >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-28 size-72 rounded-full bg-primary/[0.045] blur-3xl"
        />

        <div className="relative grid max-w-md justify-items-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-secondary text-primary-strong">
            {filtered || unavailableForSelectedEvent ? (
              <SearchX
                aria-hidden="true"
                className="size-6"
              />
            ) : (
              <Store
                aria-hidden="true"
                className="size-6"
              />
            )}
          </span>

          <p className="mt-5 text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
            Marketplace results
          </p>

          <h1 id="provider-results-title" tabIndex={-1} className="mt-2 text-2xl font-extrabold tracking-[-0.035em] text-foreground">
            {emptyTitle}
          </h1>

          <p className="mt-3 max-w-sm text-sm leading-6 text-feasta-text-secondary">
            {emptyDescription}
          </p>

          {unavailableForSelectedEvent ? (
            <Link
              href={clearEventHref}
              className={[
                "mt-6 inline-flex min-h-11 items-center justify-center",
                "gap-2 rounded-full bg-primary px-5",
                "text-sm font-bold text-primary-foreground",
                "shadow-brand-soft",
                "transition-[transform,background-color]",
                "duration-normal",
                "hover:-translate-y-0.5 hover:bg-primary-hover",
                "focus-visible:outline-none focus-visible:ring-2",
                "focus-visible:ring-primary focus-visible:ring-offset-2",
                "motion-reduce:transform-none",
              ].join(" ")}
            >
              <Search
                aria-hidden="true"
                className="size-4"
              />

              Browse without this date
            </Link>
          ) : filtered ? (
            <Link
              href={allProvidersHref}
              className={[
                "mt-6 inline-flex min-h-11 items-center justify-center",
                "gap-2 rounded-full bg-primary px-5",
                "text-sm font-bold text-primary-foreground",
                "shadow-brand-soft",
                "transition-[transform,background-color]",
                "duration-normal",
                "hover:-translate-y-0.5 hover:bg-primary-hover",
                "focus-visible:outline-none focus-visible:ring-2",
                "focus-visible:ring-primary focus-visible:ring-offset-2",
                "motion-reduce:transform-none",
              ].join(" ")}
            >
              <Search
                aria-hidden="true"
                className="size-4"
              />

              View all providers
            </Link>
          ) : null}
          {filtered && !unavailableForSelectedEvent && hasIndustryChoices ? (
            <p className="mt-3 text-xs font-semibold text-feasta-text-tertiary">
              Or choose another industry above.
            </p>
          ) : null}
        </div>
        </section>
      </section>
    );
  }

  const marketplaceHref = providerDiscoveryHref(
    filters,
    filters.cursor,
  );
  const bestFitContext = hasEventPlanningContext || filters.category !== "all" || Boolean(filters.categories?.length);
  const listedIds = new Set(listedProviders.map((provider) => provider.id));
  const recommendations = bestFitContext
    ? fits.filter((fit) => fit.recommended && listedIds.has(fit.provider.id)).slice(0, 4)
    : [];
  const recommendedIds = new Set(recommendations.map((fit) => fit.provider.id));
  const {sections, remaining} = bestFitContext
    ? {sections: [], remaining: listedProviders.filter((provider) => !recommendedIds.has(provider.id))}
    : providerDiscoverySections(
      {...page, providers: listedProviders},
      filters,
      serviceCategoryOptions,
    );

  const plannedVenue = filters.planningContext?.eventVenue ?? null;
  const plannedEventArea = plannedVenue
    ? normalizeEventServiceArea(plannedVenue.city, plannedVenue.province)
    : null;

  function areaCoverageFor(provider: PublicProvider): ProviderCardAreaCoverage | null {
    if (!plannedVenue || !plannedEventArea) return null;
    const coverage = evaluateProviderServiceAreaCoverage(
      provider.serviceAreas,
      plannedVenue.city,
      plannedVenue.province,
    );
    if (coverage.status === "covered") {
      return {
        status: "covered",
        eventAreaLabel: plannedEventArea.city,
        coveredSummary: formatProviderServiceAreasSummary(provider.serviceAreas, 2),
      };
    }
    if (coverage.status === "out_of_coverage") {
      return {
        status: "out_of_coverage",
        eventAreaLabel: plannedEventArea.city,
        coveredSummary: formatProviderServiceAreasSummary(provider.serviceAreas, 2),
      };
    }
    return null;
  }

  const remainingCovered = plannedEventArea
    ? remaining.filter((provider) => areaCoverageFor(provider)?.status !== "out_of_coverage")
    : remaining;
  const remainingOutOfCoverage = plannedEventArea
    ? remaining.filter((provider) => areaCoverageFor(provider)?.status === "out_of_coverage")
    : [];

  function providerGrid(providers: readonly PublicProvider[]) {
    return (
      <div className="grid min-w-0 auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {providers.map((provider) => (
          <ProviderLogoCard
            key={provider.id}
            provider={provider}
            marketplaceHref={marketplaceHref}
            serviceCategoryOptions={serviceCategoryOptions}
            favoriteState={{
              authenticated: authenticatedCustomer,
              favorited: favoriteProviderIds.has(provider.id),
            }}
            areaCoverage={areaCoverageFor(provider)}
            fitExplanations={recommendedIds.has(provider.id)
              ? fits.find((fit) => fit.provider.id === provider.id)?.explanations
              : undefined}
            preliminaryFit={recommendedIds.has(provider.id) && fits.find((fit) => fit.provider.id === provider.id)?.availability === "unknown"}
            availability={availabilityIsCurrent
              ? availabilityByProvider.get(provider.id) ?? null
              : null}
            availabilityLoading={Boolean(filters.eventContext) && currentAvailabilityStatus === "loading"}
          />
        ))}
      </div>
    );
  }

  return (
    <section
      className="grid min-w-0 gap-5"
      aria-labelledby="provider-results-title"
    >
      {budgetPanel}
      {budgetPanel ? (
        <div className="grid min-w-0 gap-1 border-t border-feasta-divider pt-5">
          <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
            Optional browsing
          </p>
          <h2 className="text-xl font-extrabold tracking-tight text-foreground">
            Browse more providers
          </h2>
          <p className="text-sm text-feasta-text-secondary">
            Explore beyond your Best Fit plan without changing your selected matches above.
          </p>
        </div>
      ) : null}
      <ProviderIndustrySelector
        filters={filters}
        serviceCategoryOptions={serviceCategoryOptions}
      />
      {/* ================================================================
          RESULT HEADER
         ================================================================ */}

      <header className="rounded-[22px] border border-feasta-border-soft bg-white p-4 shadow-[0_5px_20px_rgb(0_75_59/0.03)] sm:px-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-primary-strong">
              Marketplace results
            </p>

            <h1
              id="provider-results-title"
              tabIndex={-1}
              className="mt-1.5 text-2xl font-extrabold tracking-[-0.035em] text-foreground"
            >
              {hasEventPlanningContext ? "Providers for your event" : "Marketplace providers"}
            </h1>

            <p
              className="mt-2 text-sm text-feasta-text-secondary"
              aria-live="polite"
            >
              Showing{" "}
              <span className="font-bold text-foreground">
                {listedProviders.length}
              </span>{" "}
              {listedProviders.length === 1
                ? "provider"
                : "providers"}{" "}
              on this page
              {availabilityIsCurrent && listedProviders.length < page.providers.length
                ? ` (${page.providers.length - listedProviders.length} unavailable for this date hidden)`
                : ""}.
            </p>
            {!hasEventPlanningContext ? (
              <p className="mt-2 text-sm text-feasta-text-secondary">
                Choose your event date and details to check availability.
              </p>
            ) : null}
            {filters.eventContext ? (
              <p className="mt-2 text-sm text-feasta-text-secondary" aria-live="polite">
                {currentAvailabilityStatus === "loading" ? "Checking provider availability…" : null}
                {currentAvailabilityStatus === "ready"
                  ? "Only providers free on your selected date are shown."
                  : null}
                {currentAvailabilityStatus === "error" ? <>
                  {availabilityError} {authenticatedCustomer ? (
                    <button type="button" onClick={() => setRetryAttempt((attempt) => attempt + 1)} className="min-h-10 rounded-lg px-2 font-bold text-primary-strong underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">Retry availability check</button>
                  ) : null}
                </> : null}
                {currentAvailabilityStatus === "idle" && !authenticatedCustomer
                  ? "Sign in as a customer to check provider availability."
                  : null}
              </p>
            ) : null}
          </div>

          {filtered ? (
            <div className="flex items-center gap-2 rounded-xl bg-feasta-canvas px-3.5 py-2.5">
              <SlidersHorizontal
                aria-hidden="true"
                className="size-4 shrink-0 text-primary-strong"
              />

              <span className="text-xs font-semibold text-feasta-text-secondary">
                Filtered results
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl bg-feasta-canvas px-3.5 py-2.5">
              <Store
                aria-hidden="true"
                className="size-4 shrink-0 text-primary-strong"
              />

              <span className="text-xs font-semibold text-feasta-text-secondary">
                All public providers
              </span>
            </div>
          )}
        </div>

        {/* Active filter summary */}
        {activeFilterLabels.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2 border-t border-feasta-divider pt-3">
            {activeFilterLabels.map((label) => (
              <span
                key={label}
                className="inline-flex rounded-full border border-primary/15 bg-secondary px-3 py-1.5 text-xs font-bold text-primary-strong"
              >
                {label}
              </span>
            ))}
          </div>
        ) : null}
      </header>

      {/* ================================================================
          PROVIDER GRID
         ================================================================ */}

      {bestFitContext ? (
        <section aria-labelledby="provider-best-fit-title" className="grid min-w-0 gap-3 rounded-[22px] border border-primary/15 bg-secondary/50 p-4 sm:p-5">
          <header>
            <h2 id="provider-best-fit-title" className="text-xl font-extrabold tracking-tight text-foreground">Best matches on this page</h2>
            <p className="mt-1 text-sm text-feasta-text-secondary">Providers that fit the service and event details you chose.</p>
            <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">Based on this page only. We prioritize who is free on your date, then service type, event type, guest count, and service area.</p>
            <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">{!authenticatedCustomer
              ? "These providers match your service. Sign in to check who is free on your date."
              : !filters.eventContext ? "Add your event date, time, and guest count to see who is free."
              : "Providers listed here are free on your selected date."}</p>
          </header>
          {recommendations.length ? providerGrid(recommendations.map((fit) => fit.provider)) : (
            <p className="text-sm text-feasta-text-secondary" role="status">No supported best-fit matches on this page. You can still browse the providers below or update your event details.</p>
          )}
        </section>
      ) : null}
      {sections.map((section) => (
        <section key={section.id} aria-labelledby={`provider-discovery-${section.id}`} className="grid min-w-0 gap-4">
          <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <h2 id={`provider-discovery-${section.id}`} className="text-xl font-extrabold tracking-tight text-foreground">{section.title}</h2>
              <p className="mt-1 text-sm text-feasta-text-secondary">{section.description}</p>
            </div>
            {section.href ? (
              <Link href={section.href} aria-label={`See all ${section.title} providers`} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-lg px-2 text-sm font-bold text-primary-strong hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                See all <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            ) : null}
          </header>
          {providerGrid(section.providers)}
        </section>
      ))}
      {remainingCovered.length > 0 && (sections.length > 0 || recommendations.length > 0) ? (
        <section aria-labelledby="remaining-provider-results-title" className="grid min-w-0 gap-4">
          <h2 id="remaining-provider-results-title" className="text-xl font-extrabold tracking-tight text-foreground">More providers</h2>
          {providerGrid(remainingCovered)}
        </section>
      ) : remainingCovered.length > 0 ? providerGrid(remainingCovered) : null}
      {remainingOutOfCoverage.length > 0 && plannedEventArea ? (
        <section aria-labelledby="outside-area-provider-results-title" className="grid min-w-0 gap-3 rounded-[22px] border border-feasta-border-soft bg-feasta-canvas/70 p-4 sm:p-5">
          <header>
            <h2 id="outside-area-provider-results-title" className="text-lg font-extrabold tracking-tight text-foreground">
              Outside {plannedEventArea.label}
            </h2>
            <p className="mt-1 text-xs leading-5 text-feasta-text-secondary">
              These providers do not serve {plannedEventArea.label}. Shown for reference only — booking requests for {plannedEventArea.city} cannot be submitted to them.
            </p>
          </header>
          {providerGrid(remainingOutOfCoverage)}
        </section>
      ) : null}
    </section>
  );
}
