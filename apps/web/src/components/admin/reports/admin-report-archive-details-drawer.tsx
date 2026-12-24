"use client";

import {Lock, Printer, Trash2} from "lucide-react";
import {useMemo, useState} from "react";

import {AdminReportExportMenu} from "@/components/admin/reports/admin-report-export-menu";
import {CursorPagination} from "@/components/data/cursor-pagination";
import {DataTable, type DataTableColumn} from "@/components/data/data-table";
import {DetailDrawer} from "@/components/data/detail-drawer";
import {
  DetailFieldItem,
  DetailFieldList,
} from "@/components/data/detail-field-list";
import {TableLoadingSkeleton} from "@/components/feedback/application-states";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {
  SensitiveAmountsToggleButton,
  maskSensitiveAmount,
} from "@/components/ui/sensitive-amount";
import {
  archiveExportMetadataFromItem,
  type AdminReportArchiveDetail,
  type AdminReportArchiveListItem,
} from "@/lib/admin/reports/admin-report-archive-types";
import {
  buildPrintableReportSpec,
  shortenAdminReportReference,
  type ProviderSubscriptionReportRow,
  type ServiceFeeReportRow,
  type TotalRevenueReportRow,
} from "@/lib/admin/reports/admin-report-modules-types";
import {computeTotalPages, formatPageLabel} from "@/lib/pagination";

const DRAWER_PAGE_SIZE = 10;

type AdminReportArchiveDetailsDrawerProps = {
  archive: AdminReportArchiveListItem | null;
  detail: AdminReportArchiveDetail | null;
  open: boolean;
  loading: boolean;
  error?: string | null;
  exportingLabel?: string | null;
  amountsVisible: boolean;
  onToggleAmountsVisible: () => void;
  onOpenChange: (open: boolean) => void;
  onRetry: () => void;
  onExportExcel: (detail: AdminReportArchiveDetail) => void;
  onExportCsv: (detail: AdminReportArchiveDetail) => void;
  onExportPdf: (detail: AdminReportArchiveDetail) => void;
  onPrint: (detail: AdminReportArchiveDetail) => void;
  onRequestDelete: (archive: AdminReportArchiveListItem) => void;
};

function maskAmount(value: string, visible: boolean): string {
  if (visible) return value;
  const trimmed = value.trim();
  if (trimmed.startsWith("₱") || trimmed.startsWith("-₱")) {
    return maskSensitiveAmount("₱");
  }
  return value;
}

export function AdminReportArchiveDetailsDrawer({
  archive,
  detail,
  open,
  loading,
  error,
  exportingLabel = null,
  amountsVisible,
  onToggleAmountsVisible,
  onOpenChange,
  onRetry,
  onExportExcel,
  onExportCsv,
  onExportPdf,
  onPrint,
  onRequestDelete,
}: AdminReportArchiveDetailsDrawerProps) {
  const [pageIndex, setPageIndex] = useState(0);
  const activeArchive = detail?.archive ?? archive;

  const summaryItems = useMemo(() => {
    if (!detail) return [];
    const meta = archiveExportMetadataFromItem(detail.archive);
    return buildPrintableReportSpec(detail.payload, meta).summary;
  }, [detail]);

  if (!activeArchive) return null;

  const totalRows = detail?.payload.rows.length ?? 0;
  const totalPages = computeTotalPages(totalRows, DRAWER_PAGE_SIZE) ?? 1;
  const safePageIndex = Math.min(pageIndex, Math.max(0, totalPages - 1));
  const start = safePageIndex * DRAWER_PAGE_SIZE;

  const headerMeta = (
    <div className="flex flex-wrap items-center gap-2">
      <Badge
        tone={activeArchive.canDelete ? "warning" : "neutral"}
        shape="rounded"
        size="compact"
      >
        {activeArchive.retentionStatusLabel}
      </Badge>
      <SensitiveAmountsToggleButton
        visible={amountsVisible}
        onToggle={onToggleAmountsVisible}
      />
    </div>
  );

  const footer = (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <AdminReportExportMenu
          portal={false}
          align="start"
          side="top"
          disabled={!detail || loading}
          exportingLabel={exportingLabel}
          onExportExcel={() => {
            if (detail) onExportExcel(detail);
          }}
          onExportCsv={() => {
            if (detail) onExportCsv(detail);
          }}
          onExportPdf={() => {
            if (detail) onExportPdf(detail);
          }}
        />
        <Button
          type="button"
          variant="secondary"
          size="compact"
          disabled={!detail || loading}
          onClick={() => {
            if (detail) onPrint(detail);
          }}
        >
          <Printer aria-hidden="true" className="size-4" />
          Print
        </Button>
      </div>

      {activeArchive.canDelete ? (
        <Button
          type="button"
          variant="destructive"
          size="compact"
          disabled={loading}
          onClick={() => onRequestDelete(activeArchive)}
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Delete archive
        </Button>
      ) : (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Lock aria-hidden="true" className="size-3.5" />
          Locked until {activeArchive.retainUntilLabel}
        </span>
      )}
    </div>
  );

  return (
    <DetailDrawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) setPageIndex(0);
        onOpenChange(nextOpen);
      }}
      title={activeArchive.title}
      description={`${activeArchive.moduleLabel} · ${activeArchive.periodLabel}`}
      backLabel="Back to Archives"
      allowFullView
      headerMeta={headerMeta}
      footer={footer}
    >
      <div className="grid gap-5">
        <section
          aria-label="Archive metadata"
          className="rounded-xl border border-border bg-secondary/25 p-4"
        >
          <DetailFieldList>
            <DetailFieldItem label="Report type">
              {activeArchive.moduleLabel}
            </DetailFieldItem>
            <DetailFieldItem label="Reporting period">
              {activeArchive.periodLabel}
            </DetailFieldItem>
            <DetailFieldItem label="Filters">
              {activeArchive.filterSummary}
            </DetailFieldItem>
            <DetailFieldItem label="Archived on (Asia/Manila)">
              {activeArchive.archivedAtLabel}
            </DetailFieldItem>
            <DetailFieldItem label="Archived by">
              {activeArchive.archivedByEmail}
            </DetailFieldItem>
            <DetailFieldItem label="Retain until (Eligible for deletion)">
              <span className="font-semibold text-foreground">
                {activeArchive.retainUntilLabel}
              </span>
              {!activeArchive.canDelete && activeArchive.daysUntilEligible > 0 ? (
                <span className="ml-1.5 text-xs text-muted-foreground">
                  ({activeArchive.daysUntilEligible}{" "}
                  {activeArchive.daysUntilEligible === 1 ? "day" : "days"}{" "}
                  remaining)
                </span>
              ) : null}
            </DetailFieldItem>
            {activeArchive.notes ? (
              <DetailFieldItem label="Notes">
                {activeArchive.notes}
              </DetailFieldItem>
            ) : null}
          </DetailFieldList>
        </section>

        {error ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive-subtle px-4 py-3 text-sm text-destructive"
          >
            <span className="font-semibold">{error}</span>
            <Button
              type="button"
              size="compact"
              variant="secondary"
              onClick={onRetry}
            >
              Try again
            </Button>
          </div>
        ) : loading || !detail ? (
          <TableLoadingSkeleton caption="Loading archived snapshot records" />
        ) : (
          <>
            <dl
              aria-label="Archived report summary"
              className="grid gap-3 sm:grid-cols-2"
            >
              {summaryItems.map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl border border-border bg-card px-4 py-3"
                >
                  <dt className="text-xs font-semibold text-muted-foreground">
                    {item.label}
                  </dt>
                  <dd className="mt-1 truncate text-base font-black tabular-nums text-primary-strong">
                    {maskAmount(item.value, amountsVisible)}
                  </dd>
                </div>
              ))}
            </dl>

            <section aria-label="Frozen snapshot records" className="grid gap-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-foreground">
                  Frozen snapshot records (
                  {new Intl.NumberFormat("en-PH").format(totalRows)})
                </h3>
              </div>

              {detail.payload.module === "total_revenue" ? (
                <ArchiveTotalRevenuePreviewTable
                  rows={detail.payload.rows.slice(start, start + DRAWER_PAGE_SIZE)}
                  amountsVisible={amountsVisible}
                />
              ) : detail.payload.module === "service_fees" ? (
                <ArchiveServiceFeesPreviewTable
                  rows={detail.payload.rows.slice(start, start + DRAWER_PAGE_SIZE)}
                  amountsVisible={amountsVisible}
                />
              ) : (
                <ArchiveSubscriptionsPreviewTable
                  rows={detail.payload.rows.slice(start, start + DRAWER_PAGE_SIZE)}
                  amountsVisible={amountsVisible}
                />
              )}

              {totalPages > 1 ? (
                <CursorPagination
                  previousCursor={
                    safePageIndex > 0 ? String(safePageIndex - 1) : null
                  }
                  nextCursor={
                    safePageIndex + 1 < totalPages
                      ? String(safePageIndex + 1)
                      : null
                  }
                  loading={false}
                  pageLabel={formatPageLabel(safePageIndex + 1, totalPages)}
                  onPrevious={() => setPageIndex(Math.max(0, safePageIndex - 1))}
                  onNext={() =>
                    setPageIndex(Math.min(totalPages - 1, safePageIndex + 1))
                  }
                />
              ) : null}
            </section>
          </>
        )}
      </div>
    </DetailDrawer>
  );
}

function ArchiveTotalRevenuePreviewTable({
  rows,
  amountsVisible,
}: {
  rows: TotalRevenueReportRow[];
  amountsVisible: boolean;
}) {
  const columns: readonly DataTableColumn<TotalRevenueReportRow>[] = [
    {id: "date", header: "Date", cell: (row) => <span className="whitespace-nowrap text-xs">{row.dateLabel}</span>},
    {id: "source", header: "Source", cell: (row) => <span className="text-xs font-semibold">{row.sourceLabel}</span>},
    {id: "reference", header: "Reference", cell: (row) => <span className="font-mono text-xs">{shortenAdminReportReference(row.reference)}</span>},
    {id: "party", header: "Party", cell: (row) => <span className="text-xs">{row.partyLabel}</span>},
    {id: "net", header: "Net revenue", cell: (row) => <span className="whitespace-nowrap font-bold tabular-nums text-primary">{maskAmount(row.netRevenueFormatted, amountsVisible)}</span>},
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      caption="Archived total revenue records"
      emptyTitle="No records in this snapshot"
      emptyDescription="This archived period contained no revenue records."
    />
  );
}

function ArchiveServiceFeesPreviewTable({
  rows,
  amountsVisible,
}: {
  rows: ServiceFeeReportRow[];
  amountsVisible: boolean;
}) {
  const columns: readonly DataTableColumn<ServiceFeeReportRow>[] = [
    {id: "date", header: "Date", cell: (row) => <span className="whitespace-nowrap text-xs">{row.dateLabel}</span>},
    {id: "booking", header: "Booking", cell: (row) => <span className="whitespace-nowrap text-xs font-semibold">{row.bookingCode}</span>},
    {id: "provider", header: "Provider", cell: (row) => <span className="text-xs">{row.providerName}</span>},
    {id: "netFee", header: "Net fee", cell: (row) => <span className="whitespace-nowrap font-bold tabular-nums text-primary">{maskAmount(row.netFeeFormatted, amountsVisible)}</span>},
    {id: "status", header: "Status", cell: (row) => <span className="text-xs">{row.statusLabel}</span>},
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      caption="Archived service fee records"
      emptyTitle="No records in this snapshot"
      emptyDescription="This archived period contained no service fee records."
    />
  );
}

function ArchiveSubscriptionsPreviewTable({
  rows,
  amountsVisible,
}: {
  rows: ProviderSubscriptionReportRow[];
  amountsVisible: boolean;
}) {
  const columns: readonly DataTableColumn<ProviderSubscriptionReportRow>[] = [
    {id: "date", header: "Date", cell: (row) => <span className="whitespace-nowrap text-xs">{row.dateLabel}</span>},
    {id: "provider", header: "Provider", cell: (row) => <span className="text-xs font-semibold">{row.providerName}</span>},
    {id: "period", header: "Billing period", cell: (row) => <span className="whitespace-nowrap text-xs">{row.periodLabel}</span>},
    {id: "amount", header: "Amount", cell: (row) => <span className="whitespace-nowrap font-bold tabular-nums text-primary">{maskAmount(row.amountFormatted, amountsVisible)}</span>},
    {id: "status", header: "Status", cell: (row) => <span className="text-xs">{row.statusLabel}</span>},
  ];
  return (
    <DataTable
      columns={columns}
      rows={rows}
      getRowId={(row) => row.id}
      caption="Archived subscription payment records"
      emptyTitle="No records in this snapshot"
      emptyDescription="This archived period contained no subscription payment records."
    />
  );
}
