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

export function validateMasterRecordName(
  value: string,
  label: string,
  minLength: number,
  maxLength: number,
): string | null {
  if (hasUnsafeControlCharacters(value, false)) {
    return `${label} contains invalid control or invisible characters.`;
  }

  const normalized = value.trim().replace(/\s+/gu, " ");

  if (normalized.length === 0) {
    return `${label} is required.`;
  }

  if (normalized.length < minLength || normalized.length > maxLength) {
    return `Enter a ${label.toLowerCase()} between ${minLength} and ${maxLength} characters.`;
  }

  if (HTML_ANGLE_BRACKET_PATTERN.test(normalized)) {
    return `${label} cannot contain angle brackets (< or >).`;
  }

  if (!HAS_ALPHANUMERIC_PATTERN.test(normalized)) {
    return `${label} must include at least one letter or number.`;
  }

  return null;
}

export function validateMasterRecordText(
  value: string,
  label: string,
  maxLength: number,
  options: {
    minLength?: number;
    allowNewlines?: boolean;
  } = {},
): string | null {
  if (hasUnsafeControlCharacters(value, options.allowNewlines ?? true)) {
    return `${label} contains invalid control or invisible characters.`;
  }

  const trimmed = value.trim();
  const minLength = options.minLength ?? 0;

  if (minLength > 0 && trimmed.length === 0) {
    return `${label} is required.`;
  }

  if (minLength > 0 && trimmed.length < minLength) {
    return `${label} must be at least ${minLength} characters.`;
  }

  if (trimmed.length > maxLength) {
    return `${label} must be ${maxLength} characters or fewer.`;
  }

  if (HTML_TAG_OR_SCRIPT_PATTERN.test(trimmed)) {
    return `${label} cannot contain HTML tags or script content.`;
  }

  return null;
}
