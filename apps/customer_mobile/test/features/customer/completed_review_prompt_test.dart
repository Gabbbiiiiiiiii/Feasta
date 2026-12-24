import 'dart:async';
import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:feasta/features/authentication/application/customer_auth_controller.dart';
import 'package:feasta/features/authentication/application/customer_auth_scope.dart';
import 'package:feasta/features/authentication/data/repositories/customer_auth_state_repository.dart';
import 'package:feasta/features/customer/booking_details_screen.dart';
import 'package:feasta/features/customer/booking_lifecycle_presentation.dart';
import 'package:feasta/features/customer/completed_review_prompt.dart';
import 'package:feasta/features/customer/completed_review_prompt_dialog.dart';
import 'package:feasta/features/customer/customer_main_screen.dart';
import 'package:feasta/shared/models/customer_payment_request.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../authentication/customer_auth_controller_test.dart'
    show FakeCustomerAuthStateRepository, activeProfile, identity;
import 'provider_discovery_test.dart' show GuestAuth;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = GuestAuth();
  });

  setUp(() {
    SharedPreferences.setMockInitialValues(<String, Object>{
      'device_permission_location_asked': true,
      'device_permission_notification_asked': true,
    });
    CustomerReviewPromptStore.shared.resetForTesting();
  });

  group('completed review prompt helpers', () {
    test('canonicalCustomerReviewId matches backend SHA-256 contract', () {
      final expected = sha256
          .convert(utf8.encode('request-a\u0000customer-one'))
          .toString();
      expect(
        canonicalCustomerReviewId('request-a', 'customer-one'),
        'review_$expected',
      );
    });

    test(
      'sortCompletedBookingsForReviewPrompt filters ineligible bookings and orders newest completed first',
      () {
        final olderCompleted = _booking(
          id: 'booking-older',
          status: 'completed',
          completedAt: DateTime.utc(2026, 8, 10, 10),
        );
        final newerCompleted = _booking(
          id: 'booking-newer',
          status: 'completed',
          completedAt: DateTime.utc(2026, 8, 16, 12),
        );
        final confirmed = _booking(id: 'booking-confirmed', status: 'confirmed');
        final deleted = _booking(
          id: 'booking-deleted',
          status: 'completed',
          completedAt: DateTime.utc(2026, 8, 18, 12),
          lifecycleData: const <String, dynamic>{'isDeleted': true},
        );
        final noRequests = _booking(
          id: 'booking-legacy',
          status: 'completed',
          providerRequestIds: const <String>[],
        );

        final sorted = sortCompletedBookingsForReviewPrompt([
          olderCompleted,
          confirmed,
          deleted,
          noRequests,
          newerCompleted,
        ]);

        expect(sorted.map((b) => b.id).toList(), <String>[
          'booking-newer',
          'booking-older',
        ]);
      },
    );
  });

  group('CompletedReviewPromptDialog', () {
    testWidgets(
      'validates rating and comment, preserves input on failure, submits review, and stays overflow-free at 320px/2.0x',
      (tester) async {
        tester.view.physicalSize = const Size(320, 760);
        tester.view.devicePixelRatio = 1.0;
        addTearDown(() {
          tester.view.resetPhysicalSize();
          tester.view.resetDevicePixelRatio();
        });

        final store = CustomerReviewPromptStore();
        final item = _promptItem(
          providerRequestId: 'req-1',
          providerName: 'Golden Spoon Catering',
          serviceName: 'Grand Fiesta Buffet',
        );

        var attempts = 0;
        int? submittedRating;
        String? submittedComment;

        await tester.pumpWidget(
          MaterialApp(
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2.0)),
              child: child!,
            ),
            home: Scaffold(
              body: Builder(
                builder: (context) => TextButton(
                  onPressed: () {
                    showCompletedReviewPromptDialog(
                      context: context,
                      items: <CompletedReviewPromptItem>[item],
                      customerUid: 'customer-1',
                      store: store,
                      onSubmitReview: ({
                        required item,
                        required rating,
                        required comment,
                      }) async {
                        attempts++;
                        if (attempts == 1) {
                          throw Exception('Temporary network issue.');
                        }
                        submittedRating = rating;
                        submittedComment = comment;
                        return true;
                      },
                    );
                  },
                  child: const Text('Trigger'),
                ),
              ),
            ),
          ),
        );

        await tester.tap(find.text('Trigger'));
        await tester.pumpAndSettle();

        expect(find.text('Event completed'), findsOneWidget);
        expect(find.text('How was Golden Spoon Catering?'), findsOneWidget);
        expect(tester.takeException(), isNull);

        // Submit without selecting a star or writing a review.
        await tester.ensureVisible(find.byKey(const Key('completed_review_submit')));
        await tester.tap(find.byKey(const Key('completed_review_submit')));
        await tester.pumpAndSettle();

        expect(
          find.text('Choose a rating from 1 to 5 stars.'),
          findsOneWidget,
        );
        expect(
          find.text('Please write at least 2 characters about your experience.'),
          findsOneWidget,
        );
        expect(attempts, 0);

        // Pick 5 stars and enter comment.
        await tester.ensureVisible(find.byKey(const Key('completed_review_star_5')));
        await tester.tap(find.byKey(const Key('completed_review_star_5')));
        await tester.pump();
        expect(find.text('5/5 · Excellent'), findsOneWidget);

        await tester.ensureVisible(find.byKey(const Key('completed_review_comment')));
        await tester.enterText(
          find.byKey(const Key('completed_review_comment')),
          'Punctual setup and delicious food.',
        );
        await tester.pump();

        // First submit fails — text and rating remain preserved.
        await tester.ensureVisible(find.byKey(const Key('completed_review_submit')));
        await tester.tap(find.byKey(const Key('completed_review_submit')));
        await tester.pumpAndSettle();

        expect(find.text('Temporary network issue.'), findsOneWidget);
        expect(find.text('Punctual setup and delicious food.'), findsOneWidget);
        expect(attempts, 1);

        // Retry succeeds, closes popup, persists handled ID.
        await tester.ensureVisible(find.byKey(const Key('completed_review_submit')));
        await tester.tap(find.byKey(const Key('completed_review_submit')));
        await tester.pumpAndSettle();

        expect(attempts, 2);
        expect(submittedRating, 5);
        expect(submittedComment, 'Punctual setup and delicious food.');
        expect(find.text('How was Golden Spoon Catering?'), findsNothing);
        expect(
          find.text(
            'Thank you! Your review for Golden Spoon Catering was submitted.',
          ),
          findsOneWidget,
        );
        expect(await store.handledIds('customer-1'), contains('req-1'));
        expect(tester.takeException(), isNull);
      },
    );

    testWidgets(
      'advances through multiple completed providers and supports skipping',
      (tester) async {
        final store = CustomerReviewPromptStore();
        final submittedIds = <String>[];

        await tester.pumpWidget(
          MaterialApp(
            home: Scaffold(
              body: Builder(
                builder: (context) => TextButton(
                  onPressed: () {
                    showCompletedReviewPromptDialog(
                      context: context,
                      items: <CompletedReviewPromptItem>[
                        _promptItem(
                          providerRequestId: 'req-cater',
                          providerName: 'Fiesta Caterers',
                          serviceName: 'Wedding Buffet',
                        ),
                        _promptItem(
                          providerRequestId: 'req-photo',
                          providerName: 'Lens Studio',
                          serviceName: 'Event Photography',
                        ),
                      ],
                      customerUid: 'customer-1',
                      store: store,
                      onSubmitReview: ({
                        required item,
                        required rating,
                        required comment,
                      }) async {
                        submittedIds.add(item.providerRequestId);
                        return true;
                      },
                    );
                  },
                  child: const Text('Trigger'),
                ),
              ),
            ),
          ),
        );

        await tester.tap(find.text('Trigger'));
        await tester.pumpAndSettle();

        expect(find.text('1 of 2'), findsOneWidget);
        expect(find.text('How was Fiesta Caterers?'), findsOneWidget);
        expect(find.text('Skip for now'), findsOneWidget);

        await tester.ensureVisible(
          find.byKey(const Key('completed_review_star_4')),
        );
        await tester.tap(find.byKey(const Key('completed_review_star_4')));
        await tester.ensureVisible(
          find.byKey(const Key('completed_review_comment')),
        );
        await tester.enterText(
          find.byKey(const Key('completed_review_comment')),
          'Warm staff and great buffet.',
        );
        await tester.ensureVisible(
          find.byKey(const Key('completed_review_submit')),
        );
        await tester.tap(find.byKey(const Key('completed_review_submit')));
        await tester.pumpAndSettle();

        expect(submittedIds, <String>['req-cater']);
        expect(find.text('2 of 2'), findsOneWidget);
        expect(
          find.text('Review submitted for Fiesta Caterers.'),
          findsOneWidget,
        );
        expect(find.text('How was Lens Studio?'), findsOneWidget);
        expect(find.text('Maybe later'), findsOneWidget);

        await tester.ensureVisible(
          find.byKey(const Key('completed_review_later')),
        );
        await tester.tap(find.byKey(const Key('completed_review_later')));
        await tester.pumpAndSettle();

        expect(find.text('How was Lens Studio?'), findsNothing);
        expect(
          await store.handledIds('customer-1'),
          containsAll(<String>['req-cater', 'req-photo']),
        );
      },
    );
  });

  group('Screen triggers', () {
    testWidgets(
      'CustomerMainScreen opens popup on completed event and suppresses after dismissal',
      (tester) async {
        final repo = FakeCustomerAuthStateRepository()
          ..result = CustomerAccountLoadResult(
            identity: identity,
            userProfile: activeProfile(isPhoneVerified: true),
          );
        final controller = CustomerAuthenticationController(repository: repo)
          ..start();
        repo.emitAuth(identity);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));

        final streamController =
            StreamController<List<CompletedReviewPromptItem>>.broadcast();
        final store = CustomerReviewPromptStore();

        await tester.pumpWidget(
          CustomerAuthenticationScope(
            controller: controller,
            child: MaterialApp(
              home: CustomerMainScreen(
                pendingReviewPromptsStream: streamController.stream,
                reviewPromptStore: store,
              ),
            ),
          ),
        );
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 50));

        final prompt = _promptItem(
          providerRequestId: 'req-live-1',
          providerName: 'Kusina Royale',
          serviceName: 'Birthday Catering',
        );
        streamController.add(<CompletedReviewPromptItem>[prompt]);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));

        expect(find.text('How was Kusina Royale?'), findsOneWidget);

        // Dismiss with Maybe later.
        await tester.ensureVisible(
          find.byKey(const Key('completed_review_later')),
        );
        await tester.tap(find.byKey(const Key('completed_review_later')));
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));
        expect(find.text('How was Kusina Royale?'), findsNothing);

        // Re-emitting the same request should NOT re-open the popup.
        streamController.add(<CompletedReviewPromptItem>[prompt]);
        await tester.pump();
        await tester.pump(const Duration(milliseconds: 300));
        expect(find.text('How was Kusina Royale?'), findsNothing);

        await tester.pumpWidget(const SizedBox());
        await streamController.close();
        controller.dispose();
        await repo.close();
      },
    );

    testWidgets(
      'BookingDetailsScreen prompts review when a completed booking is opened',
      (tester) async {
        final store = CustomerReviewPromptStore();
        final booking = _booking(
          id: 'booking-complete-1',
          status: 'completed',
          completedAt: DateTime.utc(2026, 8, 16, 12),
        );

        await tester.pumpWidget(
          BookingLifecycleScope(
            source: (_) => const Stream.empty(),
            child: MaterialApp(
              home: BookingDetailsScreen(
                bookingId: booking.id,
                bookingStream: Stream<BookingModel?>.value(booking),
                timelineStream: const Stream.empty(),
                paymentRequestsFuture:
                    Future<List<CustomerProviderPaymentRequest>>.value(
                      const <CustomerProviderPaymentRequest>[],
                    ),
                reviewPromptStore: store,
                completedReviewPromptLoader: (_) async =>
                    <CompletedReviewPromptItem>[
                      _promptItem(
                        providerRequestId: 'req-detail-1',
                        providerName: 'Casa Catering',
                        serviceName: 'Debut Package',
                      ),
                    ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();

        expect(find.text('How was Casa Catering?'), findsOneWidget);

        await tester.ensureVisible(
          find.byKey(const Key('completed_review_later')),
        );
        await tester.tap(find.byKey(const Key('completed_review_later')));
        await tester.pumpAndSettle();

        expect(find.text('How was Casa Catering?'), findsNothing);
        expect(
          await store.handledIds('customer-one'),
          contains('req-detail-1'),
        );
      },
    );
  });
}

CompletedReviewPromptItem _promptItem({
  required String providerRequestId,
  required String providerName,
  required String serviceName,
}) {
  return CompletedReviewPromptItem(
    bookingId: 'booking-one',
    bookingCode: 'FEASTA-2026-001',
    providerRequestId: providerRequestId,
    providerId: 'provider-one',
    providerName: providerName,
    serviceName: serviceName,
    eventType: 'birthday',
    eventDate: DateTime.utc(2026, 8, 16),
    completedAt: DateTime.utc(2026, 8, 16, 12),
  );
}

BookingModel _booking({
  required String id,
  required String status,
  DateTime? completedAt,
  List<String> providerRequestIds = const <String>['req-1'],
  Map<String, dynamic> lifecycleData = const <String, dynamic>{},
}) {
  return BookingModel(
    id: id,
    bookingCode: 'FEASTA-TEST-001',
    customerId: 'customer-one',
    providerId: 'provider-one',
    providerRequestIds: providerRequestIds,
    packageId: 'package-one',
    customerFirstName: 'Customer',
    customerLastName: 'One',
    customerEmail: 'customer@example.test',
    customerPhoneNumber: '+639171234567',
    providerBusinessName: 'Casa Catering',
    packageName: 'Classic Package',
    eventType: 'Birthday',
    eventDate: DateTime.utc(2026, 8, 16),
    eventTime: '10:00 AM',
    eventEndTime: '2:00 PM',
    guestCount: 50,
    eventLocation: 'Ormoc City',
    eventAddress: 'Main Street, Ormoc City',
    selectedFoods: const <String>[],
    selectedDecorations: const <String>[],
    selectedFurniture: const <String>[],
    selectedAddOns: const <Map<String, dynamic>>[],
    willArrangeOwnAddOns: false,
    customerArrangedAddOnsNote: '',
    specialRequest: '',
    packagePrice: 15000,
    addOnsTotal: 0,
    totalAmount: 15000,
    downPaymentPercentage: 50,
    downPaymentAmount: 7500,
    remainingBalance: 7500,
    status: status,
    paymentStatus: 'paid',
    cancellationStatus: 'none',
    refundStatus: 'none',
    refundAmount: 0,
    refundPercentage: 0,
    recoveryStatus: 'none',
    originalProviderId: 'provider-one',
    currentProviderId: 'provider-one',
    rejectedByProviderIds: const <String>[],
    completedAt: completedAt,
    lifecycleData: lifecycleData,
  );
}
