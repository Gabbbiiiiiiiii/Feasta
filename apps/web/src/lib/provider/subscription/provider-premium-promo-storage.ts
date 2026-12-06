export const PROVIDER_PREMIUM_PROMO_STORAGE_KEY =
  "feasta.provider.premiumPromo.v1" as const;

export const PROVIDER_PREMIUM_PROMO_RESURFACE_DAYS = 14;

export type ProviderPremiumPromoDismissRecord = {
  providerId: string;
  dismissedAtMs: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function readProviderPremiumPromoDismiss(
  raw: string | null,
  providerId: string,
): ProviderPremiumPromoDismissRecord | null {
  if (!raw || !providerId) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (parsed.providerId !== providerId) return null;
    if (
      typeof parsed.dismissedAtMs !== "number" ||
      !Number.isFinite(parsed.dismissedAtMs)
    ) {
      return null;
    }
    return {
      providerId,
      dismissedAtMs: parsed.dismissedAtMs,
    };
  } catch {
    return null;
  }
}

export function writeProviderPremiumPromoDismissPayload(
  providerId: string,
  dismissedAtMs: number = Date.now(),
): string {
  const payload: ProviderPremiumPromoDismissRecord = {
    providerId,
    dismissedAtMs,
  };
  return JSON.stringify(payload);
}

export function shouldOpenProviderPremiumPromoSpotlight(input: {
  showPremiumPromo: boolean;
  atLimit: boolean;
  providerId: string;
  storageRaw: string | null;
  nowMs?: number;
  resurfaceDays?: number;
}): boolean {
  if (!input.showPremiumPromo) return false;
  if (input.atLimit) return true;

  const record = readProviderPremiumPromoDismiss(
    input.storageRaw,
    input.providerId,
  );
  if (!record) return true;

  const nowMs = input.nowMs ?? Date.now();
  const days = input.resurfaceDays ?? PROVIDER_PREMIUM_PROMO_RESURFACE_DAYS;
  const windowMs = days * 24 * 60 * 60 * 1000;
  return nowMs - record.dismissedAtMs >= windowMs;
}
