import type {Metadata} from "next";

import {FavoriteProviderList} from "@/components/customer/favorites/favorite-provider-list";
import {
  requireCustomer,
  requireVerifiedEmail,
} from "@/lib/auth/session";
import {
  getCustomerFavoriteProviders,
} from "@/lib/customer/favorites/customer-favorite-service";

export const metadata: Metadata = {
  title: {absolute: "Favorites | FEASTA Marketplace"},
  description: "Review event-service providers saved to your FEASTA favorites.",
};

export default async function CustomerFavoritesPage() {
  const account = requireVerifiedEmail(await requireCustomer());
  const providers = await getCustomerFavoriteProviders(account.uid);

  return (
    <div className="grid min-w-0 gap-4 sm:gap-6">
      <header className="min-w-0 max-w-3xl">
        <p className="text-[0.6875rem] font-black uppercase tracking-[0.16em] text-primary-strong sm:text-xs">
          FEASTA Marketplace
        </p>
        <h1 className="mt-2 break-words text-2xl font-black tracking-[-0.035em] sm:text-3xl lg:text-4xl">
          Your favorite providers
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground sm:mt-3 sm:text-base">
          Keep the event-service providers you&apos;re considering in one place.
        </p>
      </header>

      <FavoriteProviderList providers={providers} />
    </div>
  );
}
