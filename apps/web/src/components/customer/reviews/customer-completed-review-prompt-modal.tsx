"use client";

import {CheckCircle2, CircleCheckBig, Star, Store} from "lucide-react";
import {useEffect, useRef, useState} from "react";

import {
  boundedText,
  formatBookingDate,
  formatBookingLabel,
} from "@/components/customer/bookings/booking-formatters";
import {feastaToast} from "@/components/feedback/toast";
import {FormField} from "@/components/forms/form-field";
import {Button} from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {Textarea} from "@/components/ui/textarea";
import {submitCustomerReview} from "@/lib/customer/reviews/customer-review-client";
import type {PendingCustomerReviewPrompt} from "@/lib/customer/reviews/customer-review-prompt";
import type {CustomerReviewRating} from "@/lib/customer/reviews/customer-review-types";
import {cn} from "@/lib/utils";

const RATINGS: readonly CustomerReviewRating[] = [1, 2, 3, 4, 5];

function ratingDescriptor(rating: CustomerReviewRating | null): string {
  switch (rating) {
    case 1:
      return "1/5 · Poor";
    case 2:
      return "2/5 · Fair";
    case 3:
      return "3/5 · Good";
    case 4:
      return "4/5 · Very good";
    case 5:
      return "5/5 · Excellent";
    default:
      return "Choose a star rating";
  }
}

export type CustomerCompletedReviewPromptModalProps = {
  open: boolean;
  prompts: readonly PendingCustomerReviewPrompt[];
  onDismissCurrent: (providerRequestId: string) => void;
  onDismissAll: (providerRequestIds: readonly string[]) => void;
  onSubmitted: (providerRequestId: string) => void;
};

export function CustomerCompletedReviewPromptModal({
  open,
  prompts,
  onDismissCurrent,
  onDismissAll,
  onSubmitted,
}: CustomerCompletedReviewPromptModalProps) {
  const current = prompts[0] ?? null;
  const remainingCount = prompts.length;
  const hasNext = remainingCount > 1;

  const [rating, setRating] = useState<CustomerReviewRating | null>(null);
  const [comment, setComment] = useState("");
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [previousSubmittedProvider, setPreviousSubmittedProvider] = useState<string | null>(null);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(
    current?.providerRequestId ?? null,
  );
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (current && activeRequestId !== current.providerRequestId) {
    setActiveRequestId(current.providerRequestId);
    setRating(null);
    setComment("");
    setRatingError(null);
    setCommentError(null);
    setSubmissionError(null);
  }

  if (!open || !current) {
    return null;
  }

  const providerName = boundedText(current.providerName, "Provider", 100);
  const serviceName = boundedText(current.serviceName, "Booked service", 120);
  const eventLabel = formatBookingLabel(
    boundedText(current.eventType, "", 80),
  );
  const eventDateText = current.eventDate
    ? formatBookingDate(current.eventDate)
    : null;
  const contextParts = [
    eventLabel && eventLabel !== "Unspecified event" ? eventLabel : null,
    eventDateText,
  ].filter((part): part is string => Boolean(part));
  const contextLine =
    contextParts.length > 0
      ? contextParts.join(" · ")
      : boundedText(current.bookingCode, "", 60) || null;

  async function handleSubmit() {
    if (submittingRef.current || !current) return;

    const normalizedComment = comment.trim();
    const nextRatingError =
      rating === null ? "Choose a rating from 1 to 5 stars." : null;
    const nextCommentError =
      normalizedComment.length < 2
        ? "Enter at least 2 characters."
        : normalizedComment.length > 2_000
          ? "Keep your review to 2,000 characters or fewer."
          : null;

    setRatingError(nextRatingError);
    setCommentError(nextCommentError);
    setSubmissionError(null);
    if (nextRatingError || nextCommentError || rating === null) return;

    submittingRef.current = true;
    setSubmitting(true);

    try {
      const result = await submitCustomerReview({
        providerRequestId: current.providerRequestId,
        rating,
        comment: normalizedComment,
      });
      if (!mountedRef.current) return;

      if (hasNext) {
        setPreviousSubmittedProvider(providerName);
      } else {
        setPreviousSubmittedProvider(null);
      }
      onSubmitted(current.providerRequestId);
      feastaToast.success(
        result.created
          ? `Your review for ${providerName} was submitted.`
          : `Your review for ${providerName} was already submitted.`,
      );
    } catch (error: unknown) {
      if (!mountedRef.current) return;
      setSubmissionError(
        error instanceof Error && error.message.trim()
          ? error.message
          : "Your review could not be submitted. Please try again.",
      );
    } finally {
      submittingRef.current = false;
      if (mountedRef.current) {
        setSubmitting(false);
      }
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !submittingRef.current) {
          setPreviousSubmittedProvider(null);
          onDismissAll(prompts.map((item) => item.providerRequestId));
        }
      }}
    >
      <DialogContent
        className="overflow-hidden border-t-4 border-t-primary p-6"
        onEscapeKeyDown={(event) => {
          if (submittingRef.current) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (submittingRef.current) event.preventDefault();
        }}
      >
        <div className="flex flex-wrap items-center gap-2 pr-10">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-tint px-3 py-1 text-xs font-bold text-primary">
            <CheckCircle2 aria-hidden="true" className="size-3.5" />
            Event completed
          </span>
          {remainingCount > 1 ? (
            <span className="inline-flex items-center rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-semibold text-muted-foreground">
              {remainingCount} providers to review
            </span>
          ) : null}
        </div>

        {previousSubmittedProvider ? (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-success/20 bg-success-subtle px-3 py-2 text-xs font-semibold text-success"
          >
            <CircleCheckBig aria-hidden="true" className="size-4 shrink-0" />
            <span>Review submitted for {previousSubmittedProvider}.</span>
          </div>
        ) : null}

        <DialogHeader>
          <DialogTitle>How was {providerName}?</DialogTitle>
          <DialogDescription>
            Rate your completed booking and share a short review to help other customers.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/40 p-3.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary-tint text-primary">
            <Store aria-hidden="true" className="size-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-foreground">
              {serviceName}
            </p>
            {contextLine ? (
              <p className="mt-0.5 text-xs text-muted-foreground">
                {contextLine}
              </p>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4">
          <fieldset
            className="grid gap-2"
            aria-describedby={
              ratingError ? "completed-review-prompt-rating-error" : undefined
            }
          >
            <legend className="text-sm font-bold">
              Rating{" "}
              <span aria-hidden="true" className="text-destructive">
                *
              </span>
              <span className="sr-only"> required</span>
            </legend>
            <div
              className="flex flex-wrap gap-2"
              role="radiogroup"
              aria-label="Review rating"
            >
              {RATINGS.map((value) => {
                const filled = rating !== null && value <= rating;
                return (
                  <label
                    key={value}
                    className={cn(
                      "inline-flex min-h-12 min-w-12 cursor-pointer items-center justify-center gap-1 rounded-lg border px-3 font-bold transition-colors focus-within:ring-2 focus-within:ring-ring",
                      rating === value
                        ? "border-primary bg-primary text-primary-foreground"
                        : filled
                          ? "border-primary/40 bg-primary-tint text-primary"
                          : "border-input bg-card text-foreground hover:bg-secondary",
                    )}
                  >
                    <input
                      className="sr-only"
                      type="radio"
                      name="completed-review-prompt-rating"
                      value={value}
                      checked={rating === value}
                      disabled={submitting}
                      aria-label={`${value} ${value === 1 ? "star" : "stars"}`}
                      onChange={() => {
                        setRating(value);
                        setRatingError(null);
                      }}
                    />
                    <Star
                      aria-hidden="true"
                      className="size-4"
                      fill={filled ? "currentColor" : "none"}
                    />
                    {value}
                  </label>
                );
              })}
            </div>
            <p className="text-xs font-semibold text-muted-foreground">
              {ratingDescriptor(rating)}
            </p>
            {ratingError ? (
              <p
                id="completed-review-prompt-rating-error"
                className="text-sm font-semibold text-destructive"
                role="alert"
              >
                {ratingError}
              </p>
            ) : null}
          </fieldset>

          <FormField
            id="completed-review-prompt-comment"
            label="Your review (required)"
            description={`${comment.length.toLocaleString("en-PH")}/2,000 characters`}
            error={commentError ?? undefined}
          >
            <Textarea
              required
              disabled={submitting}
              value={comment}
              maxLength={2_000}
              placeholder="Share what stood out about the food, service, or setup..."
              onChange={(event) => {
                setComment(event.currentTarget.value);
                setCommentError(null);
              }}
            />
          </FormField>

          {submissionError ? (
            <p
              className="rounded-lg border border-destructive/20 bg-destructive-subtle p-3 text-sm font-semibold text-destructive"
              role="alert"
            >
              {submissionError}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            disabled={submitting}
            onClick={() => {
              setPreviousSubmittedProvider(null);
              onDismissCurrent(current.providerRequestId);
            }}
          >
            {hasNext ? "Skip for now" : "Maybe later"}
          </Button>
          <Button
            type="button"
            loading={submitting}
            loadingLabel="Submitting review"
            onClick={() => void handleSubmit()}
          >
            <Star aria-hidden="true" className="size-4" />
            Submit review
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
