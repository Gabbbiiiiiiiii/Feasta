"use client";

import {
  Ban,
  ClipboardList,
  Eye,
  ShieldCheck,
} from "lucide-react";
import {useRouter} from "next/navigation";
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import {
  loadAdminUserDetailsAction,
  loadAdminUsersAction,
  manageAccountAccessAction,
} from "@/app/admin/users/actions";
import {
  CursorPagination,
  DataTable,
  DetailDrawer,
  FilterToolbar,
  SummaryCard,
  type DataTableColumn,
} from "@/components/data";
import {formatPageLabel} from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";
import {
  printAdminSheet,
  type PrintableAdminSection,
} from "@/lib/admin/print-admin-sheet";
import type {
  AdminAccountAccessDecision,
  AdminAccountStatus,
  AdminManagedRole,
  AdminUser,
  AdminUserDetails,
  AdminUserFilters,
  AdminUserPage,
} from "@/lib/admin/users/admin-user-types";
import type { ServiceCategoryOption } from "@/lib/service-categories/service-category-types";
import { PageHeading } from "@/components/layout/page-heading";
import { AdminUserAvatar } from "@/components/admin/users/admin-user-avatar";
import { UserDetailsContent } from "@/components/admin/users/user-details-content";
import {useAdminAutoRefresh} from "@/lib/admin/use-admin-auto-refresh";
import {accountAccessLabel, restrictionDecision, restrictionReasons, restrictionReasonDescriptions, meaningfulRestrictionExplanation, type RestrictionReason} from "@/lib/admin/users/admin-account-labels";
import { cn } from "@/lib/utils";

type UserManagementClientProps = {
  initialPage: AdminUserPage;
  serviceCategoryOptions: readonly ServiceCategoryOption[];
  initialAccountStatus?: AdminUserFilters["accountStatus"];
};

type PendingAccountAction = {
  user: AdminUser;
} | null;

type UserModalView =
| "closed"
| "details"
| "access";

const defaultFilters: AdminUserFilters = {
  search: "",
  role: "all",
  accountStatus: "all",
  verificationStatus: "all",
  pageSize: 10,
  cursor: null,
};

const dateFormatter = new Intl.DateTimeFormat(
  "en-US",
  {
    dateStyle: "medium",
  },
);

function formatDate(value: string | null) {
  if (!value) {
    return "—";
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime())
    ? "—"
    : dateFormatter.format(date);
}

function roleBadgeClass(role: AdminManagedRole) {
  return role === "provider"
    ? "bg-primary-tint text-primary-strong"
    : "bg-blue-100 text-blue-700";
}

function accountStatusBadgeClass(
  status: AdminAccountStatus,
) {
  switch (status) {
    case "active":
      return "bg-green-100 text-green-700";

    case "blocked":
      return "bg-red-100 text-red-700";

    case "disabled":
      return "bg-slate-200 text-slate-700";
  }
}

function UserManagementClient({
  initialPage,
  serviceCategoryOptions,
  initialAccountStatus = "all",
}: UserManagementClientProps) {
  const router = useRouter();
  const [page, setPage] =
    useState<AdminUserPage>(initialPage);

  const [filters, setFilters] =
    useState<AdminUserFilters>(() => ({
      ...defaultFilters,
      accountStatus:
        initialAccountStatus === "active" ||
        initialAccountStatus === "restricted"
          ? initialAccountStatus
          : "all",
    }));

  const [searchValue, setSearchValue] =
    useState("");

  const [selectedUser, setSelectedUser] =
    useState<AdminUser | null>(null);

  const [
    selectedUserDetails,
    setSelectedUserDetails,
  ] = useState<AdminUserDetails | null>(
    null,
  );

  const [
    userModalView,
    setUserModalView,
  ] = useState<UserModalView>("closed");

  const [
    userDetailsLoading,
    setUserDetailsLoading,
  ] = useState(false);

  const [
    userDetailsError,
    setUserDetailsError,
  ] = useState<string | null>(null);

  const userDetailsRequestId =
    useRef(0);

  const [
    pendingAccountAction,
    setPendingAccountAction,
  ] = useState<PendingAccountAction>(null);

  const [restrictionReason, setRestrictionReason] = useState<RestrictionReason | "">("");
  const [accountMutationPending, setAccountMutationPending] = useState(false);
  const accessDecision: AdminAccountAccessDecision = pendingAccountAction?.user.accountStatus !== "active"
    ? "restore" : restrictionDecision(restrictionReason || "Temporary investigation");

  const [
    userExplanation,
    setUserExplanation,
  ] = useState("");

  const [
    internalReason,
    setInternalReason,
  ] = useState("");

  const [
    accountActionError,
    setAccountActionError,
  ] = useState<string | null>(null);

  const [pageHistory, setPageHistory] = useState<
    Array<{page: AdminUserPage; filters: AdminUserFilters}>
  >([]);

  const [error, setError] =
    useState<string | null>(null);

  const [isPending, startTransition] =
    useTransition();

  const queryRequestId = useRef(0);
  const executeQuery = async (
    nextFilters: AdminUserFilters,
    options: {
      clearHistory?: boolean;
    } = {},
  ) => {
    const requestId = ++queryRequestId.current;
    setError(null);

    try {
      const result =
        await loadAdminUsersAction(nextFilters);

      if (requestId !== queryRequestId.current) return;
      setPage(result);
      setFilters(nextFilters);

      if (options.clearHistory !== false) {
        setPageHistory([]);
      }
      return true;
    } catch (queryError) {
      if (requestId !== queryRequestId.current) return;
      setError(
        queryError instanceof Error
          ? queryError.message
          : "Unable to load user accounts.",
      );
      return false;
    }
  };

  useAdminAutoRefresh(async (isCurrent) => {
    const requestId = queryRequestId.current;
    const result = await loadAdminUsersAction(filters);
    if (!isCurrent() || requestId !== queryRequestId.current) return;
    setPage(result);
    setSelectedUser(current => current ? result.users.find(user => user.id === current.id) ?? current : null);
  }, JSON.stringify(filters), isPending || accountMutationPending || searchValue.trim() !== filters.search.trim());

  const loadSelectedUserDetails =
    useCallback((
      user: AdminUser,
    ) => {
    const requestId =
      userDetailsRequestId.current + 1;

    userDetailsRequestId.current =
      requestId;

    setUserDetailsLoading(true);
    setUserDetailsError(null);

    void loadAdminUserDetailsAction(
      user.id,
    )
      .then((result) => {
        if (
          userDetailsRequestId.current !==
          requestId
        ) {
          return;
        }

        setSelectedUserDetails(
          result.details,
        );
      })
      .catch((caughtError: unknown) => {
        if (
          userDetailsRequestId.current !==
          requestId
        ) {
          return;
        }

        setSelectedUserDetails(null);
        setUserDetailsError(
          caughtError instanceof Error &&
            caughtError.message.trim()
            ? caughtError.message
            : "Account details could not be loaded.",
        );
      })
      .finally(() => {
        if (
          userDetailsRequestId.current ===
          requestId
        ) {
          setUserDetailsLoading(false);
        }
      });
    }, []);

  const openUserDetails = useCallback(
    (user: AdminUser) => {
      setSelectedUser(user);
      setSelectedUserDetails(null);
      setUserDetailsError(null);
      setUserModalView("details");

      loadSelectedUserDetails(user);
    },
    [loadSelectedUserDetails],
  );

  const closeUserDetails = useCallback(() => {
    userDetailsRequestId.current += 1;

    setUserModalView("closed");
    setSelectedUser(null);
    setSelectedUserDetails(null);
    setUserDetailsError(null);
    setUserDetailsLoading(false);
  }, []);

  const retrySelectedUserDetails =
    useCallback(() => {
      if (!selectedUser) {
        return;
      }

      loadSelectedUserDetails(
        selectedUser,
      );
    }, [
      loadSelectedUserDetails,
      selectedUser,
    ]);

  const clearFilters = () => {
    setSearchValue("");

    startTransition(async () => {
      await executeQuery(defaultFilters);
    });
  };

  const updateRole = (value: string) => {
    const role: AdminUserFilters["role"] =
      value === "customer" || value === "provider"
        ? value
        : "all";

    const nextFilters: AdminUserFilters = {
      ...filters,
      role,
      verificationStatus:
        role === "provider"
          ? filters.verificationStatus
          : "all",
      cursor: null,
    };

    startTransition(async () => {
      await executeQuery(nextFilters);
    });
  };

  const updateAccountStatus = (value: string) => {
    const accountStatus:
      AdminUserFilters["accountStatus"] =
      value === "active" ||
      value === "restricted"
        ? value
        : "all";

    startTransition(async () => {
      await executeQuery({
        ...filters,
        accountStatus,
        cursor: null,
      });
    });
  };

  const openAccessManagement = (
    user: AdminUser,
    returnToDetails = false,
  ) => {
    setAccountActionError(null);

    setRestrictionReason("");

    setUserExplanation(
      user.accountStatus === "active"
        ? ""
        : "Your FEASTA account access has been restored.",
    );

    setInternalReason("");

    setPendingAccountAction({
      user,
    });

    if (returnToDetails) {
      setSelectedUser(user);
    } else {
      setSelectedUser(null);
      setSelectedUserDetails(null);
    }

    setUserModalView("access");
  };

const closeAccessManagement = (
  restoreUserDetails = true,
) => {
  setPendingAccountAction(null);
  setAccountActionError(null);
  setUserExplanation("");
  setInternalReason("");

  setUserModalView(
    restoreUserDetails && selectedUser
      ? "details"
      : "closed",
  );
};

const accessActionCopy = accessDecision === "restore" ? {
  title: "Restore account access?",
  description: "Remove the restriction and restore access according to the account's role and provider verification state.",
  confirmLabel: "Restore access", loadingLabel: "Restoring access", destructive: false,
} : {
  title: "Restrict account access?",
  description: "Temporarily prevent this account from accessing FEASTA.",
  confirmLabel: "Restrict access", loadingLabel: "Restricting access", destructive: true,
};

const normalizedUserExplanation =
  userExplanation
    .trim()
    .replace(/\s+/g, " ");

const normalizedInternalReason =
  internalReason
    .trim()
    .replace(/\s+/g, " ");

const selectedDecisionMatchesStatus =
  pendingAccountAction
    ? (
        accessDecision === "restore" &&
        pendingAccountAction.user.accountStatus ===
          "active"
      ) ||
      (
        accessDecision === "disable" &&
        pendingAccountAction.user.accountStatus ===
          "disabled"
      ) ||
      (
        accessDecision === "block" &&
        pendingAccountAction.user.accountStatus ===
          "blocked"
      )
    : false;

const accessFormIsValid =
  normalizedUserExplanation.length >= 10 &&
  normalizedUserExplanation.length <= 500 &&
  normalizedInternalReason.length >= 10 &&
  normalizedInternalReason.length <= 1000 &&
  !selectedDecisionMatchesStatus &&
  (accessDecision === "restore" || restrictionReason !== "") &&
  (restrictionReason !== "Other" || meaningfulRestrictionExplanation(normalizedUserExplanation));

const confirmAccountAction =
  async () => {
    if (
      !pendingAccountAction ||
      !accessFormIsValid
    ) {
      return;
    }

    setAccountMutationPending(true);
    setAccountActionError(null);
    setError(null);

    try {
      await manageAccountAccessAction({
        userId:
          pendingAccountAction.user.id,
        decision:
          accessDecision,
        userExplanation:
          normalizedUserExplanation,
        internalReason:
          normalizedInternalReason,
      });

      await executeQuery(filters, {clearHistory: false});

      closeAccessManagement(false);
      closeUserDetails();
    } catch (actionError) {
      const message =
        actionError instanceof Error
          ? actionError.message
          : "The account access decision could not be completed.";

      setAccountActionError(message);
      setError(message);
    } finally {
      setAccountMutationPending(false);
    }
  };

  const columns = useMemo<
    readonly DataTableColumn<AdminUser>[]
  >(
    () => [
      {
        id: "account",
        header: "Account",
        cell: (user) => (
          <button
            type="button"
            onClick={() => openUserDetails(user)}
            className="flex min-w-[15rem] items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <AdminUserAvatar user={user} />

            <span className="min-w-0">
              <span className="block truncate font-semibold text-foreground">
                {user.role === "provider" &&
                user.businessName
                  ? user.businessName
                  : user.fullName}
              </span>

              <span className="block truncate text-xs text-muted-foreground">
                {user.email || "No email"}
              </span>

              {user.phoneNumber ? (
                <span className="block truncate text-xs text-muted-foreground">
                  {user.phoneNumber}
                </span>
              ) : null}
            </span>
          </button>
        ),
      },
      {
        id: "role",
        header: "Role",
        cell: (user) => (
          <span
            className={cn(
              "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
              roleBadgeClass(user.role),
            )}
          >
            {user.role}
          </span>
        ),
      },
      {
        id: "status",
        header: "Status",
        cell: (user) => (
          <span
            className={cn(
              "inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize",
              accountStatusBadgeClass(
                user.accountStatus,
              ),
            )}
          >
            {accountAccessLabel(user.accountStatus)}
          </span>
        ),
      },
      {
        id: "registered",
        header: "Registered",
        cell: (user) => formatDate(user.createdAt),
      },
      {
        id: "lastLogin",
        header: "Last login",
        cell: (user) => formatDate(user.lastLoginAt),
      },
    ],
    [openUserDetails],
  );

  const statistics = page.statistics;

  const activeFilters = [
    filters.role !== "all"
      ? `Role: ${filters.role}`
      : null,
    filters.accountStatus !== "all"
      ? `Status: ${filters.accountStatus === "restricted" ? "Restricted" : "Active"}`
      : null,
  ].filter((value): value is string => value !== null);

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Administration"
        title="User Management"
        description="Monitor and manage customer and provider accounts."
    />

      <section
        className="grid gap-4 sm:grid-cols-2"
        aria-label="User account statistics"
      >
        <SummaryCard
          label="Restricted accounts"
          subtitle="Open blocked or disabled accounts"
          value={statistics.restrictedAccounts.toLocaleString("en-PH")}
          icon={<Ban className="size-5" />}
          loading={isPending}
          disabled={isPending}
          onClick={() => updateAccountStatus("restricted")}
        />

        <SummaryCard
          label="Providers pending verification"
          subtitle="Open provider verification queue"
          value={statistics.pendingProviders.toLocaleString("en-PH")}
          icon={<ClipboardList className="size-5" />}
          loading={isPending}
          disabled={isPending}
          onClick={() => router.push("/admin/providers")}
        />
      </section>

      <FilterToolbar
        onSearchInvalidate={() => {
          queryRequestId.current += 1;
        }}
        searchValue={searchValue}
        onSearchChange={setSearchValue}
        onSearchSubmit={(search) => {
          startTransition(async () => {
            await executeQuery({
              ...filters,
              search,
              cursor: null,
            });
          });
        }}
        onClearFilters={clearFilters}
        activeFilters={activeFilters}
        loading={isPending}
        searchLabel="Search user accounts"
        searchPlaceholder="Search by name, email, phone, or business name"
        filterControls={
          <>
            <label className="grid gap-1 text-sm font-semibold">
              Role
              <select
                value={filters.role}
                disabled={isPending}
                onChange={(event) =>
                  updateRole(event.currentTarget.value)
                }
                className="min-h-11 rounded-lg border border-border bg-card px-3 text-sm"
              >
                <option value="all">All Roles</option>
                <option value="customer">
                  Customers
                </option>
                <option value="provider">
                  Providers
                </option>
              </select>
            </label>

            <label className="grid gap-1 text-sm font-semibold">
              Account status
              <select
                value={filters.accountStatus}
                disabled={isPending}
                onChange={(event) =>
                  updateAccountStatus(
                    event.currentTarget.value,
                  )
                }
                className="min-h-11 rounded-lg border border-border bg-card px-3 text-sm"
              >
                <option value="all">
                  All Statuses
                </option>
                <option value="active">Active</option>
                <option value="restricted">Restricted</option>
              </select>
            </label>

          </>
        }
      />

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <DataTable
        columns={columns}
        rows={page.users}
        getRowId={(user) => user.id}
        caption="Customer and provider accounts"
        loading={isPending}
        emptyTitle="No accounts found"
        emptyDescription={
          filters.search
            ? "No accounts match the current search and filters."
            : "No customer or provider accounts are available."
        }
        rowActionsLabel="Actions"
        rowActions={(user) => (
        <div className="flex justify-end gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => openUserDetails(user)}
              aria-label={`View ${user.fullName}`}
              title="View details"
              className="bg-blue-50 text-blue-600 hover:bg-blue-100 hover:text-blue-700"
              >
              <Eye aria-hidden="true" />
            </Button>

            <Button
              variant="ghost"
              size="icon"
              onClick={() =>
                openAccessManagement(user)
              }
              aria-label={`${user.accountStatus === "active" ? "Restrict account access" : "Restore account access"} for ${user.fullName}`}
              title={user.accountStatus === "active" ? "Restrict account access" : "Restore account access"}
              className={cn(
                user.accountStatus === "active"
                  ? "bg-amber-50 text-amber-700 hover:bg-amber-100 hover:text-amber-800"
                  : "bg-red-50 text-red-700 hover:bg-red-100 hover:text-red-800",
              )}
            >
              <ShieldCheck aria-hidden="true" />
            </Button>
        </div>
        )}
        renderMobileRow={(user) => (
          <article className="rounded-card border border-border bg-card p-4 shadow-card">
            <div className="flex items-start gap-3">
              <AdminUserAvatar user={user} />

              <div className="min-w-0 flex-1">
                <p className="truncate font-bold">
                  {user.role === "provider" &&
                  user.businessName
                    ? user.businessName
                    : user.fullName}
                </p>

                <p className="truncate text-sm text-muted-foreground">
                  {user.email}
                </p>
                <p className="mt-2 text-sm capitalize">
                  {user.role} · {accountAccessLabel(user.accountStatus)}
                </p>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={() =>
                  openUserDetails(user)
                }
                aria-label={`View ${user.fullName}`}
              >
                <Eye aria-hidden="true" />
              </Button>
            </div>
          </article>
        )}
      />

      <CursorPagination
        previousCursor={
          pageHistory.length > 0
            ? "previous"
            : null
        }
        nextCursor={page.nextCursor}
        loading={isPending}
        pageLabel={formatPageLabel(pageHistory.length + 1, page.totalPages, {hasMore: page.hasMore})}
        onPrevious={() => {
          const previousPage =
            pageHistory.at(-1);

          if (!previousPage) {
            return;
          }

          startTransition(async () => {
            if (await executeQuery(previousPage.filters, {clearHistory: false})) {
              setPageHistory((current) => current.slice(0, -1));
            }
          });
        }}
        onNext={(cursor) => {
          startTransition(async () => {
            const requestId = ++queryRequestId.current;
            setError(null);

            try {
              const nextPage =
                await loadAdminUsersAction({
                  ...filters,
                  cursor,
                });

              if (requestId !== queryRequestId.current) return;
              setPageHistory((current) => [
                ...current,
                {page, filters},
              ]);

              setPage(nextPage);
              setFilters((current) => ({
                ...current,
                cursor,
              }));
            } catch (paginationError) {
              setError(
                paginationError instanceof Error
                  ? paginationError.message
                  : "Unable to load the next page.",
              );
            }
          });
        }}
      />

      <DetailDrawer
        open={
          userModalView === "details" &&
          selectedUser !== null
        }
        onOpenChange={(open) => {
          if (!open) {
            closeUserDetails();
          }
        }}
        allowFullView
        fullViewMaxWidth="narrow"
        printable={Boolean(selectedUser)}
        printEyebrow="FEASTA · Admin User Record"
        onPrint={
          selectedUser
            ? () => {
                const roleLabel =
                  selectedUser.role === "provider" ? "Provider" : "Customer";
                const statusLabel =
                  selectedUser.accountStatus === "active"
                    ? "Active"
                    : selectedUser.accountStatus === "blocked"
                      ? "Blocked"
                      : "Disabled";
                const fmtDate = (iso: string | null) => {
                  if (!iso) return "—";
                  const date = new Date(iso);
                  return Number.isNaN(date.getTime())
                    ? iso
                    : new Intl.DateTimeFormat("en-PH", {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "Asia/Manila",
                      }).format(date);
                };

                const sections: PrintableAdminSection[] = [
                  {
                    type: "two-col",
                    left: {
                      title: "Account Profile",
                      rows: [
                        {label: "Full name", value: selectedUser.fullName},
                        {label: "Role", value: roleLabel},
                        {
                          label: "Email",
                          value: selectedUser.email || "Not provided",
                        },
                        {
                          label: "Phone",
                          value: selectedUser.phoneNumber || "Not provided",
                          numeric: true,
                        },
                        {
                          label: "User reference",
                          value: selectedUser.id,
                          code: true,
                        },
                      ],
                    },
                    right: {
                      title: "Access & Verification",
                      rows: [
                        {label: "Account status", value: statusLabel},
                        {
                          label: "Email verified",
                          value: selectedUser.isEmailVerified ? "Yes" : "No",
                        },
                        {
                          label: "Phone verified",
                          value: selectedUser.isPhoneVerified ? "Yes" : "No",
                        },
                        {
                          label: "Created",
                          value: fmtDate(selectedUser.createdAt),
                          numeric: true,
                        },
                        {
                          label: "Last login",
                          value: fmtDate(selectedUser.lastLoginAt),
                          numeric: true,
                        },
                      ],
                    },
                  },
                ];

                if (selectedUser.role === "provider") {
                  sections.push({
                    type: "key-value",
                    title: "Provider Business Information",
                    columns: 2,
                    rows: [
                      {
                        label: "Business name",
                        value: selectedUser.businessName ?? "Not set",
                      },
                      {
                        label: "Verification status",
                        value: selectedUser.verificationStatus
                          ? selectedUser.verificationStatus.replaceAll("_", " ")
                          : "Not submitted",
                      },
                      {
                        label: "Service category",
                        value: selectedUser.providerCategory ?? "Not set",
                      },
                      {
                        label: "Provider reference",
                        value: selectedUser.providerId ?? "Not linked",
                        code: Boolean(selectedUser.providerId),
                      },
                    ],
                  });
                }

                if (selectedUserDetails) {
                  sections.push({
                    type: "table",
                    title: `Linked Bookings (${selectedUserDetails.bookings.length.toLocaleString("en-PH")})`,
                    columns: [
                      {key: "reference", header: "Booking", code: true},
                      {key: "eventType", header: "Event"},
                      {key: "eventDate", header: "Date", nowrap: true},
                      {key: "city", header: "City"},
                      {key: "status", header: "Status"},
                      {key: "payment", header: "Payment"},
                    ],
                    rows: selectedUserDetails.bookings.map((entry) => ({
                      reference: entry.reference,
                      eventType: entry.eventType,
                      eventDate: fmtDate(entry.eventDate),
                      city: entry.city || "—",
                      status: entry.bookingStatus.replaceAll("_", " "),
                      payment: entry.paymentStatus
                        ? entry.paymentStatus.replaceAll("_", " ")
                        : "—",
                    })),
                    emptyMessage: "No linked booking records found.",
                  });

                  if (selectedUserDetails.activity.length > 0) {
                    sections.push({
                      type: "table",
                      title: `Recent Account Activity (${selectedUserDetails.activity.length.toLocaleString("en-PH")})`,
                      columns: [
                        {key: "action", header: "Action"},
                        {key: "actor", header: "Actor"},
                        {key: "reason", header: "Reason"},
                        {key: "date", header: "Date", align: "right", nowrap: true},
                      ],
                      rows: selectedUserDetails.activity.map((entry) => ({
                        action: entry.action,
                        actor: `${entry.actorRole} · ${entry.actorId}`,
                        reason: entry.reason ?? "—",
                        date: fmtDate(entry.createdAt),
                      })),
                    });
                  }
                }

                printAdminSheet({
                  documentTitle: "Admin User Account Record",
                  recordTitle: selectedUser.fullName,
                  fileTitle: `FEASTA - User - ${selectedUser.fullName}`,
                  reference: selectedUser.id,
                  statuses: [
                    {label: roleLabel, tone: "neutral"},
                    {
                      label: statusLabel,
                      tone:
                        selectedUser.accountStatus === "active"
                          ? "success"
                          : selectedUser.accountStatus === "blocked"
                            ? "danger"
                            : "warning",
                    },
                  ],
                  sections,
                  footerText: `FEASTA Administration Copy · User Account (${selectedUser.fullName})`,
                });
              }
            : undefined
        }
        backLabel="Back to Users"
        title="User Details"
        description={
          selectedUser
            ? `Review ${selectedUser.fullName}'s account information.`
            : "Review account information."
        }
        footer={
          selectedUser ? (
            <Button
              className="w-full sm:w-auto"
              variant={
                selectedUser.accountStatus ===
                  "active"
                  ? "destructive"
                  : "primary"
              }
              onClick={() =>
                openAccessManagement(
                  selectedUser,
                  true,
                )
              }
              disabled={isPending}
            >
              <ShieldCheck
                aria-hidden="true"
              />

              {selectedUser.accountStatus === "active" ? "Restrict account access" : "Restore account access"}
            </Button>
          ) : null
        }
      >
        {selectedUser ? (
        <UserDetailsContent
          user={selectedUser}

          serviceCategoryOptions={serviceCategoryOptions}
          details={selectedUserDetails}
          loading={userDetailsLoading}
          error={userDetailsError}
          onRetry={
            retrySelectedUserDetails
          }
        />
      ) : null}
      </DetailDrawer>

      <ConfirmationDialog
        open={
          userModalView === "access" &&
          pendingAccountAction !== null
        }
        contentClassName="grid max-h-[92dvh] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden sm:max-w-2xl"
        bodyClassName="overflow-y-auto overscroll-contain px-1 pb-1 pr-3 [scrollbar-gutter:stable]"
        onOpenChange={(open) => {
          if (!open) {
            closeAccessManagement();
          }
        }}
        title={accessActionCopy.title}
        description={
          accessActionCopy.description
        }
        confirmLabel={
          accessActionCopy.confirmLabel
        }
        loading={accountMutationPending}
        loadingLabel={
          accessActionCopy.loadingLabel
        }
        destructive={
          accessActionCopy.destructive
        }
        confirmDisabled={
          !accessFormIsValid
        }
        onConfirm={confirmAccountAction}
      >
        {pendingAccountAction ? (
          <div className="grid gap-5">
            <div className="rounded-xl border border-border bg-muted/40 p-4">
              <p className="font-semibold text-foreground">
                {
                  pendingAccountAction
                    .user.fullName
                }
              </p>

              <p className="mt-1 break-all text-sm text-muted-foreground">
                {pendingAccountAction
                  .user.email ||
                  "No email address"}
              </p>

              <p className="mt-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {
                  pendingAccountAction
                    .user.role
                }{" "}
                account ·{" "}
                {
                  pendingAccountAction
                    .user.accountStatus === "active" ? "Active" : "Restricted"
                }
              </p>
            </div>

            {accessDecision !== "restore" ? (
              <div className="grid gap-2">
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="restriction-reason"
                    className="font-semibold text-foreground"
                  >
                    Reason for restriction
                  </label>

                  <span className="text-xs font-medium text-muted-foreground">
                    Required
                  </span>
                </div>

                <Select
                  id="restriction-reason"
                  aria-label="Reason for restriction"
                  aria-describedby="restriction-reason-description"
                  value={restrictionReason}
                  onChange={(event) =>
                    setRestrictionReason(
                      event.currentTarget.value as RestrictionReason | "",
                    )
                  }
                  className="bg-background"
                >
                  <option value="">Select a reason</option>

                  {restrictionReasons.map((reason) => (
                    <option key={reason} value={reason}>
                      {reason}
                    </option>
                  ))}
                </Select>

                <p
                  id="restriction-reason-description"
                  className="text-sm leading-5 text-muted-foreground"
                >
                  {restrictionReason
                    ? restrictionReasonDescriptions[restrictionReason]
                    : "Choose the reason that best explains why this account should temporarily lose access."}
                </p>
              </div>
            ) : null}

            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="account-user-explanation"
                  className="font-semibold text-foreground"
                >
                  Explanation for the user
                </label>

                <span className="shrink-0 text-xs font-medium text-muted-foreground">
                  Required · 10–500
                </span>
              </div>

              <p
                id="account-user-explanation-help"
                className="text-sm leading-5 text-muted-foreground"
              >
                This may be shown to the account owner. Keep it clear,
                respectful, and free of confidential investigation details.
              </p>

              <Textarea
                id="account-user-explanation"
                value={userExplanation}
                onChange={(event) =>
                  setUserExplanation(event.currentTarget.value)
                }
                rows={4}
                maxLength={500}
                aria-describedby="account-user-explanation-help account-user-explanation-count"
                aria-invalid={
                  normalizedUserExplanation.length > 0 &&
                  (
                    normalizedUserExplanation.length < 10 ||
                    (
                      restrictionReason === "Other" &&
                      !meaningfulRestrictionExplanation(
                        normalizedUserExplanation,
                      )
                    )
                  )
                }
                placeholder="Explain why access is being restricted and what the user should know."
                className="min-h-28 resize-none bg-background"
              />

              <div
                id="account-user-explanation-count"
                className="flex min-h-5 items-start justify-between gap-4 text-xs"
              >
                <span
                  className={cn(
                    normalizedUserExplanation.length > 0 &&
                      (
                        normalizedUserExplanation.length < 10 ||
                        (
                          restrictionReason === "Other" &&
                          !meaningfulRestrictionExplanation(
                            normalizedUserExplanation,
                          )
                        )
                      )
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  {normalizedUserExplanation.length > 0 &&
                  normalizedUserExplanation.length < 10
                    ? "Enter at least 10 characters."
                    : restrictionReason === "Other" &&
                        normalizedUserExplanation.length >= 10 &&
                        !meaningfulRestrictionExplanation(
                          normalizedUserExplanation,
                        )
                      ? "Use a clear explanation instead of a placeholder."
                      : "Keep the message factual and easy to understand."}
                </span>

                <span className="shrink-0 text-muted-foreground">
                  {normalizedUserExplanation.length}/500
                </span>
              </div>
            </div>

            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-3">
                <label
                  htmlFor="account-internal-reason"
                  className="font-semibold text-foreground"
                >
                  {accessDecision === "restore"
                    ? "Reason for restoration"
                    : "Internal note"}
                </label>

                <span className="shrink-0 text-xs font-medium text-muted-foreground">
                  Required · 10–1000
                </span>
              </div>

              <p
                id="account-internal-reason-help"
                className="text-sm leading-5 text-muted-foreground"
              >
                Private audit information visible only to authorized
                administrators. Record the evidence or operational reason
                supporting the decision.
              </p>

              <Textarea
                id="account-internal-reason"
                value={internalReason}
                onChange={(event) =>
                  setInternalReason(event.currentTarget.value)
                }
                rows={4}
                maxLength={1000}
                aria-describedby="account-internal-reason-help account-internal-reason-count"
                aria-invalid={
                  normalizedInternalReason.length > 0 &&
                  normalizedInternalReason.length < 10
                }
                placeholder={
                  accessDecision === "restore"
                    ? "Record why the restriction can now be safely removed."
                    : "Record the evidence, policy, report, or operational reason for this restriction."
                }
                className="min-h-28 resize-none bg-background"
              />

              <div
                id="account-internal-reason-count"
                className="flex min-h-5 items-start justify-between gap-4 text-xs"
              >
                <span
                  className={cn(
                    normalizedInternalReason.length > 0 &&
                      normalizedInternalReason.length < 10
                      ? "text-destructive"
                      : "text-muted-foreground",
                  )}
                >
                  {normalizedInternalReason.length > 0 &&
                  normalizedInternalReason.length < 10
                    ? "Enter at least 10 characters."
                    : "This note is not shown to the account owner."}
                </span>

                <span className="shrink-0 text-muted-foreground">
                  {normalizedInternalReason.length}/1000
                </span>
              </div>
            </div>

            {accountActionError ? (
              <p
                role="alert"
                className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive"
              >
                {accountActionError}
              </p>
            ) : null}
          </div>
        ) : null}
      </ConfirmationDialog>
    </div>
  );
}

export {
  UserManagementClient,
  type UserManagementClientProps,
};
