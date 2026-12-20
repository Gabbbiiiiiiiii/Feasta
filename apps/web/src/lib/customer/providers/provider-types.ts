import type {
  ProviderServiceType,
  ServiceCategoryCode,
} from "@feasta/shared-types";
import type {
  CustomerEventContext,
  CustomerPlanningContext,
} from "@/lib/customer/planning/event-planning-context";

export type ProviderDiscoveryFilters = {
  search: string;
  serviceType: ProviderServiceType | "all";
  category: ServiceCategoryCode | "all";
  categories?: readonly ServiceCategoryCode[];
  cursor: string | null;
  eventContext?: CustomerEventContext | null;
  planningContext?: CustomerPlanningContext | null;
};

export type PublicProvider = {
  reviewSummary?: import("./public-review-types").PublicReviewSummary | null;
  id: string;
  businessName: string;
  description: string | null;
  serviceType: ProviderServiceType;
  primaryCategory: ServiceCategoryCode | null;
  categories: readonly ServiceCategoryCode[];
  location: string | null;
  serviceAreas: readonly string[];
  eventTypes: readonly string[];
  operatingDays: readonly string[];
  bookingLeadTimeDays: number | null;
  minimumGuests: number | null;
  maximumGuests: number | null;
  logoUrl: string | null;
  coverImageUrl: string | null;
  approvalLabel: "Approved";
  /** Existing aggregate maintained by the canonical customer favorite transaction. */
  favoriteCount?: number | null;
  /** Denormalized from trusted subscription entitlement projection. */
  isPremiumSubscriber?: boolean;
  subscriptionBadgeLabel?: string | null;
  subscriptionDiscoveryBoost?: number;
};

export type ProviderDiscoveryPage = {
  providers: readonly PublicProvider[];
  previousCursor: string | null;
  nextCursor: string | null;
  pageSize: number;
  currentPage?: number;
  totalCount?: number | null;
  totalPages?: number | null;
};

export type ProviderCursorDirection = "next" | "previous";

export type ProviderCursor = {
  direction: ProviderCursorDirection;
  favoriteCount: number;
  providerId: string;
  page?: number;
};
