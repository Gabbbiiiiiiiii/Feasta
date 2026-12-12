import 'dart:async';

import '../features/customer/event_list/event_list_scope.dart';
import 'package:flutter/material.dart';
import '../core/security/customer_session_coordinator.dart';
import '../core/services/customer_push_notification_service.dart';

import '../core/theme/app_theme.dart';
import '../features/authentication/application/customer_auth_controller.dart';
import '../features/authentication/application/customer_auth_scope.dart';
import '../features/authentication/data/repositories/customer_auth_state_repository.dart';
import '../features/authentication/presentation/authentication_gate.dart';
import '../features/onboarding/onboarding_gate.dart';
import '../features/splash/opening_animation.dart';
import 'router/customer_route_guard.dart';
import 'startup_shell.dart';
import '../features/authentication/domain/auth_account_state.dart';

class FeastaApp extends StatefulWidget {
  const FeastaApp({
    this.authenticationController,
    this.initialLocation = '/browse',
    this.startupPresentation,
    super.key,
  });

  final CustomerAuthenticationController? authenticationController;
  final String initialLocation;
  final StartupPresentation? startupPresentation;

  @override
  State<FeastaApp> createState() => _FeastaAppState();
}

class _FeastaAppState extends State<FeastaApp> with WidgetsBindingObserver {
  final GlobalKey<NavigatorState> _eventListNavigatorKey =
      GlobalKey<NavigatorState>();
  late final CustomerAuthenticationController _controller;
  late final bool _ownsController;
  bool _onboardingLoaded = false;
  bool _needsOnboarding = false;
  String? _lastPushSyncedUid;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);

    _ownsController = widget.authenticationController == null;

    _controller =
        widget.authenticationController ??
        CustomerAuthenticationController(
          repository: FirebaseCustomerAuthStateRepository(),
          sessions: CustomerSessionCoordinator.shared,
          onBeforeSignOut:
              CustomerPushNotificationService.shared.unregisterBeforeSignOut,
          initialLocation: widget.initialLocation,
        );

    if (_ownsController) {
      CustomerPushNotificationService.shared.attachNavigation(
        navigatorKey: _eventListNavigatorKey,
      );
    }

    _controller.start();
    _controller.addListener(_handleControllerChanged);
    _reportStartup();
  }

  void _handleControllerChanged() {
    _reportStartup();
    _syncPushRegistration();
  }

  void _syncPushRegistration() {
    if (!_ownsController) return;
    final gateKind = _controller.state.gate.kind;
    final isAuthenticatedCustomer =
        gateKind == AuthenticationGateKind.customerReady ||
        gateKind == AuthenticationGateKind.customerPhoneVerificationRequired;
    final uid = _controller.currentIdentity?.uid;

    if (!isAuthenticatedCustomer || uid == null || uid.isEmpty) {
      _lastPushSyncedUid = null;
      return;
    }

    if (_lastPushSyncedUid == uid) {
      return;
    }

    _lastPushSyncedUid = uid;
    unawaited(CustomerPushNotificationService.shared.syncForSignedInUser(uid));
  }

  void _reportStartup() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      widget.startupPresentation?.update(
        ready:
            _onboardingLoaded &&
            (_needsOnboarding ||
                _controller.state.failure != null ||
                _controller.state.gate.kind != AuthenticationGateKind.loading ||
                _controller.consentRequired),
        browse: _controller.signOut,
      );
    });
    WidgetsBinding.instance.ensureVisualUpdate();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      // Focus loss (including Android screenshots) is not an auth boundary.
      // Refresh still detects revocation; SDK identity checks remain immediate.
      unawaited(_controller.refresh());
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _controller.removeListener(_handleControllerChanged);
    if (_ownsController) {
      _controller.dispose();
    }

    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return CustomerAuthenticationScope(
      controller: _controller,
      navigatorKey: _eventListNavigatorKey,
      child: EventListScope(
        navigatorKey: _eventListNavigatorKey,
        child: MaterialApp(
          navigatorKey: _eventListNavigatorKey,
          title: 'Feasta',
          debugShowCheckedModeBanner: false,
          theme: AppTheme.light,
          builder: widget.startupPresentation == null
              ? (context, child) => OpeningAnimation(child: child!)
              : null,
          home: OnboardingGate(
            onLoaded: (completed) {
              _onboardingLoaded = true;
              _needsOnboarding = !completed;
              _reportStartup();
            },
            onFirstOnboardingCompleted: () {
              _controller.requestIntendedLocation(CustomerAppLocations.browse);
            },
            // Restoration and onboarding run immediately, but the destination's
            // initial build/layout must not compete with the utensil flight.
            child: Builder(
              builder: (context) => OpeningDestination.shouldPrepare(context)
                  ? AuthenticationGate(controller: _controller)
                  : const SizedBox.shrink(),
            ),
          ),
        ),
      ),
    );
  }
}
