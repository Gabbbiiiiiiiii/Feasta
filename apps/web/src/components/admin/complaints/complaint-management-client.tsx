"use client";

import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Eye,
  Inbox,
  SearchCheck,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";

import type {
  ComplaintPriority,
  ComplaintStatus,
} from "@feasta/shared-types";

import {
  loadAdminComplaintsAction,
  manageAdminComplaintAction,
} from "@/app/admin/complaints/actions";
import {
  CursorPagination,
} from "@/components/data/cursor-pagination";
import {formatPageLabel} from "@/lib/pagination";
import {
  DataTable,
  type DataTableColumn,
} from "@/components/data/data-table";
import {
  DetailDrawer,
} from "@/components/data/detail-drawer";
import {
  DetailFieldItem,
  DetailFieldList,
} from "@/components/data/detail-field-list";
import {
  printAdminSheet,
  type PrintableAdminSection,
} from "@/lib/admin/print-admin-sheet";
import {
  FilterToolbar,
} from "@/components/data/filter-toolbar";
import {
  SummaryCard,
} from "@/components/data/summary-card";
import {
  feastaToast,
} from "@/components/feedback/toast";
import {
  PageHeading,
} from "@/components/layout/page-heading";
import {
  ConfirmationDialog,
} from "@/components/shared/confirmation-dialog";
import {
  Badge,
} from "@/components/ui/badge";
import {
  Button,
} from "@/components/ui/button";
import {
  Select,
} from "@/components/ui/select";
import {
  Textarea,
} from "@/components/ui/textarea";
import type {
  AdminComplaint,
  AdminComplaintDecision,
  AdminComplaintFilters,
  AdminComplaintPage,
} from "@/lib/admin/complaints/admin-complaint-types";
import {
  cn,
} from "@/lib/utils";

type ComplaintManagementClientProps = {
  initialPage: AdminComplaintPage;
};

const DEFAULT_FILTERS: AdminComplaintFilters = {
  search: "",
  status: "all",
  priority: "all",
  pageSize: 10,
  cursor: null,
};

const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  submitted: "Submitted",
  under_review: "Under review",
  awaiting_customer: "Awaiting customer",
  awaiting_provider: "Awaiting provider",
  escalated: "Escalated",
  resolved: "Resolved",
  dismissed: "Dismissed",
  closed: "Closed",
};

const COMPLAINT_PRIORITY_LABELS: Record<ComplaintPriority, string> = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

const decisionLabels: Record<
  AdminComplaintDecision,
  string
> = {
  start_review: "Start review",
  request_customer_response:
    "Request customer response",
  request_provider_response:
    "Request provider response",
  escalate: "Escalate complaint",
  resolve: "Resolve complaint",
  dismiss: "Dismiss complaint",
  close: "Close complaint",
  reopen: "Reopen review",
};

function ComplaintManagementClient({
  initialPage,
}: ComplaintManagementClientProps) {
  const [
    page,
    setPage,
  ] = useState(initialPage);

  const [
    filters,
    setFilters,
  ] = useState(DEFAULT_FILTERS);

  const [
    searchValue,
    setSearchValue,
  ] = useState("");

  const [
    cursorHistory,
    setCursorHistory,
  ] = useState<(string | null)[]>([
    null,
  ]);

  const [
    selected,
    setSelected,
  ] = useState<AdminComplaint | null>(
    null,
  );

  const [
    drawerOpen,
    setDrawerOpen,
  ] = useState(false);

  const [
    decisionOpen,
    setDecisionOpen,
  ] = useState(false);

  const [
    decision,
    setDecision,
  ] =
    useState<AdminComplaintDecision>(
      "start_review",
    );

  const [
    priority,
    setPriority,
  ] = useState<
    AdminComplaint["priority"]
  >("normal");

  const [
    publicResponse,
    setPublicResponse,
  ] = useState("");

  const [
    internalReason,
    setInternalReason,
  ] = useState("");

  const [
    pageError,
    setPageError,
  ] = useState<string>();

  const [
    mutation,
    setMutation,
  ] = useState(false);

  const [
    isPending,
    startTransition,
  ] = useTransition();

  const pageRequestId = useRef(0);
  useEffect(() => () => { pageRequestId.current += 1; }, []);
  const retryRequest = useRef<{filters: AdminComplaintFilters; cursor: string | null; history: (string | null)[]} | null>(null);
  const loadPage = useCallback(
    (
      nextFilters:
        AdminComplaintFilters,
      cursor: string | null,
      history:
        (string | null)[],
    ) => {
      retryRequest.current = {filters: nextFilters, cursor, history};
      const requestId = ++pageRequestId.current;
      setPageError(undefined);

      const request = {
        ...nextFilters,
        cursor,
      };

      startTransition(
        async () => {
          try {
            const result =
              await loadAdminComplaintsAction(
                request,
              );

            if (requestId !== pageRequestId.current) return;
            setPage(result);
            setFilters(request);
            setCursorHistory(
              history,
            );
          } catch (
            caughtError: unknown
          ) {
            if (requestId !== pageRequestId.current) return;
            setPageError(
              errorMessage(
                caughtError,
              ),
            );
          }
        },
      );
    },
    [],
  );

  const reloadFirstPage =
    useCallback(
      async () => {
        const request = {
          ...filters,
          cursor: null,
        };

        const result =
          await loadAdminComplaintsAction(
            request,
          );

        setPage(result);
        setFilters(request);
        setCursorHistory([
          null,
        ]);
        setSelected(null);
        setDrawerOpen(false);
      },
      [filters],
    );

  const applyFilters =
    useCallback(
      (
        changes: Partial<AdminComplaintFilters>,
      ) => {
        loadPage(
          {
            ...filters,
            ...changes,
            cursor: null,
          },
          null,
          [null],
        );
      },
      [
        filters,
        loadPage,
      ],
    );

  const clearFilters =
    useCallback(() => {
      setSearchValue("");

      loadPage(
        DEFAULT_FILTERS,
        null,
        [null],
      );
    }, [loadPage]);

  const activeFilters =
    useMemo(
      () =>
        complaintFilterLabels(
          filters,
        ),
      [filters],
    );

  const openDetails = (
    complaint: AdminComplaint,
  ) => {
    setSelected(complaint);
    setDrawerOpen(true);
  };

  const openDecision = () => {
    if (!selected) {
      return;
    }

    const options =
      availableDecisions(
        selected.status,
      );

    setDecision(
      options[0] ??
        "start_review",
    );

    setPriority(
      selected.priority,
    );

    setPublicResponse("");
    setInternalReason("");

    /*
     * Avoid stacking the decision dialog over the
     * details drawer. Restore the drawer if cancelled.
     */
    setDrawerOpen(false);
    setDecisionOpen(true);
  };

  const handleDecisionOpenChange = (
    open: boolean,
  ) => {
    if (mutation) {
      return;
    }

    setDecisionOpen(open);

    if (
      !open &&
      selected
    ) {
      setDrawerOpen(true);
    }
  };

  const submitDecision =
    async () => {
      if (
        !selected ||
        mutation
      ) {
        return;
      }

      setMutation(true);

      try {
        await manageAdminComplaintAction(
          {
            complaintId:
              selected.id,
            decision,
            priority,
            publicResponse,
            internalReason,
          },
        );

        await reloadFirstPage();

        setDecisionOpen(false);

        feastaToast.success(
          "Complaint decision recorded.",
        );
      } catch (
        caughtError: unknown
        ) {
        feastaToast.error(
            errorMessage(
            caughtError,
            ),
        );
        } finally {
        setMutation(false);
      }
    };

  const columns =
    useMemo<
      readonly DataTableColumn<AdminComplaint>[]
    >(
      () => [
        {
          id: "complaint",
          header: "Complaint",
          cell: (complaint) => (
            <div className="grid gap-1">
              <span className="font-bold text-foreground">
                {categoryLabel(
                  complaint.category,
                )}
              </span>

              <span className="line-clamp-2 text-sm text-muted-foreground">
                {
                  complaint.description
                }
              </span>

            </div>
          ),
        },
        {
          id: "complainant",
          header: "Complainant",
          cell: (complaint) => (
            <div className="grid gap-1">
              <span className="font-semibold">
                {
                  complaint.complainantName
                }
              </span>

              <span className="text-sm text-muted-foreground">
                {
                  complaint.complainantEmail ||
                  "Email unavailable"
                }
              </span>
            </div>
          ),
        },
        {
          id: "status",
          header: "Status",
          cell: (complaint) => (
            <ComplaintStatusBadge
              status={
                complaint.status
              }
            />
          ),
        },
        {
          id: "priority",
          header: "Priority",
          cell: (complaint) => (
            <ComplaintPriorityBadge
              priority={
                complaint.priority
              }
            />
          ),
        },
        {
          id: "createdAt",
          header: "Submitted",
          cell: (complaint) =>
            formatDate(
              complaint.createdAt,
            ),
        },
      ],
      [],
    );

  const pendingTriageCount = page.statistics.submitted;
  const inProgressCount =
    page.statistics.underReview +
    page.statistics.awaitingResponse;
  const escalatedCount = page.statistics.escalated;
  const resolvedClosedCount =
    page.statistics.resolved +
    page.statistics.dismissed +
    page.statistics.closed;

  const availableStatuses =
    page.statistics.availableStatuses ??
    initialPage.statistics.availableStatuses ??
    [];
  const availablePriorities =
    page.statistics.availablePriorities ??
    initialPage.statistics.availablePriorities ??
    [];

  const publicResponseRequired =
    decision !==
      "start_review";

  const confirmationDisabled =
    internalReason.trim().length <
      10 ||
    (
      publicResponseRequired &&
      publicResponse.trim().length <
        10
    );

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeading
        eyebrow="Administration"
        title="Complaints"
        description="Review and resolve customer complaints."
      />

      <section
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        aria-label="Complaint statistics"
      >
        <SummaryCard
          label="Pending triage"
          tooltip="New complaints waiting for an admin to start reviewing."
          value={pendingTriageCount}
          supportingMetric={
            pendingTriageCount > 0 ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => applyFilters({status: "submitted"})}
                className="font-semibold text-primary underline underline-offset-4 hover:text-primary/80 disabled:opacity-60"
              >
                View pending triage
              </button>
            ) : (
              "No unreviewed cases"
            )
          }
          icon={<Inbox />}
        />

        <SummaryCard
          label="In progress"
          tooltip="Complaints currently under review or awaiting a customer or provider response."
          value={inProgressCount}
          supportingMetric={`${page.statistics.underReview} under review · ${page.statistics.awaitingResponse} awaiting reply`}
          icon={<SearchCheck />}
        />

        <SummaryCard
          label="Escalated"
          tooltip="Disputes escalated for priority administrative review."
          value={escalatedCount}
          supportingMetric={
            escalatedCount > 0 ? (
              <button
                type="button"
                disabled={isPending}
                onClick={() => applyFilters({status: "escalated"})}
                className="font-semibold text-primary underline underline-offset-4 hover:text-primary/80 disabled:opacity-60"
              >
                View escalated
              </button>
            ) : (
              "No escalated cases"
            )
          }
          icon={<AlertTriangle />}
        />

        <SummaryCard
          label="Resolved & closed"
          tooltip="Complaints that have been resolved, dismissed, or closed."
          value={resolvedClosedCount}
          supportingMetric={`${page.statistics.totalComplaints} total recorded`}
          icon={<CheckCircle2 />}
        />
      </section>

      <FilterToolbar
        onSearchInvalidate={() => {
          pageRequestId.current += 1;
        }}
        searchValue={
          searchValue
        }
        onSearchChange={
          setSearchValue
        }
        onSearchSubmit={(
          search,
        ) =>
          applyFilters({
            search,
          })
        }
        onClearFilters={
          clearFilters
        }
        activeFilters={
          activeFilters
        }
        loading={isPending}
        searchLabel="Search complaints"
        searchPlaceholder="Search booking code, complainant, category, or description"
        filterControls={
          <>
            <label className="grid gap-2 text-sm font-bold">
              Status

              <Select
                value={
                  filters.status
                }
                disabled={
                  isPending
                }
                onChange={(
                  event,
                ) =>
                  applyFilters({
                    status:
                      event
                        .currentTarget
                        .value as
                        AdminComplaintFilters["status"],
                  })
                }
              >
                <option value="all">
                  All statuses
                </option>
                {filters.status !== "all" &&
                !availableStatuses.includes(filters.status) ? (
                  <option value={filters.status} disabled>
                    {COMPLAINT_STATUS_LABELS[filters.status]} (no matching records)
                  </option>
                ) : null}
                {availableStatuses.map((statusOption) => (
                  <option key={statusOption} value={statusOption}>
                    {COMPLAINT_STATUS_LABELS[statusOption]}
                  </option>
                ))}
              </Select>
            </label>

            <label className="grid gap-2 text-sm font-bold">
              Priority

              <Select
                value={
                  filters.priority
                }
                disabled={
                  isPending
                }
                onChange={(
                  event,
                ) =>
                  applyFilters({
                    priority:
                      event
                        .currentTarget
                        .value as
                        AdminComplaintFilters["priority"],
                  })
                }
              >
                <option value="all">
                  All priorities
                </option>
                {filters.priority !== "all" &&
                !availablePriorities.includes(filters.priority) ? (
                  <option value={filters.priority} disabled>
                    {COMPLAINT_PRIORITY_LABELS[filters.priority]} (no matching records)
                  </option>
                ) : null}
                {availablePriorities.map((priorityOption) => (
                  <option key={priorityOption} value={priorityOption}>
                    {COMPLAINT_PRIORITY_LABELS[priorityOption]}
                  </option>
                ))}
              </Select>
            </label>
          </>
        }
      />

      <DataTable
        columns={columns}
        rows={page.complaints}
        getRowId={(
          complaint,
        ) => complaint.id}
        caption="FEASTA complaint records"
        loading={isPending}
        error={pageError}
        onRetry={() => {
          const request = retryRequest.current;
          if (request) loadPage(request.filters, request.cursor, request.history);
        }}
        emptyTitle={
          activeFilters.length > 0
            ? "No matching complaints"
            : "No complaints submitted"
        }
        emptyDescription={
          activeFilters.length > 0
            ? "Try changing your search or clearing a filter."
            : "Customer complaints will appear here after submission."
        }
        rowActionsLabel="Details"
        rowActions={(
          complaint,
        ) => (
          <Button
            type="button"
            variant="secondary"
            size="compact"
            onClick={() =>
              openDetails(
                complaint,
              )
            }
            aria-label={`View complaint from ${complaint.complainantName}`}
          >
            <Eye aria-hidden="true" />
            View
          </Button>
        )}
        renderMobileRow={(
          complaint,
        ) => (
          <ComplaintMobileCard
            complaint={
              complaint
            }
            onView={() =>
              openDetails(
                complaint,
              )
            }
          />
        )}
      />

      {page.complaints.length >
      0 ? (
        <CursorPagination
          previousCursor={
            cursorHistory.length >
            1
              ? "previous"
              : null
          }
          nextCursor={
            page.nextCursor
          }
          onPrevious={() => {
            const history =
              cursorHistory.slice(
                0,
                -1,
              );

            loadPage(
              filters,
              history.at(-1) ??
                null,
              history,
            );
          }}
          onNext={(cursor) => {
            const history = [
              ...cursorHistory,
              cursor,
            ];

            loadPage(
              filters,
              cursor,
              history,
            );
          }}
          pageLabel={formatPageLabel(cursorHistory.length, page.totalPages, {hasMore: page.hasMore})}
          loading={isPending}
        />
      ) : null}

      <DetailDrawer
        open={drawerOpen}
        onOpenChange={
          setDrawerOpen
        }
        allowFullView
        fullViewMaxWidth="narrow"
        printable={Boolean(selected)}
        printEyebrow="FEASTA · Admin Complaint Record"
        onPrint={
          selected
            ? () => {
                const statusLabel = selected.status.replaceAll("_", " ");
                const priorityLabel =
                  selected.priority.charAt(0).toUpperCase() +
                  selected.priority.slice(1);
                const sections: PrintableAdminSection[] = [
                  {
                    type: "two-col",
                    left: {
                      title: "Complainant & Related Parties",
                      rows: [
                        {label: "Complainant", value: selected.complainantName},
                        {
                          label: "Email",
                          value: selected.complainantEmail || "Unavailable",
                        },
                        {
                          label: "Role",
                          value: selected.complainantRole || "Unavailable",
                        },
                        ...(selected.providerId
                          ? [
                              {
                                label: "Related provider",
                                value:
                                  selected.providerName || "Unnamed provider",
                              },
                            ]
                          : []),
                      ],
                    },
                    right: {
                      title: "Case & Booking Information",
                      rows: [
                        {
                          label: "Category",
                          value: categoryLabel(selected.category),
                        },
                        ...(selected.bookingCode
                          ? [
                              {
                                label: "Booking code",
                                value: selected.bookingCode,
                                code: true,
                              },
                            ]
                          : []),
                        ...(selected.bookingId ||
                        selected.bookingCode ||
                        selected.providerRequestId
                          ? [
                              {
                                label: "Report scope",
                                value: selected.providerRequestId
                                  ? "Provider request"
                                  : "Event-level report",
                              },
                            ]
                          : []),
                        {
                          label: "Submitted",
                          value: formatDate(selected.createdAt),
                          numeric: true,
                        },
                        {
                          label: "Last updated",
                          value: formatDate(selected.updatedAt),
                          numeric: true,
                        },
                        {
                          label: "Resolved",
                          value: formatDate(selected.resolvedAt),
                          numeric: true,
                        },
                      ],
                    },
                  },
                  {
                    type: "note",
                    title: "Complaint Description",
                    body: selected.description,
                  },
                ];

                if (selected.resolution) {
                  sections.push({
                    type: "note",
                    title: "Resolution",
                    body: selected.resolution,
                  });
                }

                if (selected.evidenceUrls.length > 0) {
                  sections.push({
                    type: "key-value",
                    title: "Attached Evidence",
                    rows: selected.evidenceUrls.map((_, index) => ({
                      label: `Evidence item ${index + 1}`,
                      value: "Attached in FEASTA Admin Portal",
                    })),
                  });
                }

                printAdminSheet({
                  documentTitle: "Admin Complaint Record",
                  recordTitle: categoryLabel(selected.category),
                  fileTitle: `FEASTA - Complaint - ${selected.bookingCode ?? selected.id}`,
                  reference: selected.bookingCode ?? selected.id,
                  statuses: [
                    {
                      label:
                        statusLabel.charAt(0).toUpperCase() +
                        statusLabel.slice(1),
                      tone:
                        selected.status === "resolved"
                          ? "success"
                          : selected.status === "dismissed"
                            ? "danger"
                            : selected.status === "escalated"
                              ? "warning"
                              : "neutral",
                    },
                    {
                      label: `${priorityLabel} priority`,
                      tone:
                        selected.priority === "urgent"
                          ? "danger"
                          : selected.priority === "high"
                            ? "warning"
                            : "neutral",
                    },
                  ],
                  sections,
                  footerText: `FEASTA Administration Copy · Complaint (${selected.id})`,
                });
              }
            : undefined
        }
        backLabel="Back to Complaints"
        title="Complaint details"
        description="Review the complaint, people involved, and steps taken to resolve it."
        footer={
          selected ? (
            <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-end">
              {selected.bookingCode ? (
                <Button asChild variant="secondary" className="w-full sm:w-auto">
                  <Link
                    href={`/admin/bookings?search=${encodeURIComponent(selected.bookingCode)}`}
                  >
                    <span>Open booking</span>
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </Link>
                </Button>
              ) : null}
              <Button
                type="button"
                className="w-full sm:w-auto"
                onClick={
                  openDecision
                }
              >
                <ShieldCheck aria-hidden="true" />
                Manage complaint
              </Button>
            </div>
          ) : undefined
        }
      >
        {selected ? (
          <ComplaintDetails
            complaint={
              selected
            }
          />
        ) : null}
      </DetailDrawer>

      {selected ? (
        <ConfirmationDialog
          open={decisionOpen}
          onOpenChange={
            handleDecisionOpenChange
          }
          title="Manage complaint"
          description={
            selected.bookingCode
              ? `Save a decision for the complaint on booking ${selected.bookingCode}.`
              : "Save a decision for this complaint."
          }
          confirmLabel={
            decisionLabels[
              decision
            ]
          }
          loading={mutation}
          loadingLabel="Recording decision"
          confirmDisabled={
            confirmationDisabled
          }
          destructive={
            decision ===
              "dismiss" ||
            decision === "close"
          }
          contentClassName="sm:max-w-3xl"
          bodyClassName="max-h-[65vh] overflow-y-auto pr-2"
          onConfirm={
            submitDecision
          }
        >
          <div className="grid gap-5">
            <label className="grid gap-2 font-semibold">
              Decision

              <Select
                value={decision}
                disabled={mutation}
                onChange={(
                  event,
                ) =>
                  setDecision(
                    event
                      .currentTarget
                      .value as
                      AdminComplaintDecision,
                  )
                }
              >
                {availableDecisions(
                  selected.status,
                ).map(
                  (
                    option,
                  ) => (
                    <option
                      key={
                        option
                      }
                      value={
                        option
                      }
                    >
                      {
                        decisionLabels[
                          option
                        ]
                      }
                    </option>
                  ),
                )}
              </Select>
            </label>

            <label className="grid gap-2 font-semibold">
              Priority

              <Select
                value={priority}
                disabled={mutation}
                onChange={(
                  event,
                ) =>
                  setPriority(
                    event
                      .currentTarget
                      .value as
                      AdminComplaint["priority"],
                  )
                }
              >
                <option value="low">
                  Low
                </option>
                <option value="normal">
                  Normal
                </option>
                <option value="high">
                  High
                </option>
                <option value="urgent">
                  Urgent
                </option>
              </Select>
            </label>

            <label className="grid gap-2 font-semibold">
              Response for the affected user

              <span className="text-sm font-normal text-muted-foreground">
                This message may be shown to the complaint owner or provider. Do not include confidential investigation details.
              </span>

              <Textarea
                value={
                  publicResponse
                }
                disabled={mutation}
                maxLength={2000}
                placeholder={
                  publicResponseRequired
                    ? "Explain the decision clearly and respectfully."
                    : "Optional message explaining that the complaint is under review."
                }
                onChange={(
                  event,
                ) =>
                  setPublicResponse(
                    event
                      .currentTarget
                      .value,
                  )
                }
              />

              <span className="text-right text-xs text-muted-foreground">
                {
                  publicResponse.length
                }
                /2000
                {publicResponseRequired
                  ? " · Minimum 10"
                  : " · Optional"}
              </span>
            </label>

            <label className="grid gap-2 font-semibold">
              Reason for changes

              <span className="text-sm font-normal text-muted-foreground">
                Saved with the activity log and not shown to the customer.
              </span>

              <Textarea
                value={
                  internalReason
                }
                disabled={mutation}
                maxLength={2000}
                placeholder="Record the evidence, policy, request, or operational reason supporting this decision."
                onChange={(
                  event,
                ) =>
                  setInternalReason(
                    event
                      .currentTarget
                      .value,
                  )
                }
              />

              <span className="text-right text-xs text-muted-foreground">
                {
                  internalReason.length
                }
                /2000 · Minimum 10
              </span>
            </label>
          </div>
        </ConfirmationDialog>
      ) : null}
    </div>
  );
}

function ComplaintDetails({
  complaint,
}: {
  complaint: AdminComplaint;
}) {
  return (
    <div className="grid gap-6">
      <section className="grid gap-3">
        <div className="flex flex-wrap gap-2">
          <ComplaintStatusBadge
            status={
              complaint.status
            }
          />

          <ComplaintPriorityBadge
            priority={
              complaint.priority
            }
          />
        </div>

        <h3 className="text-lg font-bold">
          {categoryLabel(
            complaint.category,
          )}
        </h3>

        <p className="whitespace-pre-wrap text-muted-foreground">
          {complaint.description}
        </p>
      </section>

      <DetailSection
        title="Complainant"
        rows={[
          [
            "Name",
            complaint.complainantName,
          ],
          [
            "Email",
            complaint.complainantEmail ||
              "Unavailable",
          ],
          [
            "Role",
            complaint.complainantRole ||
              "Unavailable",
          ],
        ]}
      />


      {complaint.bookingId || complaint.bookingCode || complaint.providerRequestId ? (
        <DetailSection
          title="Related booking"
          rows={[
            ...(complaint.bookingCode
              ? ([["Booking code", complaint.bookingCode]] as const)
              : []),
            [
              "Report scope",
              complaint.providerRequestId
                ? "Provider request"
                : "Event-level report",
            ],
          ]}
        />
      ) : null}

      {complaint.providerId ? (
        <DetailSection
          title="Related provider"
          rows={[
            [
              "Provider",
              complaint.providerName ||
                "Unnamed provider",
            ],
          ]}
        />
      ) : null}

      <DetailSection
        title="Case information"
        rows={[
          [
            "Submitted",
            formatDate(
              complaint.createdAt,
            ),
          ],
          [
            "Last updated",
            formatDate(
              complaint.updatedAt,
            ),
          ],
          [
            "Resolved",
            formatDate(
              complaint.resolvedAt,
            ),
          ],
        ]}
      />

      {complaint.resolution ? (
        <section className="rounded-xl border border-border bg-muted/30 p-4">
          <h3 className="font-bold">
            Resolution
          </h3>

          <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
            {
              complaint.resolution
            }
          </p>
        </section>
      ) : null}

      <section>
        <h3 className="font-bold">
          Evidence
        </h3>

        {complaint.evidenceUrls
          .length > 0 ? (
          <ul className="mt-3 grid gap-2">
            {complaint.evidenceUrls.map(
              (
                evidenceUrl,
                index,
              ) => {
                const safeHref = safeEvidenceHref(evidenceUrl);
                return (
                  <li
                    key={`${evidenceUrl}-${index}`}
                    className="rounded-lg border border-border p-3 text-sm"
                  >
                    {safeHref ? (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-full items-center justify-between gap-2 font-semibold text-primary underline underline-offset-4 hover:text-primary/80"
                      >
                        <span>Open evidence item {index + 1}</span>
                        <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-muted-foreground">
                        Evidence item {index + 1} (link unavailable)
                      </span>
                    )}
                  </li>
                );
              },
            )}
          </ul>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            No evidence files were attached.
          </p>
        )}
      </section>
    </div>
  );
}

function DetailSection({
  title,
  rows,
}: {
  title: string;
  rows: readonly (
    readonly [
      string,
      string,
    ]
  )[];
}) {
  return (
    <section>
      <h3 className="font-bold">
        {title}
      </h3>

      <DetailFieldList layout="rows" className="mt-3">
        {rows.map(([label, value]) => (
          <DetailFieldItem
            key={label}
            variant="row"
            label={label}
            value={value}
          />
        ))}
      </DetailFieldList>
    </section>
  );
}

function ComplaintMobileCard({
  complaint,
  onView,
}: {
  complaint: AdminComplaint;
  onView: () => void;
}) {
  return (
    <article className="grid gap-4 rounded-card border border-border bg-card p-4 shadow-card">
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <ComplaintStatusBadge
            status={
              complaint.status
            }
          />

          <ComplaintPriorityBadge
            priority={
              complaint.priority
            }
          />
        </div>

        <h3 className="font-bold">
          {categoryLabel(
            complaint.category,
          )}
        </h3>

        <p className="line-clamp-3 text-sm text-muted-foreground">
          {complaint.description}
        </p>
      </div>

      <div className="text-sm">
        <p className="font-semibold">
          {complaint.complainantName}
        </p>

        <p className="text-muted-foreground">
          {formatDate(
            complaint.createdAt,
          )}
        </p>
      </div>

      <Button
        type="button"
        variant="secondary"
        onClick={onView}
        aria-label={`View complaint from ${complaint.complainantName}`}
      >
        <Eye aria-hidden="true" />
        View complaint
      </Button>
    </article>
  );
}

function ComplaintStatusBadge({
  status,
}: {
  status: AdminComplaint["status"];
}) {
  return (
    <Badge
      className={cn(
        "capitalize",
        status === "resolved" &&
          "bg-success-subtle text-success",
        status === "closed" &&
          "bg-muted text-muted-foreground",
        status === "dismissed" &&
          "bg-destructive-subtle text-destructive",
        status === "escalated" &&
          "bg-warning-subtle text-warning",
      )}
    >
      {status.replaceAll(
        "_",
        " ",
      )}
    </Badge>
  );
}

function ComplaintPriorityBadge({
  priority,
}: {
  priority:
    AdminComplaint["priority"];
}) {
  return (
    <Badge
      className={cn(
        "capitalize",
        priority === "urgent" &&
          "bg-destructive-subtle text-destructive",
        priority === "high" &&
          "bg-warning-subtle text-warning",
        priority === "low" &&
          "bg-muted text-muted-foreground",
      )}
    >
      {priority}
    </Badge>
  );
}

function availableDecisions(
  status: AdminComplaint["status"],
): AdminComplaintDecision[] {
  switch (status) {
    case "submitted":
      return [
        "start_review",
        "escalate",
        "dismiss",
      ];

    case "under_review":
      return [
        "request_customer_response",
        "request_provider_response",
        "resolve",
        "escalate",
        "dismiss",
      ];

    case "awaiting_customer":
    case "awaiting_provider":
      return [
        "start_review",
        "resolve",
        "escalate",
        "dismiss",
      ];

    case "escalated":
      return [
        "start_review",
        "request_customer_response",
        "request_provider_response",
        "resolve",
        "dismiss",
      ];

    case "resolved":
    case "dismissed":
      return [
        "close",
        "reopen",
      ];

    case "closed":
      return [
        "reopen",
      ];
  }
}

function complaintFilterLabels(
  filters: AdminComplaintFilters,
) {
  const labels: string[] = [];

  if (filters.search) {
    labels.push(
      `Search: ${filters.search}`,
    );
  }

  if (
    filters.status !== "all"
  ) {
    labels.push(
      `Status: ${filters.status.replaceAll(
        "_",
        " ",
      )}`,
    );
  }

  if (
    filters.priority !== "all"
  ) {
    labels.push(
      `Priority: ${filters.priority}`,
    );
  }

  return labels;
}

function categoryLabel(
  value: string,
) {
  return value
    .replaceAll("_", " ")
    .replace(
      /\b\w/gu,
      (character) =>
        character.toUpperCase(),
    );
}

function formatDate(
  value: string | null,
) {
  if (!value) {
    return "Not available";
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime(),
    )
  ) {
    return "Not available";
  }

  return new Intl.DateTimeFormat(
    "en-PH",
    {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone:
        "Asia/Manila",
    },
  ).format(date);
}

function safeEvidenceHref(
  value: string,
): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" ||
      parsed.protocol === "http:"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function errorMessage(
  error: unknown,
) {
  return error instanceof Error &&
    error.message.trim()
    ? error.message
    : "The complaint operation could not be completed.";
}

export {
  ComplaintManagementClient,
  type ComplaintManagementClientProps,
};
