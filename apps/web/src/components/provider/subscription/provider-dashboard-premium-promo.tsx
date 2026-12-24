"use client";

import {ProviderPremiumPromoDialog} from "@/components/provider/subscription/provider-premium-promo-dialog";
import {ProviderPremiumPromoStrip} from "@/components/provider/subscription/provider-premium-promo-strip";
import type {ProviderPremiumPromo} from "@/lib/provider/subscription/provider-subscription-service";

export function ProviderDashboardPremiumPromo({
  promo,
}: {
  promo: ProviderPremiumPromo;
}) {
  if (!promo.showPremiumPromo) return null;
  return (
    <>
      <ProviderPremiumPromoStrip promo={promo} />
      <ProviderPremiumPromoDialog promo={promo} />
    </>
  );
}
