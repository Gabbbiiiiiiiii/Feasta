import 'package:feasta/features/customer/customer_booking_change_client.dart';
import 'package:feasta/features/customer/customer_booking_change_status_card.dart';
import 'package:feasta/features/customer/customer_cancellation_attempt_store.dart';
import 'package:feasta/features/customer/customer_cancellation_dialog.dart';
import 'package:feasta/features/customer/customer_payment_history_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

class _MemoryAttemptStore implements CancellationAttemptStore {
  @override
  Future<CancellationAttempt?> read({
    required String uid,
    required String providerRequestId,
  }) async => null;

  @override
  Future<void> save(CancellationAttempt attempt) async {}
}

void main() {
  testWidgets(
    'Phase 5 Finding 7: mobile booking change card renders full rescheduling audit history',
    (tester) async {
      final status = BookingChangeStatusModel.fromMap({
        'providerRequestId': 'req_001',
        'mainEventId': 'evt_001',
        'providerId': 'prov_001',
        'providerName': 'Casa Fiesta Catering',
        'serviceTier': 'full_service',
        'isMultiProvider': false,
        'eligible': true,
        'approvedChangeCount': 1,
        'maxApprovedChanges': 2,
        'remainingChangesAllowed': 1,
        'currentDetails': {
          'eventDate': '2026-12-27',
          'eventTime': '16:00',
          'eventEndTime': '20:00',
          'eventLocation': 'Ormoc City',
          'eventAddress': '123 Real St',
          'specialRequest': '',
        },
        'providerServiceAreas': ['Ormoc City'],
        'activeRequest': null,
        'latestRequest': {
          'id': 'bchg_1',
          'providerRequestId': 'req_001',
          'mainEventId': 'evt_001',
          'providerId': 'prov_001',
          'customerName': 'Ana Reyes',
          'status': 'approved',
          'reason': 'Guests arriving one week later.',
          'changedFields': ['eventDate'],
          'previousDetails': {
            'eventDate': '2026-12-20',
            'eventTime': '16:00',
            'eventEndTime': '20:00',
            'eventLocation': 'Ormoc City',
            'eventAddress': '123 Real St',
            'specialRequest': '',
          },
          'requestedDetails': {
            'eventDate': '2026-12-27',
            'eventTime': '16:00',
            'eventEndTime': '20:00',
            'eventLocation': 'Ormoc City',
            'eventAddress': '123 Real St',
            'specialRequest': '',
          },
          'reviewedByName': 'Casa Fiesta Catering',
          'updatedBookingStatus': 'confirmed',
          'submittedAt': '2026-12-10T02:00:00.000Z',
          'reviewedAt': '2026-12-10T05:30:00.000Z',
        },
        'history': [
          {
            'id': 'bchg_1',
            'providerRequestId': 'req_001',
            'mainEventId': 'evt_001',
            'providerId': 'prov_001',
            'customerName': 'Ana Reyes',
            'status': 'approved',
            'reason': 'Guests arriving one week later.',
            'changedFields': ['eventDate'],
            'previousDetails': {
              'eventDate': '2026-12-20',
              'eventTime': '16:00',
              'eventEndTime': '20:00',
              'eventLocation': 'Ormoc City',
              'eventAddress': '123 Real St',
              'specialRequest': '',
            },
            'requestedDetails': {
              'eventDate': '2026-12-27',
              'eventTime': '16:00',
              'eventEndTime': '20:00',
              'eventLocation': 'Ormoc City',
              'eventAddress': '123 Real St',
              'specialRequest': '',
            },
            'reviewedByName': 'Casa Fiesta Catering',
            'updatedBookingStatus': 'confirmed',
            'submittedAt': '2026-12-10T02:00:00.000Z',
            'reviewedAt': '2026-12-10T05:30:00.000Z',
          },
        ],
      });

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: CustomerBookingChangeStatusCard(
                providerRequestId: 'req_001',
                isConfirmed: true,
                loadStatus: (_) async => status,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Rescheduling & change history (1)'), findsOneWidget);
      await tester.tap(find.text('Rescheduling & change history (1)'));
      await tester.pumpAndSettle();

      expect(find.textContaining('Ana Reyes'), findsOneWidget);
      expect(
        find.textContaining('Guests arriving one week later.'),
        findsOneWidget,
      );
      expect(find.textContaining('Original date: December 20, 2026'), findsOneWidget);
      expect(find.textContaining('Requested date: December 27, 2026'), findsOneWidget);
      expect(find.textContaining('Updated booking status: Confirmed'), findsOneWidget);
    },
  );

  testWidgets(
    'Phase 5 Finding 8: cancellation dialog shows inline errorText when reason is under 5 chars',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CustomerCancellationDialog(
              providerRequestId: 'req_cancel_01',
              providerName: 'Casa Fiesta',
              serviceName: 'Fiesta Buffet',
              attemptStore: _MemoryAttemptStore(),
              currentCustomerUid: () => 'cust_1',
              loadOptions: (_) async => {
                'providerRequestId': 'req_cancel_01',
                'cancellationAllowed': true,
                'reasonCode': 'ALLOWED',
                'activeCancellation': null,
                'policy': null,
                'refundPreview': null,
              },
              loadStatus: (_) async => {
                'providerRequestId': 'req_cancel_01',
                'cancellation': null,
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField), 'no');
      await tester.pump();

      expect(
        find.text(
          'Enter a cancellation reason between 5 and 1,000 characters.',
        ),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'Phase 5 Item 7: CustomerPaymentHistoryScreen displays transactions, references, totals, and filters',
    (tester) async {
      final entries = [
        CustomerPaymentHistoryEntry(
          providerRequestId: 'req_paid_01',
          bookingId: 'evt_01',
          providerName: 'Casa Fiesta Catering',
          serviceName: 'Wedding Buffet',
          paymentStatus: 'paid',
          requestStatus: 'confirmed',
          agreedAmountPesos: 10020,
          paidAmountPesos: 10020,
          remainingBalancePesos: 0,
          paymentReference: 'payment_ref_0001',
          paidAt: DateTime.utc(2026, 12, 10, 2, 0),
          canViewReceipt: true,
        ),
        CustomerPaymentHistoryEntry(
          providerRequestId: 'req_partial_02',
          bookingId: 'evt_02',
          providerName: 'Studio Lens',
          serviceName: 'Photo Coverage',
          paymentStatus: 'partially_paid',
          requestStatus: 'confirmed',
          agreedAmountPesos: 10020,
          paidAmountPesos: 5020,
          remainingBalancePesos: 5000,
          paymentReference: 'payment_ref_0002',
          paidAt: DateTime.utc(2026, 12, 11, 2, 0),
          canViewReceipt: true,
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          home: CustomerPaymentHistoryScreen(
            entriesStream: Stream.value(entries),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Payments & Receipts'), findsOneWidget);
      expect(find.text('Casa Fiesta Catering'), findsOneWidget);
      expect(find.text('Studio Lens'), findsOneWidget);
      expect(find.text('Reference: payment_ref_0001'), findsOneWidget);
      expect(find.text('View receipt'), findsNWidgets(2));

      await tester.tap(find.widgetWithText(ChoiceChip, 'Partially paid'));
      await tester.pumpAndSettle();

      expect(find.text('Studio Lens'), findsOneWidget);
      expect(find.text('Casa Fiesta Catering'), findsNothing);
    },
  );
}
