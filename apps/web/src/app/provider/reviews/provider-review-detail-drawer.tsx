"use client";

import {
  CalendarDays,
  Clock3,
  MessageSquareQuote,
  PackageOpen,
  Star,
  UserRound,
} from "lucide-react";

import {DetailDrawer} from "@/components/data";
import {DetailReviewLoadingSkeleton} from "@/components/feedback/detail-review-loading-skeleton";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {
  emptyRatingStarClassName,
  filledRatingStarClassName,
} from "@/components/ui/rating-styles";
import {printProviderReviewSheet} from "@/lib/provider/print-review-sheet";
import type {ProviderReviewDetail} from "@/lib/provider/reviews/provider-review-types";

type ProviderReviewDetailDrawerProps = {
  review: ProviderReviewDetail | null;
  open: boolean;
  loading: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
};

export function ProviderReviewDetailDrawer({
  review,
  open,
  loading,
  error,
  onOpenChange,
  onRetry,
}: ProviderReviewDetailDrawerProps) {
  const handlePrintReview = () => {
    if (!review) return;

    const visibilityLabel = review.visibility === "visible" ? "Visible" : "Hidden";
    const visibilityDescription =
      review.visibility === "visible"
        ? "Visible to customers on your public provider profile."
        : "Hidden from public view.";
    const lastUpdatedLabel = formatDateTime(review.updatedAt ?? review.createdAt);

    printProviderReviewSheet({
      documentTitle: "Provider Review Sheet",
      fileTitle: `FEASTA - Customer Review - ${review.customerDisplayName}`,
      customerDisplayName: review.customerDisplayName,
      rating: review.rating,
      comment: review.comment,
      visibility: review.visibility,
      visibilityLabel,
      visibilityDescription,
      receivedDate: formatShortDate(review.createdAt),
      eventType: formatLabel(review.context.eventType),
      eventDate: formatDate(review.context.eventDate),
      serviceSummary: review.context.serviceSummary,
      createdAt: formatDateTime(review.createdAt),
      updatedAt: review.updatedAt
        ? formatDateTime(review.updatedAt)
        : "Not updated",
      providerReply: review.providerReply
        ? {
            body: review.providerReply,
            repliedAt: review.providerReplyAt
              ? formatDateTime(review.providerReplyAt)
              : "at an unavailable time",
          }
        : null,
      footerText: `FEASTA Provider Copy · Last updated ${lastUpdatedLabel}`,
    });
  };

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      allowFullView
      fullViewMaxWidth="narrow"
      backLabel="Back to Reviews"
      printable={Boolean(review)}
      printEyebrow="FEASTA · Provider Review Sheet"
      onPrint={review ? handlePrintReview : undefined}
      title="Review details"
      description="Review the customer feedback and event context shared with your business."
      headerMeta={
        review ? (
          <>
            <Badge
              tone={review.visibility === "visible" ? "success" : "neutral"}
              size="compact"
            >
              {review.visibility === "visible" ? "Visible" : "Hidden"}
            </Badge>
            <span
              className="inline-flex items-center gap-1.5 rounded-full border border-feasta-border-soft bg-feasta-canvas px-2.5 py-0.5 text-xs font-bold text-foreground"
              aria-label={`${review.rating} out of 5 stars`}
            >
              <Star
                aria-hidden="true"
                className={`size-3.5 ${filledRatingStarClassName}`}
              />
              {review.rating}/5
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-feasta-text-secondary">
              <span aria-hidden="true">·</span>
              Received {formatShortDate(review.createdAt)}
            </span>
          </>
        ) : undefined
      }
      footerMeta={
        review ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
              Last updated{" "}
              {formatDateTime(review.updatedAt ?? review.createdAt)}
            </span>
          </div>
        ) : undefined
      }
    >
      {loading ? (
        <DetailReviewLoadingSkeleton
          variant="review"
          label="Loading review details"
        />
      ) : error ? (
        <div
          className="grid gap-4 rounded-[18px] border border-destructive/30 bg-destructive-subtle/40 p-5"
          role="alert"
        >
          <div>
            <p className="font-semibold text-foreground">
              Review details are unavailable
            </p>
            <p className="mt-1 text-sm text-muted-foreground">{error}</p>
          </div>
          <div>
            <Button variant="secondary" size="compact" onClick={onRetry}>
              Try again
            </Button>
          </div>
        </div>
      ) : review ? (
        <div className="grid min-w-0 items-start gap-4 @2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] @2xl:gap-5 print:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="grid min-w-0 gap-4 @2xl:gap-5">
            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Review
              </h3>

              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-feasta-divider pb-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-tint text-primary-strong">
                    <UserRound aria-hidden="true" className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Customer
                    </p>
                    <p className="truncate text-base font-extrabold text-foreground">
                      {review.customerDisplayName}
                    </p>
                  </div>
                </div>

                <div
                  className="inline-flex shrink-0 items-center gap-2 rounded-full border border-feasta-border-soft bg-feasta-canvas px-3 py-1.5"
                  aria-label={`${review.rating} out of 5 stars`}
                >
                  <span className="inline-flex gap-0.5" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        className={`size-4 ${
                          star <= review.rating
                            ? filledRatingStarClassName
                            : emptyRatingStarClassName
                        }`}
                      />
                    ))}
                  </span>
                  <span
                    className="text-xs font-extrabold text-foreground"
                    aria-hidden="true"
                  >
                    {review.rating}/5
                  </span>
                </div>
              </div>

              <div className="grid min-w-0 gap-2 rounded-xl border border-feasta-divider bg-feasta-canvas/80 p-4">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-feasta-text-tertiary">
                  <MessageSquareQuote
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-primary-strong"
                  />
                  Customer review
                </p>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground @sm:text-[15px] @sm:leading-7">
                  {review.comment}
                </p>
              </div>
            </section>

            {review.providerReply ? (
              <section
                data-print-card=""
                className="grid min-w-0 gap-3 rounded-[18px] border border-primary/20 bg-primary-tint/35 p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
              >
                <div className="flex items-center gap-2">
                  <MessageSquareQuote
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary-strong"
                  />
                  <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-primary-strong">
                    Your reply
                  </h3>
                </div>
                <p className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
                  {review.providerReply}
                </p>
                <p className="text-xs font-medium text-feasta-text-secondary">
                  Replied{" "}
                  {review.providerReplyAt
                    ? formatDateTime(review.providerReplyAt)
                    : "at an unavailable time"}
                </p>
              </section>
            ) : null}
          </div>

          <div className="grid min-w-0 gap-4 @2xl:gap-5">
            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Event &amp; service
              </h3>

              <dl className="grid min-w-0 gap-4 @sm:grid-cols-2">
                <div className="grid min-w-0 content-start gap-1">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <CalendarDays aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
                    Event type
                  </dt>
                  <dd className="break-words text-sm font-bold text-foreground">
                    {formatLabel(review.context.eventType)}
                  </dd>
                </div>

                <div className="grid min-w-0 content-start gap-1">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <CalendarDays aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
                    Event date
                  </dt>
                  <dd className="break-words text-sm font-bold text-foreground">
                    {formatDate(review.context.eventDate)}
                  </dd>
                </div>

                <div className="grid min-w-0 content-start gap-1 border-t border-feasta-divider pt-3.5 @sm:col-span-2">
                  <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <PackageOpen aria-hidden="true" className="size-3.5 shrink-0 text-primary-strong" />
                    Service / package
                  </dt>
                  <dd className="break-words text-sm font-bold text-foreground">
                    {review.context.serviceSummary}
                  </dd>
                </div>
              </dl>
            </section>

            <section
              data-print-card=""
              className="grid min-w-0 gap-4 rounded-[18px] border border-feasta-border-soft bg-white p-5 shadow-[0_4px_16px_rgb(0_75_59/0.04)]"
            >
              <h3 className="text-[11px] font-extrabold uppercase tracking-[0.09em] text-feasta-text-tertiary">
                Visibility &amp; activity
              </h3>

              <div className="grid justify-items-start gap-2 border-b border-feasta-divider pb-4">
                <Badge
                  tone={review.visibility === "visible" ? "success" : "neutral"}
                  size="compact"
                  className="w-fit"
                >
                  {review.visibility === "visible" ? "Visible" : "Hidden"}
                </Badge>
                <p className="text-xs leading-5 text-feasta-text-secondary sm:text-sm">
                  {review.visibility === "visible"
                    ? "Visible to customers on your public provider profile."
                    : "Hidden from public view."}
                </p>
              </div>

              <dl className="grid min-w-0 gap-3.5 @sm:grid-cols-2">
                <div className="grid min-w-0 content-start gap-1">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Created
                  </dt>
                  <dd className="break-words text-xs font-bold text-foreground sm:text-sm">
                    {formatDateTime(review.createdAt)}
                  </dd>
                </div>
                <div className="grid min-w-0 content-start gap-1">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Updated
                  </dt>
                  <dd className="break-words text-xs font-bold text-foreground sm:text-sm">
                    {review.updatedAt
                      ? formatDateTime(review.updatedAt)
                      : "Not updated"}
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>
      ) : null}
    </DetailDrawer>
  );
}

function formatLabel(value: string): string {
  return value
    .replaceAll("_", " ")
    .replace(/\b\w/gu, (character) => character.toUpperCase());
}

function formatShortDate(value: string): string {
  return formatDateValue(value, {dateStyle: "medium"});
}

function formatDate(value: string): string {
  return formatDateValue(value, {dateStyle: "long"});
}

function formatDateTime(value: string): string {
  return formatDateValue(value, {dateStyle: "medium", timeStyle: "short"});
}

function formatDateValue(
  value: string,
  options: Intl.DateTimeFormatOptions,
): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not available";

  return new Intl.DateTimeFormat("en-PH", {
    ...options,
    timeZone: "Asia/Manila",
  }).format(date);
}
