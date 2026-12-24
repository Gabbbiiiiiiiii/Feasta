import 'package:feasta/core/helpers/booking_preparation.dart';
import 'package:feasta/features/customer/event_customization_screen.dart';
import 'package:feasta/features/customer/event_draft_persistence.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'booking_preparation_flow_test.dart'
    show PreparationAuth, PreparationRepository, phone, seedDraft;
import 'booking_preparation_test.dart' show preparationPackage;
import 'event_draft_persistence_test.dart' show DraftStore;
import 'provider_discovery_test.dart' show GuestAuth, provider;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = PreparationAuth();
  });

  setUp(() {
    GuestAuth.signedIn = true;
    PreparationAuth.owner = 'customer-1';
    SharedPreferences.setMockInitialValues({});
    eventDraftPersistence = EventDraftPersistence(DraftStore());
    preparationDraftMemory.clear();
  });

  tearDown(() {
    GuestAuth.signedIn = false;
    preparationDraftMemory.clear();
  });

  testWidgets(
    'locked single event type renders as non-clickable fixed display and footer shows single Known estimate row',
    (tester) async {
      phone(tester);
      final package = preparationPackage({
        'name': 'Lechon Belly Package',
        'price': 5100,
        'pricingModel': 'per_bundle',
        'sharedContractVersion': 2,
        'occasionScope': 'selected',
        'occasionMatchIds': ['other'],
        'customOccasionLabels': ['Barangay Fiesta'],
        'minimumGuests': 20,
        'maximumGuests': 25,
        'serviceOptions': {
          'drop_off': {
            'title': 'Drop-Off Catering',
            'price': 5100,
            'includedServices': ['Delivered in trays'],
          },
        },
      });

      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(name: 'bagong business'),
            eventPackage: package,
            repository: PreparationRepository()..current = package,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Event type is unmistakably read-only / fixed and not rendered as a dropdown or InputDecorator.
      expect(
        find.byKey(const ValueKey('locked-event-type-display')),
        findsOneWidget,
      );
      expect(find.byType(DropdownButtonFormField<String>), findsNothing);
      expect(find.text('Other · Barangay Fiesta'), findsOneWidget);
      expect(find.text('Fixed'), findsOneWidget);
      expect(
        find.text('Set by this package · Cannot be changed'),
        findsOneWidget,
      );

      // Footer shows Known estimate once with no duplicated 'Estimated total' row.
      expect(find.text('Known estimate'), findsOneWidget);
      expect(find.text('Estimated total'), findsNothing);
      expect(find.text('Choose a service'), findsOneWidget);

      // Back and Continue stay horizontally aligned, with Back disabled on step 0.
      final backButton = find.widgetWithText(OutlinedButton, 'Back');
      expect(tester.widget<OutlinedButton>(backButton).onPressed, isNull);
      expect(
        tester.getCenter(backButton).dx,
        lessThan(tester.getCenter(find.text('Continue')).dx),
      );
      expect(
        tester.getCenter(backButton).dy,
        closeTo(tester.getCenter(find.text('Continue')).dy, 5),
      );

      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'multi-occasion package keeps editable Event type dropdown',
    (tester) async {
      phone(tester);
      final package = preparationPackage({
        'sharedContractVersion': 2,
        'occasionScope': 'selected',
        'occasionMatchIds': ['birthday', 'wedding'],
      });

      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: package,
            repository: PreparationRepository()..current = package,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('locked-event-type-display')),
        findsNothing,
      );
      expect(find.byType(DropdownButtonFormField<String>), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'renders Step 1 and Step 2 without overflow at 320px width and 2.0x text scale',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      await seedDraft();
      final package = preparationPackage({
        'name': 'Lechon Belly Package',
        'price': 5100,
        'pricingModel': 'per_bundle',
        'sharedContractVersion': 2,
        'occasionScope': 'selected',
        'occasionMatchIds': ['other'],
        'customOccasionLabels': ['Barangay Fiesta'],
        'foodChoiceGroups': [
          {
            'id': 'side_dish',
            'title': 'Side dish',
            'selectionCount': 2,
            'options': [
              {'id': 'o1', 'name': 'LASAGNA'},
              {'id': 'o2', 'name': 'CARBONARA'},
              {'id': 'o3', 'name': 'PANCIT CANTON'},
            ],
          },
        ],
        'serviceOptions': {
          'drop_off': {
            'title': 'Drop-Off Catering',
            'price': 5100,
            'includedServices': ['Delivered in trays'],
          },
        },
      });

      await tester.pumpWidget(
        MaterialApp(
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2.0)),
            child: child!,
          ),
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: package,
            repository: PreparationRepository()..current = package,
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('locked-event-type-display')),
        120,
        scrollable: find.byType(Scrollable).first,
        maxScrolls: 40,
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('locked-event-type-display')),
        findsOneWidget,
      );
      expect(find.text('Continue').hitTestable(), findsOneWidget);

      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('Side dish'),
        120,
        scrollable: find.byType(Scrollable).first,
        maxScrolls: 80,
      );
      await tester.pumpAndSettle();

      expect(find.text('Choose exactly 2'), findsOneWidget);
      expect(find.text('0 / 2'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
