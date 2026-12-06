import {PAYMENT_STATUSES} from "@feasta/shared-types";
import {redirect} from "next/navigation";

import type {ProviderPaymentFilter} from "@/lib/provider/payments/provider-payment-types";

type ProviderPaymentsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const VALID_STATUSES: readonly ProviderPaymentFilter[] = [
  "all",
  ...PAYMENT_STATUSES,
];

export default async function ProviderPaymentsPage({
  searchParams,
}: ProviderPaymentsPageProps) {
  const values = await searchParams;
  const requestedStatus = Array.isArray(values.status)
    ? values.status[0]
    : values.status;

  const query = new URLSearchParams({tab: "payments"});
  if (
    requestedStatus &&
    requestedStatus !== "all" &&
    VALID_STATUSES.includes(requestedStatus as ProviderPaymentFilter)
  ) {
    query.set("status", requestedStatus);
  }

  redirect(`/provider/reports?${query.toString()}`);
}
