import type {ReactNode} from "react";
import Link from "next/link";
import {CalendarClock, CalendarDays, Eye, Inbox, Search} from "lucide-react";
import {DetailFieldItem, DetailFieldList, SummaryCard} from "@/components/data";
import {Button} from "@/components/ui/button";
import {StatusBadge, humanize} from "@/components/shared/status-badge";
import {Timestamp, type DocumentData} from "firebase-admin/firestore";
import {usesDropOffTimeDisplay} from "@/lib/catering/catering-schedule";
import {
  WALK_IN_BOOKING_STATUSES,
  isWalkInBookingStatus,
  walkInReferencePattern,
  readWalkInProvider,
  type WalkInBookingStatus,
} from "@/lib/provider/bookings/walk-in-booking-service";
import {WalkInStatusForm} from "./walk-in-status-form";
import type {PrintableBookingSheet} from "@/lib/provider/print-booking-sheet";
import {cn} from "@/lib/utils";

const pageSize = 20;
const peso = new Intl.NumberFormat("en-PH", {style: "currency", currency: "PHP"});
const manilaDate = new Intl.DateTimeFormat("en-PH", {dateStyle: "medium", timeZone: "Asia/Manila"});

export type WalkInSearch = {
  after?: string;
  reference?: string;
  query?: string;
  state?: string;
  dates?: string;
  saved?: string;
  new?: string;
  date?: string;
};

const path = "/provider/bookings/walk-in";

export async function WalkInBookingRecords({filters}: {filters: WalkInSearch}) {
  const provider = await readWalkInProvider();
  const {after, query: searchInput, state, dates, saved} = filters;
  const search = typeof searchInput === "string" ? searchInput.trim().slice(0, 160) : "";
  const statusFilter = isWalkInBookingStatus(state) ? state : "";
  const dateFilter = dates === "upcoming" || dates === "past" ? dates : "";
  const params = new URLSearchParams();
  if (search) params.set("query", search);
  if (statusFilter) params.set("state", statusFilter);
  if (dateFilter) params.set("dates", dateFilter);
  const href = (cursor?: string) => {
    const next = new URLSearchParams(params);
    if (cursor) next.set("after", cursor);
    const queryString = next.toString();
    return `${path}${queryString ? `?${queryString}` : ""}#walk-in-records`;
  };
  const records = provider.collection("walkInBookings");
  // Single-field createdAt ordering uses Firestore's automatic index. Avoid a
  // second orderBy(__name__) here so the list loads even before composite indexes deploy.
  let query = records.orderBy("createdAt", "desc");
  if (typeof after === "string" && walkInReferencePattern.test(after)) {
    const cursor = await records.doc(after).get();
    if (cursor.exists) query = query.startAfter(cursor);
  }
  const batchSize = search || statusFilter || dateFilter ? 100 : pageSize;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  // Summary counts must not block the records list. The upcoming card needs the
  // walkInBookings (status + eventDateKey) composite index; if that index is still
  // building or undeployed, keep the page usable and leave that metric blank.
  const countOf = async (run: () => Promise<{data: () => {count: number}}>) => {
    try {
      return (await run()).data().count;
    } catch (error) {
      console.error("Walk-in summary count failed", error instanceof Error ? error.name : "UnknownError");
      return null;
    }
  };
  const [batch, summary, savedRecord, statusPresence] = await Promise.all([
    query.limit(batchSize + 1).get().then((page) => page.docs),
    Promise.all([
      countOf(() => records.where("status", "==", "confirmed").where("eventDateKey", ">=", today).count().get()),
      countOf(() => records.where("status", "==", "confirmed").where("eventDateKey", "<", today).count().get()),
    ]),
    typeof saved === "string" && walkInReferencePattern.test(saved) ? records.doc(saved).get() : null,
    Promise.all(
      WALK_IN_BOOKING_STATUSES.map(async (status) => {
        try {
          const snap = await records.where("status", "==", status).limit(1).get();
          return snap.empty ? null : status;
        } catch (error) {
          console.error(
            "Walk-in status filter probe failed",
            error instanceof Error ? error.name : "UnknownError",
          );
          return null;
        }
      }),
    ),
  ]);
  const statusOptions = WALK_IN_BOOKING_STATUSES.filter((status): status is WalkInBookingStatus =>
    statusPresence.includes(status) || status === statusFilter,
  );
  let scanned = 0;
  const visible = [];
  for (const doc of batch.slice(0, batchSize)) {
    scanned++;
    const data = doc.data();
    if (!data) continue;
    if (dateFilter &&
        (typeof data.eventDateKey !== "string" || (dateFilter === "upcoming" ? data.eventDateKey < today : data.eventDateKey >= today))) continue;
    if (statusFilter && data.status !== statusFilter) continue;
    if (search && ![doc.id, data.customerName, data.eventType, data.serviceName, data.eventDateKey]
      .some((value) => typeof value === "string" && value.toLowerCase().includes(search.toLowerCase()))) continue;
    visible.push({id: doc.id, data});
    if (visible.length === pageSize) break;
  }
  const nextCursor = batch.length > scanned ? batch[scanned - 1]?.id : undefined;
  const [upcomingCount, pastConfirmedCount] = summary;
  const upcomingHref = `${path}?${new URLSearchParams({state: "confirmed", dates: "upcoming"}).toString()}#walk-in-records`;
  const pastConfirmedHref = `${path}?${new URLSearchParams({state: "confirmed", dates: "past"}).toString()}#walk-in-records`;
  const upcomingActive = statusFilter === "confirmed" && dateFilter === "upcoming";
  const pastConfirmedActive = statusFilter === "confirmed" && dateFilter === "past";
  return (
    <div id="walk-in-records" className="grid scroll-mt-24 gap-4">
      {savedRecord?.exists && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-4">
        <p>Walk-in booking recorded successfully. <span className="break-all">Reference {savedRecord.id}</span></p>
        <div className="flex flex-wrap gap-3">
          <Link className="font-semibold text-primary underline" href={`${path}?reference=${savedRecord.id}`}>View details</Link>
          <Link className="font-semibold text-primary underline"
            href={`/provider/calendar?${new URLSearchParams({date: savedRecord.get("eventDateKey"), booking: savedRecord.id})}`}>
            View in Calendar
          </Link>
        </div>
      </div>}
      <section className="grid gap-3 sm:grid-cols-2" aria-label="Walk-in work queues">
        <Link
          href={upcomingHref}
          className="grid min-w-0 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-current={upcomingActive ? "page" : undefined}
        >
          <SummaryCard
            label="Upcoming"
            subtitle="Confirmed events today or later"
            value={upcomingCount ?? undefined}
            supportingMetric="Open upcoming confirmed walk-ins"
            icon={<CalendarDays className="size-5" aria-hidden="true" />}
            className={cn(upcomingActive && "border-primary/40 bg-accent/40")}
          />
        </Link>
        <Link
          href={pastConfirmedHref}
          className="grid min-w-0 rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-current={pastConfirmedActive ? "page" : undefined}
        >
          <SummaryCard
            label="Past confirmed"
            subtitle="Still need complete or cancel"
            value={pastConfirmedCount ?? undefined}
            supportingMetric="Open past confirmed walk-ins"
            icon={<CalendarClock className="size-5" aria-hidden="true" />}
            className={cn(
              pastConfirmedActive && "border-primary/40 bg-accent/40",
              !pastConfirmedActive && (pastConfirmedCount ?? 0) > 0 && "border-amber-300 bg-amber-50/40",
            )}
          />
        </Link>
      </section>
      <section aria-labelledby="walk-in-records-heading" className="grid min-w-0 gap-4 rounded-card border border-border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="walk-in-records-heading" className="text-lg font-semibold">Walk-in records</h2>
          <span className="rounded-full bg-muted px-2.5 py-1 text-sm font-semibold text-muted-foreground">
            {`${visible.length} ${visible.length === 1 ? "record" : "records"}`}
          </span>
        </div>
        <form key={params.toString()} action={path + "#walk-in-records"} className="grid gap-2">
          <div className="grid items-center gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(9rem,0.35fr)_minmax(10rem,0.4fr)_auto]">
            <div className="flex min-w-0 items-center gap-2">
              <Button type="submit" variant="ghost" size="icon" className="shrink-0 rounded-full"
                aria-label="Apply walk-in filters" title="Apply filters">
                <Search className="size-5" aria-hidden="true" />
              </Button>
              <input aria-label="Search walk-in bookings"
                className="h-12 w-full min-w-0 rounded-full border border-input bg-background px-4"
                name="query" defaultValue={search} maxLength={160} placeholder="Search name, event, or service…" />
            </div>
            <select
              aria-label="Walk-in status"
              className="h-12 w-full rounded-full border border-input bg-background px-4"
              name="state"
              defaultValue={statusFilter}
            >
              <option value="">All statuses</option>
              {statusOptions.map((status) => (
                <option key={status} value={status}>{humanize(status)}</option>
              ))}
            </select>
            <select
              aria-label="Walk-in event date"
              aria-describedby="walk-in-date-filter-hint"
              className="h-12 w-full rounded-full border border-input bg-background px-4"
              name="dates"
              defaultValue={dateFilter}
            >
              <option value="">All event dates</option>
              <option value="upcoming">Today and later</option>
              <option value="past">Past event dates</option>
            </select>
            <Button asChild variant="secondary" size="compact" className="w-fit rounded-full">
              <Link href={path + "#walk-in-records"}>Clear filters</Link>
            </Button>
          </div>
          <p id="walk-in-date-filter-hint" className="text-xs text-muted-foreground">
            Today and later = event date is today or any future day (Manila time). Past event dates = before today.
          </p>
        </form>
        {visible.length === 0 && <div className="grid justify-items-center gap-2 rounded-lg border border-dashed border-border px-4 py-8 text-center text-muted-foreground">
          <Inbox className="size-7" aria-hidden="true" />
          <p>{nextCursor ? "No matches on this page." : "No walk-in bookings found."}</p>
        </div>}
        {visible.length > 0 && <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-[48rem] text-left text-sm">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-3 font-semibold">Customer</th>
                <th scope="col" className="px-4 py-3 font-semibold">Event &amp; Service</th>
                <th scope="col" className="px-4 py-3 font-semibold">Date &amp; Time</th>
                <th scope="col" className="px-4 py-3 font-semibold">Agreed Price</th>
                <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                <th scope="col" className="px-4 py-3 text-right font-semibold">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map(({id, data: booking}) => {
                const eventDateKey = typeof booking.eventDateKey === "string" ? booking.eventDateKey : "";
                const pastConfirmed = booking.status === "confirmed" && eventDateKey !== "" && eventDateKey < today;
                const customerName = typeof booking.customerName === "string" ? booking.customerName : "Walk-in";
                return (
                  <tr key={id} className={cn(pastConfirmed && "bg-amber-50/30")}>
                    <td className="px-4 py-3 align-top">
                      <p className="font-semibold text-foreground">{customerName}</p>
                      <p className="text-muted-foreground">{typeof booking.phone === "string" ? booking.phone : "—"}</p>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-medium text-foreground">{typeof booking.eventType === "string" ? booking.eventType : "—"}</p>
                      <p className="text-muted-foreground">{typeof booking.serviceName === "string" ? booking.serviceName : "—"}</p>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <p className="font-medium text-foreground">
                        {booking.eventDate instanceof Timestamp
                          ? manilaDate.format(booking.eventDate.toDate())
                          : eventDateKey || "—"}
                      </p>
                      <p className="text-muted-foreground">{walkInScheduleLabel(booking) || "Time not set"}</p>
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap tabular-nums font-semibold text-foreground">
                      {typeof booking.agreedPriceCentavos === "number"
                        ? peso.format(booking.agreedPriceCentavos / 100)
                        : "—"}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <StatusBadge
                        status={typeof booking.status === "string" ? booking.status : "unknown"}
                        label={pastConfirmed ? "Past confirmed" : undefined}
                        className={pastConfirmed ? "border-warning/40" : undefined}
                      />
                    </td>
                    <td className="px-4 py-3 align-top text-right">
                      <Button
                        asChild
                        variant="ghost"
                        size="compact"
                        className="rounded-full font-semibold"
                      >
                        <Link
                          href={`${path}?${new URLSearchParams({
                            ...Object.fromEntries(params),
                            reference: id,
                          }).toString()}`}
                          aria-label={`View details for ${customerName}`}
                        >
                          <Eye className="size-4" aria-hidden="true" />
                          View
                        </Link>
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>}
        <div className="flex gap-4">
          {after && <Link className="underline" href={href()}>First page</Link>}
          {nextCursor && <Link className="underline" href={href(nextCursor)}>Older bookings</Link>}
        </div>
      </section>
    </div>
  );
}


const clock = new Intl.DateTimeFormat("en-PH", {hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC"});

function dateLabel(value: unknown, key?: unknown): string {
  if (value instanceof Timestamp) return manilaDate.format(value.toDate());
  const date = typeof key === "string" ? new Date(`${key}T00:00:00+08:00`) : null;
  return date && Number.isFinite(date.getTime()) ? manilaDate.format(date) : "";
}

function timeLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  const date = new Date(`2000-01-01T${value}:00Z`);
  return Number.isFinite(date.getTime()) ? clock.format(date) : value;
}

function walkInScheduleLabel(booking: DocumentData): string {
  const start = timeLabel(booking.eventTime);
  if (!start) return "";
  if (usesDropOffTimeDisplay({
    serviceTier: typeof booking.serviceTier === "string" ? booking.serviceTier : null,
    eventTime: typeof booking.eventTime === "string" ? booking.eventTime : null,
    eventEndTime: typeof booking.eventEndTime === "string" ? booking.eventEndTime : null,
  })) {
    return start;
  }
  const end = timeLabel(booking.eventEndTime);
  return end ? `${start}–${end}` : start;
}

function Detail({label, children}: {label: string; children: ReactNode}) {
  return <DetailFieldItem label={label}>{children}</DetailFieldItem>;
}

const detailNote = "text-sm text-muted-foreground";

export function walkInRecordedLabel(booking: DocumentData): string {
  return dateLabel(booking.createdAt);
}

export function buildWalkInPrintSheet(id: string, booking: DocumentData): PrintableBookingSheet {
  const recorded = dateLabel(booking.createdAt);
  const eventDate = dateLabel(booking.eventDate, booking.eventDateKey);
  const eventTimes = walkInScheduleLabel(booking);
  const agreement = [dateLabel(booking.agreementAt, booking.agreementDate), timeLabel(booking.agreementTime)]
    .filter(Boolean).join(" · ");
  const venue =
    (typeof booking.venueAddress === "string" && booking.venueAddress.trim()) ||
    (typeof booking.venueName === "string" && booking.venueName.trim()) ||
    (typeof booking.eventLocation === "string" && booking.eventLocation.trim()) ||
    "";
  const published = booking.catalogOffer;
  const notes = [booking.serviceDetails, booking.specialRequests].filter(Boolean);
  return {
    documentTitle: "Walk-In Booking Sheet",
    fileTitle: `FEASTA - Walk-In ${id}`,
    reference: id,
    status: typeof booking.status === "string"
      ? `${booking.status.charAt(0).toUpperCase()}${booking.status.slice(1)} (Walk-in)`
      : "Walk-in",
    submittedAt: recorded || undefined,
    eventDetails: [
      {label: "Date & Time", value: [eventDate, eventTimes].filter(Boolean).join(" · ") || "Not provided"},
      {label: "Occasion", value: typeof booking.eventType === "string" ? booking.eventType : "Not provided"},
      {label: "Guests", value: booking.guestCount ? `${String(booking.guestCount)} guests` : "Not provided"},
      {label: "Venue", value: venue || "Not provided"},
    ],
    customerDetails: [
      {label: "Name", value: typeof booking.customerName === "string" ? booking.customerName : "Not provided"},
      {label: "Mobile", value: typeof booking.phone === "string" ? booking.phone : "Not provided"},
      ...(typeof booking.email === "string" && booking.email.trim() ? [{label: "Email", value: booking.email}] : []),
      ...(typeof booking.additionalContact === "string" && booking.additionalContact.trim()
        ? [{label: "Additional Contact", value: booking.additionalContact}] : []),
    ],
    packageSummary: typeof booking.serviceName === "string" && booking.serviceName.trim()
      ? {
          name: booking.serviceName,
          tier: typeof booking.pricingOption?.label === "string" ? booking.pricingOption.label : undefined,
          meta: typeof published?.description === "string" ? published.description : undefined,
        }
      : undefined,
    notes: [
      ...(notes.length > 0 ? [{title: "Internal Notes & Special Requests", body: notes.map(String).join("\n\n")}] : []),
      ...(typeof booking.agreementNotes === "string" && booking.agreementNotes.trim()
        ? [{title: "Booking Agreement Notes", body: booking.agreementNotes}] : []),
      ...(typeof booking.cancellationReason === "string" && booking.cancellationReason.trim()
        ? [{title: "Cancellation Reason", body: booking.cancellationReason}] : []),
    ],
    paymentSummary: {
      heading: "Agreed Pricing Summary",
      lines: [
        {
          label: "Agreed price",
          amount: typeof booking.agreedPriceCentavos === "number"
            ? peso.format(booking.agreedPriceCentavos / 100)
            : "—",
          highlight: true,
        },
      ],
      details: [
        ...(agreement ? [`Booking agreement acknowledged on ${agreement}`] : []),
        ...(typeof booking.pricingNotes === "string" && booking.pricingNotes.trim() ? [booking.pricingNotes] : []),
      ],
    },
    footerText: `FEASTA Walk-In Record #${id}${recorded ? ` · Recorded ${recorded}` : ""}`,
  };
}

export function WalkInDetails({id, booking}: {id: string; booking: DocumentData}) {
  const eventDate = dateLabel(booking.eventDate, booking.eventDateKey);
  const eventTimes = walkInScheduleLabel(booking);
  const agreement = [dateLabel(booking.agreementAt, booking.agreementDate), timeLabel(booking.agreementTime)]
    .filter(Boolean).join(" · ");
  const venue =
    (typeof booking.venueAddress === "string" && booking.venueAddress.trim()) ||
    (typeof booking.venueName === "string" && booking.venueName.trim()) ||
    (typeof booking.eventLocation === "string" && booking.eventLocation.trim()) ||
    "";
  const published = booking.catalogOffer;
  const notes = [booking.serviceDetails, booking.specialRequests].filter(Boolean);
  return (
    <div className="grid min-w-0 gap-5">
      <article id={`booking-${id}`} className="grid gap-5 rounded-card border border-border bg-card p-4 shadow-card sm:p-6">
        <header className="border-b border-border pb-4">
          <h2 className="text-lg font-semibold text-foreground">{booking.eventType} · {booking.customerName}</h2>
        </header>
        <DetailFieldList>
          <Detail label="Customer name">{booking.customerName}</Detail>
          <Detail label="Package / Service">
            <span className="font-semibold">{booking.serviceName || "—"}</span>
            {published?.description && <p className={detailNote}>{published.description}</p>}
            {booking.pricingOption && <p className={detailNote}>Pricing option: {booking.pricingOption.label}</p>}
          </Detail>
          <Detail label="Contact number">
            <span className="font-semibold">{booking.phone || "—"}</span>
            {booking.email && <p className={detailNote}>{booking.email}</p>}
            {booking.additionalContact && <p className={detailNote}>{booking.additionalContact}</p>}
          </Detail>
          <Detail label="Agreed price">
            <span className="font-semibold">{typeof booking.agreedPriceCentavos === "number"
              ? peso.format(booking.agreedPriceCentavos / 100) : "—"}</span>
            {typeof published?.publishedPriceCentavos === "number" && <p className={detailNote}>
              Published price: {peso.format((booking.pricingOption?.priceCentavos ?? published.publishedPriceCentavos) / 100)}
              {published.pricingModel && ` · ${published.pricingModel.replaceAll("_", " ")}`}
            </p>}
            {booking.pricingNotes && <p className={detailNote}>{booking.pricingNotes}</p>}
          </Detail>
          <Detail label="Event date & time">
            <span className="font-semibold">{[eventDate, eventTimes].filter(Boolean).join(" · ") || "—"}</span>
            {booking.guestCount && <p className={detailNote}>{booking.guestCount} guests</p>}
          </Detail>
          <Detail label="Booking agreement">
            <span className="font-semibold">{agreement ? `Acknowledged on ${agreement}` : "—"}</span>
            {booking.agreementNotes && <p className={detailNote}>{booking.agreementNotes}</p>}
          </Detail>
          <Detail label="Venue & location"><span className="font-semibold">{venue || "—"}</span></Detail>
          <Detail label="Internal notes">
            {notes.length ? notes.map((note, index) => <p key={index} className="whitespace-pre-wrap font-normal">{note}</p>) : "—"}
          </Detail>
          {booking.cancellationReason && <Detail label="Cancellation reason">{booking.cancellationReason}</Detail>}
        </DetailFieldList>
        {booking.status === "confirmed" && <WalkInStatusForm id={id} />}
      </article>
    </div>
  );
}
