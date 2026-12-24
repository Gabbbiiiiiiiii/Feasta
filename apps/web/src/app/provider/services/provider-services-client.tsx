"use client";

import type {
  ServiceCategoryCode,
} from "@feasta/shared-types";

import type {
  ServiceCategoryOption,
} from "@/lib/service-categories/service-category-service";
import {
  AlertCircle,
  PackageOpen,
  Plus,
  RefreshCw,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import Link from "next/link";
import {SearchInput} from "@/components/forms/search-input";
import {
  PageHeading,
} from "@/components/layout/page-heading";
import {
  ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";
import {
  Button,
} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {Select} from "@/components/ui/select";
import {
  archiveProviderService,
  deleteProviderService,
  listProviderServices,
  publishProviderService,
  unarchiveProviderService,
  type ProviderService,
} from "@/lib/provider/provider-service-client";
import {serviceGuestLimitsError} from "@/lib/provider/provider-offer-policy";
import {useLiveSearch} from "@/lib/search/use-live-search";

import {ProviderPackageResultsSkeleton} from "../packages/provider-package-results-skeleton";
import {ProviderServiceCard} from "./provider-service-card";
import {
  ProviderServiceForm,
} from "./provider-service-form";

type ProviderServicesClientProps = {
  isFreelancer?: boolean;
  providerApproved?: boolean;
  providerId: string;
  serviceCategories:
  readonly ServiceCategoryCode[];
  serviceCategoryOptions:
    readonly ServiceCategoryOption[];
};

export function ProviderServicesClient({
  isFreelancer,
  providerApproved = true,
  providerId,
  serviceCategories,
  serviceCategoryOptions,
}: ProviderServicesClientProps) {
  const createsMediaPackages = isFreelancer && serviceCategories.length > 0 &&
    serviceCategories.every((category) => category === "photographer" || category === "videographer");
  const [
    services,
    setServices,
  ] = useState<ProviderService[]>([]);

  const serviceCategoryNames =
    useMemo(
      () =>
        new Map(
          serviceCategoryOptions.map(
            (category) => [
              category.code,
              category.name,
            ] as const,
          ),
        ),
      [serviceCategoryOptions],
    );

  const serviceCategoryName =
    useCallback(
      (category: ServiceCategoryCode) =>
        serviceCategoryNames.get(category) ??
        category
          .replaceAll("_", " ")
          .replace(
            /\b\w/gu,
            (character) =>
              character.toUpperCase(),
          ),
      [serviceCategoryNames],
    );

  const [
    loading,
    setLoading,
  ] = useState(true);

  const [
    error,
    setError,
  ] = useState<string | null>(null);

  const [
    actionError,
    setActionError,
  ] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const live = useLiveSearch(search, setAppliedSearch);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sort, setSort] = useState("newest");
  const filtersActive = Boolean(
    search || categoryFilter || statusFilter || sort !== "newest",
  );

  function clearFilters() {
    live.change("");
    setSearch("");
    setAppliedSearch("");
    setCategoryFilter("");
    setStatusFilter("");
    setSort("newest");
  }

  const [
    createOpen,
    setCreateOpen,
  ] = useState(false);

  const [creating, setCreating] = useState(false);
  const [draftExitOpen, setDraftExitOpen] = useState(false);

  function closeCreateEditor() {
    setDraftExitOpen(false);
    setCreateOpen(false);
  }

  function requestCreateExit() {
    if (creating) return;
    if (createsMediaPackages) setDraftExitOpen(true);
    else closeCreateEditor();
  }

  const [
    editingService,
    setEditingService,
  ] = useState<ProviderService | null>(
    null,
  );

  const [
    publishService,
    setPublishService,
  ] = useState<ProviderService | null>(
    null,
  );

  const [
    archiveService,
    setArchiveService,
  ] = useState<ProviderService | null>(
    null,
  );

  const [
    unarchiveService,
    setUnarchiveService,
  ] = useState<ProviderService | null>(
    null,
  );

  const [
    deleteService,
    setDeleteService,
  ] = useState<ProviderService | null>(
    null,
  );

  const requestId = useRef(0);
  const loadServices = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listProviderServices(providerId);
      if (current === requestId.current) setServices(result);
    } catch {
      if (current === requestId.current) setError("We couldn't load your event services. Please try again.");
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [providerId]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) return loadServices(); });
    return () => { active = false; requestId.current += 1; };
  }, [loadServices]);

  const categoriesPresent = useMemo(
    () => [...new Set(services.map((service) => service.category))].sort(),
    [services],
  );

  const filteredServices = useMemo(() => {
    const term = appliedSearch.trim().toLowerCase();
    const result = services.filter((service) => {
      if (categoryFilter && service.category !== categoryFilter) return false;
      if (statusFilter && service.status !== statusFilter) return false;
      if (!term) return true;
      return (
        service.name.toLowerCase().includes(term) ||
        service.description.toLowerCase().includes(term) ||
        serviceCategoryName(service.category).toLowerCase().includes(term) ||
        formatPricingType(service.pricingType).toLowerCase().includes(term)
      );
    });
    if (sort === "oldest") result.reverse();
    if (sort === "price-low") result.sort((a, b) => (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY));
    if (sort === "price-high") result.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    if (sort === "name") result.sort((a, b) => a.name.localeCompare(b.name));
    return result;
  }, [appliedSearch, categoryFilter, serviceCategoryName, services, sort, statusFilter]);

  const servicePageSize = 8;
  const paginationKey = JSON.stringify([
    appliedSearch,
    categoryFilter,
    statusFilter,
    sort,
    services.length,
  ]);
  const [pageSelection, setPageSelection] = useState({key: "", page: 1});
  const totalServicePages = Math.max(1, Math.ceil(filteredServices.length / servicePageSize));
  const currentServicePage = pageSelection.key === paginationKey
    ? Math.min(pageSelection.page, totalServicePages)
    : 1;
  const visibleServices = filteredServices.slice(
    (currentServicePage - 1) * servicePageSize,
    currentServicePage * servicePageSize,
  );

  const publishedCount = useMemo(
    () => services.filter((service) => service.status === "published").length,
    [services],
  );

  const draftCount = useMemo(
    () => services.filter((service) => service.status === "draft").length,
    [services],
  );

  const archivedCount = useMemo(
    () => services.filter((service) => service.status === "archived").length,
    [services],
  );

  return (
    <Dialog
      open={createOpen}
      onOpenChange={(open) => {
        if (open) setCreateOpen(true);
        else requestCreateExit();
      }}
    >
    <div className="grid gap-4">
      <PageHeading
        eyebrow="Provider management"
        title="Event Services"
        description="Create and manage the event services customers can discover and book through FEASTA."
        actions={
          <DialogTrigger asChild>
            <Button
              type="button"
              disabled={
                loading ||
                serviceCategories.length === 0
              }
              onClick={() => {
                setEditingService(null);
                setCreateOpen(true);
              }}
            >
              <Plus aria-hidden="true" />
              {createsMediaPackages ? "New package" : "New service"}
            </Button>
          </DialogTrigger>
        }
      />

      {serviceCategories.length === 0 ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-border bg-card p-4"
        >
          <AlertCircle
            aria-hidden="true"
            className="mt-0.5 size-5 shrink-0 text-muted-foreground"
          />

          <div>
            <p className="font-medium text-foreground">
              No service categories available
            </p>

            <p className="mt-1 text-sm text-muted-foreground">
              Your provider profile does not have an event
              service category available for creating services.
            </p>
          </div>
        </div>
      ) : null}

      <DialogContent
        onInteractOutside={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault();
          if (createsMediaPackages) requestCreateExit();
        }}
        className="flex max-h-[90dvh] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-5 pr-16">
            <DialogTitle>
              {createsMediaPackages ? "Create package" : "Create event service"}
            </DialogTitle>

            <DialogDescription>
              {createsMediaPackages ? "Add the price, inclusions, and delivery details for your package." : "Add the details customers need to understand your service."}
            </DialogDescription>
          </DialogHeader>

          <ProviderServiceForm existingServices={services}
            isFreelancer={isFreelancer}
            inDialog
            onSubmittingChange={setCreating}
            serviceCategories={
              serviceCategories
            }
            serviceCategoryOptions={
              serviceCategoryOptions
            }
            draftKey={createsMediaPackages ? `feasta:media-package-progress:v1:${providerId}` : undefined}
            draftExitOpen={draftExitOpen}
            onDraftExitOpenChange={setDraftExitOpen}
            onCancel={requestCreateExit}
            onDraftExit={closeCreateEditor}
            onSaved={async () => {
              closeCreateEditor();
              await loadServices();
            }}
          />
      </DialogContent>

      {editingService ? (
        <div className="rounded-[18px] border border-feasta-border-soft bg-white p-6 shadow-[0_4px_16px_rgb(0_75_59/0.04)]">
          <div className="mb-6">
            <h2 className="text-lg font-semibold">
              {createsMediaPackages ? "Edit package" : "Edit event service"}
            </h2>

            <p className="mt-1 text-sm text-muted-foreground">
              {createsMediaPackages
                ? "Update your draft package details and save your changes."
                : "Update the service details and save your changes."}
            </p>
          </div>

          <ProviderServiceForm existingServices={services}
            isFreelancer={isFreelancer}
            key={editingService.id}
            serviceCategories={
              serviceCategories
            }
            serviceCategoryOptions={
              serviceCategoryOptions
            }
            initialService={
              editingService
            }
            onCancel={() =>
              setEditingService(null)
            }
            onSaved={async () => {
              setEditingService(null);
              await loadServices();
            }}
          />
        </div>
      ) : null}

      {!providerApproved ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning-subtle px-4 py-3 text-sm text-warning-foreground"
        >
          <p className="font-medium">
            You can prepare draft services now, but publishing is locked until your provider account is approved.
          </p>
          <Link
            href="/provider/status"
            className="font-bold underline underline-offset-4"
          >
            View verification status
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3" aria-label="Event service overview">
        {[
          {label: createsMediaPackages ? "Total packages" : "Total services", value: services.length},
          {label: "Published", value: publishedCount},
          {label: "Drafts", value: draftCount},
          {label: "Archived", value: archivedCount},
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

      {actionError && !publishService ? (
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
              {createsMediaPackages ? "Package action failed" : "Service action failed"}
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
                Event services unavailable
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
              void loadServices();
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
        aria-label="Filter event services"
        className="grid gap-2.5 rounded-[18px] border border-feasta-border-soft bg-white p-3.5 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:p-4"
      >
        <div
          className={
            categoriesPresent.length > 1
              ? "grid items-end gap-3 sm:grid-cols-2 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]"
              : "grid items-end gap-3 sm:grid-cols-2 md:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]"
          }
        >
          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">
            {createsMediaPackages ? "Search packages" : "Search event services"}
            <SearchInput
              aria-label={createsMediaPackages ? "Search packages" : "Search event services"}
              placeholder={createsMediaPackages ? "Search packages..." : "Search your event services..."}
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

          {categoriesPresent.length > 1 ? (
            <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">
              Category
              <Select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
              >
                <option value="">All categories</option>
                {categoriesPresent.map((category) => (
                  <option key={category} value={category}>
                    {serviceCategoryName(category)}
                  </option>
                ))}
              </Select>
            </label>
          ) : null}

          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">
            Status
            <Select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="archived">Archived</option>
            </Select>
          </label>

          <label className="grid min-w-0 gap-1 text-xs font-bold text-foreground sm:text-sm">
            {createsMediaPackages ? "Sort packages" : "Sort services"}
            <Select
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              <option value="newest">Newest</option>
              <option value="oldest">Oldest</option>
              <option value="price-low">Price low to high</option>
              <option value="price-high">Price high to low</option>
              <option value="name">Name A–Z</option>
            </Select>
          </label>
        </div>

        {filtersActive ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-feasta-divider pt-2.5 text-sm">
            <span className="min-w-0 break-words text-xs font-medium text-feasta-text-secondary sm:text-sm">
              {[
                search && `Search: ${search}`,
                categoryFilter && `Category: ${serviceCategoryName(categoryFilter as ServiceCategoryCode)}`,
                statusFilter && `Status: ${statusFilter.charAt(0).toUpperCase()}${statusFilter.slice(1)}`,
                sort !== "newest" && "Custom sort",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <Button variant="ghost" size="compact" onClick={clearFilters}>
              Clear filters
            </Button>
          </div>
        ) : null}
      </div>

      {loading ? (
        <ProviderPackageResultsSkeleton label="Loading event services" />
      ) : error ? null : filteredServices.length ? (
        <section aria-label="Provider event service results">
          <div className="grid min-w-0 auto-rows-fr grid-cols-1 items-stretch gap-2.5 sm:grid-cols-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4">
            {visibleServices.map((service) => {
              const category = serviceCategoryName(service.category);
              const needsGuestLimits = serviceGuestLimitsError(
                service.pricingType,
                service.minimumGuests,
                service.maximumGuests,
              ) !== null;
              return (
                <ProviderServiceCard
                  key={service.id}
                  service={service}
                  providerApproved={providerApproved}
                  categoryLabel={category}
                  createsMediaPackages={createsMediaPackages}
                  needsGuestLimits={needsGuestLimits}
                  onEdit={() => {
                    setActionError(null);
                    setCreateOpen(false);
                    setEditingService(service);
                  }}
                  onPublish={() => {
                    setActionError(null);
                    setPublishService(service);
                  }}
                  onArchive={() => {
                    setActionError(null);
                    setArchiveService(service);
                  }}
                  onUnarchive={() => {
                    setActionError(null);
                    setUnarchiveService(service);
                  }}
                  onDelete={() => {
                    setActionError(null);
                    setDeleteService(service);
                  }}
                />
              );
            })}
          </div>

          {totalServicePages > 1 ? (
            <nav
              aria-label="Event service pagination"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-feasta-border-soft bg-white px-4 py-3 shadow-[0_4px_16px_rgb(0_75_59/0.03)] sm:px-5"
            >
              <p className="text-xs font-medium text-feasta-text-secondary sm:text-sm" aria-live="polite">
                Showing {(currentServicePage - 1) * servicePageSize + 1}–
                {Math.min(currentServicePage * servicePageSize, filteredServices.length)}
                {" "}of {filteredServices.length}{" "}
                {createsMediaPackages ? "packages" : "services"}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  disabled={currentServicePage === 1}
                  onClick={() =>
                    setPageSelection({
                      key: paginationKey,
                      page: Math.max(1, currentServicePage - 1),
                    })
                  }
                >
                  Previous
                </Button>
                <span className="text-xs font-bold text-foreground sm:text-sm">
                  Page {currentServicePage} of {totalServicePages}
                </span>
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  disabled={currentServicePage === totalServicePages}
                  onClick={() =>
                    setPageSelection({
                      key: paginationKey,
                      page: Math.min(totalServicePages, currentServicePage + 1),
                    })
                  }
                >
                  Next
                </Button>
              </div>
            </nav>
          ) : null}
        </section>
      ) : (
        <div className="grid justify-items-center gap-3 rounded-[22px] border border-dashed border-feasta-border-soft bg-white px-5 py-12 text-center shadow-[0_4px_16px_rgb(0_75_59/0.03)]">
          <span className="grid size-12 place-items-center rounded-2xl bg-secondary text-primary-strong">
            <PackageOpen aria-hidden="true" className="size-6" />
          </span>
          <h2 className="text-lg font-extrabold tracking-[-0.02em] text-foreground">
            {services.length ? "No matching event services" : "No event services yet"}
          </h2>
          {services.length ? (
            <>
              <p className="max-w-md text-sm text-feasta-text-secondary">
                Try a different search or clear your filters.
              </p>
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            </>
          ) : (
            <>
              <p className="max-w-md text-sm text-feasta-text-secondary">
                Create your first event service to start building your provider catalog.
              </p>
              {serviceCategories.length > 0 ? (
                <Button
                  type="button"
                  onClick={() => {
                    setEditingService(null);
                    setCreateOpen(true);
                  }}
                >
                  {createsMediaPackages ? "Create package" : "Create service"}
                </Button>
              ) : null}
            </>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={publishService !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPublishService(null);
          }
        }}
        title={createsMediaPackages ? "Publish package?" : "Publish event service?"}
        description={
          publishService
            ? `"${publishService.name}" will become available as a published ${createsMediaPackages ? "package" : "event service"}.`
            : createsMediaPackages
              ? "This package will be published."
              : "This event service will be published."
        }
        confirmLabel={createsMediaPackages ? "Publish package" : "Publish service"}
        loadingLabel="Publishing"
        onConfirm={async () => {
          if (!publishService) {
            return;
          }

          try {
            setActionError(null);

            await publishProviderService(
              publishService.id,
            );

            setPublishService(null);

            await loadServices();
          } catch (caught) {
            console.error(
              "[FEASTA publish service]",
              caught,
            );

            const code = caught instanceof Error && "code" in caught ? caught.code : null;
            const actionable = code === "functions/failed-precondition" ||
              code === "functions/invalid-argument" || code === "functions/already-exists" ||
              code === "functions/permission-denied" || code === "functions/not-found";
            setActionError(actionable && caught instanceof Error && caught.message.trim()
              ? caught.message
              : "Publishing failed. Try again in a moment.");
          }
        }}
      >
        {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
      </ConfirmationDialog>

      <ConfirmationDialog
        open={archiveService !== null}
        onOpenChange={(open) => {
          if (!open) {
            setArchiveService(null);
          }
        }}
        title={createsMediaPackages ? "Archive package?" : "Archive event service?"}
        description={
          archiveService
            ? `"${archiveService.name}" will be removed from customer discovery. ${createsMediaPackages ? "Packages" : "Event services"} with active customer bookings cannot be archived.`
            : createsMediaPackages
              ? "This package will be archived."
              : "This event service will be archived."
        }
        confirmLabel={createsMediaPackages ? "Archive package" : "Archive service"}
        loadingLabel="Archiving"
        destructive
        onConfirm={async () => {
          if (!archiveService) {
            return;
          }

          try {
            setActionError(null);

            await archiveProviderService(
              archiveService.id,
            );

            setArchiveService(null);

            if (
              editingService?.id ===
              archiveService.id
            ) {
              setEditingService(null);
            }

            await loadServices();
          } catch (caught) {
            console.error(
              "[FEASTA archive service]",
              caught,
            );
            const message = caught instanceof Error ? caught.message : "";
            setActionError(
              /active customer bookings|cannot be archived/iu.test(message)
                ? createsMediaPackages
                  ? "This package has active customer bookings and cannot be archived."
                  : "This event service has active customer bookings and cannot be archived."
                : createsMediaPackages
                  ? "The package could not be archived. Please try again."
                  : "The service could not be archived. Please try again.",
            );
            setArchiveService(null);
          }
        }}
      />

      <ConfirmationDialog
        open={unarchiveService !== null}
        onOpenChange={(open) => {
          if (!open) {
            setUnarchiveService(null);
          }
        }}
        title={createsMediaPackages ? "Unarchive package?" : "Unarchive event service?"}
        description={
          unarchiveService
            ? `"${unarchiveService.name}" will return as a private draft. Review it, then publish again when ready.`
            : createsMediaPackages
              ? "This package will return as a draft."
              : "This event service will return as a draft."
        }
        confirmLabel="Unarchive to draft"
        loadingLabel="Unarchiving"
        onConfirm={async () => {
          if (!unarchiveService) {
            return;
          }

          try {
            setActionError(null);

            await unarchiveProviderService(
              unarchiveService.id,
            );

            setUnarchiveService(null);

            await loadServices();
          } catch (caught) {
            console.error(
              "[FEASTA unarchive service]",
              caught,
            );

            setActionError(
              createsMediaPackages
                ? "The package could not be unarchived. Please try again."
                : "The service could not be unarchived. Please try again.",
            );
            setUnarchiveService(null);
          }
        }}
      />

      <ConfirmationDialog
        open={deleteService !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteService(null);
          }
        }}
        title={createsMediaPackages ? "Delete package?" : "Delete event service?"}
        description={
          deleteService
            ? `"${deleteService.name}" will be permanently removed from your ${createsMediaPackages ? "package" : "event service"} list. This cannot be undone.`
            : createsMediaPackages
              ? "This package will be deleted."
              : "This event service will be deleted."
        }
        confirmLabel={createsMediaPackages ? "Delete package" : "Delete service"}
        loadingLabel="Deleting"
        destructive
        onConfirm={async () => {
          if (!deleteService) {
            return;
          }

          try {
            setActionError(null);

            await deleteProviderService(
              deleteService.id,
            );

            setDeleteService(null);

            if (
              editingService?.id ===
              deleteService.id
            ) {
              setEditingService(null);
            }

            await loadServices();
          } catch (caught) {
            console.error(
              "[FEASTA delete service]",
              caught,
            );
            const message = caught instanceof Error ? caught.message : "";
            setActionError(
              /active customer bookings/iu.test(message)
                ? createsMediaPackages
                  ? "This package still has active customer bookings and cannot be deleted."
                  : "This event service still has active customer bookings and cannot be deleted."
                : createsMediaPackages
                  ? "The package could not be deleted. Please try again."
                  : "The service could not be deleted. Please try again.",
            );
            setDeleteService(null);
          }
        }}
      />
    </div>
    </Dialog>
  );
}

function formatPricingType(
  value: ProviderService["pricingType"],
): string {
  switch (value) {
    case "fixed":
      return "Fixed price";

    case "per_guest":
      return "Per guest";

    case "per_hour":
      return "Per hour";

    case "per_unit":
      return "Per unit";

    case "custom_quote":
      return "Custom quote";
  }
}
