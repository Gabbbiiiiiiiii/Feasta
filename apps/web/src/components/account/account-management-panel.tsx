"use client";

import {FormEvent, KeyboardEvent, useId, useRef, useState} from "react";
import {Bell, ShieldCheck, UserRound} from "lucide-react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import type {UserRole} from "@feasta/shared-types";

import {FormField} from "@/components/forms/form-field";
import {PasswordInput} from "@/components/forms/password-input";
import {ConfirmationDialog} from "@/components/shared/confirmation-dialog";
import {StatusBadge} from "@/components/shared/status-badge";
import {Button} from "@/components/ui/button";
import {AuthStatus} from "@/components/auth/auth-status";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import type {AccountManagementProfile} from "@/lib/auth/account-management";
import {
  changeAccountPassword,
  deactivateWebAccount,
  logoutWebSession,
  requestAccountEmailUpdate,
  revokeAllWebAccountSessions,
  updateAccountPreferences,
  updateAccountProfile,
} from "@/lib/auth/account-client";
import {customerAuthenticationError} from "@/lib/auth/error-messages";
import {cn} from "@/lib/utils";

type AccountTabId = "profile" | "notifications" | "security";

const ACCOUNT_TABS: ReadonlyArray<{
  id: AccountTabId;
  label: string;
  icon: typeof UserRound;
}> = [
  {id: "profile", label: "Profile", icon: UserRound},
  {id: "notifications", label: "Notifications", icon: Bell},
  {id: "security", label: "Security & Sessions", icon: ShieldCheck},
];

export function AccountManagementPanel({
  profile,
}: {
  profile: AccountManagementProfile;
}) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AccountTabId>("profile");
  const tabRefs = useRef<Partial<Record<AccountTabId, HTMLButtonElement | null>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const operation = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [sessionPassword, setSessionPassword] = useState("");
  const [deactivationPassword, setDeactivationPassword] = useState("");
  const [profileValues, setProfileValues] = useState(
    initialProfileValues(profile),
  );
  const [preferences, setPreferences] = useState({
    marketingConsent: profile.marketingConsent,
    pushNotificationsEnabled: profile.pushNotificationsEnabled,
    emailNotificationsEnabled: profile.emailNotificationsEnabled,
  });
  const [passwordValues, setPasswordValues] = useState({
    current: "",
    next: "",
    confirm: "",
  });
  const [emailValues, setEmailValues] = useState({
    currentPassword: "",
    newEmail: "",
  });

  function selectTab(nextTab: AccountTabId) {
    setActiveTab(nextTab);
    setNotice(null);
    setError(null);
  }

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ) {
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % ACCOUNT_TABS.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + ACCOUNT_TABS.length) % ACCOUNT_TABS.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = ACCOUNT_TABS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = ACCOUNT_TABS[nextIndex];
    selectTab(target.id);
    tabRefs.current[target.id]?.focus();
  }

  async function run(
    name: string,
    action: () => Promise<void>,
    successMessage?: string,
  ) {
    if (operation.current) return;
    operation.current = true;
    setBusy(name);
    setError(null);
    setNotice(null);
    try {
      await action();
      if (successMessage) setNotice(successMessage);
    } catch (caught) {
      setError(accountError(caught));
    } finally {
      operation.current = false;
      setBusy(null);
    }
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("profile", async () => {
      await updateAccountProfile(profile.role, profileValues);
      router.refresh();
    }, "Profile changes were saved.");
  }

  function submitPreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("preferences", async () => {
      // The callable requires all three booleans, including hidden provider consent.
      // It also refreshes the consent timestamp even when that value is unchanged.
      await updateAccountPreferences(preferences);
      router.refresh();
    }, profile.role === "provider" ? "Notification preferences were saved." : "Privacy and notification preferences were saved.");
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordValues.next !== passwordValues.confirm) {
      setError("The new passwords do not match.");
      return;
    }
    void run("password", () =>
      changeAccountPassword(passwordValues.current, passwordValues.next));
  }

  function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("email", () =>
      requestAccountEmailUpdate(
        emailValues.currentPassword,
        emailValues.newEmail,
      ), "Check the new email address to approve the change. Your current email remains active until verification succeeds.");
  }

  const loginPath = loginPathForRole(profile.role);
  const isProvider = profile.role === "provider";
  const legalIdentityEditable =
    profile.provider?.verificationStatus === "draft" ||
    profile.provider?.verificationStatus === "resubmission_required";
  const ownerFullName =
    [profile.firstName, profile.lastName].filter(Boolean).join(" ") ||
    "Not provided";

  return (
    <div className="grid min-w-0 gap-6">
      <section
        className="grid gap-4 rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
        aria-labelledby="account-summary-title"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="account-summary-title" className="text-lg font-bold text-foreground">
            {isProvider ? "Account overview" : "Account summary"}
          </h2>
          {isProvider ? (
            <span className="inline-flex items-center rounded-full border border-link/25 bg-primary-tint px-3 py-1 text-xs font-semibold text-primary">
              Provider account
            </span>
          ) : (
            <StatusBadge status="active" label={`Active ${profile.role}`} />
          )}
        </div>
        <dl
          className={cn(
            "grid gap-4 border-t border-border/70 pt-4",
            isProvider ? "sm:grid-cols-3" : "sm:grid-cols-2",
          )}
        >
          {isProvider ? (
            <div className="min-w-0">
              <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Account owner
              </dt>
              <dd className="mt-1 break-words text-sm font-semibold text-foreground">
                {ownerFullName}
              </dd>
            </div>
          ) : null}
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Email
            </dt>
            <dd className="mt-1 break-all text-sm font-semibold text-foreground">
              {profile.email}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Sign-in method
            </dt>
            <dd className="mt-1 text-sm font-semibold text-foreground">
              {profile.supportsPasswordChanges
                ? "Email and password"
                : "External identity provider"}
            </dd>
          </div>
        </dl>
      </section>

      <div
        role="tablist"
        aria-label="Account settings sections"
        className="inline-flex w-full max-w-full flex-wrap items-center gap-1.5 rounded-card border border-border/80 bg-card p-1.5 shadow-xs sm:w-fit"
      >
        {ACCOUNT_TABS.map((tab, index) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                tabRefs.current[tab.id] = node;
              }}
              type="button"
              role="tab"
              id={`account-tab-${tab.id}`}
              aria-selected={active}
              aria-controls={`account-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cn(
                "inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-primary-tint/60 hover:text-foreground",
              )}
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {notice ? <AuthStatus message={notice} tone="success" /> : null}
      {error && !deactivateOpen ? <AuthStatus message={error} tone="error" /> : null}

      <div
        role="tabpanel"
        id={`account-panel-${activeTab}`}
        aria-labelledby={`account-tab-${activeTab}`}
        className="min-w-0"
      >
        {activeTab === "profile" ? (
          profile.role !== "provider" || profile.provider ? (
            <section
              className="rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
              aria-labelledby="profile-edit-title"
            >
              <h2 id="profile-edit-title" className="text-xl font-bold">
                Profile details
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {isProvider
                  ? "Update the account owner's details."
                  : "Only role-appropriate fields are accepted by the trusted backend."}
              </p>
              <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submitProfile}>
                {profile.role === "provider" ? (
                  <>
                    <TextField label="Owner first name" field="ownerFirstName" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                    <TextField label="Owner last name" field="ownerLastName" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                    {legalIdentityEditable ? (
                      <>
                        <TextField label="Business name" field="businessName" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                        <TextField label="Business email" field="businessEmail" type="email" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                        <TextField label="Business phone" field="businessPhone" type="tel" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                        <TextField label="Address" field="address" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                        <TextField label="City" field="city" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                        <TextField label="Province" field="province" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                        <FormField className="sm:col-span-2" label="Business description" required disabled={busy != null}>
                          <Textarea value={profileValues.description ?? ""} onChange={(event) => setProfileValues((current) => ({...current, description: event.target.value}))} />
                        </FormField>
                      </>
                    ) : (
                      <div className="grid gap-4 rounded-xl border border-border bg-muted/35 p-4 sm:col-span-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div>
                          <h3 className="font-bold">Public business information</h3>
                          <p className="mt-1 text-sm leading-6 text-muted-foreground">
                            Manage business contact details, description, location, and images in Business Profile. Verified business identity changes require FEASTA review.
                          </p>
                        </div>
                        {profile.provider?.verificationStatus === "approved" ? (
                          <Button type="button" variant="secondary" asChild>
                            <Link href="/provider/business-profile">Manage Business Profile</Link>
                          </Button>
                        ) : (
                          <p className="text-sm font-semibold text-muted-foreground">
                            Available after provider approval.
                          </p>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <TextField label="First name" field="firstName" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                    <TextField label="Last name" field="lastName" values={profileValues} setValues={setProfileValues} disabled={busy != null} />
                    {profile.role === "customer" ? (
                      <>
                        <TextField label="Address" field="address" values={profileValues} setValues={setProfileValues} disabled={busy != null} required={false} />
                        <TextField label="City" field="city" values={profileValues} setValues={setProfileValues} disabled={busy != null} required={false} />
                        <TextField label="Province" field="province" values={profileValues} setValues={setProfileValues} disabled={busy != null} required={false} />
                        {profile.customer?.phoneVerified === false ? (
                          <div className="grid gap-2">
                            <FormField
                              label="Mobile number"
                              description="Verify a Philippine mobile number to submit booking requests and receive booking updates."
                              disabled
                            >
                              <Input
                                value={profile.customer.phoneNumber || "Not verified yet"}
                                readOnly
                                disabled
                              />
                            </FormField>
                            <Button
                              type="button"
                              variant="secondary"
                              className="justify-self-start"
                              asChild
                            >
                              <Link href="/customer/verify-phone?returnTo=%2Fcustomer%2Faccount">
                                Verify mobile number
                              </Link>
                            </Button>
                          </div>
                        ) : (
                          <FormField label="Verified phone" description="Change this through the trusted phone-verification workflow." disabled>
                            <Input value={profile.customer?.phoneNumber ?? ""} readOnly disabled />
                          </FormField>
                        )}
                      </>
                    ) : null}
                  </>
                )}
                <div className="sm:col-span-2">
                  <Button type="submit" loading={busy === "profile"} disabled={busy != null}>
                    Save profile
                  </Button>
                </div>
              </form>
            </section>
          ) : (
            <section className="rounded-card border border-border bg-card p-6 shadow-card">
              <h2 className="text-xl font-bold">Business profile required</h2>
              <p className="mt-2 text-muted-foreground">
                Complete trusted provider setup before editing business details.
              </p>
              <Button className="mt-4" asChild>
                <Link href="/provider/onboarding">Continue business setup</Link>
              </Button>
            </section>
          )
        ) : null}

        {activeTab === "notifications" ? (
          <section
            className="rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
            aria-labelledby="preferences-title"
          >
            <h2 id="preferences-title" className="text-xl font-bold">
              {isProvider ? "Notification preferences" : "Privacy and notifications"}
            </h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {isProvider
                ? "Choose how you receive booking updates, payout notices, and account alerts."
                : "Choose which notifications and messages you want to receive."}
            </p>
            <form className="mt-5 grid gap-3" onSubmit={submitPreferences}>
              {!isProvider ? (
                <PreferenceCheckbox
                  label="Marketing messages"
                  description="Receive occasional announcements and featured offers from FEASTA."
                  checked={preferences.marketingConsent}
                  disabled={busy != null}
                  onChange={(checked) =>
                    setPreferences((current) => ({...current, marketingConsent: checked}))
                  }
                />
              ) : null}
              <PreferenceCheckbox
                label="Push notifications"
                description={
                  isProvider
                    ? "Get instant browser and device alerts for new booking requests and messages."
                    : "Get instant updates on your bookings and provider responses."
                }
                checked={preferences.pushNotificationsEnabled}
                disabled={busy != null}
                onChange={(checked) =>
                  setPreferences((current) => ({
                    ...current,
                    pushNotificationsEnabled: checked,
                  }))
                }
              />
              <PreferenceCheckbox
                label="Email notifications"
                description={
                  isProvider
                    ? "Receive email summaries for booking confirmations, cancellations, and account notices."
                    : "Receive booking confirmations, receipts, and account notices by email."
                }
                checked={preferences.emailNotificationsEnabled}
                disabled={busy != null}
                onChange={(checked) =>
                  setPreferences((current) => ({
                    ...current,
                    emailNotificationsEnabled: checked,
                  }))
                }
              />
              <div className="pt-2">
                <Button
                  className="justify-self-start"
                  type="submit"
                  loading={busy === "preferences"}
                  disabled={busy != null}
                >
                  Save preferences
                </Button>
              </div>
            </form>
          </section>
        ) : null}

        {activeTab === "security" ? (
          <div className="grid gap-6">
            <section
              className="grid gap-6 rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
              aria-labelledby="security-title"
            >
              <div>
                <h2 id="security-title" className="text-xl font-bold">
                  Sign-in security
                </h2>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Manage your password and sign-in email credentials.
                </p>
              </div>
              {profile.supportsPasswordChanges ? (
                <>
                  <form className="grid gap-4 sm:grid-cols-2" onSubmit={submitPassword}>
                    <div className="sm:col-span-2">
                      <h3 className="font-bold">Change password</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Changing your password signs you out of all sessions.
                      </p>
                    </div>
                    <FormField label="Current password" required disabled={busy != null}>
                      <PasswordInput
                        autoComplete="current-password"
                        value={passwordValues.current}
                        onChange={(event) =>
                          setPasswordValues((current) => ({
                            ...current,
                            current: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                    <div className="hidden sm:block" aria-hidden="true" />
                    <FormField label="New password" required disabled={busy != null}>
                      <PasswordInput
                        autoComplete="new-password"
                        value={passwordValues.next}
                        onChange={(event) =>
                          setPasswordValues((current) => ({
                            ...current,
                            next: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                    <FormField label="Confirm new password" required disabled={busy != null}>
                      <PasswordInput
                        autoComplete="new-password"
                        value={passwordValues.confirm}
                        onChange={(event) =>
                          setPasswordValues((current) => ({
                            ...current,
                            confirm: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                    <div className="sm:col-span-2">
                      <Button type="submit" loading={busy === "password"} disabled={busy != null}>
                        Change password and sign out
                      </Button>
                    </div>
                  </form>
                  <form className="grid gap-4 border-t border-border pt-6 sm:grid-cols-2" onSubmit={submitEmail}>
                    <div className="sm:col-span-2">
                      <h3 className="font-bold">Change email address</h3>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Your current email stays active until you verify the new address.
                      </p>
                    </div>
                    <FormField label="Current password for email change" required disabled={busy != null}>
                      <PasswordInput
                        autoComplete="current-password"
                        value={emailValues.currentPassword}
                        onChange={(event) =>
                          setEmailValues((current) => ({
                            ...current,
                            currentPassword: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                    <FormField label="New email address" required disabled={busy != null}>
                      <Input
                        type="email"
                        autoComplete="email"
                        value={emailValues.newEmail}
                        onChange={(event) =>
                          setEmailValues((current) => ({
                            ...current,
                            newEmail: event.target.value,
                          }))
                        }
                      />
                    </FormField>
                    <div className="sm:col-span-2">
                      <Button type="submit" variant="secondary" loading={busy === "email"} disabled={busy != null}>
                        Send email-change verification
                      </Button>
                    </div>
                  </form>
                </>
              ) : (
                <p className="rounded-lg bg-info-subtle p-4 text-sm font-medium text-info">
                  Password and primary email changes are managed by your external identity provider. FEASTA will not create a password for this account.
                </p>
              )}
            </section>

            <section
              className="grid gap-4 rounded-card border border-border bg-card p-5 shadow-card sm:p-6"
              aria-labelledby="sessions-title"
            >
              <div>
                <h2 id="sessions-title" className="text-xl font-bold">
                  Sessions
                </h2>
                <p className="mt-1.5 text-sm text-muted-foreground">
                  Sign out ends this browser session. Sign out all sessions ends access on every device and requires reauthentication.
                </p>
              </div>
              {profile.supportsPasswordChanges ? (
                <FormField label="Current password for all-session sign out" required disabled={busy != null}>
                  <PasswordInput
                    autoComplete="current-password"
                    value={sessionPassword}
                    onChange={(event) => setSessionPassword(event.target.value)}
                  />
                </FormField>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Your identity provider will ask you to reauthenticate before all sessions are revoked.
                </p>
              )}
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <Button
                  className="w-full sm:w-auto"
                  variant="secondary"
                  disabled={busy != null}
                  onClick={() =>
                    void run("logout", async () => {
                      await logoutWebSession();
                      router.replace(loginPath);
                      router.refresh();
                    })
                  }
                >
                  Sign out
                </Button>
                <Button
                  className="w-full sm:w-auto"
                  variant="secondary"
                  loading={busy === "sessions"}
                  disabled={busy != null}
                  onClick={() =>
                    void run("sessions", async () => {
                      await revokeAllWebAccountSessions(sessionPassword);
                      router.replace(loginPath);
                      router.refresh();
                    })
                  }
                >
                  Sign out all sessions
                </Button>
              </div>
            </section>

            {profile.role === "provider" ? (
              <details className="rounded-card border border-destructive/40 bg-card p-5 shadow-card sm:p-6">
                <summary className="cursor-pointer rounded-sm font-bold text-destructive outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  Danger zone
                </summary>
                <div className="mt-5 grid gap-4">
                  <h2 id="deactivation-title" className="text-lg font-bold">
                    Deactivate account
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Deactivation ends account access; it is not permanent data deletion. Active event obligations must be resolved first. Booking, payment, dispute, and audit records are retained.
                  </p>
                  <FormField label="Optional reason" disabled={busy != null}>
                    <Textarea value={reason} maxLength={300} onChange={(event) => setReason(event.target.value)} />
                  </FormField>
                  {profile.supportsPasswordChanges ? (
                    <FormField label="Current password for deactivation" required disabled={busy != null}>
                      <PasswordInput
                        autoComplete="current-password"
                        value={deactivationPassword}
                        onChange={(event) => setDeactivationPassword(event.target.value)}
                      />
                    </FormField>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      Your identity provider will ask you to reauthenticate before deactivation.
                    </p>
                  )}
                  <ConfirmationDialog
                    open={deactivateOpen}
                    onOpenChange={setDeactivateOpen}
                    title="Deactivate this account?"
                    description="Protected access will end and all sessions will be revoked. This does not delete retained operational records."
                    destructive
                    confirmLabel="Deactivate account"
                    onConfirm={() =>
                      run("deactivate", async () => {
                        await deactivateWebAccount(profile.role, reason, deactivationPassword);
                        router.replace(loginPath);
                        router.refresh();
                      })
                    }
                    trigger={
                      <Button className="justify-self-start" variant="destructive" disabled={busy != null}>
                        Deactivate account
                      </Button>
                    }
                  >
                    {error ? <AuthStatus message={error} tone="error" /> : null}
                  </ConfirmationDialog>
                </div>
              </details>
            ) : profile.role === "admin" ? (
              <section className="rounded-card border border-border bg-card p-5 shadow-card sm:p-6">
                <h2 className="text-xl font-bold">Admin account lifecycle</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  Administrators cannot deactivate themselves. Another trusted administrator must follow the controlled administrative process, preserving last-admin safeguards.
                </p>
              </section>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TextField({
  label,
  field,
  values,
  setValues,
  disabled,
  type = "text",
  required = true,
  description,
}: {
  label: string;
  field: string;
  values: Record<string, string>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  disabled: boolean;
  type?: string;
  required?: boolean;
  description?: string;
}) {
  return (
    <FormField label={label} required={required} disabled={disabled} description={description}>
      <Input type={type} value={values[field] ?? ""} onChange={(event) => setValues((current) => ({...current, [field]: event.target.value}))} />
    </FormField>
  );
}

function PreferenceCheckbox({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const inputId = useId();
  const descriptionId = useId();

  return (
    <div className="flex min-h-14 items-start gap-3 rounded-xl border border-border p-3.5 transition-colors hover:bg-muted/30 focus-within:ring-2 focus-within:ring-ring">
      <input
        id={inputId}
        aria-describedby={description ? descriptionId : undefined}
        className="mt-0.5 size-5 shrink-0 cursor-pointer accent-primary"
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <div className="min-w-0">
        <label htmlFor={inputId} className="block cursor-pointer text-sm font-semibold text-foreground">
          {label}
        </label>
        {description ? (
          <p id={descriptionId} className="mt-0.5 text-sm text-muted-foreground">
            {description}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function initialProfileValues(
  profile: AccountManagementProfile,
): Record<string, string> {
  if (profile.role === "provider" && profile.provider) {
    return {
      ownerFirstName: profile.firstName,
      ownerLastName: profile.lastName,
      businessName: profile.provider.businessName,
      businessEmail: profile.provider.businessEmail,
      businessPhone: profile.provider.businessPhone,
      description: profile.provider.description,
      address: profile.provider.address,
      city: profile.provider.city,
      province: profile.provider.province,
    };
  }
  return {
    firstName: profile.firstName,
    lastName: profile.lastName,
    address: profile.customer?.address ?? "",
    city: profile.customer?.city ?? "",
    province: profile.customer?.province ?? "",
  };
}

function loginPathForRole(role: UserRole) {
  if (role === "provider") return "/provider-login";
  if (role === "admin") return "/admin-login";
  return "/login";
}

function accountError(error: unknown): string {
  const reason = typeof error === "object" && error !== null && "reason" in error
    ? String(error.reason)
    : "";
  if (reason === "password_provider_required") {
    return "Password and email changes are managed by your identity provider.";
  }
  const code = typeof error === "object" && error !== null && "code" in error
    ? String(error.code)
    : "";
  if (code.includes("wrong-password") || code.includes("invalid-credential")) {
    return "The current password is incorrect.";
  }
  if (code.includes("requires-recent-login")) {
    return "Sign in again before changing sensitive account details.";
  }
  if (code.includes("weak-password")) {
    return "Choose a stronger password with at least 8 characters.";
  }
  if (code.includes("email-already-in-use")) {
    return "That email address is already in use.";
  }
  if (code.includes("failed-precondition")) {
    return error instanceof Error
      ? error.message
      : "Complete the required account steps before continuing.";
  }
  return customerAuthenticationError(error);
}
