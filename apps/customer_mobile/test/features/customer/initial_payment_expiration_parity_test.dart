// Offline Firestore snapshots: no Firebase service is initialized by this suite.
// ignore_for_file: subtype_of_sealed_class
import 'dart:convert';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:crypto/crypto.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/booking_details_screen.dart';
import 'package:feasta/features/customer/booking_lifecycle_presentation.dart';
import 'package:feasta/features/customer/independent_booking_display.dart';
import 'package:feasta/features/customer/payment_required_screen.dart';
import 'package:feasta/shared/models/customer_payment_request.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:feasta/shared/models/initial_payment_deadline.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _Doc extends Fake
    implements QueryDocumentSnapshot<Map<String, dynamic>> {
  _Doc(this.id, this.fields);
  @override
  final String id;
  final Map<String, dynamic> fields;
  @override
  Map<String, dynamic> data() => fields;
}

class _Snapshot extends Fake implements QuerySnapshot<Map<String, dynamic>> {
  _Snapshot(this.docs);
  @override
  final List<QueryDocumentSnapshot<Map<String, dynamic>>> docs;
}

Timestamp _stamp(String iso) => Timestamp.fromDate(DateTime.parse(iso));

String _paymentId(String requestId, String choice) =>
    'payment_${sha256.convert(utf8.encode('provider-request:$requestId:payment-choice:$choice:v1')).toString().substring(0, 32)}';

Map<String, dynamic> _requestData({
  String status = 'waiting_for_down_payment',
  String paymentStatus = 'unpaid',
  String accepted = '2026-10-25T00:00:00.000Z',
  String deadline = '2026-10-25T06:00:00.000Z',
  Map<String, dynamic> extra = const {},
}) => {
  'providerRequestId': 'request_expiration_1',
  'mainEventId': 'event_expiration_1',
  'bookingId': 'event_expiration_1',
  'customerId': 'customer_expiration_1',
  'providerId': 'provider_expiration_1',
  'providerBusinessName': 'Delight Catering',
  'packageName': 'Celebration Feast',
  'status': status,
  'paymentStatus': paymentStatus,
  'acceptedAt': _stamp(accepted),
  'eventStartAt': _stamp('2026-11-25T02:00:00.000Z'),
  'initialPaymentDeadlinePolicyVersion': 4,
  'initialPaymentDeadlineAt': _stamp(deadline),
  'expiresAt': _stamp(deadline),
  'financialSnapshot': {
    'schemaVersion': 1,
    'currency': 'PHP',
    'grossAmountInCentavos': 100000,
    'requiredUpfrontAmountInCentavos': 30000,
    'remainingBalanceInCentavos': 70000,
  },
  ...extra,
};

CustomerProviderPaymentRequest _readRequest(
  Map<String, dynamic> data, {
  String mainEventStatus = 'waiting_for_down_payment',
  DateTime? now,
}) => CustomerProviderPaymentRequest.fromDoc(
  _Doc('request_expiration_1', data),
  mainEventStatus: mainEventStatus,
  now: now ?? DateTime.parse('2026-10-25T01:00:00.000Z'),
);

BookingModel _sampleBooking({
  String status = 'waiting_for_down_payment',
  String paymentStatus = 'unpaid',
  Map<String, dynamic> extra = const {},
}) => BookingModel.fromDoc(
  _Doc('event_expiration_1', {
    'bookingCode': 'BK-EXP123',
    'customerId': 'customer_expiration_1',
    'providerId': 'provider_expiration_1',
    'providerRequestIds': ['request_expiration_1'],
    'packageId': 'package_expiration_1',
    'providerBusinessName': 'Delight Catering',
    'packageName': 'Celebration Feast',
    'eventType': 'Wedding',
    'eventDate': _stamp('2026-11-25T02:00:00.000Z'),
    'eventTime': '10:00',
    'eventEndTime': '14:00',
    'guestCount': 50,
    'eventLocation': 'Ormoc City',
    'eventAddress': 'Main Hall, Ormoc City',
    'packagePrice': 1000,
    'addOnsTotal': 0,
    'totalAmount': 1000,
    'downPaymentPercentage': 30,
    'downPaymentAmount': 300,
    'remainingBalance': 700,
    'status': status,
    'paymentStatus': paymentStatus,
    ...extra,
  }),
);

void main() {
  group('Initial payment deadline & expiration model parity', () {
    test('formats frozen deadline in Asia/Manila matching Web', () {
      final deadline = InitialPaymentDeadline.fromRecord(_requestData());
      expect(deadline.hasValidEvidence, isTrue);
      expect(deadline.manilaDisplayLabel, 'Oct 25, 2026 · 2:00 PM');
    });

    test('verified expiration sets initialPaymentExpired and blocks checkout', () {
      final req = _readRequest(
        _requestData(
          status: 'expired',
          extra: {
            'initialPaymentExpirationReason':
                'no_attempt_original_deadline_elapsed',
          },
        ),
        mainEventStatus: 'expired',
      );
      expect(req.initialPaymentExpired, isTrue);
      expect(req.initialPaymentReview, isFalse);
      expect(req.canStartCheckout, isFalse);
      expect(req.showInitialPaymentDeadlineReminder, isFalse);
    });

    test('expired gateway payment session never implies booking expiration', () {
      final req = _readRequest(
        _requestData(
          status: 'waiting_for_down_payment',
          paymentStatus: 'expired',
        ),
      );
      expect(req.initialPaymentExpired, isFalse);
      expect(req.canStartCheckout, isTrue);
      expect(req.showInitialPaymentDeadlineReminder, isTrue);
    });

    test('initialPaymentReview blocks checkout and hides deadline reminder', () {
      final req = _readRequest(
        _requestData(
          status: 'waiting_for_down_payment',
          extra: {'initialPaymentReview': {'schemaVersion': 1}},
        ),
      );
      expect(req.initialPaymentReview, isTrue);
      expect(req.initialPaymentExpired, isFalse);
      expect(req.canStartCheckout, isFalse);
      expect(req.showInitialPaymentDeadlineReminder, isFalse);
    });

    test(
      'authoritatively confirmed deposit supersedes an old initialPaymentReview without losing balance option',
      () {
        final paymentId = _paymentId('request_expiration_1', 'minimum');
        final req = _readRequest(
          _requestData(
            status: 'confirmed',
            paymentStatus: 'paid',
            extra: {
              'initialPaymentReview': {'schemaVersion': 1},
              'initialPaymentChoice': 'minimum',
              'initialPaymentId': paymentId,
              'paymentId': paymentId,
              'settlementSchemaVersion': 1,
              'settlementStatus': 'deposit_settled',
              'grossSettledAmountInCentavos': 30000,
              'outstandingAmountInCentavos': 70000,
            },
          ),
          mainEventStatus: 'confirmed',
        );
        expect(req.initialPaymentReview, isFalse);
        expect(req.showInitialPaymentDeadlineReminder, isFalse);
        expect(req.checkoutOptions.map((o) => o.choice), [
          CustomerPaymentChoice.remainingBalance,
        ]);
      },
    );

    for (final status in [
      'confirmed',
      'cancelled',
      'expired',
      'payment_processing',
    ]) {
      test('hides initial payment deadline reminder for $status', () {
        final req = _readRequest(
          _requestData(status: status),
          mainEventStatus: status,
        );
        expect(req.showInitialPaymentDeadlineReminder, isFalse);
      });
    }
  });

  group('Booking lifecycle expiration & review labels', () {
    final now = DateTime.utc(2026, 10, 26);

    test('shows Payment expired only for verified unpaid expiration reason', () {
      expect(
        bookingLifecycleLabel(
          {'status': 'expired'},
          [
            {
              'status': 'expired',
              'initialPaymentExpirationReason':
                  'no_attempt_original_deadline_elapsed',
            },
          ],
          now,
        ),
        paymentExpiredLabel,
      );
      expect(
        bookingLifecycleMessage(paymentExpiredLabel),
        paymentExpiredMessage,
      );

      // Plain expired without reason preserves canonical null fallback.
      expect(
        bookingLifecycleLabel({'status': 'expired'}, [
          {'status': 'expired'},
        ], now),
        isNull,
      );
    });

    test('shows Payment verification required when initialPaymentReview applies', () {
      expect(
        bookingLifecycleLabel(
          {'status': 'waiting_for_down_payment'},
          [
            {
              'status': 'waiting_for_down_payment',
              'initialPaymentReview': {'schemaVersion': 1},
            },
          ],
          now,
        ),
        paymentVerificationRequiredLabel,
      );
      expect(
        bookingLifecycleMessage(paymentVerificationRequiredLabel),
        paymentVerificationRequiredMessage,
      );
    });
  });

  group('PaymentRequiredScreen expiration & review parity', () {
    testWidgets(
      'renders verified expiration card, hides checkout, and offers new request CTA',
      (tester) async {
        tester.view.physicalSize = const Size(900, 1400);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final expiredRequest = _readRequest(
          _requestData(
            status: 'expired',
            extra: {
              'initialPaymentExpirationReason':
                  'no_attempt_original_deadline_elapsed',
            },
          ),
          mainEventStatus: 'expired',
        );
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: PaymentRequiredScreen(
              booking: _sampleBooking(status: 'expired'),
              loadRequests: () async => [expiredRequest],
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Payment expired'), findsAtLeastNWidgets(1));
        expect(
          find.text('Payment expired — Submit a new booking request'),
          findsOneWidget,
        );
        expect(
          find.textContaining('The previous reservation is no longer valid.'),
          findsOneWidget,
        );
        expect(find.text('Submit a new booking request'), findsOneWidget);
        expect(find.text('Initial payment deadline'), findsNothing);
        expect(find.textContaining('Pay deposit'), findsNothing);
        expect(find.textContaining('Pay full'), findsNothing);
      },
    );

    testWidgets(
      'renders verification required card without saying expired or showing checkout',
      (tester) async {
        tester.view.physicalSize = const Size(900, 1400);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final reviewRequest = _readRequest(
          _requestData(
            status: 'waiting_for_down_payment',
            extra: {'initialPaymentReview': {'schemaVersion': 1}},
          ),
        );
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: PaymentRequiredScreen(
              booking: _sampleBooking(),
              loadRequests: () async => [reviewRequest],
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('Payment verification required — Contact support'),
          findsAtLeastNWidgets(1),
        );
        expect(
          find.textContaining('Do not start another payment for this request.'),
          findsOneWidget,
        );
        expect(find.textContaining('Payment expired'), findsNothing);
        expect(find.text('Initial payment deadline'), findsNothing);
        expect(find.textContaining('Pay deposit'), findsNothing);
      },
    );

    testWidgets(
      'surfaces initial_payment_reservation_unavailable time-conflict copy on checkout error',
      (tester) async {
        tester.view.physicalSize = const Size(900, 1400);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final activeRequest = _readRequest(
          _requestData(
            deadline: '2099-10-25T06:00:00.000Z',
            extra: {'eventStartAt': _stamp('2099-11-25T02:00:00.000Z')},
          ),
          now: DateTime.utc(2026, 10, 25, 1),
        );
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: PaymentRequiredScreen(
              booking: _sampleBooking(),
              loadRequests: () async => [activeRequest],
              createSession: ({required providerRequestId, required paymentChoice}) async {
                throw FirebaseFunctionsException(
                  code: 'failed-precondition',
                  message: 'Reservation conflict',
                  details: const {
                    'reason': 'initial_payment_reservation_unavailable',
                    'issues': [
                      {
                        'code': 'TIME_CONFLICT',
                        'message': 'Another booking holds this time slot.',
                      },
                    ],
                  },
                );
              },
            ),
          ),
        );
        await tester.pumpAndSettle();

        final payButton = find.textContaining('Pay deposit');
        await tester.scrollUntilVisible(payButton, 200);
        await tester.tap(payButton);
        await tester.pumpAndSettle();

        expect(
          find.textContaining(
            'Another booking holds this time slot. Choose another event time',
          ),
          findsOneWidget,
        );
      },
    );
  });

  group('BookingDetailsScreen & IndependentBookingDetails expiration parity', () {
    testWidgets(
      'PaymentDetailsCard shows initial payment deadline for unpaid accepted booking',
      (tester) async {
        final activeRequest = _readRequest(
          _requestData(deadline: '2026-10-25T06:00:00.000Z'),
        );
        final booking = _sampleBooking(status: 'waiting_for_down_payment');
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: SingleChildScrollView(
                child: PaymentDetailsCard(
                  booking: booking,
                  paymentRequestsFuture: Future.value([activeRequest]),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Initial payment deadline'), findsOneWidget);
        expect(find.text('Oct 25, 2026 · 2:00 PM'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'BookingDetailsScreen overview, PaymentDetailsCard, and ActionButtons enforce Payment expired parity',
      (tester) async {
        final expiredMap = _requestData(
          status: 'expired',
          extra: {
            'initialPaymentExpirationReason':
                'no_attempt_original_deadline_elapsed',
          },
        );
        final expiredRequest = _readRequest(
          expiredMap,
          mainEventStatus: 'expired',
        );
        final booking = _sampleBooking(status: 'expired');

        // 1. BookingDetailsScreen top overview shows Payment expired lifecycle status
        // and BookingTimelineCard formats the initial_payment_expired entry.
        await tester.pumpWidget(
          BookingLifecycleScope(
            source: (_) =>
                Stream.value(_Snapshot([_Doc('request_expiration_1', expiredMap)])),
            child: MaterialApp(
              theme: AppTheme.light,
              home: BookingDetailsScreen(
                bookingId: booking.id,
                bookingStream: Stream.value(booking),
                timelineStream: Stream.value(
                  _Snapshot([
                    _Doc('tl_expired', {
                      'type': 'initial_payment_expired',
                      'description':
                          'Initial payment window passed without payment.',
                      'createdAt': _stamp('2026-10-25T06:01:00.000Z'),
                    }),
                  ]),
                ),
                paymentRequestsFuture: Future.value([expiredRequest]),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Payment expired'), findsAtLeastNWidgets(1));
        expect(find.text('1 update · Payment window expired'), findsOneWidget);
        expect(
          find.text('Initial payment window passed without payment.'),
          findsNothing,
        );
        await tester.tap(find.byKey(const Key('booking_timeline_toggle')));
        await tester.pumpAndSettle();
        expect(
          find.text('Initial payment window passed without payment.'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);

        // 2. PaymentDetailsCard shows verified expiration card with new-request CTA,
        // and ActionButtons hides Cancellation options and Manage Payments.
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: SingleChildScrollView(
                child: Column(
                  children: [
                    PaymentDetailsCard(
                      booking: booking,
                      paymentRequestsFuture: Future.value([expiredRequest]),
                    ),
                    ActionButtons(
                      booking: booking,
                      paymentRequestsFuture: Future.value([expiredRequest]),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('Payment expired — Submit a new booking request'),
          findsOneWidget,
        );
        expect(find.text('Submit a new booking request'), findsOneWidget);
        await tester.tap(find.byKey(const Key('booking_actions_toggle')));
        await tester.pumpAndSettle();
        expect(find.text('Chat with Provider'), findsOneWidget);
        expect(find.text('Cancellation options'), findsNothing);
        expect(find.text('Manage Payments'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'PaymentDetailsCard renders verification required notice without saying expired',
      (tester) async {
        final reviewRequest = _readRequest(
          _requestData(
            status: 'waiting_for_down_payment',
            extra: {'initialPaymentReview': {'schemaVersion': 1}},
          ),
        );
        final booking = _sampleBooking(status: 'waiting_for_down_payment');

        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: SingleChildScrollView(
                child: PaymentDetailsCard(
                  booking: booking,
                  paymentRequestsFuture: Future.value([reviewRequest]),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('Payment verification required — Contact support'),
          findsOneWidget,
        );
        expect(
          find.textContaining('Do not start another payment for this request.'),
          findsOneWidget,
        );
        expect(find.textContaining('Payment expired'), findsNothing);
        expect(find.text('Initial payment deadline'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'IndependentBookingDetails renders expired card without Cancellation options while keeping sibling active',
      (tester) async {
        final parentBooking = BookingModel.fromDoc(
          _Doc('event_multi_1', {
            'mainEventId': 'event_multi_1',
            'bookingId': 'event_multi_1',
            'bookingCode': 'BK-MULTI1',
            'customerId': 'customer_1',
            'providerId': 'provider_catering',
            'providerBusinessName': 'Caterer One',
            'packageId': 'package_catering',
            'packageName': 'Grand Buffet',
            'eventType': 'Wedding',
            'eventDate': _stamp('2026-11-25T02:00:00.000Z'),
            'eventTime': '10:00',
            'eventEndTime': '14:00',
            'eventLocation': 'Ormoc City',
            'eventAddress': 'Main Street',
            'status': 'needs_provider_replacement',
            'paymentStatus': 'unpaid',
            'packagePrice': 50000,
            'addOnsTotal': 10000,
            'totalAmount': 60000,
            'packageAssignmentVersion': 2,
            'providerRequestIds': ['request_catering', 'request_photo'],
            'providerAssignments': [
              {
                'kind': 'catering_package',
                'providerRequestId': 'request_catering',
                'providerId': 'provider_catering',
                'packageId': 'package_catering',
                'amount': 50000,
              },
              {
                'kind': 'marketplace_service',
                'providerRequestId': 'request_photo',
                'providerId': 'provider_photo',
                'serviceId': 'service_photo',
                'packageId': null,
                'amount': 10000,
              },
            ],
          }),
        );

        final expiredCatering = {
          'providerRequestId': 'request_catering',
          'mainEventId': 'event_multi_1',
          'bookingId': 'event_multi_1',
          'customerId': 'customer_1',
          'providerId': 'provider_catering',
          'providerBusinessName': 'Caterer One',
          'packageId': 'package_catering',
          'packageName': 'Grand Buffet',
          'type': 'catering',
          'amount': 50000,
          'status': 'expired',
          'paymentStatus': 'unpaid',
          'initialPaymentExpirationReason':
              'no_attempt_original_deadline_elapsed',
          'services': [
            {
              'serviceId': 'package_catering',
              'name': 'Grand Buffet',
              'category': 'catering_package',
              'price': 50000,
            },
          ],
        };

        final waitingPhoto = {
          'providerRequestId': 'request_photo',
          'mainEventId': 'event_multi_1',
          'bookingId': 'event_multi_1',
          'customerId': 'customer_1',
          'providerId': 'provider_photo',
          'providerBusinessName': 'Bright Photo',
          'serviceId': 'service_photo',
          'type': 'addon',
          'amount': 10000,
          'status': 'waiting_for_down_payment',
          'paymentStatus': 'unpaid',
          'acceptedAt': _stamp('2026-10-25T00:00:00.000Z'),
          'eventStartAt': _stamp('2026-11-25T02:00:00.000Z'),
          'initialPaymentDeadlinePolicyVersion': 4,
          'initialPaymentDeadlineAt': _stamp('2026-10-25T06:00:00.000Z'),
          'expiresAt': _stamp('2026-10-25T06:00:00.000Z'),
          'financialSnapshot': {
            'schemaVersion': 1,
            'currency': 'PHP',
            'grossAmountInCentavos': 1000000,
            'requiredUpfrontAmountInCentavos': 1000000,
            'remainingBalanceInCentavos': 0,
          },
          'services': [
            {
              'serviceId': 'service_photo',
              'name': 'Wedding Photography',
              'category': 'Photography',
              'price': 10000,
            },
          ],
        };

        await tester.pumpWidget(
          BookingLifecycleScope(
            source: (_) => Stream.value(
              _Snapshot([
                _Doc('request_catering', expiredCatering),
                _Doc('request_photo', waitingPhoto),
              ]),
            ),
            child: MaterialApp(
              theme: AppTheme.light,
              home: Scaffold(
                body: SingleChildScrollView(
                  child: IndependentBookingDetails(booking: parentBooking),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final cateringCard = find.byKey(
          const ValueKey('provider-request-request_catering'),
        );
        final photoCard = find.byKey(
          const ValueKey('provider-request-request_photo'),
        );

        expect(
          find.descendant(
            of: cateringCard,
            matching: find.text(
              'Payment expired — Submit a new booking request',
            ),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: cateringCard,
            matching: find.text('Cancellation options'),
          ),
          findsNothing,
        );

        expect(
          find.descendant(
            of: photoCard,
            matching: find.text('Initial payment deadline'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: photoCard,
            matching: find.text('Oct 25, 2026 · 2:00 PM'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: photoCard,
            matching: find.text('Cancellation options'),
          ),
          findsOneWidget,
        );
      },
    );
  });
}
