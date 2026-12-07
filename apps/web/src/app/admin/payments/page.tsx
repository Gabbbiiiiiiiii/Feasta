import {
  PaymentMonitoringClient,
  type AdminPaymentsWorkspaceTabId,
} from "@/components/admin/payments/payment-monitoring-client";
import {
  getAdminPaymentPage,
  getAdminProviderPayoutBoard,
} from "@/lib/admin/payments/admin-payment-service";
import {getAdminSubscriptionsBoard} from "@/lib/admin/subscriptions/admin-subscription-service";

import {requireRole} from "@/lib/auth/session";

type AdminPaymentsPageProps = {
  searchParams?: Promise<{tab?: string | string[]}>;
};

function parsePaymentsTab(
  raw: string | string[] | undefined,
): AdminPaymentsWorkspaceTabId {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === "payouts" || value === "subscriptions") {
    return value;
  }
  return "payments";
}

export default async function AdminPaymentsPage({
  searchParams,
}: AdminPaymentsPageProps = {}) {
  await requireRole(["admin"]);
  const resolvedParams = searchParams ? await searchParams : undefined;
  const initialTab = parsePaymentsTab(resolvedParams?.tab);

  const [
    initialPage,
    initialPayoutBoard,
    initialSubscriptionsBoard,
  ] = await Promise.all([
    getAdminPaymentPage({
      search: "",
      status: "all",
      paymentType: "all",
      date: "all",
      issue: "all",
      sortField: "createdAt",
      sortDirection: "descending",
      pageSize: 10,
      cursor: null,
    }),

    getAdminProviderPayoutBoard(),
    getAdminSubscriptionsBoard(),
  ]);

  return (
    <PaymentMonitoringClient
      initialPage={initialPage}
      initialPayoutBoard={initialPayoutBoard}
      initialSubscriptionsBoard={initialSubscriptionsBoard}
      initialTab={initialTab}
    />
  );
}
