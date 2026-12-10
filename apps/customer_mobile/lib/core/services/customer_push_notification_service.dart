import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../security/secure_debug_log.dart';
import '../widgets/feedback/feasta_snackbars.dart';
import '../../features/notifications/notifications_screen.dart';

/// Top-level background handler required by firebase_messaging on Android/iOS.
@pragma('vm:entry-point')
Future<void> feastaFirebaseMessagingBackgroundHandler(
  RemoteMessage message,
) async {
  // System notification display is handled natively by FCM when a
  // `notification` payload is attached. Keeping this entry point registered
  // avoids dropped background callbacks without launching full app state.
}

enum CustomerPushSyncResult {
  registered,
  unregistered,
  permissionDenied,
  unsupportedPlatform,
  unavailable,
}

class IncomingPushNotice {
  final String title;
  final String body;
  final Map<String, dynamic> data;

  const IncomingPushNotice({
    required this.title,
    required this.body,
    this.data = const <String, dynamic>{},
  });

  factory IncomingPushNotice.fromRemoteMessage(RemoteMessage message) {
    final notification = message.notification;
    final title = (notification?.title ?? message.data['title']?.toString() ?? '')
        .trim();
    final body = (notification?.body ?? message.data['message']?.toString() ?? '')
        .trim();
    return IncomingPushNotice(
      title: title.isEmpty ? 'FEASTA update' : title,
      body: body,
      data: Map<String, dynamic>.from(message.data),
    );
  }
}

abstract interface class PushMessagingTransport {
  bool get isSupported;
  String get platformName;

  Future<bool> requestPermission();
  Future<bool> hasNotificationPermission();
  Future<String?> getToken();
  Stream<String> get onTokenRefresh;
  Stream<IncomingPushNotice> get onForegroundMessage;
  Stream<IncomingPushNotice> get onMessageOpenedApp;
  Future<IncomingPushNotice?> getInitialMessage();
  Future<void> subscribeToTopic(String topic);
  Future<void> unsubscribeFromTopic(String topic);
}

abstract interface class PushDeviceBackend {
  Future<void> registerDevice({
    required String token,
    required String platform,
  });

  Future<void> unregisterDevice({required String token});

  Future<bool?> readServerPushEnabled(String uid);
}

class FirebasePushMessagingTransport implements PushMessagingTransport {
  FirebasePushMessagingTransport({FirebaseMessaging? messaging})
    : _messagingOverride = messaging;

  final FirebaseMessaging? _messagingOverride;

  FirebaseMessaging get _messaging =>
      _messagingOverride ?? FirebaseMessaging.instance;

  @override
  bool get isSupported {
    if (kIsWeb) return false;
    return defaultTargetPlatform == TargetPlatform.android ||
        defaultTargetPlatform == TargetPlatform.iOS;
  }

  @override
  String get platformName {
    if (kIsWeb) return 'web';
    return switch (defaultTargetPlatform) {
      TargetPlatform.android => 'android',
      TargetPlatform.iOS => 'ios',
      _ => 'unknown',
    };
  }

  bool get _hasFirebaseApp => Firebase.apps.isNotEmpty;

  @override
  Future<bool> requestPermission() async {
    if (!isSupported || !_hasFirebaseApp) return false;
    final settings = await _messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );
    if (defaultTargetPlatform == TargetPlatform.iOS) {
      await _messaging.setForegroundNotificationPresentationOptions(
        alert: true,
        badge: true,
        sound: true,
      );
    }
    return settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional;
  }

  @override
  Future<bool> hasNotificationPermission() async {
    if (!isSupported || !_hasFirebaseApp) return false;
    final settings = await _messaging.getNotificationSettings();
    return settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional;
  }

  @override
  Future<String?> getToken() async {
    if (!isSupported || !_hasFirebaseApp) return null;
    final token = (await _messaging.getToken())?.trim();
    if (token == null || token.isEmpty) return null;
    return token;
  }

  @override
  Stream<String> get onTokenRefresh {
    if (!isSupported || !_hasFirebaseApp) {
      return const Stream<String>.empty();
    }
    return _messaging.onTokenRefresh;
  }

  @override
  Stream<IncomingPushNotice> get onForegroundMessage {
    if (!isSupported || !_hasFirebaseApp) {
      return const Stream<IncomingPushNotice>.empty();
    }
    return FirebaseMessaging.onMessage.map(
      IncomingPushNotice.fromRemoteMessage,
    );
  }

  @override
  Stream<IncomingPushNotice> get onMessageOpenedApp {
    if (!isSupported || !_hasFirebaseApp) {
      return const Stream<IncomingPushNotice>.empty();
    }
    return FirebaseMessaging.onMessageOpenedApp.map(
      IncomingPushNotice.fromRemoteMessage,
    );
  }

  @override
  Future<IncomingPushNotice?> getInitialMessage() async {
    if (!isSupported || !_hasFirebaseApp) return null;
    final message = await _messaging.getInitialMessage();
    if (message == null) return null;
    return IncomingPushNotice.fromRemoteMessage(message);
  }

  @override
  Future<void> subscribeToTopic(String topic) async {
    if (!isSupported || !_hasFirebaseApp) return;
    await _messaging.subscribeToTopic(topic);
  }

  @override
  Future<void> unsubscribeFromTopic(String topic) async {
    if (!isSupported || !_hasFirebaseApp) return;
    await _messaging.unsubscribeFromTopic(topic);
  }
}

class FirebasePushDeviceBackend implements PushDeviceBackend {
  FirebasePushDeviceBackend({
    FirebaseFunctions? functions,
    FirebaseFirestore? firestore,
    FirebaseAuth? auth,
  }) : _functionsOverride = functions,
       _firestoreOverride = firestore,
       _authOverride = auth;

  final FirebaseFunctions? _functionsOverride;
  final FirebaseFirestore? _firestoreOverride;
  final FirebaseAuth? _authOverride;

  FirebaseFunctions get _functions =>
      _functionsOverride ??
      FirebaseFunctions.instanceFor(region: 'asia-southeast1');

  FirebaseFirestore get _firestore =>
      _firestoreOverride ?? FirebaseFirestore.instance;

  FirebaseAuth get _auth => _authOverride ?? FirebaseAuth.instance;

  bool get _hasSignedInUser =>
      Firebase.apps.isNotEmpty && _auth.currentUser != null;

  @override
  Future<void> registerDevice({
    required String token,
    required String platform,
  }) async {
    if (!_hasSignedInUser) return;
    await _functions.httpsCallable('registerPushDevice').call<void>(
      <String, dynamic>{
        'token': token,
        'platform': platform,
      },
    );
  }

  @override
  Future<void> unregisterDevice({required String token}) async {
    if (!_hasSignedInUser) return;
    await _functions.httpsCallable('unregisterPushDevice').call<void>(
      <String, dynamic>{'token': token},
    );
  }

  @override
  Future<bool?> readServerPushEnabled(String uid) async {
    if (Firebase.apps.isEmpty) return null;
    final snapshot = await _firestore.collection('users').doc(uid).get();
    final value = snapshot.data()?['pushNotificationsEnabled'];
    return value is bool ? value : null;
  }
}

class CustomerPushNotificationService {
  CustomerPushNotificationService({
    PushMessagingTransport? transport,
    PushDeviceBackend? backend,
  }) : _transport = transport ?? FirebasePushMessagingTransport(),
       _backend = backend ?? FirebasePushDeviceBackend();

  static final CustomerPushNotificationService shared =
      CustomerPushNotificationService();

  static const String pushPreferenceStorageKey =
      'account_push_notifications_enabled';
  static const String emailOffersStorageKey = 'account_email_offers_enabled';

  static const List<String> promotionTopics = <String>[
    'promotions',
    'featured_provider',
    'birthday_promotions',
  ];

  final PushMessagingTransport _transport;
  final PushDeviceBackend _backend;

  GlobalKey<NavigatorState>? _navigatorKey;
  StreamSubscription<String>? _tokenRefreshSubscription;
  StreamSubscription<IncomingPushNotice>? _foregroundSubscription;
  StreamSubscription<IncomingPushNotice>? _openedSubscription;

  bool _listenersAttached = false;
  bool _initialMessageChecked = false;
  bool _pushEnabled = true;
  String? _activeUid;
  String? _registeredToken;

  void attachNavigation({
    required GlobalKey<NavigatorState> navigatorKey,
  }) {
    _navigatorKey = navigatorKey;
    if (_listenersAttached || !_transport.isSupported) {
      return;
    }
    _listenersAttached = true;

    _tokenRefreshSubscription = _transport.onTokenRefresh.listen(
      (newToken) {
        final normalized = newToken.trim();
        if (normalized.isEmpty || _activeUid == null || !_pushEnabled) {
          return;
        }
        unawaited(_registerTokenSafely(normalized));
      },
      onError: (Object error, StackTrace stackTrace) {
        secureDebugLog(
          'FCM token refresh stream error',
          error: error,
          stackTrace: stackTrace,
        );
      },
    );

    _foregroundSubscription = _transport.onForegroundMessage.listen(
      _showForegroundBanner,
      onError: (Object error, StackTrace stackTrace) {
        secureDebugLog(
          'FCM foreground message stream error',
          error: error,
          stackTrace: stackTrace,
        );
      },
    );

    _openedSubscription = _transport.onMessageOpenedApp.listen(
      (_) => _openNotificationsInbox(),
      onError: (Object error, StackTrace stackTrace) {
        secureDebugLog(
          'FCM opened-app stream error',
          error: error,
          stackTrace: stackTrace,
        );
      },
    );

    if (!_initialMessageChecked) {
      _initialMessageChecked = true;
      unawaited(_checkInitialMessage());
    }
  }

  Future<void> _checkInitialMessage() async {
    try {
      final initial = await _transport.getInitialMessage();
      if (initial == null) return;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _openNotificationsInbox();
      });
    } catch (error, stackTrace) {
      secureDebugLog(
        'FCM initial message lookup failed',
        error: error,
        stackTrace: stackTrace,
      );
    }
  }

  Future<CustomerPushSyncResult> syncForSignedInUser(
    String uid, {
    bool force = false,
  }) async {
    final normalizedUid = uid.trim();
    if (normalizedUid.isEmpty) {
      return CustomerPushSyncResult.unavailable;
    }
    if (!force && _activeUid == normalizedUid && _registeredToken != null) {
      return CustomerPushSyncResult.registered;
    }

    _activeUid = normalizedUid;

    bool enabled = true;
    try {
      final serverEnabled = await _backend.readServerPushEnabled(normalizedUid);
      if (serverEnabled != null) {
        enabled = serverEnabled;
      } else {
        final prefs = await SharedPreferences.getInstance();
        enabled = prefs.getBool(pushPreferenceStorageKey) ?? true;
      }
    } catch (error, stackTrace) {
      secureDebugLog(
        'Push preference sync read failed; falling back to local preference',
        error: error,
        stackTrace: stackTrace,
      );
      try {
        final prefs = await SharedPreferences.getInstance();
        enabled = prefs.getBool(pushPreferenceStorageKey) ?? true;
      } catch (_) {}
    }

    return applyPushPreference(
      enabled: enabled,
      requestPermissionIfNeeded: false,
      registerWithServer: true,
    );
  }

  Future<CustomerPushSyncResult> applyPushPreference({
    required bool enabled,
    bool requestPermissionIfNeeded = true,
    bool registerWithServer = true,
  }) async {
    _pushEnabled = enabled;

    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(pushPreferenceStorageKey, enabled);
    } catch (_) {
      // Non-blocking local cache mirror.
    }

    if (!_transport.isSupported) {
      return CustomerPushSyncResult.unsupportedPlatform;
    }

    if (!enabled) {
      await _unregisterCurrentToken(callServer: registerWithServer);
      await _updateTopicSubscriptions(subscribe: false);
      return CustomerPushSyncResult.unregistered;
    }

    try {
      final permitted = requestPermissionIfNeeded
          ? await _transport.requestPermission()
          : await _transport.hasNotificationPermission();

      if (!permitted) {
        return CustomerPushSyncResult.permissionDenied;
      }

      final token = await _transport.getToken();
      if (token == null || token.isEmpty) {
        return CustomerPushSyncResult.unavailable;
      }

      if (registerWithServer) {
        await _backend.registerDevice(
          token: token,
          platform: _transport.platformName,
        );
      }
      _registeredToken = token;

      await _updateTopicSubscriptions(subscribe: true);
      return CustomerPushSyncResult.registered;
    } catch (error, stackTrace) {
      secureDebugLog(
        'Push notification registration failed',
        error: error,
        stackTrace: stackTrace,
      );
      return CustomerPushSyncResult.unavailable;
    }
  }

  Future<void> unregisterBeforeSignOut() async {
    _activeUid = null;
    _pushEnabled = false;
    if (!_transport.isSupported) {
      _registeredToken = null;
      return;
    }

    try {
      await _unregisterCurrentToken(callServer: true).timeout(
        const Duration(seconds: 4),
      );
    } catch (error, stackTrace) {
      secureDebugLog(
        'Push token unregister before sign-out failed',
        error: error,
        stackTrace: stackTrace,
      );
    }

    try {
      await _updateTopicSubscriptions(subscribe: false).timeout(
        const Duration(seconds: 3),
      );
    } catch (_) {}
  }

  Future<void> _registerTokenSafely(String token) async {
    try {
      await _backend.registerDevice(
        token: token,
        platform: _transport.platformName,
      );
      _registeredToken = token;
    } catch (error, stackTrace) {
      secureDebugLog(
        'Refreshed FCM token registration failed',
        error: error,
        stackTrace: stackTrace,
      );
    }
  }

  Future<void> _unregisterCurrentToken({required bool callServer}) async {
    try {
      final token = _registeredToken ?? await _transport.getToken();
      _registeredToken = null;
      if (callServer && token != null && token.isNotEmpty) {
        await _backend.unregisterDevice(token: token);
      }
    } catch (error, stackTrace) {
      secureDebugLog(
        'Push token unregistration failed',
        error: error,
        stackTrace: stackTrace,
      );
    }
  }

  Future<void> _updateTopicSubscriptions({required bool subscribe}) async {
    for (final topic in promotionTopics) {
      try {
        if (subscribe) {
          await _transport.subscribeToTopic(topic);
        } else {
          await _transport.unsubscribeFromTopic(topic);
        }
      } catch (error, stackTrace) {
        secureDebugLog(
          'FCM topic ${subscribe ? 'subscribe' : 'unsubscribe'} failed ($topic)',
          error: error,
          stackTrace: stackTrace,
        );
      }
    }
  }

  void _showForegroundBanner(IncomingPushNotice notice) {
    final context = _navigatorKey?.currentContext;
    if (context == null || !context.mounted) return;

    final message = notice.body.isEmpty
        ? notice.title
        : '${notice.title}: ${notice.body}';

    FeastaSnackbars.show(
      context,
      message: message,
      tone: FeastaSnackbarTone.info,
      actionLabel: 'View',
      onAction: _openNotificationsInbox,
    );
  }

  void _openNotificationsInbox() {
    final navigator = _navigatorKey?.currentState;
    if (navigator == null || !navigator.mounted) return;

    navigator.push(
      MaterialPageRoute<void>(builder: (_) => const NotificationsScreen()),
    );
  }

  Future<void> dispose() async {
    await _tokenRefreshSubscription?.cancel();
    await _foregroundSubscription?.cancel();
    await _openedSubscription?.cancel();
    _tokenRefreshSubscription = null;
    _foregroundSubscription = null;
    _openedSubscription = null;
    _listenersAttached = false;
  }
}
