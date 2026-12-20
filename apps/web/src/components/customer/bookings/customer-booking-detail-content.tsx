"use client";

import type {BookingChangeStatusResponse, CustomerPaymentChoice} from "@feasta/shared-types";

import {
  Building2,
  CalendarDays,
  CircleCheckBig,
  Info,
  MessageSquareText,
  PhilippinePeso,
  Star,
  Users,
  WalletCards,
} from "lucide-react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {useEffect, useId, useRef, useState, useTransition} from "react";
import {useBookingChanges} from "@/lib/customer/bookings/use-booking-changes";

import {
  boundedText,
  formatBookingLabel,
  formatBookingDate,
  formatBookingTimeRange,
  formatCount,
  formatCurrency,
} from "@/components/customer/bookings/booking-formatters";
import {CustomerBookingPaymentAction} from "./customer-booking-payment-action";
import {CustomerCancellationAction} from "./customer-cancellation-action";
import {CustomerBookingCancellationDialog} from "@/components/customer/bookings/customer-booking-cancellation-dialog";
import {CustomerBookingCancellationStatus} from "@/components/customer/bookings/customer-booking-cancellation-status";
import {CustomerBookingChangeDialog} from "@/components/customer/bookings/customer-booking-change-dialog";
import {CustomerBookingChangeStatus} from "@/components/customer/bookings/customer-booking-change-status";
import {CustomerBookingProviderRequestCard} from "@/components/customer/bookings/customer-booking-provider-request-card";
import {CustomerBookingReviewDialog} from "@/components/customer/bookings/customer-booking-review-dialog";
import {CustomerBookingComplaintAction} from "./customer-booking-complaint-action";
import {feastaToast} from "@/components/feedback/toast";
import {Button} from "@/components/ui/button";
import {
  canStartCustomerBookingPayment,
} from "@/lib/customer/bookings/customer-booking-payment";
import {canCustomerReviewProviderRequest} from "@/lib/customer/bookings/customer-booking-review";
import {
  enqueueCustomerReviewPrompts,
  markCustomerReviewPromptsHandled,
} from "@/lib/customer/reviews/customer-review-prompt";
import type {CustomerBookingDetails} from "@/lib/customer/bookings/customer-booking-types";
import {openCustomerProviderRequestChat} from "@/lib/customer/messages/customer-chat-client";
import {
  createCustomerPaymentCheckout,
  redirectToCustomerPaymentCheckout,
} from "@/lib/customer/payments/customer-payment-client";
import {isChatLifecycleEligible} from "@/lib/messaging/chat-lifecycle";

type CustomerBookingDetailContentProps = {
  details: CustomerBookingDetails;
};

const SAFE_DOCUMENT_ID = /^[A-Za-z0-9_-]{1,160}$/u;

function CustomerBookingDetailContent({
  details,
}: CustomerBookingDetailContentProps) {
  const {booking, providerRequests} = details;
  const router = useRouter();
  const [paymentRequestId, setPaymentRequestId] = useState<string | null>(null);
  const [paymentRequestChoice, setPaymentRequestChoice] =
    useState<CustomerPaymentChoice | null>(null);
  const [messageRequestId, setMessageRequestId] = useState<string | null>(null);
  const [refreshPending, startRefresh] = useTransition();
  const [selectedReviewRequestId, setSelectedReviewRequestId] =
    useState<string | null>(null);
  const [selectedCancellationRequestId, setSelectedCancellationRequestId] =
    useState<string | null>(null);
  const [selectedCancellationTriggerId, setSelectedCancellationTriggerId] =
    useState<string | null>(null);
  const [selectedChangeStatusData, setSelectedChangeStatusData] =
    useState<BookingChangeStatusResponse | null>(null);
  const [selectedChangeTriggerId, setSelectedChangeTriggerId] =
    useState<string | null>(null);
  const [changeRefreshTokens, setChangeRefreshTokens] =
    useState<Readonly<Record<string, number>>>({});
  const realtime = useBookingChanges([booking], async () => {
    startRefresh(() => router.refresh());
  }, refreshPending || paymentRequestId !== null || selectedReviewRequestId !== null || selectedCancellationRequestId !== null || selectedChangeStatusData !== null);
  const [cancellationRefreshTokens, setCancellationRefreshTokens] =
    useState<Readonly<Record<string, number>>>({});
  const cancellationTriggerPrefix = useId();
  const [reviewedRequestIds, setReviewedRequestIds] =
    useState<ReadonlySet<string>>(() => new Set());
  const previousBookingStatusRef = useRef(booking.status);

  useEffect(() => {
    const previousStatus = previousBookingStatusRef.current;
    previousBookingStatusRef.current = booking.status;

    if (
      previousStatus !== "completed" &&
      booking.status === "completed" &&
      booking.realtime?.customerId
    ) {
      const reviewablePrompts = providerRequests
        .filter(
          (request) =>
            !reviewedRequestIds.has(request.providerRequestId) &&
            canCustomerReviewProviderRequest(booking, request),
        )
        .map((request) => ({
          providerRequestId: request.providerRequestId,
          bookingId: booking.id,
          bookingCode: booking.bookingCode,
          providerName: request.providerName,
          serviceName:
            request.packageName?.trim() ||
            request.services[0]?.name?.trim() ||
            booking.packageName?.trim() ||
            "Booked service",
          eventType: booking.eventType,
          eventDate: booking.eventDate,
          completedAt: request.completedAt ?? booking.completedAt,
        }));

      if (reviewablePrompts.length > 0) {
        enqueueCustomerReviewPrompts(
          booking.realtime.customerId,
          reviewablePrompts,
        );
      }
    }
  }, [booking, providerRequests, reviewedRequestIds]);
  const selectedReviewRequest = providerRequests.find(
    (request) => request.providerRequestId === selectedReviewRequestId,
  ) ?? null;
  const selectedCancellationRequest = providerRequests.find(
    (request) => request.providerRequestId === selectedCancellationRequestId,
  ) ?? null;

  function openCancellation(
    providerRequestId: string,
    triggerId: string,
  ) {
    setSelectedCancellationTriggerId(triggerId);
    setSelectedCancellationRequestId(providerRequestId);
  }

  async function startCheckout(providerRequestId: string, paymentChoice: CustomerPaymentChoice, customAmountInCentavos?: number) {
    if (paymentRequestId !== null) return;

    const request = providerRequests.find(
      (candidate) => candidate.providerRequestId === providerRequestId,
    );

    if (!request || !canStartCustomerBookingPayment(request, booking.id)) {
      feastaToast.error(
        "This payment is no longer available. Refresh the booking to see its latest status.",
      );
      return;
    }

    setPaymentRequestId(providerRequestId);
    setPaymentRequestChoice(paymentChoice);

    try {
      const checkout = await createCustomerPaymentCheckout(providerRequestId, paymentChoice, customAmountInCentavos);
      redirectToCustomerPaymentCheckout(checkout);
    } catch (error: unknown) {
      feastaToast.error(
        error instanceof Error && error.message.trim()
          ? error.message
          : "We couldn't start the payment checkout. Please try again.",
      );
    } finally {
      setPaymentRequestId(null);
      setPaymentRequestChoice(null);
    }
  }

  async function openMessaging(providerRequestId: string) {
    if (messageRequestId !== null) return;
    const request = providerRequests.find(
      (candidate) => candidate.providerRequestId === providerRequestId,
    );

    if (!request || !canMessageProviderRequest(request, booking)) {
      feastaToast.error(
        "Messaging is unavailable for this provider request.",
      );
      return;
    }

    setMessageRequestId(providerRequestId);
    try {
      const room = await openCustomerProviderRequestChat(providerRequestId);
      router.push(
        `/customer/messages?room=${encodeURIComponent(room.chatRoomId)}`,
      );
    } catch (error: unknown) {
      feastaToast.error(
        error instanceof Error && error.message.trim()
          ? error.message
          : "The conversation could not be opened. Please try again.",
      );
    } finally {
      setMessageRequestId(null);
    }
  }

  return (
    <div className="grid min-w-0 gap-4 sm:gap-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm">
        {realtime.unavailable ? <span role="status">Live updates unavailable.</span> : null}
        <Button variant="ghost" size="compact" disabled={refreshPending || paymentRequestId !== null || realtime.refreshing}
          onClick={() => { if (realtime.unavailable) realtime.retry(); startRefresh(() => router.refresh()); }}>Refresh booking</Button>
      </div>
      <DetailSection title="Event details" icon={<CalendarDays />}>
        <dl className="grid gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2">
          <DetailField label="Event type" value={formatBookingLabel(boundedText(booking.eventType, "Unspecified event", 120))} />
          <DetailField
            label="Schedule"
            value={formatBookingDate(booking.eventDate)}
            secondary={formatBookingTimeRange(booking.eventTime, booking.eventEndTime)}
          />
          <DetailField label="Guest count" value={`${formatCount(booking.guestCount)} guests`} />
          <DetailField
            label="Location"
            value={boundedText(booking.eventLocation, "Location not provided", 160)}
            secondary={boundedText(booking.eventAddress, "", 240) || undefined}
          />
        </dl>
      </DetailSection>

      <DetailSection title="Event estimate" icon={<PhilippinePeso />}>
        <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-muted/30 p-3.5 sm:flex-row sm:items-end sm:justify-between sm:gap-4 sm:p-4">
          <p className="text-sm font-semibold text-muted-foreground">Estimated event total</p>
          <p className="min-w-0 break-words text-xl font-black tabular-nums sm:text-2xl">
            {formatCurrency(booking.estimatedEventTotal)}
          </p>
        </div>
        <p className="mt-3 flex min-w-0 items-start gap-2 text-xs leading-5 text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>View the available payment options for each service below.</span>
        </p>
      </DetailSection>

      <DetailSection title={providerRequests.length === 1 ? "Booked service" : "Booked services"} icon={<Users />}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p className="min-w-0 text-sm leading-6 text-muted-foreground">
            Review your services and their next steps.
          </p>
          <span className="shrink-0 rounded-full bg-primary-tint px-2.5 py-1 text-xs font-bold text-primary">
            {formatCount(providerRequests.length)} {providerRequests.length === 1 ? "service" : "services"}
          </span>
        </div>
        {providerRequests.length > 0 ? (
          <div className="mt-4 grid gap-4">
            {providerRequests.map((request, index) => (
              <CustomerBookingProviderRequestCard
                key={request.id}
                request={request}
                onArrangementUpdated={() => startRefresh(() => router.refresh())}
                durableConfirmation
                hideInitialPaymentReminder={["cancelled", "expired"].includes(booking.status)}
                complaintAction={SAFE_DOCUMENT_ID.test(request.providerRequestId) && request.id === request.providerRequestId && request.mainEventId === booking.id ?
                  <CustomerBookingComplaintAction key={request.providerRequestId} providerRequestId={request.providerRequestId} providerName={boundedText(request.providerName, "provider", 80)} /> : undefined}
                paymentAction={<CustomerBookingPaymentAction
                  request={request}
                  bookingId={booking.id}
                  paymentRequestId={paymentRequestId}
                  paymentRequestChoice={paymentRequestChoice}
                  onPay={startCheckout}
                />}
                messageAction={messageActionForRequest({
                  request,
                  booking,
                  messageRequestId,
                  onMessage: openMessaging,
                })}
                providerAction={providerActionForRequest(request, booking.id)}
                reviewAction={reviewActionForRequest({
                  request,
                  booking,
                  reviewed: reviewedRequestIds.has(request.providerRequestId),
                  onReview: setSelectedReviewRequestId,
                })}
                changeRequestPanel={
                  SAFE_DOCUMENT_ID.test(request.providerRequestId) &&
                  request.id === request.providerRequestId &&
                  request.mainEventId === booking.id ? (
                    <CustomerBookingChangeStatus
                      providerRequestId={request.providerRequestId}
                      requestStatus={request.status}
                      hasChangeHistory={Boolean(
                        (request.rescheduleCount ?? 0) > 0 ||
                        request.latestChangeRequestStatus,
                      )}
                      refreshToken={changeRefreshTokens[request.providerRequestId] ?? 0}
                      triggerId={`${cancellationTriggerPrefix}-change-${index}`}
                      canMessageProvider={canMessageProviderRequest(request, booking)}
                      onOpenDialog={(data) => {
                        setSelectedChangeTriggerId(`${cancellationTriggerPrefix}-change-${index}`);
                        setSelectedChangeStatusData(data);
                      }}
                      onMessageProvider={() => openMessaging(request.providerRequestId)}
                      onStatusChanged={() => {
                        setChangeRefreshTokens((current) => ({
                          ...current,
                          [request.providerRequestId]: (current[request.providerRequestId] ?? 0) + 1,
                        }));
                        startRefresh(() => router.refresh());
                      }}
                    />
                  ) : undefined
                }
                cancellationStatus={canonicalCancellationStatusForRequest({
                  request,
                  bookingId: booking.id,
                  refreshToken: cancellationRefreshTokens[request.providerRequestId] ?? 0,
                })}
                cancellationAction={cancellationActionForRequest({
                  request,
                  bookingId: booking.id,
                  triggerId: `${cancellationTriggerPrefix}-cancellation-${index}`,
                  onCancel: openCancellation,
                })}
              />
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-card border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
            No services are attached to this booking.
          </p>
        )}
      </DetailSection>

      <DetailSection title="Next actions" icon={<WalletCards />}>
        <p className="text-sm leading-6 text-muted-foreground">
          View your payment history for this booking.
        </p>
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <Button asChild variant="secondary" size="compact">
            <Link href="/customer/payments">
              <WalletCards aria-hidden="true" className="size-4" />
              View payments
            </Link>
          </Button>
        </div>
      </DetailSection>

      {selectedReviewRequest ? (
        <CustomerBookingReviewDialog
          key={selectedReviewRequest.providerRequestId}
          request={selectedReviewRequest}
          onClose={() => setSelectedReviewRequestId(null)}
          onSubmitted={(providerRequestId) => {
            if (booking.realtime?.customerId) {
              markCustomerReviewPromptsHandled(
                booking.realtime.customerId,
                [providerRequestId],
              );
            }
            setReviewedRequestIds((current) =>
              new Set([...current, providerRequestId]));
            setSelectedReviewRequestId(null);
          }}
        />
      ) : null}

      {selectedCancellationRequest ? (
        <CustomerBookingCancellationDialog
          key={selectedCancellationRequest.providerRequestId}
          request={selectedCancellationRequest}
          onClose={() => setSelectedCancellationRequestId(null)}
          onStatusChanged={(providerRequestId) => {
            setCancellationRefreshTokens((current) => ({
              ...current,
              [providerRequestId]: (current[providerRequestId] ?? 0) + 1,
            }));
          }}
          restoreFocusId={selectedCancellationTriggerId ?? undefined}
        />
      ) : null}

      {selectedChangeStatusData ? (
        <CustomerBookingChangeDialog
          key={selectedChangeStatusData.providerRequestId}
          statusData={selectedChangeStatusData}
          onClose={() => setSelectedChangeStatusData(null)}
          onSubmitted={() => {
            const reqId = selectedChangeStatusData.providerRequestId;
            setChangeRefreshTokens((current) => ({
              ...current,
              [reqId]: (current[reqId] ?? 0) + 1,
            }));
            startRefresh(() => router.refresh());
          }}
          restoreFocusId={selectedChangeTriggerId ?? undefined}
        />
      ) : null}
    </div>
  );
}

function canonicalCancellationStatusForRequest({
  request,
  bookingId,
  refreshToken,
}: {
  request: CustomerBookingDetails["providerRequests"][number];
  bookingId: string;
  refreshToken: number;
}) {
  if (
    !SAFE_DOCUMENT_ID.test(request.providerRequestId) ||
    request.id !== request.providerRequestId ||
    request.mainEventId !== bookingId
  ) {
    return undefined;
  }

  return (
    <CustomerBookingCancellationStatus
      providerRequestId={request.providerRequestId}
      providerName={request.providerName}
      refreshToken={refreshToken}
    />
  );
}

function cancellationActionForRequest({
  request,
  bookingId,
  triggerId,
  onCancel,
}: {
  request: CustomerBookingDetails["providerRequests"][number];
  bookingId: string;
  triggerId: string;
  onCancel: (providerRequestId: string, triggerId: string) => void;
}) {
  if (
    !SAFE_DOCUMENT_ID.test(request.providerRequestId) ||
    request.id !== request.providerRequestId ||
    request.mainEventId !== bookingId
  ) {
    return undefined;
  }

  const providerName = boundedText(request.providerName, "provider", 80);
  return (
    <CustomerCancellationAction providerRequestId={request.providerRequestId} providerName={providerName}
      triggerId={triggerId} onOpen={() => onCancel(request.providerRequestId, triggerId)} />
  );
}

function reviewActionForRequest({
  request,
  booking,
  reviewed,
  onReview,
}: {
  request: CustomerBookingDetails["providerRequests"][number];
  booking: CustomerBookingDetails["booking"];
  reviewed: boolean;
  onReview: (providerRequestId: string) => void;
}) {
  if (
    !SAFE_DOCUMENT_ID.test(request.providerRequestId) ||
    request.id !== request.providerRequestId ||
    request.mainEventId !== booking.id ||
    !SAFE_DOCUMENT_ID.test(request.providerId)
  ) {
    return undefined;
  }

  if (request.reviewStatus === "submitted" || reviewed) {
    return (
      <div
        className="flex min-w-0 items-start gap-3 rounded-xl border border-success/20 bg-success-subtle p-3.5"
        role="status"
        aria-label={`Review submitted for ${boundedText(request.providerName, "provider", 80)}`}
      >
        <CircleCheckBig aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-success" />
        <div className="min-w-0">
          <p className="font-bold text-success">Review submitted</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            Your feedback for this provider service is recorded.
          </p>
        </div>
      </div>
    );
  }

  if (!canCustomerReviewProviderRequest(booking, request)) {
    return undefined;
  }

  const providerName = boundedText(request.providerName, "provider", 80);
  return (
    <div className="grid gap-2 rounded-xl border border-primary/15 bg-primary-tint p-3.5">
      <div>
        <p className="text-sm font-bold">Share your experience</p>
        <p className="mt-1 text-xs leading-5 text-muted-foreground">
          Reviews are submitted separately for each completed provider service.
        </p>
      </div>
      <Button
        fullWidth
        aria-label={`Leave a review for ${providerName}`}
        onClick={() => onReview(request.providerRequestId)}
      >
        <Star aria-hidden="true" className="size-5" />
        Leave a review
      </Button>
    </div>
  );
}

function providerActionForRequest(
  request: CustomerBookingDetails["providerRequests"][number],
  bookingId: string,
) {
  if (
    !SAFE_DOCUMENT_ID.test(request.providerId) ||
    request.id !== request.providerRequestId ||
    request.mainEventId !== bookingId
  ) {
    return undefined;
  }

  const providerName = boundedText(
    request.providerName,
    "provider",
    80,
  );

  return (
    <Button asChild variant="secondary" fullWidth>
      <Link
        href={`/customer/providers/${encodeURIComponent(request.providerId)}`}
        aria-label={`View ${providerName} provider profile`}
      >
        <Building2 aria-hidden="true" className="size-5" />
        View Provider
      </Link>
    </Button>
  );
}

function messageActionForRequest({
  request,
  booking,
  messageRequestId,
  onMessage,
}: {
  request: CustomerBookingDetails["providerRequests"][number];
  booking: CustomerBookingDetails["booking"];
  messageRequestId: string | null;
  onMessage: (providerRequestId: string) => Promise<void>;
}) {
  if (!canMessageProviderRequest(request, booking)) return undefined;
  const loading = messageRequestId === request.providerRequestId;

  return (
    <Button
      variant="secondary"
      fullWidth
      loading={loading}
      loadingLabel="Opening messages…"
      disabled={messageRequestId !== null}
      onClick={() => void onMessage(request.providerRequestId)}
    >
      <MessageSquareText aria-hidden="true" className="size-5" />
      Message Provider
    </Button>
  );
}

function canMessageProviderRequest(
  request: CustomerBookingDetails["providerRequests"][number],
  booking: CustomerBookingDetails["booking"],
): boolean {
  return SAFE_DOCUMENT_ID.test(request.providerRequestId) &&
    request.id === request.providerRequestId &&
    request.mainEventId === booking.id &&
    SAFE_DOCUMENT_ID.test(request.providerId) &&
    isChatLifecycleEligible(request.status, booking.status);
}

function DetailSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  const headingId = `customer-booking-${title.toLowerCase().replaceAll(" ", "-")}`;

  return (
    <section aria-labelledby={headingId} className="min-w-0 overflow-hidden rounded-card border border-border bg-card p-3.5 shadow-none sm:p-5">
      <div className="mb-3 flex min-w-0 items-center gap-2.5 sm:mb-4 sm:gap-3">
        <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-primary-tint text-primary sm:size-9 [&_svg]:size-4">
          {icon}
        </span>
        <h2 id={headingId} className="min-w-0 break-words text-base font-black tracking-tight sm:text-lg lg:text-xl">{title}</h2>
      </div>
      {children}
    </section>
  );
}

function DetailField({
  label,
  value,
  secondary,
}: {
  label: string;
  value: string;
  secondary?: string;
}) {
  return (
    <div className="min-w-0 bg-card p-3.5 sm:p-4">
      <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-2 break-words [overflow-wrap:anywhere] font-semibold">{value}</dd>
      {secondary ? <dd className="mt-1 break-words [overflow-wrap:anywhere] text-sm leading-5 text-muted-foreground">{secondary}</dd> : null}
    </div>
  );
}

export {CustomerBookingDetailContent, type CustomerBookingDetailContentProps};
