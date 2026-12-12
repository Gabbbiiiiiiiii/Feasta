import type {Metadata} from "next";

import {getProviderDiscountsWorkspace} from "@/lib/provider/discounts/provider-discount-service";

import {ProviderDiscountsClient} from "./provider-discounts-client";

export const metadata: Metadata = {
  title: {absolute: "Discounts | FEASTA Provider"},
  description:
    "Create and manage seasonal and holiday discounts across your published packages and event services.",
};

export default async function ProviderDiscountsPage() {
  const workspace = await getProviderDiscountsWorkspace();
  return <ProviderDiscountsClient workspace={workspace} />;
}
