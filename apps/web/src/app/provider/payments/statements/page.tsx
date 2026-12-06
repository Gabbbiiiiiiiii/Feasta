import type {
  Metadata,
} from "next";

import {
  notFound,
} from "next/navigation";

import {
  getProviderEarningsStatement,
  normalizeProviderEarningsStatementMonth,
} from "@/lib/provider/payments/provider-earnings-statement-service";
import {getProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-service";

import {
  ProviderEarningsStatementClient,
} from "./provider-earnings-statement-client";
import {
  ProviderStatementWithdrawalsPanel,
} from "./provider-statement-withdrawals-panel";

export const metadata: Metadata = {
  title:
    "Provider Earnings Statement | FEASTA",
};

type ProviderEarningsStatementPageProps = {
  searchParams:
    Promise<
      Record<
        string,
        string | string[] | undefined
      >
    >;
};

export default async function ProviderEarningsStatementPage({
  searchParams,
}: ProviderEarningsStatementPageProps) {
  const values =
    await searchParams;

  const rawMonth =
    Array.isArray(
      values.month,
    )
      ? values.month[0]
      : values.month;

  const month =
    rawMonth
      ? normalizeProviderEarningsStatementMonth(
          rawMonth,
        )
      : null;

  if (
    rawMonth &&
    !month
  ) {
    notFound();
  }

  const [statement, finance] = await Promise.all([
    getProviderEarningsStatement(month),
    getProviderFinanceOverview(),
  ]);

  return (
    <div className="grid gap-6">
      <ProviderEarningsStatementClient
        key={statement.period.month}
        statement={statement}
      />
      <ProviderStatementWithdrawalsPanel
        initialFinance={finance}
      />
    </div>
  );
}