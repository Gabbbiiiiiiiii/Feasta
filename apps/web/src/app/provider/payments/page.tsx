import {ChartNoAxesCombined, ChevronRight} from "lucide-react";
import type {Metadata} from "next";
import Link from "next/link";

import {PageHeading} from "@/components/layout/page-heading";
import {PaymentFlowOverview} from "@/components/shared/payment-flow-overview";
import {Button} from "@/components/ui/button";
import {getProviderFinanceOverview} from "@/lib/provider/payments/provider-finance-service";

import {ProviderFinancePanel} from "./provider-finance-panel";

export const metadata: Metadata = {
  title: "Payments & Payouts | FEASTA",
};

export default async function ProviderPaymentsPage() {
  const finance = await getProviderFinanceOverview();

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Provider finance"
        title="Payments & Payouts"
        description="Manage your linked PayMongo payout account, review live direct-split earnings totals, and open earnings statements."
        actions={
          <Button asChild variant="secondary" size="compact">
            <Link href="/provider/reports?tab=payments">
              <ChartNoAxesCombined aria-hidden="true" className="size-4" />
              Payment reports
            </Link>
          </Button>
        }
      />

      <details className="group rounded-xl border border-border/80 bg-secondary/50 transition-colors duration-fast open:bg-secondary/35">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-3.5 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground sm:px-4 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-primary transition-transform duration-fast group-open:rotate-90 motion-reduce:transition-none"
          />
          <span>How direct payments, earnings, and refunds work</span>
        </summary>
        <div className="px-3.5 pb-4 pt-1 sm:px-4">
          <PaymentFlowOverview embedded />
        </div>
      </details>

      <ProviderFinancePanel initialFinance={finance} />
    </div>
  );
}
