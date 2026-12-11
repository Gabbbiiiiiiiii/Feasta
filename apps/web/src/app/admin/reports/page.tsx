import {
  AdminReportsWorkspaceClient,
} from "@/components/admin/reports/admin-reports-workspace-client";
import {
  listAdminReportArchives,
} from "@/lib/admin/reports/admin-report-archive-service";
import {
  getAdminReportModule,
  getInitialAdminReportsModule,
} from "@/lib/admin/reports/admin-report-modules-service";
import {
  defaultAdminReportModuleRequest,
  parseAdminReportsWorkspaceTab,
} from "@/lib/admin/reports/admin-report-modules-types";
import {
  getAdminReportRetentionPolicy,
} from "@/lib/admin/settings/admin-report-retention-policy-service";

type AdminReportsPageProps = {
  searchParams?: Promise<{tab?: string | string[]}>;
};

export default async function AdminReportsPage({
  searchParams,
}: AdminReportsPageProps) {
  const resolvedParams = searchParams ? await searchParams : undefined;
  const initialTab = parseAdminReportsWorkspaceTab(resolvedParams?.tab);

  if (initialTab === "archives") {
    const initialArchives = await listAdminReportArchives();
    return (
      <AdminReportsWorkspaceClient
        initialTab="archives"
        initialArchives={initialArchives}
        initialDefaultRetentionYears={initialArchives.defaultRetentionYears}
      />
    );
  }

  const [initialPayload, retentionPolicy] = await Promise.all([
    initialTab === "total_revenue"
      ? getInitialAdminReportsModule()
      : getAdminReportModule(defaultAdminReportModuleRequest(initialTab)),
    getAdminReportRetentionPolicy(),
  ]);

  return (
    <AdminReportsWorkspaceClient
      initialTab={initialTab}
      initialPayload={initialPayload}
      initialDefaultRetentionYears={retentionPolicy.defaultRetentionYears}
    />
  );
}
