import 'package:feasta/features/customer/event_list/event_list_add_feedback.dart';
import 'package:feasta/features/customer/event_list/event_list_controller.dart';
import 'package:feasta/features/customer/event_list/event_list_scope.dart';
import 'package:feasta/features/customer/event_list/event_list_store.dart';
import 'package:feasta/features/customer/event_list/save_package_to_event_list.dart';
import 'package:feasta/shared/models/customer_event_list.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_preparation_test.dart' show preparationPackage;
import 'customer_event_list_test.dart' show EventAuth, MemoryEventStorage;
import 'provider_discovery_test.dart' show provider;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late MemoryEventStorage memory;
  late EventAuth auth;
  late EventListController controller;

  void resetFixture() {
    memory = MemoryEventStorage();
    auth = EventAuth();
    controller = EventListController(
      store: EventListStore(storage: memory),
      authentication: auth,
    );
  }

  Widget buildHarness({bool disableAnimations = false}) {
    return EventListScope(
      controller: controller,
      child: MaterialApp(
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(disableAnimations: disableAnimations),
          child: child!,
        ),
        home: Scaffold(
          appBar: AppBar(
            title: const Text('Review selected services'),
            actions: const [EventListAppBarAction()],
          ),
          body: Align(
            alignment: Alignment.bottomCenter,
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: SavePackageToEventList(
                provider: provider(),
                eventPackage: preparationPackage({'price': 6000}),
                compact: true,
              ),
            ),
          ),
        ),
      ),
    );
  }

  testWidgets(
    'Event List add feedback: fly transition, reduced motion, failure guard, and dialog actions',
    (tester) async {
      // 1. Smooth curved fly-to-icon overlay then confirmation dialog.
      resetFixture();
      await tester.pumpWidget(buildHarness());
      await tester.pumpAndSettle();

      await tester.tap(find.text('Add to Event List'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 120));

      expect(find.byKey(const ValueKey('event-list-fly-chip')), findsOneWidget);
      expect(find.text('Added to your Event List'), findsNothing);

      await tester.pump(const Duration(milliseconds: 520));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('event-list-fly-chip')), findsNothing);
      expect(find.text('Added to your Event List'), findsOneWidget);
      expect(
        find.text('Saved for planning. Nothing is booked or reserved yet.'),
        findsOneWidget,
      );
      expect(
        find.text('You now have 1 item in your Event List.'),
        findsOneWidget,
      );
      expect(find.text('View Event List'), findsOneWidget);
      expect(find.text('Browse more'), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      await tester.pumpAndSettle();
      controller.dispose();
      auth.dispose();

      // 2. Reduced motion skips fly overlay and opens confirmation dialog directly.
      resetFixture();
      await tester.pumpWidget(buildHarness(disableAnimations: true));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Add to Event List'));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('event-list-fly-chip')), findsNothing);
      expect(find.text('Added to your Event List'), findsOneWidget);

      await tester.pump(const Duration(milliseconds: 450));
      await tester.pumpWidget(const SizedBox());
      await tester.pumpAndSettle();
      controller.dispose();
      auth.dispose();

      // 3. Failed save suppresses both fly overlay and confirmation dialog.
      resetFixture();
      memory.failWrite = true;
      await tester.pumpWidget(buildHarness());
      await tester.pumpAndSettle();

      await tester.tap(find.text('Add to Event List'));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('event-list-fly-chip')), findsNothing);
      expect(find.text('Added to your Event List'), findsNothing);
      expect(find.textContaining('Could not verify'), findsOneWidget);

      await tester.pumpWidget(const SizedBox());
      await tester.pumpAndSettle();
      controller.dispose();
      auth.dispose();

      // 4. Dialog actions invoke View Event List and Browse more callbacks.
      var viewed = 0;
      var browsed = 0;
      final buttonKey = GlobalKey();
      final entry = CustomerEventListEntry(
        providerId: 'provider_123',
        packageId: 'package_123',
        providerName: 'SB Catering',
        packageName: 'No Pork Package',
        estimatedPrice: 6000,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: Center(
                child: ElevatedButton(
                  key: buttonKey,
                  onPressed: () {
                    showEventListAddedFeedback(
                      context: context,
                      sourceKey: buttonKey,
                      entry: entry,
                      displayPrice: 6000,
                      selectionCount: 2,
                      isCurrent: () => true,
                      onViewEventList: () async => viewed += 1,
                      onBrowseMore: () async => browsed += 1,
                    );
                  },
                  child: const Text('Trigger'),
                ),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Trigger'));
      await tester.pumpAndSettle();
      expect(
        find.text('You now have 2 items in your Event List.'),
        findsOneWidget,
      );
      await tester.tap(find.text('View Event List'));
      await tester.pumpAndSettle();
      expect(viewed, 1);
      expect(browsed, 0);

      await tester.tap(find.text('Trigger'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Browse more'));
      await tester.pumpAndSettle();
      expect(viewed, 1);
      expect(browsed, 1);

      await tester.pumpWidget(const SizedBox());
      await tester.pumpAndSettle();
    },
  );
}
