import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_durations.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import 'customer_booking_standing_client.dart';

/// Supplies an optional standing loader to a subtree (useful for offline tests).
class CustomerBookingStandingScope extends InheritedWidget {
  const CustomerBookingStandingScope({
    required this.loader,
    required super.child,
    super.key,
  });

  final CustomerBookingStandingLoader? loader;

  static CustomerBookingStandingScope? maybeOf(BuildContext context) => context
      .dependOnInheritedWidgetOfExactType<CustomerBookingStandingScope>();

  @override
  bool updateShouldNotify(CustomerBookingStandingScope oldWidget) =>
      loader != oldWidget.loader;
}

/// Displays the customer's server-authoritative 3-strike booking standing.
/// Mirrors apps/web/src/components/customer/bookings/customer-booking-standing.tsx.
class CustomerBookingStandingBanner extends StatefulWidget {
  const CustomerBookingStandingBanner({
    this.loader,
    this.pollInterval = const Duration(seconds: 60),
    this.refreshListenable,
    this.margin = EdgeInsets.zero,
    super.key,
  });

  final CustomerBookingStandingLoader? loader;
  final Duration pollInterval;
  final Listenable? refreshListenable;
  final EdgeInsetsGeometry margin;

  @override
  State<CustomerBookingStandingBanner> createState() =>
      _CustomerBookingStandingBannerState();
}

class _CustomerBookingStandingBannerState
    extends State<CustomerBookingStandingBanner>
    with WidgetsBindingObserver {
  static const _maxTimerDuration = Duration(milliseconds: 2147483647);

  CustomerBookingStanding? _standing;
  bool _loading = true;
  bool _unavailable = false;
  bool _inFlight = false;
  bool _enabled = false;
  bool _firstWarningExpanded = false;
  int _generation = 0;

  CustomerBookingStandingLoader? _resolvedLoader;
  Timer? _pollTimer;
  Timer? _expiryTimer;
  StreamSubscription<User?>? _authSubscription;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    widget.refreshListenable?.addListener(_onExternalRefresh);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _configure();
  }

  @override
  void didUpdateWidget(covariant CustomerBookingStandingBanner oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.refreshListenable != widget.refreshListenable) {
      oldWidget.refreshListenable?.removeListener(_onExternalRefresh);
      widget.refreshListenable?.addListener(_onExternalRefresh);
    }
    if (oldWidget.loader != widget.loader ||
        oldWidget.pollInterval != widget.pollInterval) {
      _configure(forceRestart: true);
    }
  }

  void _configure({bool forceRestart = false}) {
    final scope = CustomerBookingStandingScope.maybeOf(context);
    final explicitLoader = widget.loader ?? scope?.loader;
    final hasExplicitLoader = explicitLoader != null;
    final hasSignedInFirebase =
        !hasExplicitLoader &&
        scope == null &&
        Firebase.apps.isNotEmpty &&
        FirebaseAuth.instance.currentUser != null;

    // Subscribe to auth state changes when using live Firebase so sign-in/out
    // dynamically enables/disables the standing banner.
    if (!hasExplicitLoader &&
        scope == null &&
        Firebase.apps.isNotEmpty &&
        _authSubscription == null) {
      _authSubscription = FirebaseAuth.instance.authStateChanges().listen((_) {
        if (mounted) {
          _configure(forceRestart: true);
        }
      });
    }

    final shouldEnable = hasExplicitLoader || hasSignedInFirebase;
    final nextLoader = explicitLoader ?? loadCustomerBookingStanding;

    if (!forceRestart &&
        shouldEnable == _enabled &&
        nextLoader == _resolvedLoader) {
      return;
    }

    _generation++;
    _pollTimer?.cancel();
    _pollTimer = null;
    _expiryTimer?.cancel();
    _expiryTimer = null;
    _inFlight = false;
    _enabled = shouldEnable;
    _resolvedLoader = nextLoader;

    if (!shouldEnable) {
      _standing = null;
      _loading = false;
      _unavailable = false;
      _firstWarningExpanded = false;
      return;
    }

    _standing = null;
    _loading = true;
    _unavailable = false;
    _firstWarningExpanded = false;
    _pollTimer = Timer.periodic(widget.pollInterval, (_) {
      unawaited(_refresh());
    });
    unawaited(_refresh());
  }

  void _onExternalRefresh() {
    if (!mounted || !_enabled) return;
    unawaited(_refresh());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted && _enabled) {
      unawaited(_refresh());
    }
  }

  Future<void> _refresh({bool showLoading = false}) async {
    if (!_enabled || _inFlight || !mounted) return;
    final loader = _resolvedLoader;
    if (loader == null) return;

    final generation = _generation;
    _inFlight = true;
    if (showLoading && mounted) {
      setState(() {
        _loading = true;
      });
    }

    final elapsed = Stopwatch()..start();
    try {
      final data = await loader();
      elapsed.stop();
      if (!mounted || generation != _generation) return;

      _expiryTimer?.cancel();
      _expiryTimer = null;

      final remaining = data.restrictionExpiresAt == null
          ? null
          : data.restrictionExpiresAt!.difference(data.serverTime) -
                elapsed.elapsed;

      // Never keep displaying an elapsed restriction or infer clear standing from it.
      if (data.status == CustomerBookingStandingStatus.restricted &&
          remaining != null &&
          remaining <= Duration.zero) {
        setState(() {
          _standing = null;
          _unavailable = true;
          _loading = false;
        });
        return;
      }

      setState(() {
        if (data.status != CustomerBookingStandingStatus.warning) {
          _firstWarningExpanded = false;
        }
        _standing = data;
        _unavailable = false;
        _loading = false;
      });

      if (data.status == CustomerBookingStandingStatus.restricted &&
          remaining != null) {
        final delay = remaining > _maxTimerDuration
            ? _maxTimerDuration
            : remaining;
        _expiryTimer = Timer(delay, () {
          if (!mounted || generation != _generation) return;
          setState(() {
            _standing = null;
            _loading = true;
          });
          unawaited(_refresh());
        });
      }
    } catch (_) {
      elapsed.stop();
      if (!mounted || generation != _generation) return;
      setState(() {
        _standing = null;
        _unavailable = true;
        _loading = false;
      });
    } finally {
      if (generation == _generation) {
        _inFlight = false;
        if (mounted && _loading) {
          setState(() {
            _loading = false;
          });
        }
      }
    }
  }

  @override
  void dispose() {
    _generation++;
    WidgetsBinding.instance.removeObserver(this);
    widget.refreshListenable?.removeListener(_onExternalRefresh);
    _pollTimer?.cancel();
    _expiryTimer?.cancel();
    unawaited(_authSubscription?.cancel());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!_enabled) {
      return const SizedBox.shrink();
    }

    if (_loading) {
      return Padding(
        padding: widget.margin,
        child: Semantics(
          liveRegion: true,
          child: Text(
            'Checking booking standing...',
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),
      );
    }

    final standing = _standing;
    if (_unavailable || standing == null) {
      return Padding(
        padding: widget.margin,
        child: Semantics(
          liveRegion: true,
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(AppRadius.large),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Booking standing is unavailable. It will be checked when you submit a new booking.',
                  style: AppTypography.bodySmall.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                OutlinedButton(
                  onPressed: () {
                    unawaited(_refresh(showLoading: true));
                  },
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(0, 40),
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(AppRadius.pill),
                    ),
                  ),
                  child: const Text('Retry standing check'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    if (standing.status == CustomerBookingStandingStatus.clear) {
      return const SizedBox.shrink();
    }

    final restricted =
        standing.status == CustomerBookingStandingStatus.restricted;
    final finalWarning =
        standing.status == CustomerBookingStandingStatus.finalWarning;
    final isFirstWarning =
        standing.status == CustomerBookingStandingStatus.warning;

    final accent = restricted ? AppColors.error : AppColors.warning;
    final background = restricted
        ? AppColors.errorSubtle
        : AppColors.warningSubtle;
    final borderColor = restricted
        ? AppColors.error.withValues(alpha: 0.28)
        : AppColors.warningBorder.withValues(alpha: 0.45);
    final heading = restricted
        ? 'New bookings temporarily restricted'
        : finalWarning
        ? 'Final booking warning'
        : 'First booking warning';

    if (isFirstWarning) {
      final duration = MediaQuery.of(context).disableAnimations
          ? AppDurations.reduced
          : AppDurations.fast;

      return Padding(
        padding: widget.margin,
        child: Semantics(
          container: true,
          liveRegion: true,
          label: 'Your booking standing: $heading',
          child: Material(
            color: background,
            clipBehavior: Clip.antiAlias,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(AppRadius.large),
              side: BorderSide(color: borderColor),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Semantics(
                  button: true,
                  expanded: _firstWarningExpanded,
                  hint: _firstWarningExpanded
                      ? 'Collapse warning details'
                      : 'Expand warning details',
                  child: InkWell(
                    key: const ValueKey('first-booking-warning-toggle'),
                    onTap: () {
                      setState(() {
                        _firstWarningExpanded = !_firstWarningExpanded;
                      });
                    },
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 48),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.md,
                          vertical: AppSpacing.sm,
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            Icon(
                              Icons.gpp_maybe_outlined,
                              size: 20,
                              color: accent,
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    heading,
                                    style: AppTypography.label.copyWith(
                                      fontSize: 14.5,
                                      color: AppColors.mainText,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                  if (!_firstWarningExpanded) ...[
                                    const SizedBox(height: 2),
                                    Text(
                                      '${standing.activeCount} of 3 active strikes · Tap for details',
                                      style: AppTypography.caption.copyWith(
                                        color: accent,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            ExcludeSemantics(
                              child: AnimatedRotation(
                                turns: _firstWarningExpanded ? 0.5 : 0.0,
                                duration: duration,
                                curve: AppDurations.standardCurve,
                                child: Icon(
                                  Icons.keyboard_arrow_down_rounded,
                                  size: 22,
                                  color: accent,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
                AnimatedSize(
                  duration: duration,
                  curve: AppDurations.standardCurve,
                  alignment: Alignment.topCenter,
                  child: _firstWarningExpanded
                      ? Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Divider(height: 1, color: borderColor),
                            Padding(
                              padding: const EdgeInsets.fromLTRB(
                                AppSpacing.md,
                                AppSpacing.sm,
                                AppSpacing.md,
                                AppSpacing.md,
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'You have ${standing.activeCount} of 3 active strikes in the rolling 30-day period. '
                                    'Three qualifying strikes trigger a seven-day restriction on new bookings.',
                                    style: AppTypography.bodySmall.copyWith(
                                      color: AppColors.mainText,
                                      height: 1.4,
                                    ),
                                  ),
                                  const SizedBox(height: AppSpacing.xs),
                                  Text(
                                    'Pay within the payment window shown on your booking, or use a permitted cancellation to avoid an unpaid booking strike.',
                                    style: AppTypography.bodySmall.copyWith(
                                      color: AppColors.mainText,
                                      height: 1.4,
                                    ),
                                  ),
                                  const SizedBox(height: AppSpacing.xs),
                                  Text(
                                    'Existing bookings, permitted payments, messages, and support remain available.',
                                    style: AppTypography.caption.copyWith(
                                      color: AppColors.secondaryTextAccessible,
                                      height: 1.4,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        )
                      : const SizedBox.shrink(),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return Padding(
      padding: widget.margin,
      child: Semantics(
        container: true,
        liveRegion: true,
        label: 'Your booking standing: $heading',
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppSpacing.md),
          decoration: BoxDecoration(
            color: background,
            borderRadius: BorderRadius.circular(AppRadius.large),
            border: Border.all(color: borderColor),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 2),
                child: Icon(
                  Icons.gpp_maybe_outlined,
                  size: 20,
                  color: accent,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      heading,
                      style: AppTypography.label.copyWith(
                        fontSize: 14.5,
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    if (restricted) ...[
                      Text(
                        'Three qualifying unpaid booking strikes triggered a seven-day restriction on new bookings.',
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.mainText,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        standing.restrictionExpiresAt != null
                            ? 'Restriction ends ${formatManilaStandingExpiry(standing.restrictionExpiresAt!)}.'
                            : 'The restriction end time is unavailable. Contact support for help.',
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.mainText,
                          fontWeight: FontWeight.w700,
                          height: 1.4,
                        ),
                      ),
                    ] else ...[
                      Text(
                        'You have ${standing.activeCount} of 3 active strikes in the rolling 30-day period. '
                        '${finalWarning ? 'One more qualifying strike triggers a seven-day restriction on new bookings.' : 'Three qualifying strikes trigger a seven-day restriction on new bookings.'}',
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.mainText,
                          height: 1.4,
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      Text(
                        'Pay within the payment window shown on your booking, or use a permitted cancellation to avoid an unpaid booking strike.',
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.mainText,
                          height: 1.4,
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'Existing bookings, permitted payments, messages, and support remain available.',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
