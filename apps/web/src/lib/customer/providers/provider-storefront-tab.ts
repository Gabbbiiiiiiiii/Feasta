export type ProviderStorefrontTabId =
  | "packages"
  | "services"
  | "menu"
  | "setups"
  | "reviews"
  | "about";

const ALLOWED_TAB_IDS = new Set<ProviderStorefrontTabId>([
  "packages",
  "services",
  "menu",
  "setups",
  "reviews",
  "about",
]);

export function parseProviderStorefrontTab(
  value: unknown,
): ProviderStorefrontTabId | undefined {
  if (typeof value !== "string") {
    return undefined;
  }

  const normalized = value.trim().toLowerCase() as ProviderStorefrontTabId;
  return ALLOWED_TAB_IDS.has(normalized) ? normalized : undefined;
}
