"use client";

import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Globe2,
  MapPin,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import {useId, useMemo, useState} from "react";

import {
  LEYTE_FEATURED_SERVICE_AREA_KEYS,
  LEYTE_PROVINCE_SERVICE_AREA,
  PROVIDER_MUNICIPALITY_SERVICE_AREAS,
  formatProviderServiceAreasSummary,
  normalizeEventServiceArea,
  normalizeExistingProviderServiceAreas,
  type ProviderMunicipalityServiceArea,
} from "@feasta/shared-types";

import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {cn} from "@/lib/utils";

const FEATURED_KEY_SET = new Set<string>(LEYTE_FEATURED_SERVICE_AREA_KEYS);

export function ProviderServiceAreaSelector({
  serviceAreas,
  businessCity,
  businessProvince,
  disabled = false,
  error,
  heading = "Areas you serve",
  description = "Choose the cities and municipalities in Leyte where customers can book your services, or select All of Leyte.",
  required = true,
  onChange,
}: {
  serviceAreas: readonly string[];
  businessCity?: string;
  businessProvince?: string;
  disabled?: boolean;
  error?: string;
  heading?: string;
  description?: string;
  required?: boolean;
  onChange: (areas: string[]) => void;
}) {
  const searchId = useId();
  const [searchQuery, setSearchQuery] = useState("");
  const [showAllAreas, setShowAllAreas] = useState(false);

  const normalized = useMemo(
    () => normalizeExistingProviderServiceAreas(serviceAreas),
    [serviceAreas],
  );

  const isProvinceWide = normalized.supported.includes(
    LEYTE_PROVINCE_SERVICE_AREA.label,
  );
  const selectedMunicipalities = useMemo(
    () =>
      isProvinceWide
        ? []
        : normalized.supported.filter(
            (label) => label !== LEYTE_PROVINCE_SERVICE_AREA.label,
          ),
    [isProvinceWide, normalized.supported],
  );

  // Remember the provider's municipality choices if they toggle to "All of Leyte" and back.
  const [savedMunicipalities, setSavedMunicipalities] = useState<string[]>(
    () => selectedMunicipalities,
  );

  const homeMunicipality = useMemo(
    () =>
      businessCity
        ? normalizeEventServiceArea(businessCity, businessProvince)
        : null,
    [businessCity, businessProvince],
  );

  const selectedSet = useMemo(
    () => new Set<string>(selectedMunicipalities),
    [selectedMunicipalities],
  );

  const quickPickAreas = useMemo(() => {
    const items: ProviderMunicipalityServiceArea[] = [];
    const seen = new Set<string>();
    if (homeMunicipality) {
      items.push(homeMunicipality);
      seen.add(homeMunicipality.key);
    }
    for (const key of LEYTE_FEATURED_SERVICE_AREA_KEYS) {
      if (seen.has(key)) continue;
      const found = PROVIDER_MUNICIPALITY_SERVICE_AREAS.find(
        (area) => area.key === key,
      );
      if (found) {
        items.push(found);
        seen.add(found.key);
      }
    }
    return items;
  }, [homeMunicipality]);

  const filteredAreas = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase("en-US");
    if (!query) {
      return showAllAreas ? [...PROVIDER_MUNICIPALITY_SERVICE_AREAS] : quickPickAreas;
    }
    return PROVIDER_MUNICIPALITY_SERVICE_AREAS.filter((area) => {
      const searchable = [area.city, area.label, ...area.aliases]
        .join(" ")
        .toLocaleLowerCase("en-US");
      return searchable.includes(query);
    });
  }, [quickPickAreas, searchQuery, showAllAreas]);

  function selectProvinceWide() {
    if (disabled) return;
    if (selectedMunicipalities.length > 0) {
      setSavedMunicipalities(selectedMunicipalities);
    }
    onChange([LEYTE_PROVINCE_SERVICE_AREA.label]);
  }

  function selectSpecificMunicipalities() {
    if (disabled) return;
    const restored =
      savedMunicipalities.length > 0
        ? savedMunicipalities
        : homeMunicipality
          ? [homeMunicipality.label]
          : [];
    onChange(restored);
  }

  function toggleMunicipality(area: ProviderMunicipalityServiceArea) {
    if (disabled) return;
    const current = isProvinceWide ? [] : [...selectedMunicipalities];
    const next = current.includes(area.label)
      ? current.filter((item) => item !== area.label)
      : [...current, area.label];
    setSavedMunicipalities(next);
    onChange(next);
  }

  function removeArea(label: string) {
    if (disabled) return;
    const next = selectedMunicipalities.filter((item) => item !== label);
    setSavedMunicipalities(next);
    onChange(next);
  }

  function removeUnsupportedLegacyAreas() {
    if (disabled) return;
    if (isProvinceWide) {
      onChange([LEYTE_PROVINCE_SERVICE_AREA.label]);
      return;
    }
    onChange([...selectedMunicipalities]);
  }

  const summary = formatProviderServiceAreasSummary(
    isProvinceWide ? [LEYTE_PROVINCE_SERVICE_AREA.label] : selectedMunicipalities,
    5,
  );

  return (
    <section
      className="grid gap-4 rounded-2xl border border-input bg-card p-4 sm:p-5"
      aria-label={heading}
    >
      <div>
        <h3 className="text-base font-bold text-foreground">
          {heading}
          {required ? <span className="text-destructive"> *</span> : null}
        </h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">
          {description}
        </p>
      </div>

      {/* Coverage mode: specific Leyte LGUs vs whole province */}
      <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="Service coverage scope">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!isProvinceWide}
          onClick={selectSpecificMunicipalities}
          className={cn(
            "flex cursor-pointer gap-3 rounded-xl border p-3.5 text-left transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            !isProvinceWide
              ? "border-primary bg-secondary"
              : "border-input hover:bg-secondary/40",
            disabled && "cursor-not-allowed opacity-70",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
              !isProvinceWide
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-card",
            )}
          >
            {!isProvinceWide ? <Check className="size-3" /> : null}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-bold text-foreground">
              <MapPin aria-hidden="true" className="size-4 text-primary" />
              Selected cities &amp; municipalities
            </span>
            <span className="mt-1 block text-xs leading-5 text-muted-foreground">
              Pick the exact Leyte cities or municipalities you accept bookings in.
            </span>
          </span>
        </button>

        <button
          type="button"
          disabled={disabled}
          aria-pressed={isProvinceWide}
          onClick={selectProvinceWide}
          className={cn(
            "flex cursor-pointer gap-3 rounded-xl border p-3.5 text-left transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            isProvinceWide
              ? "border-primary bg-secondary"
              : "border-input hover:bg-secondary/40",
            disabled && "cursor-not-allowed opacity-70",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
              isProvinceWide
                ? "border-primary bg-primary text-primary-foreground"
                : "border-input bg-card",
            )}
          >
            {isProvinceWide ? <Check className="size-3" /> : null}
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 font-bold text-foreground">
              <Globe2 aria-hidden="true" className="size-4 text-primary" />
              All of Leyte
            </span>
            <span className="mt-1 block text-xs leading-5 text-muted-foreground">
              Accept bookings across all 43 cities and municipalities in Leyte.
            </span>
          </span>
        </button>
      </div>

      {normalized.unsupported.length > 0 ? (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
            <div>
              <p className="font-bold">Unrecognized legacy areas found</p>
              <p className="mt-0.5 text-xs leading-5 text-muted-foreground">
                Remove or replace: {normalized.unsupported.join(", ")}. Select official Leyte cities or municipalities below so customers can verify coverage.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="compact"
            disabled={disabled}
            onClick={removeUnsupportedLegacyAreas}
            className="shrink-0"
          >
            Remove unrecognized
          </Button>
        </div>
      ) : null}

      {!isProvinceWide ? (
        <div className="grid gap-3">
          <div>
            <label
              htmlFor={searchId}
              className="mb-2 block text-sm font-bold text-foreground"
            >
              Search cities or municipalities in Leyte
            </label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                id={searchId}
                value={searchQuery}
                disabled={disabled}
                placeholder="Search e.g. Ormoc City, Kananga, Albuera, Baybay, Tacloban..."
                className="pl-10 pr-10"
                onChange={(event) => setSearchQuery(event.target.value)}
              />
              {searchQuery ? (
                <button
                  type="button"
                  disabled={disabled}
                  aria-label="Clear service area search"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X aria-hidden="true" className="size-4" />
                </button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-muted-foreground">
              {searchQuery.trim()
                ? `${filteredAreas.length} matching ${filteredAreas.length === 1 ? "area" : "areas"} in Leyte`
                : showAllAreas
                  ? `Showing all ${PROVIDER_MUNICIPALITY_SERVICE_AREAS.length} cities & municipalities in Leyte`
                  : "Popular areas in Leyte"}
            </p>
            {!searchQuery.trim() ? (
              <button
                type="button"
                disabled={disabled}
                onClick={() => setShowAllAreas((current) => !current)}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-bold text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {showAllAreas ? (
                  <>
                    Show fewer
                    <ChevronUp aria-hidden="true" className="size-3.5" />
                  </>
                ) : (
                  <>
                    Browse all 43 Leyte areas
                    <ChevronDown aria-hidden="true" className="size-3.5" />
                  </>
                )}
              </button>
            ) : null}
          </div>

          {filteredAreas.length > 0 ? (
            <div
              className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3"
              role="group"
              aria-label="Leyte cities and municipalities"
            >
              {filteredAreas.map((area) => {
                const checked = selectedSet.has(area.label);
                const isHome = homeMunicipality?.key === area.key;
                const isFeatured = FEATURED_KEY_SET.has(area.key);
                return (
                  <button
                    key={area.key}
                    type="button"
                    disabled={disabled}
                    aria-pressed={checked}
                    onClick={() => toggleMunicipality(area)}
                    className={cn(
                      "flex min-h-11 items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition-colors",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      checked
                        ? "border-primary bg-secondary text-foreground"
                        : "border-input bg-background text-foreground hover:bg-secondary/50",
                      disabled && "cursor-not-allowed opacity-70",
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "grid size-5 shrink-0 place-items-center rounded-md border",
                        checked
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-input bg-card",
                      )}
                    >
                      {checked ? <Check className="size-3.5" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {area.city}
                      {isHome ? (
                        <span className="ml-1 text-[11px] font-bold text-primary">
                          (Home)
                        </span>
                      ) : !isFeatured && area.kind === "city" ? (
                        <span className="ml-1 text-[11px] text-muted-foreground">
                          City
                        </span>
                      ) : null}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-input bg-secondary/30 p-3 text-sm text-muted-foreground">
              No Leyte city or municipality matched &ldquo;{searchQuery.trim()}&rdquo;. Check the spelling or clear your search to browse all 43 areas.
            </p>
          )}

          {selectedMunicipalities.length > 0 ? (
            <div className="grid gap-2 border-t border-input/70 pt-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-foreground">
                  Selected service areas ({selectedMunicipalities.length})
                </p>
                {selectedMunicipalities.length > 1 ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSavedMunicipalities([]);
                      onChange([]);
                    }}
                    className="text-xs font-semibold text-muted-foreground underline hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Clear all
                  </button>
                ) : null}
              </div>
              <div
                className="flex flex-wrap gap-2"
                aria-label="Selected service areas"
              >
                {selectedMunicipalities.map((area) => (
                  <span
                    key={area}
                    className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-full border border-primary/25 bg-secondary px-3 py-1 text-xs font-semibold text-foreground"
                  >
                    <MapPin
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-primary"
                    />
                    <span className="break-words">{area}</span>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={`Remove ${area}`}
                      onClick={() => removeArea(area)}
                      className="grid size-5 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : summary ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-success/30 bg-success-subtle px-3.5 py-3 text-xs leading-5 text-foreground">
          <CheckCircle2
            aria-hidden="true"
            className="mt-0.5 size-4 shrink-0 text-success"
          />
          <div>
            <p className="font-bold">
              {isProvinceWide
                ? "Customers anywhere in Leyte (all 43 cities & municipalities) can book you."
                : `Customers can book you for events in: ${summary}.`}
            </p>
            <p className="mt-0.5 text-muted-foreground">
              Events outside your covered areas are blocked before submission so you avoid out-of-coverage booking requests.
            </p>
          </div>
        </div>
      ) : (
        <p className="text-xs font-semibold text-muted-foreground">
          No service areas selected yet. Choose at least one city or municipality in Leyte, or select All of Leyte.
        </p>
      )}
    </section>
  );
}
