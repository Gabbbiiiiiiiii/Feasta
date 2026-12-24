import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:pinput/pinput.dart';

import '../../app/router/customer_auth_navigation.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../authentication/application/customer_auth_scope.dart';
import '../authentication/application/phone_verification_controller.dart';
import '../authentication/data/services/firebase_phone_verification_service.dart';

Future<bool> showCustomerPhoneVerificationModal(
  BuildContext context, {
  PhoneVerificationController? controller,
  Future<void> Function()? onAccountRefresh,
  FutureOr<void> Function()? onVerified,
}) async {
  final rootNavigator = customerRootNavigatorOf(context);
  final animation = BottomSheet.createAnimationController(rootNavigator);
  final localizations = MaterialLocalizations.of(context);
  final busyNotifier = ValueNotifier<bool>(false);
  ModalRoute<dynamic>? activeRoute;
  bool? result;

  try {
    result = await rootNavigator.push<bool>(
      ModalBottomSheetRoute<bool>(
        capturedThemes: InheritedTheme.capture(
          from: context,
          to: rootNavigator.context,
        ),
        barrierLabel: localizations.scrimLabel,
        barrierOnTapHint: localizations.scrimOnTapHint(
          localizations.bottomSheetLabel,
        ),
        isScrollControlled: true,
        isDismissible: true,
        enableDrag: false,
        transitionAnimationController: animation,
        useSafeArea: false,
        backgroundColor: Colors.transparent,
        modalBarrierColor: AppColors.overlay,
        sheetAnimationStyle: const AnimationStyle(
          duration: Duration(milliseconds: 320),
          reverseDuration: Duration(milliseconds: 240),
        ),
        builder: (sheetContext) {
        activeRoute = ModalRoute.of(sheetContext);

        return ValueListenableBuilder<bool>(
          valueListenable: busyNotifier,
          builder: (context, busy, child) {
            return PopScope(
              canPop: !busy,
              child: BottomSheet(
                animationController: animation,
                enableDrag: !busy,
                showDragHandle: false,
                backgroundColor: Colors.transparent,
                onClosing: () {
                  if (!busy) {
                    Navigator.of(context).maybePop(false);
                  }
                },
                builder: (context) => Padding(
                  padding: EdgeInsets.only(
                    top: MediaQuery.paddingOf(context).top + 24,
                  ),
                  child: Material(
                    key: const Key('customer-phone-verification-sheet'),
                    color: AppColors.background,
                    elevation: 20,
                    clipBehavior: Clip.antiAlias,
                    shape: const RoundedRectangleBorder(
                      borderRadius: BorderRadius.only(
                        topLeft: Radius.circular(28),
                        topRight: Radius.circular(28),
                      ),
                    ),
                    child: child,
                  ),
                ),
              ),
            );
          },
          child: AnimatedPadding(
            duration: const Duration(milliseconds: 180),
            curve: Curves.easeOutCubic,
            padding: EdgeInsets.only(
              bottom: MediaQuery.viewInsetsOf(sheetContext).bottom,
            ),
            child: SafeArea(
              top: false,
              child: SingleChildScrollView(
                keyboardDismissBehavior:
                    ScrollViewKeyboardDismissBehavior.onDrag,
                physics: const ClampingScrollPhysics(),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    SizedBox(
                      height: 24,
                      child: Center(
                        child: Container(
                          width: 36,
                          height: 4,
                          decoration: BoxDecoration(
                            color: AppColors.border,
                            borderRadius: BorderRadius.circular(2),
                          ),
                        ),
                      ),
                    ),
                    _PhoneVerificationFlow(
                      controller: controller,
                      requiredForBooking: false,
                      isModal: true,
                      onAccountRefresh: onAccountRefresh,
                      onVerified: onVerified,
                      onBusyChanged: (value) {
                        if (busyNotifier.value != value) {
                          busyNotifier.value = value;
                        }
                      },
                      onDismiss: () {
                        if (!busyNotifier.value && sheetContext.mounted) {
                          Navigator.of(sheetContext).pop(false);
                        }
                      },
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    ),
    );
  } finally {
    await activeRoute?.completed;
    busyNotifier.dispose();
    animation.dispose();
  }

  return result == true;
}

class PhoneVerificationScreen extends StatelessWidget {
  const PhoneVerificationScreen({
    this.controller,
    this.requiredForBooking = false,
    this.onAccountRefresh,
    this.onVerified,
    super.key,
  });

  final PhoneVerificationController? controller;
  final bool requiredForBooking;
  final Future<void> Function()? onAccountRefresh;
  final FutureOr<void> Function()? onVerified;

  @override
  Widget build(BuildContext context) {
    return _PhoneVerificationScaffold(
      controller: controller,
      requiredForBooking: requiredForBooking,
      onAccountRefresh: onAccountRefresh,
      onVerified: onVerified,
    );
  }
}

class _PhoneVerificationScaffold extends StatefulWidget {
  const _PhoneVerificationScaffold({
    this.controller,
    required this.requiredForBooking,
    this.onAccountRefresh,
    this.onVerified,
  });

  final PhoneVerificationController? controller;
  final bool requiredForBooking;
  final Future<void> Function()? onAccountRefresh;
  final FutureOr<void> Function()? onVerified;

  @override
  State<_PhoneVerificationScaffold> createState() =>
      _PhoneVerificationScaffoldState();
}

class _PhoneVerificationScaffoldState
    extends State<_PhoneVerificationScaffold> {
  bool _busy = false;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Verify mobile number'),
        leading: IconButton(
          tooltip: widget.requiredForBooking ? 'Return to booking' : 'Close',
          onPressed: _busy ? null : () => Navigator.of(context).pop(false),
          icon: const Icon(Icons.close_rounded),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          child: _PhoneVerificationFlow(
            controller: widget.controller,
            requiredForBooking: widget.requiredForBooking,
            isModal: false,
            onAccountRefresh: widget.onAccountRefresh,
            onVerified: widget.onVerified,
            onBusyChanged: (value) {
              if (_busy != value && mounted) {
                setState(() => _busy = value);
              }
            },
          ),
        ),
      ),
    );
  }
}

class _PhoneVerificationFlow extends StatefulWidget {
  const _PhoneVerificationFlow({
    this.controller,
    required this.requiredForBooking,
    required this.isModal,
    this.onAccountRefresh,
    this.onVerified,
    this.onBusyChanged,
    this.onDismiss,
  });

  final PhoneVerificationController? controller;
  final bool requiredForBooking;
  final bool isModal;
  final Future<void> Function()? onAccountRefresh;
  final FutureOr<void> Function()? onVerified;
  final ValueChanged<bool>? onBusyChanged;
  final VoidCallback? onDismiss;

  @override
  State<_PhoneVerificationFlow> createState() => _PhoneVerificationFlowState();
}

class _PhoneVerificationFlowState extends State<_PhoneVerificationFlow> {
  final _phoneController = TextEditingController();
  final _otpController = TextEditingController();
  late final PhoneVerificationController _controller;
  late final bool _ownsController;
  bool _completionHandled = false;
  String? _previousVerificationId;

  @override
  void initState() {
    super.initState();
    _ownsController = widget.controller == null;
    _controller =
        widget.controller ??
        PhoneVerificationController(
          gateway: FirebasePhoneVerificationService(),
        );
    _previousVerificationId = _controller.state.verificationId;
    _controller.addListener(_stateChanged);
  }

  void _stateChanged() {
    if (!mounted) return;

    final state = _controller.state;
    widget.onBusyChanged?.call(state.isSending || state.isConfirming);

    final currentVerificationId = state.verificationId;

    if (_previousVerificationId != null &&
        currentVerificationId == null &&
        _otpController.text.isNotEmpty) {
      _otpController.clear();
    }

    _previousVerificationId = currentVerificationId;
    setState(() {});

    if (state.isVerified && !_completionHandled) {
      _completionHandled = true;
      unawaited(_completeVerification());
    }
  }

  Future<void> _completeVerification() async {
    if (widget.onAccountRefresh != null) {
      await widget.onAccountRefresh!();
    } else {
      await CustomerAuthenticationScope.maybeOf(
        context,
      )?.refresh(forceTokenRefresh: true);
    }

    if (widget.onVerified != null) {
      await widget.onVerified!();
    }

    if (!mounted) return;
    Navigator.of(context).pop(true);
  }

  @override
  void dispose() {
    _controller.removeListener(_stateChanged);
    if (_ownsController) _controller.dispose();
    _phoneController.dispose();
    _otpController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = _controller.state;
    final showCodeEntry = state.codeRequested;
    final hasUsableCode = state.verificationId != null;
    final busy = state.isSending || state.isConfirming;

    final pinTheme = PinTheme(
      width: 48,
      height: 56,
      textStyle: AppTypography.title,
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
    );

    final subtitle = widget.requiredForBooking
        ? 'A verified phone number is required to submit a booking. You can return without submitting.'
        : widget.isModal
        ? 'Add a verified Philippine mobile number for booking updates and account security. You can browse now, and verification is required before booking.'
        : 'Verify your phone when you are ready. Browsing remains available without it.';

    return FeastaContentContainer(
      maxWidth: 600,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (widget.isModal) ...[
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'ACCOUNT SETUP',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.primary,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 1.2,
                  ),
                ),
                IconButton(
                  key: const Key('phone-verification-close'),
                  tooltip: 'Close',
                  onPressed: busy ? null : widget.onDismiss,
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.xs),
          ],
          const Icon(
            Icons.phone_android_rounded,
            size: 64,
            color: AppColors.primary,
            semanticLabel: 'Phone verification',
          ),
          const SizedBox(height: AppSpacing.lg),
          Text(
            showCodeEntry
                ? 'Enter your verification code'
                : widget.isModal
                ? 'Verify your mobile number'
                : 'Confirm your mobile number',
            style: AppTypography.headline,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppSpacing.sm),
          Text(
            subtitle,
            style: AppTypography.body.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: AppSpacing.xl),
          if (!showCodeEntry)
            FeastaTextField(
              label: 'Philippine mobile number',
              controller: _phoneController,
              helperText: 'Use +639XXXXXXXXX, 09XXXXXXXXX, or 9XXXXXXXXX.',
              errorText: state.phoneError,
              isRequired: true,
              enabled: !busy,
              keyboardType: TextInputType.phone,
              textInputAction: TextInputAction.done,
              autofillHints: const [AutofillHints.telephoneNumber],
              inputFormatters: [
                FilteringTextInputFormatter.allow(RegExp(r'[0-9+() -]')),
                LengthLimitingTextInputFormatter(20),
              ],
              onSubmitted: (_) => _controller.sendCode(_phoneController.text),
            )
          else ...[
            Semantics(
              label: 'Six digit verification code',
              textField: true,
              child: Pinput(
                key: const Key('phone-otp-field'),
                controller: _otpController,
                length: 6,
                enabled: !busy,
                keyboardType: TextInputType.number,
                defaultPinTheme: pinTheme,
                focusedPinTheme: pinTheme.copyDecorationWith(
                  border: Border.all(color: AppColors.focus, width: 2),
                ),
                errorPinTheme: pinTheme.copyDecorationWith(
                  border: Border.all(color: AppColors.error, width: 2),
                ),
                onCompleted: (_) => _confirm(),
              ),
            ),
            if (state.codeError != null) ...[
              const SizedBox(height: AppSpacing.sm),
              Semantics(
                liveRegion: true,
                child: Text(state.codeError!, style: AppTypography.error),
              ),
            ],
          ],
          if (state.notice != null) ...[
            const SizedBox(height: AppSpacing.md),
            Semantics(
              liveRegion: true,
              child: Text(state.notice!, style: AppTypography.helper),
            ),
          ],
          if (state.error != null) ...[
            const SizedBox(height: AppSpacing.md),
            Semantics(
              liveRegion: true,
              child: Text(
                state.error!,
                key: const Key('phone-verification-error'),
                style: AppTypography.error,
              ),
            ),
          ],
          const SizedBox(height: AppSpacing.xl),
          FeastaPrimaryButton(
            key: const Key('phone-verification-primary'),
            label: showCodeEntry ? 'Verify code' : 'Send verification code',
            loadingLabel: showCodeEntry ? 'Verifying code' : 'Sending code',
            isLoading: busy,
            onPressed: busy
                ? null
                : showCodeEntry
                ? (hasUsableCode ? _confirm : null)
                : () => _controller.sendCode(_phoneController.text),
          ),
          if (showCodeEntry) ...[
            const SizedBox(height: AppSpacing.sm),
            FeastaSecondaryButton(
              key: const Key('resend-phone-code'),
              label: state.cooldownSeconds > 0
                  ? 'Resend available in ${state.cooldownSeconds}s'
                  : 'Resend code',
              onPressed: busy || state.cooldownSeconds > 0
                  ? null
                  : () {
                      _otpController.clear();
                      _controller.sendCode(
                        state.normalizedPhone ?? _phoneController.text,
                        resend: true,
                      );
                    },
            ),
            const SizedBox(height: AppSpacing.xs),
            TextButton(
              key: const Key('phone-verification-change-number'),
              onPressed: busy
                  ? null
                  : () {
                      _otpController.clear();
                      _controller.resetToPhoneEntry();
                    },
              child: const Text('Use another number'),
            ),
          ],
          if (widget.isModal) ...[
            const SizedBox(height: AppSpacing.xs),
            TextButton(
              key: const Key('phone-verification-later'),
              onPressed: busy ? null : widget.onDismiss,
              child: const Text('Verify later'),
            ),
          ],
        ],
      ),
    );
  }

  Future<void> _confirm() async {
    await _controller.confirmCode(_otpController.text);
  }
}
