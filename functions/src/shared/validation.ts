import {HttpsError} from "firebase-functions/v2/https";

export function requireObject(
  value: unknown,
  fieldName = "data",
): Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be an object.`,
    );
  }

  return value as Record<string, unknown>;
}

export function requireString(
  value: unknown,
  fieldName: string,
  options: {
    minLength?: number;
    maxLength?: number;
  } = {},
): string {
  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be a string.`,
    );
  }

  const result = value.trim();

  if (
    options.minLength !== undefined &&
    result.length < options.minLength
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} is too short.`,
    );
  }

  if (
    options.maxLength !== undefined &&
    result.length > options.maxLength
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} is too long.`,
    );
  }

  return result;
}

export function requireNumber(
  value: unknown,
  fieldName: string,
  options: {
    min?: number;
    max?: number;
  } = {},
): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be a valid number.`,
    );
  }

  if (
    options.min !== undefined &&
    value < options.min
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} is below the allowed minimum.`,
    );
  }

  if (
    options.max !== undefined &&
    value > options.max
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} exceeds the allowed maximum.`,
    );
  }

  return value;
}

export function requireBoolean(
  value: unknown,
  fieldName: string,
): boolean {
  if (typeof value !== "boolean") {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be a boolean.`,
    );
  }

  return value;
}

export function requireEnum<T extends string>(
  value: unknown,
  fieldName: string,
  allowedValues: readonly T[],
): T {
  if (
    typeof value !== "string" ||
    !allowedValues.includes(value as T)
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} has an invalid value.`,
    );
  }

  return value as T;
}

export function normalizePhilippinePhone(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const compact = value.trim().replace(/[\s().-]/gu, "");
  const normalized = compact.startsWith("+63")
    ? compact
    : compact.startsWith("63")
      ? `+${compact}`
      : compact.startsWith("0")
        ? `+63${compact.slice(1)}`
        : "";
  return /^\+63\d{8,10}$/u.test(normalized) ? normalized : null;
}

export function normalizePhilippineMobile(value: unknown): string | null {
  const normalized = normalizePhilippinePhone(value);
  return normalized && /^\+639\d{9}$/u.test(normalized)
    ? normalized
    : null;
}

export function requirePhilippinePhone(
  value: unknown,
  fieldName: string,
): string {
  const source = requireString(value, fieldName, {
    minLength: 7,
    maxLength: 30,
  });
  const normalized = normalizePhilippinePhone(source);
  if (!normalized) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be a valid Philippine phone number.`,
    );
  }
  return normalized;
}

export function requirePhilippineMobile(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpsError(
      "invalid-argument",
      "Mobile number is required.",
    );
  }
  const normalized = normalizePhilippineMobile(value);
  if (!normalized) {
    throw new HttpsError(
      "invalid-argument",
      "Enter a valid Philippine mobile number.",
    );
  }
  return normalized;
}

const UNSAFE_CONTROL_CHARS_PATTERN =
  /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\uFFFD]/u;
const HTML_ANGLE_BRACKET_PATTERN = /[<>]/u;
const HTML_TAG_OR_SCRIPT_PATTERN =
  /(?:<\/?[a-zA-Z!/?][^>]*>|javascript\s*:)/iu;
const HAS_ALPHANUMERIC_PATTERN = /[\p{L}\p{N}]/u;

export function normalizeMasterRecordLookupName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function hasUnsafeControlCharacters(
  value: string,
  allowNewlines = false,
): boolean {
  const checked = allowNewlines
    ? value.replace(/\r\n|\n/gu, "")
    : value;
  return UNSAFE_CONTROL_CHARS_PATTERN.test(checked);
}

export function requireSafeMasterRecordName(
  value: unknown,
  fieldName: string,
  options: {
    minLength: number;
    maxLength: number;
  },
): string {
  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be a string.`,
    );
  }

  if (hasUnsafeControlCharacters(value, false)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} contains invalid control or invisible characters.`,
    );
  }

  const normalized = value.trim().replace(/\s+/gu, " ");

  if (normalized.length === 0) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} is required.`,
    );
  }

  if (
    normalized.length < options.minLength ||
    normalized.length > options.maxLength
  ) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be between ${options.minLength} and ${options.maxLength} characters.`,
    );
  }

  if (HTML_ANGLE_BRACKET_PATTERN.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} cannot contain angle brackets (< or >).`,
    );
  }

  if (!HAS_ALPHANUMERIC_PATTERN.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must include at least one letter or number.`,
    );
  }

  return normalized;
}

export function requireSafeMasterRecordText(
  value: unknown,
  fieldName: string,
  options: {
    minLength?: number;
    maxLength: number;
    allowNewlines?: boolean;
  },
): string {
  if (value === undefined || value === null) {
    if ((options.minLength ?? 0) > 0) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} is required.`,
      );
    }
    return "";
  }

  if (typeof value !== "string") {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be a string.`,
    );
  }

  if (hasUnsafeControlCharacters(value, options.allowNewlines ?? true)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} contains invalid control or invisible characters.`,
    );
  }

  const trimmed = value.trim();

  if (
    options.minLength !== undefined &&
    trimmed.length < options.minLength
  ) {
    throw new HttpsError(
      "invalid-argument",
      trimmed.length === 0
        ? `${fieldName} is required.`
        : `${fieldName} must be at least ${options.minLength} characters.`,
    );
  }

  if (trimmed.length > options.maxLength) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} must be ${options.maxLength} characters or fewer.`,
    );
  }

  if (HTML_TAG_OR_SCRIPT_PATTERN.test(trimmed)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} cannot contain HTML tags or script content.`,
    );
  }

  return trimmed;
}
