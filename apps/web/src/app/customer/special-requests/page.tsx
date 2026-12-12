import {redirect} from "next/navigation";

/** Retired Drop-Off quote tracker — new work lives in My Bookings. */
export default function CustomerSpecialRequestsPage() {
  redirect("/customer/bookings");
}
