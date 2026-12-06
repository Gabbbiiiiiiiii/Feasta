import {CheckCircle2} from "lucide-react";

import {ProviderSubscriptionPanel} from "@/components/provider/subscription/provider-subscription-panel";
import {getProviderSubscriptionAnalytics} from "@/lib/provider/subscription/provider-subscription-analytics-service";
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
  const analytics = await getProviderSubscriptionAnalytics(workspace);

  return (
    <div className="grid gap-4">
      {showUpgraded ? (
        <p
          className="flex items-center gap-2 rounded-card border border-border bg-card px-4 py-3 text-sm text-foreground"
          role="status"
        >
          <CheckCircle2 className="size-4 text-brand" aria-hidden />
          Premium is active. You can publish unlimited packages for this billing period.
        </p>
      ) : null}
      <ProviderSubscriptionPanel workspace={workspace} analytics={analytics} />
    </div>
  );
}
