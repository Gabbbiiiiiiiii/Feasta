import {
  formatOfferingDiscountBadge,
  isOfferingDiscountCurrentlyActive,
} from "@feasta/shared-types";
import {
  Archive,
  ArrowUpRight,
  Edit3,
  PackageOpen,
  RotateCcw,
  Send,
  Tag,
  Trash2,
  UsersRound,
} from "lucide-react";

import {PackagePaymentTermsCardHint} from "@/components/shared/package-payment-terms";
import {PriceDisplay} from "@/components/shared/price-display";
import {StatusBadge, humanize} from "@/components/shared/status-badge";
import {
  Dialog,
  DialogContent,
  DialogTrigger,
} from "@/components/ui/dialog";
import {CATERING_PACKAGE_SERVICE_TIERS} from "@/lib/catering/catering-service-tier";
import {formatPackageOccasionLabels} from "@/lib/customer/discovery/package-occasion-labels";
import type {ProviderPackage} from "@/lib/provider/provider-package-client";
import {packageV2PublicationEnabled} from "@/lib/provider/provider-package-v2-client";
import {cn} from "@/lib/utils";

import {ProviderPackageDetailPreview} from "./provider-package-detail-preview";
import {ProviderPackageRecovery} from "./provider-package-recovery";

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

const cardActionIconClass = [
  "inline-flex size-8 shrink-0 items-center justify-center rounded-lg",
  "border border-transparent text-feasta-text-secondary",
  "transition-[border-color,background-color,color] duration-fast",
  "hover:border-feasta-border-soft hover:bg-secondary hover:text-primary-strong",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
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

export function ProviderPackageCard({
  item,
  providerApproved = true,
  serviceCategoryLabel,
  customOccasionLabels,
  onEdit,
  onPublish,
  onArchive,
  onUnarchive,
  onDelete,
  onRecovered,
}: {
  item: ProviderPackage;
  providerApproved?: boolean;
  serviceCategoryLabel?: string;
  customOccasionLabels?: readonly string[];
  onEdit: React.MouseEventHandler<HTMLButtonElement>;
  onPublish: () => void;
  onArchive: () => void;
  onUnarchive?: () => void;
  onDelete?: () => void;
  onRecovered?: () => void | Promise<void>;
}) {
  const cover = item.imageUrls?.[0] || item.imageUrl;
  const individual = (item.offerStructure ?? item.v2?.offerStructure) === "individual";
  const publicationBlocked = !providerApproved || individual || (item.v2
    ? item.v2.publicationReady !== true || !packageV2PublicationEnabled
    : Boolean(item.pricingModel));
  const occasionLabels = formatPackageOccasionLabels(
    {
      occasionScope: item.v2?.occasionScope,
      occasionIds: item.v2?.occasionIds,
      eventType: item.eventType,
      customOccasionLabels,
    },
    humanize,
    {allLabel: "Fits All Occasions"},
  );
  const serviceTiers = CATERING_PACKAGE_SERVICE_TIERS.filter(
    (tier) => item.serviceOptions?.[tier] !== undefined,
  );
  const guestRange = item.minimumGuests === item.maximumGuests
    ? `${item.minimumGuests.toLocaleString("en-PH")} guests`
    : `${item.minimumGuests.toLocaleString("en-PH")}–${item.maximumGuests.toLocaleString("en-PH")} guests`;
  const isPublished = item.status === "published";
  const isDraft = item.status === "draft";
  const isArchived = item.status === "archived";
  const canDelete = (isDraft || isArchived) && Boolean(onDelete);
  const showActionBar = isDraft || isPublished || (isArchived && (Boolean(onUnarchive) || canDelete));
  const showStartingFrom = serviceTiers.length > 0 || item.pricingModel === "per_pax";
  const priceSuffix = item.pricingModel === "per_pax" ? "/ person" : undefined;

  const card = (
    <article
      aria-label={item.name}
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
        {cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cover}
            alt={item.name}
            loading="lazy"
            decoding="async"
            className="absolute inset-0 size-full object-cover transition-transform duration-slow group-hover:scale-[1.03] motion-reduce:transform-none"
          />
        ) : (
          <div className="grid justify-items-center gap-1 text-feasta-text-tertiary">
            <span className="grid size-9 place-items-center rounded-2xl bg-white/80 shadow-sm">
              <PackageOpen aria-hidden="true" className="size-4" />
            </span>
            <span className="text-[10px] font-semibold">Package image</span>
          </div>
        )}

        {cover ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent"
          />
        ) : null}

        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-start justify-between gap-1.5">
          {occasionLabels.length > 0 ? (
            <span className="min-w-0 break-words rounded-full border border-white/80 bg-white/95 px-2.5 py-1 text-[10px] font-extrabold leading-snug text-primary-strong shadow-sm backdrop-blur">
              {occasionLabels.join(", ")}
            </span>
          ) : (
            <span />
          )}

          <StatusBadge
            status={item.status}
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm backdrop-blur [&>svg]:size-3",
              isPublished
                ? "border-success/25 bg-success-subtle/95 text-success"
                : "border-white/80 bg-white/95 text-feasta-text-secondary",
            )}
          />
        </div>
        {item.activeDiscount && isOfferingDiscountCurrentlyActive(item.activeDiscount) ? (
          <div className="pointer-events-none absolute bottom-2.5 left-2.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[10px] font-extrabold text-primary-foreground shadow-sm">
              <Tag aria-hidden="true" className="size-3" />
              {formatOfferingDiscountBadge(item.activeDiscount)} · {item.activeDiscount.title}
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
              title={item.name}
            >
              {isPublished ? (
                <DialogTrigger asChild>
                  <button
                    type="button"
                    aria-label={`View ${item.name}`}
                    className={stretchedCardTriggerClass}
                  >
                    {item.name}
                  </button>
                </DialogTrigger>
              ) : isDraft ? (
                <button
                  id={`provider-package-edit-${item.id}`}
                  type="button"
                  aria-label={`Edit ${item.name}`}
                  onClick={onEdit}
                  className={stretchedCardTriggerClass}
                >
                  {item.name}
                </button>
              ) : (
                item.name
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

        {item.description ? (
          <p className="line-clamp-1 break-words text-[11px] leading-4 text-feasta-text-secondary sm:text-xs sm:leading-5">
            {item.description}
          </p>
        ) : null}

        <div className="inline-flex max-w-full items-center gap-1.5 text-[11px] text-feasta-text-secondary">
          <UsersRound aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
          <span className="truncate font-semibold text-foreground">{guestRange}</span>
        </div>

        {individual ? (
          <p className="text-[11px] leading-4 text-muted-foreground">
            Individual Food publication requires a supported serving-price contract.
          </p>
        ) : !item.v2 && item.pricingModel ? (
          <p className="text-[11px] leading-4 text-muted-foreground">
            This draft has no saved V2 contract. Edit to review and retain its details.
          </p>
        ) : null}
        {isDraft && item.v2 && !individual && item.v2.publicationReady !== true ? (
          <p className="text-[11px] leading-4 text-muted-foreground">
            Edit and save a complete V2 contract before publishing.
          </p>
        ) : null}

        <div className="mt-auto grid gap-1.5 border-t border-feasta-divider pt-2">
          <div className="flex min-w-0 flex-wrap items-end justify-between gap-x-2 gap-y-1">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                {showStartingFrom ? "Starting from" : "Package price"}
              </p>
              <PriceDisplay
                amount={item.price}
                suffix={priceSuffix}
                className="mt-0.5 [&>span:first-child]:text-lg [&>span:last-child]:text-[11px]"
              />
            </div>

            {isPublished ? (
              <span
                aria-hidden="true"
                className="inline-flex items-center gap-0.5 text-[11px] font-extrabold text-primary-strong sm:text-xs"
              >
                View package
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
                Edit draft
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-3.5 transition-transform duration-normal group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none"
                />
              </span>
            ) : null}
          </div>

          <PackagePaymentTermsCardHint source={item} compact />
        </div>

        {showActionBar ? (
          <div className="relative z-10 mt-1 flex cursor-default flex-wrap items-center gap-1.5 border-t border-feasta-divider pt-2">
            {isDraft ? (
              <>
                <div className="mr-auto flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    aria-label={`Publish ${item.name}`}
                    title={
                      !providerApproved
                        ? "Available once your provider account is approved"
                        : individual
                          ? "Individual Food publication is unsupported"
                          : !item.v2 && item.pricingModel
                            ? "Review V2 recovery before publishing"
                            : "Publish package"
                    }
                    disabled={publicationBlocked}
                    onClick={onPublish}
                    className={cardActionPublishClass}
                  >
                    <Send aria-hidden="true" className="size-3.5" />
                    Publish
                  </button>
                  {!item.v2 && item.offerStructure === "fixed" && item.pricingModel ? (
                    <ProviderPackageRecovery
                      packageId={item.id}
                      onRecovered={onRecovered}
                      triggerClassName="h-8 min-h-8 min-w-0 rounded-lg px-2.5 py-0 text-xs font-bold"
                    />
                  ) : null}
                </div>
              </>
            ) : null}

            {isPublished ? (
              <>
                <button
                  id={`provider-package-edit-${item.id}`}
                  type="button"
                  aria-label={`Edit ${item.name}`}
                  onClick={onEdit}
                  className={cn(cardActionSecondaryClass, "mr-auto")}
                >
                  <Edit3 aria-hidden="true" className="size-3.5" />
                  Edit
                </button>
                <button
                  type="button"
                  aria-label={`Archive ${item.name}`}
                  title="Archive package"
                  onClick={onArchive}
                  className={cardActionIconClass}
                >
                  <Archive aria-hidden="true" className="size-3.5" />
                </button>
              </>
            ) : null}

            {isArchived && onUnarchive ? (
              <button
                type="button"
                aria-label={`Unarchive ${item.name}`}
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
                aria-label={`Delete ${item.name}`}
                title={isDraft ? "Delete draft package" : "Delete archived package"}
                onClick={onDelete}
                className={cardActionDestructiveIconClass}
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
      <DialogContent className="flex max-h-[88dvh] min-w-0 max-w-4xl flex-col gap-0 overflow-hidden p-0">
        <ProviderPackageDetailPreview
          item={item}
          serviceCategoryLabel={serviceCategoryLabel}
          customOccasionLabels={customOccasionLabels}
        />
      </DialogContent>
    </Dialog>
  );
}
