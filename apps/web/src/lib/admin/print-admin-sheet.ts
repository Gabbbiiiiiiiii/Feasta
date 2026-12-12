import {buildFeastaPrintLogoSvg} from "@/lib/print/feasta-print-logo";

export type PrintableAdminKeyValue = {
  label: string;
  value: string;
  code?: boolean;
  numeric?: boolean;
};

export type PrintableAdminStatusTag = {
  label: string;
  tone?: "default" | "success" | "warning" | "danger" | "neutral";
};

export type PrintableAdminMetric = {
  label: string;
  value: string;
  sublabel?: string;
  tone?: "default" | "primary" | "success" | "warning" | "danger";
};

export type PrintableAdminAmountLine = {
  label: string;
  amount: string;
  highlight?: boolean;
  dividerAbove?: boolean;
};

export type PrintableAdminTableColumn = {
  key: string;
  header: string;
  align?: "left" | "right";
  code?: boolean;
  nowrap?: boolean;
};

export type PrintableAdminSection =
  | {
      type: "two-col";
      left: {
        title: string;
        rows: PrintableAdminKeyValue[];
      };
      right: {
        title: string;
        rows: PrintableAdminKeyValue[];
      };
    }
  | {
      type: "key-value";
      title: string;
      rows: PrintableAdminKeyValue[];
      columns?: 1 | 2;
    }
  | {
      type: "summary-lines";
      title: string;
      lines: PrintableAdminAmountLine[];
      notes?: string[];
      footnote?: string;
    }
  | {
      type: "table";
      title: string;
      columns: PrintableAdminTableColumn[];
      rows: Record<string, string>[];
      emptyMessage?: string;
    }
  | {
      type: "note";
      title: string;
      body: string;
      meta?: string;
    };

export type PrintableAdminSheet = {
  documentTitle: string;
  recordTitle?: string;
  fileTitle: string;
  reference?: string;
  statuses?: PrintableAdminStatusTag[];
  metaLines?: string[];
  generatedAt?: string;
  metrics?: PrintableAdminMetric[];
  sections: PrintableAdminSection[];
  footerText?: string;
  orientation?: "portrait" | "landscape";
};

const PRINT_FRAME_ATTR = "data-feasta-print-frame";

export function escapeAdminPrintHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatGeneratedTimestamp(value?: string): string {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) {
    return value ?? "";
  }
  return new Intl.DateTimeFormat("en-PH", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Manila",
  }).format(date);
}

function renderKeyValueRows(rows: PrintableAdminKeyValue[]): string {
  const validRows = rows.filter((row) => row.value.trim() !== "");
  if (validRows.length === 0) {
    return `<tr><td colspan="2" class="muted">No details recorded.</td></tr>`;
  }

  return validRows
    .map((row) => {
      const valueClasses = [
        row.code ? "mono" : "",
        row.numeric ? "tabular" : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `
        <tr>
          <th>${escapeAdminPrintHtml(row.label)}</th>
          <td${valueClasses ? ` class="${valueClasses}"` : ""}>${escapeAdminPrintHtml(row.value)}</td>
        </tr>`;
    })
    .join("");
}

function renderTwoColKeyValueGrid(rows: PrintableAdminKeyValue[]): string {
  const validRows = rows.filter((row) => row.value.trim() !== "");
  if (validRows.length === 0) {
    return `<p class="muted">No details recorded.</p>`;
  }

  return `<div class="kv-grid">
    ${validRows
      .map((row) => {
        const valueClasses = [
          "kv-grid-value",
          row.code ? "mono" : "",
          row.numeric ? "tabular" : "",
        ]
          .filter(Boolean)
          .join(" ");

        return `<div class="kv-grid-item">
          <div class="kv-grid-label">${escapeAdminPrintHtml(row.label)}</div>
          <div class="${valueClasses}">${escapeAdminPrintHtml(row.value)}</div>
        </div>`;
      })
      .join("")}
  </div>`;
}

function renderMetricsStrip(metrics: PrintableAdminMetric[]): string {
  if (metrics.length === 0) return "";
  return `<section class="summary-grid" style="grid-template-columns: repeat(${Math.min(4, Math.max(1, metrics.length))}, minmax(0, 1fr));">
    ${metrics
      .map((metric) => {
        const toneClass = metric.tone ? ` tone-${metric.tone}` : "";
        return `<div class="summary-item">
          <div class="summary-label">${escapeAdminPrintHtml(metric.label)}</div>
          <div class="summary-value${toneClass}">${escapeAdminPrintHtml(metric.value)}</div>
          ${metric.sublabel ? `<div class="summary-sublabel">${escapeAdminPrintHtml(metric.sublabel)}</div>` : ""}
        </div>`;
      })
      .join("")}
  </section>`;
}

function renderSection(section: PrintableAdminSection): string {
  switch (section.type) {
    case "two-col":
      return `
        <div class="two-col">
          <div class="col">
            <div class="section-title">${escapeAdminPrintHtml(section.left.title)}</div>
            <table class="kv-table">
              <tbody>${renderKeyValueRows(section.left.rows)}</tbody>
            </table>
          </div>
          <div class="col">
            <div class="section-title">${escapeAdminPrintHtml(section.right.title)}</div>
            <table class="kv-table">
              <tbody>${renderKeyValueRows(section.right.rows)}</tbody>
            </table>
          </div>
        </div>`;

    case "key-value":
      return `
        <section class="section section--keep">
          <div class="section-title">${escapeAdminPrintHtml(section.title)}</div>
          ${
            section.columns === 2
              ? renderTwoColKeyValueGrid(section.rows)
              : `<table class="kv-table">
                  <tbody>${renderKeyValueRows(section.rows)}</tbody>
                </table>`
          }
        </section>`;

    case "summary-lines": {
      const rowsHtml = section.lines
        .map((line) => {
          const classes = [
            line.highlight ? "highlight-row" : "",
            line.dividerAbove ? "divider-above" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return `<tr${classes ? ` class="${classes}"` : ""}>
            <td>${escapeAdminPrintHtml(line.label)}</td>
            <td class="num">${escapeAdminPrintHtml(line.amount)}</td>
          </tr>`;
        })
        .join("");

      const notesHtml =
        section.notes && section.notes.length > 0
          ? `<div class="summary-notes">
              ${section.notes.map((line) => `<p>${escapeAdminPrintHtml(line)}</p>`).join("")}
            </div>`
          : "";

      const footnoteHtml = section.footnote
        ? `<div class="footnote">${escapeAdminPrintHtml(section.footnote)}</div>`
        : "";

      return `
        <section class="section section--keep">
          <div class="section-title">${escapeAdminPrintHtml(section.title)}</div>
          <table class="summary-table">
            <tbody>${rowsHtml}</tbody>
          </table>
          ${notesHtml}
          ${footnoteHtml}
        </section>`;
    }

    case "table": {
      const headerHtml = section.columns
        .map(
          (column) =>
            `<th scope="col" class="${column.align === "right" ? "num" : ""}">${escapeAdminPrintHtml(column.header)}</th>`,
        )
        .join("");

      const bodyHtml =
        section.rows.length === 0
          ? `<tr><td colspan="${section.columns.length}" class="empty">${escapeAdminPrintHtml(section.emptyMessage ?? "No records found.")}</td></tr>`
          : section.rows
              .map((row) => {
                const cells = section.columns
                  .map((column) => {
                    const classes = [
                      column.align === "right" ? "num" : "",
                      column.code ? "mono" : "",
                      column.nowrap ? "nowrap" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");

                    return `<td${classes ? ` class="${classes}"` : ""}>${escapeAdminPrintHtml(row[column.key] || "—")}</td>`;
                  })
                  .join("");
                return `<tr>${cells}</tr>`;
              })
              .join("");

      return `
        <section class="section">
          <div class="section-title">${escapeAdminPrintHtml(section.title)}</div>
          <table class="line-table">
            <thead><tr>${headerHtml}</tr></thead>
            <tbody>${bodyHtml}</tbody>
          </table>
        </section>`;
    }

    case "note": {
      if (!section.body.trim()) return "";
      return `
        <section class="section section--keep">
          <div class="section-title">${escapeAdminPrintHtml(section.title)}</div>
          ${section.meta ? `<div class="note-meta">${escapeAdminPrintHtml(section.meta)}</div>` : ""}
          <div class="note-box pre-wrap">${escapeAdminPrintHtml(section.body)}</div>
        </section>`;
    }
  }
}

export function buildPrintableAdminSheetHtml(
  sheet: PrintableAdminSheet,
): string {
  const generatedLabel = formatGeneratedTimestamp(sheet.generatedAt);
  const orientation = sheet.orientation ?? "portrait";
  const statusesHtml =
    sheet.statuses && sheet.statuses.length > 0
      ? `<div class="status-row">${sheet.statuses
          .map(
            (status) =>
              `<span class="status-tag status-tag--${status.tone ?? "default"}">${escapeAdminPrintHtml(status.label)}</span>`,
          )
          .join("")}</div>`
      : "";

  const metaLinesHtml = (sheet.metaLines ?? [])
    .filter((line) => line.trim() !== "")
    .map((line) => `<div>${escapeAdminPrintHtml(line)}</div>`)
    .join("");

  const sectionsHtml = sheet.sections.map(renderSection).join("\n");
  const footerText =
    sheet.footerText ?? "FEASTA Administration Record — Confidential";

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeAdminPrintHtml(sheet.fileTitle)}</title>
  <style>
    @page {
      size: A4 ${orientation};
      margin: 0;
    }

    * {
      box-sizing: border-box;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #123b30;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
      font-size: 9.2pt;
      line-height: 1.42;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }

    .sheet {
      width: 100%;
      padding: 13mm 15mm 14mm;
    }

    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 10px;
      border-bottom: 2px solid #093b26;
      margin-bottom: 12px;
    }

    .brand-block {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      min-width: 0;
    }

    .brand-bar {
      width: 5px;
      align-self: stretch;
      min-height: 44px;
      background: #093b26;
      border-radius: 2px;
      flex-shrink: 0;
    }

    .brand-logo {
      line-height: 0;
      margin-bottom: 3px;
    }

    .brand-logo-svg {
      display: block;
      height: 28px;
      width: auto;
    }

    .doc-subtitle {
      font-size: 8pt;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #4b5563;
      margin-top: 3px;
    }

    .record-title {
      font-size: 13.5pt;
      font-weight: 800;
      color: #044234;
      margin-top: 3px;
      line-height: 1.2;
      word-break: break-word;
    }

    .doc-meta {
      text-align: right;
      font-size: 8.3pt;
      line-height: 1.5;
      color: #374151;
      flex-shrink: 0;
      max-width: 45%;
    }

    .doc-meta strong {
      color: #093b26;
    }

    .status-row {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 4px;
      margin: 2px 0;
    }

    .status-tag {
      display: inline-block;
      padding: 1px 7px;
      border: 1px solid #093b26;
      border-radius: 3px;
      font-size: 7.8pt;
      font-weight: 700;
      color: #093b26;
      background: #e8f1ee;
      white-space: nowrap;
    }

    .status-tag--success {
      border-color: #0f766e;
      color: #065f46;
      background: #ecfdf5;
    }

    .status-tag--warning {
      border-color: #b45309;
      color: #92400e;
      background: #fffbeb;
    }

    .status-tag--danger {
      border-color: #b91c1c;
      color: #991b1b;
      background: #fef2f2;
    }

    .status-tag--neutral {
      border-color: #9ca3af;
      color: #374151;
      background: #f3f4f6;
    }

    .summary-grid {
      display: grid;
      border: 1px solid #cfd6d4;
      background: #f6faf8;
      margin-bottom: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .summary-item {
      padding: 8px 10px;
      border-right: 1px solid #cfd6d4;
    }

    .summary-item:last-child {
      border-right: none;
    }

    .summary-label {
      font-size: 7.3pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #5b6b66;
    }

    .summary-value {
      font-size: 11.5pt;
      font-weight: 800;
      color: #044234;
      margin-top: 2px;
      font-variant-numeric: tabular-nums;
      word-break: break-word;
    }

    .summary-value.tone-success {
      color: #065f46;
    }

    .summary-value.tone-warning {
      color: #92400e;
    }

    .summary-value.tone-danger {
      color: #991b1b;
    }

    .summary-sublabel {
      font-size: 7.5pt;
      color: #5b6b66;
      margin-top: 1px;
    }

    .two-col {
      display: grid;
      grid-template-columns: 1.15fr 1fr;
      border: 1px solid #cfd6d4;
      margin-bottom: 11px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .two-col > .col {
      padding: 9px 11px;
      min-width: 0;
    }

    .two-col > .col + .col {
      border-left: 1px solid #cfd6d4;
    }

    .section {
      border: 1px solid #cfd6d4;
      padding: 9px 11px;
      margin-bottom: 11px;
    }

    .section--keep {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .section-title {
      font-size: 7.5pt;
      font-weight: 800;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #093b26;
      padding-bottom: 5px;
      margin-bottom: 7px;
      border-bottom: 1px solid #e5e9e8;
      break-after: avoid;
      page-break-after: avoid;
    }

    .kv-table {
      width: 100%;
      border-collapse: collapse;
    }

    .kv-table th,
    .kv-table td {
      padding: 3px 0;
      vertical-align: top;
      text-align: left;
      font-size: 8.8pt;
      border-bottom: 1px solid #f0f3f2;
    }

    .kv-table tr:last-child th,
    .kv-table tr:last-child td {
      border-bottom: none;
    }

    .kv-table th {
      width: 122px;
      font-weight: 600;
      color: #4b5563;
      padding-right: 10px;
    }

    .kv-table td {
      font-weight: 600;
      color: #123b30;
      word-break: break-word;
    }

    .kv-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 18px;
    }

    .kv-grid-item {
      padding-bottom: 6px;
      border-bottom: 1px solid #f0f3f2;
      break-inside: avoid;
    }

    .kv-grid-label {
      font-size: 7.3pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #5b6b66;
    }

    .kv-grid-value {
      font-size: 9pt;
      font-weight: 600;
      color: #123b30;
      margin-top: 2px;
      word-break: break-word;
    }

    .line-table,
    .summary-table {
      width: 100%;
      border-collapse: collapse;
    }

    .line-table thead {
      display: table-header-group;
    }

    .line-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .line-table th {
      background: #edf7f4;
      color: #044234;
      text-align: left;
      font-size: 7.8pt;
      font-weight: 700;
      border: 1px solid #d5dedb;
      padding: 5px 7px;
      white-space: nowrap;
    }

    .line-table td {
      padding: 5px 7px;
      border: 1px solid #e2e8e6;
      vertical-align: top;
      font-size: 8.4pt;
      word-break: break-word;
    }

    .line-table tbody tr:nth-child(even) {
      background: #fafcfb;
    }

    .summary-table td {
      padding: 4px 0;
      font-size: 9pt;
    }

    .summary-table tr.divider-above td {
      padding-top: 7px;
      border-top: 1px solid #d9dedc;
    }

    .summary-table tr.highlight-row td {
      background: #e8f1ee;
      color: #093b26;
      font-weight: 800;
      font-size: 10pt;
      padding: 6px 8px;
      border-top: 1px solid #093b26;
      border-bottom: 1px solid #093b26;
    }

    .num {
      text-align: right;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
      font-weight: 600;
    }

    .tabular {
      font-variant-numeric: tabular-nums;
    }

    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 8pt;
      word-break: break-all;
    }

    .nowrap {
      white-space: nowrap;
    }

    .empty {
      text-align: center;
      color: #5b6b66;
      padding: 12px;
    }

    .note-meta {
      font-size: 8pt;
      font-weight: 600;
      color: #4b5563;
      margin-bottom: 5px;
    }

    .note-box {
      background: #f7f8f8;
      border-left: 3px solid #093b26;
      padding: 7px 10px;
      font-size: 8.8pt;
      color: #1f2937;
    }

    .summary-notes {
      margin-top: 7px;
      padding-top: 6px;
      border-top: 1px solid #e5e9e8;
      font-size: 8.2pt;
      color: #374151;
    }

    .summary-notes p {
      margin: 0 0 3px;
    }

    .summary-notes p:last-child {
      margin-bottom: 0;
    }

    .muted {
      color: #5b6b66;
      font-size: 8.3pt;
    }

    .footnote {
      margin-top: 6px;
      font-size: 7.8pt;
      color: #6b7280;
    }

    .pre-wrap {
      white-space: pre-wrap;
      word-break: break-word;
    }

    .doc-footer {
      margin-top: 12px;
      padding-top: 7px;
      border-top: 1px solid #cfd6d4;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      font-size: 7.8pt;
      color: #6b7280;
    }
  </style>
</head>
<body>
  <main class="sheet">
    <header class="doc-header">
      <div class="brand-block">
        <div class="brand-bar" aria-hidden="true"></div>
        <div>
          <div class="brand-logo">${buildFeastaPrintLogoSvg({height: 28, className: "brand-logo-svg", idPrefix: "admin-sheet-logo"})}</div>
          <div class="doc-subtitle">${escapeAdminPrintHtml(sheet.documentTitle)}</div>
          ${sheet.recordTitle ? `<div class="record-title">${escapeAdminPrintHtml(sheet.recordTitle)}</div>` : ""}
        </div>
      </div>
      <div class="doc-meta">
        ${sheet.reference ? `<div>Ref: <strong class="mono">${escapeAdminPrintHtml(sheet.reference)}</strong></div>` : ""}
        ${statusesHtml}
        ${metaLinesHtml}
        <div>Generated: ${escapeAdminPrintHtml(generatedLabel)}</div>
      </div>
    </header>

    ${sheet.metrics && sheet.metrics.length > 0 ? renderMetricsStrip(sheet.metrics) : ""}
    ${sectionsHtml}

    <footer class="doc-footer">
      <span>${escapeAdminPrintHtml(footerText)}</span>
      <span>Printed from FEASTA Admin Portal · Asia/Manila</span>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * Prints a standalone A4 admin record sheet inside an isolated hidden iframe so
 * neither the FEASTA web chrome nor browser URL headers leak onto paper.
 */
export function printAdminSheet(sheet: PrintableAdminSheet): void {
  if (typeof document === "undefined") return;

  for (const existing of document.querySelectorAll(
    `iframe[${PRINT_FRAME_ATTR}]`,
  )) {
    existing.remove();
  }

  const iframe = document.createElement("iframe");
  iframe.setAttribute(PRINT_FRAME_ATTR, "true");
  iframe.setAttribute("aria-hidden", "true");
  iframe.tabIndex = -1;
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";

  document.body.appendChild(iframe);

  const frameWindow = iframe.contentWindow;
  const frameDoc = frameWindow?.document;
  if (!frameWindow || !frameDoc) {
    iframe.remove();
    return;
  }

  const html = buildPrintableAdminSheetHtml(sheet);
  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const cleanup = () => {
    iframe.remove();
  };

  frameWindow.addEventListener("afterprint", cleanup, {once: true});
  frameWindow.focus();
  frameWindow.print();
  // Fallback cleanup if the browser does not fire afterprint.
  window.setTimeout(() => {
    if (iframe.parentNode) {
      iframe.remove();
    }
  }, 60_000);
}
