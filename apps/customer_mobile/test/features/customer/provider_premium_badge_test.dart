import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/core/helpers/provider_discovery.dart';
import 'package:feasta/core/theme/app_colors.dart';
import 'package:feasta/features/customer/customer_favorites_screen.dart';
import 'package:feasta/features/customer/customer_home_screen.dart';
import 'package:feasta/features/customer/customer_search_screen.dart';
import 'package:feasta/features/customer/package_details_screen.dart';
import 'package:feasta/features/customer/provider_profile_screen.dart';
import 'package:feasta/features/customer/widgets/provider_brand_visual.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:feasta/shared/models/promotion_model.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_preparation_flow_test.dart' show PreparationRepository;
import 'booking_preparation_test.dart' show preparationPackage;
import 'provider_discovery_test.dart'
    show
        DiscoveryRepository,
        GuestAuth,
        HomeAddressStorage,
        ProfileRepository,
        provider;
import 'test_occasion_catalog_fixture.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = GuestAuth();
  });

  group('ProviderModel premium subscription parsing', () {
    ProviderModel parse(Map<String, dynamic> data, {String id = 'prov-1'}) =>
        ProviderModel.fromDoc(_ProviderDoc(id, data));

    test('trusts only strict boolean true for isPremiumSubscriber', () {
      expect(
        parse({
          'verificationStatus': 'approved',
          'isPremiumSubscriber': true,
        }).isPremiumSubscriber,
        isTrue,
      );
      expect(
        parse({
          'verificationStatus': 'approved',
          'isPremiumSubscriber': true,
        }).showPremiumBadge,
        isTrue,
      );

      for (final raw in [false, null, 'true', 1, 'premium', <String>[]]) {
        final parsed = parse({
          'verificationStatus': 'approved',
          'isPremiumSubscriber': raw,
        });
        expect(parsed.isPremiumSubscriber, isFalse);
        expect(parsed.showPremiumBadge, isFalse);
      }
    });

    test('showPremiumBadge fails closed when provider is not approved', () {
      for (final status in ['draft', 'pending', 'rejected', null]) {
        final parsed = parse({
          'verificationStatus': status,
          'isPremiumSubscriber': true,
        });
        expect(parsed.isPremiumSubscriber, isTrue);
        expect(parsed.showPremiumBadge, isFalse);
      }
    });

    test('parses subscriptionDiscoveryBoost safely within [0, 10000]', () {
      expect(parse({'subscriptionDiscoveryBoost': 0}).subscriptionDiscoveryBoost, 0);
      expect(parse({'subscriptionDiscoveryBoost': 250}).subscriptionDiscoveryBoost, 250);
      expect(parse({'subscriptionDiscoveryBoost': 150.0}).subscriptionDiscoveryBoost, 150);
      expect(parse({'subscriptionDiscoveryBoost': 10000}).subscriptionDiscoveryBoost, 10000);

      for (final invalid in [
        null,
        -1,
        10001,
        12.5,
        double.nan,
        double.infinity,
        '250',
        true,
      ]) {
        expect(
          parse({'subscriptionDiscoveryBoost': invalid}).subscriptionDiscoveryBoost,
          0,
          reason: 'Expected invalid boost $invalid to fail closed to 0',
        );
      }
    });
  });

  test('compareProviderDiscoveryOrder matches web boost-first ordering', () {
    final regularPopular = provider(
      id: 'z-regular',
      name: 'Popular Basic',
      favoriteCount: 90,
      subscriptionDiscoveryBoost: 0,
    );
    final premiumBoosted = provider(
      id: 'a-premium',
      name: 'Boosted Premium',
      favoriteCount: 5,
      isPremiumSubscriber: true,
      subscriptionDiscoveryBoost: 100,
    );
    final higherBoost = provider(
      id: 'b-top',
      name: 'Higher Boost Premium',
      favoriteCount: 1,
      isPremiumSubscriber: true,
      subscriptionDiscoveryBoost: 250,
    );
    final regularTieA = provider(id: 'prov-a', favoriteCount: 10);
    final regularTieB = provider(id: 'prov-b', favoriteCount: 10);

    final sorted = [
      regularTieA,
      regularPopular,
      premiumBoosted,
      regularTieB,
      higherBoost,
    ]..sort(compareProviderDiscoveryOrder);

    expect(sorted.map((p) => p.id), [
      'b-top',
      'a-premium',
      'z-regular',
      'prov-b',
      'prov-a',
    ]);
  });

  group('Premium badge UI surfaces', () {
    testWidgets(
      'ProviderBrandVisual displays Premium badge for approved premium providers and verified icon for basic providers',
      (tester) async {
        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: Column(
                children: [
                  ProviderBrandVisual(
                    provider: provider(
                      id: 'premium',
                      name: 'Gold Table Catering',
                      isPremiumSubscriber: true,
                    ),
                    showVerification: true,
                  ),
                  ProviderBrandVisual(
                    provider: provider(
                      id: 'basic',
                      name: 'Basic Catering',
                      isPremiumSubscriber: false,
                    ),
                    showVerification: true,
                  ),
                  ProviderBrandVisual(
                    provider: provider(
                      id: 'pending-premium',
                      name: 'Pending Catering',
                      status: 'pending',
                      isPremiumSubscriber: true,
                    ),
                    showVerification: true,
                  ),
                ],
              ),
            ),
          ),
        );

        expect(find.byType(ProviderPremiumBadge), findsOneWidget);
        expect(find.text('Premium'), findsOneWidget);
        expect(find.byTooltip('Premium provider'), findsOneWidget);
        final icon = tester.widget<Icon>(
          find.byIcon(Icons.workspace_premium_rounded),
        );
        expect(icon.color, AppColors.info);

        expect(find.byTooltip('Verified provider'), findsOneWidget);
        expect(
          tester.widget<Icon>(find.byIcon(Icons.verified_rounded)).color,
          AppColors.success,
        );
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'Home and Search provider cards render Premium badge without overflow at 320px and large text',
      (tester) async {
        tester.view.physicalSize = const Size(320, 900);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final premiumProvider = provider(
          id: 'premium-home',
          name: 'Royal Feast Catering',
          isPremiumSubscriber: true,
          subscriptionDiscoveryBoost: 100,
        );
        final basicProvider = provider(
          id: 'basic-home',
          name: 'Everyday Catering',
          isPremiumSubscriber: false,
        );

        for (final scale in [1.0, 1.5, 2.0]) {
          await tester.pumpWidget(
            MaterialApp(
              builder: (context, child) => MediaQuery(
                data: MediaQuery.of(
                  context,
                ).copyWith(textScaler: TextScaler.linear(scale)),
                child: child!,
              ),
              home: CustomerHomeScreen(
                occasionLoader: testOccasionLoader,
                repository: DiscoveryRepository(
                  providers: [premiumProvider, basicProvider],
                ),
                addressStorage: HomeAddressStorage(),
                promotions: Stream.value(<PromotionModel>[]),
              ),
            ),
          );
          await tester.pumpAndSettle();

          await tester.ensureVisible(find.text('Royal Feast Catering').first);
          await tester.pumpAndSettle();
          expect(find.byType(ProviderPremiumBadge), findsOneWidget);
          expect(find.text('Premium'), findsOneWidget);
          expect(tester.takeException(), isNull);
        }

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: SingleChildScrollView(
                child: SearchProviderCard(
                  provider: premiumProvider,
                  categoryNames: const {'catering_service': 'Catering'},
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(ProviderPremiumBadge), findsOneWidget);
        expect(find.text('Premium'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'ProviderProfileScreen shows inline Premium badge only for approved premium providers at 320px and 2.0x text',
      (tester) async {
        tester.view.physicalSize = const Size(320, 800);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        await tester.pumpWidget(
          MaterialApp(
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2.0)),
              child: child!,
            ),
            home: ProviderProfileScreen(
              provider: provider(
                id: 'profile-premium',
                name: 'Grand Celebration Catering',
                isPremiumSubscriber: true,
              ),
              repository: ProfileRepository(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.byType(ProviderPremiumBadge), findsOneWidget);
        expect(find.text('Premium'), findsOneWidget);
        expect(find.byTooltip('Verified provider'), findsOneWidget);
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          MaterialApp(
            home: ProviderProfileScreen(
              provider: provider(
                id: 'profile-basic',
                name: 'Standard Catering',
                isPremiumSubscriber: false,
              ),
              repository: ProfileRepository(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(ProviderPremiumBadge), findsNothing);
        expect(find.text('Premium'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'PackageDetailsScreen displays inline Premium badge only for premium providers',
      (tester) async {
        final package = preparationPackage({
          'guestCapacity': 80,
          'description': 'Full buffet package.',
        });

        await tester.pumpWidget(
          MaterialApp(
            home: PackageDetailsScreen(
              key: const ValueKey('pkg-premium'),
              provider: provider(
                id: 'pkg-prov-1',
                name: 'Signature Feast',
                isPremiumSubscriber: true,
              ),
              eventPackage: package,
              repository: PreparationRepository(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(ProviderPremiumBadge), findsOneWidget);
        expect(find.text('Premium'), findsOneWidget);
        expect(tester.takeException(), isNull);

        await tester.pumpWidget(
          MaterialApp(
            home: PackageDetailsScreen(
              key: const ValueKey('pkg-basic'),
              provider: provider(
                id: 'pkg-prov-2',
                name: 'Local Feast',
                isPremiumSubscriber: false,
              ),
              eventPackage: package,
              repository: PreparationRepository(),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.byType(ProviderPremiumBadge), findsNothing);
        expect(find.text('Premium'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'CustomerFavoritesScreen shows Premium badge for premium providers and Verified badge for basic providers',
      (tester) async {
        final repo = _FavoritesRepository([
          provider(
            id: 'fav-premium',
            name: 'Premier Catering Co.',
            isPremiumSubscriber: true,
          ),
          provider(
            id: 'fav-basic',
            name: 'Classic Catering Co.',
            isPremiumSubscriber: false,
          ),
        ]);

        await tester.pumpWidget(
          MaterialApp(
            home: CustomerFavoritesScreen(repository: repo),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Premier Catering Co.'), findsOneWidget);
        expect(find.text('Classic Catering Co.'), findsOneWidget);
        expect(find.byType(ProviderPremiumBadge), findsOneWidget);
        expect(find.text('Premium'), findsOneWidget);
        expect(find.text('Verified'), findsOneWidget);
        expect(tester.takeException(), isNull);
      },
    );
  });
}

class _FavoritesRepository extends DiscoveryRepository {
  _FavoritesRepository(List<ProviderModel> providers)
    : super(providers: providers);

  @override
  Stream<List<ProviderModel>> favoriteProviders() =>
      Stream.value(providers ?? const <ProviderModel>[]);
}

// Test double for the Firestore document boundary.
// ignore: subtype_of_sealed_class
class _ProviderDoc implements DocumentSnapshot<Map<String, dynamic>> {
  _ProviderDoc(this.id, this.values);

  @override
  final String id;
  final Map<String, dynamic> values;

  @override
  Map<String, dynamic> data() => values;

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
