import {ArrowRight} from "lucide-react";
import Link from "next/link";

import {ProviderLogoCard} from "@/components/customer/providers/provider-logo-card";
import {ApplicationEmptyState} from "@/components/feedback/application-states";
import {Button} from "@/components/ui/button";
import type {PublicProvider} from "@/lib/customer/providers/provider-types";

export function MarketplaceProviderSection({
  providers,
  favoriteProviderIds,
}: {
  providers: readonly PublicProvider[];
  favoriteProviderIds: ReadonlySet<string>;
}) {
  return (
    <section className="grid gap-5" aria-labelledby="marketplace-providers-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-black uppercase tracking-[0.16em] text-primary-strong">Explore the marketplace</p>
          <h2 id="marketplace-providers-title" className="mt-1 text-3xl font-black tracking-tight sm:text-4xl">Approved providers in Ormoc City</h2>
          <p className="mt-2 text-sm text-muted-foreground">Public businesses currently approved to offer services through FEASTA.</p>
        </div>
        <Button asChild variant="secondary" size="compact">
          <Link href="/customer/providers">View all providers <ArrowRight aria-hidden="true" /></Link>
        </Button>
      </div>
      {providers.length > 0 ? (
        <div className="grid min-w-0 auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {providers.map((provider) => (
            <ProviderLogoCard
              key={provider.id}
              provider={provider}
              favoriteState={{
                authenticated: true,
                favorited: favoriteProviderIds.has(provider.id),
              }}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-card border border-border bg-card shadow-card">
          <ApplicationEmptyState kind="providers" />
        </div>
      )}
    </section>
  );
}
