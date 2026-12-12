import 'dart:convert';
import 'dart:typed_data';

import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/customer_payment_receipt_pdf.dart';
import 'package:feasta/features/customer/customer_payment_receipt_screen.dart';
import 'package:feasta/shared/models/customer_payment_request.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

BookingModel _sampleBooking() => BookingModel(
  id: 'booking-1',
  bookingCode: 'BK-54DE92A626',
  customerId: 'customer-1',
  providerId: 'provider-1',
  providerRequestIds: const ['req-1'],
  packageId: 'pkg-1',
  customerFirstName: 'Pia',
  customerLastName: 'Customer',
  customerEmail: 'pia@example.com',
  customerPhoneNumber: '+639171234567',
  providerBusinessName: 'Royal Feast Catering',
  packageName: 'Lechon Belly Package',
  eventType: 'Birthday',
  eventDate: DateTime(2026, 12, 20),
  eventTime: '14:00',
  eventEndTime: '18:00',
  guestCount: 50,
  eventLocation: 'Ormoc City',
  eventAddress: 'Ormoc City, Leyte',
  selectedFoods: const [],
  selectedDecorations: const [],
  selectedFurniture: const [],
  selectedAddOns: const [],
  willArrangeOwnAddOns: false,
  customerArrangedAddOnsNote: '',
  specialRequest: '',
  packagePrice: 5100,
  addOnsTotal: 0,
  totalAmount: 5110.20,
  downPaymentPercentage: 50,
  downPaymentAmount: 2560.20,
  remainingBalance: 2550.00,
  status: 'confirmed',
  paymentStatus: 'paid',
  cancellationStatus: 'none',
  refundStatus: 'none',
  refundAmount: 0,
  refundPercentage: 0,
  recoveryStatus: 'none',
  originalProviderId: 'provider-1',
  currentProviderId: 'provider-1',
  rejectedByProviderIds: const [],
);

CustomerProviderPaymentRequest _settledRequest({
  int settledInCentavos = 511020,
  int outstandingInCentavos = 0,
  String paymentStatus = 'paid',
  String settlementStatus = 'fully_settled',
  CustomerBookingVat? serviceVat = const CustomerBookingVat(
    taxType: 'vat_registered',
    includedVatInCentavos: 54643,
    grossInCentavos: 510000,
  ),
}) => CustomerProviderPaymentRequest(
  id: 'req-1',
  mainEventId: 'booking-1',
  providerId: 'provider-1',
  providerBusinessName: 'Royal Feast Catering',
  packageName: 'Lechon Belly Package',
  status: 'confirmed',
  paymentStatus: paymentStatus,
  settlementStatus: settlementStatus,
  grossSettledAmountInCentavos: settledInCentavos,
  outstandingAmountInCentavos: outstandingInCentavos,
  isCustomerPaidFee: true,
  serviceSubtotalInCentavos: 510000,
  platformFeeInCentavos: 1020,
  platformCommissionRateBps: 20,
  paymentId: 'pay_full_998877',
  initialPaymentId: 'pay_full_998877',
  paidAt: DateTime.utc(2026, 12, 12, 6, 30),
  serviceVat: serviceVat,
  checkoutOptions: const [],
);

void main() {
  test('buildPaymentReceiptPdf generates a valid printable PDF document', () async {
    final booking = _sampleBooking();
    final request = _settledRequest();

    expect(receiptPdfFileName(booking), 'FEASTA-Receipt-BK-54DE92A626.pdf');

    final pdfBytes = await buildPaymentReceiptPdf(
      booking: booking,
      request: request,
    );

    expect(pdfBytes.length, greaterThan(500));
    expect(utf8.decode(pdfBytes.sublist(0, 5), allowMalformed: true), '%PDF-');
  });

  testWidgets(
    'CustomerPaymentReceiptScreen renders real-receipt layout, triggers print and share PDF, and stays overflow-free at 320px/2.0x',
    (tester) async {
      tester.view.physicalSize = const Size(320, 760);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      Uint8List? printedBytes;
      String? printedName;
      Uint8List? sharedBytes;
      String? sharedName;

      final booking = _sampleBooking();
      final request = _settledRequest();

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2.0)),
            child: child!,
          ),
          home: CustomerPaymentReceiptScreen(
            bookingId: booking.id,
            providerRequestId: request.id,
            bookingStream: Stream.value(booking),
            requestStream: Stream.value(request),
            onPrintPdf: (bytes, fileName) async {
              printedBytes = bytes;
              printedName = fileName;
            },
            onSharePdf: (bytes, fileName) async {
              sharedBytes = bytes;
              sharedName = fileName;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Unified real-receipt visual elements.
      expect(find.text('FEASTA'), findsOneWidget);
      expect(find.text('OFFICIAL PLATFORM PAYMENT RECEIPT'), findsOneWidget);
      expect(find.text('AMOUNT PAID'), findsOneWidget);
      expect(find.text('Paid in full · ₱0.00 balance'), findsOneWidget);
      expect(find.text('BK-54DE92A626'), findsOneWidget);
      expect(find.text('pay_full_998877'), findsOneWidget);
      expect(find.text('FEASTA service fee (0.2%)'), findsOneWidget);
      expect(find.text('Service VAT information'), findsOneWidget);
      expect(find.text('Included provider VAT (12%)'), findsOneWidget);

      // AppBar print button triggers printable PDF output.
      await tester.tap(find.byKey(const Key('receipt_appbar_print')));
      await tester.pumpAndSettle();
      expect(printedName, 'FEASTA-Receipt-BK-54DE92A626.pdf');
      expect(printedBytes, isNotNull);
      expect(
        utf8.decode(printedBytes!.sublist(0, 5), allowMalformed: true),
        '%PDF-',
      );

      // Primary print CTA & share PDF CTA below the receipt work cleanly.
      final shareButton = find.byKey(const Key('receipt_share_button'));
      await tester.scrollUntilVisible(
        shareButton,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(shareButton);
      await tester.pumpAndSettle();
      await tester.tap(shareButton);
      await tester.pumpAndSettle();

      expect(sharedName, 'FEASTA-Receipt-BK-54DE92A626.pdf');
      expect(sharedBytes, isNotNull);
      expect(
        utf8.decode(sharedBytes!.sublist(0, 5), allowMalformed: true),
        '%PDF-',
      );
      expect(tester.takeException(), isNull);
    },
  );
}
