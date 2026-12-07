import {
  FileMaintenanceClient,
  type FileMaintenanceSectionId,
} from "@/components/admin/file-maintenance/file-maintenance-client";
import {
  ensureDocumentCatalog,
  getAdminAgreementTemplates,
  getAdminAgreementTypes,
  getAdminBusinessDocumentTypes,
} from "@/lib/documents/document-catalog-service";
import {getAdminDefaultCancellationPolicy} from "@/lib/admin/file-maintenance/admin-cancellation-policy-service";
import {getAdminProviderSubscriptionCatalog} from "@/lib/admin/file-maintenance/admin-provider-subscription-service";
import {getAdminServiceCategories} from "@/lib/admin/file-maintenance/admin-service-category-service";
import {requireAdmin} from "@/lib/auth/session";

type AdminFileMaintenancePageProps = {
  searchParams?: Promise<{tab?: string | string[]}>;
};

function parseFileMaintenanceTab(
  raw: string | string[] | undefined,
): FileMaintenanceSectionId {
  const value = Array.isArray(raw) ? raw[0] : raw;
  switch (value) {
    case "agreements":
    case "business-documents":
    case "occasions":
    case "cancellation-policy":
    case "subscriptions":
      return value;
    default:
      return "service-categories";
  }
}

export default async function AdminFileMaintenancePage({
  searchParams,
}: AdminFileMaintenancePageProps = {}) {
  await requireAdmin();
  await ensureDocumentCatalog();
  const resolvedParams = searchParams ? await searchParams : undefined;
  const initialTab = parseFileMaintenanceTab(resolvedParams?.tab);
  const [
    categories,
    agreements,
    agreementTypes,
    businessDocuments,
    cancellationPolicy,
    subscriptionCatalog,
  ] = await Promise.all([
    getAdminServiceCategories(),
    getAdminAgreementTemplates(),
    getAdminAgreementTypes(),
    getAdminBusinessDocumentTypes(),
    getAdminDefaultCancellationPolicy(),
    getAdminProviderSubscriptionCatalog(),
  ]);

  return (
    <FileMaintenanceClient
      initialCategories={categories}
      initialAgreements={agreements}
      initialAgreementTypes={agreementTypes}
      initialBusinessDocuments={businessDocuments}
      initialCancellationPolicy={cancellationPolicy}
      initialSubscriptionCatalog={subscriptionCatalog}
      initialTab={initialTab}
    />
  );
}
