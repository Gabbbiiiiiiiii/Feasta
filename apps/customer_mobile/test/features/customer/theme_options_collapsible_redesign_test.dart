import 'package:feasta/core/helpers/booking_preparation.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/event_customization_screen.dart';
import 'package:feasta/features/customer/event_draft_persistence.dart';
import 'package:feasta/features/customer/package_details_screen.dart';
import 'package:feasta/features/customer/widgets/package_option_cards.dart';
import 'package:feasta/shared/models/feasta_models.dart';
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

PackageModel _themedPackage({List<Map<String, dynamic>>? themes}) {
  return preparationPackage({
    'name': 'Grand Celebration Buffet',
    'serviceOptions': {
      'drop_off': {
        'title': 'Drop-Off Catering',
        'price': 8000,
        'includedServices': ['Delivered in trays'],
      },
      'full_service': {
        'title': 'Full-Service Catering',
        'price': 22000,
        'includedServices': ['Wait staff', 'Buffet setup'],
      },
    },
    'themeOptions': themes ??
        [
          {
            'id': 'garden',
            'name': 'Botanical Garden',
            'description': 'Fresh greenery with warm candlelight centerpieces.',
          },
          {
            'id': 'classic',
            'name': 'Classic White & Gold',
            'description': 'Crisp white linens accented with gold table runners.',
          },
          {
            'id': 'rustic',
            'name': 'Rustic Timber',
            'description': 'Natural wood accents and earthy floral tones.',
          },
          {
            'id': 'coastal',
            'name': 'Coastal Breeze',
            'description': 'Soft sage and coastal linen styling.',
          },
        ],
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
    PreparationAuth.owner = 'customer-1';
    SharedPreferences.setMockInitialValues({});
    eventDraftPersistence = EventDraftPersistence(DraftStore());
    preparationDraftMemory.clear();
  });

  tearDown(() {
    GuestAuth.signedIn = false;
    preparationDraftMemory.clear();
  });

  group('themeReferenceImages helper', () {
    test('deduplicates up to 4 valid imageUrls and falls back to imageUrl', () {
      expect(
        themeReferenceImages({
          'imageUrls': [
            '',
            ' https://example.test/1.jpg ',
            'https://example.test/1.jpg',
            'https://example.test/2.jpg',
            'https://example.test/3.jpg',
            'https://example.test/4.jpg',
            'https://example.test/5.jpg',
          ],
          'imageUrl': 'https://example.test/fallback.jpg',
        }),
        [
          'https://example.test/1.jpg',
          'https://example.test/2.jpg',
          'https://example.test/3.jpg',
          'https://example.test/4.jpg',
        ],
      );

      expect(
        themeReferenceImages({
          'imageUrls': ['', '   '],
          'imageUrl': ' https://example.test/only.jpg ',
        }),
        ['https://example.test/only.jpg'],
      );

      expect(themeReferenceImages({'name': 'No photos'}), isEmpty);
    });
  });

  group('PackageDetailsScreen collapsible Theme Options', () {
    testWidgets(
      'starts collapsed with preview chips and count pill, then expands and collapses cleanly',
      (tester) async {
        phone(tester);
        final pkg = _themedPackage();

        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: PackageDetailsScreen(
              provider: provider(),
              eventPackage: pkg,
              repository: PreparationRepository(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final header = find.byKey(const ValueKey('theme-options-header'));
        await tester.scrollUntilVisible(
          header,
          140,
          scrollable: find.byType(Scrollable).first,
        );
        await Scrollable.ensureVisible(tester.element(header), alignment: 0.25);
        await tester.pumpAndSettle();

        // Collapsed state shows count pill and compact preview strip (+1 more),
        // without mounting full expanded theme descriptions.
        expect(find.text('Theme Options'), findsOneWidget);
        expect(find.text('4 styles'), findsOneWidget);
        expect(find.text('Botanical Garden'), findsOneWidget);
        expect(find.text('+1 more'), findsOneWidget);
        expect(
          find.text('Fresh greenery with warm candlelight centerpieces.'),
          findsNothing,
        );
        expect(find.byType(PackageThemeCards), findsNothing);

        // Expand section: shows full cards read-only (no radio indicators) and hides preview strip.
        await tester.tap(header);
        await tester.pumpAndSettle();

        expect(find.byType(PackageThemeCards), findsOneWidget);
        expect(
          find.text('Fresh greenery with warm candlelight centerpieces.'),
          findsOneWidget,
        );
        expect(find.text('Coastal Breeze'), findsOneWidget);
        expect(find.text('+1 more'), findsNothing);
        expect(find.byType(ThemeSelectionIndicator), findsNothing);

        // Collapse again.
        await tester.tap(header);
        await tester.pumpAndSettle();

        expect(find.byType(PackageThemeCards), findsNothing);
        expect(find.text('+1 more'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('EventCustomizationScreen collapsible Theme Options', () {
    testWidgets(
      'stays collapsed by default, updates collapsed summary badge on selection, and supports custom notes',
      (tester) async {
        phone(tester);
        await seedDraft();
        final pkg = _themedPackage();

        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: EventCustomizationScreen(
              provider: provider(),
              eventPackage: pkg,
              repository: PreparationRepository()..current = pkg,
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.tap(find.text('Continue'));
        await tester.pumpAndSettle();

        // Choose Full-Service Catering so Theme Options appears.
        await tester.scrollUntilVisible(
          find.text('Full-Service Catering'),
          140,
          scrollable: find.byType(Scrollable).first,
        );
        await Scrollable.ensureVisible(
          tester.element(find.text('Full-Service Catering')),
          alignment: 0.25,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Full-Service Catering'));
        await tester.pumpAndSettle();

        final header = find.byKey(const ValueKey('theme-options-header'));
        await tester.scrollUntilVisible(
          header,
          140,
          scrollable: find.byType(Scrollable).first,
        );
        await Scrollable.ensureVisible(tester.element(header), alignment: 0.2);
        await tester.pumpAndSettle();

        // Starts collapsed with Optional pill and concise count subtitle.
        expect(find.text('Theme Options'), findsOneWidget);
        expect(find.text('Optional'), findsOneWidget);
        expect(find.text('4 published styles · No extra charge'), findsOneWidget);
        expect(find.byType(PackageThemeCards), findsNothing);

        // Expand and pick Botanical Garden.
        await tester.tap(header);
        await tester.pumpAndSettle();

        expect(find.byType(PackageThemeCards), findsOneWidget);
        expect(find.text('Other options'), findsOneWidget);
        await tester.tap(find.text('Botanical Garden'));
        await tester.pumpAndSettle();

        // Collapse and verify selected summary stays visible right in the header.
        await Scrollable.ensureVisible(tester.element(header), alignment: 0.2);
        await tester.pumpAndSettle();
        await tester.tap(header);
        await tester.pumpAndSettle();

        expect(find.byType(PackageThemeCards), findsNothing);
        expect(find.text('Botanical Garden · Tap to change'), findsOneWidget);

        // Expand again, choose custom theme, enter text, and verify live header summary.
        await tester.tap(header);
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.text('Request a custom theme'),
          140,
          scrollable: find.byType(Scrollable).first,
        );
        await Scrollable.ensureVisible(
          tester.element(find.text('Request a custom theme')),
          alignment: 0.3,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Request a custom theme'));
        await tester.pumpAndSettle();

        final input = find.widgetWithText(
          TextField,
          'E.g., Rustic outdoor, fairytale, modern glam...',
        );
        await tester.enterText(input, 'Emerald velvet');
        await tester.pumpAndSettle();

        expect(find.text('Custom'), findsOneWidget);
        expect(find.text('Custom: Emerald velvet'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('CollapsibleThemeOptionsSection accessibility & responsiveness', () {
    testWidgets(
      'renders overflow-free at 320px width, 2.0x text scale, and reduced motion',
      (tester) async {
        tester.view.physicalSize = const Size(320, 740);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final controller = TextEditingController();
        addTearDown(controller.dispose);
        String? selectedThemeId;
        String? themeChoice;

        final pkg = _themedPackage(
          themes: [
            {
              'id': 'long-style',
              'name': 'Enchanted Midsummer Botanical Conservatory Gala Style',
              'description':
                  'Lush cascading table garlands, ivory linen drapes, and warm amber lighting for evening receptions.',
            },
          ],
        );

        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(context).copyWith(
                textScaler: const TextScaler.linear(2.0),
                disableAnimations: true,
              ),
              child: child!,
            ),
            home: StatefulBuilder(
              builder: (context, setState) => Scaffold(
                body: SingleChildScrollView(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    children: [
                      CollapsibleThemeOptionsSection(
                        package: pkg,
                        readOnly: true,
                      ),
                      const SizedBox(height: 16),
                      CollapsibleThemeOptionsSection(
                        package: pkg,
                        selectedThemeId: selectedThemeId,
                        themeChoice: themeChoice,
                        customThemeController: controller,
                        onThemeSelected: (id) => setState(() {
                          selectedThemeId = selectedThemeId == id ? null : id;
                          themeChoice = null;
                        }),
                        onThemeChoiceChanged: (choice) => setState(() {
                          themeChoice = choice;
                          selectedThemeId = null;
                        }),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Expand both read-only and interactive sections at 320px / 2.0x scale.
        final headers = find.byKey(const ValueKey('theme-options-header'));
        expect(headers, findsNWidgets(2));

        await tester.tap(headers.first);
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);

        await Scrollable.ensureVisible(
          tester.element(headers.last),
          alignment: 0.2,
        );
        await tester.pumpAndSettle();
        await tester.tap(headers.last);
        await tester.pumpAndSettle();

        await Scrollable.ensureVisible(
          tester.element(find.text('Request a custom theme')),
          alignment: 0.3,
        );
        await tester.pumpAndSettle();
        await tester.tap(find.text('Request a custom theme'));
        await tester.pumpAndSettle();

        expect(find.text('Describe your requested theme'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'multi-photo theme card shows photo counter and opens/closes full-screen preview dialog',
      (tester) async {
        final pkg = _themedPackage(
          themes: [
            {
              'id': 'floral',
              'name': 'Ivory Floral',
              'description': 'White roses and eucalyptus runners.',
              'imageUrls': [
                'https://example.test/floral-1.jpg',
                'https://example.test/floral-2.jpg',
              ],
            },
          ],
        );

        await tester.pumpWidget(
          MaterialApp(
            theme: AppTheme.light,
            home: Scaffold(
              body: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: CollapsibleThemeOptionsSection(
                  package: pkg,
                  readOnly: true,
                  initiallyExpanded: true,
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('1 / 2'), findsOneWidget);
        final previewBtn = find.byTooltip('Preview Ivory Floral photo');
        expect(previewBtn, findsOneWidget);

        await tester.tap(previewBtn);
        await tester.pumpAndSettle();

        expect(find.text('Photo 1 of 2'), findsOneWidget);
        expect(find.byTooltip('Close photo preview'), findsOneWidget);

        await tester.tap(find.byTooltip('Close photo preview'));
        await tester.pumpAndSettle();

        expect(find.text('Photo 1 of 2'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  });
}
