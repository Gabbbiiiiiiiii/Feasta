import 'package:feasta/core/services/customer_push_notification_service.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/account/domain/customer_account_management.dart';
import 'package:feasta/features/customer/customer_account_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  Widget buildTestApp(Widget child) {
    return MaterialApp(theme: AppTheme.light, home: child);
  }

  testWidgets(
    'renders only Push and Email offers, syncs with server preferences, and calls push service',
    (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1.0;
      addTearDown(tester.view.reset);

      final savedCalls = <CustomerPrivacyPreferences>[];
      final pushSyncCalls = <bool>[];

      await tester.pumpWidget(
        buildTestApp(
          AccountSettingsScreen(
            isSignedIn: true,
            loadServerPreferences: () async => const CustomerPrivacyPreferences(
              marketingConsent: true,
              pushNotificationsEnabled: true,
              emailNotificationsEnabled: false,
            ),
            saveServerPreferences: (prefs) async {
              savedCalls.add(prefs);
            },
            applyPushPreference: ({required bool enabled}) async {
              pushSyncCalls.add(enabled);
              return enabled
                  ? CustomerPushSyncResult.registered
                  : CustomerPushSyncResult.unregistered;
            },
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Header & Footer
      expect(find.text('Settings'), findsOneWidget);
      expect(find.byTooltip('Back'), findsOneWidget);
      expect(find.text('Version 1.0.0 (1)'), findsOneWidget);
      expect(find.text('FEASTA App'), findsOneWidget);

      // Language and Show floating icon are removed
      expect(find.text('Language'), findsNothing);
      expect(find.text('English'), findsNothing);
      expect(find.text('Show floating icon'), findsNothing);

      // Two active switches matching server values
      expect(find.text('NOTIFICATIONS & PREFERENCES'), findsOneWidget);
      expect(find.text('Receive push notifications'), findsOneWidget);
      expect(find.text('Receive offers by email'), findsOneWidget);
      expect(find.byType(CheckboxListTile), findsNothing);
      final switches = tester.widgetList<Switch>(find.byType(Switch)).toList();
      expect(switches, hasLength(2));
      expect(switches[0].value, isTrue);
      expect(switches[1].value, isTrue);

      // Turn Push Notifications OFF -> updates server (preserving emailNotificationsEnabled=false) and unregisters FCM
      await tester.tap(find.byType(Switch).at(0));
      await tester.pumpAndSettle();
      expect(savedCalls, hasLength(1));
      expect(savedCalls.last.pushNotificationsEnabled, isFalse);
      expect(savedCalls.last.marketingConsent, isTrue);
      expect(savedCalls.last.emailNotificationsEnabled, isFalse);
      expect(pushSyncCalls, [false]);
      expect(tester.widget<Switch>(find.byType(Switch).at(0)).value, isFalse);

      // Turn Receive offers by email OFF -> updates marketingConsent only (no FCM re-sync)
      await tester.tap(find.byType(Switch).at(1));
      await tester.pumpAndSettle();
      expect(savedCalls, hasLength(2));
      expect(savedCalls.last.pushNotificationsEnabled, isFalse);
      expect(savedCalls.last.marketingConsent, isFalse);
      expect(savedCalls.last.emailNotificationsEnabled, isFalse);
      expect(pushSyncCalls, [false]);

      final prefs = await SharedPreferences.getInstance();
      expect(prefs.getBool('account_push_notifications_enabled'), isFalse);
      expect(prefs.getBool('account_email_offers_enabled'), isFalse);
      expect(tester.takeException(), isNull);
    },
  );

  testWidgets('reverts toggle on server save error and warns when OS push permission is denied', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    var failNextSave = true;

    await tester.pumpWidget(
      buildTestApp(
        AccountSettingsScreen(
          isSignedIn: true,
          loadServerPreferences: () async => const CustomerPrivacyPreferences(
            marketingConsent: false,
            pushNotificationsEnabled: false,
            emailNotificationsEnabled: true,
          ),
          saveServerPreferences: (_) async {
            if (failNextSave) {
              throw const CustomerAccountException(
                CustomerAccountFailureKind.network,
              );
            }
          },
          applyPushPreference: ({required bool enabled}) async =>
              CustomerPushSyncResult.permissionDenied,
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Failed save reverts Push switch back to false and shows network error
    await tester.tap(find.byType(Switch).at(0));
    await tester.pumpAndSettle();
    expect(tester.widget<Switch>(find.byType(Switch).at(0)).value, isFalse);
    expect(find.text('Check your connection and try again.'), findsOneWidget);

    // Next save succeeds, but OS notification permission is denied -> warns user
    failNextSave = false;
    await tester.tap(find.byType(Switch).at(0));
    await tester.pumpAndSettle();
    expect(tester.widget<Switch>(find.byType(Switch).at(0)).value, isTrue);
    expect(
      find.text(
        'Preference saved. Allow notifications for FEASTA in device settings to receive alerts.',
      ),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('handles initial server load error with retry and guest local mode', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 740);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    var shouldFailLoad = true;

    await tester.pumpWidget(
      buildTestApp(
        AccountSettingsScreen(
          isSignedIn: true,
          loadServerPreferences: () async {
            if (shouldFailLoad) {
              throw Exception('offline');
            }
            return const CustomerPrivacyPreferences(
              marketingConsent: false,
              pushNotificationsEnabled: true,
              emailNotificationsEnabled: true,
            );
          },
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Try again'), findsOneWidget);
    shouldFailLoad = false;
    await tester.tap(find.text('Try again'));
    await tester.pumpAndSettle();
    expect(find.text('Receive push notifications'), findsOneWidget);

    // Guest mode shows sign-in sync helper copy and still toggles locally
    await tester.pumpWidget(
      buildTestApp(
        AccountSettingsScreen(
          isSignedIn: false,
          applyPushPreference: ({required bool enabled}) async =>
              CustomerPushSyncResult.unsupportedPlatform,
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(
      find.text(
        'Sign in to sync your notification preferences across your FEASTA account.',
      ),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });
}
