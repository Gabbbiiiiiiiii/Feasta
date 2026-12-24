type MunicipalitySeed = {
  readonly key: string;
  readonly city: string;
  readonly kind: "city" | "municipality";
  readonly label?: string;
  readonly aliases?: readonly string[];
};

const LEYTE_PROVINCE = "Leyte" as const;

export const LEYTE_PROVINCE_SERVICE_AREA = {
  key: "province:leyte",
  scope: "province",
  kind: "province",
  city: null,
  province: LEYTE_PROVINCE,
  label: "All of Leyte",
  aliases: [
    "All of Leyte",
    "Whole Leyte",
    "Entire Leyte",
    "Leyte Province",
    "Province of Leyte",
    "Leyte (Province)",
    "Leyte",
  ],
} as const;

export const PROVIDER_MUNICIPALITY_SERVICE_AREAS = [
  {
    key: "abuyog|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Abuyog",
    province: LEYTE_PROVINCE,
    label: "Abuyog, Leyte",
    aliases: ["Abuyog", "Municipality of Abuyog"],
  },
  {
    key: "alangalang|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Alangalang",
    province: LEYTE_PROVINCE,
    label: "Alangalang, Leyte",
    aliases: ["Alangalang", "Municipality of Alangalang"],
  },
  {
    key: "albuera|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Albuera",
    province: LEYTE_PROVINCE,
    label: "Albuera, Leyte",
    aliases: ["Albuera", "Municipality of Albuera"],
  },
  {
    key: "babatngon|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Babatngon",
    province: LEYTE_PROVINCE,
    label: "Babatngon, Leyte",
    aliases: ["Babatngon", "Municipality of Babatngon"],
  },
  {
    key: "barugo|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Barugo",
    province: LEYTE_PROVINCE,
    label: "Barugo, Leyte",
    aliases: ["Barugo", "Municipality of Barugo"],
  },
  {
    key: "bato|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Bato",
    province: LEYTE_PROVINCE,
    label: "Bato, Leyte",
    aliases: ["Bato", "Municipality of Bato"],
  },
  {
    key: "baybay-city|leyte",
    scope: "municipality",
    kind: "city",
    city: "Baybay City",
    province: LEYTE_PROVINCE,
    label: "Baybay City, Leyte",
    aliases: ["Baybay", "Baybay City", "City of Baybay"],
  },
  {
    key: "burauen|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Burauen",
    province: LEYTE_PROVINCE,
    label: "Burauen, Leyte",
    aliases: ["Burauen", "Municipality of Burauen"],
  },
  {
    key: "calubian|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Calubian",
    province: LEYTE_PROVINCE,
    label: "Calubian, Leyte",
    aliases: ["Calubian", "Municipality of Calubian"],
  },
  {
    key: "capoocan|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Capoocan",
    province: LEYTE_PROVINCE,
    label: "Capoocan, Leyte",
    aliases: ["Capoocan", "Municipality of Capoocan"],
  },
  {
    key: "carigara|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Carigara",
    province: LEYTE_PROVINCE,
    label: "Carigara, Leyte",
    aliases: ["Carigara", "Municipality of Carigara"],
  },
  {
    key: "dagami|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Dagami",
    province: LEYTE_PROVINCE,
    label: "Dagami, Leyte",
    aliases: ["Dagami", "Municipality of Dagami"],
  },
  {
    key: "dulag|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Dulag",
    province: LEYTE_PROVINCE,
    label: "Dulag, Leyte",
    aliases: ["Dulag", "Municipality of Dulag"],
  },
  {
    key: "hilongos|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Hilongos",
    province: LEYTE_PROVINCE,
    label: "Hilongos, Leyte",
    aliases: ["Hilongos", "Municipality of Hilongos"],
  },
  {
    key: "hindang|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Hindang",
    province: LEYTE_PROVINCE,
    label: "Hindang, Leyte",
    aliases: ["Hindang", "Municipality of Hindang"],
  },
  {
    key: "inopacan|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Inopacan",
    province: LEYTE_PROVINCE,
    label: "Inopacan, Leyte",
    aliases: ["Inopacan", "Municipality of Inopacan"],
  },
  {
    key: "isabel|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Isabel",
    province: LEYTE_PROVINCE,
    label: "Isabel, Leyte",
    aliases: ["Isabel", "Municipality of Isabel"],
  },
  {
    key: "jaro|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Jaro",
    province: LEYTE_PROVINCE,
    label: "Jaro, Leyte",
    aliases: ["Jaro", "Municipality of Jaro"],
  },
  {
    key: "javier|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Javier",
    province: LEYTE_PROVINCE,
    label: "Javier, Leyte",
    aliases: ["Javier", "Javier (Bugho)", "Bugho", "Municipality of Javier"],
  },
  {
    key: "julita|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Julita",
    province: LEYTE_PROVINCE,
    label: "Julita, Leyte",
    aliases: ["Julita", "Municipality of Julita"],
  },
  {
    key: "kananga|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Kananga",
    province: LEYTE_PROVINCE,
    label: "Kananga, Leyte",
    aliases: ["Kananga", "Municipality of Kananga"],
  },
  {
    key: "la-paz|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "La Paz",
    province: LEYTE_PROVINCE,
    label: "La Paz, Leyte",
    aliases: ["La Paz", "LaPaz", "Municipality of La Paz"],
  },
  {
    key: "leyte-municipality|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Leyte (Municipality)",
    province: LEYTE_PROVINCE,
    label: "Leyte (Municipality), Leyte",
    aliases: [
      "Leyte (Municipality)",
      "Municipality of Leyte",
      "Leyte Municipality",
      "Leyte, Leyte",
    ],
  },
  {
    key: "macarthur|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "MacArthur",
    province: LEYTE_PROVINCE,
    label: "MacArthur, Leyte",
    aliases: ["MacArthur", "Mac Arthur", "Municipality of MacArthur"],
  },
  {
    key: "mahaplag|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Mahaplag",
    province: LEYTE_PROVINCE,
    label: "Mahaplag, Leyte",
    aliases: ["Mahaplag", "Municipality of Mahaplag"],
  },
  {
    key: "matag-ob|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Matag-ob",
    province: LEYTE_PROVINCE,
    label: "Matag-ob, Leyte",
    aliases: ["Matag-ob", "Matagob", "Matag ob", "Municipality of Matag-ob"],
  },
  {
    key: "matalom|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Matalom",
    province: LEYTE_PROVINCE,
    label: "Matalom, Leyte",
    aliases: ["Matalom", "Municipality of Matalom"],
  },
  {
    key: "mayorga|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Mayorga",
    province: LEYTE_PROVINCE,
    label: "Mayorga, Leyte",
    aliases: ["Mayorga", "Municipality of Mayorga"],
  },
  {
    key: "merida|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Merida",
    province: LEYTE_PROVINCE,
    label: "Merida, Leyte",
    aliases: ["Merida", "Municipality of Merida"],
  },
  {
    key: "ormoc-city|leyte",
    scope: "municipality",
    kind: "city",
    city: "Ormoc City",
    province: LEYTE_PROVINCE,
    label: "Ormoc City, Leyte",
    aliases: ["Ormoc", "Ormoc City", "City of Ormoc"],
  },
  {
    key: "palo|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Palo",
    province: LEYTE_PROVINCE,
    label: "Palo, Leyte",
    aliases: ["Palo", "Municipality of Palo"],
  },
  {
    key: "palompon|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Palompon",
    province: LEYTE_PROVINCE,
    label: "Palompon, Leyte",
    aliases: ["Palompon", "Municipality of Palompon"],
  },
  {
    key: "pastrana|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Pastrana",
    province: LEYTE_PROVINCE,
    label: "Pastrana, Leyte",
    aliases: ["Pastrana", "Municipality of Pastrana"],
  },
  {
    key: "san-isidro|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "San Isidro",
    province: LEYTE_PROVINCE,
    label: "San Isidro, Leyte",
    aliases: ["San Isidro", "Municipality of San Isidro"],
  },
  {
    key: "san-miguel|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "San Miguel",
    province: LEYTE_PROVINCE,
    label: "San Miguel, Leyte",
    aliases: ["San Miguel", "Municipality of San Miguel"],
  },
  {
    key: "santa-fe|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Santa Fe",
    province: LEYTE_PROVINCE,
    label: "Santa Fe, Leyte",
    aliases: ["Santa Fe", "Sta. Fe", "Sta Fe", "Municipality of Santa Fe"],
  },
  {
    key: "tabango|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Tabango",
    province: LEYTE_PROVINCE,
    label: "Tabango, Leyte",
    aliases: ["Tabango", "Municipality of Tabango"],
  },
  {
    key: "tabontabon|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Tabontabon",
    province: LEYTE_PROVINCE,
    label: "Tabontabon, Leyte",
    aliases: [
      "Tabontabon",
      "Tabon-tabon",
      "Tabon Tabon",
      "Municipality of Tabontabon",
    ],
  },
  {
    key: "tacloban-city|leyte",
    scope: "municipality",
    kind: "city",
    city: "Tacloban City",
    province: LEYTE_PROVINCE,
    label: "Tacloban City, Leyte",
    aliases: ["Tacloban", "Tacloban City", "City of Tacloban"],
  },
  {
    key: "tanauan|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Tanauan",
    province: LEYTE_PROVINCE,
    label: "Tanauan, Leyte",
    aliases: ["Tanauan", "Municipality of Tanauan"],
  },
  {
    key: "tolosa|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Tolosa",
    province: LEYTE_PROVINCE,
    label: "Tolosa, Leyte",
    aliases: ["Tolosa", "Municipality of Tolosa"],
  },
  {
    key: "tunga|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Tunga",
    province: LEYTE_PROVINCE,
    label: "Tunga, Leyte",
    aliases: ["Tunga", "Municipality of Tunga"],
  },
  {
    key: "villaba|leyte",
    scope: "municipality",
    kind: "municipality",
    city: "Villaba",
    province: LEYTE_PROVINCE,
    label: "Villaba, Leyte",
    aliases: ["Villaba", "Municipality of Villaba"],
  },
] as const satisfies readonly (MunicipalitySeed & {
  readonly scope: "municipality";
  readonly province: typeof LEYTE_PROVINCE;
  readonly label: string;
  readonly aliases: readonly string[];
})[];

export const PROVIDER_PROVINCE_SERVICE_AREAS = [
  LEYTE_PROVINCE_SERVICE_AREA,
] as const;

export const PROVIDER_SERVICE_AREAS = [
  ...PROVIDER_MUNICIPALITY_SERVICE_AREAS,
  ...PROVIDER_PROVINCE_SERVICE_AREAS,
] as const;

export const LEYTE_FEATURED_SERVICE_AREA_KEYS = [
  "ormoc-city|leyte",
  "albuera|leyte",
  "kananga|leyte",
  "isabel|leyte",
  "merida|leyte",
  "matag-ob|leyte",
  "palompon|leyte",
  "baybay-city|leyte",
  "tacloban-city|leyte",
  "palo|leyte",
] as const;

export type ProviderMunicipalityServiceArea =
  (typeof PROVIDER_MUNICIPALITY_SERVICE_AREAS)[number];
export type ProviderProvinceServiceArea =
  (typeof PROVIDER_PROVINCE_SERVICE_AREAS)[number];
export type ProviderServiceArea = (typeof PROVIDER_SERVICE_AREAS)[number];
export type ProviderMunicipalityServiceAreaKey =
  ProviderMunicipalityServiceArea["key"];
export type ProviderServiceAreaKey = ProviderServiceArea["key"];
export type ProviderServiceAreaLabel = ProviderServiceArea["label"];
export type ProviderServiceAreaScope = "municipality" | "province";

export type CanonicalProviderServiceAreasResult = {
  valid: boolean;
  scope: ProviderServiceAreaScope;
  serviceAreas: ProviderServiceAreaLabel[];
  serviceAreaKeys: ProviderServiceAreaKey[];
  unsupported: string[];
};

export type ServiceAreaCoverageResult =
  | {
      status: "covered";
      eventArea: ProviderMunicipalityServiceArea;
      providerAreas: readonly ProviderServiceAreaLabel[];
      providerAreaKeys: readonly ProviderServiceAreaKey[];
      matchedBy: "municipality" | "province";
    }
  | {
      status: "out_of_coverage";
      eventArea: ProviderMunicipalityServiceArea;
      providerAreas: readonly ProviderServiceAreaLabel[];
      providerAreaKeys: readonly ProviderServiceAreaKey[];
    }
  | {
      status: "unrecognized_event_area";
      eventArea: null;
      providerAreas: readonly ProviderServiceAreaLabel[];
      providerAreaKeys: readonly ProviderServiceAreaKey[];
    }
  | {
      status: "provider_areas_unconfigured";
      eventArea: ProviderMunicipalityServiceArea | null;
      providerAreas: readonly ProviderServiceAreaLabel[];
      providerAreaKeys: readonly ProviderServiceAreaKey[];
    };

const normalizeLookupValue = (value: string): string =>
  value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/[‐‑–—]/gu, "-")
    .replace(/\s+/gu, " ")
    .replace(/\s*,\s*/gu, ",");

const stripRegionalCountrySuffixes = (value: string): string =>
  value
    .replace(/(?:,(?:philippines|ph|phl))+$/iu, "")
    .replace(/(?:,(?:eastern visayas|region viii|region 8))+$/iu, "")
    .replace(/,province of leyte$/iu, ",leyte");

const SERVICE_AREA_BY_KEY = new Map<ProviderServiceAreaKey, ProviderServiceArea>(
  PROVIDER_SERVICE_AREAS.map((area) => [area.key, area]),
);

const SERVICE_AREA_LOOKUP = new Map<string, ProviderServiceArea>();

for (const area of PROVIDER_MUNICIPALITY_SERVICE_AREAS) {
  const candidates = [area.key, area.label, area.city, ...area.aliases];
  for (const candidate of candidates) {
    const normalized = normalizeLookupValue(candidate);
    // Avoid letting bare "leyte" claim the municipality; bare "leyte" maps to province:leyte.
    if (normalized !== "leyte") {
      SERVICE_AREA_LOOKUP.set(normalized, area);
    }
    if (!normalized.includes(",")) {
      SERVICE_AREA_LOOKUP.set(
        normalizeLookupValue(`${candidate}, ${area.province}`),
        area,
      );
    }
  }
}

for (const area of PROVIDER_PROVINCE_SERVICE_AREAS) {
  const candidates = [area.key, area.label, ...area.aliases];
  for (const candidate of candidates) {
    SERVICE_AREA_LOOKUP.set(normalizeLookupValue(candidate), area);
  }
}

export function getProviderServiceAreaByKey(
  key: unknown,
): ProviderServiceArea | null {
  if (typeof key !== "string") return null;
  return SERVICE_AREA_BY_KEY.get(key as ProviderServiceAreaKey) ?? null;
}

/**
 * Resolves a supported Leyte city/municipality OR province-wide ("All of Leyte")
 * area without relying on maps or substring matching.
 * Conflicting provinces (e.g. "Ormoc City, Cebu") always return null.
 */
export function normalizeProviderServiceArea(
  value: unknown,
  province?: unknown,
): ProviderServiceArea | null {
  if (typeof value !== "string" || value.length > 180) return null;
  if (province !== undefined && typeof province !== "string") return null;
  if (typeof province === "string" && province.length > 100) return null;

  const trimmedValue = value.trim();
  if (!trimmedValue) return null;

  const trimmedProvince = typeof province === "string" ? province.trim() : "";
  const combinedRaw = trimmedProvince
    ? `${trimmedValue}, ${trimmedProvince}`
    : trimmedValue;

  const directNormalized = normalizeLookupValue(combinedRaw);
  const directHit = SERVICE_AREA_LOOKUP.get(directNormalized);
  if (directHit) return directHit;

  const stripped = stripRegionalCountrySuffixes(directNormalized);
  if (stripped !== directNormalized) {
    const strippedHit = SERVICE_AREA_LOOKUP.get(stripped);
    if (strippedHit) return strippedHit;
  }

  // Handle Google Maps geocoder returning { city: "Ormoc City, Leyte", province: "Leyte" }
  // or { city: "Ormoc City", province: "Eastern Visayas" } without hiding conflicting provinces.
  if (trimmedProvince) {
    const normalizedProvince = stripRegionalCountrySuffixes(
      normalizeLookupValue(trimmedProvince),
    );
    const provinceIsRegionOnly =
      normalizedProvince === "" ||
      normalizedProvince === "eastern visayas" ||
      normalizedProvince === "region viii" ||
      normalizedProvince === "region 8" ||
      normalizedProvince === "philippines" ||
      normalizedProvince === "ph" ||
      normalizedProvince === "phl";
    const provinceIsLeyte =
      normalizedProvince === "leyte" ||
      normalizedProvince === "province of leyte" ||
      normalizedProvince === "leyte province";

    if (!provinceIsRegionOnly && !provinceIsLeyte) {
      return null;
    }

    const strippedValue = stripRegionalCountrySuffixes(
      normalizeLookupValue(trimmedValue),
    );
    if (provinceIsLeyte && strippedValue === "leyte") {
      return SERVICE_AREA_LOOKUP.get("leyte,leyte") ?? null;
    }

    const valueHit = SERVICE_AREA_LOOKUP.get(strippedValue);
    if (valueHit && valueHit.province === LEYTE_PROVINCE) {
      return valueHit;
    }
  }

  return null;
}

/**
 * Resolves a customer's event location to a concrete Leyte city/municipality.
 * Province-wide labels ("All of Leyte") are rejected here because an event
 * occurs in a specific city or municipality.
 */
export function normalizeEventServiceArea(
  value: unknown,
  province?: unknown,
): ProviderMunicipalityServiceArea | null {
  const resolved = normalizeProviderServiceArea(value, province);
  if (!resolved || resolved.scope !== "municipality") return null;
  return resolved;
}

export function normalizeExistingProviderServiceAreas(value: unknown): {
  supported: ProviderServiceAreaLabel[];
  unsupported: string[];
} {
  if (!Array.isArray(value)) return {supported: [], unsupported: []};

  const supported: ProviderServiceAreaLabel[] = [];
  const unsupported: string[] = [];
  const seen = new Set<ProviderServiceAreaKey>();

  for (const item of value) {
    const area = normalizeProviderServiceArea(item);
    if (area) {
      if (!seen.has(area.key)) {
        seen.add(area.key);
        supported.push(area.label);
      }
      continue;
    }
    if (typeof item === "string") {
      const legacy = item.trim();
      if (legacy && legacy.length <= 100 && !unsupported.includes(legacy)) {
        unsupported.push(legacy);
      }
    }
  }

  return {supported, unsupported};
}

export function canonicalizeProviderServiceAreas(
  value: unknown,
): CanonicalProviderServiceAreasResult {
  if (!Array.isArray(value)) {
    return {
      valid: false,
      scope: "municipality",
      serviceAreas: [],
      serviceAreaKeys: [],
      unsupported: [],
    };
  }

  const seen = new Set<ProviderServiceAreaKey>();
  const serviceAreas: ProviderServiceAreaLabel[] = [];
  const serviceAreaKeys: ProviderServiceAreaKey[] = [];
  const unsupported: string[] = [];
  let hasProvinceWide = false;

  for (const item of value) {
    const area = normalizeProviderServiceArea(item);
    if (!area) {
      if (typeof item === "string" && item.trim()) {
        unsupported.push(item.trim().slice(0, 100));
      } else {
        unsupported.push(String(item));
      }
      continue;
    }
    if (area.scope === "province") {
      hasProvinceWide = true;
    }
    if (!seen.has(area.key)) {
      seen.add(area.key);
      serviceAreas.push(area.label);
      serviceAreaKeys.push(area.key);
    }
  }

  if (unsupported.length > 0 || serviceAreaKeys.length === 0) {
    return {
      valid: false,
      scope: hasProvinceWide ? "province" : "municipality",
      serviceAreas,
      serviceAreaKeys,
      unsupported,
    };
  }

  if (hasProvinceWide) {
    return {
      valid: true,
      scope: "province",
      serviceAreas: [LEYTE_PROVINCE_SERVICE_AREA.label],
      serviceAreaKeys: [LEYTE_PROVINCE_SERVICE_AREA.key],
      unsupported: [],
    };
  }

  return {
    valid: true,
    scope: "municipality",
    serviceAreas,
    serviceAreaKeys,
    unsupported: [],
  };
}

export function resolveProviderServiceAreaEntries(
  serviceAreas: unknown,
  serviceAreaKeys?: unknown,
): {
  keys: ProviderServiceAreaKey[];
  labels: ProviderServiceAreaLabel[];
  scope: ProviderServiceAreaScope | null;
} {
  const resolved: ProviderServiceArea[] = [];
  const seen = new Set<ProviderServiceAreaKey>();
  const sources = [
    ...(Array.isArray(serviceAreaKeys) ? serviceAreaKeys : []),
    ...(Array.isArray(serviceAreas) ? serviceAreas : []),
  ];

  for (const item of sources) {
    const area =
      getProviderServiceAreaByKey(item) ?? normalizeProviderServiceArea(item);
    if (!area || seen.has(area.key)) continue;
    seen.add(area.key);
    resolved.push(area);
  }

  if (resolved.length === 0) {
    return {keys: [], labels: [], scope: null};
  }

  if (resolved.some((area) => area.scope === "province")) {
    return {
      keys: [LEYTE_PROVINCE_SERVICE_AREA.key],
      labels: [LEYTE_PROVINCE_SERVICE_AREA.label],
      scope: "province",
    };
  }

  return {
    keys: resolved.map((area) => area.key),
    labels: resolved.map((area) => area.label),
    scope: "municipality",
  };
}

export function providerQueryAreaKeysForEventArea(
  eventArea: ProviderMunicipalityServiceArea,
): readonly ProviderServiceAreaKey[] {
  return [eventArea.key, LEYTE_PROVINCE_SERVICE_AREA.key];
}

export function evaluateProviderServiceAreaCoverage(
  providerAreas: unknown,
  eventLocation: unknown,
  eventProvince?: unknown,
  providerAreaKeys?: unknown,
): ServiceAreaCoverageResult {
  const {keys, labels} = resolveProviderServiceAreaEntries(
    providerAreas,
    providerAreaKeys,
  );
  const eventArea = normalizeEventServiceArea(eventLocation, eventProvince);

  if (keys.length === 0) {
    return {
      status: "provider_areas_unconfigured",
      eventArea,
      providerAreas: [],
      providerAreaKeys: [],
    };
  }

  if (!eventArea) {
    return {
      status: "unrecognized_event_area",
      eventArea: null,
      providerAreas: labels,
      providerAreaKeys: keys,
    };
  }

  if (keys.includes(LEYTE_PROVINCE_SERVICE_AREA.key)) {
    return {
      status: "covered",
      eventArea,
      providerAreas: labels,
      providerAreaKeys: keys,
      matchedBy: "province",
    };
  }

  if (keys.includes(eventArea.key)) {
    return {
      status: "covered",
      eventArea,
      providerAreas: labels,
      providerAreaKeys: keys,
      matchedBy: "municipality",
    };
  }

  return {
    status: "out_of_coverage",
    eventArea,
    providerAreas: labels,
    providerAreaKeys: keys,
  };
}

export function formatProviderServiceAreasSummary(
  areas: readonly string[],
  maxVisible = 3,
): string | null {
  const {labels} = resolveProviderServiceAreaEntries(areas);
  const items =
    labels.length > 0
      ? labels.map((label) =>
          label === LEYTE_PROVINCE_SERVICE_AREA.label
            ? label
            : label.replace(/,\s*Leyte$/u, ""),
        )
      : areas.map((area) => area.trim()).filter(Boolean);

  if (items.length === 0) return null;
  if (items.includes(LEYTE_PROVINCE_SERVICE_AREA.label)) {
    return LEYTE_PROVINCE_SERVICE_AREA.label;
  }
  if (items.length <= maxVisible) {
    return items.join(", ");
  }
  return `${items.slice(0, maxVisible).join(", ")} +${items.length - maxVisible} more`;
}
