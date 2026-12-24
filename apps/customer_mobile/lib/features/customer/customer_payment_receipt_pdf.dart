import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../shared/models/customer_payment_request.dart';
import '../../shared/models/feasta_models.dart';

const _emerald = PdfColor.fromInt(0xFF093B26);
const _emeraldSoft = PdfColor.fromInt(0xFFE8F1EE);
const _ink = PdfColor.fromInt(0xFF123B30);
const _muted = PdfColor.fromInt(0xFF49665E);
const _border = PdfColor.fromInt(0xFFD9DEDC);
const _surfaceMuted = PdfColor.fromInt(0xFFF7F8F8);

String receiptPdfFileName(BookingModel booking) {
  final raw = booking.bookingCode.trim().isNotEmpty
      ? booking.bookingCode.trim()
      : booking.id.trim();
  final safe = raw.replaceAll(RegExp(r'[^A-Za-z0-9_-]'), '');
  final suffix = safe.isEmpty ? 'payment' : safe;
  return 'FEASTA-Receipt-$suffix.pdf';
}

/// Builds a print-ready FEASTA platform payment receipt PDF.
/// Uses ASCII "PHP" currency prefix so built-in PDF Helvetica renders cleanly
/// on every mobile printer and viewer without missing-glyph boxes.
Future<Uint8List> buildPaymentReceiptPdf({
  required BookingModel booking,
  required CustomerProviderPaymentRequest request,
  PdfPageFormat format = PdfPageFormat.a4,
}) async {
  final doc = pw.Document(
    title: 'FEASTA Payment Receipt',
    author: 'FEASTA',
  );

  final bookingRef = booking.bookingCode.trim().isNotEmpty
      ? booking.bookingCode.trim()
      : booking.id;
  final references = request.paymentReferenceIds;
  final settled = request.grossSettledAmountInCentavos;
  final outstanding = request.outstandingAmountInCentavos;
  final serviceCharge = request.serviceChargeInCentavos;
  final vat = request.serviceVat;
  final isSpecialOffer = request.agreedTotalInCentavos != null;
  final paidAtText = request.paidAt != null
      ? _formatManilaDateTime(request.paidAt!)
      : null;

  doc.addPage(
    pw.Page(
      pageFormat: format,
      margin: const pw.EdgeInsets.all(28),
      build: (context) => pw.Container(
        decoration: pw.BoxDecoration(
          color: PdfColors.white,
          border: pw.Border.all(color: _border, width: 1),
          borderRadius: const pw.BorderRadius.all(pw.Radius.circular(10)),
        ),
        child: pw.Column(
          crossAxisAlignment: pw.CrossAxisAlignment.stretch,
          mainAxisSize: pw.MainAxisSize.min,
          children: [
            // Top FEASTA emerald header bar.
            pw.Container(
              padding: const pw.EdgeInsets.symmetric(
                horizontal: 22,
                vertical: 18,
              ),
              decoration: const pw.BoxDecoration(
                color: _emerald,
                borderRadius: pw.BorderRadius.only(
                  topLeft: pw.Radius.circular(9),
                  topRight: pw.Radius.circular(9),
                ),
              ),
              child: pw.Row(
                mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
                crossAxisAlignment: pw.CrossAxisAlignment.start,
                children: [
                  pw.Column(
                    crossAxisAlignment: pw.CrossAxisAlignment.start,
                    children: [
                      pw.Text(
                        'FEASTA',
                        style: pw.TextStyle(
                          color: PdfColors.white,
                          fontSize: 18,
                          fontWeight: pw.FontWeight.bold,
                          letterSpacing: 2.2,
                        ),
                      ),
                      pw.SizedBox(height: 3),
                      pw.Text(
                        'PLATFORM PAYMENT RECEIPT',
                        style: pw.TextStyle(
                          color: _emeraldSoft,
                          fontSize: 9,
                          fontWeight: pw.FontWeight.bold,
                          letterSpacing: 1.1,
                        ),
                      ),
                    ],
                  ),
                  pw.Container(
                    padding: const pw.EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    decoration: const pw.BoxDecoration(
                      color: PdfColors.white,
                      borderRadius: pw.BorderRadius.all(pw.Radius.circular(12)),
                    ),
                    child: pw.Text(
                      _humanizeStatus(request.paymentStatus).toUpperCase(),
                      style: pw.TextStyle(
                        color: _emerald,
                        fontSize: 9,
                        fontWeight: pw.FontWeight.bold,
                        letterSpacing: 0.6,
                      ),
                    ),
                  ),
                ],
              ),
            ),

            pw.Padding(
              padding: const pw.EdgeInsets.all(22),
              child: pw.Column(
                crossAxisAlignment: pw.CrossAxisAlignment.stretch,
                children: [
                  // Amount paid hero block.
                  pw.Container(
                    padding: const pw.EdgeInsets.symmetric(
                      horizontal: 16,
                      vertical: 14,
                    ),
                    decoration: pw.BoxDecoration(
                      color: _emeraldSoft,
                      borderRadius: const pw.BorderRadius.all(
                        pw.Radius.circular(8),
                      ),
                      border: pw.Border.all(color: _border),
                    ),
                    child: pw.Column(
                      children: [
                        pw.Text(
                          'AMOUNT PAID',
                          style: pw.TextStyle(
                            color: _muted,
                            fontSize: 9,
                            fontWeight: pw.FontWeight.bold,
                            letterSpacing: 1.2,
                          ),
                        ),
                        pw.SizedBox(height: 4),
                        pw.Text(
                          settled != null
                              ? _formatPhp(settled)
                              : 'Unavailable',
                          style: pw.TextStyle(
                            color: _emerald,
                            fontSize: 22,
                            fontWeight: pw.FontWeight.bold,
                          ),
                        ),
                        if (paidAtText != null) ...[
                          pw.SizedBox(height: 4),
                          pw.Text(
                            'Paid $paidAtText',
                            style: const pw.TextStyle(
                              color: _muted,
                              fontSize: 9.5,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),

                  pw.SizedBox(height: 16),
                  _pdfSectionTitle('RECEIPT DETAILS'),
                  pw.SizedBox(height: 8),
                  _pdfDetailRow('Booking reference', bookingRef, mono: true),
                  if (references.isNotEmpty)
                    _pdfDetailRow(
                      references.length == 1
                          ? 'Payment reference'
                          : 'Payment references',
                      references.join(', '),
                      mono: true,
                    ),
                  _pdfDetailRow('Provider', request.providerBusinessName),
                  _pdfDetailRow('Service', request.packageName),
                  if (request.settlementStatus != null)
                    _pdfDetailRow(
                      'Settlement status',
                      _humanizeStatus(request.settlementStatus!),
                    ),

                  pw.SizedBox(height: 14),
                  pw.Divider(color: _border, thickness: 0.8),
                  pw.SizedBox(height: 12),

                  _pdfSectionTitle('TRANSACTION SUMMARY'),
                  pw.SizedBox(height: 8),
                  if (settled != null &&
                      request.isCustomerPaidFee &&
                      serviceCharge != null &&
                      serviceCharge <= settled) ...[
                    _pdfMoneyRow(
                      'Service subtotal',
                      _formatPhp(settled - serviceCharge),
                    ),
                    _pdfMoneyRow(
                      _pdfServiceFeeLabel(request),
                      '+${_formatPhp(serviceCharge)}',
                    ),
                    pw.Divider(color: _border, thickness: 0.6),
                    _pdfMoneyRow(
                      'Total paid',
                      _formatPhp(settled),
                      bold: true,
                    ),
                    pw.SizedBox(height: 4),
                    pw.Text(
                      'Customer-paid platform service fee. Your provider receives 100% of the service subtotal directly.',
                      style: const pw.TextStyle(color: _muted, fontSize: 8.5),
                    ),
                  ] else ...[
                    _pdfMoneyRow(
                      'Amount paid',
                      settled != null ? _formatPhp(settled) : 'Unavailable',
                      bold: true,
                    ),
                    if (serviceCharge != null) ...[
                      _pdfMoneyRow(
                        'Service charge (provider-paid)',
                        _formatPhp(serviceCharge),
                      ),
                      pw.SizedBox(height: 2),
                      pw.Text(
                        'Service charge is deducted from provider proceeds. It is not an additional customer charge.',
                        style: const pw.TextStyle(color: _muted, fontSize: 8.5),
                      ),
                    ],
                  ],
                  if (outstanding != null) ...[
                    pw.SizedBox(height: 6),
                    _pdfMoneyRow(
                      'Remaining balance',
                      _formatPhp(outstanding),
                      bold: outstanding > 0,
                    ),
                  ],

                  pw.SizedBox(height: 14),
                  pw.Divider(color: _border, thickness: 0.8),
                  pw.SizedBox(height: 12),

                  // Service VAT information section (Web/Mobile parity).
                  pw.Container(
                    padding: const pw.EdgeInsets.all(12),
                    decoration: pw.BoxDecoration(
                      color: _surfaceMuted,
                      borderRadius: const pw.BorderRadius.all(
                        pw.Radius.circular(6),
                      ),
                      border: pw.Border.all(color: _border),
                    ),
                    child: pw.Column(
                      crossAxisAlignment: pw.CrossAxisAlignment.start,
                      children: [
                        pw.Text(
                          'SERVICE VAT INFORMATION',
                          style: pw.TextStyle(
                            color: _ink,
                            fontSize: 9,
                            fontWeight: pw.FontWeight.bold,
                            letterSpacing: 0.8,
                          ),
                        ),
                        pw.SizedBox(height: 6),
                        if (vat == null)
                          pw.Text(
                            isSpecialOffer
                                ? 'This booking has no verified provider VAT breakdown. Your accepted total still applies.'
                                : 'VAT breakdown unavailable for this booking.',
                            style: const pw.TextStyle(
                              color: _muted,
                              fontSize: 9,
                            ),
                          )
                        else if (vat.taxType == 'vat_registered') ...[
                          _pdfMoneyRow(
                            isSpecialOffer
                                ? 'Included provider VAT'
                                : 'Included provider VAT (12%)',
                            _formatPhp(vat.includedVatInCentavos),
                          ),
                          _pdfMoneyRow(
                            'VAT-exclusive service amount',
                            _formatPhp(vat.exclusiveInCentavos),
                          ),
                          pw.SizedBox(height: 3),
                          pw.Text(
                            'VAT is already included in the provider\'s service price. No additional charge.',
                            style: const pw.TextStyle(
                              color: _muted,
                              fontSize: 8.5,
                            ),
                          ),
                        ] else
                          pw.Text(
                            'Non-VAT service. No provider VAT is added to the listed service price.',
                            style: const pw.TextStyle(
                              color: _muted,
                              fontSize: 9,
                            ),
                          ),
                      ],
                    ),
                  ),

                  pw.SizedBox(height: 18),
                  pw.Divider(color: _border, thickness: 0.8),
                  pw.SizedBox(height: 10),

                  pw.Text(
                    'This Payment Receipt is a FEASTA platform payment record for the settled provider request shown. It is not a statutory fiscal receipt.',
                    textAlign: pw.TextAlign.center,
                    style: const pw.TextStyle(
                      color: _muted,
                      fontSize: 8.5,
                      lineSpacing: 2,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    ),
  );

  return doc.save();
}

pw.Widget _pdfSectionTitle(String title) => pw.Text(
  title,
  style: pw.TextStyle(
    color: _muted,
    fontSize: 9,
    fontWeight: pw.FontWeight.bold,
    letterSpacing: 1.0,
  ),
);

pw.Widget _pdfDetailRow(String label, String value, {bool mono = false}) =>
    pw.Padding(
      padding: const pw.EdgeInsets.only(bottom: 5),
      child: pw.Row(
        crossAxisAlignment: pw.CrossAxisAlignment.start,
        children: [
          pw.SizedBox(
            width: 145,
            child: pw.Text(
              label,
              style: const pw.TextStyle(color: _muted, fontSize: 10),
            ),
          ),
          pw.Expanded(
            child: pw.Text(
              value,
              textAlign: pw.TextAlign.right,
              style: pw.TextStyle(
                color: _ink,
                fontSize: 10,
                fontWeight: pw.FontWeight.bold,
                font: mono ? pw.Font.courier() : null,
              ),
            ),
          ),
        ],
      ),
    );

pw.Widget _pdfMoneyRow(String label, String value, {bool bold = false}) =>
    pw.Padding(
      padding: const pw.EdgeInsets.symmetric(vertical: 3),
      child: pw.Row(
        mainAxisAlignment: pw.MainAxisAlignment.spaceBetween,
        children: [
          pw.Expanded(
            child: pw.Text(
              label,
              style: pw.TextStyle(
                color: _ink,
                fontSize: bold ? 11 : 10,
                fontWeight: bold ? pw.FontWeight.bold : pw.FontWeight.normal,
              ),
            ),
          ),
          pw.SizedBox(width: 12),
          pw.Text(
            value,
            style: pw.TextStyle(
              color: bold ? _emerald : _ink,
              fontSize: bold ? 11 : 10,
              fontWeight: pw.FontWeight.bold,
            ),
          ),
        ],
      ),
    );

String _pdfServiceFeeLabel(CustomerProviderPaymentRequest request) {
  final rateBps = request.platformCommissionRateBps;
  if (rateBps == null || rateBps <= 0) {
    return 'FEASTA service fee';
  }
  final percent = rateBps / 100;
  final formatted = rateBps % 100 == 0
      ? '${percent.toInt()}'
      : percent
            .toStringAsFixed(2)
            .replaceFirst(RegExp(r'0+$'), '')
            .replaceFirst(RegExp(r'\.$'), '');
  return 'FEASTA service fee ($formatted%)';
}

String _formatPhp(int centavos) {
  final negative = centavos < 0;
  final abs = centavos.abs();
  final pesos = abs ~/ 100;
  final cents = (abs % 100).toString().padLeft(2, '0');
  final digits = pesos.toString();
  final buffer = StringBuffer();
  for (var index = 0; index < digits.length; index++) {
    if (index > 0 && (digits.length - index) % 3 == 0) {
      buffer.write(',');
    }
    buffer.write(digits[index]);
  }
  return '${negative ? '-' : ''}PHP $buffer.$cents';
}

String _humanizeStatus(String value) {
  if (value.trim().isEmpty) return value;
  return value
      .split('_')
      .where((part) => part.isNotEmpty)
      .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
      .join(' ');
}

String _formatManilaDateTime(DateTime value) {
  final manila = value.toUtc().add(const Duration(hours: 8));
  const months = <String>[
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  final hour = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
  final minute = manila.minute.toString().padLeft(2, '0');
  final period = manila.hour >= 12 ? 'PM' : 'AM';
  return '${months[manila.month - 1]} ${manila.day}, ${manila.year} $hour:$minute $period PHT';
}
