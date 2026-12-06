"use server";

import {getProviderBookingPage} from "@/lib/provider/bookings/provider-booking-service";
import type {
  ProviderBooking,
  ProviderBookingPage,
} from "@/lib/provider/bookings/provider-booking-types";

export type LoadProviderCompletedBookingsReportInput = {
  pageSize?: number;
  cursor?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
};

export async function loadProviderCompletedBookingsReportAction(
  input: LoadProviderCompletedBookingsReportInput = {},
): Promise<ProviderBookingPage> {
  const pageSize =
    typeof input.pageSize === "number" &&
    Number.isInteger(input.pageSize) &&
    input.pageSize >= 1 &&
    input.pageSize <= 30
      ? input.pageSize
      : 20;

  return getProviderBookingPage({
    status: "completed",
    secondary: "completed",
    pageSize,
    cursor: input.cursor ?? null,
    dateFrom: input.dateFrom ?? null,
    dateTo: input.dateTo ?? null,
  });
}

export async function loadProviderCompletedBookingsExportAction(input: {
  dateFrom?: string | null;
  dateTo?: string | null;
} = {}): Promise<ProviderBooking[]> {
  const bookings: ProviderBooking[] = [];
  let cursor: string | null = null;
  const maxPages = 5;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const page = await getProviderBookingPage({
      status: "completed",
      secondary: "completed",
      pageSize: 30,
      cursor,
      dateFrom: input.dateFrom ?? null,
      dateTo: input.dateTo ?? null,
    });
    bookings.push(...page.bookings);
    if (!page.hasMore || !page.nextCursor) break;
    cursor = page.nextCursor;
  }

  return bookings;
}
