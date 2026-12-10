import {
  AdminReportsWorkspaceClient,
} from "@/components/admin/reports/admin-reports-workspace-client";
import {
  getAdminReportModule,
  getInitialAdminReportsModule,
} from "@/lib/admin/reports/admin-report-modules-service";
import {
  defaultAdminReportModuleRequest,
  parseAdminReportModuleTab,
} from "@/lib/admin/reports/admin-report-modules-types";

type AdminReportsPageProps = {
  searchParams?: Promise<{tab?: string | string[]}>;
};

export default async function AdminReportsPage({
  searchParams,
}: AdminReportsPageProps = {}) {
  const resolvedParams = searchParams ? await searchParams : undefined;
  const initialTab = parseAdminReportModuleTab(resolvedParams?.tab);
  const initialPayload =
    initialTab === "total_revenue"
      ? await getInitialAdminReportsModule()
      : await getAdminReportModule(defaultAdminReportModuleRequest(initialTab));

  return (
    <AdminReportsWorkspaceClient
      initialTab={initialTab}
      initialPayload={initialPayload}
    />
  );
}
