import {redirect} from "next/navigation";

import {validProviderCalendarDate} from "@/lib/provider/calendar/provider-calendar-types";

/** Legacy full-page create route — open the list modal instead. */
export default async function NewWalkInPage({
  searchParams,
}: {
  searchParams: Promise<{date?: string}>;
}) {
  const {date} = await searchParams;
  const params = new URLSearchParams({new: "1"});
  if (typeof date === "string" && validProviderCalendarDate(date)) {
    params.set("date", date);
  }
  redirect(`/provider/bookings/walk-in?${params.toString()}`);
}
