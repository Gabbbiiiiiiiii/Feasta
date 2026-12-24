import 'dart:async';

import 'package:feasta/core/services/customer_push_notification_service.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakePushMessagingTransport implements PushMessagingTransport {
  @override
  bool isSupported = true;

  @override
  String platformName = 'android';

  bool permissionGranted = true;
  bool requestPermissionResult = true;
  String? currentToken = 'fcm_token_abcdefghijklmnopqrstuvwxyz_0123456789';
  IncomingPushNotice? initialMessage;

  final subscribedTopics = <String>[];
  final unsubscribedTopics = <String>[];
  final tokenRefreshController = StreamController<String>.broadcast();
  final foregroundController = StreamController<IncomingPushNotice>.broadcast();
  final openedController = StreamController<IncomingPushNotice>.broadcast();

  @override
  Future<bool> hasNotificationPermission() async => permissionGranted;

  @override
  Future<bool> requestPermission() async {
    permissionGranted = requestPermissionResult;
    return requestPermissionResult;
  }

  @override
  Future<String?> getToken() async => currentToken;

  @override
  Stream<String> get onTokenRefresh => tokenRefreshController.stream;

  @override
  Stream<IncomingPushNotice> get onForegroundMessage =>
      foregroundController.stream;

  @override
  Stream<IncomingPushNotice> get onMessageOpenedApp => openedController.stream;

  @override
  Future<IncomingPushNotice?> getInitialMessage() async => initialMessage;

  @override
  Future<void> subscribeToTopic(String topic) async {
    subscribedTopics.add(topic);
  }

  @override
  Future<void> unsubscribeFromTopic(String topic) async {
    unsubscribedTopics.add(topic);
  }

  Future<void> close() async {
    await tokenRefreshController.close();
    await foregroundController.close();
    await openedController.close();
  }
}

class _FakePushDeviceBackend implements PushDeviceBackend {
  bool? serverPushEnabled = true;
  final registered = <(String, String)>[];
  final unregistered = <String>[];

  @override
  Future<bool?> readServerPushEnabled(String uid) async => serverPushEnabled;

  @override
  Future<void> registerDevice({
    required String token,
    required String platform,
  }) async {
    registered.add((token, platform));
  }

  @override
  Future<void> unregisterDevice({required String token}) async {
    unregistered.add(token);
  }
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test(
    'syncForSignedInUser registers FCM token, subscribes to topics, refreshes token, and unregisters before sign-out',
    () async {
      final transport = _FakePushMessagingTransport();
      final backend = _FakePushDeviceBackend();
      final service = CustomerPushNotificationService(
        transport: transport,
        backend: backend,
      );
      addTearDown(() async {
        await service.dispose();
        await transport.close();
      });

      service.attachNavigation(navigatorKey: GlobalKey<NavigatorState>());

      final syncResult = await service.syncForSignedInUser('customer_1');
      expect(syncResult, CustomerPushSyncResult.registered);
      expect(backend.registered, [
        ('fcm_token_abcdefghijklmnopqrstuvwxyz_0123456789', 'android'),
      ]);
      expect(
        transport.subscribedTopics,
        CustomerPushNotificationService.promotionTopics,
      );

      // Token rotation re-registers while signed in with push enabled
      transport.tokenRefreshController.add(
        'fcm_token_rotated_1234567890_abcdefghijklm',
      );
      await Future<void>.delayed(Duration.zero);
      expect(backend.registered.last, (
        'fcm_token_rotated_1234567890_abcdefghijklm',
        'android',
      ));

      // Sign-out unregisters active device token and unsubscribes topics
      await service.unregisterBeforeSignOut();
      expect(backend.unregistered, [
        'fcm_token_rotated_1234567890_abcdefghijklm',
      ]);
      expect(
        transport.unsubscribedTopics,
        CustomerPushNotificationService.promotionTopics,
      );

      // Token rotation after sign-out does not re-register
      transport.tokenRefreshController.add(
        'fcm_token_ignored_after_signout_1234567890',
      );
      await Future<void>.delayed(Duration.zero);
      expect(backend.registered, hasLength(2));
    },
  );

  test(
    'respects server opt-out and reports permissionDenied without registering token',
    () async {
      final transport = _FakePushMessagingTransport();
      final backend = _FakePushDeviceBackend()..serverPushEnabled = false;
      final service = CustomerPushNotificationService(
        transport: transport,
        backend: backend,
      );
      addTearDown(() async {
        await service.dispose();
        await transport.close();
      });

      final optedOutResult = await service.syncForSignedInUser('customer_2');
      expect(optedOutResult, CustomerPushSyncResult.unregistered);
      expect(backend.registered, isEmpty);
      expect(backend.unregistered, [
        'fcm_token_abcdefghijklmnopqrstuvwxyz_0123456789',
      ]);

      transport.requestPermissionResult = false;
      final deniedResult = await service.applyPushPreference(
        enabled: true,
        requestPermissionIfNeeded: true,
      );
      expect(deniedResult, CustomerPushSyncResult.permissionDenied);
      expect(backend.registered, isEmpty);
    },
  );
}
