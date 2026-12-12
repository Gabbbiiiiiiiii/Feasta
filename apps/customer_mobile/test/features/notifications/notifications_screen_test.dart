import 'dart:async';

import 'package:feasta/core/theme/app_colors.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/notifications/notifications_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  final referenceNow = DateTime(2026, 12, 10, 14, 0);

  List<NotificationInboxItem> sampleItems() => [
    NotificationInboxItem(
      id: 'notif_special_1',
      data: {
        'title': 'Special request updated',
        'message': 'Open Special Requests to view the latest update.',
        'type': 'special_request',
        'relatedCollection': 'specialRequests',
        'relatedId': 'req_1',
        'isRead': false,
        'createdAt': referenceNow.subtract(const Duration(days: 1)),
      },
    ),
    NotificationInboxItem(
      id: 'notif_booking_read',
      data: {
        'title': 'Provider Service Completed',
        'message':
            'FEASTA automatically completed your service 24 hours after its scheduled end.',
        'type': 'booking',
        'relatedCollection': 'mainEvents',
        'relatedId': 'event_1',
        'isRead': true,
        'createdAt': referenceNow.subtract(const Duration(days: 2)),
      },
    ),
    NotificationInboxItem(
      id: 'notif_booking_unread',
      data: {
        'title': 'Provider Service Completed',
        'message':
            'FEASTA automatically completed your service 24 hours after its scheduled end.',
        'type': 'booking',
        'relatedCollection': 'mainEvents',
        'relatedId': 'event_2',
        'isRead': false,
        'createdAt': referenceNow.subtract(const Duration(days: 2, hours: 1)),
      },
    ),
  ];

  Widget buildTestApp(Widget child) {
    return MaterialApp(theme: AppTheme.light, home: child);
  }

  testWidgets(
    'renders redesigned header, announcements banner, filters, date groups, and unread/opened cards',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      var markAllCalled = 0;
      var announcementsOpened = 0;
      var settingsOpened = 0;
      NotificationInboxItem? tappedItem;

      await tester.pumpWidget(
        buildTestApp(
          NotificationsScreen(
            notificationsStream: Stream.value(sampleItems()),
            hasNewAnnouncementsStream: Stream.value(true),
            onMarkAllAsRead: () async {
              markAllCalled++;
            },
            onOpenAnnouncements: () {
              announcementsOpened++;
            },
            onOpenSettings: () {
              settingsOpened++;
            },
            onOpenNotification: (item) async {
              tappedItem = item;
            },
            now: () => referenceNow,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Header content
      expect(find.text('Notifications'), findsOneWidget);
      expect(find.text('2 unread updates'), findsOneWidget);
      expect(find.text('Mark all read'), findsOneWidget);
      expect(find.byTooltip('Notification settings'), findsOneWidget);

      // Official announcements banner
      expect(find.text('Official announcements'), findsOneWidget);
      expect(find.text('New'), findsOneWidget);
      expect(
        find.text('FEASTA updates for everyone and customers'),
        findsOneWidget,
      );

      // Horizontal filter pills
      expect(find.text('All (3)'), findsOneWidget);
      expect(find.text('Unread'), findsWidgets);
      expect(find.text('2'), findsOneWidget);
      expect(find.text('Bookings'), findsOneWidget);
      expect(find.text('Updates'), findsOneWidget);
      expect(find.text('Announcements'), findsOneWidget);

      // Date groups
      expect(find.text('Yesterday'), findsOneWidget);
      expect(find.text('This week'), findsOneWidget);

      // Notification cards content and relative timestamps
      expect(find.text('Special request updated'), findsOneWidget);
      expect(find.text('1d ago'), findsOneWidget);
      expect(find.text('View Details'), findsOneWidget);
      expect(find.text('Provider Service Completed'), findsNWidgets(2));
      expect(find.text('2d ago'), findsNWidgets(2));
      expect(find.text('Opened'), findsOneWidget);

      // Unread card uses emerald-tinted highlight while read card stays white
      final cardMaterials = tester
          .widgetList<Material>(
            find.descendant(
              of: find.byType(NotificationCard),
              matching: find.byType(Material),
            ),
          )
          .toList();
      expect(
        cardMaterials.any((m) => m.color == const Color(0xFFF0FAF4)),
        isTrue,
      );
      expect(cardMaterials.any((m) => m.color == AppColors.surface), isTrue);

      // Header and banner interactions
      await tester.tap(find.text('Mark all read'));
      await tester.pumpAndSettle();
      expect(markAllCalled, 1);

      await tester.tap(find.byTooltip('Notification settings'));
      await tester.pumpAndSettle();
      expect(settingsOpened, 1);

      await tester.tap(find.text('Official announcements'));
      await tester.pumpAndSettle();
      expect(announcementsOpened, 1);

      // Tapping a notification card triggers handler
      await tester.tap(find.text('Special request updated'));
      await tester.pumpAndSettle();
      expect(tappedItem?.id, 'notif_special_1');
    },
  );

  testWidgets('filters notifications across Unread, Bookings, Updates, and Announcements', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    var announcementsOpened = 0;

    await tester.pumpWidget(
      buildTestApp(
        NotificationsScreen(
          notificationsStream: Stream.value(sampleItems()),
          hasNewAnnouncementsStream: Stream.value(false),
          onOpenAnnouncements: () {
            announcementsOpened++;
          },
          onOpenNotification: (_) async {},
          now: () => referenceNow,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // No fake "New" badge when stream reports false
    expect(find.text('New'), findsNothing);

    // Filter to Unread -> hides Opened card and keeps the 2 unread cards
    final unreadPill = find.descendant(
      of: find.byType(SingleChildScrollView),
      matching: find.text('Unread'),
    );
    await tester.ensureVisible(unreadPill);
    await tester.tap(unreadPill);
    await tester.pumpAndSettle();
    expect(find.text('Opened'), findsNothing);
    expect(find.text('Special request updated'), findsOneWidget);
    expect(find.text('Provider Service Completed'), findsOneWidget);

    // Filter to Bookings -> hides special request update
    await tester.ensureVisible(find.text('Bookings'));
    await tester.tap(find.text('Bookings'));
    await tester.pumpAndSettle();
    expect(find.text('Special request updated'), findsNothing);
    expect(find.text('Provider Service Completed'), findsNWidgets(2));

    // Filter to Updates -> shows special request update only
    await tester.ensureVisible(find.text('Updates'));
    await tester.tap(find.text('Updates'));
    await tester.pumpAndSettle();
    expect(find.text('Special request updated'), findsOneWidget);
    expect(find.text('Provider Service Completed'), findsNothing);

    // Filter to Announcements (none in personal inbox) -> shows recovery CTA to Official announcements
    await tester.ensureVisible(find.text('Announcements'));
    await tester.tap(find.text('Announcements'));
    await tester.pumpAndSettle();
    expect(find.text('No announcement notices here'), findsOneWidget);
    expect(find.text('View official announcements'), findsOneWidget);

    await tester.tap(find.text('View official announcements'));
    await tester.pumpAndSettle();
    expect(announcementsOpened, 1);

    // Return to All
    await tester.ensureVisible(find.text('All (3)'));
    await tester.tap(find.text('All (3)'));
    await tester.pumpAndSettle();
    expect(find.text('Special request updated'), findsOneWidget);
    expect(find.text('Provider Service Completed'), findsNWidgets(2));
  });

  testWidgets('fits cleanly on 360px narrow screen and handles caught-up/error/loading states', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    final controller = StreamController<List<NotificationInboxItem>>();
    addTearDown(controller.close);

    await tester.pumpWidget(
      buildTestApp(
        NotificationsScreen(
          notificationsStream: controller.stream,
          hasNewAnnouncementsStream: Stream.value(true),
          onOpenNotification: (_) async {},
          now: () => referenceNow,
        ),
      ),
    );
    await tester.pump();

    // Loading state renders without layout errors
    expect(tester.takeException(), isNull);

    // Empty / all caught up state disables Mark all read
    controller.add(const []);
    await tester.pumpAndSettle();
    expect(find.text("You're all caught up"), findsOneWidget);
    expect(find.text('No notifications'), findsOneWidget);
    final markAllButton = tester.widget<OutlinedButton>(
      find.byType(OutlinedButton),
    );
    expect(markAllButton.onPressed, isNull);
    expect(tester.takeException(), isNull);

    // Error state shows retry action
    controller.addError(Exception('network error'));
    await tester.pumpAndSettle();
    expect(
      find.text('We could not load your notifications. Please try again.'),
      findsOneWidget,
    );
    expect(find.text('Try again'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}
