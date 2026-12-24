import 'package:feasta/features/customer/customer_booking_change_client.dart';
import 'package:feasta/features/customer/customer_booking_change_sheet.dart';
import 'package:feasta/features/customer/customer_booking_change_status_card.dart';
import 'package:feasta/features/customer/widgets/provider_calendar.dart';
import 'package:feasta/shared/models/provider_calendar_month.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

BookingChangeStatusModel _makeStatus({
  BookingChangeRequestModel? activeRequest,
  BookingChangeRequestModel? latestRequest,
  bool eligible = true,
  String serviceTier = 'full_service',
  String eventTime = '18:00',
  String? eventEndTime = '21:00',
}) {
  final current = BookingChangeScheduleDetails(
    eventDate: '2026-12-31',
    eventTime: eventTime,
    eventEndTime: eventEndTime,
    eventLocation: 'Ormoc City',
    eventAddress: '123 Real St',
    specialRequest: '',
  );
  return BookingChangeStatusModel(
    providerRequestId: 'req_confirmed_001',
    mainEventId: 'evt_confirmed_001',
    providerId: 'provider_001',
    providerName: 'Casa Fiesta Catering',
    serviceTier: serviceTier,
    isMultiProvider: false,
    eligible: eligible,
    ineligibleReason: null,
    ineligibleMessage: null,
    approvedChangeCount: 0,
    maxApprovedChanges: 2,
    remainingChangesAllowed: 2,
    currentDetails: current,
    providerServiceAreas: const ['Ormoc City', 'Tacloban City'],
    activeRequest: activeRequest,
    latestRequest: latestRequest,
  );
}

void main() {
  testWidgets(
    'ProviderCalendar with allowUnavailableSelection lets customer pick a booked future date with advisory warning',
    (tester) async {
      final today = DateTime(2026, 12, 11);
      DateTime? chosen;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => ElevatedButton(
                onPressed: () async {
                  chosen = await showModalBottomSheet<DateTime>(
                    context: context,
                    isScrollControlled: true,
                    builder: (_) => ProviderCalendar(
                      providerId: 'provider_001',
                      today: today,
                      allowUnavailableSelection: true,
                      loadMonth: (_, month) async => ProviderCalendarMonth.parse(
                        {
                          'month': month,
                          'dates': const [
                            {'date': '2026-12-30', 'state': 'booked'},
                          ],
                        },
                        month,
                      ),
                    ),
                  );
                },
                child: const Text('Open'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('30'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('currently booked'),
        findsOneWidget,
      );

      await tester.tap(find.text('Use selected date'));
      await tester.pumpAndSettle();

      expect(chosen, DateTime(2026, 12, 30));
    },
  );

  testWidgets(
    'CustomerBookingChangeStatusCard shows declined recovery actions and reassuring copy',
    (tester) async {
      var messageTapped = false;
      const current = BookingChangeScheduleDetails(
        eventDate: '2026-12-31',
        eventTime: '18:00',
        eventEndTime: '21:00',
        eventLocation: 'Ormoc City',
        eventAddress: '123 Real St',
        specialRequest: '',
      );
      const requested = BookingChangeScheduleDetails(
        eventDate: '2026-12-30',
        eventTime: '18:00',
        eventEndTime: '21:00',
        eventLocation: 'Ormoc City',
        eventAddress: '123 Real St',
        specialRequest: '',
      );
      final declined = BookingChangeRequestModel(
        id: 'bchg_decl_1',
        providerRequestId: 'req_confirmed_001',
        mainEventId: 'evt_confirmed_001',
        providerId: 'provider_001',
        status: 'declined',
        reason: 'Accidentally clicked Dec 31 instead of Dec 30.',
        changedFields: const ['eventDate'],
        previousDetails: current,
        requestedDetails: requested,
        declineReason: 'Fully booked on Dec 30.',
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: CustomerBookingChangeStatusCard(
                providerRequestId: 'req_confirmed_001',
                isConfirmed: true,
                loadStatus: (_) async => _makeStatus(latestRequest: declined),
                onMessageProvider: (_) async {
                  messageTapped = true;
                },
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Booking change request declined'), findsOneWidget);
      expect(find.textContaining('Fully booked on Dec 30.'), findsOneWidget);
      expect(
        find.textContaining('original confirmed booking for December 31, 2026 remains active'),
        findsOneWidget,
      );
      expect(find.text('Choose another date'), findsOneWidget);
      expect(find.text('Message Provider'), findsOneWidget);

      await tester.tap(find.text('Message Provider'));
      await tester.pumpAndSettle();
      expect(messageTapped, isTrue);
    },
  );

  testWidgets(
    'CustomerBookingChangeSheet validates required change and reason before submitting',
    (tester) async {
      var submitCalls = 0;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CustomerBookingChangeSheet(
              statusData: _makeStatus(),
              submitChange: ({
                required providerRequestId,
                required reason,
                required requestedChanges,
                required idempotencyKey,
              }) async {
                submitCalls++;
                return BookingChangeSubmissionResult(
                  changeRequest: BookingChangeRequestModel(
                    id: 'bchg_1',
                    providerRequestId: providerRequestId,
                    mainEventId: 'evt_confirmed_001',
                    providerId: 'provider_001',
                    status: 'pending',
                    reason: reason,
                    changedFields: const ['eventDate'],
                    previousDetails: _makeStatus().currentDetails,
                    requestedDetails: _makeStatus().currentDetails,
                  ),
                  advisoryStatus: 'available',
                  advisoryMessage: 'Sent!',
                );
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Submitting without any change shows clear validation message
      await tester.ensureVisible(find.text('Send change request'));
      await tester.tap(find.text('Send change request'));
      await tester.pumpAndSettle();

      expect(
        find.textContaining('Choose a new event date or update at least one event detail'),
        findsOneWidget,
      );
      expect(submitCalls, 0);
    },
  );

  testWidgets(
    'CustomerBookingChangeSheet displays standard 12-hour Manila time instead of military time',
    (tester) async {
      expect(formatManilaClockTime('00:05', includeSuffix: true), '12:05 AM PHT');
      expect(formatManilaClockTime('12:00'), '12:00 PM');
      expect(formatManilaClockTime('18:00'), '6:00 PM');
      expect(
        formatManilaClockTimeRange('18:00', '21:00'),
        '6:00 PM–9:00 PM PHT',
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CustomerBookingChangeSheet(statusData: _makeStatus()),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('6:00 PM–9:00 PM PHT'), findsOneWidget);
      expect(find.textContaining('18:00'), findsNothing);
      expect(find.textContaining('21:00'), findsNothing);

      final expandTile = find.text(
        'Also update time, venue, or notes (optional)',
      );
      await tester.ensureVisible(expandTile);
      await tester.tap(expandTile);
      await tester.pumpAndSettle();

      expect(find.text('Event Start Time'), findsOneWidget);
      expect(find.text('Event End Time'), findsOneWidget);
      expect(find.text('6:00 PM'), findsOneWidget);
      expect(find.text('9:00 PM'), findsOneWidget);
      expect(find.textContaining('18:00'), findsNothing);
      expect(find.textContaining('21:00'), findsNothing);
      expect(
        find.textContaining('Philippine Standard Time (Manila, 12-hour AM/PM)'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'CustomerBookingChangeSheet shows both Estimated Drop-Off Time and end time (to) for drop_off bookings',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CustomerBookingChangeSheet(
              statusData: _makeStatus(
                serviceTier: 'drop_off',
                eventTime: '10:30',
                eventEndTime: '11:00',
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.textContaining('10:30 AM–11:00 AM PHT'), findsOneWidget);

      final expandTile = find.text(
        'Also update time, venue, or notes (optional)',
      );
      await tester.ensureVisible(expandTile);
      await tester.tap(expandTile);
      await tester.pumpAndSettle();

      expect(find.text('Estimated Drop-Off Time'), findsOneWidget);
      expect(find.text('to'), findsOneWidget);
      expect(find.text('10:30 AM'), findsOneWidget);
      expect(find.text('11:00 AM'), findsOneWidget);
      expect(
        find.textContaining('Selected delivery window: 10:30 AM–11:00 AM PHT'),
        findsOneWidget,
      );
    },
  );
}
