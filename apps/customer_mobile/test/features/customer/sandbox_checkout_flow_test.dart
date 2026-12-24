import 'dart:convert';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:crypto/crypto.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/payment_required_screen.dart';
import 'package:feasta/features/customer/sandbox_checkout_screen.dart';
import 'package:feasta/shared/models/customer_payment_request.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

// ignore: subtype_of_sealed_class
class _FakeRequestDoc extends Fake
    implements DocumentSnapshot<Map<String, dynamic>> {
  _FakeRequestDoc(this._id, this._data);

  final String _id;
  final Map<String, dynamic> _data;

  @override
  String get id => _id;

  @override
  bool get exists => true;

  @override
  Map<String, dynamic>? data() => _data;
}

String _paymentId(String requestId, CustomerPaymentChoice choice) =>
    'payment_${sha256.convert(utf8.encode('provider-request:$requestId:payment-choice:${choice.apiValue}:v1')).toString().substring(0, 32)}';

BookingModel _weddingBooking({String status = 'waiting_for_down_payment'}) {
  return BookingModel(
    id: 'booking_wedding_1',
    bookingCode: 'BK-B3E5ED2822',
    customerId: 'customer-1',
    providerId: 'provider-1',
    providerRequestIds: const ['req_wedding_1'],
    packageId: 'pkg-1',
    customerFirstName: 'Pia',
    customerLastName: 'Customer',
    customerEmail: 'pia@example.com',
    customerPhoneNumber: '+639171234567',
    providerBusinessName: 'bagong business',
    packageName: 'Filipino Wedding Buffet',
    eventType: 'wedding',
    eventDate: DateTime(2027, 1, 15),
    eventTime: '14:00',
    eventEndTime: '18:00',
    guestCount: 150,
    eventLocation: 'Ormoc City',
    eventAddress: 'Ormoc City, Leyte',
    selectedFoods: const [],
    selectedDecorations: const [],
    selectedFurniture: const [],
    selectedAddOns: const [],
    willArrangeOwnAddOns: false,
    customerArrangedAddOnsNote: '',
    specialRequest: '',
    packagePrice: 33750,
    addOnsTotal: 0,
    totalAmount: 33817.50,
    downPaymentPercentage: 100,
    downPaymentAmount: 33817.50,
    remainingBalance: 0,
    status: status,
    paymentStatus: 'unpaid',
    cancellationStatus: 'none',
    refundStatus: 'none',
    refundAmount: 0,
    refundPercentage: 0,
    recoveryStatus: 'none',
    originalProviderId: 'provider-1',
    currentProviderId: 'provider-1',
    rejectedByProviderIds: const [],
  );
}

Map<String, dynamic> _providerRequestMap({
  required String status,
  required String paymentStatus,
  required String? settlementStatus,
  bool hasInitialPointer = false,
}) {
  final acceptedAt = DateTime.utc(2026, 12, 10, 12);
  final deadline = DateTime.utc(2027, 1, 10, 12);
  final eventStart = DateTime.utc(2027, 1, 15, 6);
  final pid = _paymentId('req_wedding_1', CustomerPaymentChoice.full);

  return {
    'mainEventId': 'booking_wedding_1',
    'bookingId': 'booking_wedding_1',
    'providerId': 'provider-1',
    'providerBusinessName': 'bagong business',
    'packageName': 'Filipino Wedding Buffet',
    'status': status,
    'paymentStatus': paymentStatus,
    'amount': 33817.50,
    'platformCommissionModel': 'customer_paid_flat_v1',
    'serviceSubtotalInCentavos': 3375000,
    'platformFeeInCentavos': 6750,
    'acceptedAt': Timestamp.fromDate(acceptedAt),
    'expiresAt': Timestamp.fromDate(deadline),
    'initialPaymentDeadlinePolicyVersion': 4,
    'initialPaymentDeadlineAt': Timestamp.fromDate(deadline),
    'eventStartAt': Timestamp.fromDate(eventStart),
    'financialSnapshot': {
      'schemaVersion': 1,
      'currency': 'PHP',
      'grossAmountInCentavos': 3381750,
      'requiredUpfrontAmountInCentavos': 3381750,
      'remainingBalanceInCentavos': 0,
      'platformCommissionModel': 'customer_paid_flat_v1',
      'serviceSubtotalInCentavos': 3375000,
      'platformCommissionTotalInCentavos': 6750,
    },
    'initialPaymentEligibilitySchemaVersion': 3,
    'initialPaymentEligibility': {
      'mode': 'full_only',
      'reason': 'package_full_payment',
      'depositEligible': false,
      'depositAllowed': true,
      'depositMinimumNoticeHours': null,
      'authorityTimeSource': 'booking_submission',
      'submittedAt': Timestamp.fromDate(acceptedAt),
      'evaluatedAt': Timestamp.fromDate(acceptedAt),
    },
    if (hasInitialPointer) ...{
      'initialPaymentChoice': 'full',
      'initialPaymentId': pid,
      'paymentId': pid,
      'settlementSchemaVersion': 1,
      'settlementStatus': settlementStatus,
      'grossSettledAmountInCentavos': 0,
      'outstandingAmountInCentavos': 3381750,
    },
  };
}

void main() {
  test('repository defines completeSandboxMockCheckout callable', () {
    final source = File(
      'lib/features/authentication/data/repositories/feasta_repository.dart',
    ).readAsStringSync();
    expect(source, contains("'completeSandboxMockCheckout'"));
    expect(source, contains("'paymentId': normalizedPaymentId"));
    expect(source, contains("'outcome': outcome"));
    expect(source, contains("'paymentMethod': paymentMethod"));
  });

  test('payment_processing request exposes resumableProcessingOption without altering checkoutOptions', () {
    final doc = _FakeRequestDoc(
      'req_wedding_1',
      _providerRequestMap(
        status: 'payment_processing',
        paymentStatus: 'processing',
        settlementStatus: 'initial_payment_processing',
        hasInitialPointer: true,
      ),
    );
    final request = CustomerProviderPaymentRequest.fromDoc(
      doc,
      mainEventStatus: 'payment_processing',
      now: DateTime.utc(2026, 12, 11),
    );

    expect(request.checkoutOptions, isEmpty);
    expect(request.canStartCheckout, isFalse);
    expect(request.canResumeProcessingCheckout, isTrue);
    expect(request.resumableProcessingOption?.choice, CustomerPaymentChoice.full);
    expect(request.resumableProcessingOption?.amountInCentavos, 3381750);
  });

  testWidgets(
    'PaymentRequiredScreen opens in-app SandboxCheckoutScreen and completes payment via Maya',
    (tester) async {
      final booking = _weddingBooking();
      final doc = _FakeRequestDoc(
        'req_wedding_1',
        _providerRequestMap(
          status: 'waiting_for_down_payment',
          paymentStatus: 'unpaid',
          settlementStatus: null,
          hasInitialPointer: false,
        ),
      );
      final request = CustomerProviderPaymentRequest.fromDoc(
        doc,
        mainEventStatus: booking.status,
        now: DateTime.utc(2026, 12, 11),
      );
      final expectedPaymentId = _paymentId(
        'req_wedding_1',
        CustomerPaymentChoice.full,
      );
      final completedCalls = <Map<String, String>>[];
      var authorizedCallbackFired = false;

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: PaymentRequiredScreen(
            booking: booking,
            loadRequests: () async => [request],
            createSession: ({
              required String providerRequestId,
              required CustomerPaymentChoice paymentChoice,
            }) async => (
              paymentId: expectedPaymentId,
              checkoutUrl:
                  'https://feasta-web.vercel.app/customer/payments/sandbox-checkout?paymentId=$expectedPaymentId&attemptId=attempt_12345678',
              providerRequestId: providerRequestId,
              bookingId: booking.id,
            ),
            completeSandboxCheckout: ({
              required String paymentId,
              required String outcome,
              required String paymentMethod,
            }) async {
              completedCalls.add({
                'paymentId': paymentId,
                'outcome': outcome,
                'paymentMethod': paymentMethod,
              });
              return (
                paymentId: paymentId,
                bookingId: booking.id,
                providerRequestId: request.id,
                outcome: outcome,
                applied: true,
                duplicate: false,
              );
            },
            onSandboxAuthorized: () {
              authorizedCallbackFired = true;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      Future<void> tapScrollable(Finder finder) async {
        if (finder.evaluate().isEmpty) {
          await tester.scrollUntilVisible(
            finder,
            150,
            scrollable: find.byType(Scrollable).last,
          );
        }
        await tester.ensureVisible(finder);
        await tester.pumpAndSettle();
        await tester.tap(finder);
        await tester.pumpAndSettle();
      }

      await tapScrollable(find.text('Pay in full · ₱33,817.50'));

      expect(find.byType(SandboxCheckoutScreen), findsOneWidget);
      expect(find.text('Sandbox Test Mode · No Real Charge'), findsOneWidget);
      expect(find.text('Simulate failed payment'), findsNothing);
      expect(find.text('₱33,750.00'), findsOneWidget);
      expect(find.text('₱67.50'), findsOneWidget);
      expect(find.text('₱33,817.50'), findsOneWidget);

      await tapScrollable(find.text('Maya (Sandbox)'));
      await tapScrollable(find.text('Authorize test payment (₱33,817.50)'));

      expect(authorizedCallbackFired, isTrue);
      expect(completedCalls, [
        {
          'paymentId': expectedPaymentId,
          'outcome': 'paid',
          'paymentMethod': 'paymaya',
        },
      ]);
    },
  );

  testWidgets(
    'PaymentRequiredScreen lets customer resume a payment_processing session into SandboxCheckoutScreen',
    (tester) async {
      tester.view.physicalSize = const Size(360, 780);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final booking = _weddingBooking(status: 'payment_processing');
      final doc = _FakeRequestDoc(
        'req_wedding_1',
        _providerRequestMap(
          status: 'payment_processing',
          paymentStatus: 'processing',
          settlementStatus: 'initial_payment_processing',
          hasInitialPointer: true,
        ),
      );
      final request = CustomerProviderPaymentRequest.fromDoc(
        doc,
        mainEventStatus: booking.status,
        now: DateTime.utc(2026, 12, 11),
      );
      final expectedPaymentId = _paymentId(
        'req_wedding_1',
        CustomerPaymentChoice.full,
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: PaymentRequiredScreen(
            booking: booking,
            loadRequests: () async => [request],
            createSession: ({
              required String providerRequestId,
              required CustomerPaymentChoice paymentChoice,
            }) async => (
              paymentId: expectedPaymentId,
              checkoutUrl:
                  'https://feasta-web.vercel.app/customer/payments/sandbox-checkout?paymentId=$expectedPaymentId',
              providerRequestId: providerRequestId,
              bookingId: booking.id,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Payment in progress'), findsOneWidget);
      expect(find.text('No payment due right now'), findsNothing);

      final continueButton = find.text('Continue checkout · ₱33,817.50');
      if (continueButton.evaluate().isEmpty) {
        await tester.scrollUntilVisible(
          continueButton,
          150,
          scrollable: find.byType(Scrollable).last,
        );
      }
      await tester.ensureVisible(continueButton);
      await tester.pumpAndSettle();
      await tester.tap(continueButton);
      await tester.pumpAndSettle();

      expect(find.byType(SandboxCheckoutScreen), findsOneWidget);
      expect(find.text('Authorize test payment (₱33,817.50)'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
