"use client";

import {useEffect, useId, useMemo, useRef, useState, type FormEvent} from "react";
import {httpsCallable} from "firebase/functions";
import Link from "next/link";
import {CustomerEventAddressMap, type EventMapCoordinates} from "@/components/customer/bookings/customer-event-address-map";
import {ProviderDatePicker} from "@/components/customer/bookings/provider-date-picker";
import {SharedEventDetailsCard} from "@/components/customer/event-list/shared-event-details-card";
import {CustomerAuthLink} from "@/components/customer/layout/customer-auth-provider";
import {Button} from "@/components/ui/button";
import {Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {DROP_OFF_TIME_HELPER} from "@/lib/catering/catering-schedule";
import {getCustomerProviderCalendarAvailability} from "@/lib/customer/bookings/customer-provider-availability-client";
import {
  planSharedEventPrefill,
  sharedEventCandidates,
} from "@/lib/customer/event-list/shared-event-details";
import {useSharedEventListItems} from "@/lib/customer/event-list/use-shared-event-list-items";
import {auth, functions, initializeBrowserAppCheck} from "@/lib/firebase/client";

const money = new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"});
const ADDRESS_MIN_LENGTH = 5;
const ADDRESS_MAX_LENGTH = 500;
const INSTRUCTIONS_MAX_LENGTH = 2000;

type FieldErrors = {
  eventDate?: string;
  eventTime?: string;
  eventEndTime?: string;
  address?: string;
  instructions?: string;
};

function manilaTodayKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function validateEventDate(value: string, blocked: boolean): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Choose an available event date from the calendar.";
  if (!isValidCalendarDate(trimmed)) return "Select a valid event date.";
  if (trimmed < manilaTodayKey()) return "Choose a future event date.";
  if (blocked) return "This date is no longer available. Choose another date.";
  return undefined;
}

function validateEventTime(value: string, eventDate: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Choose a start time.";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(trimmed)) return "Enter a valid start time.";
  const normalizedDate = eventDate.trim();
  if (isValidCalendarDate(normalizedDate) && normalizedDate >= manilaTodayKey()) {
    const scheduledMs = Date.parse(`${normalizedDate}T${trimmed}:00+08:00`);
    if (!Number.isFinite(scheduledMs) || scheduledMs <= Date.now()) {
      return "Choose a future start time.";
    }
  }
  return undefined;
}

function validateEventEndTime(value: string, startTime: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Choose an end time.";
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(trimmed)) return "Enter a valid end time.";
  const normalizedStart = startTime.trim();
  if (/^(?:[01]\d|2[0-3]):[0-5]\d$/u.test(normalizedStart) && trimmed <= normalizedStart) {
    return "End time must be later than the start time.";
  }
  return undefined;
}

function validateAddress(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return "Enter the delivery address or choose one on the map.";
  if (trimmed.length < ADDRESS_MIN_LENGTH || !/[A-Za-z0-9]/u.test(trimmed)) {
    return "Enter a more complete delivery address (at least 5 characters, including street, barangay, or landmark).";
  }
  if (trimmed.length > ADDRESS_MAX_LENGTH) {
    return `Delivery address must be ${ADDRESS_MAX_LENGTH} characters or fewer.`;
  }
  return undefined;
}

function validateInstructions(value: string): string | undefined {
  if (value.trim().length > INSTRUCTIONS_MAX_LENGTH || value.length > INSTRUCTIONS_MAX_LENGTH) {
    return "Special instructions must be 2,000 characters or fewer.";
  }
  return undefined;
}

export type SpecialRequestAccessState =
  | "ready"
  | "sign_in_required"
  | "verify_email_required"
  | "verify_phone_required"
  | "unavailable";

export function SpecialRequestForm({
  packageId,
  providerId,
  price,
  maxQuantity,
  accessState = "ready",
  returnTo,
}: {
  packageId: string;
  providerId: string;
  price: number;
  maxQuantity: number;
  accessState?: SpecialRequestAccessState;
  returnTo?: string;
}) {
  const quantityId = useId();
  const quantityHintId = useId();
  const quantityNoteId = useId();
  const quantityErrorId = useId();
  const eventDateHintId = useId();
  const eventDateErrorId = useId();
  const dropOffWindowHintId = useId();
  const eventTimeId = useId();
  const eventTimeErrorId = useId();
  const eventEndTimeId = useId();
  const eventEndTimeErrorId = useId();
  const addressId = useId();
  const addressCountId = useId();
  const addressErrorId = useId();
  const instructionsId = useId();
  const instructionsCountId = useId();
  const instructionsErrorId = useId();

  const [calendarContainer, setCalendarContainer] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [eventDate, setEventDate] = useState("");
  const [dateBlocked, setDateBlocked] = useState(false);
  const [eventTime, setEventTime] = useState("");
  const [eventEndTime, setEventEndTime] = useState("");
  const [address, setAddress] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const [coordinates, setCoordinates] = useState<EventMapCoordinates | null>(null);
  const [instructions, setInstructions] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const [sharedDetailsDismissed, setSharedDetailsDismissed] = useState(false);
  const [sharedDetailsBusySignature, setSharedDetailsBusySignature] = useState<string | null>(null);
  const [sharedDetailsNotice, setSharedDetailsNotice] = useState<string | null>(null);
  const sharedDetailsOperation = useRef(0);

  const {items: eventListItems, readCurrentItems} = useSharedEventListItems();
  const sharedCandidates = useMemo(
    () => sharedEventCandidates(eventListItems, providerId, {includeSameProvider: true}),
    [eventListItems, providerId],
  );
  const detailsSignature = JSON.stringify({
    eventDate,
    eventTime,
    eventEndTime,
    address,
    instructions,
  });
  const detailsSignatureRef = useRef(detailsSignature);
  useEffect(() => {
    detailsSignatureRef.current = detailsSignature;
  }, [detailsSignature]);
  const hasEnteredDetails = Boolean(
    eventDate || eventTime || eventEndTime || address || instructions,
  );

  const attempt = useRef<{payload: string; id: string} | null>(null);
  const pending = useRef(false);
  const quantityRef = useRef<HTMLInputElement>(null);
  const eventDateFieldRef = useRef<HTMLDivElement>(null);
  const eventTimeRef = useRef<HTMLInputElement>(null);
  const eventEndTimeRef = useRef<HTMLInputElement>(null);
  const addressRef = useRef<HTMLTextAreaElement>(null);
  const instructionsRef = useRef<HTMLTextAreaElement>(null);

  const effectiveMaxQuantity = Math.max(1, Math.min(100, Math.floor(maxQuantity)));
  const isSingleUnitLimit = effectiveMaxQuantity === 1;
  const quantityText = isSingleUnitLimit ? "1" : quantity;
  const count = Number(quantityText);
  const validQuantity =
    /^\d+$/u.test(quantityText) &&
    Number.isInteger(count) &&
    count >= 1 &&
    count <= effectiveMaxQuantity;
  const quantityError = validQuantity
    ? undefined
    : `Enter a whole quantity from 1 to ${effectiveMaxQuantity}.`;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;

    if (!validQuantity) {
      quantityRef.current?.focus();
      return;
    }

    const nextErrors: FieldErrors = {
      eventDate: validateEventDate(eventDate, dateBlocked),
      eventTime: validateEventTime(eventTime, eventDate),
      eventEndTime: validateEventEndTime(eventEndTime, eventTime),
      address: validateAddress(address),
      instructions: validateInstructions(instructions),
    };

    if (
      nextErrors.eventDate ||
      nextErrors.eventTime ||
      nextErrors.eventEndTime ||
      nextErrors.address ||
      nextErrors.instructions
    ) {
      setFieldErrors(nextErrors);
      setError("");
      if (nextErrors.eventDate) {
        eventDateFieldRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
      } else if (nextErrors.eventTime) {
        eventTimeRef.current?.focus();
      } else if (nextErrors.eventEndTime) {
        eventEndTimeRef.current?.focus();
      } else if (nextErrors.address) {
        addressRef.current?.focus();
      } else if (nextErrors.instructions) {
        instructionsRef.current?.focus();
      }
      return;
    }

    const data = {
      packageId,
      quantity: count,
      eventDate: eventDate.trim(),
      eventTime: eventTime.trim(),
      eventEndTime: eventEndTime.trim(),
      address: address.trim(),
      instructions: instructions.trim(),
      deliveryInstructions: "",
    };

    pending.current = true;
    setBusy(true);
    setMapOpen(false);
    setFieldErrors({});
    setError("");
    try {
      await auth.authStateReady();
      if (!auth.currentUser) throw new Error("Sign in as a customer to submit this request.");
      const payload = JSON.stringify(data);
      if (attempt.current?.payload !== payload) {
        const calendar = await getCustomerProviderCalendarAvailability(providerId, data.eventDate.slice(0, 7));
        if (calendar.dates.some(day => day.date === data.eventDate)) {
          setDateBlocked(true);
          setFieldErrors({eventDate: "This date is no longer available. Choose another date."});
          eventDateFieldRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
          return;
        }
      }
      if (attempt.current?.payload !== payload) attempt.current = {payload, id: crypto.randomUUID()};
      initializeBrowserAppCheck();
      const result = await httpsCallable<typeof data & {submissionId: string}, {id: string}>(
        functions, "submitSpecialRequest",
      )({...data, submissionId: attempt.current.id});
      setReference(result.data.id);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Unable to submit the request.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const safeReturnTo =
    returnTo && returnTo.startsWith("/") && !returnTo.startsWith("//")
      ? returnTo
      : `/customer/packages/${encodeURIComponent(packageId)}`;
  const verifyPhoneHref = `/customer/verify-phone?returnTo=${encodeURIComponent(safeReturnTo)}`;

  if (accessState === "unavailable") {
    return null;
  }

  if (accessState === "sign_in_required") {
    return (
      <div className="mt-3">
        <Button asChild variant="secondary" fullWidth>
          <CustomerAuthLink
            returnTo={safeReturnTo}
            href={`/login?next=${encodeURIComponent(safeReturnTo)}`}
          >
            Special Request
          </CustomerAuthLink>
        </Button>
      </div>
    );
  }

  if (
    accessState === "verify_email_required" ||
    accessState === "verify_phone_required"
  ) {
    const needsEmail = accessState === "verify_email_required";
    return (
      <div className="mt-3">
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button variant="secondary" fullWidth>Special Request</Button>
          </DialogTrigger>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Verification required</DialogTitle>
              <DialogDescription>
                {needsEmail
                  ? "Verify your email address before submitting a Special Request. Just like booking requests, FEASTA requires a fully verified customer account."
                  : "Verify your mobile number before submitting a Special Request. Just like booking requests, FEASTA requires a verified phone number."}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="secondary" size="compact">
                  Not now
                </Button>
              </DialogClose>
              <Button asChild size="compact">
                <Link href={needsEmail ? "/verify-email" : verifyPhoneHref}>
                  {needsEmail ? "Verify email" : "Verify phone number"}
                </Link>
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <Dialog open={open} onOpenChange={value => {
        if (pending.current) return;
        setOpen(value);
        if (!value) {
          sharedDetailsOperation.current += 1;
          setSharedDetailsBusySignature(null);
          setMapOpen(false);
          if (!reference) {
            setSharedDetailsDismissed(false);
            setSharedDetailsNotice(null);
          }
        }
      }}>
        <DialogTrigger asChild>
          <Button variant="secondary" fullWidth>Special Request</Button>
        </DialogTrigger>
        <DialogContent
          ref={setCalendarContainer}
          className="flex max-h-[min(90dvh,48rem)] max-w-2xl flex-col overflow-visible"
          onEscapeKeyDown={event => {
            if (calendarContainer?.querySelector("[data-provider-calendar-popup]")) event.preventDefault();
          }}
          showCloseButton={!busy}
        >
          <DialogHeader>
            <DialogTitle>Special Request</DialogTitle>
            <DialogDescription>
              {reference ? "Your request was sent to the provider." : "Send your package requirements to the provider for review."}
            </DialogDescription>
          </DialogHeader>
          {reference ? (
            <div role="status" className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-1 pb-1">
              <p className="font-semibold">Special request submitted</p>
              <p className="break-all text-sm text-muted-foreground">Reference {reference}</p>
              <DialogFooter className="mt-4">
                <Button asChild variant="secondary" size="compact">
                  <Link href={`/customer/special-requests/${encodeURIComponent(reference)}`}>View Special Request</Link>
                </Button>
                <DialogClose asChild><Button size="compact">Done</Button></DialogClose>
              </DialogFooter>
            </div>
          ) : (
            <form className="flex min-h-0 flex-1 flex-col gap-4" noValidate onSubmit={submit}>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-1 pb-1">
                {open && !sharedDetailsDismissed && !hasEnteredDetails && sharedCandidates.length > 0 ? (
                  <SharedEventDetailsCard
                    compact
                    candidates={sharedCandidates}
                    busySignature={sharedDetailsBusySignature}
                    onSelect={async (candidate) => {
                      const operation = ++sharedDetailsOperation.current;
                      const signature = detailsSignature;
                      const current = sharedEventCandidates(
                        readCurrentItems(),
                        providerId,
                        {includeSameProvider: true},
                      ).find((item) => item.signature === candidate.signature);
                      if (!current) return;
                      setSharedDetailsBusySignature(candidate.signature);
                      const earliestDate = manilaTodayKey();
                      let dateUnavailable = false;
                      if (current.event.eventDate >= earliestDate) {
                        try {
                          const calendar = await getCustomerProviderCalendarAvailability(
                            providerId,
                            current.event.eventDate.slice(0, 7),
                          );
                          if (calendar.dates.some((row) => row.date === current.event.eventDate)) {
                            dateUnavailable = true;
                          }
                        } catch {
                          dateUnavailable = true;
                        }
                      }
                      if (operation === sharedDetailsOperation.current) {
                        setSharedDetailsBusySignature(null);
                      }
                      if (
                        operation !== sharedDetailsOperation.current ||
                        signature !== detailsSignatureRef.current ||
                        !sharedEventCandidates(readCurrentItems(), providerId, {
                          includeSameProvider: true,
                        }).some((item) => item.signature === candidate.signature)
                      ) {
                        return;
                      }
                      const plan = planSharedEventPrefill(current, {
                        earliestDate,
                        dateUnavailable,
                        targetScheduleMode: "drop_off_time",
                      });
                      const nextDate = plan.values.eventDate ?? "";
                      let nextTime = plan.values.eventTime ?? "";
                      let nextEndTime = plan.values.eventEndTime ?? "";
                      const extraNotes: string[] = [];
                      if (nextDate && nextTime && validateEventTime(nextTime, nextDate)) {
                        nextTime = "";
                        nextEndTime = "";
                        extraNotes.push(
                          "Your saved drop-off time has already passed for today — choose a future drop-off window.",
                        );
                      } else if (nextTime && nextEndTime && validateEventEndTime(nextEndTime, nextTime)) {
                        nextEndTime = "";
                      }
                      const nextAddress = (
                        plan.values.eventAddress.trim() ||
                        plan.values.eventLocation.trim()
                      ).slice(0, ADDRESS_MAX_LENGTH);

                      setEventDate(nextDate);
                      setDateBlocked(false);
                      setEventTime(nextTime);
                      setEventEndTime(nextEndTime);
                      if (nextAddress) setAddress(nextAddress);
                      setFieldErrors((existing) => ({
                        ...existing,
                        ...(nextDate ? {eventDate: undefined} : {}),
                        ...(nextTime ? {eventTime: undefined} : {}),
                        ...(nextEndTime ? {eventEndTime: undefined} : {}),
                        ...(nextAddress ? {address: validateAddress(nextAddress)} : {}),
                      }));
                      setError("");
                      setSharedDetailsNotice(
                        extraNotes.length > 0
                          ? `${plan.summary} ${extraNotes.join(" ")}`
                          : plan.summary,
                      );
                      setSharedDetailsDismissed(true);
                    }}
                    onDismiss={() => {
                      sharedDetailsOperation.current += 1;
                      setSharedDetailsBusySignature(null);
                      setSharedDetailsDismissed(true);
                    }}
                  />
                ) : null}

                {sharedDetailsNotice ? (
                  <p
                    role="status"
                    className="rounded-xl border border-primary/20 bg-primary-tint/50 px-3.5 py-2.5 text-sm text-foreground"
                  >
                    {sharedDetailsNotice}
                  </p>
                ) : null}

                <fieldset className="space-y-4" disabled={busy}>
                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <label htmlFor={quantityId} className="text-sm font-bold text-foreground">
                        Quantity
                        {!isSingleUnitLimit && (
                          <>
                            <span aria-hidden="true" className="ml-1 text-destructive">*</span>
                            <span className="sr-only"> required</span>
                          </>
                        )}
                      </label>
                      <span id={quantityHintId} className="text-xs font-normal text-muted-foreground">
                        {isSingleUnitLimit ? "Fixed at 1 per order" : `Up to ${effectiveMaxQuantity} per order.`}
                      </span>
                    </div>
                    <Input
                      ref={quantityRef}
                      id={quantityId}
                      name="quantity"
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      required={!isSingleUnitLimit}
                      readOnly={isSingleUnitLimit}
                      aria-readonly={isSingleUnitLimit || undefined}
                      maxLength={3}
                      value={quantityText}
                      className={isSingleUnitLimit ? "cursor-default bg-muted/40 text-muted-foreground hover:border-input" : undefined}
                      aria-invalid={Boolean(quantityError)}
                      aria-describedby={[
                        quantityHintId,
                        isSingleUnitLimit ? quantityNoteId : undefined,
                        quantityError ? quantityErrorId : undefined,
                      ].filter(Boolean).join(" ")}
                      onChange={event => {
                        if (isSingleUnitLimit) return;
                        setQuantity(event.target.value);
                        setError("");
                      }}
                    />
                    {isSingleUnitLimit && (
                      <p id={quantityNoteId} className="text-xs text-muted-foreground">
                        This package is limited to 1 per order by the provider.
                      </p>
                    )}
                    {quantityError && (
                      <p id={quantityErrorId} role="alert" className="text-sm font-semibold text-destructive">
                        {quantityError}
                      </p>
                    )}
                  </div>

                  <div ref={eventDateFieldRef} className="grid min-w-0 content-start gap-2">
                    <span className="text-sm font-bold text-foreground">
                      Event date
                      <span aria-hidden="true" className="ml-1 text-destructive">*</span>
                    </span>
                    <ProviderDatePicker
                      providerId={providerId}
                      value={eventDate}
                      planningOnly={false}
                      revision={0}
                      invalid={Boolean(fieldErrors.eventDate)}
                      portalContainer={calendarContainer}
                      onAvailability={(date, blocked) => {
                        if (date !== eventDate) return;
                        setDateBlocked(blocked);
                        setFieldErrors(current => ({
                          ...current,
                          eventDate: blocked
                            ? "This date is no longer available. Choose another date."
                            : current.eventDate === "This date is no longer available. Choose another date."
                              ? undefined
                              : current.eventDate,
                        }));
                      }}
                      onChange={nextDate => {
                        setEventDate(nextDate);
                        setDateBlocked(false);
                        setFieldErrors(current => ({
                          ...current,
                          eventDate: validateEventDate(nextDate, false),
                          eventTime: eventTime || current.eventTime ? validateEventTime(eventTime, nextDate) : undefined,
                        }));
                        setError("");
                      }}
                    />
                    <p id={eventDateHintId} className="text-xs text-muted-foreground">
                      Choose an available date. The provider reviews your order before sending an offer.
                    </p>
                    {fieldErrors.eventDate && (
                      <p id={eventDateErrorId} role="alert" className="text-sm font-semibold text-destructive">
                        {fieldErrors.eventDate}
                      </p>
                    )}
                  </div>

                  <div className="grid min-w-0 gap-2">
                    <div className="grid gap-0.5">
                      <span className="text-sm font-bold text-foreground">
                        Approximate Drop-Off Time
                        <span aria-hidden="true" className="ml-1 text-destructive">*</span>
                      </span>
                      <p id={dropOffWindowHintId} className="text-xs text-muted-foreground">
                        {DROP_OFF_TIME_HELPER}
                      </p>
                    </div>
                    <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="grid min-w-0 content-start gap-1.5">
                        <label htmlFor={eventTimeId} className="text-xs font-semibold text-muted-foreground">
                          Start Time
                          <span aria-hidden="true" className="ml-1 text-destructive">*</span>
                          <span className="sr-only"> required</span>
                        </label>
                        <Input
                          ref={eventTimeRef}
                          id={eventTimeId}
                          name="eventTime"
                          type="time"
                          required
                          value={eventTime}
                          aria-invalid={Boolean(fieldErrors.eventTime)}
                          aria-describedby={[dropOffWindowHintId, fieldErrors.eventTime ? eventTimeErrorId : undefined].filter(Boolean).join(" ")}
                          onChange={event => {
                            const nextTime = event.target.value;
                            setEventTime(nextTime);
                            setError("");
                            setFieldErrors(current => ({
                              ...current,
                              eventTime: current.eventTime ? validateEventTime(nextTime, eventDate) : undefined,
                              eventEndTime:
                                eventEndTime || current.eventEndTime
                                  ? validateEventEndTime(eventEndTime, nextTime)
                                  : undefined,
                            }));
                          }}
                          onBlur={() => {
                            setFieldErrors(current => ({
                              ...current,
                              eventTime: validateEventTime(eventTime, eventDate),
                              eventEndTime: eventEndTime ? validateEventEndTime(eventEndTime, eventTime) : current.eventEndTime,
                            }));
                          }}
                        />
                        {fieldErrors.eventTime && (
                          <p id={eventTimeErrorId} role="alert" className="text-sm font-semibold text-destructive">
                            {fieldErrors.eventTime}
                          </p>
                        )}
                      </div>

                      <div className="grid min-w-0 content-start gap-1.5">
                        <label htmlFor={eventEndTimeId} className="text-xs font-semibold text-muted-foreground">
                          End Time
                          <span aria-hidden="true" className="ml-1 text-destructive">*</span>
                          <span className="sr-only"> required</span>
                        </label>
                        <Input
                          ref={eventEndTimeRef}
                          id={eventEndTimeId}
                          name="eventEndTime"
                          type="time"
                          required
                          value={eventEndTime}
                          aria-invalid={Boolean(fieldErrors.eventEndTime)}
                          aria-describedby={[dropOffWindowHintId, fieldErrors.eventEndTime ? eventEndTimeErrorId : undefined].filter(Boolean).join(" ")}
                          onChange={event => {
                            const nextEndTime = event.target.value;
                            setEventEndTime(nextEndTime);
                            setError("");
                            if (fieldErrors.eventEndTime || eventTime) {
                              setFieldErrors(current => ({
                                ...current,
                                eventEndTime: validateEventEndTime(nextEndTime, eventTime),
                              }));
                            }
                          }}
                          onBlur={() => {
                            setFieldErrors(current => ({
                              ...current,
                              eventEndTime: validateEventEndTime(eventEndTime, eventTime),
                            }));
                          }}
                        />
                        {fieldErrors.eventEndTime && (
                          <p id={eventEndTimeErrorId} role="alert" className="text-sm font-semibold text-destructive">
                            {fieldErrors.eventEndTime}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <label htmlFor={addressId} className="text-sm font-bold text-foreground">
                        Delivery address
                        <span aria-hidden="true" className="ml-1 text-destructive">*</span>
                        <span className="sr-only"> required</span>
                      </label>
                      <span id={addressCountId} className="text-xs font-normal text-muted-foreground">
                        {address.length}/{ADDRESS_MAX_LENGTH} characters
                      </span>
                    </div>
                    <Textarea
                      ref={addressRef}
                      id={addressId}
                      name="address"
                      value={address}
                      maxLength={ADDRESS_MAX_LENGTH}
                      rows={2}
                      className="min-h-20 font-normal"
                      placeholder="Street, barangay, landmark, venue details..."
                      required
                      aria-invalid={Boolean(fieldErrors.address)}
                      aria-describedby={[addressCountId, fieldErrors.address ? addressErrorId : undefined].filter(Boolean).join(" ")}
                      onChange={event => {
                        const nextAddress = event.target.value;
                        setAddress(nextAddress);
                        setError("");
                        if (fieldErrors.address) {
                          setFieldErrors(current => ({...current, address: validateAddress(nextAddress)}));
                        }
                      }}
                      onBlur={() => {
                        setFieldErrors(current => ({...current, address: validateAddress(address)}));
                      }}
                    />
                    {fieldErrors.address && (
                      <p id={addressErrorId} role="alert" className="text-sm font-semibold text-destructive">
                        {fieldErrors.address}
                      </p>
                    )}
                    <Button
                      type="button"
                      variant="secondary"
                      fullWidth
                      aria-expanded={mapOpen}
                      disabled={busy}
                      onClick={() => setMapOpen(current => !current)}
                    >
                      {mapOpen ? "Close map" : "Choose on map"}
                    </Button>
                    {mapOpen && (
                      <CustomerEventAddressMap
                        coordinates={coordinates}
                        onCancel={() => setMapOpen(false)}
                        onConfirm={location => {
                          const nextAddress = location.address.trim().slice(0, ADDRESS_MAX_LENGTH);
                          setAddress(nextAddress);
                          setCoordinates({latitude: location.latitude, longitude: location.longitude});
                          setMapOpen(false);
                          setFieldErrors(current => ({...current, address: validateAddress(nextAddress)}));
                          setError("");
                        }}
                      />
                    )}
                  </div>

                  <div className="grid gap-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                      <label htmlFor={instructionsId} className="text-sm font-bold text-foreground">
                        Special instructions (optional)
                      </label>
                      <span id={instructionsCountId} className="text-xs font-normal text-muted-foreground">
                        {instructions.length}/{INSTRUCTIONS_MAX_LENGTH} characters
                      </span>
                    </div>
                    <Textarea
                      ref={instructionsRef}
                      id={instructionsId}
                      name="instructions"
                      value={instructions}
                      maxLength={INSTRUCTIONS_MAX_LENGTH}
                      rows={3}
                      className="min-h-24 font-normal"
                      placeholder="Gate code, delivery landmarks, dietary notes, or other requests..."
                      aria-invalid={Boolean(fieldErrors.instructions)}
                      aria-describedby={[instructionsCountId, fieldErrors.instructions ? instructionsErrorId : undefined].filter(Boolean).join(" ")}
                      onChange={event => {
                        const nextInstructions = event.target.value;
                        setInstructions(nextInstructions);
                        setError("");
                        if (fieldErrors.instructions) {
                          setFieldErrors(current => ({...current, instructions: validateInstructions(nextInstructions)}));
                        }
                      }}
                      onBlur={() => {
                        setFieldErrors(current => ({...current, instructions: validateInstructions(instructions)}));
                      }}
                    />
                    {fieldErrors.instructions && (
                      <p id={instructionsErrorId} role="alert" className="text-sm font-semibold text-destructive">
                        {fieldErrors.instructions}
                      </p>
                    )}
                  </div>
                </fieldset>

                <div className="space-y-1 rounded-xl border border-feasta-border-soft bg-feasta-canvas p-4">
                  <p className="text-sm text-foreground">Published unit price {money.format(price)}</p>
                  {validQuantity && (
                    <p className="font-semibold text-foreground">Estimated subtotal {money.format(price * count)}</p>
                  )}
                  <p className="text-sm text-muted-foreground">
                    Delivery is included. The provider will review your request. Submitting does not reserve the date or charge you.
                  </p>
                </div>
              </div>

              <div className="shrink-0 space-y-2 border-t border-border pt-4">
                {error && (
                  <p className="text-sm font-semibold text-destructive" role="alert">
                    {error}{" "}
                    {!auth.currentUser ? (
                      <Link className="underline" href="/login">Sign in</Link>
                    ) : /email verification is required/i.test(error) ? (
                      <Link className="underline" href="/verify-email">Verify email</Link>
                    ) : /phone verification is required/i.test(error) ? (
                      <Link className="underline" href={verifyPhoneHref}>Verify phone</Link>
                    ) : null}
                  </p>
                )}

                <DialogFooter>
                  <Button type="submit" disabled={!validQuantity} loading={busy} loadingLabel="Submitting">
                    Submit Special Request
                  </Button>
                </DialogFooter>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
