import {CheckCircle2} from "lucide-react";
import Link from "next/link";

import {ProviderSubscriptionPanel} from "@/components/provider/subscription/provider-subscription-panel";
import {getProviderSubscriptionWorkspace} from "@/lib/provider/subscription/provider-subscription-service";

export default async function ProviderSubscriptionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const upgradedRaw = Array.isArray(params.upgraded)
    ? params.upgraded[0]
    : params.upgraded;
  const showUpgraded = upgradedRaw === "1" || upgradedRaw === "true";

  const workspace = await getProviderSubscriptionWorkspace();
  const activePlanLabel =
    workspace.activePlanName ?? workspace.features.effectivePlanName ?? "Premium";
  const hasAnalyticsAccess = workspace.features.analyticsLevel === "detailed";

  return (
    <div className="grid gap-4">
      {showUpgraded ? (
        <div
          className="mx-auto flex w-full max-w-[53rem] flex-wrap items-center justify-between gap-2 rounded-card border border-primary/25 bg-primary-tint/50 px-4 py-3 text-sm font-medium text-foreground shadow-xs"
          role="status"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="size-4 shrink-0 text-primary" aria-hidden />
            {activePlanLabel} is active. Your expanded package limits, larger galleries, and marketplace perks are now live.
          </span>
          {hasAnalyticsAccess ? (
            <Link
              href="/provider/reports?tab=analytics"
              className="text-xs font-semibold text-link underline-offset-4 hover:underline"
            >
              View Analytics
            </Link>
          ) : null}
        </div>
      ) : null}
      <ProviderSubscriptionPanel workspace={workspace} />
    </div>
  );
}
