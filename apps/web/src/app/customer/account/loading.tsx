import {LoadingSkeleton} from "@/components/feedback/loading";
import {PageHeading} from "@/components/layout/page-heading";

export default function CustomerAccountLoading() {
  return (
    <div
      className="grid gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading account settings"
    >
      <PageHeading
        eyebrow="Customer account"
        title="Profile and account"
        description="Manage your profile, notification preferences, and sign-in security."
      />
      <LoadingSkeleton className="h-40 w-full rounded-card" label="Loading profile card" />
      <LoadingSkeleton className="h-56 w-full rounded-card" label="Loading account preferences" />
      <LoadingSkeleton className="h-40 w-full rounded-card" label="Loading security settings" />
    </div>
  );
}
