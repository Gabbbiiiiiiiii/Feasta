import 'package:feasta/features/customer/package_details_screen.dart';
import 'package:feasta/features/customer/widgets/booking_preparation_price.dart';
import 'package:feasta/features/customer/widgets/package_option_cards.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_preparation_flow_test.dart'
    show PreparationAuth, PreparationRepository;
import 'booking_preparation_test.dart' show preparationPackage;
import 'provider_discovery_test.dart' show GuestAuth, provider;

PackageModel _lechonPackage({
  Map<String, dynamic> overrides = const {},
}) {
  final now = DateTime.now().toUtc();
  return preparationPackage({
    'name': 'Lechon Belly Package',
    'price': 5100,
    'pricingModel': 'per_bundle',
    'sharedContractVersion': 2,
    'occasionScope': 'selected',
    'occasionMatchIds': ['other'],
    'customOccasionLabels': ['Barangay Fiesta'],
    'guestCapacity': 0,
    'minimumGuests': 20,
    'maximumGuests': 25,
    'description': '',
    'foodInclusions': [
      'Pork: 4kg lechon belly',
      'Dessert: 3 tubs of mango pandan',
    ],
    'decorInclusions': <String>[],
    'furnitureInclusions': <String>[],
    'serviceInclusions': <String>[],
    'foodChoiceGroups': [
      {
        'id': 'side_dish',
        'title': 'Side dish',
        'selectionCount': 3,
        'options': [
          {'id': 'o1', 'name': 'LASAGNA'},
          {'id': 'o2', 'name': 'CARBONARA'},
          {'id': 'o3', 'name': 'BAKED MACARONI'},
          {'id': 'o4', 'name': 'VEGETARIAN SPRING ROLLS'},
          {'id': 'o5', 'name': 'PANCIT CANTON'},
          {'id': 'o6', 'name': 'BIHON GUISADO'},
        ],
      },
    ],
    'serviceOptions': {
      'drop_off': {
        'title': 'Drop-Off Catering',
        'price': 5100,
        'includedServices': [
          'Food packed in disposable aluminum trays and food-grade containers',
          'Complimentary sauces, dips, and condiments',
          'Labeled dishes for easy table setup',
        ],
      },
    },
    'activeDiscount': {
      'schemaVersion': 1,
      'discountId': 'promo-xmas',
      'title': 'Christmas Feast Promo',
      'discountType': 'percentage',
      'discountPercentage': 10,
      'startsAt': now.subtract(const Duration(days: 1)).toIso8601String(),
      'endsAt': now.add(const Duration(days: 10)).toIso8601String(),
      'maxBookings': 10,
      'usedBookings': 2,
    },
    ...overrides,
  });
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = PreparationAuth();
  });

  setUp(() {
    GuestAuth.signedIn = true;
  });

  tearDown(() {
    GuestAuth.signedIn = false;
  });

  testWidgets(
    'renders redesigned package overview, single-tier service option, dish chips, and horizontal bottom bar at 360px',
    (tester) async {
      tester.view.physicalSize = const Size(360, 800);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final pkg = _lechonPackage();
      final prov = provider(
        id: 'prov-1',
        name: 'bagong business',
        isPremiumSubscriber: true,
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            provider: prov,
            eventPackage: pkg,
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Provider name appears once cleanly in the overview card (not duplicated over the hero).
      expect(find.text('bagong business'), findsOneWidget);
      expect(find.text('Lechon Belly Package'), findsOneWidget);
      expect(find.text('Barangay Fiesta'), findsOneWidget);
      expect(find.text('Premium'), findsOneWidget);

      // Capacity specs preserve exact strings.
      expect(find.text('Minimum: 20 guests'), findsOneWidget);
      expect(find.text('Maximum: 25 guests'), findsOneWidget);

      // Discounted price & promo callout render cleanly.
      expect(find.text('₱4,590'), findsWidgets);
      expect(find.text('₱5,100'), findsWidgets);
      expect(find.text('10% OFF · Christmas Feast Promo'), findsOneWidget);
      expect(find.text('8 of 10 promo slots left'), findsOneWidget);
      expect(find.text('Full Payment'), findsOneWidget);

      // Bottom action bar stays compact and horizontal on 360px phones.
      final ctaCenter = tester.getCenter(find.text('Select Package'));
      expect(ctaCenter.dx, greaterThan(180));
      expect(find.text('Select Package').hitTestable(), findsOneWidget);

      Future<void> reveal(Finder finder) async {
        await tester.scrollUntilVisible(
          finder,
          120,
          scrollable: find.byType(Scrollable).first,
          maxScrolls: 60,
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }

      // Single service option does not display a misleading 'Premium Tier' badge.
      await reveal(find.text('Available service options'));
      await reveal(find.text('Drop-Off Catering'));
      expect(find.text('Premium Tier'), findsNothing);
      expect(
        tester
            .widget<ServiceOptionCards>(find.byType(ServiceOptionCards))
            .readOnly,
        isTrue,
      );

      // Inclusions and dish choices render cleanly as individual items/chips.
      await reveal(find.text('Food Inclusions'));
      expect(find.text('2 items'), findsOneWidget);
      expect(find.text('Pork: 4kg lechon belly'), findsOneWidget);
      expect(find.text('Dessert: 3 tubs of mango pandan'), findsOneWidget);

      await reveal(find.text('Side dish'));
      expect(find.text('Choose 3'), findsOneWidget);
      await reveal(find.text('LASAGNA'));
      expect(find.text('CARBONARA'), findsOneWidget);
      expect(find.text('BIHON GUISADO'), findsOneWidget);

      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'multi-tier service options highlight the highest tier with Premium Tier badge',
    (tester) async {
      final pkg = _lechonPackage(
        overrides: {
          'serviceOptions': {
            'drop_off': {
              'title': 'Drop-Off Catering',
              'price': 5100,
              'includedServices': ['Delivered in trays'],
            },
            'full_service': {
              'title': 'Full-Service Catering',
              'price': 9500,
              'includedServices': ['Wait staff and setup'],
            },
          },
        },
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            provider: provider(),
            eventPackage: pkg,
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      await tester.scrollUntilVisible(
        find.text('Full-Service Catering'),
        140,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();

      expect(find.text('Premium Tier'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'remains overflow-free at 320px width and 2.0x text scale',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      final pkg = _lechonPackage(
        overrides: {
          'description':
              'Complete party feast prepared fresh for family gatherings and celebrations.',
        },
      );

      await tester.pumpWidget(
        MaterialApp(
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2.0)),
            child: child!,
          ),
          home: PackageDetailsScreen(
            provider: provider(
              name: 'A Very Long Catering Provider Business Name',
              isPremiumSubscriber: true,
            ),
            eventPackage: pkg,
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Select Package').hitTestable(), findsOneWidget);

      await tester.scrollUntilVisible(
        find.text('BIHON GUISADO'),
        110,
        scrollable: find.byType(Scrollable).first,
        maxScrolls: 120,
      );
      await tester.pumpAndSettle();

      expect(find.text('Select Package').hitTestable(), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'displays matching Down Payment & Full Payment terms on PackageDetailsScreen and BookingPreparationPrice',
    (tester) async {
      final pkg = _lechonPackage(
        overrides: {
          'paymentTermsSchemaVersion': 2,
          'paymentPolicy': 'deposit_then_balance',
          'fullPaymentAllowed': true,
          'depositPercentage': 50,
          'balanceDueDaysBeforeEvent': null,
        },
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            provider: provider(id: 'prov-1', name: 'bagong business'),
            eventPackage: pkg,
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Payment terms'), findsOneWidget);
      expect(find.text('Down Payment & Full Payment'), findsOneWidget);
      expect(find.text('Down payment'), findsOneWidget);
      expect(
        find.text('Pay 50% first, then the remaining balance'),
        findsOneWidget,
      );
      expect(find.text('Full payment'), findsOneWidget);
      expect(
        find.text('Customers may also pay 100% upfront'),
        findsOneWidget,
      );
      expect(find.text('Balance due'), findsOneWidget);
      expect(
        find.text('Remaining balance is due 24 hours before the event'),
        findsOneWidget,
      );
      expect(
        find.text(
          'You pay the full amount after the provider accepts your request.',
        ),
        findsNothing,
      );

      // BookingPreparationPrice (used on EventCustomizationScreen) renders the exact same copy.
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: SingleChildScrollView(
              child: BookingPreparationPrice(
                package: pkg,
                guests: 20,
                serviceTier: 'drop_off',
                addons: const [],
                hasUnconfirmedRequests: false,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Payment terms'), findsOneWidget);
      expect(find.text('Down Payment & Full Payment'), findsOneWidget);
      expect(find.text('Down payment'), findsOneWidget);
      expect(
        find.text('Pay 50% first, then the remaining balance'),
        findsOneWidget,
      );
      expect(find.text('Full payment'), findsOneWidget);
      expect(
        find.text('Customers may also pay 100% upfront'),
        findsOneWidget,
      );
      expect(find.text('Balance due'), findsOneWidget);
      expect(
        find.text('Remaining balance is due 24 hours before the event'),
        findsOneWidget,
      );
    },
  );

  testWidgets(
    'displays Down Payment only terms when fullPaymentAllowed is false',
    (tester) async {
      final pkg = _lechonPackage(
        overrides: {
          'paymentTermsSchemaVersion': 2,
          'paymentPolicy': 'deposit_then_balance',
          'fullPaymentAllowed': false,
          'depositPercentage': 30,
          'balanceDueDaysBeforeEvent': null,
        },
      );

      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            provider: provider(id: 'prov-1', name: 'bagong business'),
            eventPackage: pkg,
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Down Payment'), findsOneWidget);
      expect(find.text('Down Payment & Full Payment'), findsNothing);
      expect(
        find.text('Pay 30% first, then the remaining balance'),
        findsOneWidget,
      );
      expect(find.text('Customers may also pay 100% upfront'), findsNothing);
      expect(
        find.text('Remaining balance is due 24 hours before the event'),
        findsOneWidget,
      );
    },
  );
}
