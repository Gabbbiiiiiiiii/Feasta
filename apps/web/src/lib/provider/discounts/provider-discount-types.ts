import type {
  ActiveOfferingDiscount,
  ProviderDiscountStoredStatus,
  ProviderDiscountTargetType,
  ProviderDiscountType,
  ProviderServiceType,
} from "@feasta/shared-types";

export type ProviderDiscountRecord = {
  id: string;
  providerId: string;
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number | null;
  startsAt: string;
  endsAt: string;
  status: ProviderDiscountStoredStatus;
  targetPackageIds: string[];
  targetAddonIds: string[];
  maxBookings: number | null;
  usedBookings: number;
  createdAt: string | null;
  updatedAt: string | null;
  endedAt: string | null;
};

export type ProviderDiscountableOffering = {
  targetType: ProviderDiscountTargetType;
  id: string;
  name: string;
  pricingLabel: string;
  minSubtotalInCentavos: number;
  unitPriceInCentavos: number;
  isPerPax: boolean;
  minimumGuests: number | null;
  activeDiscount: ActiveOfferingDiscount | null;
};

export type ProviderDiscountsWorkspace = {
  providerId: string;
  providerServiceType: ProviderServiceType;
  discounts: ProviderDiscountRecord[];
  packages: ProviderDiscountableOffering[];
  addons: ProviderDiscountableOffering[];
};

export type SaveProviderDiscountPayload = {
  discountId?: string;
  title: string;
  discountType: ProviderDiscountType;
  discountPercentage: number | null;
  discountAmountInCentavos: number | null;
  startsAt: string;
  endsAt: string;
  maxBookings: number | null;
  targetPackageIds: string[];
  targetAddonIds: string[];
  reactivate?: boolean;
};
