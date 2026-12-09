import {redirect} from "next/navigation";

/** Retired Drop-Off quote inbox — new work lives in Booking Requests. */
export default function ProviderSpecialRequestsPage() {
  redirect("/provider/requests");
}
