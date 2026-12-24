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
const LABEL_ALLOWED_CHARS_PATTERN = /^[\p{L}\s&/\-',()]+$/u;
const TITLED_ALLOWED_CHARS_PATTERN = /^[\p{L}\p{N}\s&/\-',().]+$/u;
const CONSECUTIVE_PUNCTUATION_PATTERN = /[&/\-',.]\s*[&/\-',.]/u;
const REPEATED_LETTER_RUN_PATTERN = /(\p{L})\1{2,}/iu;
const REPEATED_TEXT_LETTER_RUN_PATTERN = /(\p{L})\1{3,}/iu;
const REPEATED_SYLLABLE_PATTERN = /(\p{L}{2})\1{2,}/iu;
const REPEATED_DIGIT_RUN_PATTERN = /(\d)\1{3,}/u;
const REPEATED_TEXT_DIGIT_RUN_PATTERN = /(\d)\1{4,}/u;
const REPEATED_SPECIAL_SYMBOL_PATTERN = /[!@#$%^&*_+=?~|\\:;]{3,}/u;
const KEYBOARD_MASH_PATTERN =
  /(?:asdf|sdfg|dfgh|fghj|ghjk|hjkl|qwer|wert|erty|rtyu|tyui|yuio|uiop|zxcv|xcvb|cvbn|vbnm|fdsa|gfds|hgfd|jhgf|kjhg|lkjh|rewq|trew|ytre|uytr|iuyt|oiuy|poiu|vcxz|bvcx|nbvc|mnbv|qazw|wsxe|edcr|rfvt|dsad|sdad|adad)/iu;
const VOWEL_PATTERN = /[aeiouyáéíóúàèìòùâêîôûäëïöü]/iu;
const SIX_CONSONANTS_PATTERN = /[^aeiouyáéíóúàèìòùâêîôûäëïöü\d\s\W_]{6,}/iu;

const INVARIANT_PLURAL_WORDS = new Set([
  "news",
  "series",
  "species",
  "lens",
  "jeans",
]);

function singularizeMasterRecordToken(word: string): string {
  if (word === "ids") return "id";
  if (word.length <= 3 || INVARIANT_PLURAL_WORDS.has(word)) return word;
  if (word.length > 4 && word.endsWith("ies")) {
    return `${word.slice(0, -3)}y`;
  }
  if (word.length > 4 && /(?:sses|shes|ches|xes|zes)$/u.test(word)) {
    return word.slice(0, -2);
  }
  if (word.endsWith("s") && !/(?:ss|us|is|ics)$/u.test(word)) {
    return word.slice(0, -1);
  }
  return word;
}

export function normalizeMasterRecordLookupName(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

export function normalizeMasterRecordCanonicalKey(value: string): string {
  const normalized = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\b(?:[a-z]\.){2,}/gu, (match) => match.replace(/\./gu, ""))
    .replace(/([\p{L}])['’]s\b/gu, "$1")
    .replace(/([\p{L}])['’](?!\p{L})/gu, "$1")
    .replace(/&/gu, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

  if (!normalized) return "";

  return normalized
    .split(/\s+/u)
    .map(singularizeMasterRecordToken)
    .join(" ");
}

function squeezeRepeatedLetters(value: string): string {
  return value.replace(/(\p{L})\1+/gu, "$1");
}

function normalizeSqueezedMasterRecordKey(value: string): string {
  const canonical = normalizeMasterRecordCanonicalKey(value);
  if (!canonical) return "";
  return canonical
    .split(" ")
    .map((token) =>
      squeezeRepeatedLetters(
        singularizeMasterRecordToken(squeezeRepeatedLetters(token)),
      ),
    )
    .join(" ");
}

function damerauLevenshteinDistance(left: string, right: string): number {
  if (left === right) return 0;
  if (left.length === 0) return right.length;
  if (right.length === 0) return left.length;

  const matrix: number[][] = Array.from({length: left.length + 1}, (_, i) =>
    Array.from({length: right.length + 1}, (_, j) =>
      i === 0 ? j : j === 0 ? i : 0,
    ),
  );

  for (let i = 1; i <= left.length; i += 1) {
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      let best = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
      if (
        i > 1 &&
        j > 1 &&
        left[i - 1] === right[j - 2] &&
        left[i - 2] === right[j - 1]
      ) {
        best = Math.min(best, matrix[i - 2][j - 2] + 1);
      }
      matrix[i][j] = best;
    }
  }
  return matrix[left.length][right.length];
}

function extractNumericSignature(canonical: string): string {
  if (!canonical) return "";
  return [
    ...new Set(canonical.split(" ").filter((token) => /\d/u.test(token))),
  ]
    .sort()
    .join(",");
}

function isNearTypoCanonicalMatch(
  leftCanonical: string,
  rightCanonical: string,
): boolean {
  if (leftCanonical.length < 7 || rightCanonical.length < 7) return false;
  if (
    extractNumericSignature(leftCanonical) !==
    extractNumericSignature(rightCanonical)
  ) {
    return false;
  }
  const leftTokens = leftCanonical.split(" ");
  const rightTokens = rightCanonical.split(" ");
  if (leftTokens.length !== rightTokens.length) return false;

  let diffCount = 0;
  for (let index = 0; index < leftTokens.length; index += 1) {
    const a = leftTokens[index];
    const b = rightTokens[index];
    if (a === b) continue;
    if (Math.max(a.length, b.length) < 6 || Math.min(a.length, b.length) < 5) {
      return false;
    }
    if (damerauLevenshteinDistance(a, b) > 1) return false;
    diffCount += 1;
    if (diffCount > 1) return false;
  }
  return diffCount === 1;
}

export function areMasterRecordNamesSimilar(
  leftName: string,
  rightName: string,
): boolean {
  const leftLookup = normalizeMasterRecordLookupName(leftName);
  const rightLookup = normalizeMasterRecordLookupName(rightName);
  if (!leftLookup || !rightLookup) return false;
  if (leftLookup === rightLookup) return true;

  const leftCanonical = normalizeMasterRecordCanonicalKey(leftName);
  const rightCanonical = normalizeMasterRecordCanonicalKey(rightName);
  if (leftCanonical.length > 0 && leftCanonical === rightCanonical) {
    return true;
  }

  const leftSqueezed = normalizeSqueezedMasterRecordKey(leftName);
  const rightSqueezed = normalizeSqueezedMasterRecordKey(rightName);
  if (leftSqueezed.length > 0 && leftSqueezed === rightSqueezed) {
    return true;
  }

  return isNearTypoCanonicalMatch(leftCanonical, rightCanonical);
}

export type MasterRecordConflictItem = {
  code?: string;
  id?: string;
  name: string;
  status?: string;
};

export function findConflictingMasterRecord<T extends MasterRecordConflictItem>(
  candidateName: string,
  existingRecords: readonly T[],
  ignoreKey?: string,
): T | null {
  const candidateCanonical = normalizeMasterRecordCanonicalKey(candidateName);
  if (!normalizeMasterRecordLookupName(candidateName)) return null;

  for (const existing of existingRecords) {
    const recordKey = existing.code ?? existing.id;
    if (ignoreKey && recordKey === ignoreKey) continue;
    if (areMasterRecordNamesSimilar(candidateName, existing.name)) {
      return existing;
    }
    if (existing.code && candidateCanonical.length > 0) {
      const codeLabel = existing.code.replaceAll("_", " ");
      const codeCanonical = normalizeMasterRecordCanonicalKey(codeLabel);
      if (
        (codeCanonical.length > 0 && codeCanonical === candidateCanonical) ||
        areMasterRecordNamesSimilar(candidateName, codeLabel)
      ) {
        return existing;
      }
    }
  }

  return null;
}

export function formatMasterRecordConflictMessage(
  entityLabel: string,
  existing: MasterRecordConflictItem,
): string {
  const existingLabel = existing.name.trim();
  if (existing.status === "discontinued" || existing.status === "archived") {
    return existingLabel
      ? `A discontinued ${entityLabel} with this or a very similar name ("${existingLabel}") ` +
        "already exists. Reactivate or delete it instead."
      : `A discontinued ${entityLabel} with this name already exists. ` +
        "Reactivate or delete it instead.";
  }
  return existingLabel
    ? `A ${entityLabel} with this or a very similar name ("${existingLabel}") already exists.`
    : `A ${entityLabel} with this name already exists.`;
}

const BUSINESS_DOCUMENT_TOKEN_ALIASES: Record<string, string> = {
  gov: "government",
  govt: "government",
  doc: "document",
  docu: "document",
  documentation: "document",
  cert: "certificate",
  certification: "certificate",
  reg: "registration",
  lic: "license",
  licence: "license",
  identification: "id",
  ident: "id",
  biz: "business",
  brgy: "barangay",
  clr: "clearance",
  auth: "authorization",
  app: "application",
  info: "information",
};

const BUSINESS_DOCUMENT_CONNECTOR_WORDS = new Set([
  "the",
  "a",
  "an",
  "of",
  "for",
  "to",
  "in",
  "on",
  "by",
  "from",
  "with",
  "and",
  "or",
  "issued",
]);

const BUSINESS_DOCUMENT_WRAPPER_WORDS = new Set([
  "document",
  "file",
  "copy",
  "record",
  "paper",
  "paperwork",
  "attachment",
  "upload",
  "submission",
  "requirement",
  "proof",
  "supporting",
  "valid",
  "official",
  "current",
  "updated",
  "latest",
  "original",
  "scanned",
  "digital",
  "certified",
  "true",
]);

const BUSINESS_DOCUMENT_KIND_WORDS = new Set([
  "permit",
  "certificate",
  "license",
  "registration",
  "clearance",
  "id",
  "form",
  "card",
  "letter",
  "application",
  "affidavit",
  "endorsement",
  "accreditation",
  "authorization",
  "approval",
  "pass",
  "badge",
  "receipt",
  "voucher",
  "invoice",
  "statement",
  "report",
  "return",
  "filing",
  "notice",
  "policy",
  "contract",
  "agreement",
  "insurance",
]);

const NON_UMBRELLA_SUBJECT_KEYS = new Set(["other"]);

const SQUEEZED_TOKEN_ALIASES: Record<string, string> = Object.fromEntries(
  Object.entries(BUSINESS_DOCUMENT_TOKEN_ALIASES).map(([key, value]) => [
    squeezeRepeatedLetters(key),
    value,
  ]),
);

const SQUEEZED_WRAPPER_LOOKUP: Record<string, string> = Object.fromEntries(
  [...BUSINESS_DOCUMENT_WRAPPER_WORDS].map((word) => [
    squeezeRepeatedLetters(word),
    word,
  ]),
);

const SQUEEZED_KIND_LOOKUP: Record<string, string> = Object.fromEntries(
  [...BUSINESS_DOCUMENT_KIND_WORDS].map((word) => [
    squeezeRepeatedLetters(word),
    word,
  ]),
);

type BusinessDocumentNameProfile = {
  lookup: string;
  canonical: string;
  normalizedTokens: string[];
  numbers: string[];
  coreTokens: string[];
  coreKey: string;
  squeezedCoreKey: string;
  subjectTokens: string[];
  subjectKey: string;
  squeezedSubjectKey: string;
  kindTokens: string[];
  kindKey: string;
  hasSpecificKind: boolean;
  orSubjectAlternatives: string[];
  squeezedOrSubjectAlternatives: string[];
};

function aliasBusinessDocumentToken(token: string): string {
  const direct = BUSINESS_DOCUMENT_TOKEN_ALIASES[token];
  if (direct) return direct;
  if (
    BUSINESS_DOCUMENT_CONNECTOR_WORDS.has(token) ||
    BUSINESS_DOCUMENT_WRAPPER_WORDS.has(token) ||
    BUSINESS_DOCUMENT_KIND_WORDS.has(token)
  ) {
    return token;
  }
  const squeezed = squeezeRepeatedLetters(
    singularizeMasterRecordToken(squeezeRepeatedLetters(token)),
  );
  if (SQUEEZED_TOKEN_ALIASES[squeezed]) {
    return SQUEEZED_TOKEN_ALIASES[squeezed];
  }
  if (SQUEEZED_WRAPPER_LOOKUP[squeezed]) {
    return SQUEEZED_WRAPPER_LOOKUP[squeezed];
  }
  if (SQUEEZED_KIND_LOOKUP[squeezed]) {
    return SQUEEZED_KIND_LOOKUP[squeezed];
  }
  return token;
}

function buildSqueezedTokenKey(tokens: readonly string[]): string {
  return [
    ...new Set(
      tokens.map((token) =>
        squeezeRepeatedLetters(
          singularizeMasterRecordToken(squeezeRepeatedLetters(token)),
        ),
      ),
    ),
  ]
    .sort()
    .join(" ");
}

function buildBusinessDocumentProfile(raw: string): BusinessDocumentNameProfile {
  const lookup = normalizeMasterRecordLookupName(raw);
  const canonical = normalizeMasterRecordCanonicalKey(raw);
  const canonicalTokens = canonical ? canonical.split(" ") : [];
  const normalizedTokens = canonicalTokens.map(aliasBusinessDocumentToken);
  const numbers = [
    ...new Set(normalizedTokens.filter((token) => /\d/u.test(token))),
  ].sort();

  const coreTokens = [
    ...new Set(
      normalizedTokens.filter(
        (token) =>
          !BUSINESS_DOCUMENT_CONNECTOR_WORDS.has(token) &&
          !BUSINESS_DOCUMENT_WRAPPER_WORDS.has(token),
      ),
    ),
  ].sort();

  const subjectTokens = coreTokens.filter(
    (token) => !BUSINESS_DOCUMENT_KIND_WORDS.has(token),
  );
  const kindTokens = coreTokens.filter((token) =>
    BUSINESS_DOCUMENT_KIND_WORDS.has(token),
  );

  const preprocessedForOr = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/gu, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\b(?:[a-z]\.){2,}/gu, (match) => match.replace(/\./gu, ""))
    .replace(/([\p{L}])['’]s\b/gu, "$1")
    .replace(/([\p{L}])['’](?!\p{L})/gu, "$1");

  let orSubjectAlternatives: string[] = [];
  let squeezedOrSubjectAlternatives: string[] = [];
  if (/\bor\b|\//u.test(preprocessedForOr)) {
    const parts = preprocessedForOr
      .split(/\s+or\s+|\s*\/\s*/u)
      .map((part) => {
        const partCanonical = normalizeMasterRecordCanonicalKey(part);
        const partTokens = partCanonical
          ? partCanonical.split(" ").map(aliasBusinessDocumentToken)
          : [];
        const partSubjects = [
          ...new Set(
            partTokens.filter(
              (token) =>
                !BUSINESS_DOCUMENT_CONNECTOR_WORDS.has(token) &&
                !BUSINESS_DOCUMENT_WRAPPER_WORDS.has(token) &&
                !BUSINESS_DOCUMENT_KIND_WORDS.has(token),
            ),
          ),
        ].sort();
        const key = partSubjects.join(" ");
        return (key.match(/\p{L}/gu) ?? []).length >= 2
          ? {key, squeezedKey: buildSqueezedTokenKey(partSubjects)}
          : null;
      })
      .filter(
        (entry): entry is {key: string; squeezedKey: string} => entry !== null,
      );
    const uniqueParts = [...new Set(parts.map((entry) => entry.key))];
    if (uniqueParts.length >= 2) {
      orSubjectAlternatives = uniqueParts;
      squeezedOrSubjectAlternatives = [
        ...new Set(parts.map((entry) => entry.squeezedKey)),
      ];
    }
  }

  return {
    lookup,
    canonical,
    normalizedTokens,
    numbers,
    coreTokens,
    coreKey: coreTokens.join(" "),
    squeezedCoreKey: buildSqueezedTokenKey(coreTokens),
    subjectTokens,
    subjectKey: subjectTokens.join(" "),
    squeezedSubjectKey: buildSqueezedTokenKey(subjectTokens),
    kindTokens,
    kindKey: kindTokens.join(" "),
    hasSpecificKind: kindTokens.length > 0,
    orSubjectAlternatives,
    squeezedOrSubjectAlternatives,
  };
}

function profilesConflict(
  candidate: BusinessDocumentNameProfile,
  existing: BusinessDocumentNameProfile,
): boolean {
  if (!candidate.lookup || !existing.lookup) return false;
  if (candidate.lookup === existing.lookup) return true;
  if (candidate.canonical.length > 0 && candidate.canonical === existing.canonical) {
    return true;
  }
  if (areMasterRecordNamesSimilar(candidate.lookup, existing.lookup)) {
    return true;
  }
  if (
    candidate.coreKey.length > 0 &&
    (candidate.coreKey === existing.coreKey ||
      (candidate.squeezedCoreKey.length > 0 &&
        candidate.squeezedCoreKey === existing.squeezedCoreKey))
  ) {
    return true;
  }
  if (
    candidate.subjectKey.length > 0 &&
    !NON_UMBRELLA_SUBJECT_KEYS.has(candidate.subjectKey) &&
    !NON_UMBRELLA_SUBJECT_KEYS.has(candidate.squeezedSubjectKey) &&
    (candidate.subjectKey === existing.subjectKey ||
      (candidate.squeezedSubjectKey.length > 0 &&
        candidate.squeezedSubjectKey === existing.squeezedSubjectKey)) &&
    (!candidate.hasSpecificKind || !existing.hasSpecificKind)
  ) {
    return true;
  }
  const kindCompatible =
    !candidate.hasSpecificKind ||
    !existing.hasSpecificKind ||
    candidate.kindKey === existing.kindKey;
  if (kindCompatible) {
    if (
      candidate.subjectKey.length > 0 &&
      (existing.orSubjectAlternatives.includes(candidate.subjectKey) ||
        existing.squeezedOrSubjectAlternatives.includes(
          candidate.squeezedSubjectKey,
        ))
    ) {
      return true;
    }
    if (
      existing.subjectKey.length > 0 &&
      (candidate.orSubjectAlternatives.includes(existing.subjectKey) ||
        candidate.squeezedOrSubjectAlternatives.includes(
          existing.squeezedSubjectKey,
        ))
    ) {
      return true;
    }
  }
  return false;
}

export function assertBusinessDocumentNameSpecificity(
  normalizedName: string,
): void {
  if (normalizedName.length < 4) {
    throw new HttpsError(
      "invalid-argument",
      "Document name must be between 4 and 80 characters.",
    );
  }
  const profile = buildBusinessDocumentProfile(normalizedName);
  if (profile.coreTokens.length === 0) {
    throw new HttpsError(
      "invalid-argument",
      "Enter a more specific document name that identifies the actual " +
        "document (for example, \"Business permit\" or \"Sanitary permit\").",
    );
  }
  if (
    profile.normalizedTokens.length === 1 &&
    BUSINESS_DOCUMENT_KIND_WORDS.has(profile.normalizedTokens[0])
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Enter a more specific document name " +
        "(for example, \"Business permit\" or \"Sanitary permit\").",
    );
  }
}

export type BusinessDocumentConflictRecord = {
  code: string;
  name: string;
  status?: string;
};

export function findConflictingBusinessDocument<
  T extends BusinessDocumentConflictRecord,
>(
  candidateName: string,
  existingDocuments: readonly T[],
  ignoreCode?: string,
): T | null {
  const candidate = buildBusinessDocumentProfile(candidateName);
  if (!candidate.lookup) return null;

  for (const existing of existingDocuments) {
    if (ignoreCode && existing.code === ignoreCode) continue;
    const existingNameProfile = buildBusinessDocumentProfile(existing.name);
    if (profilesConflict(candidate, existingNameProfile)) {
      return existing;
    }
    if (existing.code) {
      const codeLabel = existing.code.replaceAll("_", " ");
      const codeCanonical = normalizeMasterRecordCanonicalKey(codeLabel);
      if (
        (codeCanonical.length > 0 &&
          candidate.canonical.length > 0 &&
          candidate.canonical === codeCanonical) ||
        areMasterRecordNamesSimilar(candidateName, codeLabel)
      ) {
        return existing;
      }
    }
  }

  return null;
}

export function formatBusinessDocumentConflictMessage(
  existing: BusinessDocumentConflictRecord,
): string {
  const existingLabel = existing.name.trim();
  if (existing.status === "discontinued") {
    return existingLabel
      ? `A discontinued business document with this or a very similar name ("${existingLabel}") ` +
        "already exists. Reactivate or delete it instead."
      : "A discontinued business document with this name already exists. " +
        "Reactivate or delete it instead.";
  }
  return existingLabel
    ? `A business document with this or a very similar name ("${existingLabel}") already exists.`
    : "A business document with this name already exists.";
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

function hasBalancedParentheses(value: string): boolean {
  let depth = 0;
  for (const ch of value) {
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0 && !/\(\s*\)/u.test(value);
}

function hasDisallowedRepeatedLetters(value: string): boolean {
  const withoutRomanThree = value.replace(/\biii\b/giu, " ");
  return REPEATED_LETTER_RUN_PATTERN.test(withoutRomanThree);
}

function validateWordShapes(value: string, maxWordLength: number): string | null {
  const tokens = value.split(/[\s&/\-',().]+/u).filter(Boolean);
  for (const token of tokens) {
    if (token.length > maxWordLength) {
      return "contains an unusually long word without spaces.";
    }
    if (/^\p{L}+$/u.test(token) && token.length >= 5) {
      if (!VOWEL_PATTERN.test(token) || SIX_CONSONANTS_PATTERN.test(token)) {
        return "must use recognizable words without random letter sequences.";
      }
    }
  }
  return null;
}

function hasUnusualDoubledLetters(value: string): boolean {
  const tokens = value.split(/[\s&/\-',().]+/u).filter(Boolean);
  for (const token of tokens) {
    if (!/^\p{L}+$/u.test(token)) continue;
    const isShortUppercaseAcronym =
      token.length <= 5 &&
      token === token.toUpperCase() &&
      token !== token.toLowerCase();
    if (isShortUppercaseAcronym) continue;

    const lower = token
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/gu, "")
      .toLowerCase();
    if (/^bbqs?$/u.test(lower) || lower === "hawaii") continue;

    if (/(?:jj|qq|yy)/u.test(lower)) return true;
    if (
      lower.length >= 4 &&
      /(?:aa|bb|cc|dd|gg|hh|ii|kk|mm|nn|pp|rr|uu|vv|ww|xx|[^aeiouy]tt)$/u.test(
        lower,
      )
    ) {
      return true;
    }
    if (
      lower.length >= 4 &&
      /^(?:bb|cc|dd|ff|gg|hh|ii|jj|kk|mm|nn|pp|qq|rr|ss|tt|uu|vv|ww|xx|yy|zz)/u.test(
        lower,
      )
    ) {
      return true;
    }
  }
  return false;
}

export function assertMasterRecordSpelling(
  normalizedName: string,
  fieldName: string,
): void {
  if (hasUnusualDoubledLetters(normalizedName)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} contains unusual repeated letters. Check the spelling.`,
    );
  }
}

export function requireSafeMasterRecordName(
  value: unknown,
  fieldName: string,
  options: {
    minLength: number;
    maxLength: number;
    allowDigits?: boolean;
    maxWordLength?: number;
    skipUnusualDoubles?: boolean;
  },
): string {
  const allowDigits = options.allowDigits ?? false;
  const maxWordLength = options.maxWordLength ?? 22;
  const skipUnusualDoubles = options.skipUnusualDoubles ?? false;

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

  const normalized = value.normalize("NFKC").trim().replace(/\s+/gu, " ");

  if (normalized.length === 0) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} is required.`,
    );
  }

  if (HTML_ANGLE_BRACKET_PATTERN.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} cannot contain angle brackets (< or >).`,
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

  const letterCount = (normalized.match(/\p{L}/gu) ?? []).length;
  const digitCount = (normalized.match(/\p{N}/gu) ?? []).length;

  if (!allowDigits && digitCount > 0) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} cannot contain numbers.`,
    );
  }

  if (letterCount < 2) {
    throw new HttpsError(
      "invalid-argument",
      allowDigits
        ? `${fieldName} must include recognizable words (at least 2 letters), not numbers or symbols only.`
        : `${fieldName} must include at least two letters.`,
    );
  }

  const allowedPattern = allowDigits
    ? TITLED_ALLOWED_CHARS_PATTERN
    : LABEL_ALLOWED_CHARS_PATTERN;

  if (!allowedPattern.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      allowDigits
        ? `${fieldName} can only contain letters, numbers, spaces, and basic punctuation (&, -, /, ', (, ), ,, .).`
        : `${fieldName} can only contain letters, spaces, and basic punctuation (&, -, /, ', (, ), ,).`,
    );
  }

  const startPattern = allowDigits ? /^[\p{L}\p{N}]/u : /^\p{L}/u;
  const endPattern = allowDigits ? /[\p{L}\p{N}).]$/u : /[\p{L})]$/u;
  if (!startPattern.test(normalized) || !endPattern.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      allowDigits
        ? `${fieldName} must start with a letter or number and cannot end with stray punctuation.`
        : `${fieldName} must start with a letter and cannot end with stray punctuation.`,
    );
  }

  if (!hasBalancedParentheses(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} has unmatched or empty parentheses.`,
    );
  }

  if (CONSECUTIVE_PUNCTUATION_PATTERN.test(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} cannot contain repeated punctuation marks.`,
    );
  }

  if (allowDigits) {
    if (REPEATED_DIGIT_RUN_PATTERN.test(normalized)) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} cannot contain four or more identical digits in a row.`,
      );
    }
    if (digitCount >= 6 && digitCount > letterCount) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} contains too many numbers. Enter a clear, readable name.`,
      );
    }
  }

  if (hasDisallowedRepeatedLetters(normalized)) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} cannot contain three or more repeated letters in a row.`,
    );
  }

  if (
    REPEATED_SYLLABLE_PATTERN.test(normalized) ||
    KEYBOARD_MASH_PATTERN.test(normalized)
  ) {
    throw new HttpsError(
      "invalid-argument",
      `Enter a clear, recognizable ${fieldName.toLowerCase()}.`,
    );
  }

  const wordIssue = validateWordShapes(normalized, maxWordLength);
  if (wordIssue) {
    throw new HttpsError(
      "invalid-argument",
      `${fieldName} ${wordIssue}`,
    );
  }

  if (!skipUnusualDoubles) {
    assertMasterRecordSpelling(normalized, fieldName);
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

  const trimmed = value.normalize("NFKC").trim();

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

  if (trimmed.length > 0) {
    const letterCount = (trimmed.match(/\p{L}/gu) ?? []).length;
    if (letterCount < 2) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} must contain readable words, not only numbers or symbols.`,
      );
    }
    if (REPEATED_SPECIAL_SYMBOL_PATTERN.test(trimmed)) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} cannot contain repeated special symbols.`,
      );
    }
    if (REPEATED_TEXT_LETTER_RUN_PATTERN.test(trimmed)) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} cannot contain four or more repeated letters in a row.`,
      );
    }
    if (REPEATED_TEXT_DIGIT_RUN_PATTERN.test(trimmed)) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} cannot contain five or more identical digits in a row.`,
      );
    }
    if (KEYBOARD_MASH_PATTERN.test(trimmed)) {
      throw new HttpsError(
        "invalid-argument",
        `Enter a clear, readable ${fieldName.toLowerCase()}.`,
      );
    }
    const longToken = trimmed
      .split(/\s+/u)
      .find((token) => token.length > 35 && !/^https?:\/\//iu.test(token));
    if (longToken) {
      throw new HttpsError(
        "invalid-argument",
        `${fieldName} contains an unusually long word without spaces.`,
      );
    }
  }

  return trimmed;
}
