import 'dart:async';

import 'package:feasta/features/authentication/application/customer_auth_controller.dart';
import 'package:feasta/features/authentication/application/customer_auth_scope.dart';
import 'package:feasta/features/authentication/application/phone_verification_controller.dart';
import 'package:feasta/features/authentication/data/repositories/customer_auth_state_repository.dart';
import 'package:feasta/features/authentication/domain/auth_account_state.dart';
import 'package:feasta/features/authentication/domain/phone_verification.dart';
import 'package:feasta/features/customer/customer_main_screen.dart';
import 'package:feasta/features/customer/phone_verification_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'customer_auth_controller_test.dart'
    show FakeCustomerAuthStateRepository, activeProfile, identity;

void main() {
  testWidgets(
    'booking phone gate validates, verifies, refreshes, and resumes',
    (tester) async {
      final gateway = ScreenPhoneGateway();
      final controller = PhoneVerificationController(gateway: gateway);
      var verifiedCallbacks = 0;
      var refreshCalls = 0;
      await tester.pumpWidget(
        MaterialApp(
          home: Builder(
            builder: (context) => TextButton(
              onPressed: () => Navigator.push<bool>(
                context,
                MaterialPageRoute(
                  builder: (_) => PhoneVerificationScreen(
                    controller: controller,
                    requiredForBooking: true,
                    onAccountRefresh: () async => refreshCalls++,
                    onVerified: () => verifiedCallbacks++,
                  ),
                ),
              ),
              child: const Text('Open'),
            ),
          ),
        ),
      );
      await tester.tap(find.text('Open'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), '09171234567');
      await tester.tap(find.byKey(const Key('phone-verification-primary')));
      await tester.pump();
      expect(find.byKey(const Key('phone-otp-field')), findsOneWidget);
      await tester.enterText(
        find.byKey(const Key('phone-otp-field')),
        '123456',
      );
      await tester.pumpAndSettle();
      expect(verifiedCallbacks, 1);
      expect(refreshCalls, 1);
      expect(find.text('Open'), findsOneWidget);
      controller.dispose();
    },
  );

  testWidgets('phone gate remains usable at 360 px and large text', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MediaQuery(
        data: const MediaQueryData(textScaler: TextScaler.linear(2)),
        child: MaterialApp(
          home: PhoneVerificationScreen(
            controller: PhoneVerificationController(
              gateway: ScreenPhoneGateway(),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Philippine mobile number *'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets(
    'post-login phone modal is dismissible, supports number editing, and verifies OTP',
    (tester) async {
      final gateway = ScreenPhoneGateway();
      final controller = PhoneVerificationController(gateway: gateway);
      var verifiedCallbacks = 0;
      var refreshCalls = 0;
      bool? firstResult;
      bool? secondResult;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => Column(
                children: [
                  TextButton(
                    onPressed: () async {
                      firstResult = await showCustomerPhoneVerificationModal(
                        context,
                        controller: controller,
                        onAccountRefresh: () async => refreshCalls++,
                        onVerified: () => verifiedCallbacks++,
                      );
                    },
                    child: const Text('Open first'),
                  ),
                  TextButton(
                    onPressed: () async {
                      secondResult = await showCustomerPhoneVerificationModal(
                        context,
                        controller: controller,
                        onAccountRefresh: () async => refreshCalls++,
                        onVerified: () => verifiedCallbacks++,
                      );
                    },
                    child: const Text('Open second'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open first'));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const Key('customer-phone-verification-sheet')),
        findsOneWidget,
      );
      expect(find.text('Verify your mobile number'), findsOneWidget);

      await tester.tap(find.byKey(const Key('phone-verification-later')));
      await tester.pumpAndSettle();
      expect(firstResult, isFalse);
      expect(
        find.byKey(const Key('customer-phone-verification-sheet')),
        findsNothing,
      );

      await tester.tap(find.text('Open second'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), '09171234567');
      await tester.tap(find.byKey(const Key('phone-verification-primary')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('phone-otp-field')), findsOneWidget);

      await tester.tap(
        find.byKey(const Key('phone-verification-change-number')),
      );
      await tester.pumpAndSettle();
      expect(find.byType(TextFormField), findsOneWidget);

      await tester.enterText(find.byType(TextFormField), '09171234567');
      await tester.tap(find.byKey(const Key('phone-verification-primary')));
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byKey(const Key('phone-otp-field')),
        '123456',
      );
      await tester.pumpAndSettle();

      expect(secondResult, isTrue);
      expect(refreshCalls, 1);
      expect(verifiedCallbacks, 1);
      controller.dispose();
    },
  );

  testWidgets(
    'post-login phone modal blocks dismissal while sending a code',
    (tester) async {
      final sendCompleter = Completer<void>();
      final controller = PhoneVerificationController(
        gateway: PendingSendPhoneGateway(sendCompleter),
      );
      var completed = false;

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: Builder(
              builder: (context) => TextButton(
                onPressed: () async {
                  await showCustomerPhoneVerificationModal(
                    context,
                    controller: controller,
                  );
                  completed = true;
                },
                child: const Text('Open modal'),
              ),
            ),
          ),
        ),
      );

      await tester.tap(find.text('Open modal'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextFormField), '09171234567');
      await tester.tap(find.byKey(const Key('phone-verification-primary')));
      await tester.pump();

      await tester.binding.handlePopRoute();
      await tester.pump();
      expect(completed, isFalse);
      expect(
        find.byKey(const Key('customer-phone-verification-sheet')),
        findsOneWidget,
      );

      sendCompleter.complete();
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const Key('phone-verification-close')));
      await tester.pumpAndSettle();
      expect(completed, isTrue);
      controller.dispose();
    },
  );

  testWidgets(
    'CustomerMainScreen prompts phone verification once for unverified customers and skips verified customers',
    (tester) async {
      SharedPreferences.setMockInitialValues({
        'device_permission_location_asked': true,
        'device_permission_notification_asked': true,
      });

      final unverifiedRepo = FakeCustomerAuthStateRepository()
        ..result = CustomerAccountLoadResult(
          identity: identity,
          userProfile: activeProfile(isPhoneVerified: false),
        );
      final unverifiedController = CustomerAuthenticationController(
        repository: unverifiedRepo,
      )..start();
      unverifiedRepo.emitAuth(identity);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(
        unverifiedController.state.gate.kind,
        AuthenticationGateKind.customerPhoneVerificationRequired,
      );

      var promptCount = 0;
      await tester.pumpWidget(
        CustomerAuthenticationScope(
          controller: unverifiedController,
          child: MaterialApp(
            home: CustomerMainScreen(
              onPromptPhoneVerification: (_) async {
                promptCount++;
                return false;
              },
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(promptCount, 1);

      // Re-notifying listeners for the same signed-in UID does not prompt again.
      await unverifiedController.refresh(forceTokenRefresh: false);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(promptCount, 1);

      await tester.pumpWidget(const SizedBox());
      unverifiedController.dispose();
      await unverifiedRepo.close();

      final verifiedRepo = FakeCustomerAuthStateRepository()
        ..result = CustomerAccountLoadResult(
          identity: identity,
          userProfile: activeProfile(isPhoneVerified: true),
        );
      final verifiedController = CustomerAuthenticationController(
        repository: verifiedRepo,
      )..start();
      verifiedRepo.emitAuth(identity);
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(
        verifiedController.state.gate.kind,
        AuthenticationGateKind.customerReady,
      );

      var verifiedPromptCount = 0;
      await tester.pumpWidget(
        CustomerAuthenticationScope(
          controller: verifiedController,
          child: MaterialApp(
            home: CustomerMainScreen(
              onPromptPhoneVerification: (_) async {
                verifiedPromptCount++;
                return false;
              },
            ),
          ),
        ),
      );
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(verifiedPromptCount, 0);

      await tester.pumpWidget(const SizedBox());
      verifiedController.dispose();
      await verifiedRepo.close();
    },
  );
}

class PendingSendPhoneGateway implements PhoneVerificationGateway {
  PendingSendPhoneGateway(this.completer);

  final Completer<void> completer;

  @override
  Future<void> requestCode({
    required String phoneNumber,
    int? resendToken,
    required FeastaPhoneCodeSent onCodeSent,
    required FeastaPhoneVerificationCompleted onVerified,
    required FeastaPhoneVerificationFailed onFailure,
    required void Function(String verificationId) onTimeout,
  }) async {
    await completer.future;
    onCodeSent('verification-id', 1);
  }

  @override
  Future<void> confirmCode({
    required String verificationId,
    required String smsCode,
  }) async {}
}

class ScreenPhoneGateway implements PhoneVerificationGateway {
  @override
  Future<void> requestCode({
    required String phoneNumber,
    int? resendToken,
    required FeastaPhoneCodeSent onCodeSent,
    required FeastaPhoneVerificationCompleted onVerified,
    required FeastaPhoneVerificationFailed onFailure,
    required void Function(String verificationId) onTimeout,
  }) async => onCodeSent('verification-id', 1);

  @override
  Future<void> confirmCode({
    required String verificationId,
    required String smsCode,
  }) async {}
}
