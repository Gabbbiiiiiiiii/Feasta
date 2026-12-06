import {AccountManagementPanel} from "@/components/account/account-management-panel";
import {PageHeading} from "@/components/layout/page-heading";
import {loadAccountManagementProfile} from "@/lib/auth/account-management";
import {
  requireProvider,
  requireProviderIdentityAccess,
} from "@/lib/auth/session";

export default async function ProviderAccountPage() {
  const account = requireProviderIdentityAccess(
    await requireProvider(),
  );
  const profile = await loadAccountManagementProfile(account);
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Provider account"
        title="Account settings"
        description="Manage your owner details, notification preferences, and sign-in security."
      />
      <AccountManagementPanel profile={profile} />
    </div>
  );
}
