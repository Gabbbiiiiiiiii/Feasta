// ignore_for_file: subtype_of_sealed_class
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

class _FakeDoc extends Fake
    implements QueryDocumentSnapshot<Map<String, dynamic>> {
  _FakeDoc(this._id, this._data);

  final String _id;
  final Map<String, dynamic> _data;

  @override
  String get id => _id;

  @override
  Map<String, dynamic> data() => _data;
}

class _FakeQuerySnapshot extends Fake
    implements QuerySnapshot<Map<String, dynamic>> {
  _FakeQuerySnapshot(this._docs);

  final List<QueryDocumentSnapshot<Map<String, dynamic>>> _docs;

  @override
  List<QueryDocumentSnapshot<Map<String, dynamic>>> get docs => _docs;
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
    'PaymentDetailsCard displays exact centavos and FEASTA service fee without legacy terms box',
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

      // Legacy Original / Package payment terms collapsible box is removed.
      expect(find.text('Original payment terms'), findsNothing);
      expect(find.text('Package payment terms'), findsNothing);
      expect(find.text('Original deposit amount'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'BookingTimelineCard starts collapsed with latest summary and expands/collapses on tap',
    (tester) async {
      final timelineSnapshot = _FakeQuerySnapshot([
        _FakeDoc('tl-2', {
          'type': 'payment_confirmed',
          'description': 'Your payment was verified by FEASTA.',
          'createdAt': Timestamp.fromDate(DateTime(2026, 12, 12, 14, 30)),
        }),
        _FakeDoc('tl-1', {
          'type': 'booking_submitted',
          'description': 'Your booking request was submitted.',
          'createdAt': Timestamp.fromDate(DateTime(2026, 12, 11, 9, 15)),
        }),
      ]);

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: BookingTimelineCard(
                bookingId: 'booking-1',
                timelineStream: Stream.value(timelineSnapshot),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Collapsed by default with update count and latest milestone.
      expect(find.text('Booking Timeline'), findsOneWidget);
      expect(find.text('2 updates · Payment Confirmed'), findsOneWidget);
      expect(find.text('Your payment was verified by FEASTA.'), findsNothing);
      expect(find.text('Your booking request was submitted.'), findsNothing);

      // Tapping expands the timeline entries.
      await tester.tap(find.byKey(const Key('booking_timeline_toggle')));
      await tester.pumpAndSettle();

      expect(find.text('2 updates'), findsOneWidget);
      expect(find.text('Payment Confirmed'), findsOneWidget);
      expect(find.text('Your payment was verified by FEASTA.'), findsOneWidget);
      expect(find.text('Booking Submitted'), findsOneWidget);
      expect(find.text('Your booking request was submitted.'), findsOneWidget);

      // Tapping again collapses back to compact preview.
      await tester.tap(find.byKey(const Key('booking_timeline_toggle')));
      await tester.pumpAndSettle();

      expect(find.text('2 updates · Payment Confirmed'), findsOneWidget);
      expect(find.text('Your payment was verified by FEASTA.'), findsNothing);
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
      final timelineSnapshot = _FakeQuerySnapshot([
        _FakeDoc('tl-1', {
          'type': 'provider_rejected',
          'description': 'The provider declined this event date.',
          'createdAt': Timestamp.fromDate(DateTime(2026, 12, 12, 10, 0)),
        }),
      ]);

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
              timelineStream: Stream.value(timelineSnapshot),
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
      expect(find.text('The provider declined this event date.'), findsNothing);

      // Expanding the timeline at 320px width & 2.0x text scale stays overflow-free.
      await tester.scrollUntilVisible(
        find.byKey(const Key('booking_timeline_toggle')),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.ensureVisible(
        find.byKey(const Key('booking_timeline_toggle')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('booking_timeline_toggle')));
      await tester.pumpAndSettle();

      expect(
        find.text('The provider declined this event date.'),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'PaymentDetailsCard mirrors web payment options for deposit, custom amount, and full payment',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final booking = _sampleBooking(
        status: 'waiting_payment',
        paymentStatus: 'unpaid',
      );
      final request = CustomerProviderPaymentRequest(
        id: 'req-1',
        mainEventId: booking.id,
        providerId: booking.providerId,
        providerBusinessName: booking.providerBusinessName,
        packageName: booking.packageName,
        status: 'waiting_for_down_payment',
        paymentStatus: 'unpaid',
        settlementStatus: null,
        grossSettledAmountInCentavos: null,
        outstandingAmountInCentavos: null,
        remainingBalanceDueAt: DateTime.utc(2026, 12, 18, 6, 0),
        isCustomerPaidFee: true,
        serviceSubtotalInCentavos: 510000,
        platformFeeInCentavos: 1020,
        packagePaymentPolicy: 'deposit_then_balance',
        packageFullPaymentAllowed: true,
        packageCustomAmountAllowed: true,
        packageDepositRateBps: 5000,
        customPaymentMinInCentavos: 256020,
        customPaymentMaxInCentavos: 511020,
        checkoutOptions: const [
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.minimum,
            amountInCentavos: 256020,
          ),
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.full,
            amountInCentavos: 511020,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2.0)),
            child: child!,
          ),
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: booking,
                paymentRequestsFuture: Future.value([request]),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Web parity: due label + live available payment options.
      expect(find.text('Minimum payment today'), findsOneWidget);
      expect(find.text('Available payment options'), findsOneWidget);
      expect(find.text('Deposit'), findsOneWidget);
      expect(find.text('Custom amount'), findsOneWidget);
      expect(find.text('₱2,560.20 – ₱5,110.20'), findsOneWidget);
      expect(find.text('Full payment'), findsOneWidget);
      expect(
        find.textContaining('Remaining after payment: ₱2,550.00'),
        findsOneWidget,
      );

      // Legacy collapsible payment terms box is not rendered.
      expect(find.text('Package payment terms'), findsNothing);
      expect(find.text('Original payment terms'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'PaymentDetailsCard shows actual settled amount and remaining balance after custom payment',
    (tester) async {
      final booking = _sampleBooking(
        status: 'confirmed',
        paymentStatus: 'partially_paid',
      );
      final settledCustomRequest = CustomerProviderPaymentRequest(
        id: 'req-1',
        mainEventId: booking.id,
        providerId: booking.providerId,
        providerBusinessName: booking.providerBusinessName,
        packageName: booking.packageName,
        status: 'confirmed',
        paymentStatus: 'partially_paid',
        settlementStatus: 'deposit_settled',
        grossSettledAmountInCentavos: 400000,
        outstandingAmountInCentavos: 111020,
        remainingBalanceStatus: 'not_due',
        remainingBalanceDueAt: DateTime.utc(2026, 12, 18, 6, 0),
        packagePaymentPolicy: 'deposit_then_balance',
        packageFullPaymentAllowed: true,
        packageCustomAmountAllowed: true,
        checkoutOptions: const [
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.remainingBalance,
            amountInCentavos: 111020,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: booking,
                paymentRequestsFuture: Future.value([settledCustomRequest]),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Actual custom-payment ledger figures are displayed prominently.
      expect(find.text('Remaining balance due'), findsOneWidget);
      expect(find.text('Payment progress'), findsOneWidget);
      expect(find.text('Amount paid'), findsOneWidget);
      expect(find.text('₱4,000.00'), findsOneWidget);
      expect(find.text('₱1,110.20'), findsNWidgets(2));
      expect(find.text('Balance due'), findsOneWidget);
      expect(find.textContaining('PHT'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'PaymentDetailsCard shows Full payment required for short-notice full-only bookings and Paid in full when settled',
    (tester) async {
      final booking = _sampleBooking(
        status: 'waiting_payment',
        paymentStatus: 'unpaid',
      );
      const shortNoticeRequest = CustomerProviderPaymentRequest(
        id: 'req-1',
        mainEventId: 'booking-1',
        providerId: 'provider-1',
        providerBusinessName: 'bagong business',
        packageName: 'Lechon Belly Package',
        status: 'waiting_for_down_payment',
        paymentStatus: 'unpaid',
        settlementStatus: null,
        grossSettledAmountInCentavos: null,
        outstandingAmountInCentavos: null,
        initialPaymentExplanation:
            'Full payment is required because the booking was submitted fewer than 3 days before the event.',
        checkoutOptions: [
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.full,
            amountInCentavos: 511020,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: booking,
                paymentRequestsFuture: Future.value([shortNoticeRequest]),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Amount due now'), findsOneWidget);
      expect(find.text('Full payment required'), findsOneWidget);
      expect(
        find.text(
          'Full payment is required because the booking was submitted fewer than 3 days before the event.',
        ),
        findsOneWidget,
      );
      expect(find.text('Available payment options'), findsNothing);

      // Fully settled booking shows paid in full state.
      final settledBooking = _sampleBooking(
        status: 'confirmed',
        paymentStatus: 'paid',
      );
      const fullySettledRequest = CustomerProviderPaymentRequest(
        id: 'req-1',
        mainEventId: 'booking-1',
        providerId: 'provider-1',
        providerBusinessName: 'bagong business',
        packageName: 'Lechon Belly Package',
        status: 'confirmed',
        paymentStatus: 'paid',
        settlementStatus: 'fully_settled',
        grossSettledAmountInCentavos: 511020,
        outstandingAmountInCentavos: 0,
        checkoutOptions: [],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: settledBooking,
                paymentRequestsFuture: Future.value([fullySettledRequest]),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Amount paid'), findsOneWidget);
      expect(find.text('Paid in full — no remaining balance.'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'PaymentDetailsCard shows arranged deposit option and dedicated arranged payment card without legacy terms box',
    (tester) async {
      final booking = _sampleBooking(
        status: 'waiting_payment',
        paymentStatus: 'unpaid',
      );
      const arrangedRequest = CustomerProviderPaymentRequest(
        id: 'req-1',
        mainEventId: 'booking-1',
        providerId: 'provider-1',
        providerBusinessName: 'bagong business',
        packageName: 'Lechon Belly Package',
        status: 'waiting_for_down_payment',
        paymentStatus: 'unpaid',
        settlementStatus: null,
        grossSettledAmountInCentavos: null,
        outstandingAmountInCentavos: null,
        arrangedPayment: CustomerArrangedPayment(
          schemaVersion: 2,
          id: 'arr-1',
          status: 'accepted',
          upfront: 151020,
          balance: 360000,
          balanceSchedule: 'flexible',
          serviceSubtotal: 510000,
          platformFee: 1020,
          serviceDeposit: 150000,
        ),
        checkoutOptions: [
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.minimum,
            amountInCentavos: 151020,
          ),
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.full,
            amountInCentavos: 511020,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: SingleChildScrollView(
              child: PaymentDetailsCard(
                booking: booking,
                paymentRequestsFuture: Future.value([arrangedRequest]),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Arranged deposit'), findsOneWidget);
      expect(find.text('Arranged payment accepted'), findsOneWidget);
      expect(find.text('Arranged payment terms'), findsNothing);
      expect(find.text('Package payment terms'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'ActionButtons starts collapsed with concise summary and expands/collapses cleanly at 320px/2.0x',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final booking = _sampleBooking(
        status: 'waiting_payment',
        paymentStatus: 'unpaid',
      );
      const payableRequest = CustomerProviderPaymentRequest(
        id: 'req-1',
        mainEventId: 'booking-1',
        providerId: 'provider-1',
        providerBusinessName: 'bagong business',
        packageName: 'Lechon Belly Package',
        status: 'waiting_for_down_payment',
        paymentStatus: 'unpaid',
        settlementStatus: null,
        grossSettledAmountInCentavos: null,
        outstandingAmountInCentavos: null,
        checkoutOptions: [
          CustomerPaymentOption(
            choice: CustomerPaymentChoice.minimum,
            amountInCentavos: 256020,
          ),
        ],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2.0)),
            child: child!,
          ),
          home: Scaffold(
            body: SingleChildScrollView(
              child: ActionButtons(
                booking: booking,
                paymentRequestsFuture: Future.value([payableRequest]),
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Collapsed by default.
      expect(find.text('Booking actions'), findsOneWidget);
      expect(find.text('Manage payments, chat, or cancel'), findsOneWidget);
      expect(find.text('Chat with Provider'), findsNothing);
      expect(find.text('Manage Payments'), findsNothing);
      expect(find.text('Cancellation options'), findsNothing);

      // Expanding reveals actions without overflow.
      await tester.tap(find.byKey(const Key('booking_actions_toggle')));
      await tester.pumpAndSettle();

      expect(find.text('Chat with Provider'), findsOneWidget);
      expect(find.text('Manage Payments'), findsOneWidget);
      expect(find.text('Cancellation options'), findsOneWidget);

      // Tapping again collapses cleanly.
      await tester.ensureVisible(
        find.byKey(const Key('booking_actions_toggle')),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('booking_actions_toggle')));
      await tester.pumpAndSettle();

      expect(find.text('Chat with Provider'), findsNothing);
      expect(find.text('Manage Payments'), findsNothing);
      expect(tester.takeException(), isNull);
    },
  );
}
