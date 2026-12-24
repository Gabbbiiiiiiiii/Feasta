// ignore_for_file: subtype_of_sealed_class
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/core/domain/service_category.dart';
import 'package:feasta/core/helpers/provider_discovery.dart';
import 'package:feasta/features/authentication/data/repositories/feasta_repository.dart';
import 'package:feasta/features/authentication/data/services/customer_address_storage_service.dart';
import 'package:feasta/features/customer/customer_home_screen.dart';
import 'package:feasta/features/customer/customer_provider_collection_screen.dart';
import 'package:feasta/shared/models/customer_address_model.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:feasta/shared/models/promotion_model.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
// ignore: depend_on_referenced_packages
import 'package:plugin_platform_interface/plugin_platform_interface.dart';

import 'test_occasion_catalog_fixture.dart';

class _FakeDoc extends Fake
    implements DocumentSnapshot<Map<String, dynamic>> {
  _FakeDoc(this._id, this._data);

  final String _id;
  final Map<String, dynamic> _data;

  @override
  String get id => _id;

  @override
  Map<String, dynamic>? data() => _data;
}

class _GuestAuth extends FirebaseAuthPlatform with MockPlatformInterfaceMixin {
  @override
  FirebaseAuthPlatform delegateFor({
    required FirebaseApp app,
    Persistence? persistence,
  }) => this;

  @override
  FirebaseAuthPlatform setInitialValues({
    dynamic currentUser,
    String? languageCode,
  }) => this;

  @override
  UserPlatform? get currentUser => null;

  @override
  Stream<UserPlatform?> authStateChanges() => Stream<UserPlatform?>.value(null);
}

class _HomeAddressStorage extends CustomerAddressStorageService {
  @override
  Future<CustomerAddressModel> getSelectedOrDefault() async =>
      CustomerAddressModel.defaultOrmoc;
}

class _PopularHomeRepository implements FeastaRepository {
  _PopularHomeRepository(this._providers);

  final List<ProviderModel> _providers;

  @override
  Future<List<ServiceCategory>> getActiveServiceCategories({
    bool forceRefresh = false,
  }) async => const [
    ServiceCategory(
      code: 'catering_service',
      name: 'Catering',
      serviceType: 'catering',
      status: 'active',
    ),
    ServiceCategory(
      code: 'photography',
      name: 'Photography',
      serviceType: 'addon',
      status: 'active',
    ),
  ];

  @override
  Future<Map<String, String>> getServiceCategoryNameMap({
    bool forceRefresh = false,
  }) async => const {
    'catering_service': 'Catering',
    'photography': 'Photography',
  };

  @override
  Stream<List<ProviderModel>> searchAllVerifiedProviders({
    required String keyword,
    String? categoryCode,
    required String eventType,
    required String location,
    required double? minBudget,
    required double? maxBudget,
  }) => Stream<List<ProviderModel>>.value(_providers);

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

ProviderModel _provider({
  required String id,
  required String name,
  String category = 'catering_service',
  String serviceType = 'catering',
  int favoriteCount = 0,
  int subscriptionDiscoveryBoost = 0,
  bool visible = true,
}) => ProviderModel(
  id: id,
  ownerId: 'owner-$id',
  businessName: name,
  businessEmail: '',
  businessPhone: '',
  ownerFirstName: '',
  ownerLastName: '',
  description: 'Local celebrations',
  location: 'District 1, Ormoc City',
  address: 'Main St',
  city: 'Ormoc City',
  province: 'Leyte',
  serviceAreas: const [],
  eventTypesSupported: const ['Wedding'],
  minPrice: 12000,
  maxPrice: 20000,
  ratingAverage: 4.5,
  reviewCount: 4,
  totalCompletedBookings: 0,
  totalViews: 0,
  favoriteCount: favoriteCount,
  verificationStatus: 'approved',
  providerServiceType: serviceType,
  providerCategory: category,
  maxEventsPerDay: 1,
  availableStaffCount: 0,
  availableEquipmentCount: 0,
  acceptsMultipleEventsPerDay: false,
  isActive: true,
  isFeatured: false,
  isPremiumSubscriber: subscriptionDiscoveryBoost > 0,
  subscriptionDiscoveryBoost: subscriptionDiscoveryBoost,
  publiclyVisible: visible,
  isSuspended: false,
  isDeleted: false,
);

void main() {
  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = _GuestAuth();
  });

  group('ProviderModel.fromDoc safe favoriteCount parsing', () {
    test('accepts only non-negative whole integers and fails safe to 0', () {
      Map<String, dynamic> docData(dynamic rawFavoriteCount) => {
        'businessName': 'Test Provider',
        'description': 'Desc',
        'address': 'Main St',
        'city': 'Ormoc City',
        'province': 'Leyte',
        'verificationStatus': 'approved',
        'providerServiceType': 'catering',
        'isActive': true,
        'publiclyVisible': true,
        'isSuspended': false,
        'isDeleted': false,
        'favoriteCount': rawFavoriteCount,
      };

      expect(ProviderModel.fromDoc(_FakeDoc('p1', docData(7))).favoriteCount, 7);
      expect(
        ProviderModel.fromDoc(_FakeDoc('p2', docData(3.0))).favoriteCount,
        3,
      );
      expect(ProviderModel.fromDoc(_FakeDoc('p3', docData(0))).favoriteCount, 0);
      expect(
        ProviderModel.fromDoc(_FakeDoc('p4', docData(-2))).favoriteCount,
        0,
      );
      expect(
        ProviderModel.fromDoc(_FakeDoc('p5', docData(1.5))).favoriteCount,
        0,
      );
      expect(
        ProviderModel.fromDoc(_FakeDoc('p6', docData('invalid'))).favoriteCount,
        0,
      );
      expect(
        ProviderModel.fromDoc(_FakeDoc('p7', docData(double.nan))).favoriteCount,
        0,
      );
      expect(
        ProviderModel.fromDoc(
          _FakeDoc('p8', docData(double.infinity)),
        ).favoriteCount,
        0,
      );
      expect(
        ProviderModel.fromDoc(_FakeDoc('p9', docData(null))).favoriteCount,
        0,
      );
    });
  });

  group('Web-parity Popular Providers rules', () {
    test(
      'selectPopularProviders keeps only discoverable saved providers across all service types in canonical order',
      () {
        final records = [
          _provider(id: 'zero', name: 'Zero Favorites', favoriteCount: 0),
          _provider(
            id: 'hidden',
            name: 'Hidden Popular',
            favoriteCount: 99,
            visible: false,
          ),
          _provider(
            id: 'addon-high',
            name: 'Snap Studio',
            category: 'photography',
            serviceType: 'addon',
            favoriteCount: 12,
          ),
          _provider(
            id: 'cater-mid',
            name: 'Feast Table',
            favoriteCount: 6,
          ),
          _provider(
            id: 'boosted-low',
            name: 'Gold Events',
            favoriteCount: 1,
            subscriptionDiscoveryBoost: 100,
          ),
          _provider(id: 'tie-a', name: 'Tie A', favoriteCount: 6),
          _provider(id: 'tie-z', name: 'Tie Z', favoriteCount: 6),
          _provider(
            id: 'addon-high',
            name: 'Snap Studio Duplicate',
            category: 'photography',
            serviceType: 'addon',
            favoriteCount: 12,
          ),
        ];

        final popular = selectPopularProviders(records);

        expect(popular.map((p) => p.id), [
          'boosted-low',
          'addon-high',
          'tie-z',
          'tie-a',
          'cater-mid',
        ]);
      },
    );

    test(
      'homePopularProvidersSection requires at least 2 saved providers (matches web)',
      () {
        expect(
          homePopularProvidersSection([
            _provider(id: 'p1', name: 'One Saved', favoriteCount: 5),
            _provider(id: 'p2', name: 'Zero Saved', favoriteCount: 0),
          ]),
          isEmpty,
        );

        expect(
          homePopularProvidersSection([
            _provider(id: 'p1', name: 'First Saved', favoriteCount: 5),
            _provider(id: 'p2', name: 'Second Saved', favoriteCount: 2),
          ]).map((p) => p.id),
          ['p1', 'p2'],
        );
      },
    );

    test(
      'homeCategoryProvidersExcludingPopular removes providers already shown in Popular Providers',
      () {
        final caterers = [
          _provider(id: 'popular-1', name: 'Popular Caterer', favoriteCount: 8),
          _provider(id: 'regular-1', name: 'Regular Caterer', favoriteCount: 0),
          _provider(id: 'popular-2', name: 'Popular Bistro', favoriteCount: 3),
        ];

        final remaining = homeCategoryProvidersExcludingPopular(
          caterers,
          {'popular-1', 'popular-2'},
        );

        expect(remaining.map((p) => p.id), ['regular-1']);
        expect(
          homeCategoryProvidersExcludingPopular(caterers, const {}).length,
          3,
        );
      },
    );
  });

  group('CustomerHomeScreen Popular Providers UI parity', () {
    testWidgets(
      'omits Popular Providers when fewer than 2 providers are saved',
      (tester) async {
        final repo = _PopularHomeRepository([
          _provider(id: 'p1', name: 'Solo Saved', favoriteCount: 4),
          _provider(id: 'p2', name: 'Unsaved Caterer', favoriteCount: 0),
        ]);

        await tester.pumpWidget(
          MaterialApp(
            home: CustomerHomeScreen(
              occasionLoader: testOccasionLoader,
              repository: repo,
              addressStorage: _HomeAddressStorage(),
              promotions: Stream.value(const <PromotionModel>[]),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('Popular Providers'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'shows Popular Providers in canonical order, hides on category filter, opens filtered See all, and stays overflow-free at 320px/2.0x',
      (tester) async {
        tester.view.physicalSize = const Size(320, 850);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final repo = _PopularHomeRepository([
          _provider(
            id: 'unsaved-caterer',
            name: 'Unsaved Kitchen',
            favoriteCount: 0,
          ),
          _provider(
            id: 'photo-top',
            name: 'Lens Craft Photo',
            category: 'photography',
            serviceType: 'addon',
            favoriteCount: 14,
          ),
          _provider(
            id: 'cater-saved',
            name: 'Royal Feast Catering',
            favoriteCount: 9,
          ),
          _provider(
            id: 'cater-boosted',
            name: 'Signature Events',
            favoriteCount: 2,
            subscriptionDiscoveryBoost: 100,
          ),
        ]);

        await tester.pumpWidget(
          MaterialApp(
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2.0)),
              child: child!,
            ),
            home: CustomerHomeScreen(
              occasionLoader: testOccasionLoader,
              repository: repo,
              addressStorage: _HomeAddressStorage(),
              promotions: Stream.value(const <PromotionModel>[]),
            ),
          ),
        );
        await tester.pumpAndSettle();

        final popularHeader = find.byWidgetPredicate(
          (w) => w is HomeSectionHeader && w.title == 'Popular Providers',
        );
        await tester.scrollUntilVisible(
          popularHeader,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();

        expect(popularHeader, findsOneWidget);
        expect(find.text('Providers saved by customers'), findsOneWidget);

        // Popular row contains only saved providers in canonical order.
        final popularRow = find.byKey(
          const PageStorageKey('home-provider-row-Popular Providers'),
        );
        expect(popularRow, findsOneWidget);
        expect(
          find.descendant(
            of: popularRow,
            matching: find.byKey(const ValueKey('popular-cater-boosted')),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: popularRow,
            matching: find.byKey(const ValueKey('popular-photo-top')),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: popularRow,
            matching: find.byKey(const ValueKey('popular-cater-saved')),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: popularRow,
            matching: find.byKey(const ValueKey('popular-unsaved-caterer')),
          ),
          findsNothing,
        );

        // Catering row excludes providers already displayed in Popular Providers
        // so popular caterers are never duplicated on All services.
        final cateringRow = find.byKey(
          const PageStorageKey('home-provider-row-Catering'),
        );
        expect(cateringRow, findsOneWidget);
        expect(
          find.descendant(
            of: cateringRow,
            matching: find.byKey(const ValueKey('unsaved-caterer')),
          ),
          findsOneWidget,
        );
        expect(
          find.descendant(
            of: cateringRow,
            matching: find.byKey(const ValueKey('cater-boosted')),
          ),
          findsNothing,
        );
        expect(
          find.descendant(
            of: cateringRow,
            matching: find.byKey(const ValueKey('cater-saved')),
          ),
          findsNothing,
        );
        // Photography row is hidden on All services because its only provider
        // is already shown in Popular Providers.
        expect(
          find.byKey(const PageStorageKey('home-provider-row-Photography')),
          findsNothing,
        );
        expect(tester.takeException(), isNull);

        // Selecting a category hides Popular Providers (mirrors web) and shows
        // all providers in that category including popular ones.
        await tester.scrollUntilVisible(
          find.text('SERVICE CATEGORIES'),
          -250,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(find.text('Catering').first);
        await tester.pumpAndSettle();
        await tester.tap(find.text('Catering').first);
        await tester.pumpAndSettle();
        expect(popularHeader, findsNothing);
        expect(find.byKey(const ValueKey('unsaved-caterer')), findsOneWidget);
        expect(find.byKey(const ValueKey('cater-saved')), findsOneWidget);
        expect(find.byKey(const ValueKey('cater-boosted')), findsOneWidget);

        // Returning to All services restores Popular Providers; See all opens Popular Providers collection.
        await tester.scrollUntilVisible(
          find.text('All services'),
          -250,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.tap(find.text('All services').first);
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          popularHeader,
          200,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.pumpAndSettle();

        final seeAll = find.descendant(
          of: popularHeader,
          matching: find.text('See all'),
        );
        await tester.ensureVisible(seeAll);
        await tester.pumpAndSettle();
        await tester.tap(seeAll);
        await tester.pumpAndSettle();

        expect(find.byType(CustomerProviderCollectionScreen), findsOneWidget);
        expect(find.text('Popular Providers'), findsOneWidget);
        expect(find.text('3 providers found'), findsOneWidget);
        expect(find.text('Unsaved Kitchen'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  });
}
