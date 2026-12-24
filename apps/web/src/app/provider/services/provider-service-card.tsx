import {
  formatOfferingDiscountBadge,
  isOfferingDiscountCurrentlyActive,
} from "@feasta/shared-types";
import {
  Archive,
  ArrowUpRight,
  PackageOpen,
  RotateCcw,
  Send,
  Tag,
  Trash2,
  UsersRound,
} from "lucide-react";

import {FreelanceServiceSummary} from "@/components/shared/freelance-service-summary";
import {PackagePaymentTermsCardHint} from "@/components/shared/package-payment-terms";
import {PriceDisplay} from "@/components/shared/price-display";
import {StatusBadge} from "@/components/shared/status-badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type {ProviderService} from "@/lib/provider/provider-service-client";
import {cn} from "@/lib/utils";

const cardActionSecondaryClass = [
  "inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg",
  "border border-feasta-border-soft bg-feasta-canvas px-2.5",
  "text-xs font-bold text-primary-strong",
  "transition-[border-color,background-color,color] duration-fast",
  "hover:border-primary/30 hover:bg-secondary",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
].join(" ");

const cardActionPublishClass = [
  "inline-flex h-8 min-w-0 items-center justify-center gap-1.5 rounded-lg",
  "border border-primary/20 bg-primary-tint px-2.5",
  "text-xs font-bold text-primary-strong",
  "transition-[border-color,background-color,color] duration-fast",
  "hover:border-primary hover:bg-primary hover:text-primary-foreground",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
  "disabled:cursor-not-allowed disabled:border-feasta-border-soft disabled:bg-disabled disabled:text-muted-foreground disabled:opacity-70",
].join(" ");

const cardActionDestructiveIconClass = [
  "inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
  "border border-transparent text-destructive",
  "transition-[border-color,background-color,color] duration-fast",
  "hover:border-destructive/20 hover:bg-destructive-subtle hover:text-destructive",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
].join(" ");

const stretchedCardTriggerClass = [
  "text-left",
  "before:absolute before:inset-0 before:rounded-[18px]",
  "focus-visible:outline-none",
  "focus-visible:before:ring-2",
  "focus-visible:before:ring-primary",
  "focus-visible:before:ring-offset-3",
  "focus-visible:before:ring-offset-feasta-canvas",
].join(" ");

export function ProviderServiceCard({
  service,
  providerApproved = true,
  categoryLabel,
  createsMediaPackages = false,
  needsGuestLimits,
  onEdit,
  onPublish,
  onArchive,
  onUnarchive,
  onDelete,
}: {
  service: ProviderService;
  providerApproved?: boolean;
  categoryLabel: string;
  createsMediaPackages?: boolean;
  needsGuestLimits: boolean;
  onEdit: () => void;
  onPublish: () => void;
  onArchive: () => void;
  onUnarchive?: () => void;
  onDelete?: () => void;
}) {
  const cover = service.portfolio?.photos.find(
    (photo) => photo.id === service.portfolio?.coverAssetId,
  );
  const imageUrl = cover?.thumbnailUrl || service.imageUrl;
  const isPublished = service.status === "published";
  const isDraft = service.status === "draft";
  const isArchived = service.status === "archived";
  const guestRange = serviceGuestRange(service);
  const priceSuffix = servicePriceSuffix(service.pricingType);
  const canDelete = (isDraft || isArchived) && Boolean(onDelete);
  const hasLeftAction =
    (isDraft && !needsGuestLimits) ||
    (isArchived && Boolean(onUnarchive));
  const showActionBar =
    (isDraft && (!needsGuestLimits || canDelete)) ||
    isPublished ||
    (isArchived && (Boolean(onUnarchive) || canDelete));

  const card = (
    <article
      aria-label={service.name}
      className={[
        "group relative flex h-full w-full min-w-0 flex-col overflow-hidden",
        "rounded-[18px] border border-feasta-border-soft bg-white",
        "shadow-[0_4px_16px_rgb(0_75_59/0.04)]",
        "transition-[transform,border-color,box-shadow] duration-200 ease-out",
        "z-0 hover:z-20 focus-within:z-20",
        "hover:border-primary/25",
        "md:motion-safe:hover:-translate-y-1 md:motion-safe:focus-within:-translate-y-1",
        "hover:shadow-[0_14px_28px_rgb(0_75_59/0.1)] focus-within:shadow-[0_14px_28px_rgb(0_75_59/0.1)]",
        "motion-reduce:transform-none",
      ].join(" ")}
    >
      <div className="relative grid aspect-[16/10] shrink-0 place-items-center overflow-hidden bg-feasta-surface-muted">
        {imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imageUrl}
            alt={cover?.altText ?? service.name}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover transition-transform duration-slow group-hover:scale-[1.03] motion-reduce:transform-none"
          />
        ) : (
          <div className="grid justify-items-center gap-1 text-feasta-text-tertiary">
            <span className="grid size-9 place-items-center rounded-2xl bg-white/80 shadow-sm">
              <PackageOpen aria-hidden="true" className="size-4" />
            </span>
            <span className="text-[10px] font-semibold">
              {createsMediaPackages ? "Package image" : "Service image"}
            </span>
          </div>
        )}

        {imageUrl ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent"
          />
        ) : null}

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-1.5">
          <span className="min-w-0 break-words rounded-full border border-white/80 bg-white/95 px-2.5 py-1 text-[10px] font-extrabold leading-snug text-primary-strong shadow-sm backdrop-blur">
            {categoryLabel}
          </span>

          <StatusBadge
            status={service.status}
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm backdrop-blur [&>svg]:size-3",
              isPublished
                ? "border-success/25 bg-success-subtle/95 text-success"
                : "border-white/80 bg-white/95 text-feasta-text-secondary",
            )}
          />
        </div>
        {service.activeDiscount && isOfferingDiscountCurrentlyActive(service.activeDiscount) ? (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[10px] font-extrabold text-primary-foreground shadow-sm">
              <Tag aria-hidden="true" className="size-3" />
              {formatOfferingDiscountBadge(service.activeDiscount)} · {service.activeDiscount.title}
            </span>
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-3">
        <div className="min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h2
              className={cn(
                "line-clamp-2 min-w-0 break-words text-sm font-extrabold leading-5 tracking-[-0.025em] transition-colors",
                isArchived
                  ? "text-foreground"
                  : "text-link group-hover:text-primary-pressed",
              )}
              title={service.name}
            >
              {isPublished ? (
                <DialogTrigger asChild>
                  <button
                    type="button"
                    aria-label={`View ${service.name}`}
                    className={stretchedCardTriggerClass}
                  >
                    {service.name}
                  </button>
                </DialogTrigger>
              ) : isDraft ? (
                <button
                  type="button"
                  aria-label={
                    needsGuestLimits
                      ? `Set guest limits for ${service.name}`
                      : `Edit ${service.name}`
                  }
                  onClick={onEdit}
                  className={stretchedCardTriggerClass}
                >
                  {service.name}
                </button>
              ) : (
                service.name
              )}
            </h2>

            {!isArchived ? (
              <ArrowUpRight
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-feasta-text-tertiary transition-[color,transform] duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary motion-reduce:transform-none"
              />
            ) : null}
          </div>
        </div>

        {service.description ? (
          <p className="line-clamp-1 break-words text-[11px] leading-4 text-feasta-text-secondary sm:text-xs sm:leading-5">
            {service.description}
          </p>
        ) : null}

        {guestRange ? (
          <div className="inline-flex max-w-full items-center gap-1.5 text-[11px] text-feasta-text-secondary">
            <UsersRound aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
            <span className="truncate font-semibold text-foreground">{guestRange}</span>
          </div>
        ) : null}

        {isPublished && !service.isAvailable ? (
          <p className="text-[11px] font-medium text-warning">
            Currently unavailable to customers
          </p>
        ) : null}

        {isDraft && needsGuestLimits ? (
          <p className="text-[11px] leading-4 text-muted-foreground">
            Add minimum and maximum guests before publishing.
          </p>
        ) : null}

        <div className="mt-auto grid gap-1.5 border-t border-feasta-divider pt-2">
          <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-2 gap-y-1">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                {service.pricingType === "custom_quote"
                  ? "Pricing"
                  : createsMediaPackages
                    ? "Package price"
                    : "Service price"}
              </p>

              <PriceDisplay
                amount={service.pricingType === "custom_quote" ? null : service.price}
                suffix={priceSuffix}
                unknownLabel="Contact for quote"
                className="mt-0.5 [&>span:first-child]:text-lg [&>span:last-child]:text-[11px]"
              />
            </div>

            {isPublished ? (
              <span
                aria-hidden="true"
                className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-primary-strong sm:text-xs"
              >
                {createsMediaPackages ? "View package" : "View service"}
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
                />
              </span>
            ) : isDraft ? (
              <span
                aria-hidden="true"
                className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-primary-strong sm:text-xs"
              >
                {needsGuestLimits
                  ? "Set guest limits"
                  : createsMediaPackages
                    ? "Edit draft"
                    : "Edit service"}
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
                />
              </span>
            ) : null}
          </div>

          <PackagePaymentTermsCardHint source={{paymentPolicy: "full_payment"}} compact />
        </div>

        {showActionBar ? (
          <div className="relative z-10 mt-1 flex cursor-default flex-wrap items-center gap-1.5 border-t border-feasta-divider pt-2">
            {isDraft && !needsGuestLimits ? (
              <button
                type="button"
                aria-label={`Publish ${service.name}`}
                disabled={!providerApproved}
                title={
                  !providerApproved
                    ? "Available once your provider account is approved"
                    : createsMediaPackages
                      ? "Publish package"
                      : "Publish service"
                }
                onClick={onPublish}
                className={cn(cardActionPublishClass, "mr-auto")}
              >
                <Send aria-hidden="true" className="size-3.5" />
                Publish
              </button>
            ) : null}

            {isPublished ? (
              <button
                type="button"
                aria-label={`Archive ${service.name}`}
                title={createsMediaPackages ? "Archive package" : "Archive service"}
                onClick={onArchive}
                className={cn(cardActionSecondaryClass, "ml-auto")}
              >
                <Archive aria-hidden="true" className="size-3.5" />
                Archive
              </button>
            ) : null}

            {isArchived && onUnarchive ? (
              <button
                type="button"
                aria-label={`Unarchive ${service.name}`}
                title={createsMediaPackages ? "Unarchive package" : "Unarchive service"}
                onClick={onUnarchive}
                className={cn(cardActionSecondaryClass, "mr-auto")}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
                Unarchive
              </button>
            ) : null}

            {canDelete && onDelete ? (
              <button
                type="button"
                aria-label={`Delete ${service.name}`}
                title={
                  isDraft
                    ? createsMediaPackages
                      ? "Delete draft package"
                      : "Delete draft service"
                    : createsMediaPackages
                      ? "Delete archived package"
                      : "Delete archived service"
                }
                onClick={onDelete}
                className={cn(
                  cardActionDestructiveIconClass,
                  !hasLeftAction && "ml-auto",
                )}
              >
                <Trash2 aria-hidden="true" className="size-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );

  if (!isPublished) return card;

  return (
    <Dialog>
      {card}
      <DialogContent className="max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{service.name}</DialogTitle>
          <DialogDescription>{categoryLabel}</DialogDescription>
        </DialogHeader>
        <p className="whitespace-pre-wrap break-words text-sm">
          {service.description || "No service description provided."}
        </p>
        {service.freelanceDetails ? (
          <FreelanceServiceSummary details={service.freelanceDetails} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function servicePriceSuffix(pricingType: ProviderService["pricingType"]): string | undefined {
  switch (pricingType) {
    case "per_guest":
      return "per guest";
    case "per_hour":
      return "per hour";
    case "per_unit":
      return "per unit";
    default:
      return undefined;
  }
}

function serviceGuestRange(service: ProviderService): string | null {
  const min = service.minimumGuests ?? null;
  const max = service.maximumGuests ?? null;
  if (min !== null && max !== null) {
    return min === max
      ? `${min.toLocaleString("en-PH")} guests`
      : `${min.toLocaleString("en-PH")}–${max.toLocaleString("en-PH")} guests`;
  }
  if (max !== null) return `Up to ${max.toLocaleString("en-PH")} guests`;
  if (min !== null) return `From ${min.toLocaleString("en-PH")} guests`;
  return null;
}
