import 'package:feasta/shared/models/event_customization_data.dart';
import 'package:feasta/shared/models/customer_availability.dart';
import 'package:feasta/shared/models/provider_calendar_month.dart';
import 'package:feasta/core/security/customer_session_coordinator.dart';
import 'package:feasta/features/customer/widgets/booking_preparation_price.dart';
import 'package:feasta/core/widgets/widgets.dart';
import 'dart:async';
import 'dart:convert';
import 'event_draft_persistence_test.dart' show DraftStore;
import 'package:feasta/features/customer/event_draft_persistence.dart';
import 'package:feasta/features/customer/booking_refund_policy_review_screen.dart';
import 'package:flutter/services.dart';
// ignore: depend_on_referenced_packages, implementation_imports
import 'package:cloud_firestore_platform_interface/src/pigeon/messages.pigeon.dart'
    as firestore_host;
// ignore: depend_on_referenced_packages, implementation_imports
import 'package:cloud_functions_platform_interface/src/pigeon/messages.pigeon.dart'
    as functions_host;
import 'package:feasta/features/customer/availability_check_screen.dart';
import 'package:feasta/features/customer/widgets/package_option_cards.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:feasta/core/helpers/booking_preparation.dart';
import 'package:feasta/core/helpers/platform_service_fee.dart';
import 'package:feasta/features/authentication/data/repositories/feasta_repository.dart';
import 'package:feasta/features/customer/package_details_screen.dart';
import 'package:feasta/features/customer/event_customization_screen.dart';
import 'package:feasta/features/customer/booking_summary_screen.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:feasta/features/customer/manual_address_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'provider_discovery_test.dart' show provider, GuestAuth, SignedUser;
import 'booking_preparation_test.dart' show preparationPackage;

// Firestore's production codec writes FieldPath for native code but does not
// decode it in Dart. Supply the native-side decoding needed by this test mock.
class AvailabilityQueryCodec extends firestore_host.PigeonCodec {
  const AvailabilityQueryCodec();
  @override
  Object? readValueOfType(int type, ReadBuffer buffer) {
    if (type == 192) {
      return List.generate(readSize(buffer), (_) => readValue(buffer));
    }
    return super.readValueOfType(type, buffer);
  }
}

class PreparationUser extends SignedUser {
  @override
  String get uid => PreparationAuth.owner;
}

class PreparationAuth extends GuestAuth {
  static String owner = 'customer-1';
  @override
  UserPlatform? get currentUser =>
      GuestAuth.signedIn ? PreparationUser() : null;
  @override
  Stream<UserPlatform?> authStateChanges() => Stream.value(currentUser);
}

CustomerSessionCoordinator readyPreparationSessions() {
  final sessions = CustomerSessionCoordinator(
    currentUid: () => GuestAuth.signedIn ? PreparationAuth.owner : null,
  );
  sessions.observeIdentity(PreparationAuth.owner);
  sessions.completeValidation(
    sessions.beginValidation(),
    validatedUid: PreparationAuth.owner,
    authorizedCustomer: true,
  );
  addTearDown(sessions.dispose);
  return sessions;
}

class PreparationRepository implements FeastaRepository {
  @override
  Future<ProviderCalendarMonth> getProviderCalendarMonth(
    String providerId,
    String month,
  ) async => ProviderCalendarMonth.parse({'month': month, 'dates': []}, month);

  @override
  Future<CustomerAvailability> checkProviderAvailability({
    required String providerId,
    required String packageId,
    required EventCustomizationData customization,
  }) async => CustomerAvailability.parse(
    {
      'results': [
        {
          'providerId': providerId,
          'available': true,
          'reasonCode': null,
          'message': 'Available for your selected event.',
        },
      ],
    },
    uid: 'customer-1',
    providerId: providerId,
    packageId: packageId,
    customization: customization,
  );

  PackageModel? current = preparationPackage();
  bool fail = false;
  List<AddonModel> addons = [];
  @override
  Stream<List<AddonModel>> eventServiceCatalog(
    String providerId, {
    required bool own,
  }) => Stream.value(
    addons.where((a) => (a.providerId == providerId) == own).toList(),
  );
  @override
  Stream<List<AddonModel>> marketplaceAddons() =>
      Stream.value(addons.where((a) => a.providerId != 'caterer-1').toList());
  @override
  Future<AddonModel?> getEligiblePreparationAddon(String id) async {
    final matching = addons.where(
      (addon) => addon.id == id && addon.isActive && addon.isAvailable,
    );
    return matching.isEmpty ? null : matching.first;
  }

  int validations = 0;
  final List<String> unexpected = [];
  @override
  Future<PackageModel?> getEligiblePackageForPreparation(
    String provider,
    String package,
  ) async {
    validations++;
    if (fail) throw StateError('offline');
    final value = current;
    return value != null &&
            value.id == package &&
            eligiblePreparationPackage(value, provider)
        ? value
        : null;
  }

  @override
  Stream<QuerySnapshot<Map<String, dynamic>>> myFavorites() =>
      const Stream.empty();
  @override
  Stream<List<AddonModel>> addonsByProvider(String provider) =>
      Stream.value(addons);
  @override
  Future<int> getActivePlatformCommissionRateBps() async =>
      defaultPlatformCommissionRateBps;
  @override
  Future<String> getCustomerProviderTaxPreview(String providerId) async =>
      'unknown';
  @override
  dynamic noSuchMethod(Invocation call) {
    unexpected.add(call.memberName.toString());
    throw StateError('Unexpected operation ${call.memberName}');
  }
}

Future<void> seedDraft() async {
  await eventDraftPersistence.save('customer-1', 'caterer-1', 'package-1', {
    'step': 0,
    'customTheme': '',
    'themeChoice': null,
    'eventAddress': null,
    'date': DateTime.now().add(const Duration(days: 30)),
    'start': const TimeOfDay(hour: 14, minute: 0),
    'end': const TimeOfDay(hour: 18, minute: 0),
    'type': 'Wedding',
    'guests': 50,
    'city': 'Ormoc City',
    'address': 'Main Street, District 1',
    'notes': 'No peanuts',
    'ownNotes': '',
    'foods': ['Rice', 'Fish'],
    'decorations': ['Flowers'],
    'furniture': ['Tables'],
    'addons': <Map<String, dynamic>>[],
    'own': false,
    'tier': null,
    'theme': null,
  }, () => 'customer-1');
}

void phone(WidgetTester tester) {
  tester.view.physicalSize = const Size(1080, 2400);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
}

Future<void> openStep(WidgetTester tester, String label) async {
  FocusManager.instance.primaryFocus?.unfocus();
  tester.testTextInput.hide();
  await tester.pumpAndSettle();
  tester
      .state<ScrollableState>(find.byType(Scrollable).first)
      .position
      .jumpTo(0);
  await tester.pumpAndSettle();
  await tester.scrollUntilVisible(
    find.byType(CustomizationProgress),
    100,
    scrollable: find.byType(Scrollable).first,
  );
  final target = (int.parse(label[0]) - 1).clamp(0, 1);
  var current = tester
      .widget<CustomizationProgress>(find.byType(CustomizationProgress))
      .step;
  while (current != target) {
    await tester.tap(find.text(current > target ? 'Back' : 'Continue'));
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.byType(CustomizationProgress),
      100,
      scrollable: find.byType(Scrollable).first,
    );
    final next = tester
        .widget<CustomizationProgress>(find.byType(CustomizationProgress))
        .step;
    expect(
      next,
      isNot(current),
      reason: 'Step must pass validation before continuing',
    );
    current = next;
  }
}

Future<void> expectRecoveredDraft(WidgetTester tester) async {
  await tester.scrollUntilVisible(
    find.byTooltip('Show recovery details'),
    -200,
    scrollable: find.byType(Scrollable).first,
  );
  expect(find.text('Draft recovered'), findsOneWidget);
  await tester.tap(find.byTooltip('Show recovery details'));
  await tester.pumpAndSettle();
  expect(find.textContaining('Unfinished draft recovered'), findsOneWidget);
}

EventCustomizationData reviewData() => EventCustomizationData(
  eventType: 'wedding',
  eventDate: DateTime(2030, 1, 2),
  eventTime: '14:00',
  eventEndTime: '18:00',
  guestCount: 50,
  eventLocation: 'Ormoc City',
  eventAddress: 'Main Street',
  selectedFoods: ['Rice'],
  selectedDecorations: ['Flowers'],
  selectedFurniture: ['Tables'],
  selectedAddOns: [],
  willArrangeOwnAddOns: false,
  customerArrangedAddOnsNote: '',
  specialRequest: 'No peanuts',
);

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = PreparationAuth();
  });
  const callableChannel = BasicMessageChannel<Object?>(
    'dev.flutter.pigeon.cloud_functions_platform_interface.CloudFunctionsHostApi.call',
    functions_host.CloudFunctionsHostApi.pigeonChannelCodec,
  );
  const queryChannel = BasicMessageChannel<Object?>(
    'dev.flutter.pigeon.cloud_firestore_platform_interface.FirebaseFirestoreHostApi.queryGet',
    AvailabilityQueryCodec(),
  );
  final callableNames = <String>[];
  setUp(() {
    callableNames.clear();
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockDecodedMessageHandler<Object?>(callableChannel, (
          message,
        ) async {
          final arguments = (message as List).single as Map;
          callableNames.add(arguments['functionName'] as String);
          // Fail closed: no callable ever reaches a native Firebase plugin.
          return [
            'unavailable',
            'Blocked by preparation regression test',
            null,
          ];
        });
    GuestAuth.signedIn = true;
    PreparationAuth.owner = 'customer-1';
    eventDraftPersistence = EventDraftPersistence(DraftStore());
    preparationDraftMemory.clear();
    SharedPreferences.setMockInitialValues({});
  });
  tearDown(() {
    expect(callableNames, isNot(contains('submitBookingRequest')));
    expect(callableNames, isNot(contains('createPaymentSession')));
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
      ..setMockDecodedMessageHandler<Object?>(callableChannel, null)
      ..setMockDecodedMessageHandler<Object?>(queryChannel, null);
    GuestAuth.signedIn = false;
    preparationDraftMemory.clear();
  });
  testWidgets(
    'special requests remain editable only in Step 1 and survive Step 3 review',
    (tester) async {
      await seedDraft();
      final repo = PreparationRepository();
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      final request = find.byWidgetPredicate(
        (w) => w is TextField && w.minLines == 4 && w.maxLines == 6,
      );
      await tester.scrollUntilVisible(
        request,
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Special requests (optional)'), findsOneWidget);
      expect(tester.widget<TextField>(request).controller!.text, 'No peanuts');
      await tester.enterText(request, 'Keep the saved dietary request');
      await openStep(tester, '3 Services');
      expect(find.text('Customize your event'), findsOneWidget);
      expect(find.text('STEP 3 OF 4'), findsNothing);
      await expectRecoveredDraft(tester);
      expect(find.text('Selected Package'), findsOneWidget);
      expect(
        find.textContaining('Published price (before tier choice):'),
        findsOneWidget,
      );
      await tester.tap(find.byTooltip('Draft actions'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Discard unfinished draft'));
      await tester.pumpAndSettle();
      expect(find.text('Discard unfinished draft?'), findsOneWidget);
      await tester.tap(find.text('Keep draft'));
      await tester.pumpAndSettle();
      expect(request, findsNothing);
      expect(find.text('I will arrange my own add-ons'), findsNothing);
      await tester.scrollUntilVisible(
        find.byType(BookingPreparationPrice),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.byType(BookingPreparationPrice), findsOneWidget);
      expect(find.text('Add event services'), findsNothing);
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      final review = tester.widget<BookingSummaryScreen>(
        find.byType(BookingSummaryScreen),
      );
      expect(
        review.customization.specialRequest,
        'Keep the saved dietary request',
      );
      expect(review.customization.selectedAddOns, isEmpty);
      expect(repo.unexpected, isEmpty);
    },
  );
  for (final structure in ['fixed', 'customizable']) {
    for (final pricing in ['per_pax', 'per_bundle']) {
      testWidgets(
        'V2 $structure $pricing initial tier includes published items',
        (tester) async {
          final package = preparationPackage({
            'sharedContractVersion': 2,
            'offerStructure': structure,
            'pricingModel': pricing,
            'serviceOptions': {
              'full_service': {
                'price': 650,
                'decorInclusions': ['Full decor'],
                'furnitureInclusions': ['Full table'],
              },
            },
          });
          await tester.pumpWidget(
            MaterialApp(
              home: EventCustomizationScreen(
                provider: provider(),
                eventPackage: package,
                repository: PreparationRepository(),
                initialServiceTier: 'full_service',
              ),
            ),
          );
          await tester.pumpAndSettle();
          final dynamic state = tester.state(
            find.byType(EventCustomizationScreen),
          );
          expect(state.selectedDecorations, ['Flowers', 'Full decor']);
          expect(state.selectedFurniture, ['Tables', 'Full table']);
          expect(
            preparationEstimate(
              package,
              [],
              serviceTier: 'full_service',
              guests: 30,
            ),
            pricing == 'per_pax' ? 19500 : 650,
          );
          expect(
            preparationEstimate(
              package,
              [
                {'price': 125.50},
              ],
              serviceTier: 'full_service',
              guests: 30,
            ),
            pricing == 'per_pax' ? 19625.50 : 775.50,
          );
        },
      );
      testWidgets('V2 $structure $pricing draft tiers and review estimates', (
        tester,
      ) async {
        phone(tester);
        final package = preparationPackage({
          'sharedContractVersion': 2,
          'revision': 1,
          'offerStructure': structure,
          'pricingModel': pricing,
          'occasionMatchIds': ['Wedding'],
          'serviceOptions': {
            'drop_off': {
              'price': 400,
              'decorInclusions': ['Drop decor'],
              'furnitureInclusions': ['Drop table'],
            },
            'full_service': {
              'price': 650,
              'decorInclusions': ['Full decor'],
              'furnitureInclusions': ['Full table'],
            },
          },
        });
        await seedDraft();
        final saved = (await eventDraftPersistence.read(
          'customer-1',
          'caterer-1',
          'package-1',
        ))!;
        saved['tier'] = 'full_service';
        saved['decorations'] = structure == 'fixed'
            ? ['Stale']
            : ['Flowers', 'Full decor', 'Stale'];
        saved['furniture'] = structure == 'fixed'
            ? ['Stale']
            : ['Tables', 'Full table', 'Stale'];
        await eventDraftPersistence.save(
          'customer-1',
          'caterer-1',
          'package-1',
          saved,
          () => 'customer-1',
        );
        final repo = PreparationRepository()..current = package;
        await tester.pumpWidget(
          MaterialApp(
            home: EventCustomizationScreen(
              provider: provider(),
              eventPackage: package,
              repository: repo,
              initialServiceTier: 'drop_off',
            ),
          ),
        );
        await tester.pumpAndSettle();
        final dynamic state = tester.state(
          find.byType(EventCustomizationScreen),
        );
        expect(state.selectedServiceTier, 'full_service');
        expect(state.selectedDecorations, ['Flowers', 'Full decor']);
        expect(state.selectedFurniture, ['Tables', 'Full table']);
        await openStep(tester, '2 Package');
        await tester.scrollUntilVisible(
          find.byType(ServiceOptionCards),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        final cards = tester.widget<ServiceOptionCards>(
          find.byType(ServiceOptionCards),
        );
        cards.onSelected!('drop_off');
        await tester.pumpAndSettle();
        expect(
          state.selectedDecorations,
          structure == 'fixed' ? ['Flowers', 'Drop decor'] : ['Flowers'],
        );
        expect(
          state.selectedFurniture,
          structure == 'fixed' ? ['Tables', 'Drop table'] : ['Tables'],
        );
        cards.onSelected!('full_service');
        await tester.pumpAndSettle();
        for (final step in ['2 Package']) {
          await openStep(tester, step);
          await tester.scrollUntilVisible(
            find.byType(BookingPreparationPrice),
            200,
            scrollable: find.byType(Scrollable).first,
          );
          final card = tester.widget<BookingPreparationPrice>(
            find.byType(BookingPreparationPrice),
          );
          expect(card.package, same(package));
          expect(card.serviceTier, 'full_service');
          expect(card.guests, 50);
          expect(card.addons, isEmpty);
          expect(
            preparationEstimateText(
              card.package,
              card.addons,
              serviceTier: card.serviceTier,
              guests: card.guests,
            ),
            'Known estimate: ${FeastaPriceFormatter.format(pricing == 'per_pax' ? 32500 : 650)}',
          );
        }
        await openStep(tester, '3 Services');
        await tester.scrollUntilVisible(
          find.byType(BookingPreparationPrice),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.byType(BookingPreparationPrice), findsOneWidget);
        expect(find.text('Add event services'), findsNothing);
        final decorations = List<String>.from(
          state.selectedDecorations as List,
        );
        final furniture = List<String>.from(state.selectedFurniture as List);
        await tester.tap(find.text('Review booking'));
        await tester.pumpAndSettle();
        expect(
          find.byType(BookingSummaryScreen),
          findsOneWidget,
          reason: tester
              .widgetList<Text>(find.byType(Text))
              .map((t) => t.data)
              .join(' | '),
        );
        final review = tester.widget<BookingSummaryScreen>(
          find.byType(BookingSummaryScreen),
        );
        expect(review.customization.selectedDecorations, decorations);
        expect(review.customization.selectedFurniture, furniture);
        expect(review.eventPackage, same(package));
        expect(review.customization.guestCount, 50);
        expect(review.customization.serviceTier, 'full_service');
        expect(review.customization.selectedAddOns, isEmpty);
        await tester.scrollUntilVisible(
          find.text('Booking estimate'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        final priceCard = find.ancestor(
          of: find.text('Booking estimate'),
          matching: find.byType(FeastaCard),
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text('Selected service'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text('Full-Service Catering'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text('Estimated service price'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text('Estimated total'),
          ),
          findsOneWidget,
        );
        final expectedSubtotal = pricing == 'per_pax' ? 32500.0 : 650.0;
        final expectedFee = customerFeastaServiceFeeEstimatePesos(
          expectedSubtotal,
        )!;
        final expectedTotal = customerEstimatedTotalWithServiceFeePesos(
          expectedSubtotal,
        )!;
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text('FEASTA service fee (0.2%)'),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text(FeastaPriceFormatter.format(expectedSubtotal)),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text(FeastaPriceFormatter.format(expectedFee)),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: priceCard,
            matching: find.text(FeastaPriceFormatter.format(expectedTotal)),
          ),
          findsOneWidget,
        );
        expect(find.textContaining('Estimate unavailable'), findsNothing);
        expect(repo.unexpected, isEmpty);
      });
    }
  }
  for (final source in ['catering_provider', 'feasta_addon_provider']) {
    testWidgets(
      'duplicate $source record blocks recovery without displaying an inflated estimate',
      (tester) async {
        phone(tester);
        await seedDraft();
        final store = eventDraftPersistence.store as DraftStore;
        final key = eventDraftPersistence.key(
          'customer-1',
          'caterer-1',
          'package-1',
        );
        final record = jsonDecode(store.values[key]!) as Map<String, dynamic>;
        final addon = {
          'addonId': 'duplicate',
          'providerId': 'caterer-1',
          'source': source,
        };
        (record['form'] as Map)['addons'] = [addon, addon];
        final raw = jsonEncode(record);
        store.values[key] = raw;
        final repo = PreparationRepository();
        await tester.pumpWidget(
          MaterialApp(
            home: EventCustomizationScreen(
              provider: provider(),
              eventPackage: preparationPackage(),
              repository: repo,
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(
          find.textContaining('could not be safely recovered'),
          findsOneWidget,
        );
        expect(find.textContaining('Known estimate:'), findsNothing);
        expect(find.byType(CustomizationProgress), findsNothing);
        expect(repo.validations, 0);
        expect(store.values[key], raw);
      },
    );
  }
  testWidgets(
    'canceling valid draft deletion preserves data and duplicate dialog requests are ignored',
    (tester) async {
      phone(tester);
      await seedDraft();
      final store = eventDraftPersistence.store as DraftStore;
      final original = Map<String, String>.from(store.values);
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final discard = tester
          .widget<TextButton>(
            find.widgetWithText(TextButton, 'Discard unfinished draft'),
          )
          .onPressed!;
      discard();
      discard();
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
      await tester.tap(find.text('Keep draft'));
      await tester.pumpAndSettle();
      expect(store.values, original);
      expect(store.deleteCalls, 0);
      expect(find.byType(CustomizationProgress), findsOneWidget);
      expect(find.text('Discarding unfinished draft?'), findsNothing);
    },
  );
  for (final outcome in ['success', 'failure', 'account change', 'disposal']) {
    testWidgets('delayed draft deletion: $outcome', (tester) async {
      phone(tester);
      await seedDraft();
      final store = eventDraftPersistence.store as DraftStore;
      final key = eventDraftPersistence.key(
        'customer-1',
        'caterer-1',
        'package-1',
      );
      final original = store.values[key];
      const otherKey = 'unrelated_draft';
      store.values[otherKey] = 'untouched';
      store.deleteGate = Completer<void>();
      store.failDelete = outcome == 'failure';
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => Scaffold(
              body: TextButton(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => EventCustomizationScreen(
                      provider: provider(),
                      eventPackage: preparationPackage(),
                      repository: PreparationRepository(),
                    ),
                  ),
                ),
                child: const Text('Open customization'),
              ),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open customization'));
      await tester.pumpAndSettle();
      // Keep stale callbacks to exercise the guards as well as the visible UI.
      final discard = tester
          .widget<TextButton>(
            find.widgetWithText(TextButton, 'Discard unfinished draft'),
          )
          .onPressed!;
      final next = tester
          .widget<FeastaPrimaryButton>(
            find.widgetWithText(FeastaPrimaryButton, 'Continue'),
          )
          .onPressed;
      await tester.scrollUntilVisible(
        find.byWidgetPredicate(
          (widget) =>
              widget is TextField && widget.decoration?.labelText == 'Guests',
        ),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      final fields = tester
          .widgetList<TextField>(find.byType(TextField))
          .toList();
      final guest = fields.firstWhere(
        (field) => field.keyboardType == TextInputType.number,
      );
      // A change schedules a debounce immediately before confirmed deletion.
      discard();
      await tester.pumpAndSettle();
      guest.controller!.text = '51';
      guest.onChanged!('51');
      await tester.tap(find.text('Discard'));
      await tester.pump();
      await tester.pump();
      expect(find.text('Discarding unfinished draft?'), findsOneWidget);
      expect(find.byType(TextField), findsNothing);
      expect(store.deleteCalls, 1);
      final writes = store.writes;
      guest.onChanged!('999');
      next?.call();
      discard();
      await tester.binding.handlePopRoute();
      await tester.pump(const Duration(seconds: 1));
      expect(find.text('Discarding unfinished draft?'), findsOneWidget);
      expect(store.deleteCalls, 1);
      expect(store.writes, writes);
      if (outcome == 'account change') {
        PreparationAuth.owner = 'customer-2';
        final other = eventDraftPersistence.key(
          'customer-2',
          'caterer-1',
          'package-1',
        );
        store.values[other] = 'other customer';
      }
      if (outcome == 'disposal') {
        await tester.pumpWidget(const SizedBox.shrink());
        await tester.pump();
      }
      store.deleteGate!.complete();
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 1));
      expect(store.values[otherKey], 'untouched');
      if (outcome == 'failure') {
        expect(store.values[key], original);
        expect(
          find.textContaining('Draft could not be deleted'),
          findsOneWidget,
        );
        expect(find.byType(CustomizationProgress), findsOneWidget);
        // Stale edit callback was ignored: only the pre-delete guest edit remains.
        next?.call();
        await tester.pumpAndSettle();
        expect(
          tester
              .widget<CustomizationProgress>(find.byType(CustomizationProgress))
              .step,
          1,
        );
        await tester.pump(const Duration(seconds: 1));
        final retained = await eventDraftPersistence.read(
          'customer-1',
          'caterer-1',
          'package-1',
        );
        expect(retained!['guests'], 51);
      } else {
        expect(store.values.containsKey(key), isFalse);
        if (outcome == 'account change') {
          expect(
            store.values[eventDraftPersistence.key(
              'customer-2',
              'caterer-1',
              'package-1',
            )],
            'other customer',
          );
          expect(find.textContaining('Please sign in again'), findsOneWidget);
        }
      }
      expect(tester.takeException(), isNull);
      expect(original, isNotNull);
      expect(callableNames, isEmpty);
    });
  }
  testWidgets(
    'recovery refreshes both add-on sources and removes unavailable or foreign selections',
    (tester) async {
      phone(tester);
      await seedDraft();
      final saved = (await eventDraftPersistence.read(
        'customer-1',
        'caterer-1',
        'package-1',
      ))!;
      AddonModel addon(String id, String providerId, double price) =>
          AddonModel(
            id: id,
            providerId: providerId,
            name: id,
            description: 'Current',
            category: 'staff',
            price: price,
            isAvailable: true,
            isActive: true,
            providerBusinessName: providerId,
            providerType: 'catering_provider',
          );
      Map<String, dynamic> ref(String id, String providerId, String source) => {
        'addonId': id,
        'providerId': providerId,
        'source': source,
        'price': 1,
      };
      await eventDraftPersistence.save('customer-1', 'caterer-1', 'package-1', {
        ...saved,
        'step': 2,
        'addons': [
          ref('staff', 'caterer-1', 'catering_provider'),
          ref('market', 'market-provider', 'feasta_addon_provider'),
          ref('foreign', 'foreign-provider', 'catering_provider'),
          ref('gone', 'caterer-1', 'catering_provider'),
        ],
      }, () => 'customer-1');
      final repo = PreparationRepository()
        ..addons = [
          addon('staff', 'caterer-1', 900),
          addon('market', 'market-provider', 700),
          addon('foreign', 'foreign-provider', 600),
        ];
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await expectRecoveredDraft(tester);
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      final review = tester.widget<BookingSummaryScreen>(
        find.byType(BookingSummaryScreen),
      );
      expect(review.customization.selectedAddOns.map((a) => a['addonId']), [
        'staff',
        'market',
      ]);
      expect(review.customization.selectedAddOns.map((a) => a['price']), [
        900,
        700,
      ]);
      expect(review.preparationOnly, isTrue);
    },
  );
  testWidgets(
    'legacy services draft resumes customization and permits deliberate service removal',
    (tester) async {
      phone(tester);
      await seedDraft();
      final addon = AddonModel(
        id: 'saved-service',
        providerId: 'caterer-1',
        name: 'Saved staff',
        description: '',
        category: 'staff',
        price: 700,
        isAvailable: true,
        isActive: true,
        providerBusinessName: 'Ana Catering',
        providerType: 'catering_provider',
      );
      final saved = (await eventDraftPersistence.read(
        'customer-1',
        'caterer-1',
        'package-1',
      ))!;
      await eventDraftPersistence.save('customer-1', 'caterer-1', 'package-1', {
        ...saved,
        'step': 2,
        'addons': [addon.toBookingMap(source: 'catering_provider')],
      }, () => 'customer-1');
      final repo = PreparationRepository()..addons = [addon];
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<CustomizationProgress>(find.byType(CustomizationProgress))
            .step,
        1,
      );
      expect(find.byType(BookingSummaryScreen), findsNothing);
      await tester.scrollUntilVisible(
        find.text('Selected event services'),
        180,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Selected event services'), findsOneWidget);
      final before = (await eventDraftPersistence.read(
        'customer-1',
        'caterer-1',
        'package-1',
      ))!;
      expect((before['addons'] as List).single['addonId'], 'saved-service');
      await tester.scrollUntilVisible(
        find.widgetWithText(TextButton, 'Remove'),
        120,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, 'Remove'));
      await tester.pumpAndSettle();
      final after = (await eventDraftPersistence.read(
        'customer-1',
        'caterer-1',
        'package-1',
      ))!;
      expect(after['addons'], isEmpty);
      expect(after['notes'], 'No peanuts');
      expect(find.text('Add event services'), findsNothing);
    },
  );

  testWidgets(
    'fresh process restores saved step, tier and notes before initial defaults',
    (tester) async {
      phone(tester);
      await seedDraft();
      final saved = (await eventDraftPersistence.read(
        'customer-1',
        'caterer-1',
        'package-1',
      ))!;
      final package = preparationPackage({
        'serviceOptions': {
          'full_service': {'price': 15000},
          'drop_off': {'price': 5000},
        },
      });
      await eventDraftPersistence.save('customer-1', 'caterer-1', 'package-1', {
        ...saved,
        'step': 2,
        'tier': 'full_service',
        'themeChoice': 'custom',
        'customTheme': 'Ocean blue',
      }, () => 'customer-1');
      eventDraftPersistence = EventDraftPersistence(
        eventDraftPersistence.store,
      );
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: package,
            initialServiceTier: 'drop_off',
            repository: PreparationRepository()..current = package,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<CustomizationProgress>(find.byType(CustomizationProgress))
            .step,
        1,
      );
      await expectRecoveredDraft(tester);
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      final review = tester.widget<BookingSummaryScreen>(
        find.byType(BookingSummaryScreen),
      );
      expect(review.customization.serviceTier, 'full_service');
      expect(review.customization.specialRequest, contains('Ocean blue'));
      expect(review.customization.specialRequest, contains('No peanuts'));
      expect(review.preparationOnly, isTrue);
      expect(find.text('Submit booking request'), findsNothing);
    },
  );
  testWidgets('unreadable draft is retained until confirmed discard', (
    tester,
  ) async {
    phone(tester);
    final store = eventDraftPersistence.store as DraftStore;
    final key = eventDraftPersistence.key(
      'customer-1',
      'caterer-1',
      'package-1',
    );
    store.values[key] = 'broken';
    await tester.pumpWidget(
      MaterialApp(
        home: EventCustomizationScreen(
          provider: provider(),
          eventPackage: preparationPackage(),
          repository: PreparationRepository(),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(store.values[key], 'broken');
    expect(find.byType(CustomizationProgress), findsNothing);
    await tester.tap(find.text('Discard unfinished draft'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Keep draft'));
    await tester.pumpAndSettle();
    expect(store.values[key], 'broken');
    await tester.tap(find.text('Discard unfinished draft'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Discard'));
    await tester.pumpAndSettle();
    expect(store.values.containsKey(key), isFalse);
    expect(find.byType(CustomizationProgress), findsOneWidget);
    expect(callableNames, isEmpty);
  });
  testWidgets(
    'compact review groups selections and service sources on a small screen',
    (tester) async {
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final data = reviewData();
      data.selectedAddOns.addAll([
        {
          'name': 'Catering lights',
          'source': 'catering_provider',
          'price': 500,
        },
        {
          'name': 'Photo booth',
          'source': 'feasta_addon_provider',
          'providerBusinessName': 'Photo team',
          'price': 900,
        },
      ]);
      await tester.pumpWidget(
        MaterialApp(
          home: BookingSummaryScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            customization: data,
          ),
        ),
      );
      await tester.pumpAndSettle();
      for (final text in [
        'Event details',
        'Main Street',
        'Package & customization',
        'Food selections',
        'Optional event services',
        'Catering lights',
        'Photo booth',
        'Photo team \u2022 FEASTA marketplace',
        'Booking estimate',
      ]) {
        await tester.scrollUntilVisible(
          find.text(text),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text(text), findsOneWidget);
        expect(tester.takeException(), isNull);
      }
      expect(find.text('Submit booking request'), findsNothing);
      expect(callableNames, isEmpty);
    },
  );
  testWidgets(
    'review selections remain readable on a small screen at 200 percent text',
    (tester) async {
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final data = reviewData();
      data.selectedAddOns.addAll([
        {
          'name': 'Catering lights',
          'source': 'catering_provider',
          'price': 500,
        },
        {
          'name': 'Photo booth',
          'source': 'feasta_addon_provider',
          'providerBusinessName': 'Photo team',
          'price': 900,
        },
      ]);
      await tester.pumpWidget(
        MaterialApp(
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2)),
            child: child!,
          ),
          home: BookingSummaryScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            customization: data,
          ),
        ),
      );
      await tester.pumpAndSettle();
      for (final text in [
        'Event details',
        'Main Street',
        'Package & customization',
        'Food selections',
        'Optional event services',
        'Catering lights',
        'Photo booth',
        'Photo team \u2022 FEASTA marketplace',
        'Booking estimate',
      ]) {
        await tester.scrollUntilVisible(
          find.text(text),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.text(text), findsOneWidget);
        expect(tester.takeException(), isNull);
      }
      expect(find.text('Submit booking request'), findsNothing);
      expect(callableNames, isEmpty);
    },
  );
  testWidgets(
    'omitted preparationOnly defaults to safe review without submission',
    (tester) async {
      phone(tester);
      final screen = BookingSummaryScreen(
        provider: provider(),
        eventPackage: preparationPackage(),
        customization: reviewData(),
      );
      expect(screen.preparationOnly, isTrue);
      await tester.pumpWidget(MaterialApp(home: screen));
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Preparation only. Availability is unverified. No booking has been sent.',
        ),
        findsOneWidget,
      );
      expect(find.text('Submit booking request'), findsNothing);
      expect(find.text('Edit event'), findsOneWidget);
      expect(callableNames, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'availability without a session blocks all reads and progression',
    (tester) async {
      phone(tester);
      var reads = 0;
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockDecodedMessageHandler<Object?>(queryChannel, (_) async {
            reads++;
            return null;
          });
      await tester.pumpWidget(
        MaterialApp(
          home: AvailabilityCheckScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            customization: reviewData(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(reads, 0);
      expect(callableNames, isEmpty);
      expect(find.text('Continue to Booking Summary'), findsNothing);
      expect(find.text('Submit booking request'), findsNothing);
    },
  );
  testWidgets(
    'preparation review opens only disclosure callable and keeps submission disabled',
    (tester) async {
      phone(tester);
      await seedDraft();
      final repo = PreparationRepository();
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await openStep(tester, '3 Services');
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      expect(
        tester
            .widget<BookingSummaryScreen>(find.byType(BookingSummaryScreen))
            .preparationOnly,
        isTrue,
      );
      expect(
        find.byWidgetPredicate(
          (widget) =>
              widget is Text &&
              widget.semanticsLabel == 'Review Booking & Payment Agreement',
        ),
        findsNothing,
      );
      final refundLink = find.byWidgetPredicate(
        (widget) =>
            widget is Text && widget.semanticsLabel == 'Review Refund Policy',
      );
      await tester.scrollUntilVisible(
        refundLink,
        250,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(refundLink);
      await tester.pumpAndSettle();
      expect(find.byType(BookingRefundPolicyReviewScreen), findsOneWidget);
      expect(
        callableNames.where((name) => name != 'getCustomerProviderTaxPreview'),
        ['getBookingRefundPolicyDisclosures'],
      );
      expect(find.byType(CheckboxListTile), findsNothing);
      expect(find.text('Reload current refund policies'), findsOneWidget);
      expect(find.text('Submit booking request'), findsNothing);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.byType(BookingSummaryScreen), findsOneWidget);
      expect(repo.unexpected, isEmpty);
    },
  );
  for (final image in [null, 'https://invalid.example/missing-package.jpg']) {
    testWidgets('missing or failed package image keeps hero compact ($image)', (
      tester,
    ) async {
      final package = preparationPackage({
        'imageUrl': image,
        'imageUrls': <String>[],
      });
      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            sessions: readyPreparationSessions(),
            provider: provider(),
            eventPackage: package,
            repository: PreparationRepository(),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        tester
            .getSize(find.byKey(const ValueKey('package-details-hero')))
            .height,
        112,
      );
      expect(find.text('Select Package'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
  testWidgets(
    'Continue and Back retain draft fields; keyboard hides sticky footer',
    (tester) async {
      phone(tester);
      await seedDraft();
      final repo = PreparationRepository();
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.textContaining('Step 1 of 3'), findsOneWidget);
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      expect(find.textContaining('Step 2 of 3'), findsOneWidget);
      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.text('Street details'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Main Street, District 1'), findsOneWidget);
      final address = find.byWidgetPredicate(
        (w) =>
            w is TextField && w.controller?.text == 'Main Street, District 1',
      );
      await tester.enterText(address, 'Edited venue');
      tester.view.viewInsets = const FakeViewPadding(bottom: 300);
      await tester.pumpAndSettle();
      expect(find.text('Continue'), findsNothing);
      tester.view.viewInsets = FakeViewPadding.zero;
      tester.testTextInput.hide();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Continue'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Back'));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.text('Street details'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Edited venue'), findsOneWidget);
      expect(repo.unexpected, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'Select Package opens customization and direct review; edits persist',
    (tester) async {
      phone(tester);
      await seedDraft();
      final repo = PreparationRepository();
      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            bookingEligibilityCheck: (_) async => true,
            sessions: readyPreparationSessions(),
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('Select Package'), findsOneWidget);
      await tester.tap(find.text('Select Package'));
      await tester.pumpAndSettle();
      expect(find.byType(EventCustomizationScreen), findsOneWidget);
      await openStep(tester, '1 Details');
      await tester.scrollUntilVisible(
        find.text('Street details'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Main Street, District 1'), findsOneWidget);
      await tester.enterText(
        find.byWidgetPredicate(
          (widget) =>
              widget is TextField &&
              widget.controller?.text == 'Main Street, District 1',
        ),
        'Edited package venue',
      );
      await openStep(tester, '3 Services');
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      expect(find.byType(AvailabilityCheckScreen), findsNothing);
      expect(find.byType(BookingSummaryScreen), findsOneWidget);
      final review = tester.widget<BookingSummaryScreen>(
        find.byType(BookingSummaryScreen),
      );
      expect(review.customization.eventAddress, 'Edited package venue');
      expect(review.customization.specialRequest, 'No peanuts');
      expect(find.text('Submit booking request'), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      expect(find.byType(EventCustomizationScreen), findsOneWidget);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      await tester.tap(find.text('Leave customization'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Select Package'));
      await tester.pumpAndSettle();
      await openStep(tester, '1 Details');
      await tester.scrollUntilVisible(
        find.text('Street details'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      expect(find.text('Edited package venue'), findsOneWidget);
      expect(repo.validations, 5);
      expect(repo.unexpected, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'unpublished and offline selection keep the customer on package details',
    (tester) async {
      final repo = PreparationRepository()..current = null;
      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            bookingEligibilityCheck: (_) async => true,
            sessions: readyPreparationSessions(),
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Select Package'));
      await tester.pumpAndSettle();
      expect(find.byType(EventCustomizationScreen), findsNothing);
      expect(find.textContaining('no longer available'), findsWidgets);
      repo.fail = true;
      await tester.tap(find.text('Select Package'));
      await tester.pumpAndSettle();
      expect(find.textContaining('could not verify'), findsWidgets);
      expect(repo.unexpected, isEmpty);
    },
  );
  testWidgets(
    'package withdrawn before review is rejected without submitting',
    (tester) async {
      await seedDraft();
      final repo = PreparationRepository()..current = null;
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.textContaining('could not be safely recovered'),
        findsOneWidget,
      );
      expect(find.byType(BookingSummaryScreen), findsNothing);
      expect(find.byType(CustomizationProgress), findsNothing);
      expect(repo.unexpected, isEmpty);
    },
  );
  testWidgets(
    'guest package inspection retains login boundary without drafting or writes',
    (tester) async {
      GuestAuth.signedIn = false;
      final repo = PreparationRepository();
      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            sessions: readyPreparationSessions(),
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Select Package'));
      await tester.pumpAndSettle();
      expect(
        find.text(
          'Please log in or create an account to customize your event and continue booking.',
        ),
        findsOneWidget,
      );
      expect(find.byType(EventCustomizationScreen), findsNothing);
      expect(repo.validations, 0);
      expect(repo.unexpected, isEmpty);
      await tester.binding.handlePopRoute();
      await tester.pumpAndSettle();
      for (var i = 0; i < 6; i++) {
        await tester.pump(const Duration(seconds: 11));
      }
    },
  );
  testWidgets(
    'food and add-on selections use current published prices in review',
    (tester) async {
      await seedDraft();
      AddonModel addon(double price) => AddonModel(
        id: 'staff',
        providerId: 'caterer-1',
        name: 'Extra staff',
        description: 'Service staff',
        category: 'staff',
        price: price,
        isAvailable: true,
        isActive: true,
        providerBusinessName: 'Ana Catering',
        providerType: 'catering_provider',
      );
      final saved = (await eventDraftPersistence.read(
        'customer-1',
        'caterer-1',
        'package-1',
      ))!;
      await eventDraftPersistence.save('customer-1', 'caterer-1', 'package-1', {
        ...saved,
        'addons': [addon(500).toBookingMap(source: 'catering_provider')],
      }, () => 'customer-1');
      final repo = PreparationRepository()..addons = [addon(500)];
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: preparationPackage(),
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await openStep(tester, '2 Package');
      await tester.scrollUntilVisible(
        find.text('Fish'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Fish'));
      await tester.pumpAndSettle();
      await openStep(tester, '3 Services');
      expect(find.text('Add event services'), findsNothing);
      repo.addons = [addon(900)];
      await openStep(tester, '3 Services');
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      final review = tester.widget<BookingSummaryScreen>(
        find.byType(BookingSummaryScreen),
      );
      expect(review.customization.selectedFoods, ['Rice']);
      expect(review.customization.selectedAddOns.single['price'], 900);
      expect(
        preparationEstimate(
          review.eventPackage,
          review.customization.selectedAddOns,
        ),
        12900,
      );
      expect(find.text('Submit booking request'), findsNothing);
      expect(repo.unexpected, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets('manual address route returns address to the draft without maps', (
    tester,
  ) async {
    await seedDraft();
    final repo = PreparationRepository();
    await tester.pumpWidget(
      MaterialApp(
        home: EventCustomizationScreen(
          provider: provider(),
          eventPackage: preparationPackage(),
          repository: repo,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Enter address manually'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Enter address manually'));
    await tester.pumpAndSettle();
    expect(find.byType(ManualAddressScreen), findsOneWidget);
    // Use the existing form and its real validators, including its Ormoc defaults.
    final street = find.byWidgetPredicate(
      (w) =>
          w is TextField &&
          (w.decoration?.labelText?.startsWith('Street Name') ?? false),
    );
    final barangay = find.byWidgetPredicate(
      (w) =>
          w is TextField &&
          (w.decoration?.labelText?.startsWith('Barangay') ?? false),
    );
    await tester.enterText(street, 'New Street');
    await tester.enterText(barangay, 'District 2');
    tester.testTextInput.hide();
    await tester.pumpAndSettle();
    await tester.scrollUntilVisible(
      find.text('Save address'),
      150,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.tap(find.text('Save address'));
    await tester.pumpAndSettle();
    expect(find.byType(ManualAddressScreen), findsNothing);
    expect(find.textContaining('New Street'), findsWidgets);
    expect(repo.unexpected, isEmpty);
    expect(tester.takeException(), isNull);
  });
  testWidgets('new package choices reconcile stale selections before review', (
    tester,
  ) async {
    await seedDraft();
    final repo = PreparationRepository()
      ..current = preparationPackage({
        'foodInclusions': ['Rice'],
      });
    await tester.pumpWidget(
      MaterialApp(
        home: EventCustomizationScreen(
          provider: provider(),
          eventPackage: preparationPackage(),
          repository: repo,
        ),
      ),
    );
    await tester.pumpAndSettle();
    await openStep(tester, '3 Services');
    await tester.tap(find.text('Review booking'));
    await tester.pumpAndSettle();
    // Recovery already refreshed and removed the stale inclusion before review.
    expect(find.byType(BookingSummaryScreen), findsOneWidget);
    final review = tester.widget<BookingSummaryScreen>(
      find.byType(BookingSummaryScreen),
    );
    expect(review.customization.selectedFoods, ['Rice']);
    expect(repo.unexpected, isEmpty);
  });
  testWidgets('invalid typed guest count is rejected before review', (
    tester,
  ) async {
    await seedDraft();
    final repo = PreparationRepository();
    await tester.pumpWidget(
      MaterialApp(
        home: EventCustomizationScreen(
          provider: provider(),
          eventPackage: preparationPackage(),
          repository: repo,
        ),
      ),
    );
    await tester.pumpAndSettle();
    final guests = find.byWidgetPredicate(
      (w) => w is TextField && w.decoration?.labelText == 'Guests',
    );
    await tester.scrollUntilVisible(
      guests,
      200,
      scrollable: find.byType(Scrollable).first,
    );
    await tester.pumpAndSettle();
    await tester.enterText(guests, '0');
    tester.testTextInput.hide();
    await tester.pumpAndSettle();
    await tester.tap(find.text('Continue'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Guest count is outside'), findsOneWidget);
    expect(find.byType(BookingSummaryScreen), findsNothing);
    expect(repo.unexpected, isEmpty);
  });
  testWidgets(
    'published catering service and theme selections are preserved in review',
    (tester) async {
      await seedDraft();
      final package = preparationPackage({
        'serviceOptions': {
          'full_service': {
            'price': 15000,
            'includedServices': ['Staffed buffet'],
          },
        },
        'themeOptions': [
          {'id': 'garden', 'name': 'Garden'},
        ],
      });
      final repo = PreparationRepository()..current = package;
      await tester.pumpWidget(
        MaterialApp(
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: package,
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await openStep(tester, '2 Package');
      await tester.scrollUntilVisible(
        find.text('Full-Service Catering'),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.tap(find.text('Full-Service Catering').first);
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('theme-options-header')),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await Scrollable.ensureVisible(
        tester.element(find.byKey(const ValueKey('theme-options-header'))),
        alignment: 0.2,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('theme-options-header')));
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.text('Garden'),
        150,
        scrollable: find.byType(Scrollable).first,
      );
      await Scrollable.ensureVisible(
        tester.element(find.text('Garden')),
        alignment: 0.3,
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Garden'));
      await tester.pumpAndSettle();
      await openStep(tester, '3 Services');
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      final review = tester.widget<BookingSummaryScreen>(
        find.byType(BookingSummaryScreen),
      );
      expect(review.customization.serviceTier, 'full_service');
      expect(review.customization.packageThemeId, 'garden');
      expect(
        preparationEstimate(
          review.eventPackage,
          [],
          serviceTier: review.customization.serviceTier,
        ),
        15000,
      );
      expect(repo.unexpected, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );
  testWidgets(
    'review stays readable at enlarged text and never offers submission for unknown pricing',
    (tester) async {
      phone(tester);
      await seedDraft();
      final package = preparationPackage({'price': null});
      final repo = PreparationRepository()..current = package;
      await tester.pumpWidget(
        MaterialApp(
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2)),
            child: child!,
          ),
          home: EventCustomizationScreen(
            provider: provider(),
            eventPackage: package,
            repository: repo,
          ),
        ),
      );
      await tester.pumpAndSettle();
      await openStep(tester, '3 Services');
      await tester.tap(find.text('Review booking'));
      await tester.pumpAndSettle();
      expect(find.byType(BookingSummaryScreen), findsOneWidget);
      await tester.scrollUntilVisible(
        find.textContaining('Estimate unavailable'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pumpAndSettle();
      expect(find.text('Submit booking request'), findsNothing);
      expect(find.text('Edit event'), findsOneWidget);
      expect(repo.unexpected, isEmpty);
      expect(tester.takeException(), isNull);
    },
  );
  for (final scale in [1.0, 1.3, 2.0]) {
    testWidgets(
      'unknown pricing, capacity and responsive preparation at $scale',
      (tester) async {
        phone(tester);
        await seedDraft();
        final repo = PreparationRepository();
        repo.current = preparationPackage({
          'price': null,
          'maximumGuests': null,
          'guestCapacity': null,
          'foodInclusions': [],
          'decorInclusions': [],
          'furnitureInclusions': [],
        });
        await tester.pumpWidget(
          MaterialApp(
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(scale)),
              child: child!,
            ),
            home: EventCustomizationScreen(
              provider: provider(
                category: 'photographer',
                serviceType: 'addon',
              ),
              eventPackage: preparationPackage({
                'price': null,
                'maximumGuests': null,
                'guestCapacity': null,
                'foodInclusions': [],
                'decorInclusions': [],
                'furnitureInclusions': [],
              }),
              repository: repo,
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.textContaining('Estimate unavailable'),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        expect(find.textContaining('Estimate unavailable'), findsOneWidget);
        expect(find.text('Food choices'), findsNothing);
        await openStep(tester, '3 Services');
        await tester.scrollUntilVisible(
          find.byType(BookingPreparationPrice),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      },
    );
  }
}
