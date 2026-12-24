"use client";

import {LocateFixed, Maximize2, Minimize2} from "lucide-react";
import {useEffect, useRef, useState} from "react";

import {Button} from "@/components/ui/button";
import {
  reverseGeocodeEventVenue,
} from "@/lib/customer/planning/event-venue-client";

type Coordinates = {
  latitude: number;
  longitude: number;
};

type ResolvedLocation = {
  address: string;
  city: string;
  province: string;
  latitude: number;
  longitude: number;
};

const ORMOC_CENTER: Coordinates = {
  latitude: 11.005,
  longitude: 124.6075,
};

const TARGET_ACCURACY_METERS = 20;
const REFINEMENT_WINDOW_MS = 5_000;
const GEOLOCATION_TIMEOUT_MS = 15_000;

function normalizeAccuracyMeters(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function zoomForAccuracy(accuracyMeters: number | null): number {
  if (accuracyMeters === null || accuracyMeters <= 50) return 18;
  if (accuracyMeters <= 200) return 17;
  if (accuracyMeters <= 800) return 15;
  return 14;
}

let mapsConfigured = false;

export function ProviderBusinessLocationMap({
  initialCoordinates,
  disabled,
  onConfirm,
  onCancel,
  ariaLabel = "Adjust business location map",
  markerTitle = "Business location",
  pinHint = "Click the map to place the red pin on your exact business location. Click another point to adjust it.",
  compact = false,
  expandable = false,
  previewOnly = false,
  locateLabel = "Locate me",
  unavailableMessage = "Search for your address instead.",
}: {
  initialCoordinates: Coordinates | null;
  disabled: boolean;
  onConfirm: (location: ResolvedLocation) => void;
  onCancel: () => void;
  ariaLabel?: string;
  markerTitle?: string;
  pinHint?: string;
  compact?: boolean;
  expandable?: boolean;
  /** Display-only Google Map tile (no chrome, no gestures). */
  previewOnly?: boolean;
  locateLabel?: string;
  unavailableMessage?: string;
}) {
  const isPreview = previewOnly;
  const isCompact = compact || isPreview;
  const mapElementRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const currentLocationMarkerRef =
    useRef<google.maps.Marker | null>(null);
  const accuracyCircleRef =
    useRef<google.maps.Circle | null>(null);
  const businessLocationMarkerRef =
    useRef<google.maps.Marker | null>(null);
  const markerDragListenerRef =
    useRef<google.maps.MapsEventListener | null>(null);
  const mapClickListenerRef =
    useRef<google.maps.MapsEventListener | null>(null);
  const reverseRequestId = useRef(0);
  const reverseTimerRef =
    useRef<number | null>(null);
  const geoWatchIdRef = useRef<number | null>(null);
  const geoRefineTimerRef = useRef<number | null>(null);
  const geoHardTimeoutRef = useRef<number | null>(null);
  const geoSessionRef = useRef(0);

  const [mapStatus, setMapStatus] =
    useState<"loading" | "ready" | "error">("loading");
  const [resolveStatus, setResolveStatus] =
    useState<"idle" | "resolving">("idle");
  const [locating, setLocating] = useState(false);
  const [locatingPhase, setLocatingPhase] =
    useState<"idle" | "searching" | "refining">("idle");
  const [expanded, setExpanded] = useState(false);
  const [resolvedLocation, setResolvedLocation] =
    useState<ResolvedLocation | null>(null);
  const [error, setError] = useState<string | null>(null);

  function stopGeolocationWatch() {
    if (geoWatchIdRef.current !== null && typeof navigator !== "undefined") {
      navigator.geolocation?.clearWatch?.(geoWatchIdRef.current);
      geoWatchIdRef.current = null;
    }
    if (geoRefineTimerRef.current !== null) {
      window.clearTimeout(geoRefineTimerRef.current);
      geoRefineTimerRef.current = null;
    }
    if (geoHardTimeoutRef.current !== null) {
      window.clearTimeout(geoHardTimeoutRef.current);
      geoHardTimeoutRef.current = null;
    }
  }

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    async function initializeMap() {
      const apiKey =
        process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_API_KEY?.trim();

      if (!apiKey) {
        setMapStatus("error");
        setError(
          `The map is not configured. ${unavailableMessage}`,
        );
        return;
      }

      try {
        const {
          importLibrary,
          setOptions,
        } = await import("@googlemaps/js-api-loader");

        if (!mapsConfigured) {
          setOptions({
            key: apiKey,
            v: "weekly",
            language: "en",
            region: "PH",
            authReferrerPolicy: "origin",
          });
          mapsConfigured = true;
        }

        const mapsLibrary = await importLibrary("maps");
        const {Map} = mapsLibrary;
        const CircleCtor =
          (mapsLibrary as unknown as {Circle?: typeof google.maps.Circle}).Circle ??
          (typeof google !== "undefined" ? google.maps?.Circle : undefined);
        const {Marker} = await importLibrary("marker");

        if (cancelled || !mapElementRef.current) {
          return;
        }

        const center = initialCoordinates
          ? {
              lat: initialCoordinates.latitude,
              lng: initialCoordinates.longitude,
            }
          : {
              lat: ORMOC_CENTER.latitude,
              lng: ORMOC_CENTER.longitude,
            };

        const map = new Map(mapElementRef.current, {
          center,
          zoom: initialCoordinates ? 17 : 13,
          clickableIcons: false,
          fullscreenControl: !isCompact,
          gestureHandling: isPreview ? "none" : "greedy",
          draggable: !isPreview,
          keyboardShortcuts: !isPreview,
          mapTypeControl: !isCompact,
          mapTypeControlOptions: {
            mapTypeIds: [
              google.maps.MapTypeId.ROADMAP,
              google.maps.MapTypeId.SATELLITE,
            ],
            style: google.maps.MapTypeControlStyle.HORIZONTAL_BAR,
          },
          streetViewControl: !isCompact,
          zoomControl: !isCompact,
        });

        mapRef.current = map;

        const createCurrentLocationMarker = (
          position: google.maps.LatLngLiteral,
          accuracyMeters: number | null = null,
        ) => {
          currentLocationMarkerRef.current?.setMap(null);
          accuracyCircleRef.current?.setMap(null);
          accuracyCircleRef.current = null;

          if (typeof CircleCtor === "function" && accuracyMeters !== null) {
            accuracyCircleRef.current = new CircleCtor({
              map,
              center: position,
              radius: accuracyMeters,
              fillColor: "#4285F4",
              fillOpacity: 0.14,
              strokeColor: "#4285F4",
              strokeOpacity: 0.35,
              strokeWeight: 1,
              clickable: false,
              zIndex: 1,
            });
          }

          currentLocationMarkerRef.current = new Marker({
            map,
            position,
            title: "Your current location",
            zIndex: 2,
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              fillColor: "#4285F4",
              fillOpacity: 1,
              scale: 8,
              strokeColor: "#FFFFFF",
              strokeOpacity: 1,
              strokeWeight: 3,
            },
          });
        };

        const resolveBusinessLocation = (
          position: google.maps.LatLngLiteral,
        ) => {
          if (reverseTimerRef.current !== null) {
            window.clearTimeout(reverseTimerRef.current);
          }

          const currentRequest =
            reverseRequestId.current + 1;

          reverseRequestId.current = currentRequest;

          setResolveStatus("resolving");
          setResolvedLocation(null);
          setError(null);

          reverseTimerRef.current = window.setTimeout(() => {
            void Promise.resolve().then(() => reverseGeocodeEventVenue(
              position.lat,
              position.lng,
            ))
              .then((details) => {
                if (
                  cancelled ||
                  reverseRequestId.current !== currentRequest
                ) {
                  return;
                }

                setResolvedLocation({
                  address: details.address,
                  city: details.city,
                  province: details.province,
                  latitude: position.lat,
                  longitude: position.lng,
                });

                setResolveStatus("idle");
              })
              .catch((caught: unknown) => {
                if (
                  cancelled ||
                  reverseRequestId.current !== currentRequest
                ) {
                  return;
                }

                setResolvedLocation(null);
                setResolveStatus("idle");
                setError(
                  caught instanceof Error
                    ? caught.message
                    : "FEASTA could not identify that map location. Choose another point and try again.",
                );
              });
          }, 350);
        };

        const setBusinessLocation = (
          position: google.maps.LatLngLiteral,
        ) => {
          if (businessLocationMarkerRef.current) {
            businessLocationMarkerRef.current.setPosition(
              position,
            );
          } else {
            const marker = new Marker({
              map,
              position,
              title: markerTitle,
              draggable: !disabled,
              zIndex: 3,
            });
            businessLocationMarkerRef.current = marker;
            if (typeof marker.addListener === "function") {
              markerDragListenerRef.current?.remove();
              markerDragListenerRef.current = marker.addListener(
                "dragend",
                (dragEvent: google.maps.MapMouseEvent) => {
                  if (disabled || !dragEvent.latLng) return;
                  geoSessionRef.current += 1;
                  stopGeolocationWatch();
                  setLocating(false);
                  setLocatingPhase("idle");
                  resolveBusinessLocation({
                    lat: dragEvent.latLng.lat(),
                    lng: dragEvent.latLng.lng(),
                  });
                },
              );
            }
          }

          resolveBusinessLocation(position);
        };

        (
          map as google.maps.Map & {
            createFeastaCurrentLocationMarker?: (
              position: google.maps.LatLngLiteral,
              accuracyMeters?: number | null,
            ) => void;
            setFeastaBusinessLocation?: (
              position: google.maps.LatLngLiteral,
            ) => void;
          }
        ).createFeastaCurrentLocationMarker =
          createCurrentLocationMarker;

        (
          map as google.maps.Map & {
            setFeastaBusinessLocation?: (
              position: google.maps.LatLngLiteral,
            ) => void;
          }
        ).setFeastaBusinessLocation =
          setBusinessLocation;

        if (initialCoordinates) {
          setBusinessLocation(center);
        }

        if (mapElementRef.current && typeof ResizeObserver !== "undefined") {
          resizeObserver = new ResizeObserver(() => {
            google.maps.event.trigger(map, "resize");
          });
          resizeObserver.observe(mapElementRef.current);
        }

        mapClickListenerRef.current = map.addListener(
          "click",
          (event: google.maps.MapMouseEvent) => {
            if (disabled || !event.latLng) {
              return;
            }

            geoSessionRef.current += 1;
            stopGeolocationWatch();
            setLocating(false);
            setLocatingPhase("idle");

            setBusinessLocation({
              lat: event.latLng.lat(),
              lng: event.latLng.lng(),
            });
          },
        );

        setMapStatus("ready");
      } catch {
        if (cancelled) return;

        setMapStatus("error");
        setError(
          `The map could not be loaded. ${unavailableMessage}`,
        );
      }
    }

    void initializeMap();

    return () => {
      cancelled = true;
      geoSessionRef.current += 1;
      stopGeolocationWatch();
      reverseRequestId.current += 1;

      if (reverseTimerRef.current !== null) {
        window.clearTimeout(reverseTimerRef.current);
      }

      resizeObserver?.disconnect();

      mapClickListenerRef.current?.remove();
      mapClickListenerRef.current = null;

      markerDragListenerRef.current?.remove();
      markerDragListenerRef.current = null;

      accuracyCircleRef.current?.setMap(null);
      accuracyCircleRef.current = null;

      currentLocationMarkerRef.current?.setMap(null);
      currentLocationMarkerRef.current = null;

      businessLocationMarkerRef.current?.setMap(null);
      businessLocationMarkerRef.current = null;

      mapRef.current = null;
    };
  }, [isCompact, isPreview, disabled, initialCoordinates, markerTitle, unavailableMessage]);

  function applyDetectedPosition(position: GeolocationPosition) {
    const map = mapRef.current;

    if (!map) {
      setError(
        "The map is not ready yet. Wait a moment and try again.",
      );
      return;
    }

    const currentPosition = {
      lat: position.coords.latitude,
      lng: position.coords.longitude,
    };
    const accuracyMeters = normalizeAccuracyMeters(position.coords.accuracy);

    map.setCenter(currentPosition);
    map.setZoom(zoomForAccuracy(accuracyMeters));

    (
      map as google.maps.Map & {
        createFeastaCurrentLocationMarker?: (
          position: google.maps.LatLngLiteral,
          accuracyMeters?: number | null,
        ) => void;
        setFeastaBusinessLocation?: (
          position: google.maps.LatLngLiteral,
        ) => void;
      }
    ).createFeastaCurrentLocationMarker?.(
      currentPosition,
      accuracyMeters,
    );

    (
      map as google.maps.Map & {
        setFeastaBusinessLocation?: (
          position: google.maps.LatLngLiteral,
        ) => void;
      }
    ).setFeastaBusinessLocation?.(
      currentPosition,
    );
  }

  function handleGeolocationFailure(geolocationError: {code?: number}) {
    if (geolocationError.code === 1) {
      setError(
        "Location permission was denied. You can still move the map manually.",
      );
      return;
    }

    if (geolocationError.code === 2) {
      setError(
        "Your current location could not be determined. Move the map manually or try again.",
      );
      return;
    }

    if (geolocationError.code === 3) {
      setError(
        "Finding your current location took too long. Try again or move the map manually.",
      );
      return;
    }

    setError(
      "FEASTA could not access your current location. Move the map manually instead.",
    );
  }

  function locateCurrentPosition() {
    if (disabled || locating) {
      return;
    }

    if (!navigator.geolocation) {
      setError(
        "Current location is not supported by this browser. Move the map manually instead.",
      );
      return;
    }

    stopGeolocationWatch();
    const session = ++geoSessionRef.current;

    setLocating(true);
    setLocatingPhase("searching");
    setError(null);
    setResolvedLocation(null);

    const options: PositionOptions = {
      enableHighAccuracy: true,
      timeout: GEOLOCATION_TIMEOUT_MS,
      maximumAge: 0,
    };

    if (
      typeof navigator.geolocation.watchPosition === "function" &&
      typeof navigator.geolocation.clearWatch === "function"
    ) {
      let bestPosition: GeolocationPosition | null = null;
      let bestAccuracy: number | null = null;

      const finalize = (chosen: GeolocationPosition) => {
        if (session !== geoSessionRef.current) return;
        stopGeolocationWatch();
        setLocating(false);
        setLocatingPhase("idle");
        applyDetectedPosition(chosen);
      };

      geoHardTimeoutRef.current = window.setTimeout(() => {
        if (session !== geoSessionRef.current) return;
        if (bestPosition) {
          finalize(bestPosition);
        } else {
          stopGeolocationWatch();
          setLocating(false);
          setLocatingPhase("idle");
          handleGeolocationFailure({code: 3});
        }
      }, GEOLOCATION_TIMEOUT_MS);

      geoWatchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          if (session !== geoSessionRef.current) return;
          const accuracy = normalizeAccuracyMeters(position.coords.accuracy);
          const isBetter =
            bestPosition === null ||
            (accuracy !== null &&
              (bestAccuracy === null || accuracy < bestAccuracy));

          if (isBetter) {
            bestPosition = position;
            bestAccuracy = accuracy;
          }

          if (accuracy !== null && accuracy <= TARGET_ACCURACY_METERS) {
            finalize(position);
            return;
          }

          if (isBetter) {
            applyDetectedPosition(position);
          }

          setLocatingPhase("refining");
          if (geoRefineTimerRef.current === null) {
            geoRefineTimerRef.current = window.setTimeout(() => {
              if (session !== geoSessionRef.current) return;
              if (bestPosition) {
                finalize(bestPosition);
              }
            }, REFINEMENT_WINDOW_MS);
          }
        },
        (geolocationError) => {
          if (session !== geoSessionRef.current) return;
          if (bestPosition) {
            finalize(bestPosition);
            return;
          }
          stopGeolocationWatch();
          setLocating(false);
          setLocatingPhase("idle");
          handleGeolocationFailure(geolocationError);
        },
        options,
      );
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (session !== geoSessionRef.current) return;
        setLocating(false);
        setLocatingPhase("idle");
        applyDetectedPosition(position);
      },
      (geolocationError) => {
        if (session !== geoSessionRef.current) return;
        setLocating(false);
        setLocatingPhase("idle");
        handleGeolocationFailure(geolocationError);
      },
      options,
    );
  }

  const locateDisabled = disabled || locating || mapStatus !== "ready";

  if (isPreview) {
    return (
      <div className="relative min-w-0 overflow-hidden bg-secondary">
        <div
          ref={mapElementRef}
          className="h-28 w-full max-w-full overflow-hidden"
          aria-label={ariaLabel}
          aria-hidden="true"
        />
        {mapStatus === "loading" ? (
          <div className="absolute inset-0 grid place-items-center bg-background/50">
            <p className="text-xs font-semibold text-muted-foreground">
              Loading map...
            </p>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className={isCompact ? "grid min-w-0 gap-1.5" : "grid min-w-0 gap-3 sm:gap-4"}>
      {isCompact ? null : (
        <div className="flex flex-col gap-3 rounded-xl border border-input bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-foreground">
              Use your current location
            </p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              FEASTA can center the map on your device location.
              You can adjust the pin before confirming.
            </p>
          </div>

          <Button
            type="button"
            variant="secondary"
            disabled={locateDisabled}
            onClick={locateCurrentPosition}
            className="shrink-0"
          >
            {locating
              ? locatingPhase === "refining"
                ? "Refining location..."
                : "Locating..."
              : locateLabel}
          </Button>
        </div>
      )}

      <div className="relative min-w-0 overflow-hidden rounded-xl border border-input bg-secondary">
        <div
          ref={mapElementRef}
          className={expanded
            ? "h-[60dvh] min-h-[320px] max-h-[700px] w-full max-w-full overflow-hidden"
            : isCompact
              ? "h-32 w-full max-w-full overflow-hidden sm:h-36"
              : "h-[clamp(15rem,34dvh,22.5rem)] w-full max-w-full overflow-hidden"}
          aria-label={ariaLabel}
        />

        {isCompact ? (
          <div className="absolute right-2 top-2 z-10 flex flex-wrap justify-end gap-2">
            {expandable ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => setExpanded((current) => !current)}
                aria-label={expanded ? "Minimize map" : "Expand map"}
                aria-pressed={expanded}
                className="h-8 min-h-8 rounded-full px-3 text-xs shadow"
              >
                {expanded ? (
                  <Minimize2 aria-hidden="true" className="size-3.5" />
                ) : (
                  <Maximize2 aria-hidden="true" className="size-3.5" />
                )}
                {expanded ? "Minimize Map" : "Expand Map"}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              disabled={locateDisabled}
              onClick={locateCurrentPosition}
              className="h-8 min-h-8 rounded-full px-3 text-xs shadow"
            >
              <LocateFixed aria-hidden="true" className="size-3.5" />
              {locating
                ? locatingPhase === "refining"
                  ? "Refining..."
                  : "Locating..."
                : locateLabel}
            </Button>
          </div>
        ) : null}

        {mapStatus === "loading" ? (
          <div className="absolute inset-0 grid place-items-center bg-background/80">
            <p className="text-sm font-semibold text-muted-foreground">
              Loading map...
            </p>
          </div>
        ) : null}

        {!isCompact && mapStatus === "ready" ? (
          <div className="pointer-events-none absolute bottom-8 left-2 right-14 sm:bottom-10 sm:left-3 sm:right-16">
            <div className="mx-auto max-w-md rounded-lg bg-background/95 px-3 py-2 text-center text-xs font-semibold leading-5 text-foreground shadow">
              {pinHint}
            </div>
          </div>
        ) : null}
      </div>

      {isCompact ? (
        <p className="text-[11px] leading-4 text-muted-foreground">{pinHint}</p>
      ) : null}

      {resolveStatus === "resolving" ? (
        <p
          className="text-sm text-muted-foreground"
          aria-live="polite"
        >
          Checking this location...
        </p>
      ) : null}

      {resolvedLocation ? (
        isCompact ? (
          <p className="truncate text-xs font-semibold text-foreground">
            {resolvedLocation.address}
          </p>
        ) : (
          <div className="rounded-xl border border-input bg-card p-4">
            <p className="text-sm font-bold text-foreground">
              Location found
            </p>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">
              {resolvedLocation.address}
            </p>
            <p className="text-sm font-semibold text-foreground">
              {[resolvedLocation.city, resolvedLocation.province]
                .filter(Boolean)
                .join(", ")}
            </p>
          </div>
        )
      ) : null}

      {error ? (
        <p
          className="text-sm text-destructive"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div className={isCompact
        ? "flex flex-row justify-end gap-2"
        : "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"}
      >
        <Button
          type="button"
          variant="secondary"
          size={isCompact ? "compact" : "default"}
          disabled={disabled}
          onClick={onCancel}
          className={isCompact ? "h-8 min-h-8 px-3 text-xs" : undefined}
        >
          Cancel
        </Button>

        <Button
          type="button"
          size={isCompact ? "compact" : "default"}
          disabled={
            disabled ||
            locating ||
            mapStatus !== "ready" ||
            resolveStatus === "resolving" ||
            !resolvedLocation
          }
          onClick={() => {
            if (resolvedLocation) {
              onConfirm(resolvedLocation);
            }
          }}
          className={isCompact ? "h-8 min-h-8 px-3 text-xs" : undefined}
        >
          Confirm this location
        </Button>
      </div>
    </div>
  );
}
