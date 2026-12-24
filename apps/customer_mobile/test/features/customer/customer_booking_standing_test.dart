import 'dart:async';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/booking_attempt_coordinator.dart';
import 'package:feasta/features/customer/customer_booking_standing_banner.dart';
import 'package:feasta/features/customer/customer_booking_standing_client.dart';
import 'package:feasta/features/customer/customer_bookings_controller.dart';
import 'package:feasta/features/customer/customer_bookings_screen.dart';
import 'package:feasta/features/customer/event_list/event_list_submission_controller.dart';
import 'package:feasta/shared/models/customer_event_list.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

CustomerBookingStanding _standing({
  int activeCount = 0,
  CustomerBookingStandingStatus status = CustomerBookingStandingStatus.clear,
  String? restrictionExpiresAt,
  String serverTime = '2026-11-14T03:00:00Z',
}) => CustomerBookingStanding(
  activeCount: activeCount,
  status: status,
  restrictionExpiresAt: restrictionExpiresAt == null
      ? null
      : DateTime.parse(restrictionExpiresAt).toUtc(),
  restrictionExpiresAtIso: restrictionExpiresAt,
  serverTime: DateTime.parse(serverTime).toUtc(),
);

class _MemoryAttemptStore implements BookingAttemptStore {
  final Map<String, String> _data = {};
  @override
  Future<String?> read(String uid) async => _data[uid];
  @override
  Future<void> write(String uid, String value) async {
    _data[uid] = value;
  }
}

class _EmptyBookingsSource implements CustomerBookingsSource {
  @override
  String? get currentUid => 'customer-1';
  @override
  Stream<String?> get accounts => const Stream.empty();
  @override
  Stream<CustomerBookingsPage> watch(String uid, Object? cursor) =>
      Stream.value(const CustomerBookingsPage([], null, false));
}

CustomerEventListEntry _eventEntry(int index) {
  return CustomerEventListEntry(
    providerId: 'provider_0000000$index',
    packageId: 'package_0000000$index',
    providerName: 'Provider $index',
    packageName: 'Package $index',
    configuration: CustomerEventListConfiguration.fromJson({
      'event': {
        'eventType': 'wedding',
        'eventDate': '2027-09-20',
        'eventTime': '18:00',
        'eventEndTime': '22:00',
        'guestCount': 100,
        'eventLocation': 'Ormoc City',
        'eventAddress': 'Ballroom, Ormoc City',
        'specialRequest': '',
      },
      'sharedContractVersion': 2,
      'expectedPackageRevision': 1,
      'serviceTier': 'full_service',
      'orderQuantity': 1,
      'packageThemeId': null,
      'themeChoice': null,
      'customTheme': '',
      'selectedFoods': <String>[],
      'selectedDecorations': <String>[],
      'selectedFurniture': <String>[],
      'foodChoiceSelections': <Map<String, Object?>>[],
      'selectedAddOns': <Map<String, Object?>>[],
      'willArrangeOwnAddOns': false,
      'customerArrangedAddOnsNote': '',
      'estimatedTotal': 1000.0,
      'pricingContext': null,
    }),
  );
}

void main() {
  group('CustomerBookingStanding.fromJson validation', () {
    const clearJson = <String, Object?>{
      'activeCount': 0,
      'status': 'clear',
      'restrictionExpiresAt': null,
      'serverTime': '2026-11-14T03:00:00Z',
    };

    test('parses valid clear, warning, final_warning, and restricted payloads', () {
      final clear = CustomerBookingStanding.fromJson(clearJson);
      expect(clear.status, CustomerBookingStandingStatus.clear);
      expect(clear.activeCount, 0);
      expect(clear.restrictionExpiresAt, isNull);

      final warning = CustomerBookingStanding.fromJson({
        ...clearJson,
        'activeCount': 1,
        'status': 'warning',
      });
      expect(warning.status, CustomerBookingStandingStatus.warning);
      expect(warning.activeCount, 1);

      final finalWarning = CustomerBookingStanding.fromJson({
        ...clearJson,
        'activeCount': 2,
        'status': 'final_warning',
      });
      expect(finalWarning.status, CustomerBookingStandingStatus.finalWarning);
      expect(finalWarning.activeCount, 2);

      final restricted = CustomerBookingStanding.fromJson({
        ...clearJson,
        'activeCount': 0,
        'status': 'restricted',
        'restrictionExpiresAt': '2026-11-21T03:12:34Z',
      });
      expect(restricted.status, CustomerBookingStandingStatus.restricted);
      expect(restricted.activeCount, 0);
      expect(
        restricted.restrictionExpiresAt,
        DateTime.utc(2026, 11, 21, 3, 12, 34),
      );
    });

    final invalidPayloads = <Object?>[
      null,
      <String, Object?>{},
      {...clearJson, 'status': 'unknown'},
      {...clearJson, 'activeCount': 1},
      {...clearJson, 'activeCount': -1},
      {...clearJson, 'activeCount': 4},
      {...clearJson, 'serverTime': 'invalid'},
      {...clearJson, 'restrictionExpiresAt': 'invalid'},
      {...clearJson, 'status': 'warning', 'activeCount': 2},
      {...clearJson, 'status': 'final_warning', 'activeCount': 1},
      {
        ...clearJson,
        'status': 'warning',
        'activeCount': 1,
        'restrictionExpiresAt': '2026-11-21T03:00:00Z',
      },
    ];

    for (var i = 0; i < invalidPayloads.length; i++) {
      test('rejects malformed or inconsistent payload #$i', () {
        expect(
          () => CustomerBookingStanding.fromJson(invalidPayloads[i]),
          throwsFormatException,
        );
      });
    }
  });

  group('customerBookingRestrictionMessage', () {
    test('formats Manila expiry for customer_booking_restricted', () {
      final error = FirebaseFunctionsException(
        code: 'failed-precondition',
        message: 'Restricted',
        details: const {
          'reason': 'customer_booking_restricted',
          'expiresAt': '2026-11-21T03:00:00Z',
        },
      );
      final message = customerBookingRestrictionMessage(error);
      expect(message, isNotNull);
      expect(
        message,
        contains(
          'New bookings are restricted after three verified unpaid booking expirations within 30 days.',
        ),
      );
      expect(message, contains('Nov 21, 2026, 11:00 AM (Manila time)'));
      expect(
        message,
        contains(
          'Existing bookings, permitted payments, messages and support remain available.',
        ),
      );
    });

    test('handles missing expiry without inventing a date', () {
      final error = FirebaseFunctionsException(
        code: 'failed-precondition',
        message: 'Restricted',
        details: const {'reason': 'customer_booking_restricted'},
      );
      final message = customerBookingRestrictionMessage(error);
      expect(message, contains('Contact support for the restriction end date.'));
    });

    test('handles review_required and ignores unrelated errors', () {
      final reviewError = FirebaseFunctionsException(
        code: 'failed-precondition',
        message: 'Review required',
        details: const {
          'reason': 'customer_booking_restriction_review_required',
        },
      );
      expect(
        customerBookingRestrictionMessage(reviewError),
        contains('Booking access requires account support review.'),
      );

      final unrelated = FirebaseFunctionsException(
        code: 'failed-precondition',
        message: 'Other',
        details: const {'reason': 'other_reason'},
      );
      expect(customerBookingRestrictionMessage(unrelated), isNull);
    });
  });

  group('CustomerBookingStandingBanner', () {
    testWidgets('shows loading without inventing standing, then hides clear', (
      tester,
    ) async {
      final completer = Completer<CustomerBookingStanding>();
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: CustomerBookingStandingBanner(
              loader: () => completer.future,
            ),
          ),
        ),
      );

      expect(find.text('Checking booking standing...'), findsOneWidget);
      completer.complete(_standing());
      await tester.pumpAndSettle();

      expect(find.text('Checking booking standing...'), findsNothing);
      expect(find.textContaining('warning'), findsNothing);
      expect(find.textContaining('restricted'), findsNothing);
    });

    testWidgets(
      'first booking warning starts collapsed and expands/collapses on tap',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: SingleChildScrollView(
                child: CustomerBookingStandingBanner(
                  loader: () async => _standing(
                    activeCount: 1,
                    status: CustomerBookingStandingStatus.warning,
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('First booking warning'), findsOneWidget);
        expect(find.textContaining('1 of 3 active strikes'), findsOneWidget);
        expect(
          find.textContaining('Pay within the payment window'),
          findsNothing,
        );
        final collapsedHeight = tester
            .getRect(find.byType(CustomerBookingStandingBanner))
            .height;
        expect(collapsedHeight, lessThan(96));

        await tester.tap(find.byKey(const ValueKey('first-booking-warning-toggle')));
        await tester.pumpAndSettle();

        expect(
          find.textContaining('1 of 3 active strikes in the rolling 30-day period'),
          findsOneWidget,
        );
        expect(
          find.textContaining('Pay within the payment window'),
          findsOneWidget,
        );
        expect(
          find.textContaining(
            'Existing bookings, permitted payments, messages, and support remain available.',
          ),
          findsOneWidget,
        );
        final expandedHeight = tester
            .getRect(find.byType(CustomerBookingStandingBanner))
            .height;
        expect(expandedHeight, greaterThan(collapsedHeight));

        await tester.tap(find.text('First booking warning'));
        await tester.pumpAndSettle();

        expect(
          find.textContaining('Pay within the payment window'),
          findsNothing,
        );
        expect(
          tester.getRect(find.byType(CustomerBookingStandingBanner)).height,
          closeTo(collapsedHeight, 0.5),
        );
      },
    );

    testWidgets('shows final warning expanded for 2 active strikes', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: CustomerBookingStandingBanner(
              loader: () async => _standing(
                activeCount: 2,
                status: CustomerBookingStandingStatus.finalWarning,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Final booking warning'), findsOneWidget);
      expect(find.textContaining('2 of 3 active strikes'), findsOneWidget);
      expect(
        find.textContaining('One more qualifying strike'),
        findsOneWidget,
      );
      expect(
        find.textContaining(
          'Existing bookings, permitted payments, messages, and support remain available.',
        ),
        findsOneWidget,
      );
    });

    testWidgets(
      'shows restriction independently of active count and formats exact Manila expiry',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: CustomerBookingStandingBanner(
                loader: () async => _standing(
                  activeCount: 0,
                  status: CustomerBookingStandingStatus.restricted,
                  restrictionExpiresAt: '2026-11-21T03:12:34Z',
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('New bookings temporarily restricted'),
          findsOneWidget,
        );
        expect(
          find.textContaining(
            'Three qualifying unpaid booking strikes triggered a seven-day restriction',
          ),
          findsOneWidget,
        );
        expect(
          find.textContaining('Restriction ends November 21, 2026 at 11:12:34 AM GMT+8.'),
          findsOneWidget,
        );
      },
    );

    testWidgets('handles missing expiry without inventing an end date', (
      tester,
    ) async {
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: CustomerBookingStandingBanner(
              loader: () async => _standing(
                status: CustomerBookingStandingStatus.restricted,
                restrictionExpiresAt: null,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.textContaining('restriction end time is unavailable'),
        findsOneWidget,
      );
    });

    testWidgets('offers retry on failure and never claims clear standing', (
      tester,
    ) async {
      var calls = 0;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: CustomerBookingStandingBanner(
              loader: () async {
                calls++;
                if (calls == 1) throw Exception('offline');
                return _standing();
              },
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Retry standing check'), findsOneWidget);
      await tester.tap(find.text('Retry standing check'));
      await tester.pumpAndSettle();

      expect(calls, 2);
      expect(find.text('Retry standing check'), findsNothing);
    });

    testWidgets(
      'refreshes expired restrictions using server time and cancels timers on dispose',
      (tester) async {
        var calls = 0;
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: CustomerBookingStandingBanner(
                loader: () async {
                  calls++;
                  if (calls == 1) {
                    return _standing(
                      status: CustomerBookingStandingStatus.restricted,
                      serverTime: '2026-11-14T03:00:00Z',
                      restrictionExpiresAt: '2026-11-14T03:00:01Z',
                    );
                  }
                  return _standing();
                },
              ),
            ),
          ),
        );
        await tester.pump();
        expect(
          find.text('New bookings temporarily restricted'),
          findsOneWidget,
        );

        await tester.pump(const Duration(seconds: 1));
        await tester.pump();
        expect(calls, 2);
        expect(find.text('New bookings temporarily restricted'), findsNothing);

        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump(const Duration(seconds: 60));
        expect(calls, 2);
      },
    );

    testWidgets(
      'does not display a restriction already expired at server time',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: CustomerBookingStandingBanner(
                loader: () async => _standing(
                  status: CustomerBookingStandingStatus.restricted,
                  serverTime: '2026-11-14T03:00:00Z',
                  restrictionExpiresAt: '2026-11-14T03:00:00Z',
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Retry standing check'), findsOneWidget);
        expect(find.text('New bookings temporarily restricted'), findsNothing);
      },
    );

    testWidgets(
      'does not retain an expired restriction when its expiry refresh fails',
      (tester) async {
        var calls = 0;
        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: CustomerBookingStandingBanner(
                loader: () async {
                  calls++;
                  if (calls == 1) {
                    return _standing(
                      status: CustomerBookingStandingStatus.restricted,
                      serverTime: '2026-11-14T03:00:00Z',
                      restrictionExpiresAt: '2026-11-14T03:00:01Z',
                    );
                  }
                  throw Exception('offline');
                },
              ),
            ),
          ),
        );
        await tester.pump();
        await tester.pump(const Duration(seconds: 1));
        await tester.pump();

        expect(find.text('New bookings temporarily restricted'), findsNothing);
        expect(find.textContaining('unavailable'), findsOneWidget);
      },
    );

    testWidgets('polls for new strikes while open and refreshes on resume', (
      tester,
    ) async {
      var calls = 0;
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: Scaffold(
            body: CustomerBookingStandingBanner(
              loader: () async {
                calls++;
                if (calls == 1) return _standing();
                if (calls == 2) {
                  return _standing(
                    activeCount: 1,
                    status: CustomerBookingStandingStatus.warning,
                  );
                }
                return _standing();
              },
            ),
          ),
        ),
      );
      await tester.pump();
      expect(find.text('First booking warning'), findsNothing);

      await tester.pump(const Duration(seconds: 60));
      await tester.pump();
      expect(find.text('First booking warning'), findsOneWidget);

      tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
      await tester.pump();
      await tester.pump();
      expect(calls, 3);
      expect(find.text('First booking warning'), findsNothing);
    });

    testWidgets(
      'renders overflow-free at 320px width and 2.0x text scale inside CustomerBookingsScreen',
      (tester) async {
        tester.view.physicalSize = const Size(320, 740);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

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
              body: CustomerBookingsScreen(
                source: _EmptyBookingsSource(),
                standingLoader: () async => _standing(
                  activeCount: 2,
                  status: CustomerBookingStandingStatus.finalWarning,
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Final booking warning'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'collapsible first booking warning renders overflow-free at 320px and 2.0x text scale',
      (tester) async {
        tester.view.physicalSize = const Size(320, 740);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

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
              body: CustomerBookingsScreen(
                source: _EmptyBookingsSource(),
                standingLoader: () async => _standing(
                  activeCount: 1,
                  status: CustomerBookingStandingStatus.warning,
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('First booking warning'), findsOneWidget);
        expect(tester.takeException(), isNull);

        await tester.tap(
          find.byKey(const ValueKey('first-booking-warning-toggle')),
        );
        await tester.pumpAndSettle();

        expect(
          find.textContaining('Pay within the payment window'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('EventListSubmissionController restriction handling', () {
    test(
      'surfaces Manila restriction copy while retaining pending recovery safeguard',
      () async {
        final store = _MemoryAttemptStore();
        final controller = EventListSubmissionController(
          uid: 'customer-1',
          isCurrent: () => true,
          store: store,
          call: (name, data) async {
            if (name == 'getMultiProviderBookingDisclosures') {
              return {
                'agreements': [
                  {
                    'providerId': 'provider_00000001',
                    'grossAmountInCentavos': 100000,
                  },
                  {
                    'providerId': 'provider_00000002',
                    'grossAmountInCentavos': 100000,
                  },
                ],
                'refundPolicies': {
                  'rolloutMode': 'off',
                  'acknowledgementsRequired': false,
                  'policies': [],
                },
              };
            }
            if (name == 'submitMultiProviderBookingRequest') {
              throw FirebaseFunctionsException(
                code: 'failed-precondition',
                message: 'Restricted',
                details: const {
                  'reason': 'customer_booking_restricted',
                  'expiresAt': '2026-11-21T03:00:00Z',
                },
              );
            }
            throw StateError('Unexpected callable $name');
          },
        );
        addTearDown(controller.dispose);

        await controller.prepare([_eventEntry(1), _eventEntry(2)]);
        expect(controller.ready, isTrue);

        await controller.submit();
        expect(controller.pending, isTrue);
        expect(
          controller.message,
          contains('New bookings are restricted after three verified unpaid booking expirations'),
        );
        expect(
          controller.message,
          contains('Nov 21, 2026, 11:00 AM (Manila time)'),
        );
      },
    );
  });
}
