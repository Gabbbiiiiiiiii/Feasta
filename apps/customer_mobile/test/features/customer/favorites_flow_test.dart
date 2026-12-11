import 'dart:async';
import 'dart:io';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/features/customer/customer_favorites_screen.dart';
import 'package:feasta/features/customer/package_details_screen.dart';
import 'package:feasta/features/customer/provider_profile_screen.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_preparation_flow_test.dart'
    show PreparationAuth, PreparationRepository;
import 'booking_preparation_test.dart' show preparationPackage;
import 'provider_discovery_test.dart'
    show GuestAuth, ProfileRepository, provider;

// ignore: subtype_of_sealed_class
class _FakeFavoriteDoc extends Fake
    implements QueryDocumentSnapshot<Map<String, dynamic>> {
  _FakeFavoriteDoc(this._id, this._data);

  final String _id;
  final Map<String, dynamic> _data;

  @override
  String get id => _id;

  @override
  Map<String, dynamic> data() => _data;
}

class _FakeFavoriteSnapshot extends Fake
    implements QuerySnapshot<Map<String, dynamic>> {
  _FakeFavoriteSnapshot(this._docs);

  final List<QueryDocumentSnapshot<Map<String, dynamic>>> _docs;

  @override
  List<QueryDocumentSnapshot<Map<String, dynamic>>> get docs => _docs;
}

class _FavoritesFlowRepository extends ProfileRepository {
  final StreamController<QuerySnapshot<Map<String, dynamic>>>
  favoritesController =
      StreamController<QuerySnapshot<Map<String, dynamic>>>.broadcast();
  final StreamController<List<ProviderModel>> favoriteProvidersController =
      StreamController<List<ProviderModel>>.broadcast();

  int myFavoritesCalls = 0;
  int favoriteProvidersCalls = 0;
  final List<String> addedProviderIds = <String>[];
  final List<String> removedProviderIds = <String>[];
  Completer<void>? pendingMutation;
  Object? errorToThrow;

  void emitFavorites(List<String> providerIds) {
    favoritesController.add(
      _FakeFavoriteSnapshot([
        for (final id in providerIds)
          _FakeFavoriteDoc('pia_$id', {'providerId': id, 'customerId': 'pia'}),
      ]),
    );
  }

  @override
  Stream<QuerySnapshot<Map<String, dynamic>>> myFavorites() {
    myFavoritesCalls++;
    return favoritesController.stream;
  }

  @override
  Stream<List<ProviderModel>> favoriteProviders() {
    favoriteProvidersCalls++;
    return favoriteProvidersController.stream;
  }

  @override
  Future<void> addToFavorites({required ProviderModel provider}) async {
    addedProviderIds.add(provider.id);
    if (pendingMutation != null) {
      await pendingMutation!.future;
    }
    if (errorToThrow != null) {
      throw errorToThrow!;
    }
  }

  @override
  Future<void> removeFromFavorites(String providerId) async {
    removedProviderIds.add(providerId);
    if (pendingMutation != null) {
      await pendingMutation!.future;
    }
    if (errorToThrow != null) {
      throw errorToThrow!;
    }
  }

  Future<void> dispose() async {
    await favoritesController.close();
    await favoriteProvidersController.close();
  }
}

class _PackageFavoritesRepository extends PreparationRepository {
  _PackageFavoritesRepository(PackageModel package) {
    current = package;
  }

  final StreamController<QuerySnapshot<Map<String, dynamic>>>
  favoritesController =
      StreamController<QuerySnapshot<Map<String, dynamic>>>.broadcast();

  int myFavoritesCalls = 0;
  Completer<void>? pendingMutation;
  Object? errorToThrow;

  void emitFavorites(List<String> providerIds) {
    favoritesController.add(
      _FakeFavoriteSnapshot([
        for (final id in providerIds)
          _FakeFavoriteDoc('pia_$id', {'providerId': id, 'customerId': 'pia'}),
      ]),
    );
  }

  @override
  Stream<QuerySnapshot<Map<String, dynamic>>> myFavorites() {
    myFavoritesCalls++;
    return favoritesController.stream;
  }

  @override
  Future<void> addToFavorites({required ProviderModel provider}) async {
    if (pendingMutation != null) {
      await pendingMutation!.future;
    }
    if (errorToThrow != null) {
      throw errorToThrow!;
    }
  }

  @override
  Future<void> removeFromFavorites(String providerId) async {
    if (pendingMutation != null) {
      await pendingMutation!.future;
    }
    if (errorToThrow != null) {
      throw errorToThrow!;
    }
  }

  Future<void> dispose() => favoritesController.close();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final repoSource = File(
    'lib/features/authentication/data/repositories/feasta_repository.dart',
  ).readAsStringSync();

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

  group('favorites repository contract', () {
    test('favorite mutations use backend setCustomerProviderFavorite callable', () {
      final start = repoSource.indexOf('static const int _favoritesPageLimit');
      final end = repoSource.indexOf(
        'Stream<QuerySnapshot<Map<String, dynamic>>> myFavorites()',
        start,
      );
      expect(start, greaterThan(-1));
      expect(end, greaterThan(start));

      final block = repoSource.substring(start, end);
      expect(block, contains("httpsCallable('setCustomerProviderFavorite')"));
      expect(block, contains("'providerId': trimmedProviderId"));
      expect(block, contains("'favorite': favorite"));
      expect(block, isNot(contains('FirestoreCollections.providers')));
      expect(block, isNot(contains('favoriteCount')));
      expect(block, isNot(contains('FieldValue.increment')));
    });

    test('favorites queries match Web page limit (48) and tolerate unavailable providers', () {
      expect(
        repoSource,
        contains('static const int _favoritesPageLimit = 48;'),
      );

      final start = repoSource.indexOf(
        'Stream<List<ProviderModel>> favoriteProviders()',
      );
      final end = repoSource.indexOf(
        'Stream<List<ProviderModel>> searchVerifiedProviders',
        start,
      );
      final block = repoSource.substring(start, end);

      expect(block, contains('.limit(_favoritesPageLimit)'));
      expect(block, contains('Future.wait'));
      expect(block, contains('provider.publiclyVisible'));
      expect(block, contains('provider.isPubliclyAvailable'));
      expect(block, contains('on FirebaseException'));
      expect(block, contains("'permission-denied'"));
    });
  });

  group('ProviderProfileScreen favorites behavior', () {
    testWidgets(
      'optimistically toggles heart immediately, blocks in-flight double-taps, and syncs cleanly',
      (tester) async {
        final repo = _FavoritesFlowRepository();
        addTearDown(repo.dispose);
        final targetProvider = provider(id: 'prov-1', name: 'bagong business');

        await tester.pumpWidget(
          MaterialApp(
            home: ProviderProfileScreen(
              provider: targetProvider,
              repository: repo,
            ),
          ),
        );

        repo.emitFavorites(const []);
        await tester.pump();

        expect(repo.myFavoritesCalls, 1);

        final completer = Completer<void>();
        repo.pendingMutation = completer;

        expect(find.byTooltip('Add to favorites'), findsOneWidget);

        await tester.tap(find.byTooltip('Add to favorites'));
        await tester.pump();

        // Optimistic UI updates immediately while callable is in flight.
        expect(find.byTooltip('Remove from favorites'), findsOneWidget);

        // Rapid second tap while in-flight must be ignored.
        await tester.tap(
          find.byTooltip('Remove from favorites'),
          warnIfMissed: false,
        );
        await tester.pump();

        expect(repo.addedProviderIds, ['prov-1']);
        expect(repo.removedProviderIds, isEmpty);
        expect(repo.myFavoritesCalls, 1);

        completer.complete();
        repo.pendingMutation = null;
        repo.emitFavorites(const ['prov-1']);
        await tester.pumpAndSettle();

        expect(
          find.text('bagong business was added to your favorites.'),
          findsOneWidget,
        );
        expect(find.byTooltip('Remove from favorites'), findsOneWidget);

        await tester.tap(find.byTooltip('Remove from favorites'));
        repo.emitFavorites(const []);
        await tester.pumpAndSettle();

        expect(repo.removedProviderIds, ['prov-1']);
        expect(
          find.text('bagong business was removed from your favorites.'),
          findsOneWidget,
        );
        expect(repo.myFavoritesCalls, 1);
      },
    );

    testWidgets(
      'rolls back optimistic state and shows safe copy instead of raw permission-denied error',
      (tester) async {
        final repo = _FavoritesFlowRepository()
          ..errorToThrow = FirebaseException(
            plugin: 'cloud_firestore',
            code: 'permission-denied',
            message: 'PERMISSION_DENIED: Missing or insufficient permissions.',
          );
        addTearDown(repo.dispose);

        await tester.pumpWidget(
          MaterialApp(
            home: ProviderProfileScreen(
              provider: provider(id: 'prov-1', name: 'bagong business'),
              repository: repo,
            ),
          ),
        );

        repo.emitFavorites(const []);
        await tester.pump();

        await tester.tap(find.byTooltip('Add to favorites'));
        await tester.pumpAndSettle();

        // Optimistic toggle rolled back to unfavorited.
        expect(find.byTooltip('Add to favorites'), findsOneWidget);
        expect(
          find.text('Your favorites could not be updated. Please try again.'),
          findsOneWidget,
        );
        expect(find.textContaining('PERMISSION_DENIED'), findsNothing);
        expect(find.textContaining('cloud_firestore'), findsNothing);
      },
    );
  });

  group('PackageDetailsScreen favorites behavior', () {
    testWidgets(
      'caches favorites stream, rolls back optimistic state, and shows safe error copy',
      (tester) async {
        final pkg = preparationPackage();
        final repo = _PackageFavoritesRepository(pkg)
          ..errorToThrow = FirebaseException(
            plugin: 'cloud_firestore',
            code: 'permission-denied',
            message: 'PERMISSION_DENIED: Missing or insufficient permissions.',
          );
        addTearDown(repo.dispose);

        await tester.pumpWidget(
          MaterialApp(
            home: PackageDetailsScreen(
              provider: provider(id: 'prov-1', name: 'bagong business'),
              eventPackage: pkg,
              repository: repo,
            ),
          ),
        );

        repo.emitFavorites(const []);
        await tester.pump();

        expect(repo.myFavoritesCalls, 1);

        await tester.tap(find.bySemanticsLabel('Add provider to favorites'));
        await tester.pumpAndSettle();

        expect(repo.myFavoritesCalls, 1);
        expect(
          find.bySemanticsLabel('Add provider to favorites'),
          findsOneWidget,
        );
        expect(
          find.text('Your favorites could not be updated. Please try again.'),
          findsOneWidget,
        );
        expect(find.textContaining('PERMISSION_DENIED'), findsNothing);
      },
    );
  });

  group('CustomerFavoritesScreen stream caching', () {
    testWidgets('caches favoriteProviders stream across category filter taps', (
      tester,
    ) async {
      final repo = _FavoritesFlowRepository();
      addTearDown(repo.dispose);

      await tester.pumpWidget(
        MaterialApp(home: CustomerFavoritesScreen(repository: repo)),
      );
      await tester.pump();

      repo.favoriteProvidersController.add([
        provider(id: 'prov-1', name: 'bagong business'),
      ]);
      await tester.pumpAndSettle();

      expect(repo.favoriteProvidersCalls, 1);
      expect(find.text('bagong business'), findsOneWidget);

      await tester.tap(find.text('Catering'));
      await tester.pumpAndSettle();

      expect(repo.favoriteProvidersCalls, 1);
    });
  });
}
