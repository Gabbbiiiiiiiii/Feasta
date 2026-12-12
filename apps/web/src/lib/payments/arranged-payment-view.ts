type StoredRecord = Readonly<Record<string, unknown>>;

export type ArrangedPaymentBalanceSchedule = "flexible" | "standard";

export type ArrangedPaymentView = {
  schemaVersion: 1 | 2;
  id: string;
  status: "offered" | "accepted" | "declined" | "withdrawn";
  grossInCentavos: number;
  upfrontInCentavos: number;
  remainingBalanceInCentavos: number;
  serviceSubtotalInCentavos?: number;
  platformFeeInCentavos?: number;
  serviceDepositInCentavos?: number;
  balanceSchedule: ArrangedPaymentBalanceSchedule;
  initialDueAt: string | null;
  balanceDueAt: string | null;
};

export function arrangedPaymentView(value: unknown): ArrangedPaymentView | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const offer = value as StoredRecord;
  const {id, status, grossInCentavos, upfrontInCentavos} = offer;
  const validStatus =
    status === "offered" || status === "accepted" || status === "declined" || status === "withdrawn";
  if (typeof id !== "string" || !id || !validStatus) return null;

  if (offer.schemaVersion === 2) {
    const {
      serviceSubtotalInCentavos,
      platformFeeInCentavos,
      serviceDepositInCentavos,
      remainingBalanceInCentavos,
      balanceSchedule,
    } = offer;
    if (
      (balanceSchedule !== "flexible" && balanceSchedule !== "standard") ||
      typeof serviceSubtotalInCentavos !== "number" ||
      !Number.isSafeInteger(serviceSubtotalInCentavos) ||
      serviceSubtotalInCentavos < 200 ||
      typeof platformFeeInCentavos !== "number" ||
      !Number.isSafeInteger(platformFeeInCentavos) ||
      platformFeeInCentavos < 0 ||
      typeof grossInCentavos !== "number" ||
      !Number.isSafeInteger(grossInCentavos) ||
      grossInCentavos !== serviceSubtotalInCentavos + platformFeeInCentavos ||
      typeof serviceDepositInCentavos !== "number" ||
      !Number.isSafeInteger(serviceDepositInCentavos) ||
      serviceDepositInCentavos < 100 ||
      serviceSubtotalInCentavos - serviceDepositInCentavos < 100 ||
      typeof upfrontInCentavos !== "number" ||
      !Number.isSafeInteger(upfrontInCentavos) ||
      upfrontInCentavos !== serviceDepositInCentavos + platformFeeInCentavos ||
      typeof remainingBalanceInCentavos !== "number" ||
      !Number.isSafeInteger(remainingBalanceInCentavos) ||
      remainingBalanceInCentavos !== grossInCentavos - upfrontInCentavos ||
      remainingBalanceInCentavos < 100
    ) {
      return null;
    }
    return {
      schemaVersion: 2,
      id,
      status,
      grossInCentavos,
      upfrontInCentavos,
      remainingBalanceInCentavos,
      serviceSubtotalInCentavos,
      platformFeeInCentavos,
      serviceDepositInCentavos,
      balanceSchedule,
      initialDueAt: null,
      balanceDueAt: null,
    };
  }

  const date = (raw: unknown) => {
    try {
      const parsed = typeof raw === "string" ? new Date(raw) :
        (raw as {toDate?: () => Date} | null)?.toDate?.();
      return parsed instanceof Date && Number.isFinite(parsed.getTime()) ? parsed.toISOString() : null;
    } catch { return null; }
  };
  const initialDueAt = date(offer.initialDueAt);
  const balanceDueAt = date(offer.balanceDueAt);
  if (offer.schemaVersion !== 1 ||
      typeof grossInCentavos !== "number" || !Number.isSafeInteger(grossInCentavos) ||
      typeof upfrontInCentavos !== "number" || !Number.isSafeInteger(upfrontInCentavos) ||
      upfrontInCentavos < 100 || grossInCentavos - upfrontInCentavos < 100 ||
      !initialDueAt || !balanceDueAt || initialDueAt >= balanceDueAt) return null;
  return {
    schemaVersion: 1,
    id,
    status,
    grossInCentavos,
    upfrontInCentavos,
    remainingBalanceInCentavos: grossInCentavos - upfrontInCentavos,
    balanceSchedule: "standard",
    initialDueAt,
    balanceDueAt,
  };
}

export function isFlexibleArrangedPayment(offer: ArrangedPaymentView | null | undefined): boolean {
  return offer?.schemaVersion === 2 &&
    offer.status === "accepted" &&
    offer.balanceSchedule === "flexible";
}

export function isFlexibleArrangedPaymentRecord(value: unknown): boolean {
  return isFlexibleArrangedPayment(arrangedPaymentView(value));
}
