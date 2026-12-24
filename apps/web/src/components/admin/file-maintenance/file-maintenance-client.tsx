"use client";

import {
  CalendarClock,
  CalendarDays,
  Crown,
  FileCheck2,
  FileText,
  Layers,
} from "lucide-react";
import {useRef, useState, type KeyboardEvent} from "react";

import {
  AgreementTemplateManagement,
  BusinessDocumentManagement,
} from "@/components/admin/file-maintenance/document-catalog-management-client";
import {CancellationPolicyManagementClient} from "@/components/admin/file-maintenance/cancellation-policy-management-client";
import {ProviderSubscriptionManagementClient} from "@/components/admin/file-maintenance/provider-subscription-management-client";
import {ServiceCategoryManagementClient} from "@/components/admin/file-maintenance/service-category-management-client";
import {OccasionManagementClient} from "@/components/admin/file-maintenance/occasion-management-client";
import {PageHeading} from "@/components/layout/page-heading";
import {
  DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
  defaultProviderSubscriptionCatalog,
  type AdminCancellationPolicyVersionDto,
  type AdminDefaultCancellationPolicyDto,
} from "@feasta/shared-types";
import type {
  AdminAgreementTemplate,
  AdminBusinessDocumentType,
  AgreementTypeRecord,
} from "@/lib/admin/file-maintenance/admin-document-catalog-types";
import type {
  AdminProviderSubscriptionCatalog,
  AdminSubscriptionPlanUsage,
} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";
import type {AdminServiceCategory} from "@/lib/admin/file-maintenance/admin-service-category-types";
import {cn} from "@/lib/utils";

const SECTIONS = [
  {id: "service-categories", label: "Service categories", Icon: Layers},
  {id: "agreements", label: "Agreements", Icon: FileText},
  {id: "business-documents", label: "Business documents", Icon: FileCheck2},
  {id: "occasions", label: "Event Types / Occasions", Icon: CalendarDays},
  {id: "cancellation-policy", label: "Cancellation Policy", Icon: CalendarClock},
  {id: "subscriptions", label: "Subscriptions", Icon: Crown},
] as const;

const FALLBACK_CANCELLATION_POLICY: AdminDefaultCancellationPolicyDto = {
  policyVersion: 1,
  defaultCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
  minCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
  maxCutoffHoursBeforeEvent: DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
  guidanceNote: null,
  updatedAt: null,
  isSeededFallback: true,
};

export type FileMaintenanceSectionId = (typeof SECTIONS)[number]["id"];

export function FileMaintenanceClient({
  initialCategories,
  initialAgreements,
  initialAgreementTypes = [],
  initialBusinessDocuments,
  initialCancellationPolicy = FALLBACK_CANCELLATION_POLICY,
  initialCancellationPolicyHistory = [],
  initialSubscriptionCatalog = defaultProviderSubscriptionCatalog(),
  initialSubscriptionPlanUsage = {},
  initialTab = "service-categories",
}: {
  initialCategories: AdminServiceCategory[];
  initialAgreements: AdminAgreementTemplate[];
  initialAgreementTypes?: AgreementTypeRecord[];
  initialBusinessDocuments: AdminBusinessDocumentType[];
  initialCancellationPolicy?: AdminDefaultCancellationPolicyDto;
  initialCancellationPolicyHistory?: AdminCancellationPolicyVersionDto[];
  initialSubscriptionCatalog?: AdminProviderSubscriptionCatalog;
  initialSubscriptionPlanUsage?: Record<string, AdminSubscriptionPlanUsage>;
  initialTab?: FileMaintenanceSectionId;
}) {
  const [section, setSection] = useState<FileMaintenanceSectionId>(initialTab);
  const [categories, setCategories] = useState(initialCategories);
  const [occasionDirty, setOccasionDirty] = useState(false);

  const tabRefs = useRef<
    Record<FileMaintenanceSectionId, HTMLButtonElement | null>
  >({
    "service-categories": null,
    agreements: null,
    "business-documents": null,
    occasions: null,
    "cancellation-policy": null,
    subscriptions: null,
  });

  const selectSection = (nextSection: FileMaintenanceSectionId): boolean => {
    if (nextSection === section) {
      return true;
    }

    if (occasionDirty && !window.confirm("Discard unsaved occasion changes?")) {
      return false;
    }

    if (section === "occasions") {
      setOccasionDirty(false);
    }
    setSection(nextSection);
    return true;
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) => {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % SECTIONS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + SECTIONS.length) % SECTIONS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = SECTIONS.length - 1;
    }

    if (nextIndex === null) {
      return;
    }

    event.preventDefault();
    const nextTab = SECTIONS[nextIndex];
    if (selectSection(nextTab.id)) {
      tabRefs.current[nextTab.id]?.focus();
    }
  };

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Administration"
        title="File Maintenance"
        description="Manage service categories, occasions, agreements, business documents, cancellation policy, and provider subscriptions."
      />

      <section
        className="min-w-0 overflow-hidden rounded-card border border-border bg-card shadow-card"
        aria-label="File Maintenance workspace"
      >
        <div
          className="flex min-w-0 items-end gap-5 overflow-x-auto border-b border-border px-4 sm:px-5"
          role="tablist"
          aria-label="File Maintenance sections"
        >
          {SECTIONS.map((item, index) => {
            const selected = section === item.id;
            const TabIcon = item.Icon;

            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[item.id] = node;
                }}
                type="button"
                role="tab"
                id={`file-maintenance-tab-${item.id}`}
                aria-selected={selected}
                aria-controls={`file-maintenance-panel-${item.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectSection(item.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  "relative inline-flex min-h-12 shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap px-1 py-3 text-sm font-bold transition-colors duration-fast focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 motion-reduce:transition-none",
                  selected
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <TabIcon aria-hidden="true" className="size-4 shrink-0" />
                <span>{item.label}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute bottom-0 left-1/2 h-0.5 w-10 -translate-x-1/2 rounded-t-full transition-colors duration-fast motion-reduce:transition-none",
                    selected ? "bg-primary" : "bg-transparent",
                  )}
                />
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`file-maintenance-panel-${section}`}
          aria-labelledby={`file-maintenance-tab-${section}`}
          className="grid min-w-0 gap-5 p-4 sm:p-5"
        >
          {section === "service-categories" ? (
            <ServiceCategoryManagementClient
              categories={categories}
              setCategories={setCategories}
              embedded
            />
          ) : null}
          {section === "agreements" ? (
            <AgreementTemplateManagement
              initialAgreements={initialAgreements}
              agreementTypes={initialAgreementTypes}
              embedded
            />
          ) : null}
          {section === "business-documents" ? (
            <BusinessDocumentManagement
              initialDocuments={initialBusinessDocuments}
              serviceCategories={categories}
              embedded
            />
          ) : null}
          {section === "occasions" ? (
            <OccasionManagementClient
              categories={categories}
              onDirtyChange={setOccasionDirty}
            />
          ) : null}
          {section === "cancellation-policy" ? (
            <CancellationPolicyManagementClient
              initialPolicy={initialCancellationPolicy}
              initialHistory={initialCancellationPolicyHistory}
              embedded
            />
          ) : null}
          {section === "subscriptions" ? (
            <ProviderSubscriptionManagementClient
              initialCatalog={initialSubscriptionCatalog}
              initialPlanUsageById={initialSubscriptionPlanUsage}
              embedded
            />
          ) : null}
        </div>
      </section>
    </div>
  );
}
