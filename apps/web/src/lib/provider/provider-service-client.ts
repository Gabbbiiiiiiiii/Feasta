"use client";
import {offerNameError, offerDescriptionError, serviceGuestLimitsError} from "./provider-offer-policy";
import {isServicePriceAmount, servicePriceError} from "./provider-service-price";

import {
  collection,
  getDocs,
  orderBy,
  query,
  where,
} from "firebase/firestore";
import {
  httpsCallable,
} from "firebase/functions";

import {
  ADDON_PRICING_TYPES,
  isServiceCategoryCode,
  parseActiveOfferingDiscount,
  type ActiveOfferingDiscount,
  type AddonPricingType,
  type ServiceCategoryCode,
} from "@feasta/shared-types";

import {
  WebAuthenticationError,
} from "@/lib/auth/client-session";
import {
  auth,
  db,
  functions,
} from "@/lib/firebase/client";

import {readFreelanceServiceDetails, type FreelanceServiceDetails} from "@feasta/shared-types/freelance-service-details";

import {readServicePortfolio, type ServicePortfolio, type ServicePortfolioInput} from "./service-portfolio";

export type ProviderServiceStatus =
  | "draft"
  | "published"
  | "archived";

export type ProviderServiceInput = {
  portfolio?: ServicePortfolioInput;
  expectedRevision?: number;
  name: string;
  description: string;
  freelanceDetails?: FreelanceServiceDetails | null;
  category: ServiceCategoryCode;
  pricingType: AddonPricingType;
  price: number | null;
  minimumGuests?: number | null;
  maximumGuests?: number | null;
  imageUrl: string;
  imagePublicId: string;
};

export type ProviderService = {
  portfolio?: ServicePortfolio | null;
  revision?: number;
  id: string;
  providerId: string;

  name: string;
  description: string;
  freelanceDetails?: FreelanceServiceDetails | null;

  category: ServiceCategoryCode;
  pricingType: AddonPricingType;
  price: number | null;
  minimumGuests?: number | null;
  maximumGuests?: number | null;

  imageUrl: string;
  imagePublicId: string;

  status: ProviderServiceStatus;

  isActive: boolean;
  isAvailable: boolean;
  isPublished: boolean;
  isDeleted: boolean;
  activeDiscount?: ActiveOfferingDiscount | null;
};

type ServiceMutationResponse = {
  success: boolean;
  serviceId: string;
  status: ProviderServiceStatus;
  isDeleted?: boolean;
};

export async function listProviderServices(
  providerId: string,
): Promise<ProviderService[]> {
  await requireProviderAuthUser();

  const normalizedProviderId =
    requireDocumentId(
      providerId,
      "providerId",
    );

  const servicesQuery =
    query(
      collection(
        db,
        "addons",
      ),
      where(
        "providerId",
        "==",
        normalizedProviderId,
      ),
      orderBy(
        "createdAt",
        "desc",
      ),
    );

  const snapshot =
    await getDocs(
      servicesQuery,
    );

  return snapshot.docs
    .map(
      (document) =>
        parseProviderService(
          document.id,
          document.data(),
        ),
    )
    .filter(
      (
        service,
      ): service is ProviderService =>
        service !== null,
    );
}

export async function createProviderService(
  serviceId: string,
  input: ProviderServiceInput,
): Promise<ServiceMutationResponse> {
  await requireProviderAuthUser();

  return callServiceMutation(
    "createProviderService",
    {
      serviceId:
        requireDocumentId(
          serviceId,
          "serviceId",
        ),

      ...normalizeServiceInput(
        input,
      ),
    },
  );
}

export async function updateProviderService(
  serviceId: string,
  input: ProviderServiceInput,
): Promise<ServiceMutationResponse> {
  await requireProviderAuthUser();

  return callServiceMutation(
    "updateProviderService",
    {
      serviceId:
        requireDocumentId(
          serviceId,
          "serviceId",
        ),

      ...normalizeServiceInput(
        input,
      ),
    },
  );
}

export async function publishProviderService(
  serviceId: string,
): Promise<ServiceMutationResponse> {
  await requireProviderAuthUser();

  return callServiceMutation(
    "publishProviderService",
    {
      serviceId:
        requireDocumentId(
          serviceId,
          "serviceId",
        ),
    },
  );
}

export async function archiveProviderService(
  serviceId: string,
): Promise<ServiceMutationResponse> {
  await requireProviderAuthUser();

  return callServiceMutation(
    "archiveProviderService",
    {
      serviceId:
        requireDocumentId(
          serviceId,
          "serviceId",
        ),
    },
  );
}

export async function unarchiveProviderService(
  serviceId: string,
): Promise<ServiceMutationResponse> {
  await requireProviderAuthUser();

  return callServiceMutation(
    "unarchiveProviderService",
    {
      serviceId:
        requireDocumentId(
          serviceId,
          "serviceId",
        ),
    },
  );
}

export async function deleteProviderService(
  serviceId: string,
): Promise<ServiceMutationResponse> {
  await requireProviderAuthUser();

  return callServiceMutation(
    "deleteProviderService",
    {
      serviceId:
        requireDocumentId(
          serviceId,
          "serviceId",
        ),
    },
  );
}

function normalizeServiceInput(
  input: ProviderServiceInput,
): Record<string, unknown> {
  const pricingType =
    requirePricingType(
      input.pricingType,
    );

  const category =
    requireServiceCategory(
      input.category,
    );

  const invalid=offerNameError(input.name) || offerDescriptionError(input.description) ||
    serviceGuestLimitsError(pricingType,input.minimumGuests,input.maximumGuests);
  if (invalid) throw new WebAuthenticationError(invalid,"validation");
  return {
    ...(pricingType==="per_guest"?{minimumGuests:input.minimumGuests,maximumGuests:input.maximumGuests}:{}),
    ...(input.expectedRevision !== undefined ? {expectedRevision: input.expectedRevision} : {}),
    ...(input.portfolio ? {portfolio: input.portfolio} : {}),
    ...(input.freelanceDetails !== undefined ? {freelanceDetails: input.freelanceDetails} : {}),
    name:
      requireText(
        input.name,
        "name",
        80,
      ),

    description:
      normalizeOptionalText(
        input.description,
        500,
      ),

    category,

    pricingType,

    price:
      normalizePrice(
        input.price,
        pricingType,
      ),

    imageUrl:
      input.imageUrl.trim(),

    imagePublicId:
      input.imagePublicId.trim(),
  };
}

function parseProviderService(
  id: string,
  value: unknown,
): ProviderService | null {
  const data =
    recordValue(value);

  if (
    data.isDeleted === true
  ) {
    return null;
  }

  return {
    id,
    revision: typeof data.revision === "number" ? data.revision : 0,
    portfolio: readServicePortfolio(data.portfolio),
    freelanceDetails: readFreelanceServiceDetails(data.freelanceDetails),

    providerId:
      requiredString(
        data.providerId,
        "providerId",
      ),

    name:
      requiredString(
        data.name,
        "name",
      ),

    minimumGuests: typeof data.minimumGuests==="number"?data.minimumGuests:null,
    maximumGuests: typeof data.maximumGuests==="number"?data.maximumGuests:null,
    description:
      optionalString(
        data.description,
      ),

    category:
      requireServiceCategory(
        data.category,
      ),

    pricingType:
      requirePricingType(
        data.pricingType,
      ),

    price:
      parseStoredPrice(
        data.price,
        data.pricingType,
      ),

    imageUrl:
      optionalString(
        data.imageUrl,
      ),

    imagePublicId:
      optionalString(
        data.imagePublicId,
      ),

    status:
      serviceStatus(
        data.status,
      ),

    isActive:
      data.isActive === true,

    isAvailable:
      data.isAvailable === true,

    isPublished:
      data.isPublished === true,

    isDeleted:
      data.isDeleted === true,
    activeDiscount: parseActiveOfferingDiscount(
      data.activeDiscount,
    ),
  };
}

async function callServiceMutation(
  name:
    | "createProviderService"
    | "updateProviderService"
    | "publishProviderService"
    | "archiveProviderService"
    | "unarchiveProviderService"
    | "deleteProviderService",
  data: Record<string, unknown>,
): Promise<ServiceMutationResponse> {
  const callable =
    httpsCallable<
      Record<string, unknown>,
      ServiceMutationResponse
    >(
      functions,
      name,
    );

  const response =
    await callable(data);

  return response.data;
}

async function requireProviderAuthUser() {
  await auth.authStateReady();

  if (!auth.currentUser) {
    throw new WebAuthenticationError(
      "Please sign in again to continue.",
      "session_expired",
    );
  }

  return auth.currentUser;
}

function requireServiceCategory(
  value: unknown,
): ServiceCategoryCode {
  if (isServiceCategoryCode(value)) {
    return value;
  }

  throw new WebAuthenticationError(
    "The service category is invalid.",
    "validation",
  );
}

function requirePricingType(
  value: unknown,
): AddonPricingType {
  if (
    typeof value === "string" &&
    ADDON_PRICING_TYPES.includes(
      value as AddonPricingType,
    )
  ) {
    return value as AddonPricingType;
  }

  throw new WebAuthenticationError(
    "The pricing type is invalid.",
    "validation",
  );
}

function normalizePrice(
  value: number | null,
  pricingType: AddonPricingType,
): number | null {
  if (
    pricingType ===
      "custom_quote"
  ) {
    return null;
  }

  if (
    !isServicePriceAmount(value,pricingType)
  ) {
    throw new WebAuthenticationError(
      servicePriceError(pricingType),
      "validation",
    );
  }

  return value;
}

function parseStoredPrice(
  value: unknown,
  pricingTypeValue: unknown,
): number | null {
  const pricingType =
    requirePricingType(
      pricingTypeValue,
    );

  if (
    pricingType ===
      "custom_quote"
  ) {
    return null;
  }

  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    throw invalidServiceRecord();
  }

  return value;
}

function serviceStatus(
  value: unknown,
): ProviderServiceStatus {
  if (
    value === "draft" ||
    value === "published" ||
    value === "archived"
  ) {
    return value;
  }

  throw invalidServiceRecord();
}

function requireDocumentId(
  value: unknown,
  field: string,
): string {
  if (
    typeof value !== "string"
  ) {
    throw new WebAuthenticationError(
      `${field} is invalid.`,
      "validation",
    );
  }

  const normalized =
    value.trim();

  if (
    normalized.length < 1 ||
    normalized.length > 128 ||
    normalized.includes("/") ||
    !/^[A-Za-z0-9_-]+$/u.test(
      normalized,
    )
  ) {
    throw new WebAuthenticationError(
      `${field} is invalid.`,
      "validation",
    );
  }

  return normalized;
}

function requireText(
  value: unknown,
  field: string,
  maximumLength: number,
): string {
  if (
    typeof value !== "string"
  ) {
    throw new WebAuthenticationError(
      `The service ${field} is invalid.`,
      "validation",
    );
  }

  const normalized =
    value
      .trim()
      .replace(/\s+/gu, " ");

  if (
    normalized.length < 1 ||
    normalized.length >
      maximumLength
  ) {
    throw new WebAuthenticationError(
      `The service ${field} is invalid.`,
      "validation",
    );
  }

  return normalized;
}

function normalizeOptionalText(
  value: unknown,
  maximumLength: number,
): string {
  if (
    typeof value !== "string"
  ) {
    return "";
  }

  return value
    .trim()
    .slice(
      0,
      maximumLength,
    );
}

function recordValue(
  value: unknown,
): Record<string, unknown> {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw invalidServiceRecord();
  }

  return value as
    Record<string, unknown>;
}

function requiredString(
  value: unknown,
  field: string,
): string {
  if (
    typeof value !== "string" ||
    value.trim() === ""
  ) {
    throw new WebAuthenticationError(
      `The service ${field} is invalid.`,
      "configuration",
    );
  }

  return value.trim();
}

function optionalString(
  value: unknown,
): string {
  return typeof value === "string"
    ? value.trim()
    : "";
}

function invalidServiceRecord():
WebAuthenticationError {
  return new WebAuthenticationError(
    "An event service record contains invalid data.",
    "configuration",
  );
}
