import {Heart} from "lucide-react";
import Link from "next/link";

import {ProviderLogoCard} from "@/components/customer/providers/provider-logo-card";
import {Button} from "@/components/ui/button";
import type {PublicProvider} from "@/lib/customer/providers/provider-types";

export function FavoriteProviderList({
  providers,
}: {
  providers: readonly PublicProvider[];
}) {
  if (providers.length === 0) {
    return (
      <section
        aria-labelledby="favorites-empty-title"
        className="grid min-h-64 place-items-center rounded-card border border-border bg-card px-4 py-8 text-center shadow-card sm:min-h-72 sm:px-5 sm:py-10"
      >
        <div className="grid max-w-md justify-items-center gap-3">
          <span className="grid size-11 place-items-center rounded-[12px] bg-secondary text-primary-strong sm:size-12">
            <Heart aria-hidden="true" className="size-5 sm:size-6" />
          </span>
          <div className="min-w-0">
            <h2 id="favorites-empty-title" className="text-lg font-black sm:text-xl">
              No favorite providers yet
            </h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Save providers while browsing the marketplace and they will
              appear here.
            </p>
          </div>
          <Button asChild size="compact" className="rounded-[10px]">
            <Link href="/customer/providers">Explore providers</Link>
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="favorite-provider-results" className="grid min-w-0 gap-4">
      <h2 id="favorite-provider-results" className="sr-only">
        Saved provider results
      </h2>
      <div className="grid min-w-0 auto-rows-fr grid-cols-2 gap-2.5 sm:gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {providers.map((provider) => (
          <ProviderLogoCard
            key={provider.id}
            provider={provider}
            favoriteState={{authenticated: true, favorited: true}}
          />
        ))}
      </div>
    </section>
  );
}
