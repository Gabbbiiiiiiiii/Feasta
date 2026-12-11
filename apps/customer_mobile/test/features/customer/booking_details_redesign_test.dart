import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/booking_details_screen.dart';
import 'package:feasta/features/customer/booking_lifecycle_presentation.dart';
import 'package:feasta/shared/models/customer_payment_request.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _EmptyQuerySnapshot extends Fake
    implements QuerySnapshot<Map<String, dynamic>> {
  @override
  List<QueryDocumentSnapshot<Map<String, dynamic>>> get docs => const [];
}

BookingModel _sampleBooking({
  String status = 'rejected',
  String paymentStatus = 'unpaid',
}) {
  return BookingModel(
    lifecycleData: const {
      'status': 'rejected',
      'platformCommissionModel': 'customer_paid_flat_v1',
      'platformFeeInCentavos': 1020,
      'serviceSubtotalInCentavos': 510000,
    },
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
    providerBusinessName: 'bagong business',
    packageName: 'Lechon Belly Package',
    eventType: 'Other',
    eventDate: DateTime(2026, 12, 20),
    eventTime: '14:00',
    eventEndTime: '',
    guestCount: 20,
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
    downPaymentPercentage: 50.1,
    downPaymentAmount: 2560.20,
    remainingBalance: 2550.00,
    status: status,
    paymentStatus: paymentStatus,
    cancellationStatus: 'none',
    refundStatus: 'none',
    refundAmount: 0,
    refundPercentage: 0,
    recoveryStatus: 'none',
    originalProviderId: 'provider-1',
    currentProviderId: 'provider-1',
    rejectedByProviderIds: const ['provider-1'],
  );
}

void main() {
  testWidgets(
    'BookingDetailsScreen combines reference and status cleanly without duplicating status guidance',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final booking = _sampleBooking();

      await tester.pumpWidget(
        BookingLifecycleScope(
          source: (_) => Stream.value(_EmptyQuerySnapshot()),
          child: MaterialApp(
            theme: AppTheme.light,
            home: BookingDetailsScreen(
              bookingId: booking.id,
              bookingStream: Stream.value(booking),
              timelineStream: Stream.value(_EmptyQuerySnapshot()),
              paymentRequestsFuture: Future.value(
                const <CustomerProviderPaymentRequest>[],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('BK-54DE92A626'), findsOneWidget);
      expect(find.text('Rejected'), findsOneWidget);
      expect(find.text('Booking request declined'), findsOneWidget);
      // Guidance message appears once (no duplicate BookingStatusCard + BookingNextActionCard).
      expect(
        find.text('Review the booking details for the provider response.'),
        findsOneWidget,
      );
      expect(find.text('What happens next?'), findsNothing);
      expect(find.text('Booking Timeline'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'PaymentDetailsCard displays exact centavos, FEASTA service fee row, and clear deposit breakdown',
    (tester) async {
      final rejectedBooking = _sampleBooking(
        status: 'rejected',
        paymentStatus: 'unpaid',
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: rejectedBooking,
                paymentRequestsFuture: Future.value(
                  const <CustomerProviderPaymentRequest>[],
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Main breakdown adds up cleanly to the centavo.
      expect(find.text('₱5,100.00'), findsOneWidget);
      expect(find.text('₱0.00'), findsOneWidget);
      expect(find.text('FEASTA service fee'), findsOneWidget);
      expect(find.text('₱10.20'), findsOneWidget);
      expect(find.text('₱5,110.20'), findsOneWidget);

      // Original payment terms starts collapsed.
      expect(find.text('Original payment terms'), findsOneWidget);
      expect(find.text('Original deposit amount'), findsNothing);

      // Expanding reveals exact deposit + front-loaded service fee explanation
      // and terminal-booking copy (no misleading Manage Payments CTA).
      await tester.tap(find.text('Original payment terms'));
      await tester.pumpAndSettle();

      expect(find.text('Original deposit amount'), findsOneWidget);
      expect(find.text('₱2,560.20'), findsOneWidget);
      expect(
        find.text(
          'Includes ₱2,550.00 package deposit + ₱10.20 FEASTA service fee',
        ),
        findsOneWidget,
      );
      expect(find.text('Original remaining balance'), findsOneWidget);
      expect(find.text('₱2,550.00'), findsOneWidget);
      expect(
        find.text('₱0.00 FEASTA service fee on remaining balance'),
        findsOneWidget,
      );
      expect(
        find.textContaining('No payment is due for this booking.'),
        findsOneWidget,
      );
      expect(find.textContaining('Open Manage Payments'), findsNothing);

      // On an active waiting-payment booking, Manage Payments guidance is shown.
      final activeBooking = _sampleBooking(
        status: 'waiting_payment',
        paymentStatus: 'unpaid',
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: activeBooking,
                paymentRequestsFuture: Future.value(
                  const <CustomerProviderPaymentRequest>[],
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('Open Manage Payments'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'BookingDetailsScreen stays overflow-free at 320px width and 2.0x text scale',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final booking = _sampleBooking();

      await tester.pumpWidget(
        BookingLifecycleScope(
          source: (_) => Stream.value(_EmptyQuerySnapshot()),
          child: MaterialApp(
            theme: AppTheme.light,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2.0)),
              child: child!,
            ),
            home: BookingDetailsScreen(
              bookingId: booking.id,
              bookingStream: Stream.value(booking),
              timelineStream: Stream.value(_EmptyQuerySnapshot()),
              paymentRequestsFuture: Future.value(
                const <CustomerProviderPaymentRequest>[],
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('BK-54DE92A626'), findsOneWidget);
      expect(find.text('Rejected'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
