import 'event_list/event_list_add_feedback.dart';
import 'event_list/event_list_controller.dart';
import 'event_list/event_list_scope.dart';
import 'provider_vat_preview.dart';
import 'widgets/package_option_cards.dart' show CustomizationProgress;
import 'event_list/save_review_configuration.dart';
import '../../shared/models/customer_availability.dart';
import 'dart:async';
import 'customization_session.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'booking_attempt_coordinator.dart';
import 'booking_refund_policy_controller.dart';
import 'booking_refund_policy_review_screen.dart';
import '../../shared/models/booking_contract.dart';
import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';

import '../../core/helpers/verification_guard.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_sizes.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/event_customization_data.dart';
import '../../shared/models/feasta_models.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'booking_submitted_screen.dart';
import 'customer_booking_standing_banner.dart';
import 'customer_booking_standing_client.dart';
import 'plan_matching_services_screen.dart';
import 'booking_details_screen.dart';
import 'widgets/booking_preparation_price.dart';
import '../../core/helpers/booking_preparation.dart';
import '../../core/helpers/platform_service_fee.dart';

enum BookingReviewEdit { event, package, returnSaved, returnDiscarded }

class BookingSummaryScreen extends StatefulWidget {
  const BookingSummaryScreen({
    required this.provider,
    required this.eventPackage,
    required this.customization,
    this.preparationOnly = true,
    this.session,
    this.attempts,
    this.availability,
    this.refunds,
    this.repository,
    this.canReturnToBestFit = false,
    super.key,
  });

  final CustomerAvailability? availability;
  final BookingRefundPolicyController? refunds;
  final FeastaRepository? repository;
  final bool preparationOnly;
  final bool canReturnToBestFit;
  final CustomizationSession? session;
  final BookingAttemptCoordinator? attempts;
  final ProviderModel provider;
  final PackageModel eventPackage;
  final EventCustomizationData customization;

  @override
  State<BookingSummaryScreen> createState() => _BookingSummaryScreenState();
}

class _BookingSummaryScreenState extends State<BookingSummaryScreen> {
  late final FeastaRepository repository =
      widget.repository ?? FeastaRepository();
  late final _refunds =
      widget.refunds ??
      BookingRefundPolicyController(
        loader: repository.getBookingRefundPolicyDisclosures,
        resolveProviders: repository.resolveBookingDisclosureProviders,
      );
  late final Future<int> _commissionRateFuture;
  Future<int> _loadCommissionRate() async {
    try {
      return await repository.getActivePlatformCommissionRateBps();
    } catch (_) {
      return defaultPlatformCommissionRateBps;
    }
  }

  BookingSelection get _selection => BookingSelection(
    providerId: widget.provider.id,
    packageId: widget.eventPackage.id,
    customization: snapshotCustomization(widget.customization),
  );
  bool _checkingSavedAttempt = true;
  bool _reconciliationRequired = false;
  bool _canAbandonUnresolved = false;
  bool _storageVerificationFailed = false;
  bool _attemptResolved = false;
  String? _requestReference;
  BookingAttempt? _confirmedRecovery;
  Future<void> _restoreSavedAttempt() async {
    try {
      final attempt = await _attemptCoordinator.restore();
      if (!mounted || !_authorized) return;
      if (attempt != null && !attempt.safeToSupersede) {
        final alreadyConfirmed = attempt.result != null;
        setState(() {
          _requestReference = attempt.clientRequestId;
          _reconciliationRequired = true;
          _storageVerificationFailed = false;
          _canAbandonUnresolved = false;
          _attemptResolved = false;
          _confirmedRecovery = alreadyConfirmed ? attempt : null;
          _attemptMessage = alreadyConfirmed
              ? 'Your previous booking request was already submitted. You can view it or start a new booking request.'
              : 'We couldn’t confirm whether your previous booking request went through. Check its status first so you aren’t booked twice.';
        });
      }
    } catch (error) {
      debugPrint('Cannot restore booking attempt: $error');
      if (mounted && _authorized) {
        setState(() {
          _reconciliationRequired = true;
          _storageVerificationFailed = true;
          _canAbandonUnresolved = false;
          _attemptResolved = false;
          _confirmedRecovery = null;
          _attemptMessage =
              'We couldn’t verify a saved booking request on this device. Check its status before submitting again.';
        });
      }
    } finally {
      if (mounted) setState(() => _checkingSavedAttempt = false);
    }
  }

  bool _reviewingRefunds = false;

  final Set<(String, String)> _reviewedRefundKeys = {};

  void _rememberReviewedAcknowledgments() {
    final policies = _refunds.disclosures?.policies;
    if (_reviewingRefunds &&
        _refunds.status == RefundReviewStatus.ready &&
        policies != null) {
      for (final policy in policies) {
        if (_refunds.acknowledged(policy)) {
          _reviewedRefundKeys.add((
            policy.providerId,
            policy.effectivePolicyKey,
          ));
        }
      }
    }
  }

  bool _reviewRebuildScheduled = false;

  void _reviewChanged() {
    if (!mounted) return;
    _rememberReviewedAcknowledgments();
    if (_reviewRebuildScheduled) return;
    if (SchedulerBinding.instance.schedulerPhase ==
        SchedulerPhase.persistentCallbacks) {
      // Review routes can synchronously invalidate shared controllers while
      // mounting. Keep that state change immediate; rebuild after this frame.
      _reviewRebuildScheduled = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _reviewRebuildScheduled = false;
        if (mounted) setState(() {});
      });
      return;
    }
    setState(() {});
  }

  void _selectReviews() {
    final uid = FirebaseAuth.instance.currentUser?.uid;
    final refundChanged = _refunds.select(_selection, ownerId: uid);

    if (refundChanged) {
      _reviewedRefundKeys.clear();
    }

    if (!widget.preparationOnly && uid != null && _authorized) {
      unawaited(_refunds.load(revalidate: true));
    }
  }

  Future<void> Function() _savedListCleanup() {
    final list = EventListScope.maybeOf(context);
    final session = list?.authentication.session;
    final entries = list?.list?.entries
        .where(
          (entry) =>
              entry.providerId == widget.provider.id &&
              entry.packageId == widget.eventPackage.id,
        )
        .toList();
    return () async {
      if (list == null ||
          session == null ||
          entries == null ||
          entries.isEmpty ||
          session.customerUid != _session?.uid ||
          !_canRecover) {
        return;
      }
      final outcome = await list.removeSubmitted(
        entries,
        session: session,
        isCurrent: () => _canRecover,
      );
      if (outcome == EventListResult.persistenceError && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Booking recorded, but the Event List could not be updated. Do not submit again.',
            ),
          ),
        );
      }
    };
  }

  Future<void> _checkPreviousRequest() async {
    if (!_canRecover || isSubmitting || _savingAttempt) return;
    final cleanup = _savedListCleanup();
    setState(() {
      isSubmitting = true;
      _confirmedRecovery = null;
      _canAbandonUnresolved = false;
      _storageVerificationFailed = false;
    });
    try {
      final attempt = await _attemptCoordinator.restore();
      if (!_canRecover || attempt == null) return;
      _requestReference = attempt.clientRequestId;
      final reconciled = await _attemptCoordinator.reconcile(
        attempt.clientRequestId,
        repository.reconcileBookingSubmission,
      );
      if (!_canRecover) return;
      final rejected =
          reconciled.status == BookingAttemptStatus.rejectedBeforeCreation;
      final confirmedExisting =
          reconciled.status == BookingAttemptStatus.confirmedExisting &&
          reconciled.result != null;
      if (rejected) {
        _refunds.select(_selection, ownerId: null);
        _reviewedRefundKeys.clear();
        _selectReviews();
      }
      setState(() {
        _reconciliationRequired = !rejected;
        _confirmedRecovery = confirmedExisting ? reconciled : null;
        _canAbandonUnresolved = !rejected && !confirmedExisting;
        _attemptResolved = rejected;
        if (rejected) {
          _requestReference = null;
        }
        _attemptMessage = rejected
            ? 'Your previous request did not go through. Review and acknowledge the current refund policy to submit a new request.'
            : confirmedExisting
            ? 'Your previous booking request was already received. You can view it below or start a new booking request.'
            : 'We didn’t find a completed booking for your previous request. Check again, or start a new request if you never received confirmation.';
      });
      if (confirmedExisting && _canRecover && mounted) {
        if (attempt.selectionIdentity == bookingSelectionIdentity(_selection)) {
          await cleanup();
          if (!mounted || !_canRecover) return;
        }
        if (!mounted) return;
        await _openBookingDetails(reconciled.result!.bookingId);
      }
    } catch (error, stack) {
      debugPrint('Booking recovery check failed: $error\n$stack');
      if (mounted) {
        setState(() {
          _canAbandonUnresolved = false;
          _attemptResolved = false;
          _attemptMessage =
              'We couldn’t verify your previous request right now. Check your connection and try again.';
        });
      }
    } finally {
      if (mounted) setState(() => isSubmitting = false);
    }
  }

  Future<void> _openBookingDetails(String bookingId) async {
    if (!mounted || !_canRecover) return;
    await Navigator.of(context).push<void>(
      CustomizationSessionRoute<void>(
        session: _session,
        builder: (_) => BookingDetailsScreen(bookingId: bookingId),
      ),
    );
  }

  Future<void> _abandonUnresolvedAttempt() async {
    if (!_canRecover || isSubmitting || _savingAttempt || !_canAbandonUnresolved) {
      return;
    }
    final cleanup = _savedListCleanup();
    setState(() => isSubmitting = true);
    try {
      final attempt = await _attemptCoordinator.restore();
      if (!_canRecover || attempt == null || attempt.safeToSupersede) return;
      final outcome = await _attemptCoordinator.abandonUnresolved(
        attempt.clientRequestId,
        repository.abandonUnresolvedBookingSubmission,
      );
      if (!_canRecover) return;
      if (outcome.status == BookingAttemptStatus.confirmedExisting &&
          outcome.result != null) {
        setState(() {
          _confirmedRecovery = outcome;
          _reconciliationRequired = true;
          _canAbandonUnresolved = false;
          _attemptResolved = false;
          _attemptMessage =
              'Your previous booking request was already received. You can view it below or start a new booking request.';
        });
        if (attempt.selectionIdentity == bookingSelectionIdentity(_selection)) {
          await cleanup();
          if (!mounted || !_canRecover) return;
        }
        await _openBookingDetails(outcome.result!.bookingId);
        return;
      }
      if (outcome.status == BookingAttemptStatus.rejectedBeforeCreation) {
        _refunds.select(_selection, ownerId: null);
        _reviewedRefundKeys.clear();
        _selectReviews();
        setState(() {
          _confirmedRecovery = null;
          _reconciliationRequired = false;
          _canAbandonUnresolved = false;
          _storageVerificationFailed = false;
          _attemptResolved = true;
          _requestReference = null;
          _attemptMessage =
              'Previous unfinished request was closed. Review and acknowledge the current refund policy to submit a new request.';
        });
        return;
      }
      setState(() {
        _canAbandonUnresolved = false;
        _reconciliationRequired = true;
        _attemptResolved = false;
        _attemptMessage =
            'This previous request couldn’t be cleared automatically. Check again or share the reference below with FEASTA support.';
      });
    } catch (error, stack) {
      debugPrint('Cannot abandon unresolved booking attempt: $error\n$stack');
      if (mounted) {
        setState(() {
          _canAbandonUnresolved = false;
          _reconciliationRequired = true;
          _attemptResolved = false;
          _attemptMessage =
              'We couldn’t close the previous request right now. Check again or share the reference below with FEASTA support.';
        });
      }
    } finally {
      if (mounted) setState(() => isSubmitting = false);
    }
  }

  Future<void> _startNewBookingRequest() async {
    final confirmed = _confirmedRecovery;
    final uid = FirebaseAuth.instance.currentUser?.uid;
    final canCloseConfirmed =
        confirmed != null &&
        confirmed.uid == uid &&
        confirmed.result != null &&
        (confirmed.status == BookingAttemptStatus.confirmedExisting ||
            confirmed.status == BookingAttemptStatus.confirmedCreated);
    if (!_canRecover || isSubmitting || _savingAttempt || !canCloseConfirmed) {
      return;
    }
    setState(() => isSubmitting = true);
    try {
      final accepted = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Start a new booking request?'),
          content: const Text(
            'Your existing booking will remain in booking history. A new request '
            'will be created separately. Review and acknowledge the current '
            'refund policies again.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Start new request'),
            ),
          ],
        ),
      );
      if (accepted != true ||
          !_canRecover ||
          !identical(_confirmedRecovery, confirmed) ||
          FirebaseAuth.instance.currentUser?.uid != uid) {
        return;
      }
      final current = await _attemptCoordinator.restore();
      if (!_canRecover ||
          FirebaseAuth.instance.currentUser?.uid != uid ||
          !identical(_confirmedRecovery, confirmed) ||
          current?.clientRequestId != confirmed.clientRequestId ||
          current?.result == null ||
          (current?.status != BookingAttemptStatus.confirmedExisting &&
              current?.status != BookingAttemptStatus.confirmedCreated)) {
        return;
      }
      await _attemptCoordinator.close(confirmed.clientRequestId);
      if (!_canRecover || FirebaseAuth.instance.currentUser?.uid != uid) return;
      _refunds.select(_selection, ownerId: null);
      _reviewedRefundKeys.clear();
      _selectReviews();
      setState(() {
        _confirmedRecovery = null;
        _reconciliationRequired = false;
        _canAbandonUnresolved = false;
        _storageVerificationFailed = false;
        _attemptResolved = true;
        _requestReference = null;
        _attemptMessage =
            'Ready for a new booking request. Review and acknowledge the current refund policy below.';
      });
    } catch (error, stack) {
      debugPrint('Cannot complete booking recovery: $error\n$stack');
      if (mounted) {
        setState(() {
          _confirmedRecovery = null;
          _reconciliationRequired = true;
          _attemptResolved = false;
          _attemptMessage =
              'We couldn’t finish clearing the previous request. Check its status again before starting a new request.';
        });
      }
    } finally {
      if (mounted) setState(() => isSubmitting = false);
    }
  }

  Future<void> _toggleRefundPolicy() async {
    if (!_canAct || isSubmitting || _savingAttempt) return;

    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid == null || !_authorized) return;

    try {
      if (_refunds.status != RefundReviewStatus.ready) {
        await _refunds.load(revalidate: true);
      }

      if (!_canAct ||
          isSubmitting ||
          _savingAttempt ||
          FirebaseAuth.instance.currentUser?.uid != uid) {
        return;
      }

      if (_refunds.status != RefundReviewStatus.ready ||
          !_refunds.matchesSelection(_selection, uid)) {
        _showDisclosureLoadError('Refund Policy');
        return;
      }

      final policies = _refunds.disclosures?.policies;

      if (policies == null || policies.isEmpty) {
        _showDisclosureLoadError('Refund Policy');
        return;
      }

      if (policies.length != 1) {
        _openRefundPolicy();
        return;
      }

      final policy = policies.single;

      _refunds.acknowledge(
        policy.providerId,
        policy.effectivePolicyKey,
        !_refunds.acknowledged(policy),
      );
    } catch (_) {
      if (_canAct) {
        _showDisclosureLoadError('Refund Policy');
      }
    }
  }

  void _showDisclosureLoadError(String title) {
    if (!_canAct) return;

    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          'Cannot load the current $title. Check your connection and try again.',
        ),
      ),
    );
  }

  Widget _acknowledgmentChecklist() =>
      _disclosureRow('Refund Policy', _refunds.allAcknowledged);

  Widget _disclosureRow(String title, bool acknowledged) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      IconButton(
        tooltip: acknowledged ? 'Uncheck $title' : 'Acknowledge $title',
        onPressed: isSubmitting ? null : _toggleRefundPolicy,
        icon: Icon(
          acknowledged
              ? Icons.check_box_outlined
              : Icons.check_box_outline_blank,
          size: 20,
        ),
        constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
        padding: EdgeInsets.zero,
      ),
      const SizedBox(width: 8),
      Expanded(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
            Text(
              acknowledged ? 'Acknowledged' : 'Review required',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
        ),
      ),
      const SizedBox(width: 8),
      TextButton(
        style: TextButton.styleFrom(
          minimumSize: const Size(48, 48),
          padding: const EdgeInsets.symmetric(horizontal: 8),
        ),
        onPressed: isSubmitting ? null : _openRefundPolicy,
        child: Text('Review', semanticsLabel: 'Review $title'),
      ),
    ],
  );

  Widget _requestNotice() {
    final hasConfirmed =
        _confirmedRecovery != null &&
        _confirmedRecovery!.result != null &&
        _confirmedRecovery!.uid == FirebaseAuth.instance.currentUser?.uid &&
        _authorized;
    final isResolved =
        !_reconciliationRequired && !hasConfirmed && _attemptResolved;
    final isDismissible = !_reconciliationRequired && !hasConfirmed;
    final isError = _storageVerificationFailed && _reconciliationRequired;

    final Color bgColor;
    final Color borderColor;
    final Color iconBg;
    final Color iconColor;
    final IconData icon;
    final String heading;

    if (isResolved) {
      bgColor = AppColors.primarySubtle;
      borderColor = AppColors.primary.withValues(alpha: 0.22);
      iconBg = AppColors.surface;
      iconColor = AppColors.primaryStrong;
      icon = Icons.check_circle_outline_rounded;
      heading = 'Ready for a new request';
    } else if (hasConfirmed) {
      bgColor = AppColors.primarySubtle;
      borderColor = AppColors.primary.withValues(alpha: 0.22);
      iconBg = AppColors.surface;
      iconColor = AppColors.primaryStrong;
      icon = Icons.task_alt_rounded;
      heading = 'Previous booking already sent';
    } else if (isError) {
      bgColor = AppColors.errorSubtle;
      borderColor = AppColors.error.withValues(alpha: 0.28);
      iconBg = AppColors.surface;
      iconColor = AppColors.error;
      icon = Icons.error_outline_rounded;
      heading = 'Unable to verify previous request';
    } else if (_reconciliationRequired) {
      bgColor = AppColors.warningSubtle;
      borderColor = AppColors.warningBorder.withValues(alpha: 0.45);
      iconBg = AppColors.surface;
      iconColor = AppColors.warning;
      icon = Icons.history_rounded;
      heading = 'Previous request needs a quick check';
    } else {
      bgColor = AppColors.warningSubtle;
      borderColor = AppColors.warningBorder.withValues(alpha: 0.45);
      iconBg = AppColors.surface;
      iconColor = AppColors.warning;
      icon = Icons.info_outline_rounded;
      heading = 'Action needed before submitting';
    }

    final displayMessage = _requestReference == null
        ? _attemptMessage!
        : _attemptMessage!.replaceAll(
            _requestReference!,
            'your saved request',
          );

    return Padding(
      key: const ValueKey('booking-recovery-notice'),
      padding: const EdgeInsets.only(top: AppSpacing.sm),
      child: Material(
        color: bgColor,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.large),
          side: BorderSide(color: borderColor),
        ),
        clipBehavior: Clip.antiAlias,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 32,
                height: 32,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: iconBg,
                  borderRadius: BorderRadius.circular(AppRadius.small),
                ),
                child: Icon(icon, size: 18, color: iconColor),
              ),
              const SizedBox(width: 10),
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
                    const SizedBox(height: 3),
                    Text(
                      displayMessage,
                      style: AppTypography.bodySmall.copyWith(
                        fontSize: 13.5,
                        color: AppColors.secondaryTextAccessible,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
              if (isDismissible)
                IconButton(
                  tooltip: 'Dismiss notice',
                  onPressed: () => setState(() {
                    _attemptMessage = null;
                    _attemptResolved = false;
                  }),
                  icon: const Icon(Icons.close_rounded, size: 18),
                  visualDensity: VisualDensity.compact,
                  constraints: const BoxConstraints(
                    minWidth: 36,
                    minHeight: 36,
                  ),
                  padding: EdgeInsets.zero,
                ),
            ],
          ),
          if (_reconciliationRequired || hasConfirmed) ...[
            const SizedBox(height: AppSpacing.sm),
            Wrap(
              spacing: AppSpacing.xs,
              runSpacing: AppSpacing.xs,
              children: [
                if (hasConfirmed) ...[
                  FilledButton.icon(
                    onPressed: isSubmitting || _savingAttempt
                        ? null
                        : () => _openBookingDetails(
                            _confirmedRecovery!.result!.bookingId,
                          ),
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: AppColors.primaryForeground,
                      minimumSize: const Size(0, 42),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                    icon: const Icon(Icons.receipt_long_outlined, size: 17),
                    label: const Text('View booking'),
                  ),
                  OutlinedButton(
                    onPressed: isSubmitting || _savingAttempt
                        ? null
                        : _startNewBookingRequest,
                    style: OutlinedButton.styleFrom(
                      backgroundColor: AppColors.surface,
                      minimumSize: const Size(0, 42),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                    child: const Text('Start a new booking request'),
                  ),
                ] else ...[
                  FilledButton.icon(
                    onPressed: isSubmitting || _savingAttempt
                        ? null
                        : _checkPreviousRequest,
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.primary,
                      foregroundColor: AppColors.primaryForeground,
                      minimumSize: const Size(0, 42),
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                      ),
                    ),
                    icon: const Icon(Icons.refresh_rounded, size: 17),
                    label: const Text('Check previous request'),
                  ),
                  if (_canAbandonUnresolved)
                    OutlinedButton(
                      onPressed: isSubmitting || _savingAttempt
                          ? null
                          : _abandonUnresolvedAttempt,
                      style: OutlinedButton.styleFrom(
                        backgroundColor: AppColors.surface,
                        minimumSize: const Size(0, 42),
                        padding: const EdgeInsets.symmetric(horizontal: 14),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(AppRadius.pill),
                        ),
                      ),
                      child: const Text('Start a new request'),
                    ),
                ],
              ],
            ),
          ],
          if (_requestReference != null &&
              _reconciliationRequired &&
              !hasConfirmed)
            Theme(
              data: Theme.of(
                context,
              ).copyWith(dividerColor: Colors.transparent),
              child: ExpansionTile(
                initiallyExpanded: false,
                tilePadding: const EdgeInsets.only(top: 4),
                childrenPadding: const EdgeInsets.only(bottom: 4),
                dense: true,
                title: Text(
                  'Request reference for support',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                children: [
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(AppRadius.small),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: SelectableText(
                      _requestReference!,
                      style: AppTypography.caption.copyWith(
                        fontSize: 11.5,
                        color: AppColors.mainText,
                      ),
                    ),
                  ),
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      icon: const Icon(Icons.copy_outlined, size: 16),
                      label: const Text('Copy reference'),
                      onPressed: () async {
                        await Clipboard.setData(
                          ClipboardData(text: _requestReference!),
                        );
                        if (!mounted) return;
                        ScaffoldMessenger.of(context).showSnackBar(
                          const SnackBar(
                            content: Text('Request reference copied'),
                          ),
                        );
                      },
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

  static final _attempts = BookingAttemptCoordinator(
    store: const SecureBookingAttemptStore(),
    currentUid: () => FirebaseAuth.instance.currentUser?.uid,
  );
  bool _savingAttempt = false;
  String? _attemptMessage;
  final ValueNotifier<int> _standingRefresh = ValueNotifier<int>(0);
  StreamSubscription<User?>? _attemptAuth;
  late final _session = widget.session;
  bool _sessionClosed = false;
  BookingAttemptCoordinator get _attemptCoordinator =>
      widget.attempts ?? _attempts;
  bool get _authorized =>
      _session == null ||
      (!_sessionClosed &&
          _session.authorized &&
          (_session.isGuest
              ? FirebaseAuth.instance.currentUser == null
              : FirebaseAuth.instance.currentUser?.uid == _session.uid));
  bool get _availabilityPermits =>
      widget.availability?.permits(
        FirebaseAuth.instance.currentUser?.uid,
        widget.eventPackage.id,
        widget.provider.id,
        widget.customization,
      ) ==
      true;
  bool get _canAct =>
      mounted &&
      _authorized &&
      (widget.preparationOnly || _session == null || _availabilityPermits) &&
      (ModalRoute.of(context)?.isActive ?? true);
  bool get _canRecover =>
      mounted && _authorized && (ModalRoute.of(context)?.isActive ?? true);

  void _sessionChanged() {
    if (!_sessionClosed && !_authorized) {
      _sessionClosed = true;
      // Reject already queued preparation without changing the M4.4 queue.
      _attemptCoordinator.invalidateSession();
    }
  }

  @override
  void initState() {
    super.initState();
    _commissionRateFuture = _loadCommissionRate();
    _refunds.addListener(_reviewChanged);
    _selectReviews();
    if (!widget.preparationOnly) unawaited(_restoreSavedAttempt());
    _session?.addListener(_sessionChanged);
    _attemptAuth = FirebaseAuth.instance.authStateChanges().listen((_) {
      _confirmedRecovery = null;
      _selectReviews();
      if (_session != null) {
        _sessionChanged();
        return;
      }
      _attemptCoordinator.invalidateSession();
      if (mounted) setState(() => _attemptMessage = null);
    });
  }

  @override
  void dispose() {
    _standingRefresh.dispose();
    _refunds.removeListener(_reviewChanged);
    if (widget.refunds == null) _refunds.dispose();
    if (_session != null &&
        (_savingAttempt || isSubmitting) &&
        !_sessionClosed) {
      _attemptCoordinator.invalidateSession();
    }
    _session?.removeListener(_sessionChanged);
    _attemptAuth?.cancel();
    super.dispose();
  }

  Future<void> _prepareAttempt() async {
    if (!_canAct || _savingAttempt || isSubmitting) return;
    setState(() => _savingAttempt = true);
    try {
      final attempt = await _attemptCoordinator.prepare(
        BookingSelection(
          providerId: widget.provider.id,
          packageId: widget.eventPackage.id,
          customization: snapshotCustomization(widget.customization),
        ),
      );
      if (!_canAct) return;
      setState(
        () => _attemptMessage = attempt.result != null
            ? 'This request already has a confirmed booking result. Review booking history.'
            : attempt.status == BookingAttemptStatus.requiresReconciliation
            ? 'Previous request outcome needs reconciliation. No new booking has been sent.'
            : 'Request identity saved securely. No booking has been sent. Fresh refund-policy review is required before future submission.',
      );
    } catch (_) {
      if (_canAct) {
        setState(
          () => _attemptMessage =
              'Request identity could not be safely prepared. Submission remains blocked; existing attempts have been retained.',
        );
      }
    } finally {
      if (_canAct) setState(() => _savingAttempt = false);
    }
  }

  void _openRefundPolicy() {
    if (!_canAct || isSubmitting) return;

    _reviewingRefunds = true;

    final selection = BookingSelection(
      providerId: widget.provider.id,
      packageId: widget.eventPackage.id,
      customization: snapshotCustomization(widget.customization),
    );
    Navigator.of(context)
        .push<void>(
          CustomizationSessionRoute<void>(
            session: _session,
            builder: (_) => BookingRefundPolicyReviewScreen(
              controller: _refunds,
              selection: selection,
              resolveProviders: (request) => _withSession(
                () => repository.resolveBookingDisclosureProviders(request),
              ),
              loader: (request) => _withSession(
                () => repository.getBookingRefundPolicyDisclosures(request),
              ),
            ),
          ),
        )
        .whenComplete(() {
          _rememberReviewedAcknowledgments();
          _reviewingRefunds = false;
        });
  }

  Future<T> _withSession<T>(Future<T> Function() action) async {
    if (!_canAct) throw StateError('Customization session closed.');
    final result = await action();
    if (!_canAct) throw StateError('Customization session closed.');
    return result;
  }

  bool isSubmitting = false;

  String get formattedDate {
    final date = widget.customization.eventDate;

    const months = <String>[
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];

    return '${months[date.month - 1]} '
        '${date.day}, ${date.year}';
  }

  Future<void> _returnToBestFit() async {
    final choice = await showDialog<BookingReviewEdit>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => AlertDialog(
        title: const Text(
          'Back to Best Fit Recommendations?',
          style: AppTypography.sectionTitle,
        ),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              const Text(
                'Save your latest changes as a draft so you can continue where you left off when you return.',
                style: AppTypography.body,
              ),
              const SizedBox(height: 24),
              FilledButton(
                onPressed: () =>
                    Navigator.pop(dialogContext, BookingReviewEdit.returnSaved),
                child: const Text('Save & Go Back'),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: () => Navigator.pop(
                  dialogContext,
                  BookingReviewEdit.returnDiscarded,
                ),
                child: const Text('Discard Changes & Go Back'),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: () => Navigator.pop(dialogContext),
                child: const Text('Cancel'),
              ),
            ],
          ),
        ),
      ),
    );
    if (mounted && _authorized && choice != null) {
      Navigator.pop(context, choice);
    }
  }

  Future<void> _submitBookingRequest() async {
    if (widget.preparationOnly ||
        _session == null ||
        !_canAct ||
        _checkingSavedAttempt ||
        _reconciliationRequired ||
        !_refunds.allAcknowledged ||
        isSubmitting) {
      return;
    }

    final cleanup = _savedListCleanup();
    setState(() => isSubmitting = true);
    String? dispatchedId;
    try {
      final canSubmit = await requireVerifiedPhoneForBooking(context);
      if (!_canAct || !canSubmit) return;
      final selection = BookingSelection(
        providerId: widget.provider.id,
        packageId: widget.eventPackage.id,
        customization: snapshotCustomization(widget.customization),
      );
      final prepared = await _attemptCoordinator.prepare(selection);
      if (!_canAct) return;
      if (!prepared.safeToSupersede || prepared.result != null) {
        _reconciliationRequired = true;
        throw StateError('reconciliation');
      }
      _selectReviews();
      await _refunds.load(revalidate: true);
      if (!_canAct) return;
      final ready = await _attemptCoordinator.reviewReadiness(
        requestId: prepared.clientRequestId,
        selection: selection,
        refunds: _refunds,
        resolveProviders: repository.resolveBookingDisclosureProviders,
      );
      if (!_canAct) return;
      if (ready.status != BookingAttemptStatus.ready) {
        setState(() {
          _attemptResolved = false;
          _attemptMessage =
              'Review and acknowledge every current Refund Policy below. Changed terms require a new review.';
        });
        return;
      }
      final customer = await repository.getCurrentCustomer();
      if (!_canAct) return;
      // No await between capturing current evidence and queuing dispatch.
      final policyAcknowledgements = _refunds.acknowledgements;
      // Retain the identity even if persistence throws after writing pending.
      // From this point, every failure is conservatively reconciliation-only.
      dispatchedId = ready.clientRequestId;
      final expectedUid = _session.uid;
      final result = await _attemptCoordinator.dispatch(
        selection,
        (attempt) => repository.createBookingRequest(
          clientRequestId: attempt.clientRequestId,
          policyAcknowledgements: policyAcknowledgements,
          expectedUid: expectedUid,
          customer: customer,
          provider: widget.provider,
          package: widget.eventPackage,
          serviceTier: widget.customization.serviceTier,
          orderQuantity: widget.customization.orderQuantity,
          packageThemeId: widget.customization.packageThemeId,
          eventType: widget.customization.eventType,
          eventDate: widget.customization.eventDate,
          eventTime: widget.customization.eventTime,
          eventEndTime: widget.customization.eventEndTime,
          guestCount: widget.customization.guestCount,
          eventLocation: widget.customization.eventLocation,
          eventAddress: widget.customization.eventAddress,
          foodChoiceSelections: widget.customization.foodChoiceSelections,
          selectedFoods: widget.customization.selectedFoods,
          selectedDecorations: widget.customization.selectedDecorations,
          selectedFurniture: widget.customization.selectedFurniture,
          selectedAddOns: widget.customization.selectedAddOns,
          willArrangeOwnAddOns: widget.customization.willArrangeOwnAddOns,
          customerArrangedAddOnsNote:
              widget.customization.customerArrangedAddOnsNote,
          specialRequest: widget.customization.specialRequest,
        ),
      );

      if (!mounted) {
        return;
      }

      if (!_canAct) return;
      await _attemptCoordinator.recordResponse(dispatchedId, {
        'bookingId': result.bookingId,
        'mainEventId': result.mainEventId,
        'providerRequestIds': result.providerRequestIds,
        'created': result.created,
      });
      try {
        await _attemptCoordinator.close(dispatchedId);
      } catch (closeError) {
        debugPrint('Completed booking attempt close skipped: $closeError');
      }
      if (!mounted || !_canAct) return;
      await cleanup();
      if (!mounted || !_canAct) return;
      if (widget.canReturnToBestFit) PlanMatchingServicesScreen.clearSession();
      Navigator.pushAndRemoveUntil(
        context,
        MaterialPageRoute(
          builder: (_) => BookingSubmittedScreen(
            bookingId: result.bookingId,
            providerName: widget.provider.businessName,
          ),
        ),
        (_) => false,
      );
    } catch (error, stack) {
      debugPrint('Booking submission failed: $error\n$stack');
      if (dispatchedId != null) {
        _reconciliationRequired = true;
        _requestReference = dispatchedId;
      }
      if (dispatchedId != null && _authorized) {
        try {
          await _attemptCoordinator.requireReconciliation(dispatchedId);
        } catch (storageError) {
          debugPrint(
            'Booking reconciliation persistence failed: $storageError',
          );
        }
      }
      if (!mounted) {
        return;
      }

      final restrictionMessage = customerBookingRestrictionMessage(error);
      if (restrictionMessage != null) {
        _standingRefresh.value++;
      }

      final message =
          restrictionMessage ??
          (dispatchedId != null || error is StateError
              ? 'We couldn’t confirm whether your booking request went through. Check its status above before trying again.'
              : 'Booking could not be prepared. Check your connection, verification, and current refund policies, then retry.');
      setState(() {
        _attemptResolved = false;
        if (error is StateError) {
          _reconciliationRequired = true;
        }
        _attemptMessage = message;
      });
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(SnackBar(content: Text(message)));
    } finally {
      if (mounted) {
        setState(() {
          isSubmitting = false;
        });
      }
    }
  }

  String? get _blockedReason {
    if (_reconciliationRequired) {
      return 'Previous request needs review before another submission.';
    }
    if (_checkingSavedAttempt) {
      return 'Checking previous request readiness.';
    }
    if (!_authorized) {
      return 'Sign in again to continue your booking.';
    }
    if (!_availabilityPermits) {
      return 'Check availability again before submitting.';
    }
    if (!_refunds.allAcknowledged) {
      return 'Review and acknowledge Refund Policy.';
    }
    if (!_canAct) {
      return 'Return to the active booking review before submitting.';
    }
    return null;
  }

  Widget _review(BuildContext context, {required bool submissionEnabled}) {
    final data = widget.customization;
    final service = preparationServices(widget.eventPackage)[data.serviceTier];
    final inclusions = service?['includedServices'];
    final theme = preparationThemes(widget.eventPackage)
        .where((item) => item['id'] == data.packageThemeId)
        .map((item) => item['name'].toString())
        .join(', ');
    final foods = <String>[
      ...data.selectedFoods,
      for (final group in widget.eventPackage.foodChoiceGroups)
        for (final option in group.options.entries)
          if (data.foodChoiceSelections.any(
            (selection) =>
                selection['groupId'] == group.id &&
                (selection['optionIds'] as List).contains(option.key),
          ))
            option.value,
    ];
    return Scaffold(
      appBar: AppBar(
        title: Text(submissionEnabled ? 'Review Booking' : 'Review Event'),
        actions: const [EventListAppBarAction()],
      ),
      backgroundColor: AppColors.background,
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (widget.canReturnToBestFit)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: isSubmitting || _savingAttempt
                    ? null
                    : _returnToBestFit,
                icon: const Icon(Icons.arrow_back),
                label: const Text('Back to Best Fit'),
              ),
            ),
          if (_session?.isGuest != true)
            CustomerBookingStandingBanner(
              refreshListenable: _standingRefresh,
              margin: const EdgeInsets.only(bottom: AppSpacing.md),
            ),
          const CustomizationProgress(step: 2),
          if (!submissionEnabled)
            SaveReviewConfiguration(
              editingIdentity: _session?.eventListIdentity,
              provider: widget.provider,
              package: widget.eventPackage,
              data: widget.customization,
              submitting: isSubmitting || _savingAttempt,
              isAuthorized: () =>
                  mounted &&
                  _authorized &&
                  (ModalRoute.of(context)?.isCurrent ?? true),
            ),
          if (!submissionEnabled && _session?.isGuest != true)
            OutlinedButton(
              onPressed: _savingAttempt ? null : _prepareAttempt,
              child: Text(
                _savingAttempt
                    ? 'Saving request identity...'
                    : 'Prepare request identity',
              ),
            ),
          if (_attemptMessage != null) _requestNotice(),
          const SizedBox(height: 8),
          if (!submissionEnabled)
            const Text(
              'Preparation only. Availability is unverified. No booking has been sent.',
            ),
          const SizedBox(height: 12),
          Text(
            'Review your booking request',
            style: Theme.of(context).textTheme.titleLarge?.copyWith(
              fontWeight: FontWeight.w700,
              color: AppColors.primary,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Check your event, package customization, and selected services before sending the request to the provider.',
          ),
          const SizedBox(height: 16),
          _SummaryCard(
            icon: Icons.calendar_month_outlined,
            title: 'Event details',
            children: [
              if (submissionEnabled)
                _editAction('Edit event', BookingReviewEdit.event),
              _SummaryRow(label: 'Event type', value: data.eventType),
              _SummaryRow(label: 'Date', value: formattedDate),
              _SummaryRow(
                label: data.serviceTier == 'drop_off'
                    ? 'Estimated Drop-Off Time'
                    : 'Time',
                value: data.eventEndTime.trim().isEmpty
                    ? data.eventTime
                    : '${data.eventTime} - ${data.eventEndTime}',
              ),
              _SummaryRow(label: 'Guests', value: '${data.guestCount}'),
              _SummaryRow(label: 'Location', value: data.eventLocation),
              _SummaryRow(label: 'Full address', value: data.eventAddress),
            ],
          ),
          const SizedBox(height: 12),
          _SummaryCard(
            icon: Icons.tune_rounded,
            title: 'Package & customization',
            children: [
              if (submissionEnabled)
                _editAction('Edit package', BookingReviewEdit.package),
              _SummaryRow(label: 'Package', value: widget.eventPackage.name),
              const Divider(color: AppColors.border, height: 12),
              _SummaryRow(
                label: 'Provider',
                value: widget.provider.businessName,
              ),
              const Divider(color: AppColors.border, height: 12),
              _SummaryRow(
                label: 'Service level',
                value: data.serviceTier == null
                    ? 'Not selected'
                    : service == null
                    ? data.serviceTier!
                    : serviceOptionTitle(data.serviceTier!, service),
              ),
              if (data.serviceTier == 'drop_off' && data.orderQuantity > 1)
                _SummaryRow(
                  label: 'Drop-Off quantity',
                  value: '${data.orderQuantity} packages',
                ),
              if (theme.isNotEmpty) _SummaryRow(label: 'Theme', value: theme),
              _SelectionGroup(
                icon: Icons.restaurant_outlined,
                title: widget.eventPackage.isCustomizable
                    ? 'Food selections'
                    : 'Included food',
                values: foods,
              ),
              _SelectionGroup(
                icon: Icons.local_florist_outlined,
                title: 'Decorations',
                values: data.selectedDecorations,
              ),
              _SelectionGroup(
                icon: Icons.chair_outlined,
                title: 'Furniture and equipment',
                values: data.selectedFurniture,
              ),
              _SelectionGroup(
                icon: Icons.room_service_outlined,
                title: 'Service inclusions',
                values: inclusions is List
                    ? inclusions.map((item) => item.toString()).toList()
                    : const [],
              ),
              _SelectionGroup(
                icon: Icons.inventory_2_outlined,
                title: 'Package services',
                values: widget.eventPackage.serviceInclusions,
              ),
            ],
          ),
          const SizedBox(height: 12),
          _SummaryCard(
            icon: Icons.add_circle_outline,
            title: 'Optional event services',
            children: [
              if (data.selectedAddOns.isEmpty && !data.willArrangeOwnAddOns)
                const Text('No FEASTA event services selected.'),
              for (final addon in data.selectedAddOns)
                _AddOnSummaryRow(
                  addOn: {
                    ...addon,
                    if (addon['source'] == 'catering_provider' &&
                        (addon['providerBusinessName']
                                ?.toString()
                                .trim()
                                .isEmpty ??
                            true))
                      'providerBusinessName': widget.provider.businessName,
                  },
                ),
              if (data.willArrangeOwnAddOns)
                _SummaryRow(
                  label: 'Customer-arranged',
                  value: data.customerArrangedAddOnsNote.trim().isEmpty
                      ? 'Arranging own services; costs unconfirmed'
                      : data.customerArrangedAddOnsNote,
                ),
              if (data.specialRequest.trim().isNotEmpty)
                _SummaryRow(
                  label: 'Special request',
                  value: data.specialRequest,
                ),
            ],
          ),
          const SizedBox(height: 12),
          _SummaryCard(
            icon: Icons.policy_outlined,
            title: 'Refund policy',
            children: [_acknowledgmentChecklist()],
          ),
          const SizedBox(height: 12),
          _SummaryPrice(
            key: ValueKey(
              'vat-${widget.provider.id}-${FirebaseAuth.instance.currentUser?.uid ?? "guest"}',
            ),
            providerId: widget.provider.id,
            package: widget.eventPackage,
            addons: data.selectedAddOns,
            serviceTier: data.serviceTier,
            guests: data.guestCount,
            orderQuantity: data.orderQuantity,
            hasUnconfirmedRequests:
                data.willArrangeOwnAddOns ||
                data.specialRequest.trim().isNotEmpty,
            repository: widget.repository,
            commissionRateFuture: _commissionRateFuture,
          ),
          if (submissionEnabled)
            const Padding(
              padding: EdgeInsets.only(bottom: 12),
              child: Text(
                'Your provider reviews the request first. Final charges follow the accepted booking, not this estimate.',
              ),
            ),
        ],
      ),
      bottomNavigationBar: submissionEnabled
          ? _BookingSubmitBar(
              eventListAction: SaveReviewConfiguration(
                editingIdentity: _session?.eventListIdentity,
                provider: widget.provider,
                package: widget.eventPackage,
                data: widget.customization,
                submitting: isSubmitting || _savingAttempt,
                isAuthorized: () =>
                    mounted &&
                    _authorized &&
                    (ModalRoute.of(context)?.isCurrent ?? true),
              ),
              isSubmitting: isSubmitting,
              blockedReason: _blockedReason,
              onSubmit:
                  _checkingSavedAttempt ||
                      _reconciliationRequired ||
                      !_refunds.allAcknowledged ||
                      !_canAct
                  ? null
                  : _submitBookingRequest,
            )
          : SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Wrap(
                  spacing: 12,
                  children: [
                    _editAction('Edit event', BookingReviewEdit.event),
                    _editAction('Edit package', BookingReviewEdit.package),
                  ],
                ),
              ),
            ),
    );
  }

  @override
  Widget build(BuildContext context) =>
      CustomizationSessionBoundary(session: _session, builder: _buildContent);

  Widget _editAction(String label, BookingReviewEdit target) => TextButton.icon(
    onPressed:
        _canAct &&
            !_savingAttempt &&
            !isSubmitting &&
            Navigator.of(context).canPop()
        ? () => Navigator.of(context).pop(target)
        : null,
    icon: const Icon(Icons.edit_outlined),
    label: Text(label),
  );

  Widget _buildContent(BuildContext context) => _review(
    context,
    submissionEnabled:
        !widget.preparationOnly &&
        _session != null &&
        _authorized &&
        _availabilityPermits,
  );
}

class _SelectionGroup extends StatefulWidget {
  const _SelectionGroup({
    required this.icon,
    required this.title,
    required this.values,
  });
  final IconData icon;
  final String title;
  final List<String> values;

  @override
  State<_SelectionGroup> createState() => _SelectionGroupState();
}

class _SelectionGroupState extends State<_SelectionGroup> {
  bool _expanded = false;
  static const _previewCount = 2;

  @override
  Widget build(BuildContext context) {
    final visible = _expanded
        ? widget.values
        : widget.values.take(_previewCount);
    final hidden = widget.values.length - _previewCount;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Divider(color: AppColors.border, height: 12),
        Semantics(
          expanded: _expanded,
          child: InkWell(
            borderRadius: BorderRadius.circular(8),
            onTap: () => setState(() => _expanded = !_expanded),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 10),
              child: Row(
                children: [
                  Icon(widget.icon, size: 20, color: AppColors.primaryStrong),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      widget.title,
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.primaryStrong,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 6),
                  Text(
                    '${widget.values.length}',
                    semanticsLabel: '${widget.values.length} selected items',
                    style: AppTypography.bodySmall.copyWith(
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                  Icon(
                    _expanded ? Icons.expand_less : Icons.expand_more,
                    color: AppColors.primaryStrong,
                  ),
                ],
              ),
            ),
          ),
        ),
        if (widget.values.isEmpty)
          Text(
            'None selected',
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          )
        else
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final value in visible)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primarySubtle,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    value,
                    style: AppTypography.bodySmall.copyWith(
                      color: AppColors.primaryStrong,
                    ),
                  ),
                ),
              if (!_expanded && hidden > 0)
                TextButton(
                  onPressed: () => setState(() => _expanded = true),
                  style: TextButton.styleFrom(
                    minimumSize: Size.zero,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 4,
                    ),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: Text('+$hidden more'),
                ),
            ],
          ),
      ],
    );
  }
}

class _SummaryCard extends StatelessWidget {
  const _SummaryCard({
    required this.icon,
    required this.title,
    required this.children,
  });

  final IconData icon;
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _CardHeading(icon: icon, title: title),
          const SizedBox(height: 12),
          for (var index = 0; index < children.length; index++) ...[
            children[index],
            if (index != children.length - 1) const SizedBox(height: 8),
          ],
        ],
      ),
    );
  }
}

class _CardHeading extends StatelessWidget {
  const _CardHeading({required this.icon, required this.title});

  final IconData icon;
  final String title;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Container(
          width: 30,
          height: 30,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
          ),
          child: Icon(
            icon,
            color: AppColors.primaryStrong,
            size: AppSizes.iconMedium,
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            title,
            style: AppTypography.cardTitle.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w900,
            ),
          ),
        ),
      ],
    );
  }
}

class _SummaryRow extends StatelessWidget {
  const _SummaryRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          flex: 4,
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          flex: 6,
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    );
  }
}

class _AddOnSummaryRow extends StatelessWidget {
  const _AddOnSummaryRow({required this.addOn});

  final Map<String, dynamic> addOn;

  @override
  Widget build(BuildContext context) {
    final name = addOn['name']?.toString().trim() ?? '';

    final providerBusinessName =
        addOn['providerBusinessName']?.toString().trim() ?? '';

    final category = addOn['category']?.toString().trim() ?? '';

    final rawPrice = addOn['price'];

    final price = rawPrice is num ? rawPrice.toDouble() : double.nan;

    final secondaryText = [
      providerBusinessName,
      category,
      switch (addOn['source']) {
        'catering_provider' => 'Catering provider',
        'feasta_addon_provider' => 'FEASTA marketplace',
        _ => addOn['source']?.toString() ?? 'Source unavailable',
      },
    ].where((value) => value.isNotEmpty).join(' \u2022 ');

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
          ),
          child: const Icon(
            Icons.add_rounded,
            color: AppColors.primaryStrong,
            size: AppSizes.iconMedium,
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                name.isEmpty ? 'Add-on' : name,
                style: AppTypography.label.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w800,
                ),
              ),
              if (secondaryText.isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xxs),
                Text(
                  secondaryText,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                  ),
                ),
              ],

              FeastaPriceText(
                amount: price,
                decimalDigits: 0,
                semanticLabel: '${name.isEmpty ? 'Add-on' : name} price',
                style: AppTypography.label.copyWith(
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _BookingSubmitBar extends StatelessWidget {
  const _BookingSubmitBar({
    required this.eventListAction,
    required this.isSubmitting,
    required this.onSubmit,
    required this.blockedReason,
  });
  final String? blockedReason;

  final Widget eventListAction;
  final bool isSubmitting;
  final VoidCallback? onSubmit;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.surface,
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.screen,
        AppSpacing.sm,
        AppSpacing.screen,
        AppSpacing.md,
      ),
      child: SafeArea(
        top: false,
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.45,
          ),
          child: SingleChildScrollView(
            primary: false,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (onSubmit == null && !isSubmitting)
                  if (blockedReason == 'Review and acknowledge Refund Policy.')
                    Material(
                      color: AppColors.surface,
                      child: ExpansionTile(
                        key: const PageStorageKey(
                          'booking-refund-policy-footer',
                        ),
                        initiallyExpanded: false,
                        tilePadding: EdgeInsets.zero,
                        childrenPadding: const EdgeInsets.only(bottom: 8),
                        leading: const Icon(Icons.fact_check_outlined),
                        title: const Text('Refund policy required'),
                        children: [
                          Align(
                            alignment: Alignment.centerLeft,
                            child: Text(blockedReason!),
                          ),
                        ],
                      ),
                    )
                  else
                    Padding(
                      padding: const EdgeInsets.only(bottom: 4),
                      child: Text(
                        blockedReason ??
                            'Submission blocked: complete the required checks and reviews.',
                      ),
                    ),
                eventListAction,
                const SizedBox(height: AppSpacing.sm),
                FeastaPrimaryButton(
                  label: isSubmitting
                      ? 'Submitting Request...'
                      : 'Submit booking request',
                  icon: isSubmitting
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.surface,
                          ),
                        )
                      : const Icon(Icons.send_rounded),
                  onPressed: isSubmitting ? null : onSubmit,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SummaryPrice extends StatefulWidget {
  const _SummaryPrice({
    required this.providerId,
    required this.package,
    super.key,
    required this.addons,
    this.serviceTier,
    this.guests,
    this.orderQuantity = 1,
    this.hasUnconfirmedRequests = false,
    this.repository,
    this.commissionRateFuture,
  });
  final String providerId;
  final PackageModel package;
  final List<Map<String, dynamic>> addons;
  final String? serviceTier;
  final int? guests;
  final int orderQuantity;
  final bool hasUnconfirmedRequests;
  final FeastaRepository? repository;
  final Future<int>? commissionRateFuture;

  @override
  State<_SummaryPrice> createState() => _SummaryPriceState();
}

class _SummaryPriceState extends State<_SummaryPrice> {
  late Future<String> _taxFuture;
  late Future<int> _commissionRateFuture;

  @override
  void initState() {
    super.initState();
    _taxFuture = _readTaxStatus();
    _commissionRateFuture =
        widget.commissionRateFuture ?? _readCommissionRate();
  }

  Future<String> _readTaxStatus() async {
    if (FirebaseAuth.instance.currentUser == null) {
      return 'unknown';
    }
    try {
      final repo = widget.repository ?? FeastaRepository();
      return await repo.getCustomerProviderTaxPreview(widget.providerId);
    } catch (_) {
      return 'unknown';
    }
  }

  Future<int> _readCommissionRate() async {
    try {
      final repo = widget.repository ?? FeastaRepository();
      return await repo.getActivePlatformCommissionRateBps();
    } catch (_) {
      return defaultPlatformCommissionRateBps;
    }
  }

  @override
  void didUpdateWidget(covariant _SummaryPrice oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.providerId != widget.providerId) {
      _taxFuture = _readTaxStatus();
    }
    if (oldWidget.commissionRateFuture != widget.commissionRateFuture ||
        oldWidget.repository != widget.repository) {
      _commissionRateFuture =
          widget.commissionRateFuture ?? _readCommissionRate();
    }
  }

  @override
  Widget build(BuildContext context) {
    final package = widget.package;
    final addons = widget.addons;
    final serviceTier = widget.serviceTier;
    final guests = widget.guests;
    final orderQuantity = widget.orderQuantity;
    final hasUnconfirmedRequests = widget.hasUnconfirmedRequests;
    final services = preparationServices(package);
    final base = preparationEstimate(
      package,
      const [],
      serviceTier: serviceTier,
      guests: guests,
      orderQuantity: orderQuantity,
    );
    final needsSelection =
        services.isNotEmpty && !services.containsKey(serviceTier);
    final subtotalBeforeFee = needsSelection
        ? null
        : preparationEstimate(
            package,
            addons,
            serviceTier: serviceTier,
            guests: guests,
            orderQuantity: orderQuantity,
          );
    String money(dynamic value) => value is num && knownPreparationPrice(value)
        ? FeastaPriceFormatter.format(value)
        : 'Published price unavailable';
    return FeastaCard(
      child: FutureBuilder<int>(
        future: _commissionRateFuture,
        builder: (context, rateSnapshot) {
          final rateReady =
              rateSnapshot.connectionState == ConnectionState.done;
          final rateBps =
              rateSnapshot.data ?? defaultPlatformCommissionRateBps;
          final serviceFee = rateReady
              ? customerFeastaServiceFeeEstimatePesos(
                  subtotalBeforeFee,
                  rateBps: rateBps,
                )
              : null;
          final estimatedTotalWithFee = rateReady
              ? customerEstimatedTotalWithServiceFeePesos(
                  subtotalBeforeFee,
                  rateBps: rateBps,
                )
              : null;
          final estimatedTotalLabel = subtotalBeforeFee != null
              ? (rateReady && estimatedTotalWithFee != null
                    ? money(estimatedTotalWithFee)
                    : 'Checking...')
              : preparationEstimateText(
                  package,
                  addons,
                  serviceTier: serviceTier,
                  guests: guests,
                  orderQuantity: orderQuantity,
                ).replaceFirst('Known estimate: ', '');

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Booking estimate',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 8),
              Text(
                package.name,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 12),
              if (services.isNotEmpty)
                _EstimateRow(
                  label: 'Selected service',
                  value: services.containsKey(serviceTier)
                      ? serviceOptionTitle(serviceTier!, services[serviceTier]!)
                      : 'Choose a service option',
                ),
              if (serviceTier == 'drop_off' && orderQuantity > 1)
                _EstimateRow(
                  label: 'Drop-Off quantity',
                  value: '$orderQuantity packages',
                ),
              _EstimateRow(
                label: 'Estimated service price',
                value: needsSelection ? 'Selection required' : money(base),
              ),
              if (addons.isEmpty)
                const _EstimateRow(
                  label: 'Selected FEASTA services',
                  value: 'None selected',
                ),
              for (final addon in addons)
                _EstimateRow(
                  label: (addon['name'] ?? 'Add-on').toString(),
                  value: money(addon['price']),
                ),
              if (subtotalBeforeFee != null)
                _EstimateRow(
                  label: rateReady
                      ? 'FEASTA service fee (${formatPlatformCommissionRatePercent(rateBps)})'
                      : 'FEASTA service fee',
                  value: rateReady && serviceFee != null
                      ? money(serviceFee)
                      : 'Checking...',
                  detail:
                      'Added to total \u00b7 provider receives 100% of listed price',
                ),
              const SizedBox(height: 12),
              FutureBuilder<String>(
                future: _taxFuture,
                builder: (context, snapshot) {
                  final status = snapshot.hasData ? snapshot.data! : 'unknown';
                  final breakdown = needsSelection
                      ? null
                      : customerProviderVatBreakdown(base, status);
                  if (snapshot.connectionState != ConnectionState.done) {
                    return const Text('Checking provider tax verification...');
                  }
                  if (breakdown != null) {
                    return Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _EstimateRow(
                          label: 'Included provider VAT (12%)',
                          value: money(breakdown.vatCentavos / 100),
                        ),
                        ExpansionTile(
                          title: const Text('Tax breakdown'),
                          tilePadding: EdgeInsets.zero,
                          childrenPadding: EdgeInsets.zero,
                          children: [
                            _EstimateRow(
                              label: 'VAT-exclusive service amount',
                              value: money(breakdown.exclusiveCentavos / 100),
                            ),
                          ],
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'VAT is already included in the provider service price, not added to your booking total. Final tax details are set on provider acceptance.',
                        ),
                      ],
                    );
                  }
                  return Text(
                    status == 'non_vat'
                        ? 'Non-VAT provider. No provider VAT component is displayed.'
                        : 'Provider VAT breakdown is not confirmed. Final tax details are determined when the provider accepts.',
                  );
                },
              ),
              const Divider(),
              DefaultTextStyle.merge(
                style: AppTypography.cardTitle.copyWith(
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w900,
                ),
                child: _EstimateRow(
                  label: 'Estimated total',
                  value: estimatedTotalLabel,
                ),
              ),
              if (subtotalBeforeFee != null &&
                  package.paymentPolicy == 'deposit_then_balance' &&
                  package.depositPercentage != null &&
                  package.depositPercentage! > 0 &&
                  package.depositPercentage! < 100) ...[
                () {
                  final pct = package.depositPercentage!;
                  final pctLabel = pct
                      .toStringAsFixed(2)
                      .replaceFirst(RegExp(r'\.?0+$'), '');
                  final serviceDeposit =
                      (subtotalBeforeFee * pct / 100.0);
                  final remainingBal =
                      (subtotalBeforeFee - serviceDeposit).clamp(0.0, double.infinity);
                  final dueAtAcceptance =
                      rateReady && serviceFee != null
                          ? serviceDeposit + serviceFee
                          : null;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      const SizedBox(height: 6),
                      _EstimateRow(
                        label: 'Estimated down payment ($pctLabel%)',
                        value: money(serviceDeposit),
                        detail: dueAtAcceptance != null
                            ? 'Upfront with FEASTA fee: ${money(dueAtAcceptance)}'
                            : null,
                      ),
                      _EstimateRow(
                        label: 'Estimated remaining balance',
                        value: money(remainingBal),
                      ),
                    ],
                  );
                }(),
              ],
              const SizedBox(height: 8),
              if (hasUnconfirmedRequests)
                const Text(
                  'Customer-arranged services and special requests: costs unconfirmed and excluded from the booking estimate.',
                ),
              const Text(
                'FEASTA verifies prices, availability, and payment terms when you submit. This action sends a booking request for provider review; it does not confirm the booking or collect payment.',
              ),
            ],
          );
        },
      ),
    );
  }
}

class _EstimateRow extends StatelessWidget {
  const _EstimateRow({
    required this.label,
    required this.value,
    this.detail,
  });
  final String label;
  final String value;
  final String? detail;
  @override
  Widget build(BuildContext context) {
    final detailStyle = AppTypography.caption.copyWith(
      color: AppColors.secondaryTextAccessible,
      fontWeight: FontWeight.w400,
    );
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: LayoutBuilder(
        builder: (context, constraints) {
          final stacked =
              constraints.maxWidth < 360 ||
              MediaQuery.textScalerOf(context).scale(14) > 20;
          if (stacked) {
            return Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(label),
                if (detail != null) ...[
                  const SizedBox(height: 2),
                  Text(detail!, style: detailStyle),
                ],
                const SizedBox(height: 4),
                Text(value, textAlign: TextAlign.end),
              ],
            );
          }
          return Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(label),
                    if (detail != null) ...[
                      const SizedBox(height: 2),
                      Text(detail!, style: detailStyle),
                    ],
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Text(value, textAlign: TextAlign.end),
            ],
          );
        },
      ),
    );
  }
}
