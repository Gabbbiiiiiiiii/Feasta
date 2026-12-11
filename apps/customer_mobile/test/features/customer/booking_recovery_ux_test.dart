import 'dart:async';
import 'dart:convert';

import 'package:feasta/core/helpers/platform_service_fee.dart';
import 'package:feasta/features/authentication/data/repositories/feasta_repository.dart';
import 'package:feasta/features/customer/booking_attempt_coordinator.dart';
import 'package:feasta/features/customer/booking_refund_policy_controller.dart';
import 'package:feasta/features/customer/booking_summary_screen.dart';
import 'package:feasta/features/customer/customization_session.dart';
import 'package:feasta/features/customer/event_list/event_list_controller.dart';
import 'package:feasta/features/customer/event_list/event_list_scope.dart';
import 'package:feasta/features/customer/event_list/event_list_store.dart';
import 'package:feasta/features/customer/event_list/event_list_submission_contract.dart';
import 'package:feasta/features/customer/event_list/event_list_submission_controller.dart';
import 'package:feasta/features/customer/event_list/event_list_submission_screen.dart';
import 'package:feasta/shared/models/booking_refund_policy.dart';
import 'package:feasta/shared/models/customer_availability.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_attempt_test.dart' show MemoryStore, selection;
import 'booking_disclosure_fixtures.dart';
import 'booking_preparation_flow_test.dart' show PreparationAuth, reviewData;
import 'booking_preparation_test.dart' show preparationPackage;
import 'booking_refund_policy_test.dart' show refundFixture, refundResponse;
import 'customer_event_list_test.dart' show EventAuth, MemoryEventStorage;
import 'event_list_submission_test.dart'
    show SubmissionMemory, submissionEntry;
import 'provider_discovery_test.dart' show GuestAuth, provider;

class _FakeRecoveryRepository extends Fake implements FeastaRepository {
  _FakeRecoveryRepository({
    required this.onReconcile,
    required this.onAbandon,
  });

  final Future<Map<String, dynamic>> Function(String requestId, String uid)
  onReconcile;
  final Future<Map<String, dynamic>> Function(String requestId, String uid)
  onAbandon;

  final List<String> reconcileCalls = [];
  final List<String> abandonCalls = [];

  @override
  Future<Map<String, dynamic>> reconcileBookingSubmission(
    String clientRequestId,
    String expectedUid,
  ) {
    reconcileCalls.add(clientRequestId);
    return onReconcile(clientRequestId, expectedUid);
  }

  @override
  Future<Map<String, dynamic>> abandonUnresolvedBookingSubmission(
    String clientRequestId,
    String expectedUid,
  ) {
    abandonCalls.add(clientRequestId);
    return onAbandon(clientRequestId, expectedUid);
  }

  @override
  Future<int> getActivePlatformCommissionRateBps() async =>
      defaultPlatformCommissionRateBps;

  @override
  Future<String> getCustomerProviderTaxPreview(String providerId) async =>
      'unknown';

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

  group('BookingAttemptCoordinator.abandonUnresolved', () {
    test('unblocks attempt when server confirms rejection', () async {
      final store = MemoryStore();
      final coordinator = BookingAttemptCoordinator(
        store: store,
        currentUid: () => 'customer_1',
      );
      final prepared = await coordinator.prepare(selection());
      final saved =
          jsonDecode(store.values['customer_1']!) as Map<String, dynamic>;
      saved['status'] = 'requiresReconciliation';
      store.values['customer_1'] = jsonEncode(saved);

      final outcome = await coordinator.abandonUnresolved(
        prepared.clientRequestId,
        (id, _) async => {
          'clientRequestId': id,
          'outcome': 'confirmed_rejected',
        },
      );

      expect(outcome.status, BookingAttemptStatus.rejectedBeforeCreation);
      expect(outcome.safeToSupersede, isTrue);

      final fresh = await coordinator.prepare(selection());
      expect(fresh.clientRequestId, isNot(prepared.clientRequestId));
    });

    test('preserves confirmed booking if server finds created booking', () async {
      final store = MemoryStore();
      final coordinator = BookingAttemptCoordinator(
        store: store,
        currentUid: () => 'customer_1',
      );
      final prepared = await coordinator.prepare(selection());
      final saved =
          jsonDecode(store.values['customer_1']!) as Map<String, dynamic>;
      saved['status'] = 'requiresReconciliation';
      store.values['customer_1'] = jsonEncode(saved);

      final outcome = await coordinator.abandonUnresolved(
        prepared.clientRequestId,
        (id, _) async => {
          'clientRequestId': id,
          'outcome': 'confirmed_created',
          'booking': {
            'bookingId': 'booking_99',
            'mainEventId': 'booking_99',
            'providerRequestIds': ['request_99'],
            'created': false,
          },
        },
      );

      expect(outcome.status, BookingAttemptStatus.confirmedExisting);
      expect(outcome.safeToSupersede, isFalse);
      expect(outcome.result?.bookingId, 'booking_99');
    });

    test('fails closed on unresolved or mismatched response', () async {
      final store = MemoryStore();
      final coordinator = BookingAttemptCoordinator(
        store: store,
        currentUid: () => 'customer_1',
      );
      final prepared = await coordinator.prepare(selection());
      final saved =
          jsonDecode(store.values['customer_1']!) as Map<String, dynamic>;
      saved['status'] = 'requiresReconciliation';
      store.values['customer_1'] = jsonEncode(saved);

      final outcome = await coordinator.abandonUnresolved(
        prepared.clientRequestId,
        (_, _) async => {
          'clientRequestId': 'different_id',
          'outcome': 'confirmed_rejected',
        },
      );

      expect(outcome.status, BookingAttemptStatus.requiresReconciliation);
      expect(outcome.safeToSupersede, isFalse);
    });

    test('rejects write if account changes mid-flight', () async {
      final store = MemoryStore();
      String? uid = 'customer_1';
      final coordinator = BookingAttemptCoordinator(
        store: store,
        currentUid: () => uid,
      );
      final prepared = await coordinator.prepare(selection());
      final saved =
          jsonDecode(store.values['customer_1']!) as Map<String, dynamic>;
      saved['status'] = 'requiresReconciliation';
      store.values['customer_1'] = jsonEncode(saved);

      final entered = Completer<void>();
      final release = Completer<void>();
      final future = coordinator.abandonUnresolved(
        prepared.clientRequestId,
        (id, _) async {
          entered.complete();
          await release.future;
          return {'clientRequestId': id, 'outcome': 'confirmed_rejected'};
        },
      );

      await entered.future;
      uid = 'customer_2';
      release.complete();

      await expectLater(future, throwsStateError);
      expect(
        jsonDecode(store.values['customer_1']!)['status'],
        'requiresReconciliation',
      );
      expect(store.values.containsKey('customer_2'), isFalse);
    });
  });

  group('EventListSubmissionController.abandonUnresolved', () {
    test(
      'sets unresolved on unresolved reconcile and clears pending on abandon confirmed_rejected',
      () async {
        final memory = SubmissionMemory();
        final entries = [submissionEntry(1), submissionEntry(2)];
        final payload = eventListSubmission(
          entries,
          'event_list_req_1',
        );
        memory.values['event_list_v1:customer_1'] = jsonEncode({
          'version': 1,
          'uid': 'customer_1',
          'phase': 'pending',
          'submission': payload,
        });

        final calls = <String>[];
        final controller = EventListSubmissionController(
          uid: 'customer_1',
          isCurrent: () => true,
          store: memory,
          now: () => DateTime.utc(2029),
          call: (name, data) async {
            calls.add(name);
            if (name == 'reconcileBookingSubmission') {
              return {
                'clientRequestId': data['clientRequestId'],
                'outcome': 'unresolved',
              };
            }
            if (name == 'abandonUnresolvedBookingSubmission') {
              return {
                'clientRequestId': data['clientRequestId'],
                'outcome': 'confirmed_rejected',
              };
            }
            throw StateError('Unexpected callable: $name');
          },
        );
        addTearDown(controller.dispose);

        await controller.prepare(entries);
        expect(controller.pending, isTrue);
        expect(controller.unresolved, isTrue);

        await controller.abandonUnresolved();
        expect(calls, [
          'reconcileBookingSubmission',
          'abandonUnresolvedBookingSubmission',
        ]);
        expect(controller.pending, isFalse);
        expect(controller.unresolved, isFalse);
        final stored =
            jsonDecode(memory.values['event_list_v1:customer_1']!)
                as Map<String, dynamic>;
        expect(stored['phase'], 'rejected');
      },
    );

    test(
      'preserves confirmed booking if abandon returns confirmed_created',
      () async {
        final memory = SubmissionMemory();
        final entries = [submissionEntry(1), submissionEntry(2)];
        final payload = eventListSubmission(
          entries,
          'event_list_req_2',
        );
        memory.values['event_list_v1:customer_1'] = jsonEncode({
          'version': 1,
          'uid': 'customer_1',
          'phase': 'pending',
          'submission': payload,
        });

        final controller = EventListSubmissionController(
          uid: 'customer_1',
          isCurrent: () => true,
          store: memory,
          now: () => DateTime.utc(2029),
          call: (name, data) async {
            if (name == 'reconcileBookingSubmission') {
              return {
                'clientRequestId': data['clientRequestId'],
                'outcome': 'unresolved',
              };
            }
            if (name == 'abandonUnresolvedBookingSubmission') {
              return {
                'clientRequestId': data['clientRequestId'],
                'outcome': 'confirmed_created',
                'booking': {
                  'bookingId': 'booking_existing_42',
                  'mainEventId': 'booking_existing_42',
                  'providerRequestIds': ['request_1', 'request_2'],
                  'created': false,
                },
              };
            }
            throw StateError('Unexpected callable: $name');
          },
        );
        addTearDown(controller.dispose);

        await controller.prepare(entries);
        expect(controller.unresolved, isTrue);

        await controller.abandonUnresolved();
        expect(controller.unresolved, isFalse);
        expect(controller.pending, isFalse);
        expect(controller.result?.bookingId, 'booking_existing_42');
      },
    );
  });

  group('BookingSummaryScreen recovery UX', () {
    Widget buildSummary({
      required BookingAttemptCoordinator attempts,
      required _FakeRecoveryRepository repository,
      required CustomizationSession session,
      required CustomerAvailability availability,
      required BookingRefundPolicyController refunds,
    }) {
      return MaterialApp(
        home: BookingSummaryScreen(
          provider: provider(),
          eventPackage: preparationPackage(),
          customization: reviewData(),
          preparationOnly: false,
          session: session,
          availability: availability,
          attempts: attempts,
          refunds: refunds,
          repository: repository,
        ),
      );
    }

    (
      CustomizationSession,
      CustomerAvailability,
      BookingRefundPolicyController,
    )
    makeContext(String uid, _FakeRecoveryRepository repository) {
      GuestAuth.signedIn = true;
      PreparationAuth.owner = uid;
      final changes = ChangeNotifier();
      final session = CustomizationSession(
        uid: uid,
        generation: 1,
        changes: changes,
        isCurrent: () => true,
      );
      final caterer = provider();
      final pkg = preparationPackage();
      final data = reviewData();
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
        uid: uid,
        providerId: caterer.id,
        packageId: pkg.id,
        customization: data,
      );
      final refunds = BookingRefundPolicyController(
        loader: repository.getBookingRefundPolicyDisclosures,
        resolveProviders: repository.resolveBookingDisclosureProviders,
      );
      return (session, availability, refunds);
    }

    testWidgets(
      'hides recovery banner and Check previous request during clean or completed flows',
      (tester) async {
        final store = MemoryStore();
        final coordinator = BookingAttemptCoordinator(
          store: store,
          currentUid: () => 'customer-clean',
        );
        // Simulate a previously completed & closed booking in local storage.
        final prepared = await coordinator.prepare(selection());
        final saved =
            jsonDecode(store.values['customer-clean']!) as Map<String, dynamic>;
        saved['status'] = 'completed';
        saved['result'] = {
          'bookingId': 'booking_done_1',
          'mainEventId': 'booking_done_1',
          'providerRequestIds': ['request_done_1'],
          'created': true,
        };
        store.values['customer-clean'] = jsonEncode(saved);
        expect(prepared.clientRequestId, isNotEmpty);

        final repo = _FakeRecoveryRepository(
          onReconcile: (_, _) async => throw StateError('not expected'),
          onAbandon: (_, _) async => throw StateError('not expected'),
        );
        final (session, availability, refunds) = makeContext(
          'customer-clean',
          repo,
        );
        addTearDown(refunds.dispose);

        await tester.pumpWidget(
          buildSummary(
            attempts: coordinator,
            repository: repo,
            session: session,
            availability: availability,
            refunds: refunds,
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('booking-recovery-notice')),
          findsNothing,
        );
        expect(find.text('Check previous request'), findsNothing);
        expect(find.text('Request reference for support'), findsNothing);
      },
    );

    testWidgets(
      'shows calm confirmed banner when restoring an unclosed confirmed attempt',
      (tester) async {
        final store = MemoryStore();
        final coordinator = BookingAttemptCoordinator(
          store: store,
          currentUid: () => 'customer-confirmed',
        );
        final prepared = await coordinator.prepare(selection());
        final saved =
            jsonDecode(store.values['customer-confirmed']!)
                as Map<String, dynamic>;
        saved['status'] = 'confirmedCreated';
        saved['result'] = {
          'bookingId': 'booking_sent_7',
          'mainEventId': 'booking_sent_7',
          'providerRequestIds': ['request_sent_7'],
          'created': true,
        };
        store.values['customer-confirmed'] = jsonEncode(saved);

        final repo = _FakeRecoveryRepository(
          onReconcile: (_, _) async => throw StateError('not expected'),
          onAbandon: (_, _) async => throw StateError('not expected'),
        );
        final (session, availability, refunds) = makeContext(
          'customer-confirmed',
          repo,
        );
        addTearDown(refunds.dispose);

        await tester.pumpWidget(
          buildSummary(
            attempts: coordinator,
            repository: repo,
            session: session,
            availability: availability,
            refunds: refunds,
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('booking-recovery-notice')),
          findsOneWidget,
        );
        expect(find.text('Previous booking already sent'), findsOneWidget);
        expect(find.text('View booking'), findsOneWidget);
        expect(find.text('Start a new booking request'), findsOneWidget);
        expect(find.text('Request reference for support'), findsNothing);
        expect(find.text(prepared.clientRequestId), findsNothing);
      },
    );

    testWidgets(
      'supports check -> unresolved -> Start a new request -> dismiss on interrupted attempt',
      (tester) async {
        final store = MemoryStore();
        final coordinator = BookingAttemptCoordinator(
          store: store,
          currentUid: () => 'customer-interrupted',
        );
        final prepared = await coordinator.prepare(selection());
        final saved =
            jsonDecode(store.values['customer-interrupted']!)
                as Map<String, dynamic>;
        saved['status'] = 'dispatchPending';
        store.values['customer-interrupted'] = jsonEncode(saved);

        final repo = _FakeRecoveryRepository(
          onReconcile: (id, _) async => {
            'clientRequestId': id,
            'outcome': 'unresolved',
          },
          onAbandon: (id, _) async => {
            'clientRequestId': id,
            'outcome': 'confirmed_rejected',
          },
        );
        final (session, availability, refunds) = makeContext(
          'customer-interrupted',
          repo,
        );
        addTearDown(refunds.dispose);

        await tester.pumpWidget(
          buildSummary(
            attempts: coordinator,
            repository: repo,
            session: session,
            availability: availability,
            refunds: refunds,
          ),
        );
        await tester.pumpAndSettle();

        expect(
          find.byKey(const ValueKey('booking-recovery-notice')),
          findsOneWidget,
        );
        expect(
          find.text('Previous request needs a quick check'),
          findsOneWidget,
        );
        expect(find.text('Check previous request'), findsOneWidget);
        expect(find.text('Start a new request'), findsNothing);
        // Support reference tile is collapsed by default.
        expect(find.text('Request reference for support'), findsOneWidget);
        expect(find.text(prepared.clientRequestId), findsNothing);

        // Tap Check previous request -> unresolved unlocks Start a new request.
        await tester.tap(find.text('Check previous request'));
        await tester.pumpAndSettle();

        expect(repo.reconcileCalls, [prepared.clientRequestId]);
        expect(find.text('Start a new request'), findsOneWidget);

        // Tap Start a new request -> server-confirmed abandon unblocks.
        await tester.tap(find.text('Start a new request'));
        await tester.pumpAndSettle();

        expect(repo.abandonCalls, [prepared.clientRequestId]);
        expect(find.text('Ready for a new request'), findsOneWidget);
        expect(find.text('Check previous request'), findsNothing);
        expect(find.text('Start a new request'), findsNothing);
        expect(find.text('Request reference for support'), findsNothing);

        // Dismiss resolved notice cleanly.
        await tester.tap(find.byTooltip('Dismiss notice'));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('booking-recovery-notice')),
          findsNothing,
        );
      },
    );
  });

  group('EventListSubmissionScreen recovery UX', () {
    testWidgets(
      'reveals Start a new attempt on unresolved check and closes via abandonUnresolvedBookingSubmission',
      (tester) async {
        tester.view.physicalSize = const Size(800, 1400);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);

        final auth = EventAuth();
        final storage = MemoryEventStorage();
        final list = EventListController(
          store: EventListStore(storage: storage),
          authentication: auth,
        );
        addTearDown(list.dispose);
        addTearDown(auth.dispose);
        await list.addPackage(submissionEntry(1));
        await list.addPackage(submissionEntry(2));

        final calls = <String>[];
        await tester.pumpWidget(
          EventListScope(
            controller: list,
            child: MaterialApp(
              home: EventListSubmissionScreen(
                store: SubmissionMemory(),
                call: (name, data) async {
                  calls.add(name);
                  if (name == 'getMultiProviderBookingDisclosures') {
                    return {
                      'agreements': [
                        serverAmountDisclosure(),
                        serverAmountDisclosure(provider: 'provider_456'),
                      ],
                      'refundPolicies': {
                        'rolloutMode': 'off',
                        'acknowledgementsRequired': false,
                        'policies': [],
                      },
                    };
                  }
                  if (name == 'reconcileBookingSubmission') {
                    return {
                      'clientRequestId': data['clientRequestId'],
                      'outcome': 'unresolved',
                    };
                  }
                  if (name == 'abandonUnresolvedBookingSubmission') {
                    return {
                      'clientRequestId': data['clientRequestId'],
                      'outcome': 'confirmed_rejected',
                    };
                  }
                  throw StateError('connection lost');
                },
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // Clean initial load: no recovery UI shown.
        expect(find.text('Check previous request'), findsNothing);
        expect(find.text('Start a new attempt'), findsNothing);

        // Trigger interrupted submit.
        await tester.tap(
          find.widgetWithText(ElevatedButton, 'Submit event booking request'),
        );
        await tester.pumpAndSettle();

        expect(
          find.text('Previous request needs a quick check'),
          findsOneWidget,
        );
        expect(find.text('Check previous request'), findsOneWidget);
        expect(find.text('Start a new attempt'), findsNothing);

        // Check previous request -> unresolved unlocks Start a new attempt.
        await tester.tap(find.text('Check previous request'));
        await tester.pumpAndSettle();

        expect(calls, contains('reconcileBookingSubmission'));
        expect(find.text('Start a new attempt'), findsOneWidget);

        // Tap Start a new attempt -> closes cleanly via backend callable.
        await tester.tap(find.text('Start a new attempt'));
        await tester.pumpAndSettle();

        expect(calls, contains('abandonUnresolvedBookingSubmission'));
        expect(find.text('Check previous request'), findsNothing);
        expect(find.text('Start a new attempt'), findsNothing);
        expect(
          find.textContaining('Your previous unfinished request was closed'),
          findsOneWidget,
        );
        expect(tester.takeException(), isNull);
      },
    );
  });
}
