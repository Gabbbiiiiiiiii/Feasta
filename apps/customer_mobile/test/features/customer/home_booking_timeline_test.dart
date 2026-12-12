import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/features/authentication/data/repositories/feasta_repository.dart';
import 'package:feasta/features/customer/booking_lifecycle_presentation.dart';
import 'package:feasta/features/customer/customer_bookings_controller.dart';
import 'package:feasta/features/customer/customer_bookings_screen.dart';
import 'package:feasta/features/customer/home_booking_timeline.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import '../../helpers/booking_lifecycle_source.dart';

// ignore: subtype_of_sealed_class
class BookingDoc implements DocumentSnapshot<Map<String, dynamic>> {
  BookingDoc(this.id, this.fields);
  @override
  final String id;
  final Map<String, dynamic> fields;
  @override
  Map<String, dynamic> data() => fields;
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

BookingModel booking(
  String id,
  String status, {
  int day = 15,
  bool deleted = false,
  String eventType = 'Wedding',
  String providerBusinessName = '',
  String eventLocation = '',
  Map<String, dynamic> extra = const {},
}) => BookingModel.fromDoc(
  BookingDoc(id, {
    'status': status,
    'eventDate': Timestamp.fromDate(DateTime.utc(2027, 2, day)),
    'eventTime': '10:00',
    'eventEndTime': '14:00',
    'eventType': eventType,
    if (providerBusinessName.isNotEmpty)
      'providerBusinessName': providerBusinessName,
    if (eventLocation.isNotEmpty) 'eventLocation': eventLocation,
    'isDeleted': deleted,
    ...extra,
  }),
);
void main() {
  test(
    'home excludes terminal, deleted and ended bookings and sorts by schedule',
    () {
      final result = homeActiveBookings([
        booking('later', 'confirmed', day: 20),
        booking('ended', 'in_progress', day: 10),
        booking('completed', 'completed'),
        booking('cancelled', 'cancelled'),
        booking('deleted', 'confirmed', deleted: true),
        booking('pending', 'pending_provider_approval'),
      ], DateTime.utc(2027, 2, 14));
      expect(result.map((b) => b.id), ['later']);
      expect(homeActiveBookings([], DateTime.now()), isEmpty);
    },
  );
  test('home timeline shows confirmed bookings only', () {
    final result = homeActiveBookings([
      booking('pending', 'pending'),
      booking('approval', 'pending_provider_approval'),
      booking('replacement', 'needs_provider_replacement'),
      booking('accepted', 'accepted'),
      booking('waiting', 'waiting_payment'),
      booking('down-payment', 'waiting_for_down_payment'),
      booking('processing', 'payment_processing'),
      booking('confirmed', 'confirmed'),
      booking('in_progress', 'in_progress'),
      booking('cancelled', 'cancelled'),
      booking('rejected', 'rejected'),
      booking('expired', 'expired'),
      booking('completed', 'completed'),
      booking('deleted', 'confirmed', deleted: true),
    ], DateTime.utc(2027, 2, 14));

    expect(result.map((b) => b.id).toList(), ['confirmed', 'in_progress']);
  });
  test('pending and processing payments do not appear confirmed', () {
    expect(homeBookingStage('pending_provider_approval'), -1);
    expect(homeBookingStage('payment_processing'), 0);
    expect(homeBookingStage('confirmed'), 1);
    expect(homeBookingStage('in_progress'), 3);
  });
  test('home upcoming preview keeps only the first three bookings', () {
    final active = [
      for (var day = 15; day <= 20; day++)
        booking('day-$day', 'confirmed', day: day),
    ];
    expect(homeUpcomingPreview(active).map((b) => b.id), [
      'day-15',
      'day-16',
      'day-17',
    ]);
    expect(homeUpcomingPreviewLimit, 3);
  });
  testWidgets('progress card fits a narrow screen with large text', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        home: MediaQuery(
          data: const MediaQueryData(textScaler: TextScaler.linear(2)),
          child: Scaffold(
            body: SingleChildScrollView(
              child: HomeBookingProgressCard(
                booking: booking('active', 'confirmed'),
              ),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Wedding'), findsOneWidget);
    expect(find.byKey(const ValueKey('booking-status-pill')), findsOneWidget);
    expect(find.text('Confirmed'), findsOneWidget);
    expect(find.text('Event journey'), findsNothing);
    expect(find.text('CURRENT REFUND-POLICY STAGE'), findsNothing);
    expect(find.text('View booking details'), findsNothing);
    expect(tester.takeException(), isNull);
  });
  testWidgets('only active cards render with compact status', (tester) async {
    final visible = homeActiveBookings([
      booking('confirmed', 'confirmed'),
      booking('in_progress', 'in_progress'),
      booking('cancelled', 'cancelled'),
      booking('rejected', 'rejected'),
      booking('request', 'pending_provider_approval'),
      booking('accepted', 'accepted'),
      booking('processing', 'payment_processing'),
    ], DateTime.utc(2027, 2, 14));
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: SingleChildScrollView(
            child: Column(
              children: [
                for (final item in visible)
                  HomeBookingProgressCard(booking: item),
              ],
            ),
          ),
        ),
      ),
    );
    expect(find.byType(HomeBookingProgressCard), findsNWidgets(2));
    expect(find.text('Wedding'), findsNWidgets(2));
    expect(find.text('Confirmed'), findsOneWidget);
    expect(find.text('In Progress'), findsOneWidget);
    expect(find.text('Cancelled'), findsNothing);
    expect(find.text('Rejected'), findsNothing);
    expect(find.text('Awaiting provider'), findsNothing);
    expect(find.text('Event journey'), findsNothing);
    expect(tester.takeException(), isNull);
  });
  testWidgets('See all invokes onSeeAll callback when provided', (
    tester,
  ) async {
    var opened = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: HomeBookingTimeline(
            repository: _FakeTimelineRepository([
              booking('active', 'confirmed'),
            ]),
            onSeeAll: () => opened += 1,
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('Upcoming events'), findsOneWidget);
    await tester.tap(find.text('See all'));
    await tester.pump();
    expect(opened, 1);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'See all fallback route wraps CustomerBookingsScreen in a Scaffold without missing Material error',
    (tester) async {
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: HomeBookingTimeline(
              repository: _FakeTimelineRepository([
                booking('active', 'confirmed'),
              ]),
              bookingsSource: _FakeBookingsSource(),
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.tap(find.text('See all'));
      await tester.pumpAndSettle();
      expect(find.byType(CustomerBookingsScreen), findsOneWidget);
      expect(
        tester
            .widget<CustomerBookingsScreen>(find.byType(CustomerBookingsScreen))
            .initialFilter,
        'Upcoming',
      );
      expect(find.text('My Bookings'), findsOneWidget);
      expect(find.byType(TextField), findsOneWidget);
      expect(find.byType(BackButton), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'See all and +1 more arrow open Bookings with the Upcoming tab selected',
    (tester) async {
      final allBookings = [
        for (var i = 0; i < 4; i++)
          booking(
            'upcoming-$i',
            'confirmed',
            day: 15 + i,
            eventType: 'Wedding',
            providerBusinessName: 'Confirmed Caterer $i',
            extra: const {'customerId': 'cust_1'},
          ),
        booking(
          'pending-1',
          'pending',
          day: 25,
          eventType: 'Gala',
          providerBusinessName: 'Pending Caterer',
          extra: const {'customerId': 'cust_1'},
        ),
      ];

      for (final trigger in ['See all', '+1 more']) {
        await tester.pumpWidget(
          BookingLifecycleScope(
            source: fixtureLifecycleSource,
            child: MaterialApp(
              key: ValueKey('app-$trigger'),
              home: Scaffold(
                body: SingleChildScrollView(
                  child: HomeBookingTimeline(
                    key: ValueKey('timeline-$trigger'),
                    repository: _FakeTimelineRepository(allBookings),
                    bookingsSource: _FakeBookingsSource(allBookings),
                    nowProvider: () => DateTime.utc(2027, 2, 14),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pump();

        if (trigger == '+1 more') {
          await tester.ensureVisible(find.text('+1 more'));
          await tester.pumpAndSettle();
        }
        await tester.tap(find.text(trigger));
        await tester.pumpAndSettle();

        expect(find.byType(CustomerBookingsScreen), findsOneWidget);
        final upcomingChip = tester.widget<ChoiceChip>(
          find.widgetWithText(ChoiceChip, 'Upcoming'),
        );
        final allChip = tester.widget<ChoiceChip>(
          find.widgetWithText(ChoiceChip, 'All'),
        );
        expect(upcomingChip.selected, isTrue, reason: trigger);
        expect(allChip.selected, isFalse, reason: trigger);
        expect(find.text('Showing 4 bookings'), findsOneWidget, reason: trigger);
        expect(
          find.text('Confirmed Caterer 3'),
          findsOneWidget,
          reason: trigger,
        );
        expect(find.text('Pending Caterer'), findsNothing, reason: trigger);
        expect(tester.takeException(), isNull);
      }
    },
  );
  test('formatting helpers handle snake_case, 24h clock and multi-provider', () {
    expect(formatHomeEventType('birthday_party'), 'Birthday Party');
    expect(formatHomeEventType('Wedding'), 'Wedding');
    expect(formatHomeEventType('  '), 'Upcoming event');
    expect(formatHomeClockTime('10:00'), '10:00 AM');
    expect(formatHomeClockTime('14:30'), '2:30 PM');
    expect(formatHomeClockTime('00:15'), '12:15 AM');
    expect(formatHomeTimeRange('10:00', '14:00'), '10:00 AM – 2:00 PM');

    final multiProvider = booking(
      'mixed-1',
      'confirmed',
      providerBusinessName: 'First Provider Only',
      extra: {
        'packageAssignmentVersion': 2,
        'providerRequestIds': ['request_0001', 'request_0002'],
        'totalAmount': 25000,
        'providerAssignments': [
          {
            'providerRequestId': 'request_0001',
            'providerId': 'provider_0001',
            'kind': 'catering_package',
            'packageId': 'package_0001',
            'amount': 20000,
          },
          {
            'providerRequestId': 'request_0002',
            'providerId': 'provider_0002',
            'kind': 'marketplace_service',
            'serviceId': 'service_0001',
            'amount': 5000,
          },
        ],
      },
    );
    expect(homeBookingProviderSummary(multiProvider), '2 providers');
    expect(
      homeBookingProviderSummary(
        booking('single', 'confirmed', providerBusinessName: 'Emerald Catering'),
      ),
      'Emerald Catering',
    );
  });
  testWidgets(
    'multiple upcoming events use a single-row horizontal strip with compact height',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      var openedAll = 0;
      final events = [
        for (var i = 0; i < 5; i++)
          booking(
            'event-$i',
            i == 0 ? 'in_progress' : 'confirmed',
            day: 15 + i,
            eventType: i == 0 ? 'Wedding' : 'birthday_party',
            providerBusinessName: 'Emerald Catering',
            eventLocation: 'Ormoc City',
          ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: HomeBookingTimeline(
                repository: _FakeTimelineRepository(events),
                nowProvider: () => DateTime.utc(2027, 2, 14, 16),
                onSeeAll: () => openedAll += 1,
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Upcoming events'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('upcoming-events-count')),
        findsOneWidget,
      );
      expect(find.text('5'), findsOneWidget);
      expect(
        find.byKey(const ValueKey('upcoming-events-indicator')),
        findsOneWidget,
      );
      expect(find.byType(HomeBookingProgressCard), findsNWidgets(3));
      expect(find.text('+2 more'), findsOneWidget);

      // All preview cards share the same vertical row (horizontal carousel).
      final firstRect = tester.getRect(
        find.byKey(const ValueKey('upcoming-event-event-0')),
      );
      final secondRect = tester.getRect(
        find.byKey(const ValueKey('upcoming-event-event-1')),
      );
      expect(firstRect.top, closeTo(secondRect.top, 0.5));
      expect(secondRect.left, greaterThan(firstRect.left));

      // Whole section remains compact so it never takes over the Home screen.
      final sectionRect = tester.getRect(find.byType(HomeBookingTimeline));
      expect(sectionRect.height, lessThan(200));

      // Scrolling to the trailing "+2 more" card and tapping opens bookings.
      await tester.ensureVisible(find.text('+2 more'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('+2 more'));
      await tester.pump();
      expect(openedAll, 1);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'multi-event strip fits narrow screen at 2x text scale without overflow',
    (tester) async {
      tester.view.physicalSize = const Size(320, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        MaterialApp(
          home: MediaQuery(
            data: const MediaQueryData(textScaler: TextScaler.linear(2)),
            child: Scaffold(
              body: SingleChildScrollView(
                child: HomeBookingTimeline(
                  repository: _FakeTimelineRepository([
                    booking(
                      'e1',
                      'confirmed',
                      day: 15,
                      providerBusinessName: 'Emerald Catering Services',
                      eventLocation: 'Ormoc City',
                    ),
                    booking(
                      'e2',
                      'in_progress',
                      day: 16,
                      providerBusinessName: 'Vista Events',
                      eventLocation: 'Cebu City',
                    ),
                    booking('e3', 'confirmed', day: 17),
                    booking('e4', 'confirmed', day: 18),
                  ]),
                  nowProvider: () => DateTime.utc(2027, 2, 14, 16),
                ),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.byType(HomeBookingProgressCard), findsNWidgets(3));
      expect(find.text('+1 more'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('error state renders inline retry and reloads stream', (
    tester,
  ) async {
    final repository = _RetryTimelineRepository();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: HomeBookingTimeline(
            repository: repository,
            nowProvider: () => DateTime.utc(2027, 2, 14),
          ),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('Could not load upcoming events.'), findsOneWidget);
    await tester.tap(find.text('Retry'));
    await tester.pump();
    await tester.pump();
    expect(repository.calls, 2);
    expect(find.text('Upcoming events'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
  testWidgets(
    'single upcoming event renders full-width without dots or count badge and shows countdown cue',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: HomeBookingTimeline(
                repository: _FakeTimelineRepository([
                  booking(
                    'tomorrow-event',
                    'confirmed',
                    day: 15,
                    eventType: 'birthday_party',
                    providerBusinessName: 'Emerald Catering',
                    eventLocation: 'Ormoc City',
                  ),
                ]),
                // 2027-02-14 14:00 Manila (06:00 UTC) -> Feb 15 is Tomorrow.
                nowProvider: () => DateTime.utc(2027, 2, 14, 6),
              ),
            ),
          ),
        ),
      );
      await tester.pump();

      expect(find.text('Upcoming events'), findsOneWidget);
      expect(find.byKey(const ValueKey('upcoming-events-count')), findsNothing);
      expect(
        find.byKey(const ValueKey('upcoming-events-indicator')),
        findsNothing,
      );
      expect(find.text('Birthday Party'), findsOneWidget);
      expect(find.text('FEB'), findsOneWidget);
      expect(find.text('15'), findsOneWidget);
      expect(
        find.textContaining('Tomorrow · 10:00 AM – 2:00 PM'),
        findsOneWidget,
      );
      expect(find.text('Emerald Catering · Ormoc City'), findsOneWidget);

      final sectionRect = tester.getRect(find.byType(HomeBookingTimeline));
      expect(sectionRect.height, lessThan(180));
      expect(tester.takeException(), isNull);
    },
  );
}

class _RetryTimelineRepository implements FeastaRepository {
  int calls = 0;

  @override
  Stream<List<BookingModel>> customerActiveBookings() {
    calls += 1;
    if (calls == 1) {
      return Stream<List<BookingModel>>.error(Exception('offline'));
    }
    return Stream.value([booking('recovered', 'confirmed')]);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeTimelineRepository implements FeastaRepository {
  _FakeTimelineRepository(this._bookings);
  final List<BookingModel> _bookings;

  @override
  Stream<List<BookingModel>> customerActiveBookings() =>
      Stream.value(_bookings);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _FakeBookingsSource implements CustomerBookingsSource {
  _FakeBookingsSource([this._bookings = const []]);

  final List<BookingModel> _bookings;

  @override
  String? get currentUid => 'cust_1';

  @override
  Stream<String?> get accounts => const Stream.empty();

  @override
  Stream<CustomerBookingsPage> watch(String uid, Object? cursor) =>
      Stream.value(CustomerBookingsPage(_bookings, null, false));
}
