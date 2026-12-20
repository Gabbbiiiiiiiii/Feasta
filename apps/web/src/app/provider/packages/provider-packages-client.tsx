"use client";

import {loadAllProviderPackageCustomOccasions, loadPrivatePackageOccasions} from "./private-package-occasion-actions";
import {usePackageConfirmation} from "./use-package-confirmation";
import {onAuthStateChanged} from "firebase/auth";
import {auth, initializeBrowserFirebase} from "@/lib/firebase/client";
import {
  listSavedPackageProgress, getSavedPackageProgress, discardSavedPackageProgress,
  packageProgressError, packageEditorProgressEnabled, type SavedEditorDraft,
} from "@/lib/provider/provider-package-progress";
import type {PackageOccasionOptions} from "@/lib/provider/package-occasion-options";

import {
  AlertCircle,
  PackageOpen,
  Plus,
  RefreshCw,
  Utensils,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";


import {
  PageHeading,
} from "@/components/layout/page-heading";
import {useLiveSearch} from "@/lib/search/use-live-search";
import {SearchInput} from "@/components/forms/search-input";
import {Select} from "@/components/ui/select";
import {ProviderPackageCard} from "./provider-package-card";
import {ProviderPackageResultsSkeleton} from "./provider-package-results-skeleton";
import {
  ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";
import {
  Button,
} from "@/components/ui/button";
import {
  archiveProviderPackage,
  deleteArchivedProviderPackage,
  listProviderPackages,
  publishProviderPackage,
  unarchiveProviderPackage,
  type ProviderPackage,
} from "@/lib/provider/provider-package-client";
import {
  ProviderPackageForm,
  type ProviderPackageEditor,
  type LocalPackageProgress,
} from "./provider-package-form";
import {
  DEFAULT_PROVIDER_PACKAGE_PAYMENT_POLICY_BOUNDS,
  type ProviderPackagePaymentPolicyBounds,
} from "@/lib/provider/provider-package-payment-policy";

import {Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger} from "@/components/ui/dialog";
import {ProviderPremiumPromoStrip} from "@/components/provider/subscription/provider-premium-promo-strip";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

type ProviderPackagesClientProps = {
  occasionCatalog?: PackageOccasionOptions | null;
  providerServiceType?: string;
  serviceCategories?: readonly string[];
  packageCategoryOptions: readonly {
    code: string;
    name: string;
  }[];
  providerId: string;
  eventTypesSupported: string[];
  minGuestsPerEvent: number;
  maxGuestsPerEvent: number;

  paymentPolicyBounds?:
    ProviderPackagePaymentPolicyBounds;
  premiumPromo?: ProviderPremiumPromo | null;
  maxPackageGalleryImages?: number;
  providerApproved?: boolean;
};

export function ProviderPackagesClient({
  occasionCatalog,
  providerServiceType = "catering",
  serviceCategories = [],
  packageCategoryOptions,
  providerId,
  eventTypesSupported,
  minGuestsPerEvent,
  maxGuestsPerEvent,

  paymentPolicyBounds =
    DEFAULT_PROVIDER_PACKAGE_PAYMENT_POLICY_BOUNDS,
  premiumPromo = null,
  maxPackageGalleryImages,
  providerApproved = true,
}: ProviderPackagesClientProps) {
  const [
    packages,
    setPackages,
  ] = useState<ProviderPackage[]>([]);
  const [customOccasionsByPackage, setCustomOccasionsByPackage] = useState<Record<string, string[]>>({});

  const [
    loading,
    setLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState<string | null>(null);

  const [
    search,
    setSearch,
  ] = useState("");
  const [appliedSearch, setAppliedSearch] = useState(search);
  const live = useLiveSearch(search, setAppliedSearch);

  const [eventFilter, setEventFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState("newest");
  const filtersActive = Boolean(search || eventFilter || statusFilter || sort !== "newest");
  function clearFilters() {
    setSearch(""); setEventFilter(""); setStatusFilter(""); setSort("newest");
  }

  const [
    createOpen,
    setCreateOpen,
    ] = useState(false);

  const [
    editingPackage,
    setEditingPackage,
  ] = useState<ProviderPackage | null>(
    null,
  );

  const [discardOpen, setDiscardOpen] = useState(false);
  const [savedProgressList, setSavedProgressList] = useState<SavedEditorDraft[]>([]);
  const [savedProgressError, setSavedProgressError] = useState<string | null>(null);
  const [progressListBusy, setProgressListBusy] = useState(false);
  const localDraftKey = `feasta:package-progress:v1:${providerId}`;
  const [localProgress, setLocalProgress] = useState<LocalPackageProgress | null>(null);

  function openNewPackage() {
    setEditingPackage(null);
    setResumeProgress(null);
    let draft: LocalPackageProgress | null = null;
    try {
      const raw = localStorage.getItem(localDraftKey);
      const candidate = raw ? JSON.parse(raw) : null;
      if (candidate?.progress && Number.isInteger(candidate.currentStep) &&
          candidate.currentStep >= 0 && candidate.currentStep <= 4) draft = candidate;
    } catch {
      // The editor remains usable when browser storage is unavailable.
    }
    setLocalProgress(draft);
    setCreateOpen(true);
  }

  function clearLocalPackageDraft() {
    try { localStorage.removeItem(localDraftKey); } catch {}
    setLocalProgress(null);
  }

  const [resumeProgress, setResumeProgress] = useState<SavedEditorDraft | null>(null);

  const refreshSavedProgress = useCallback(async () => {
    setProgressListBusy(true);
    try {
      const result = await listSavedPackageProgress();
      setSavedProgressList(result);
      setSavedProgressError(null);
    } catch (caught) {
      setSavedProgressError(packageProgressError(caught));
    } finally {
      setProgressListBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!packageEditorProgressEnabled) return;
    initializeBrowserFirebase();
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) void refreshSavedProgress();
    });
    return () => unsubscribe();
  }, [refreshSavedProgress]);

  async function resumeSavedProgress(draft: SavedEditorDraft) {
    setSavedProgressError(null);
    setProgressListBusy(true);
    try {
      const fresh = await getSavedPackageProgress(draft.editorDraftId);
      if (fresh.state === "completed" && fresh.completedPackageId) {
        const current = await listProviderPackages(providerId);
        const linked = current.find((item) => item.id === fresh.completedPackageId);
        if (!linked) throw new Error("Completed package is unavailable");
        setEditingPackage(linked);
        setResumeProgress(null);
      } else {
        setEditingPackage(null);
        setResumeProgress(fresh);
      }
      setCreateOpen(true);
    } catch (caught) {
      setSavedProgressError(packageProgressError(caught));
    } finally {
      setProgressListBusy(false);
    }
  }

  const {confirm, confirmationDialog} = usePackageConfirmation();
  async function discardProgress(draft: SavedEditorDraft) {
    if (!await confirm({message: "Permanently discard this saved package progress?", confirmLabel: "Discard Progress"})) return;
    setSavedProgressError(null);
    setProgressListBusy(true);
    try {
      await discardSavedPackageProgress(draft);
      await refreshSavedProgress();
    } catch (caught) {
      setSavedProgressError(packageProgressError(caught));
    } finally {
      setProgressListBusy(false);
    }
  }
  const saveBusy = useRef(false);
  const packageEditor = useRef<ProviderPackageEditor>(null);

  function closePackageEditor(clearLocal = true) {
    if (clearLocal && !editingPackage && !resumeProgress) clearLocalPackageDraft();
    setDiscardOpen(false);
    setCreateOpen(false);
    setResumeProgress(null);
  }
  const discardOpener = useRef<HTMLElement | null>(null);

  function requestEditorClose() {
    if (saveBusy.current || discardOpen) return;
    if (packageEditor.current && !packageEditor.current.hasUnsavedChanges()) {
      closePackageEditor();
      return;
    }
    discardOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setDiscardOpen(true);
  }

  const [
    publishPackage,
    setPublishPackage,
  ] = useState<ProviderPackage | null>(
    null,
  );

  const [
    archivePackage,
    setArchivePackage,
  ] = useState<ProviderPackage | null>(
    null,
  );
  const [unarchivePackage, setUnarchivePackage] = useState<ProviderPackage | null>(null);
  const [deletePackage, setDeletePackage] = useState<ProviderPackage | null>(null);

  const [
    actionError,
    setActionError,
  ] = useState<string | null>(
    null,
  );

  const loadPackages =
    useCallback(async () => {
      setLoading(true);
      setError(null);

      try {
        const [result, customOccasions] = await Promise.all([
          listProviderPackages(providerId),
          loadAllProviderPackageCustomOccasions().catch(() => ({} as Record<string, string[]>)),
        ]);

        setPackages(result);
        setCustomOccasionsByPackage(customOccasions);
      } catch (caught) {
        console.error(
          "[FEASTA provider packages]",
          caught,
        );

        setError(
          "We couldn't load your packages. Please try again.",
        );
      } finally {
        setLoading(false);
      }
    }, [providerId]);

  useEffect(() => {
    let cancelled = false;

    const loadInitialPackages = async () => {
        try {
        const [result, customOccasions] = await Promise.all([
            listProviderPackages(providerId),
            loadAllProviderPackageCustomOccasions().catch(() => ({} as Record<string, string[]>)),
        ]);

        if (cancelled) {
            return;
        }

        setPackages(result);
        setCustomOccasionsByPackage(customOccasions);
        setError(null);
        } catch (caught) {
        if (cancelled) {
            return;
        }

        console.error(
            "[FEASTA provider packages]",
            caught,
        );

        setError(
            "We couldn't load your packages. Please try again.",
        );
        } finally {
        if (!cancelled) {
            setLoading(false);
        }
        }
    };

    void loadInitialPackages();

    return () => {
        cancelled = true;
    };
    }, [providerId]);

  const eventTypes = useMemo(() => [...new Set(packages.map((item) => item.eventType))].sort(), [packages]);
  const filteredPackages = useMemo(() => {
    const term = appliedSearch.trim().toLowerCase();
    const result = packages.filter((item) =>
      (!eventFilter || item.eventType === eventFilter) &&
      (!statusFilter || item.status === statusFilter) &&
      [item.name, item.eventType, item.description].some((value) => value.toLowerCase().includes(term)));
    // The existing query returns createdAt descending; preserve that for Newest.
    if (sort === "oldest") result.reverse();
    if (sort === "price-low") result.sort((a, b) => a.price - b.price);
    if (sort === "price-high") result.sort((a, b) => b.price - a.price);
    if (sort === "name") result.sort((a, b) => a.name.localeCompare(b.name));
    return result;
  }, [packages, appliedSearch, eventFilter, statusFilter, sort]);

  const packagePageSize = 8;

  const paginationKey = JSON.stringify([
    appliedSearch,
    eventFilter,
    statusFilter,
    sort,
    packages.length,
  ]);

  const [pageSelection, setPageSelection] = useState({
    key: "",
    page: 1,
  });

  const totalPackagePages = Math.max(
    1,
    Math.ceil(filteredPackages.length / packagePageSize),
  );

  const currentPackagePage =
    pageSelection.key === paginationKey
      ? Math.min(pageSelection.page, totalPackagePages)
      : 1;

  const visiblePackages = filteredPackages.slice(
    (currentPackagePage - 1) * packagePageSize,
    currentPackagePage * packagePageSize,
  );
  const publishedCount =
    useMemo(
      () =>
        packages.filter(
          (item) =>
            item.status ===
            "published",
        ).length,
      [packages],
    );

  const draftCount =
    useMemo(
      () =>
        packages.filter(
          (item) =>
            item.status === "draft",
        ).length,
      [packages],
    );

  const [formBusy, setFormBusy] = useState(false);
  const packageOpener = useRef<HTMLButtonElement | null>(null);
  const newPackageButton = useRef<HTMLButtonElement | null>(null);

  return (
    <>
    {confirmationDialog}
    <Dialog open={createOpen} onOpenChange={(open) => {
      if (open) { if (!saveBusy.current) setCreateOpen(true); }
      else requestEditorClose();
    }}>
    <div className="grid gap-4">
      <PageHeading
        eyebrow="Provider management"
        title="Packages"
        description="Create and manage the packages customers can discover and book through FEASTA."
        actions={
          <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="secondary">
            <Link href="/provider/packages/dishes">
              <Utensils aria-hidden="true" />
              Dish Library
            </Link>
          </Button>
          <DialogTrigger asChild><Button
            ref={newPackageButton}
            type="button"
            disabled={loading || !providerApproved}
            title={
              providerApproved
                ? undefined
                : "Your provider account must be approved before creating or publishing packages."
            }
            onClick={(event) => {
              packageOpener.current = event.currentTarget;
              openNewPackage();
            }}
            >
            <Plus aria-hidden="true" />
            New package
        </Button></DialogTrigger>
        </div>
        }
      />

      {!providerApproved ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-subtle px-4 py-3 text-sm text-warning-foreground"
        >
          <p className="font-medium">
            Creating and publishing packages is locked until your provider account is approved.
          </p>
          <Link
            href="/provider/status"
            className="font-bold underline underline-offset-4"
          >
            View verification status
          </Link>
        </div>
      ) : null}

      <DialogContent
        className="flex h-[calc(100dvh-2rem)] min-h-0 min-w-0 max-w-[70rem] flex-col gap-0 overflow-hidden p-0 sm:w-[calc(100%-3rem)]"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const opener = packageOpener.current;
          (opener?.isConnected ? opener : document.getElementById(opener?.id ?? "") ?? newPackageButton.current)?.focus();
        }}
        showCloseButton={!formBusy}
        onEscapeKeyDown={(event) => event.preventDefault()}
        onInteractOutside={(event) => event.preventDefault()}>
        <DialogHeader className="shrink-0 border-b border-border px-5 py-4 pr-16 sm:pl-6">
          <DialogTitle>{editingPackage?.status === "published" ? "Edit published package" : editingPackage ? "Edit package" : "Create package"}</DialogTitle>
          <DialogDescription>{editingPackage?.status === "published" ? "Update your published package. Saving applies changes to new bookings while existing bookings keep their original details." : editingPackage ? "Update your draft package, then save as a draft or publish when ready." : packageEditorProgressEnabled ? "Use Save Draft & Exit to finish later. You can resume from Saved package progress." : "Review your details, then save as a draft or publish your package. Closing asks you to confirm discarding unsaved changes."}</DialogDescription>
        </DialogHeader>
        <ProviderPackageForm
          editorRef={packageEditor}
          loadPrivateOccasions={loadPrivatePackageOccasions}
          localDraftKey={!editingPackage && !resumeProgress ? localDraftKey : undefined}
          localProgress={!editingPackage && !resumeProgress ? localProgress : null}
          key={editingPackage?.id ?? resumeProgress?.editorDraftId ?? "create"}
          initialPackage={editingPackage ?? undefined}
          initialEditorProgress={resumeProgress}
          onProgressSaved={() => { void refreshSavedProgress(); }}
          onProgressExit={() => closePackageEditor(packageEditorProgressEnabled)}
          dialogLayout
          providerServiceType={providerServiceType}
          serviceCategories={serviceCategories}
          occasionCatalog={occasionCatalog}
          packageCategoryOptions={packageCategoryOptions}
          eventTypesSupported={eventTypesSupported}
          minGuestsPerEvent={minGuestsPerEvent}
          maxGuestsPerEvent={maxGuestsPerEvent}
          paymentPolicyBounds={paymentPolicyBounds}
          maxPackageGalleryImages={maxPackageGalleryImages}
          onSubmittingChange={(busy) => { saveBusy.current = busy; setFormBusy(busy); }}
          onCancel={requestEditorClose}
          onSaved={async () => { await loadPackages(); if (packageEditorProgressEnabled) await refreshSavedProgress(); closePackageEditor(true); }}
        />
        <ConfirmationDialog
          open={discardOpen}
          onOpenChange={(open) => {
            if (!saveBusy.current) setDiscardOpen(open);
          }}
          title="Discard package changes?"
          description={editingPackage?.status === "published" ? "Your unsaved changes to this published package will be lost if you close this editor." : "Your unsaved package details, pricing, dishes, themes, and images will be lost if you close this editor."}
          confirmLabel={editingPackage?.status === "published" ? "Save changes and exit" : "Save as draft and exit"}
          cancelLabel="Keep editing"
          destructive={false}
          discardDestructive
          loading={formBusy}
          confirmDisabled={formBusy}
          loadingLabel={editingPackage?.status === "published" ? "Saving changes…" : "Saving draft…"}
          stopEscapePropagation
          stackedActions
          onDiscard={() => closePackageEditor(true)}
          contentClassName="z-[70] max-w-md"
          overlayClassName="z-[60] backdrop-blur-sm"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = discardOpener.current;
            (target?.isConnected ? target : packageOpener.current?.isConnected ? packageOpener.current : newPackageButton.current)?.focus();
          }}
          onConfirm={() => {
            if (saveBusy.current) return;
            setDiscardOpen(false);
            return packageEditor.current?.saveDraftAndExit();
          }}
        />
      </DialogContent>

      {packageEditorProgressEnabled ? <section aria-label="Saved package progress" className="grid gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="font-semibold">Saved progress</h2>
            <p className="text-xs text-muted-foreground">Private, unfinished package editor progress. Not available to customers.</p>
          </div>
          <Button type="button" variant="secondary" disabled={progressListBusy}
            onClick={() => void refreshSavedProgress()}>Refresh saved progress</Button>
        </div>
        {savedProgressError ? <p role="alert" className="text-sm text-destructive">{savedProgressError}</p> : null}
        {savedProgressList.length === 0 ? <p className="text-sm text-muted-foreground">No saved progress to resume.</p> : null}
        {savedProgressList.map((draft) => <div key={draft.editorDraftId}
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3">
          <div className="min-w-0">
            <p className="break-words text-sm font-medium">{draft.progress.name?.trim() || "Untitled catering package"}</p>
            <p className="text-xs text-muted-foreground">Step {draft.currentStep + 1} · Saved {new Date(draft.updatedAt).toLocaleString()}</p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" disabled={progressListBusy}
              onClick={() => void resumeSavedProgress(draft)}>Resume</Button>
            <Button type="button" variant="destructive" disabled={progressListBusy}
              onClick={() => void discardProgress(draft)}>Discard</Button>
          </div>
        </div>)}
      </section> : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3" aria-label="Package overview">
        {[
          {label: "Total packages", value: packages.length},
          {label: "Published", value: publishedCount},
          {label: "Drafts", value: draftCount},
          {label: "Archived", value: packages.filter((item) => item.status === "archived").length},
        ].map((stat) => (
          <section
            key={stat.label}
            aria-label={stat.label}
            className="flex min-h-16 min-w-0 items-center justify-between gap-3 rounded-[16px] border border-feasta-border-soft bg-white px-3.5 py-2.5 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:px-4"
          >
            <span className="min-w-0 text-xs font-semibold text-feasta-text-secondary sm:text-sm">
              {stat.label}
            </span>
            <strong className="text-xl font-extrabold tabular-nums text-primary-strong">
              {loading ? "..." : error ? "—" : stat.value}
            </strong>
          </section>
        ))}
      </div>

      {premiumPromo && (premiumPromo.atLimit || premiumPromo.nearLimit) ? (
        <ProviderPremiumPromoStrip promo={premiumPromo} compact />
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-destructive"
          />

          <div>
            <p className="font-medium text-foreground">
              Package action failed
            </p>

            <p className="mt-1 text-sm text-muted-foreground">
              {actionError}
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex flex-col gap-4 rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-3">
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 size-5 shrink-0 text-destructive"
            />

            <div>
              <p className="font-medium text-foreground">
                Packages unavailable
              </p>

              <p className="mt-1 text-sm text-muted-foreground">
                {error}
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            onClick={() => {
                void loadPackages();
            }}
            >
            <RefreshCw
              aria-hidden="true"
            />
            Try again
          </Button>
        </div>
      ) : null}

      <div
        role="search"
        aria-label="Filter packages"
        className="grid gap-2.5 rounded-[18px] border border-feasta-border-soft bg-white p-3.5 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:p-4"
      >
        <div className="grid items-end gap-3 sm:grid-cols-2 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">Search packages
            <SearchInput
              aria-label="Search packages"
              placeholder="Search packages..."
              value={search}
              onChange={(event) => {
                live.change(event.target.value);
                setSearch(event.target.value);
              }}
              onClear={search ? () => {
                live.change("");
                setSearch("");
              } : undefined}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  live.submit();
                }
              }}
            />
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">Event type
            <Select value={eventFilter} onChange={(event) => setEventFilter(event.target.value)}>
              <option value="">All event types</option>
              {eventTypes.map((event) => <option key={event} value={event}>{formatEventType(event)}</option>)}
            </Select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">Status
            <Select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
              <option value="">All statuses</option><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option>
            </Select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">Sort packages
            <Select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="newest">Newest</option><option value="oldest">Oldest</option><option value="price-low">Price low to high</option><option value="price-high">Price high to low</option><option value="name">Name A–Z</option>
            </Select>
          </label>
        </div>
        {filtersActive ? <div className="flex flex-wrap items-center gap-3 border-t border-feasta-divider pt-2.5 text-sm">
          <span className="min-w-0 break-words text-xs font-medium text-feasta-text-secondary sm:text-sm">{[search && "Search: " + search, eventFilter && "Event: " + formatEventType(eventFilter), statusFilter && "Status: " + formatEventType(statusFilter), sort !== "newest" && "Custom sort"].filter(Boolean).join(" · ")}</span>
          <Button variant="ghost" size="compact" onClick={clearFilters}>Clear filters</Button>
        </div> : null}
      </div>

      {loading ? (
        <ProviderPackageResultsSkeleton />
      ) : !error ? (
        <section aria-label="Provider package results">
          {filteredPackages.length ? <div className="grid min-w-0 auto-rows-fr grid-cols-1 items-stretch gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
            {visiblePackages.map((item) => <ProviderPackageCard key={item.id} item={item}
              providerApproved={providerApproved}
              customOccasionLabels={customOccasionsByPackage[item.id]}
              onRecovered={loadPackages}
              serviceCategoryLabel={packageCategoryOptions.find((category) => category.code === item.serviceCategoryCode)?.name}
              onEdit={(event) => { packageOpener.current = event.currentTarget; setResumeProgress(null); setEditingPackage(item); setCreateOpen(true); }}
              onPublish={() => { setActionError(null); setPublishPackage(item); }}
              onArchive={() => { setActionError(null); setArchivePackage(item); }}
              onUnarchive={() => { setActionError(null); setUnarchivePackage(item); }}
              onDelete={() => { setActionError(null); setDeletePackage(item); }} />)}
          </div> : <div className="grid justify-items-center gap-3 rounded-[22px] border border-dashed border-feasta-border-soft bg-white px-5 py-12 text-center shadow-[0_4px_16px_rgb(0_75_59/0.03)]">
            <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary-strong">
              <PackageOpen aria-hidden="true" className="size-6" />
            </span>
            <h2 className="text-lg font-extrabold tracking-[-0.02em] text-foreground">{packages.length ? "No packages match your filters." : "No packages yet"}</h2>
            {packages.length ? <Button variant="secondary" onClick={clearFilters}>Clear filters</Button> : <>
              <p className="max-w-md text-sm text-feasta-text-secondary">Create your first package so customers can discover and book your services.</p>
              <Button disabled={!providerApproved} onClick={(event) => { packageOpener.current = event.currentTarget; openNewPackage(); }}>Create package</Button>
            </>}
          </div>}
          {totalPackagePages > 1 ? (
            <nav
              aria-label="Package pagination"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-feasta-border-soft bg-white px-4 py-3 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:px-5"
            >
              <p className="text-xs font-medium text-feasta-text-secondary sm:text-sm" aria-live="polite">
                Showing {(currentPackagePage - 1) * packagePageSize + 1}–
                {Math.min(currentPackagePage * packagePageSize, filteredPackages.length)}
                {" "}of {filteredPackages.length} packages
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  disabled={currentPackagePage === 1}
                  onClick={() => setPageSelection({key: paginationKey, page: Math.max(1, currentPackagePage - 1)})}
                >
                  Previous
                </Button>
                <span className="text-xs font-bold text-foreground sm:text-sm">
                  Page {currentPackagePage} of {totalPackagePages}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  disabled={currentPackagePage === totalPackagePages}
                  onClick={() =>
                    setPageSelection({
                      key: paginationKey,
                      page: Math.min(totalPackagePages, currentPackagePage + 1),
                    })
                  }
                >
                  Next
                </Button>
              </div>
            </nav>
          ) : null}
        </section>
      ) : null}
      <ConfirmationDialog
        open={publishPackage !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPublishPackage(null);
          }
        }}
        title="Publish package?"
        description={
          publishPackage
            ? `"${publishPackage.name}" will become available as a published package.`
            : "This package will be published."
        }
        confirmLabel="Publish package"
        loadingLabel="Publishing"
        onConfirm={async () => {
          if (!publishPackage) {
            return;
          }

          try {
            setActionError(null);

            if (publishPackage.v2) await publishProviderPackage(publishPackage.id, publishPackage.v2);
            else await publishProviderPackage(publishPackage.id);

            setPublishPackage(null);

            await loadPackages();
          } catch (caught) {
            console.error(
              "[FEASTA publish package]",
              caught,
            );

            const message =
              caught instanceof Error ? caught.message : "";
            setActionError(
              /published packages|Upgrade to Premium|PROVIDER_SUBSCRIPTION_PACKAGE_LIMIT/iu.test(
                message,
              )
                ? `${message} Open Subscription to upgrade to Premium.`
                : "The package could not be published. Check its details and try again.",
            );
          }
        }}
      />

      <ConfirmationDialog
        open={archivePackage !== null}
        onOpenChange={(open) => {
          if (!open) {
            setArchivePackage(null);
          }
        }}
        title="Archive package?"
        description={
          archivePackage
            ? `"${archivePackage.name}" will be removed from customer discovery. Packages with active customer bookings cannot be archived.`
            : "This package will be archived."
        }
        confirmLabel="Archive package"
        loadingLabel="Archiving"
        destructive
        onConfirm={async () => {
          if (!archivePackage) {
            return;
          }

          try {
            setActionError(null);

            await archiveProviderPackage(
              archivePackage.id,
            );

            setArchivePackage(null);

            if (
              editingPackage?.id ===
              archivePackage.id
            ) {
              setEditingPackage(null);
            }

            await loadPackages();
          } catch (caught) {
            console.error(
              "[FEASTA archive package]",
              caught,
            );
            const message = caught instanceof Error ? caught.message : "";
            setActionError(
              /active customer bookings|cannot be archived/iu.test(message)
                ? "This package has active customer bookings and cannot be archived."
                : "The package could not be archived. Please try again.",
            );
            setArchivePackage(null);
          }
        }}
      />

      <ConfirmationDialog
        open={unarchivePackage !== null}
        onOpenChange={(open) => {
          if (!open) setUnarchivePackage(null);
        }}
        title="Unarchive package?"
        description={
          unarchivePackage
            ? `"${unarchivePackage.name}" will return as a private draft. Review it, then publish again when ready.`
            : "This package will return as a draft."
        }
        confirmLabel="Unarchive to draft"
        loadingLabel="Unarchiving"
        onConfirm={async () => {
          if (!unarchivePackage) return;
          try {
            setActionError(null);
            await unarchiveProviderPackage(unarchivePackage.id);
            setUnarchivePackage(null);
            await loadPackages();
          } catch (caught) {
            console.error("[FEASTA unarchive package]", caught);
            setActionError("The package could not be unarchived. Please try again.");
            setUnarchivePackage(null);
          }
        }}
      />

      <ConfirmationDialog
        open={deletePackage !== null}
        onOpenChange={(open) => {
          if (!open) setDeletePackage(null);
        }}
        title="Delete package?"
        description={
          deletePackage
            ? `"${deletePackage.name}" will be permanently removed from your package list. This cannot be undone.`
            : "This package will be deleted."
        }
        confirmLabel="Delete package"
        loadingLabel="Deleting"
        destructive
        onConfirm={async () => {
          if (!deletePackage) return;
          try {
            setActionError(null);
            await deleteArchivedProviderPackage(deletePackage.id);
            setDeletePackage(null);
            if (editingPackage?.id === deletePackage.id) setEditingPackage(null);
            await loadPackages();
          } catch (caught) {
            console.error("[FEASTA delete archived package]", caught);
            const message = caught instanceof Error ? caught.message : "";
            setActionError(
              /active customer bookings/iu.test(message)
                ? "This package still has active customer bookings and cannot be deleted."
                : "The package could not be deleted. Please try again.",
            );
            setDeletePackage(null);
          }
        }}
      />
    </div>
    </Dialog>
    </>
  );
}

function formatEventType(
  value: string,
): string {
  return value
    .replaceAll("_", " ")
    .replace(
      /\b\w/g,
      (character) =>
        character.toUpperCase(),
    );
}
