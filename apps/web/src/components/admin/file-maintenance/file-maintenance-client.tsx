"use client";

import {useState} from "react";

import {
  AgreementTemplateManagement,
  BusinessDocumentManagement,
} from "@/components/admin/file-maintenance/document-catalog-management-client";
import {CancellationPolicyManagementClient} from "@/components/admin/file-maintenance/cancellation-policy-management-client";
import {ProviderSubscriptionManagementClient} from "@/components/admin/file-maintenance/provider-subscription-management-client";
import {ServiceCategoryManagementClient} from "@/components/admin/file-maintenance/service-category-management-client";
import {OccasionManagementClient} from "@/components/admin/file-maintenance/occasion-management-client";
import {PageHeading} from "@/components/layout/page-heading";
import {Button} from "@/components/ui/button";
import {
  DEFAULT_ADMIN_CANCELLATION_CUTOFF_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MAX_HOURS,
  DEFAULT_ADMIN_CANCELLATION_MIN_HOURS,
  defaultProviderSubscriptionCatalog,
  type AdminDefaultCancellationPolicyDto,
} from "@feasta/shared-types";
import type {
  AdminAgreementTemplate,
  AdminBusinessDocumentType,
  AgreementTypeRecord,
} from "@/lib/admin/file-maintenance/admin-document-catalog-types";
import type {AdminProviderSubscriptionCatalog} from "@/lib/admin/file-maintenance/admin-provider-subscription-types";
import type {AdminServiceCategory} from "@/lib/admin/file-maintenance/admin-service-category-types";

const SECTIONS = [
  {id: "service-categories", label: "Service categories"},
  {id: "agreements", label: "Agreements"},
  {id: "business-documents", label: "Business documents"},
  {id: "occasions", label: "Event Types / Occasions"},
  {id: "cancellation-policy", label: "Cancellation Policy"},
  {id: "subscriptions", label: "Subscriptions"},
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

type SectionId = (typeof SECTIONS)[number]["id"];

export function FileMaintenanceClient({
  initialCategories,
  initialAgreements,
  initialAgreementTypes = [],
  initialBusinessDocuments,
  initialCancellationPolicy = FALLBACK_CANCELLATION_POLICY,
  initialSubscriptionCatalog = defaultProviderSubscriptionCatalog(),
}: {
  initialCategories: AdminServiceCategory[];
  initialAgreements: AdminAgreementTemplate[];
  initialAgreementTypes?: AgreementTypeRecord[];
  initialBusinessDocuments: AdminBusinessDocumentType[];
  initialCancellationPolicy?: AdminDefaultCancellationPolicyDto;
  initialSubscriptionCatalog?: AdminProviderSubscriptionCatalog;
}) {
  const [section, setSection] =
  useState<SectionId>("service-categories");

  const [categories, setCategories] =
    useState(initialCategories);
  const [occasionDirty, setOccasionDirty] = useState(false);

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Administration"
        title="File Maintenance"
        description="Manage service categories, occasions, agreements, business documents, cancellation policy, and provider subscriptions."
      />
      <div
        className="flex min-w-0 gap-2 overflow-x-auto pb-1"
        role="tablist"
        aria-label="File Maintenance sections"
      >
        {SECTIONS.map((item) => {
          const selected = section === item.id;
          return (
            <Button
              key={item.id}
              type="button"
              role="tab"
              id={`file-maintenance-tab-${item.id}`}
              aria-selected={selected}
              aria-controls={`file-maintenance-panel-${item.id}`}
              variant={selected ? "primary" : "secondary"}
              size="compact"
              className="shrink-0"
              onClick={() => {
                if (item.id === section || !occasionDirty || window.confirm("Discard unsaved occasion changes?")) {
                  setSection(item.id);
                }
              }}
            >
              {item.label}
            </Button>
          );
        })}
      </div>
      <div
        role="tabpanel"
        id={`file-maintenance-panel-${section}`}
        aria-labelledby={`file-maintenance-tab-${section}`}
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
          />
        ) : null}
        {section === "business-documents" ? (
          <BusinessDocumentManagement
            initialDocuments={initialBusinessDocuments}
            serviceCategories={categories}
          />
        ) : null}
        {section === "occasions" ? <OccasionManagementClient categories={categories} onDirtyChange={setOccasionDirty} /> : null}
        {section === "cancellation-policy" ? (
          <CancellationPolicyManagementClient initialPolicy={initialCancellationPolicy} />
        ) : null}
        {section === "subscriptions" ? (
          <ProviderSubscriptionManagementClient initialCatalog={initialSubscriptionCatalog} />
        ) : null}
      </div>
    </div>
  );
}
