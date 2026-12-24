import {
  canonicalizeProviderServiceAreas,
  type ProviderServiceAreaKey,
  type ProviderServiceAreaLabel,
  type ProviderServiceAreaScope,
} from "@feasta/shared-types/provider-service-area";
import {HttpsError} from "firebase-functions/v2/https";

import {
  requireEnum,
  requireObject,
  requirePhilippinePhone,
  requireString,
} from "../shared/validation.js";

export const PROVIDER_BUSINESS_REGISTRATION_TYPES = [
  "individual",
  "registered_business",
] as const;

export type ProviderBusinessRegistrationType =
  (typeof PROVIDER_BUSINESS_REGISTRATION_TYPES)[number];

export const PROVIDER_BUSINESS_PROFILE_EDITABLE_FIELDS = [
  "businessPhone",
  "description",
  "address",
  "city",
  "province",
  "serviceAreas",
  "logo",
  "coverImage",
  "businessRegistrationType",
] as const;

export type ProviderBusinessMediaUpdate = {
  url: string;
  publicId: string;
};

export type ValidatedProviderBusinessProfileUpdate = {
  businessPhone?: string;
  description?: string;
  address?: string;
  city?: string;
  province?: string;
  serviceAreas?: ProviderServiceAreaLabel[];
  serviceAreaKeys?: ProviderServiceAreaKey[];
  serviceAreaScope?: ProviderServiceAreaScope;
  logo?: ProviderBusinessMediaUpdate | null;
  coverImage?: ProviderBusinessMediaUpdate | null;
  businessRegistrationType?: ProviderBusinessRegistrationType;
};

export function storedBusinessRegistrationType(
  value: unknown,
): ProviderBusinessRegistrationType | null {
  return value === "individual" || value === "registered_business" ?
    value :
    null;
}

/**
 * One-time legacy backfill. A missing registration type may be set once.
 * A stored type is preserved, including when a payout account already exists.
 */
export function resolveLegacyBusinessRegistrationBackfill(input: {
  actorUid: string;
  providerOwnerId: unknown;
  storedBusinessRegistrationType: unknown;
  submittedBusinessRegistrationType: ProviderBusinessRegistrationType;
  paymentAccountExists: boolean;
}): ProviderBusinessRegistrationType | null {
  if (
    typeof input.providerOwnerId !== "string" ||
    input.providerOwnerId !== input.actorUid
  ) {
    throw new HttpsError(
      "permission-denied",
      "Provider business profile ownership could not be verified.",
    );
  }

  const stored = storedBusinessRegistrationType(
    input.storedBusinessRegistrationType,
  );
  if (stored) {
    if (stored !== input.submittedBusinessRegistrationType) {
      throw new HttpsError(
        "failed-precondition",
        "Business registration status cannot be changed from Business Profile.",
      );
    }
    return null;
  }

  if (input.paymentAccountExists) {
    throw new HttpsError(
      "failed-precondition",
      "Business registration status cannot be changed after payout setup has started.",
    );
  }

  return input.submittedBusinessRegistrationType;
}

export function validateProviderBusinessProfileUpdate(
  value: unknown,
): ValidatedProviderBusinessProfileUpdate {
  const input = requireObject(value);
  rejectUnknownFields(input, PROVIDER_BUSINESS_PROFILE_EDITABLE_FIELDS);

  const output: ValidatedProviderBusinessProfileUpdate = {};

  if ("businessPhone" in input) {
    output.businessPhone = requirePhilippinePhone(
      input.businessPhone,
      "businessPhone",
    );
  }
  if ("description" in input) {
    output.description = requireString(input.description, "description", {
      minLength: 20,
      maxLength: 2000,
    });
  }
  if ("address" in input) {
    output.address = requireString(input.address, "address", {
      minLength: 3,
      maxLength: 250,
    });
  }
  if ("city" in input) {
    output.city = requireString(input.city, "city", {
      minLength: 2,
      maxLength: 100,
    });
  }
  if ("province" in input) {
    output.province = requireString(input.province, "province", {
      minLength: 2,
      maxLength: 100,
    });
  }
  if ("serviceAreas" in input) {
    const canonical = canonicalizeProviderServiceAreas(input.serviceAreas);
    if (!canonical.valid) {
      throw new HttpsError(
        "invalid-argument",
        "Select at least one supported city or municipality in Leyte, or choose All of Leyte.",
      );
    }
    output.serviceAreas = canonical.serviceAreas;
    output.serviceAreaKeys = canonical.serviceAreaKeys;
    output.serviceAreaScope = canonical.scope;
  }
  if ("logo" in input) {
    output.logo = providerMedia(input.logo, "logo");
  }
  if ("coverImage" in input) {
    output.coverImage = providerMedia(input.coverImage, "coverImage");
  }
  if ("businessRegistrationType" in input) {
    output.businessRegistrationType = requireEnum(
      input.businessRegistrationType,
      "businessRegistrationType",
      PROVIDER_BUSINESS_REGISTRATION_TYPES,
    );
  }

  if (Object.keys(output).length === 0) {
    throw new HttpsError(
      "invalid-argument",
      "At least one editable business profile field is required.",
    );
  }

  return output;
}

function providerMedia(
  value: unknown,
  field: "logo" | "coverImage",
): ProviderBusinessMediaUpdate | null {
  if (value === null) return null;
  const media = requireObject(value, field);
  rejectUnknownFields(media, ["url", "publicId"]);

  return {
    url: requireString(media.url, `${field}.url`, {
      minLength: 1,
      maxLength: 1000,
    }),
    publicId: requireString(media.publicId, `${field}.publicId`, {
      minLength: 1,
      maxLength: 500,
    }),
  };
}

function rejectUnknownFields(
  input: Readonly<Record<string, unknown>>,
  allowedFields: readonly string[],
): void {
  const allowed = new Set(allowedFields);
  const unknown = Object.keys(input).filter((field) => !allowed.has(field));

  if (unknown.length > 0) {
    throw new HttpsError(
      "invalid-argument",
      `Unsupported business profile fields: ${unknown.join(", ")}.`,
    );
  }
}
