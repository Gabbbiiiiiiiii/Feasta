import {
  normalizeMasterRecordCanonicalKey,
  requireSafeMasterRecordName,
  requireSafeMasterRecordText,
} from "../shared/validation.js";

export function offerNameKey(value: string): string {
  return normalizeMasterRecordCanonicalKey(value);
}

export function offerNameError(value: string): string | null {
  try {
    requireSafeMasterRecordName(value, "Package name", {
      minLength: 3,
      maxLength: 80,
      allowDigits: true,
    });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "Package name is invalid.";
  }
}

export function offerDescriptionError(value: string): string | null {
  const description = value.trim();
  if (!description) return null;
  if (description.length < 15 || description.length > 500) {
    return "About this package must contain 15 to 500 characters, or be left blank.";
  }
  try {
    requireSafeMasterRecordText(description, "About this package", {
      minLength: 15,
      maxLength: 500,
      allowNewlines: true,
    });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "About this package is invalid.";
  }
}

export function serviceGuestLimitsError(
  pricingType: string,
  minimum: unknown,
  maximum: unknown,
): string | null {
  if (pricingType !== "per_guest") return null;
  return typeof minimum !== "number" ||
    typeof maximum !== "number" ||
    !Number.isSafeInteger(minimum) ||
    !Number.isSafeInteger(maximum) ||
    minimum < 10 ||
    maximum < minimum ||
    maximum > 10000
    ? "Enter whole guest limits: minimum at least 10, " +
        "maximum at least the minimum and no more than 10,000."
    : null;
}
