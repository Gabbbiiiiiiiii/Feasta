import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/core/constants/status_constants.dart';
import 'package:feasta/features/authentication/data/repositories/feasta_repository.dart';
import 'package:feasta/features/chat/chat_screen.dart';
import 'package:feasta/features/customer/customer_messages_screen.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:feasta/shared/widgets/loading_skeleton.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

// ignore: subtype_of_sealed_class
class _FakeQueryDoc extends Fake
    implements QueryDocumentSnapshot<Map<String, dynamic>> {
  _FakeQueryDoc(this._id, this._data);

  final String _id;
  final Map<String, dynamic> _data;

  @override
  String get id => _id;

  @override
  Map<String, dynamic> data() => _data;
}

class _FakeQuerySnapshot extends Fake
    implements QuerySnapshot<Map<String, dynamic>> {
  _FakeQuerySnapshot(this._docs);

  final List<QueryDocumentSnapshot<Map<String, dynamic>>> _docs;

  @override
  List<QueryDocumentSnapshot<Map<String, dynamic>>> get docs => _docs;
}

class _FakeChatRepository extends Fake implements FeastaRepository {
  _FakeChatRepository({
    this.existingRoomId,
    this.createdRoomId = 'room-created',
    this.failCreateOnce = false,
    this.markReadCompleter,
    this.failMarkRead = false,
    this.providerProfile,
  });

  final String uid = 'customer-1';
  final String? existingRoomId;
  final String createdRoomId;
  bool failCreateOnce;
  final Completer<void>? markReadCompleter;
  final bool failMarkRead;
  final ProviderModel? providerProfile;

  int myChatRoomsCalls = 0;
  int chatMessagesCalls = 0;
  int findExistingCalls = 0;
  int createChatRoomCalls = 0;
  int markReadCalls = 0;
  int bookingByIdCalls = 0;
  final List<String> sentMessages = [];

  final StreamController<QuerySnapshot<Map<String, dynamic>>> roomsController =
      StreamController<QuerySnapshot<Map<String, dynamic>>>.broadcast();
  final StreamController<QuerySnapshot<Map<String, dynamic>>>
  messagesController =
      StreamController<QuerySnapshot<Map<String, dynamic>>>.broadcast();

  void dispose() {
    roomsController.close();
    messagesController.close();
  }

  @override
  String get currentUid => uid;

  @override
  Stream<QuerySnapshot<Map<String, dynamic>>> myChatRooms() {
    myChatRoomsCalls++;
    return roomsController.stream;
  }

  @override
  Stream<QuerySnapshot<Map<String, dynamic>>> chatMessages(String chatRoomId) {
    chatMessagesCalls++;
    return messagesController.stream;
  }

  @override
  Future<String?> findExistingChatRoomId({required BookingModel booking}) async {
    findExistingCalls++;
    return existingRoomId;
  }

  @override
  Future<String> createChatRoom({
    required BookingModel booking,
    String? providerLogoUrl,
  }) async {
    createChatRoomCalls++;
    if (failCreateOnce) {
      failCreateOnce = false;
      throw Exception('Chat is temporarily unavailable.');
    }
    return createdRoomId;
  }

  @override
  Future<void> markChatAsRead({required String chatRoomId}) async {
    markReadCalls++;
    if (failMarkRead) {
      throw Exception('Offline mark read failure');
    }
    if (markReadCompleter != null) {
      return markReadCompleter!.future;
    }
  }

  @override
  Future<void> sendMessage({
    required String chatRoomId,
    required String message,
  }) async {
    sentMessages.add(message);
  }

  @override
  Future<ProviderModel?> getProviderById(String providerId) async =>
      providerProfile;

  @override
  Stream<BookingModel?> bookingById(String bookingId) {
    bookingByIdCalls++;
    throw StateError('Should not block on bookingById when chatRoomId is known');
  }
}

BookingModel _sampleBooking() => BookingModel.fromDoc(
  _FakeQueryDoc('booking-1', {
    'bookingCode': 'FST-001',
    'customerId': 'customer-1',
    'customerFirstName': 'Juan',
    'customerLastName': 'Dela Cruz',
    'customerEmail': 'juan@example.com',
    'customerPhoneNumber': '09171234567',
    'providerId': 'provider-1',
    'providerBusinessName': 'bagong business',
    'packageId': 'pkg-1',
    'packageName': 'Lechon Belly Package',
    'eventType': 'Fiesta',
    'eventDate': Timestamp.fromDate(DateTime(2027, 1, 15)),
    'eventTime': '12:00',
    'eventEndTime': '16:00',
    'guestCount': 25,
    'eventLocation': 'Ormoc City',
    'eventAddress': 'Main St, Ormoc City',
    'totalAmount': 4590,
    'status': BookingStatus.confirmed,
    'providerRequestIds': ['req-1'],
  }),
);

void main() {
  testWidgets(
    'ChatScreen with known chatRoomId loads messages immediately without blocking on Cloud Functions or recreating stream on send',
    (tester) async {
      final repo = _FakeChatRepository();
      addTearDown(repo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: ChatScreen(
            chatRoomId: 'room-123',
            chatTitle: 'bagong business',
            currentRole: UserRoles.customer,
            initialUnreadCount: 0,
            repository: repo,
          ),
        ),
      );

      expect(repo.chatMessagesCalls, 1);
      expect(repo.findExistingCalls, 0);
      expect(repo.createChatRoomCalls, 0);
      expect(repo.markReadCalls, 0);

      repo.messagesController.add(
        _FakeQuerySnapshot([
          _FakeQueryDoc('msg-1', {
            'senderId': 'customer-1',
            'senderRole': UserRoles.customer,
            'message': 'Hello! Is this available?',
            'createdAt': Timestamp.fromDate(DateTime(2026, 12, 11, 7, 0)),
          }),
        ]),
      );
      await tester.pump();

      expect(find.byType(FeastaSkeletonChat), findsNothing);
      expect(find.text('bagong business'), findsNWidgets(2));
      expect(
        find.byKey(const ValueKey('chat-provider-profile-intro')),
        findsOneWidget,
      );
      expect(find.text('Hello! Is this available?'), findsOneWidget);

      // Sending a message must NOT recreate the Firestore stream or flash skeleton.
      await tester.enterText(find.byType(TextField), 'See you soon!');
      await tester.pump();
      await tester.tap(find.byTooltip('Send message'));
      await tester.pump();

      expect(repo.sentMessages, ['See you soon!']);
      expect(repo.chatMessagesCalls, 1);
      expect(find.byType(FeastaSkeletonChat), findsNothing);
    },
  );

  testWidgets(
    'ChatScreen does not block message rendering on slow or failing markChatAsRead',
    (tester) async {
      final pendingMarkRead = Completer<void>();
      final repo = _FakeChatRepository(markReadCompleter: pendingMarkRead);
      addTearDown(repo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: ChatScreen(
            chatRoomId: 'room-unread',
            chatTitle: 'bagong business',
            currentRole: UserRoles.customer,
            initialUnreadCount: 2,
            repository: repo,
          ),
        ),
      );

      expect(repo.markReadCalls, 1);
      expect(pendingMarkRead.isCompleted, isFalse);

      repo.messagesController.add(
        _FakeQuerySnapshot([
          _FakeQueryDoc('msg-2', {
            'senderId': 'provider-1',
            'senderRole': UserRoles.provider,
            'message': 'Yes, we are available!',
            'createdAt': Timestamp.fromDate(DateTime(2026, 12, 11, 7, 1)),
          }),
        ]),
      );
      await tester.pump();

      // Messages render immediately even while markChatAsRead is still pending.
      expect(find.byType(FeastaSkeletonChat), findsNothing);
      expect(find.text('Yes, we are available!'), findsOneWidget);

      pendingMarkRead.complete();
      await tester.pump();

      // Failing markChatAsRead also must not block messages or throw unhandled errors.
      final failingReadRepo = _FakeChatRepository(failMarkRead: true);
      addTearDown(failingReadRepo.dispose);
      await tester.pumpWidget(
        MaterialApp(
          home: ChatScreen(
            key: const ValueKey('room-fail-read'),
            chatRoomId: 'room-fail-read',
            chatTitle: 'bagong business',
            currentRole: UserRoles.customer,
            initialUnreadCount: 1,
            repository: failingReadRepo,
          ),
        ),
      );
      failingReadRepo.messagesController.add(_FakeQuerySnapshot(const []));
      await tester.pump();
      expect(find.byType(FeastaSkeletonChat), findsNothing);
      expect(
        find.text('No messages yet. Start the conversation.'),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'ChatScreen opened from booking reuses existing room without openProviderRequestChat and recovers cleanly on error',
    (tester) async {
      final fastRepo = _FakeChatRepository(existingRoomId: 'req-1');
      addTearDown(fastRepo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: ChatScreen(
            booking: _sampleBooking(),
            currentRole: UserRoles.customer,
            repository: fastRepo,
          ),
        ),
      );
      await tester.pump();

      expect(fastRepo.findExistingCalls, 1);
      expect(fastRepo.createChatRoomCalls, 0);
      expect(fastRepo.chatMessagesCalls, 1);

      // Now test error + retry when room doesn't exist and creation fails once.
      final retryRepo = _FakeChatRepository(
        existingRoomId: null,
        createdRoomId: 'req-created',
        failCreateOnce: true,
      );
      addTearDown(retryRepo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: ChatScreen(
            key: const ValueKey('retry-booking-chat'),
            booking: _sampleBooking(),
            currentRole: UserRoles.customer,
            repository: retryRepo,
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Must show error state + Retry instead of hanging on FeastaSkeletonChat.
      expect(find.byType(FeastaSkeletonChat), findsNothing);
      expect(find.text('Conversation unavailable'), findsOneWidget);
      expect(find.text('Chat is temporarily unavailable.'), findsOneWidget);

      await tester.tap(find.text('Try again'));
      await tester.pump();

      expect(retryRepo.createChatRoomCalls, 2);
      expect(retryRepo.chatMessagesCalls, 1);
    },
  );

  testWidgets(
    'CustomerMessagesScreen caches chatRooms stream across search typing and opens ChatScreen without bookingById',
    (tester) async {
      final repo = _FakeChatRepository();
      addTearDown(repo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CustomerMessagesScreen(
              isGuest: false,
              onLogin: () async {},
              repository: repo,
            ),
          ),
        ),
      );

      repo.roomsController.add(
        _FakeQuerySnapshot([
          _FakeQueryDoc('room-abc', {
            'customerId': 'customer-1',
            'providerId': 'provider-1',
            'providerBusinessName': 'bagong business',
            'lastMessage': 'Thank you for booking!',
            'lastMessageAt': Timestamp.fromDate(DateTime(2026, 12, 11, 7, 0)),
            'unreadCountCustomer': 0,
            'bookingId': 'booking-1',
          }),
        ]),
      );
      await tester.pump();

      expect(repo.myChatRoomsCalls, 1);
      expect(find.text('bagong business'), findsOneWidget);

      // Typing in search must NOT recreate myChatRooms() stream.
      await tester.enterText(find.byType(TextField), 'bagong');
      await tester.pump();
      expect(repo.myChatRoomsCalls, 1);
      expect(find.text('bagong business'), findsOneWidget);

      // Tapping conversation opens ChatScreen directly with chatRoomId (no bookingById/createChatRoom).
      await tester.tap(find.text('bagong business'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 350));

      expect(find.byType(ChatScreen), findsOneWidget);
      expect(repo.bookingByIdCalls, 0);
      expect(repo.createChatRoomCalls, 0);
      expect(repo.chatMessagesCalls, 1);
      // Unified header removes the duplicate "Your conversations" heading.
      expect(find.text('Your conversations'), findsNothing);
    },
  );

  testWidgets(
    'ChatScreen renders Messenger-style provider profile header, date pills, and View profile button',
    (tester) async {
      final provider = ProviderModel.fromDoc(
        _FakeQueryDoc('provider-1', {
          'ownerId': 'owner-1',
          'businessName': 'bagong business',
          'description': 'Quality catering',
          'location': 'Ormoc City',
          'city': 'Ormoc City',
          'province': 'Leyte',
          'verificationStatus': 'approved',
          'isActive': true,
          'ratingAverage': 4.9,
          'reviewCount': 12,
        }),
      );
      final repo = _FakeChatRepository(providerProfile: provider);
      addTearDown(repo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: ChatScreen(
            chatRoomId: 'room-ui',
            chatTitle: 'bagong business',
            providerId: 'provider-1',
            currentRole: UserRoles.customer,
            initialUnreadCount: 0,
            repository: repo,
          ),
        ),
      );

      repo.messagesController.add(
        _FakeQuerySnapshot([
          _FakeQueryDoc('msg-newer', {
            'senderId': 'provider-1',
            'senderRole': UserRoles.provider,
            'message': 'yes, its okay',
            'createdAt': Timestamp.fromDate(DateTime(2025, 11, 15, 21, 35)),
          }),
          _FakeQueryDoc('msg-older', {
            'senderId': 'customer-1',
            'senderRole': UserRoles.customer,
            'message': 'can i cancel my request, I am sorry that was a mistake.',
            'createdAt': Timestamp.fromDate(DateTime(2025, 11, 15, 21, 27)),
          }),
        ]),
      );
      await tester.pumpAndSettle();

      expect(
        find.byKey(const ValueKey('chat-provider-profile-intro')),
        findsOneWidget,
      );
      expect(find.text('View profile'), findsOneWidget);
      expect(find.text('Ormoc City'), findsWidgets);
      expect(find.text('Nov 15, 2025'), findsOneWidget);
      expect(find.text('yes, its okay'), findsOneWidget);
      expect(
        find.text('can i cancel my request, I am sorry that was a mistake.'),
        findsOneWidget,
      );
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets(
    'CustomerMessagesScreen collapses duplicate booking rooms for the same provider into one conversation',
    (tester) async {
      final repo = _FakeChatRepository();
      addTearDown(repo.dispose);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: CustomerMessagesScreen(
              isGuest: false,
              onLogin: () async {},
              repository: repo,
            ),
          ),
        ),
      );

      repo.roomsController.add(
        _FakeQuerySnapshot([
          _FakeQueryDoc('req-booking-empty', {
            'customerId': 'customer-1',
            'providerId': 'provider-1',
            'providerBusinessName': 'Emerald Catering',
            'lastMessage': '',
            'lastMessageAt': Timestamp.fromDate(DateTime(2026, 12, 12, 9, 0)),
            'unreadCountCustomer': 0,
            'bookingId': 'booking-3',
          }),
          _FakeQueryDoc('req-booking-2', {
            'customerId': 'customer-1',
            'providerId': 'provider-1',
            'providerBusinessName': 'Emerald Catering',
            'lastMessage': 'See you on our second event!',
            'lastMessageAt': Timestamp.fromDate(DateTime(2026, 12, 11, 10, 0)),
            'unreadCountCustomer': 1,
            'bookingId': 'booking-2',
          }),
          _FakeQueryDoc('req-booking-1', {
            'customerId': 'customer-1',
            'providerId': 'provider-1',
            'providerBusinessName': 'Emerald Catering',
            'lastMessage': 'Thank you for booking 1!',
            'lastMessageAt': Timestamp.fromDate(DateTime(2026, 12, 1, 10, 0)),
            'unreadCountCustomer': 0,
            'bookingId': 'booking-1',
          }),
          _FakeQueryDoc('req-other-provider', {
            'customerId': 'customer-1',
            'providerId': 'provider-2',
            'providerBusinessName': 'Vista Florist',
            'lastMessage': 'Flowers are ready.',
            'lastMessageAt': Timestamp.fromDate(DateTime(2026, 12, 10, 10, 0)),
            'unreadCountCustomer': 0,
            'bookingId': 'booking-4',
          }),
        ]),
      );
      await tester.pump();

      expect(find.text('2 conversations'), findsOneWidget);
      expect(find.text('Emerald Catering'), findsOneWidget);
      expect(find.text('See you on our second event!'), findsOneWidget);
      expect(find.text('Thank you for booking 1!'), findsNothing);
      expect(find.text('Vista Florist'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
