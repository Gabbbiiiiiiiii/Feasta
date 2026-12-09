import {redirect} from "next/navigation";

/** Retired Drop-Off quote detail — new work lives in My Bookings. */
export default function CustomerSpecialRequestDetailsPage() {
  redirect("/customer/bookings");
}
