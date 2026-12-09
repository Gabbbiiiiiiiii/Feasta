import {listWalkInOffers, getWalkInBooking} from "@/lib/provider/bookings/walk-in-booking-service";
import {currentWalkInAgreement} from "@/lib/provider/bookings/walk-in-validation";
import {validProviderCalendarDate} from "@/lib/provider/calendar/provider-calendar-types";
import {getPackageOccasionOptions} from "@/lib/provider/package-occasion-options-service";

import {
  WalkInBookingRecords,
  WalkInDetails,
  buildWalkInPrintSheet,
  walkInRecordedLabel,
  type WalkInSearch,
} from "./walk-in-booking-records";
import {WalkInPageClient} from "./walk-in-page-client";

export default async function WalkInBookingsPage({
  searchParams,
}: {
  searchParams: Promise<WalkInSearch>;
}) {
  const filters = await searchParams;
  const reference =
    typeof filters.reference === "string" ? filters.reference : undefined;
  const openNew = filters.new === "1" || filters.new === "true";
  const initialEventDate =
    typeof filters.date === "string" && validProviderCalendarDate(filters.date)
      ? filters.date
      : undefined;

  const [catalog, agreementDefaults, detail, occasionCatalog] = await Promise.all([
    listWalkInOffers().then(
      (packages) => ({packages, catalogUnavailable: false as const}),
      () => ({packages: [], catalogUnavailable: true as const}),
    ),
    Promise.resolve(currentWalkInAgreement()),
    reference ? getWalkInBooking(reference) : Promise.resolve(null),
    getPackageOccasionOptions(),
  ]);
  const occasionOptions =
    occasionCatalog?.options.map(({id, label}) => ({id, label})) ?? [];

  const detailTitle = detail ? "Booking details" : "Walk-in booking details";
  const detailDescription = detail
    ? `Review the recorded walk-in booking for ${String(detail.booking.customerName ?? "this customer")}.`
    : reference
      ? "This walk-in booking could not be found."
      : "Review the recorded walk-in booking.";
  const detailMeta = detail
    ? {
        reference: detail.id,
        status:
          typeof detail.booking.status === "string" ? detail.booking.status : "unknown",
        recordedLabel: walkInRecordedLabel(detail.booking) || null,
      }
    : null;
  const printSheet = detail ? buildWalkInPrintSheet(detail.id, detail.booking) : null;

  return (
    <WalkInPageClient
      openNew={openNew}
      initialEventDate={initialEventDate}
      packages={catalog.packages}
      catalogUnavailable={catalog.catalogUnavailable}
      occasionOptions={occasionOptions}
      agreementDefaults={agreementDefaults}
      detailOpen={Boolean(reference)}
      detailTitle={detailTitle}
      detailDescription={detailDescription}
      detailMeta={detailMeta}
      printSheet={printSheet}
      detail={
        detail ? (
          <WalkInDetails id={detail.id} booking={detail.booking} />
        ) : reference ? (
          <p className="rounded-card border border-border bg-card p-5">
            Walk-in booking not found.
          </p>
        ) : null
      }
    >
      <WalkInBookingRecords filters={filters} />
    </WalkInPageClient>
  );
}
