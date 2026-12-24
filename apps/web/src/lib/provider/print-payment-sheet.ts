import {buildFeastaPrintLogoSvg} from "@/lib/print/feasta-print-logo";

export type PrintableProviderPaymentSheet = {
  documentTitle: string;
  fileTitle: string;
  customerDisplayName: string;
  paymentStatusLabel: string;
  paymentStatusTone: "success" | "warning" | "danger" | "neutral";
  refundStatusLabel?: string | null;
  providerRequestStatusLabel: string;
  mainEventStatusLabel: string;
  customerPaidFormatted: string;
  providerNetFormatted?: string | null;
  currency: string;
  paymentPurpose: string;
  eventType: string;
  eventDate: string;
  eventTime: string;
  serviceSummary: string;
  activityRows: readonly {
    label: string;
    value: string;
  }[];
  recordedDate: string;
  footerText: string;
};

const PRINT_FRAME_ATTR = "data-feasta-print-frame";

export function escapePaymentPrintHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function toneClass(
  tone: PrintableProviderPaymentSheet["paymentStatusTone"],
): string {
  if (tone === "success") return "status-tag status-tag--success";
  if (tone === "warning") return "status-tag status-tag--warning";
  if (tone === "danger") return "status-tag status-tag--danger";
  return "status-tag status-tag--neutral";
}

export function buildPrintableProviderPaymentSheetHtml(
  sheet: PrintableProviderPaymentSheet,
): string {
  const statusTagClass = toneClass(sheet.paymentStatusTone);
  const refundPill = sheet.refundStatusLabel
    ? `<span class="status-tag status-tag--warning" style="margin-left:4px;">${escapePaymentPrintHtml(sheet.refundStatusLabel)}</span>`
    : "";

  const activityRowsHtml = sheet.activityRows
    .map(
      (row) => `
            <tr>
              <th>${escapePaymentPrintHtml(row.label)}</th>
              <td>${escapePaymentPrintHtml(row.value)}</td>
            </tr>`,
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapePaymentPrintHtml(sheet.fileTitle)}</title>
  <style>
    @page {
      size: A4 portrait;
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
      font-size: 9.5pt;
      line-height: 1.45;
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
      margin-bottom: 14px;
    }

    .brand-block {
      display: flex;
      align-items: flex-start;
      gap: 10px;
    }

    .brand-bar {
      width: 5px;
      align-self: stretch;
      min-height: 40px;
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
      font-size: 8.5pt;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #374151;
      margin-top: 3px;
    }

    .doc-meta {
      text-align: right;
      font-size: 8.5pt;
      line-height: 1.6;
    }

    .status-tag {
      display: inline-block;
      padding: 1.5px 8px;
      border-radius: 999px;
      font-size: 8pt;
      font-weight: 700;
    }

    .status-tag--success {
      border: 1px solid #166534;
      background: #ecfdf3;
      color: #166534;
    }

    .status-tag--warning {
      border: 1px solid #92400e;
      background: #fffbeb;
      color: #92400e;
    }

    .status-tag--danger {
      border: 1px solid #b91c1c;
      background: #fef2f2;
      color: #b91c1c;
    }

    .status-tag--neutral {
      border: 1px solid #9ca3af;
      background: #f3f4f4;
      color: #374151;
    }

    .summary-strip {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 12px;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .metric-card {
      border: 1px solid #cfd6d4;
      border-radius: 6px;
      padding: 10px 12px;
      background: #f7faf8;
    }

    .metric-card--primary {
      border-color: #b7d7ca;
      background: #eff7f4;
    }

    .metric-label {
      font-size: 7.5pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: #4b5563;
    }

    .metric-value {
      margin-top: 4px;
      font-size: 13pt;
      font-weight: 800;
      color: #093b26;
      font-variant-numeric: tabular-nums;
    }

    .section {
      border: 1px solid #cfd6d4;
      border-radius: 6px;
      padding: 11px 13px;
      margin-bottom: 12px;
      background: #ffffff;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .section-title {
      font-size: 7.5pt;
      font-weight: 800;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #093b26;
      padding-bottom: 6px;
      margin-bottom: 9px;
      border-bottom: 1px solid #e5e9e8;
    }

    .two-col {
      display: grid;
      grid-template-columns: 1fr 1fr;
      border: 1px solid #cfd6d4;
      border-radius: 6px;
      margin-bottom: 12px;
      overflow: hidden;
      break-inside: avoid;
      page-break-inside: avoid;
    }

    .two-col > .col {
      padding: 10px 12px;
    }

    .two-col > .col + .col {
      border-left: 1px solid #cfd6d4;
    }

    .kv-table {
      width: 100%;
      border-collapse: collapse;
    }

    .kv-table th,
    .kv-table td {
      padding: 4px 0;
      vertical-align: top;
      text-align: left;
      font-size: 8.8pt;
    }

    .kv-table th {
      width: 116px;
      font-weight: 600;
      color: #4b5563;
      padding-right: 8px;
      white-space: nowrap;
    }

    .kv-table td {
      font-weight: 600;
      color: #123b30;
      word-break: break-word;
    }

    .doc-footer {
      margin-top: 14px;
      padding-top: 8px;
      border-top: 1px solid #cfd6d4;
      display: flex;
      justify-content: space-between;
      align-items: center;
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
          <div class="brand-logo">${buildFeastaPrintLogoSvg({height: 28, className: "brand-logo-svg", idPrefix: "payment-sheet-logo"})}</div>
          <div class="doc-subtitle">${escapePaymentPrintHtml(sheet.documentTitle)}</div>
        </div>
      </div>
      <div class="doc-meta">
        <div>
          <span class="${statusTagClass}">${escapePaymentPrintHtml(sheet.paymentStatusLabel)}</span>${refundPill}
        </div>
        <div>Recorded: <strong>${escapePaymentPrintHtml(sheet.recordedDate)}</strong></div>
      </div>
    </header>

    <section class="summary-strip" aria-label="Payment amounts">
      <div class="metric-card">
        <div class="metric-label">Customer Paid</div>
        <div class="metric-value">${escapePaymentPrintHtml(sheet.customerPaidFormatted)}</div>
      </div>
      <div class="metric-card metric-card--primary">
        <div class="metric-label">Provider Net</div>
        <div class="metric-value">${escapePaymentPrintHtml(sheet.providerNetFormatted ?? sheet.customerPaidFormatted)}</div>
      </div>
      <div class="metric-card">
        <div class="metric-label">Payment Type</div>
        <div class="metric-value" style="font-size:10.5pt;">${escapePaymentPrintHtml(sheet.paymentPurpose)}</div>
      </div>
    </section>

    <div class="two-col">
      <div class="col">
        <div class="section-title">Customer &amp; Event Context</div>
        <table class="kv-table">
          <tbody>
            <tr>
              <th>Customer</th>
              <td>${escapePaymentPrintHtml(sheet.customerDisplayName)}</td>
            </tr>
            <tr>
              <th>Event</th>
              <td>${escapePaymentPrintHtml(sheet.eventType)}</td>
            </tr>
            <tr>
              <th>Event date</th>
              <td>${escapePaymentPrintHtml(sheet.eventDate)}</td>
            </tr>
            <tr>
              <th>Event time</th>
              <td>${escapePaymentPrintHtml(sheet.eventTime)}</td>
            </tr>
            <tr>
              <th>Service / package</th>
              <td>${escapePaymentPrintHtml(sheet.serviceSummary)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="col">
        <div class="section-title">Status &amp; Currency</div>
        <table class="kv-table">
          <tbody>
            <tr>
              <th>Payment</th>
              <td>${escapePaymentPrintHtml(sheet.paymentStatusLabel)}</td>
            </tr>
            ${
              sheet.refundStatusLabel
                ? `<tr>
              <th>Refund</th>
              <td>${escapePaymentPrintHtml(sheet.refundStatusLabel)}</td>
            </tr>`
                : ""
            }
            <tr>
              <th>Provider request</th>
              <td>${escapePaymentPrintHtml(sheet.providerRequestStatusLabel)}</td>
            </tr>
            <tr>
              <th>Main event</th>
              <td>${escapePaymentPrintHtml(sheet.mainEventStatusLabel)}</td>
            </tr>
            <tr>
              <th>Currency</th>
              <td>${escapePaymentPrintHtml(sheet.currency)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <section class="section">
      <div class="section-title">Activity Timeline</div>
      <table class="kv-table">
        <tbody>
          ${activityRowsHtml}
        </tbody>
      </table>
    </section>

    <footer class="doc-footer">
      <span>${escapePaymentPrintHtml(sheet.footerText)}</span>
      <span>Printed from FEASTA Provider Portal</span>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * Prints a standalone A4 Provider Payment Sheet inside an isolated hidden iframe
 * without leaking workspace chrome or internal payment/request identifiers.
 */
export function printProviderPaymentSheet(
  sheet: PrintableProviderPaymentSheet,
): void {
  if (typeof document === "undefined") return;

  for (const existing of document.querySelectorAll(`iframe[${PRINT_FRAME_ATTR}]`)) {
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

  const html = buildPrintableProviderPaymentSheetHtml(sheet);
  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  const cleanup = () => {
    iframe.remove();
  };

  frameWindow.addEventListener("afterprint", cleanup, {once: true});
  frameWindow.focus();
  frameWindow.print();
}
