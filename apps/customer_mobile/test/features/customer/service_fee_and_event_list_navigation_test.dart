import 'package:feasta/core/helpers/platform_service_fee.dart';
import 'package:feasta/core/widgets/widgets.dart';
import 'package:feasta/features/authentication/data/repositories/feasta_repository.dart';
import 'package:feasta/features/customer/booking_attempt_coordinator.dart';
import 'package:feasta/features/customer/booking_refund_policy_controller.dart';
import 'package:feasta/features/customer/booking_summary_screen.dart';
import 'package:feasta/features/customer/customization_session.dart';
import 'package:feasta/features/customer/event_list/customer_event_list_screen.dart';
import 'package:feasta/features/customer/event_list/event_list_controller.dart';
import 'package:feasta/features/customer/event_list/event_list_scope.dart';
import 'package:feasta/features/customer/event_list/event_list_store.dart';
import 'package:feasta/shared/models/booking_refund_policy.dart';
import 'package:feasta/shared/models/customer_availability.dart';
import 'package:feasta/shared/models/event_customization_data.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_attempt_test.dart' show MemoryStore;
import 'booking_preparation_flow_test.dart' show PreparationAuth, reviewData;
import 'booking_preparation_test.dart' show preparationPackage;
import 'booking_refund_policy_test.dart' show refundFixture, refundResponse;
import 'customer_event_list_test.dart' show EventAuth, MemoryEventStorage;
import 'provider_discovery_test.dart' show GuestAuth, provider;

class _FeeTestRepository extends Fake implements FeastaRepository {
  _FeeTestRepository({
    this.commissionRateBps = defaultPlatformCommissionRateBps,
    this.taxStatus = 'vat_registered',
  });

  final int commissionRateBps;
  final String taxStatus;

  @override
  Future<int> getActivePlatformCommissionRateBps() async => commissionRateBps;

  @override
  Future<String> getCustomerProviderTaxPreview(String providerId) async =>
      taxStatus;

  @override
  Future<Set<String>> resolveBookingDisclosureProviders(
    BookingDisclosureRequest request,
  ) async => {request.toJson()['providerId'] as String};

  @override
  Future<RefundDisclosures> getBookingRefundPolicyDisclosures(
    BookingDisclosureRequest request,
  ) async {
    final providerId = request.toJson()['providerId'] as String;
    return RefundDisclosures.fromJson(
      refundResponse(policies: [refundFixture(provider: providerId)]),
    );
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = PreparationAuth();
  });

  group('platform_service_fee math (Web parity)', () {
    test('computes uncapped customer-paid fee with half-up rounding', () {
      // Default 20 bps (0.2%)
      expect(customerFeastaServiceFeeEstimatePesos(1000), 2.0);
      expect(customerFeastaServiceFeeEstimatePesos(4590), 9.18);
      expect(customerFeastaServiceFeeEstimatePesos(5000), 10.0);
      expect(customerFeastaServiceFeeEstimatePesos(100000), 200.0);
      expect(customerFeastaServiceFeeEstimatePesos(1000000), 2000.0);
      // Half-up tie: 250 centavos * 20 / 10000 = 0.5 -> 1 centavo
      expect(customerFeastaServiceFeeEstimatePesos(2.50), 0.01);

      // Custom dynamic Admin rates
      expect(customerFeastaServiceFeeEstimatePesos(1000, rateBps: 10), 1.0);
      expect(customerFeastaServiceFeeEstimatePesos(4590, rateBps: 200), 91.8);
      expect(
        customerEstimatedTotalWithServiceFeePesos(4590, rateBps: 20),
        4599.18,
      );
      expect(
        customerEstimatedTotalWithServiceFeePesos(4590, rateBps: 200),
        4681.80,
      );

      // Invalid inputs
      expect(customerFeastaServiceFeeEstimatePesos(null), isNull);
      expect(customerFeastaServiceFeeEstimatePesos(-1), isNull);
      expect(customerFeastaServiceFeeEstimatePesos(double.nan), isNull);
    });

    test('formats rate percentages and resolves settings safely', () {
      expect(formatPlatformCommissionRatePercent(20), '0.2%');
      expect(formatPlatformCommissionRatePercent(10), '0.1%');
      expect(formatPlatformCommissionRatePercent(150), '1.5%');
      expect(formatPlatformCommissionRatePercent(200), '2%');
      expect(formatPlatformCommissionRatePercent(25), '0.25%');

      expect(resolvePlatformCommissionRateBps(null), 20);
      expect(
        resolvePlatformCommissionRateBps({'platformCommissionRateBps': 200}),
        200,
      );
      expect(
        resolvePlatformCommissionRateBps({'platformCommissionRateBps': 0}),
        20,
      );
      expect(
        resolvePlatformCommissionRateBps({'platformCommissionRateBps': 10001}),
        20,
      );
    });
  });

  group('BookingSummaryScreen FEASTA service fee display', () {
    EventCustomizationData dropOffData() {
      final base = reviewData();
      return EventCustomizationData(
        eventType: base.eventType,
        eventDate: base.eventDate,
        eventTime: base.eventTime,
        eventEndTime: base.eventEndTime,
        guestCount: 20,
        eventLocation: base.eventLocation,
        eventAddress: base.eventAddress,
        selectedFoods: base.selectedFoods,
        selectedDecorations: base.selectedDecorations,
        selectedFurniture: base.selectedFurniture,
        selectedAddOns: const [],
        willArrangeOwnAddOns: false,
        customerArrangedAddOnsNote: '',
        specialRequest: '',
        serviceTier: 'drop_off',
      );
    }

    testWidgets(
      'displays dynamic FEASTA service fee, keeps VAT on service price only, and adds fee to Estimated total',
      (tester) async {
        GuestAuth.signedIn = true;
        PreparationAuth.owner = 'customer-fee';
        final repo = _FeeTestRepository(
          commissionRateBps: 200, // 2% Admin-configured rate
          taxStatus: 'vat_registered',
        );
        final package = preparationPackage({
          'name': 'Lechon Belly Package',
          'pricingModel': 'per_bundle',
          'price': 4590,
          'serviceOptions': {
            'drop_off': {'price': 4590, 'title': 'Drop-Off Catering'},
          },
        });
        final data = dropOffData();
        final caterer = provider();
        final refunds = BookingRefundPolicyController(
          loader: repo.getBookingRefundPolicyDisclosures,
          resolveProviders: repo.resolveBookingDisclosureProviders,
        );
        addTearDown(refunds.dispose);

        await tester.pumpWidget(
          MaterialApp(
            home: BookingSummaryScreen(
              provider: caterer,
              eventPackage: package,
              customization: data,
              repository: repo,
              refunds: refunds,
              attempts: BookingAttemptCoordinator(
                store: MemoryStore(),
                currentUid: () => 'customer-fee',
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        await tester.scrollUntilVisible(
          find.text('Estimated total'),
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();

        expect(find.text('FEASTA service fee (2%)'), findsOneWidget);
        expect(
          find.text('Added to total · provider receives 100% of listed price'),
          findsOneWidget,
        );
        expect(find.text(FeastaPriceFormatter.format(4590)), findsOneWidget);
        expect(find.text(FeastaPriceFormatter.format(91.80)), findsOneWidget);
        // Provider VAT stays computed strictly on ₱4,590.00 (4590 * 12 / 112 = 491.79)
        expect(find.text('Included provider VAT (12%)'), findsOneWidget);
        expect(find.text(FeastaPriceFormatter.format(491.79)), findsOneWidget);
        // Estimated total = 4590.00 + 91.80 = 4681.80
        expect(find.text(FeastaPriceFormatter.format(4681.80)), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });

  group('Event List back navigation from Review Booking', () {
    testWidgets(
      'Add to Event List -> View Event List -> Back arrow returns to Review Booking instead of Home',
      (tester) async {
        tester.view.physicalSize = const Size(412, 915);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        GuestAuth.signedIn = true;
        PreparationAuth.owner = 'customer-nav';
        final auth = EventAuth()..switchTo('customer-nav');
        final storage = MemoryEventStorage();
        final list = EventListController(
          store: EventListStore(storage: storage),
          authentication: auth,
        );
        addTearDown(list.dispose);
        addTearDown(auth.dispose);

        final repo = _FeeTestRepository(commissionRateBps: 20);
        final caterer = provider();
        final package = preparationPackage({
          'name': 'Lechon Belly Package',
          'pricingModel': 'per_bundle',
          'price': 4590,
          'serviceOptions': {
            'drop_off': {'price': 4590, 'title': 'Drop-Off Catering'},
          },
        });
        final base = reviewData();
        final data = EventCustomizationData(
          eventType: base.eventType,
          eventDate: base.eventDate,
          eventTime: base.eventTime,
          eventEndTime: base.eventEndTime,
          guestCount: 20,
          eventLocation: base.eventLocation,
          eventAddress: base.eventAddress,
          selectedFoods: base.selectedFoods,
          selectedDecorations: base.selectedDecorations,
          selectedFurniture: base.selectedFurniture,
          selectedAddOns: const [],
          willArrangeOwnAddOns: false,
          customerArrangedAddOnsNote: '',
          specialRequest: '',
          serviceTier: 'drop_off',
        );
        final changes = ChangeNotifier();
        addTearDown(changes.dispose);
        final session = CustomizationSession(
          uid: 'customer-nav',
          generation: 1,
          changes: changes,
          isCurrent: () => true,
        );
        addTearDown(session.dispose);
        final availability = CustomerAvailability.parse(
          {
            'results': [
              {
                'providerId': caterer.id,
                'available': true,
                'reasonCode': null,
                'message': 'Available.',
              },
            ],
          },
          uid: 'customer-nav',
          providerId: caterer.id,
          packageId: package.id,
          customization: data,
        );
        final refunds = BookingRefundPolicyController(
          loader: repo.getBookingRefundPolicyDisclosures,
          resolveProviders: repo.resolveBookingDisclosureProviders,
        );
        addTearDown(refunds.dispose);

        await tester.pumpWidget(
          EventListScope(
            controller: list,
            child: MaterialApp(
              builder: (context, child) => MediaQuery(
                data: MediaQuery.of(
                  context,
                ).copyWith(disableAnimations: true),
                child: child!,
              ),
              home: Builder(
                builder: (context) => Scaffold(
                  body: Center(
                    child: ElevatedButton(
                      onPressed: () {
                        Navigator.of(context).push<void>(
                          MaterialPageRoute<void>(
                            builder: (_) => BookingSummaryScreen(
                              provider: caterer,
                              eventPackage: package,
                              customization: data,
                              preparationOnly: false,
                              session: session,
                              availability: availability,
                              repository: repo,
                              refunds: refunds,
                              attempts: BookingAttemptCoordinator(
                                store: MemoryStore(),
                                currentUid: () => 'customer-nav',
                              ),
                            ),
                          ),
                        );
                      },
                      child: const Text('Customer Home Root'),
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Navigate from Home -> Review Booking.
        await tester.tap(find.text('Customer Home Root'));
        await tester.pumpAndSettle();
        expect(find.text('Review Booking'), findsOneWidget);

        // Tap Add to Event List -> View Event List in confirmation dialog.
        await tester.tap(find.text('Add to Event List'));
        await tester.pumpAndSettle();
        expect(find.text('View Event List'), findsOneWidget);

        await tester.tap(find.text('View Event List'));
        await tester.pumpAndSettle();
        expect(find.byType(CustomerEventListScreen), findsOneWidget);
        expect(find.text('My Event List'), findsOneWidget);

        // Verify Event List total card shows FEASTA service fee too.
        await tester.scrollUntilVisible(
          find.text('Estimated Event Total'),
          150,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();
        expect(find.text('Service subtotal'), findsOneWidget);
        expect(
          find.text('Estimated FEASTA service fee (0.2%)'),
          findsOneWidget,
        );
        expect(find.text('+${FeastaPriceFormatter.format(9.18)}'), findsOneWidget);
        expect(find.text(FeastaPriceFormatter.format(4599.18)), findsOneWidget);

        // Press AppBar Back arrow on My Event List -> must return to Review Booking, NOT Home.
        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();

        expect(find.byType(CustomerEventListScreen), findsNothing);
        expect(find.text('Review Booking'), findsOneWidget);
        expect(find.text('Customer Home Root'), findsNothing);
        expect(find.text('Already in Event List'), findsOneWidget);
        expect(tester.takeException(), isNull);

        // Now open Event List again, remove the package, and press Back ->
        // Review Booking must reset cleanly to enabled "Add to Event List"
        // (no stale "Already in Event List", "Review Event List", or "This entry was removed").
        await tester.tap(find.text('Review Event List'));
        await tester.pumpAndSettle();
        expect(find.byType(CustomerEventListScreen), findsOneWidget);

        await tester.tap(find.bySemanticsLabel('Remove Lechon Belly Package'));
        await tester.pumpAndSettle();
        expect(list.list!.entries, isEmpty);

        await tester.tap(find.byType(BackButton));
        await tester.pumpAndSettle();

        expect(find.byType(CustomerEventListScreen), findsNothing);
        expect(find.text('Review Booking'), findsOneWidget);
        expect(find.text('Add to Event List'), findsOneWidget);
        expect(find.text('Already in Event List'), findsNothing);
        expect(find.text('Review Event List'), findsNothing);
        expect(
          find.textContaining('This entry was removed'),
          findsNothing,
        );
        expect(find.text('Return to Event List'), findsNothing);
        expect(
          tester
              .widget<OutlinedButton>(
                find.widgetWithText(OutlinedButton, 'Add to Event List'),
              )
              .onPressed,
          isNotNull,
        );

        // Tapping Add to Event List again succeeds cleanly with the fresh revision.
        await tester.tap(find.text('Add to Event List'));
        await tester.pumpAndSettle();
        expect(find.text('View Event List'), findsOneWidget);
        await tester.tapAt(const Offset(10, 10)); // dismiss confirmation dialog
        await tester.pumpAndSettle();
        expect(list.list!.entries, hasLength(1));
        expect(find.text('Already in Event List'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });
}
