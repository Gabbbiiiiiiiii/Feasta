import 'dart:async';

import 'booking_lifecycle_presentation.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

import '../../core/constants/status_constants.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_durations.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_sizes.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/customer_payment_request.dart';
import '../../shared/models/feasta_models.dart';
import '../../shared/payments/booking_payment_projection.dart';
import '../../shared/widgets/loading_skeleton.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import '../chat/chat_screen.dart';
import 'addon_payment_required_screen.dart';
import 'completed_review_prompt.dart';
import 'completed_review_prompt_dialog.dart';
import 'customer_booking_presentation.dart';
import 'payment_required_screen.dart';
import 'recovery_offers_screen.dart';
import 'review_screen.dart';
import 'booking_complaint_action.dart';
import 'customer_booking_change_status_card.dart';
import 'independent_booking_display.dart';
import 'customer_cancellation_dialog.dart';
import 'customer_payment_receipt_screen.dart';
import 'customer_payment_tax_breakdown.dart';
import 'customer_search_screen.dart';

typedef BookingCompletedReviewPromptLoader =
    Future<List<CompletedReviewPromptItem>> Function(BookingModel booking);

class BookingDetailsScreen extends StatelessWidget {
  const BookingDetailsScreen({
    required this.bookingId,
    this.bookingStream,
    this.timelineStream,
    this.paymentRequestsFuture,
    this.completedReviewPromptLoader,
    this.onSubmitCompletedReview,
    this.reviewPromptStore,
    super.key,
  });

  final String bookingId;
  final Stream<BookingModel?>? bookingStream;
  final Stream<QuerySnapshot<Map<String, dynamic>>>? timelineStream;
  final Future<List<CustomerProviderPaymentRequest>>? paymentRequestsFuture;
  final BookingCompletedReviewPromptLoader? completedReviewPromptLoader;
  final CompletedReviewSubmitter? onSubmitCompletedReview;
  final CustomerReviewPromptStore? reviewPromptStore;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(
          'Booking Details',
          style: AppTypography.sectionTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),
      ),
      body: StreamBuilder<BookingModel?>(
        stream: bookingStream ?? FeastaRepository().bookingById(bookingId),
        builder: (context, bookingSnapshot) {
          if (bookingSnapshot.connectionState == ConnectionState.waiting) {
            return const FeastaSkeletonDetailPage(
              padding: EdgeInsets.all(AppSpacing.screen),
              showHero: false,
            );
          }

          if (bookingSnapshot.hasError) {
            return const FeastaApplicationErrorState(
              kind: FeastaErrorKind.load,
              message: 'We couldn\'t load this booking. Please try again.',
            );
          }

          final booking = bookingSnapshot.data;

          if (booking == null) {
            return const FeastaEmptyState(
              icon: Icons.event_busy_outlined,
              title: 'Booking not found',
              message: 'This booking may no longer be available.',
            );
          }

          if (booking.hasIndependentProviderAssignments) {
            return _CompletedBookingReviewPromptTrigger(
              booking: booking,
              loader: completedReviewPromptLoader,
              onSubmitReview: onSubmitCompletedReview,
              store: reviewPromptStore,
              child: ListView(
                padding: const EdgeInsets.all(AppSpacing.screen),
                children: [IndependentBookingDetails(booking: booking)],
              ),
            );
          }

          return _CompletedBookingReviewPromptTrigger(
            booking: booking,
            loader: completedReviewPromptLoader,
            onSubmitReview: onSubmitCompletedReview,
            store: reviewPromptStore,
            child: ListView(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.screen,
                AppSpacing.sm,
                AppSpacing.screen,
                AppSpacing.massive,
              ),
              children: [
                _BookingOverviewCard(booking: booking),

              if (booking.recoveryStatus == BookingRecoveryStatus.completed &&
                  booking.selectedRecoveryOfferId != null) ...[
                const SizedBox(height: AppSpacing.md),
                _CustomerRecoveryNoticeCard(booking: booking),
              ],

              const SizedBox(height: AppSpacing.md),

              BookingTimelineCard(
                bookingId: booking.id,
                timelineStream: timelineStream,
              ),

              const SizedBox(height: AppSpacing.md),

              EventDetailsCard(booking: booking),

              const SizedBox(height: AppSpacing.md),

              BookingAddOnsCard(booking: booking),

              const SizedBox(height: AppSpacing.md),

              PaymentDetailsCard(
                booking: booking,
                paymentRequestsFuture: paymentRequestsFuture,
              ),

              const SizedBox(height: AppSpacing.md),

                ActionButtons(
                  booking: booking,
                  paymentRequestsFuture: paymentRequestsFuture,
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}

class _CompletedBookingReviewPromptTrigger extends StatefulWidget {
  const _CompletedBookingReviewPromptTrigger({
    required this.booking,
    required this.child,
    this.loader,
    this.onSubmitReview,
    this.store,
  });

  final BookingModel booking;
  final Widget child;
  final BookingCompletedReviewPromptLoader? loader;
  final CompletedReviewSubmitter? onSubmitReview;
  final CustomerReviewPromptStore? store;

  @override
  State<_CompletedBookingReviewPromptTrigger> createState() =>
      _CompletedBookingReviewPromptTriggerState();
}

class _CompletedBookingReviewPromptTriggerState
    extends State<_CompletedBookingReviewPromptTrigger> {
  String? _checkedSignature;
  int _generation = 0;

  CustomerReviewPromptStore get _store =>
      widget.store ?? CustomerReviewPromptStore.shared;

  @override
  void initState() {
    super.initState();
    _scheduleCheck();
  }

  @override
  void didUpdateWidget(
    covariant _CompletedBookingReviewPromptTrigger oldWidget,
  ) {
    super.didUpdateWidget(oldWidget);
    _scheduleCheck();
  }

  @override
  void dispose() {
    _generation++;
    super.dispose();
  }

  void _scheduleCheck() {
    final booking = widget.booking;
    if (booking.status != BookingStatus.completed ||
        booking.lifecycleData['isDeleted'] == true ||
        booking.customerId.trim().isEmpty) {
      return;
    }

    final signature =
        '${booking.id}:${booking.status}:${booking.providerRequestIds.join(',')}';
    if (_checkedSignature == signature) return;
    _checkedSignature = signature;

    final generation = ++_generation;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_maybePrompt(booking, generation));
    });
  }

  Future<void> _maybePrompt(BookingModel booking, int generation) async {
    if (!mounted ||
        generation != _generation ||
        _store.isPromptActive ||
        ModalRoute.of(context)?.isCurrent != true) {
      return;
    }

    final uid = booking.customerId.trim();
    final handled = await _store.handledIds(uid);
    if (!mounted || generation != _generation) return;

    List<CompletedReviewPromptItem> items;
    if (widget.loader != null) {
      items = await widget.loader!(booking);
    } else {
      if (Firebase.apps.isEmpty ||
          FirebaseAuth.instance.currentUser?.uid != uid) {
        return;
      }
      final alreadyReviewed = <String>{};
      items = await FeastaRepository().loadPendingCompletedReviewPrompts(
        uid: uid,
        completedBookings: <BookingModel>[booking],
        handledRequestIds: handled,
        alreadyReviewedIds: alreadyReviewed,
      );
      if (alreadyReviewed.isNotEmpty) {
        await _store.markManyHandled(uid, alreadyReviewed);
      }
    }

    if (!mounted ||
        generation != _generation ||
        _store.isPromptActive ||
        ModalRoute.of(context)?.isCurrent != true) {
      return;
    }

    final eligible = items
        .where((item) => !handled.contains(item.providerRequestId))
        .toList(growable: false);
    if (eligible.isEmpty) return;

    await showCompletedReviewPromptDialog(
      context: context,
      items: eligible,
      customerUid: uid,
      store: _store,
      onSubmitReview: widget.onSubmitReview,
    );
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class _BookingOverviewCard extends StatelessWidget {
  const _BookingOverviewCard({required this.booking});

  final BookingModel booking;

  @override
  Widget build(BuildContext context) {
    final presentation = CustomerBookingPresentation(booking);

    return BookingLifecycleBuilder(
      booking: booking,
      builder: (context, lifecycleLabel, lifecycleMessage) {
        final hasOverride = lifecycleLabel != null;
        final isPaymentExpired = lifecycleLabel == paymentExpiredLabel;
        final isPaymentReview =
            lifecycleLabel == paymentVerificationRequiredLabel;
        final statusLabel = lifecycleLabel ?? presentation.label;
        final statusTitle = hasOverride ? lifecycleLabel : presentation.title;
        final statusMessage = lifecycleMessage ?? presentation.message;
        final accent = isPaymentExpired
            ? AppColors.error
            : isPaymentReview
            ? AppColors.warning
            : hasOverride
            ? AppColors.primaryStrong
            : presentation.foreground;
        final tint = isPaymentExpired
            ? AppColors.errorSubtle
            : isPaymentReview
            ? AppColors.warningSubtle
            : hasOverride
            ? AppColors.primarySubtle
            : presentation.background;
        final statusIcon = isPaymentExpired
            ? Icons.timer_off_outlined
            : isPaymentReview
            ? Icons.support_agent_outlined
            : hasOverride
            ? Icons.info_outline_rounded
            : presentation.icon;
        final showSeparateTitle =
            statusTitle.trim().toLowerCase() !=
            statusLabel.trim().toLowerCase();

        return FeastaCard(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 36,
                    height: 36,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: AppColors.primarySubtle,
                      borderRadius: BorderRadius.circular(AppRadius.small),
                    ),
                    child: const Icon(
                      Icons.receipt_long_outlined,
                      color: AppColors.primaryStrong,
                      size: AppSizes.iconMedium,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: AppSpacing.sm,
                      runSpacing: AppSpacing.xs,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              'Booking reference',
                              style: AppTypography.caption.copyWith(
                                color: AppColors.secondaryTextAccessible,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(height: 1),
                            SelectableText(
                              booking.bookingCode,
                              style: AppTypography.label.copyWith(
                                fontSize: 15,
                                color: AppColors.mainText,
                                fontWeight: FontWeight.w900,
                                letterSpacing: 0.2,
                              ),
                            ),
                          ],
                        ),
                        Semantics(
                          label: 'Status $statusLabel',
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 5,
                            ),
                            decoration: BoxDecoration(
                              color: tint,
                              borderRadius: BorderRadius.circular(
                                AppRadius.pill,
                              ),
                              border: Border.all(
                                color: accent.withValues(alpha: 0.22),
                              ),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(statusIcon, size: 14, color: accent),
                                const SizedBox(width: 5),
                                Flexible(
                                  child: Text(
                                    statusLabel,
                                    style: AppTypography.caption.copyWith(
                                      color: accent,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const Padding(
                padding: EdgeInsets.symmetric(vertical: AppSpacing.sm),
                child: Divider(height: 1, color: AppColors.border),
              ),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.sm,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: tint.withValues(alpha: 0.55),
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                  border: Border(left: BorderSide(color: accent, width: 3)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (showSeparateTitle) ...[
                      Text(
                        statusTitle,
                        style: AppTypography.label.copyWith(
                          fontSize: 13.5,
                          color: accent,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 2),
                    ],
                    Text(
                      statusMessage,
                      style: AppTypography.bodySmall.copyWith(
                        fontSize: 13,
                        color: AppColors.mainText,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class BookingStatusCard extends StatelessWidget {
  const BookingStatusCard({required this.booking, super.key});

  final BookingModel booking;

  CustomerBookingPresentation get presentation =>
      CustomerBookingPresentation(booking);
  String get statusLabel => presentation.label;
  String get statusMessage => presentation.message;
  IconData get statusIcon => presentation.icon;
  Color get foregroundColor => presentation.foreground;
  Color get backgroundColor => presentation.background;

  @override
  Widget build(BuildContext context) => BookingLifecycleBuilder(
    booking: booking,
    builder: (context, label, message) =>
        _buildContent(context, label, message),
  );

  Widget _buildContent(BuildContext context, String? label, String? message) {
    final statusLabel = label ?? this.statusLabel;
    final statusMessage = message ?? this.statusMessage;

    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(color: foregroundColor.withValues(alpha: 0.22)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(AppRadius.small),
            ),
            child: Icon(
              statusIcon,
              color: foregroundColor,
              size: AppSizes.iconMedium,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  statusLabel,
                  style: AppTypography.label.copyWith(
                    fontSize: 14.5,
                    color: foregroundColor,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  statusMessage,
                  style: AppTypography.bodySmall.copyWith(
                    fontSize: 13,
                    color: AppColors.mainText,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class BookingNextActionCard extends StatelessWidget {
  const BookingNextActionCard({required this.booking, super.key});

  final BookingModel booking;

  _BookingNextStep get _nextStep {
    final presentation = CustomerBookingPresentation(booking);
    return _BookingNextStep(
      icon: presentation.icon,
      title: presentation.title,
      message: presentation.message,
      accent: presentation.foreground,
      background: presentation.background,
    );
  }

  @override
  Widget build(BuildContext context) => BookingLifecycleBuilder(
    booking: booking,
    builder: (context, label, message) =>
        _buildContent(context, label, message),
  );

  Widget _buildContent(BuildContext context, String? label, String? message) {
    final step = label == null
        ? _nextStep
        : _BookingNextStep(
            icon: Icons.info_outline_rounded,
            title: label,
            message: message ?? label,
            accent: AppColors.primaryStrong,
            background: AppColors.primarySubtle,
          );

    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.md,
        vertical: AppSpacing.sm,
      ),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 34,
            height: 34,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: step.background,
              shape: BoxShape.circle,
            ),
            child: Icon(
              step.icon,
              color: step.accent,
              size: AppSizes.iconSmall + 2,
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'What happens next?',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  step.title,
                  style: AppTypography.label.copyWith(
                    fontSize: 14,
                    color: step.accent,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  step.message,
                  style: AppTypography.bodySmall.copyWith(
                    fontSize: 13,
                    color: AppColors.mainText,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _BookingNextStep {
  const _BookingNextStep({
    required this.icon,
    required this.title,
    required this.message,
    required this.accent,
    required this.background,
  });

  final IconData icon;
  final String title;
  final String message;
  final Color accent;
  final Color background;
}

class BookingTimelineCard extends StatefulWidget {
  const BookingTimelineCard({
    required this.bookingId,
    this.timelineStream,
    this.initiallyExpanded = false,
    super.key,
  });

  final String bookingId;
  final Stream<QuerySnapshot<Map<String, dynamic>>>? timelineStream;
  final bool initiallyExpanded;

  @override
  State<BookingTimelineCard> createState() => _BookingTimelineCardState();
}

class _BookingTimelineCardState extends State<BookingTimelineCard> {
  late Stream<QuerySnapshot<Map<String, dynamic>>> _stream;
  late bool _expanded;

  @override
  void initState() {
    super.initState();
    _expanded = widget.initiallyExpanded;
    _stream =
        widget.timelineStream ??
        FeastaRepository().bookingTimelines(widget.bookingId);
  }

  @override
  void didUpdateWidget(covariant BookingTimelineCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.bookingId != widget.bookingId ||
        oldWidget.timelineStream != widget.timelineStream) {
      _stream =
          widget.timelineStream ??
          FeastaRepository().bookingTimelines(widget.bookingId);
    }
  }

  String _summaryText(
    AsyncSnapshot<QuerySnapshot<Map<String, dynamic>>> snapshot,
    List<QueryDocumentSnapshot<Map<String, dynamic>>> timelines,
  ) {
    if (snapshot.connectionState == ConnectionState.waiting) {
      return 'Loading updates...';
    }
    if (snapshot.hasError) {
      return 'Unable to load updates';
    }
    if (timelines.isEmpty) {
      return 'No timeline updates yet';
    }

    final count = timelines.length;
    final countLabel = '$count ${count == 1 ? 'update' : 'updates'}';
    if (_expanded) {
      return countLabel;
    }

    final latestTitle = TimelineItem.resolveTitle(timelines.first.data());
    return '$countLabel · $latestTitle';
  }

  @override
  Widget build(BuildContext context) {
    final disableAnimations = MediaQuery.of(context).disableAnimations;
    final duration = disableAnimations
        ? AppDurations.reduced
        : AppDurations.normal;

    return FeastaCard(
      padding: EdgeInsets.zero,
      child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: _stream,
        builder: (context, snapshot) {
          final timelines = snapshot.data?.docs ?? const [];
          final summaryText = _summaryText(snapshot, timelines);

          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Semantics(
                button: true,
                expanded: _expanded,
                label: 'Booking Timeline, $summaryText',
                hint: _expanded
                    ? 'Double tap to collapse booking timeline'
                    : 'Double tap to expand booking timeline',
                child: Material(
                  color: Colors.transparent,
                  child: InkWell(
                    key: const Key('booking_timeline_toggle'),
                    borderRadius: BorderRadius.circular(AppRadius.card),
                    onTap: () => setState(() => _expanded = !_expanded),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 48),
                      child: Padding(
                        padding: const EdgeInsets.all(AppSpacing.card),
                        child: Row(
                          children: [
                            Container(
                              width: 36,
                              height: 36,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: AppColors.primarySubtle,
                                borderRadius: BorderRadius.circular(
                                  AppRadius.small,
                                ),
                              ),
                              child: const Icon(
                                Icons.timeline_rounded,
                                color: AppColors.primaryStrong,
                                size: AppSizes.iconMedium,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    'Booking Timeline',
                                    style: AppTypography.cardTitle.copyWith(
                                      color: AppColors.mainText,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    summaryText,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: AppTypography.caption.copyWith(
                                      color: AppColors.secondaryTextAccessible,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            AnimatedRotation(
                              turns: _expanded ? 0.5 : 0.0,
                              duration: duration,
                              curve: AppDurations.emphasizedCurve,
                              child: const Icon(
                                Icons.expand_more_rounded,
                                color: AppColors.secondaryTextAccessible,
                                size: 22,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              AnimatedSize(
                duration: duration,
                curve: AppDurations.emphasizedCurve,
                alignment: Alignment.topCenter,
                child: _expanded
                    ? Padding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.card,
                          0,
                          AppSpacing.card,
                          AppSpacing.card,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            const Divider(height: 1, color: AppColors.border),
                            const SizedBox(height: AppSpacing.md),
                            if (snapshot.connectionState ==
                                ConnectionState.waiting)
                              const Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  FeastaSkeletonBox(
                                    width: 180,
                                    height: 14,
                                    radius: 8,
                                  ),
                                  SizedBox(height: AppSpacing.sm),
                                  FeastaSkeletonBox(height: 12, radius: 8),
                                  SizedBox(height: AppSpacing.sm),
                                  FeastaSkeletonBox(
                                    width: 130,
                                    height: 12,
                                    radius: 8,
                                  ),
                                ],
                              )
                            else if (snapshot.hasError)
                              Text(
                                'Timeline could not be loaded.',
                                style: AppTypography.bodySmall.copyWith(
                                  color: AppColors.secondaryTextAccessible,
                                ),
                              )
                            else if (timelines.isEmpty)
                              Text(
                                'No timeline updates yet.',
                                style: AppTypography.bodySmall.copyWith(
                                  color: AppColors.secondaryTextAccessible,
                                ),
                              )
                            else
                              for (var index = 0;
                                  index < timelines.length;
                                  index++)
                                TimelineItem(
                                  data: timelines[index].data(),
                                  showConnector: index != timelines.length - 1,
                                ),
                          ],
                        ),
                      )
                    : const SizedBox.shrink(),
              ),
            ],
          );
        },
      ),
    );
  }
}

class TimelineItem extends StatelessWidget {
  const TimelineItem({
    required this.data,
    this.showConnector = false,
    super.key,
  });

  final Map<String, dynamic> data;
  final bool showConnector;

  String get status => data['status']?.toString().trim() ?? '';

  String get type => data['type']?.toString().trim() ?? '';

  dynamic get createdAt => data['createdAt'];

  static String resolveTitle(Map<String, dynamic> data) {
    final storedTitle = data['title']?.toString().trim();
    if (storedTitle != null && storedTitle.isNotEmpty) {
      return storedTitle;
    }

    final type = data['type']?.toString().trim() ?? '';
    switch (type) {
      case 'booking_submitted':
      case 'submitted':
        return 'Booking Submitted';
      case 'provider_accepted':
      case 'accepted':
        return 'Provider Accepted Booking';
      case 'provider_rejected':
      case 'rejected':
        return 'Provider Rejected Booking';
      case 'payment_confirmed':
      case 'paid':
        return 'Payment Confirmed';
      case 'payment_processing':
        return 'Payment Processing';
      case 'payment_failed':
        return 'Payment Failed';
      case 'payment_expired':
        return 'Payment Expired';
      case 'initial_payment_expired':
        return 'Payment window expired';
      case 'payment_refunded':
        return 'Payment Refunded';
      case 'in_progress':
        return 'Service Started';
      case 'completed':
        return 'Booking Completed';
      case 'cancelled':
        return 'Booking Cancelled';
      default:
        return 'Booking Update';
    }
  }

  String get title => resolveTitle(data);

  String get description {
    final storedDescription = data['description']?.toString().trim();
    if (storedDescription != null && storedDescription.isNotEmpty) {
      return storedDescription;
    }

    final storedMessage = data['message']?.toString().trim();
    if (storedMessage != null && storedMessage.isNotEmpty) {
      return storedMessage;
    }

    switch (type) {
      case 'booking_submitted':
      case 'submitted':
        return 'Your booking request was submitted for provider review.';
      case 'provider_accepted':
      case 'accepted':
        return 'The provider accepted your booking request.';
      case 'provider_rejected':
      case 'rejected':
        return 'The provider was unable to accept your booking request.';
      case 'payment_confirmed':
      case 'paid':
        return 'Your payment was successfully confirmed.';
      case 'payment_processing':
        return 'Your payment is being verified.';
      case 'payment_failed':
        return 'The payment could not be completed.';
      case 'payment_expired':
        return 'The payment window expired before confirmation.';
      case 'initial_payment_expired':
        return 'The original initial-payment deadline passed without any recorded payment attempt.';
      case 'payment_refunded':
        return 'A refund update was recorded for this booking.';
      case 'in_progress':
        return 'The provider started delivering the booked service.';
      case 'completed':
        return 'The booked service was marked as completed.';
      case 'cancelled':
        return 'The booking was cancelled.';
      default:
        return '';
    }
  }

  String get formattedDate {
    final value = createdAt;
    if (value is! Timestamp) {
      return '';
    }

    final date = value.toDate();
    final hour = date.hour % 12 == 0 ? 12 : date.hour % 12;
    final minute = date.minute.toString().padLeft(2, '0');
    final period = date.hour >= 12 ? 'PM' : 'AM';

    return '${date.month}/${date.day}/${date.year} '
        '$hour:$minute $period';
  }

  bool get isCompleted {
    const progressedStatuses = <String>{
      'pending',
      'pending_provider_approval',
      'accepted',
      'waiting_payment',
      'waiting_for_down_payment',
      'payment_processing',
      'confirmed',
      'in_progress',
      'completed',
    };

    const progressedTypes = <String>{
      'booking_submitted',
      'submitted',
      'provider_accepted',
      'accepted',
      'payment_confirmed',
      'paid',
      'payment_processing',
      'in_progress',
      'completed',
    };

    return progressedStatuses.contains(status) ||
        progressedTypes.contains(type);
  }

  bool get isFailure {
    const failureStatuses = <String>{'rejected', 'cancelled', 'expired'};
    const failureTypes = <String>{
      'provider_rejected',
      'rejected',
      'payment_failed',
      'payment_expired',
      'initial_payment_expired',
      'cancelled',
    };

    return failureStatuses.contains(status) || failureTypes.contains(type);
  }

  @override
  Widget build(BuildContext context) {
    final markerColor = isFailure
        ? AppColors.error
        : isCompleted
        ? AppColors.success
        : AppColors.secondaryTextAccessible;

    final markerBackground = isFailure
        ? AppColors.errorSubtle
        : isCompleted
        ? AppColors.successSubtle
        : AppColors.surfaceMuted;

    return IntrinsicHeight(
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SizedBox(
            width: 38,
            child: Column(
              children: [
                Container(
                  width: 32,
                  height: 32,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: markerBackground,
                    shape: BoxShape.circle,
                    border: Border.all(color: markerColor),
                  ),
                  child: Icon(
                    isFailure
                        ? Icons.close_rounded
                        : isCompleted
                        ? Icons.check_rounded
                        : Icons.circle_outlined,
                    color: markerColor,
                    size: 17,
                  ),
                ),
                if (showConnector)
                  Expanded(
                    child: Container(
                      width: 2,
                      margin: const EdgeInsets.symmetric(vertical: 5),
                      color: AppColors.border,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: AppSpacing.sm),
          Expanded(
            child: Padding(
              padding: EdgeInsets.only(
                bottom: showConnector ? AppSpacing.lg : 0,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: AppTypography.label.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  if (description.isNotEmpty) ...[
                    const SizedBox(height: AppSpacing.xxs),
                    Text(
                      description,
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.4,
                      ),
                    ),
                  ],
                  if (formattedDate.isNotEmpty) ...[
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      formattedDate,
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class EventDetailsCard extends StatelessWidget {
  const EventDetailsCard({required this.booking, super.key});

  final BookingModel booking;

  String get formattedDate {
    final date = booking.eventDate;

    if (date == null) {
      return 'No date';
    }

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

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _CardHeading(
            icon: Icons.event_outlined,
            title: 'Event Details',
          ),

          const SizedBox(height: AppSpacing.lg),

          _DetailRow(
            icon: Icons.storefront_outlined,
            label: 'Provider',
            value: booking.providerBusinessName,
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.inventory_2_outlined,
            label: 'Package',
            value: booking.packageName,
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.celebration_outlined,
            label: 'Event type',
            value: booking.eventType,
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.calendar_today_outlined,
            label: 'Date',
            value: formattedDate,
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.schedule_rounded,
            label: booking.eventEndTime.trim().isEmpty
                ? 'Estimated Drop-Off Time'
                : 'Time',
            value: booking.eventEndTime.trim().isEmpty
                ? booking.eventTime
                : '${booking.eventTime} – ${booking.eventEndTime}',
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.groups_outlined,
            label: 'Guests',
            value: '${booking.guestCount}',
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.location_city_outlined,
            label: 'Location',
            value: booking.eventLocation,
          ),

          const _CardDivider(),

          _DetailRow(
            icon: Icons.location_on_outlined,
            label: 'Address',
            value: booking.eventAddress,
          ),
        ],
      ),
    );
  }
}

class PaymentDetailsCard extends StatefulWidget {
  const PaymentDetailsCard({
    required this.booking,
    this.paymentRequestsFuture,
    super.key,
  });

  final BookingModel booking;
  final Future<List<CustomerProviderPaymentRequest>>? paymentRequestsFuture;

  @override
  State<PaymentDetailsCard> createState() => _PaymentDetailsCardState();
}

class _PaymentDetailsCardState extends State<PaymentDetailsCard> {
  late Future<List<CustomerProviderPaymentRequest>> _paymentRequests;

  BookingModel get booking => widget.booking;

  @override
  void initState() {
    super.initState();
    _paymentRequests = widget.paymentRequestsFuture ?? _loadPaymentRequests();
  }

  @override
  void didUpdateWidget(covariant PaymentDetailsCard oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (oldWidget.paymentRequestsFuture != widget.paymentRequestsFuture) {
      _paymentRequests =
          widget.paymentRequestsFuture ?? _loadPaymentRequests();
      return;
    }

    if (oldWidget.booking.id != booking.id ||
        oldWidget.booking.status != booking.status ||
        oldWidget.booking.paymentStatus != booking.paymentStatus ||
        oldWidget.booking.updatedAt != booking.updatedAt) {
      _paymentRequests = _loadPaymentRequests();
    }
  }

  Future<List<CustomerProviderPaymentRequest>> _loadPaymentRequests() {
    if (booking.providerRequestIds.isEmpty) {
      return Future.value(const <CustomerProviderPaymentRequest>[]);
    }

    return FeastaRepository().customerPaymentRequests(booking: booking);
  }

  double? _customerPaidServiceFee(
    List<CustomerProviderPaymentRequest> requests,
  ) {
    final model = booking.lifecycleData['platformCommissionModel']?.toString();
    final rawFee = booking.lifecycleData['platformFeeInCentavos'];
    if (model == 'customer_paid_flat_v1' && rawFee is num && rawFee > 0) {
      return rawFee.toDouble() / 100;
    }
    var sumCentavos = 0;
    for (final request in requests) {
      if (request.isCustomerPaidFee &&
          request.serviceChargeInCentavos != null &&
          request.serviceChargeInCentavos! > 0) {
        sumCentavos += request.serviceChargeInCentavos!;
      }
    }
    return sumCentavos > 0 ? sumCentavos / 100 : null;
  }

  int? _customerPaidServiceFeeRateBps(
    List<CustomerProviderPaymentRequest> requests,
  ) {
    final rawRate = booking.lifecycleData['platformCommissionRateBps'];
    if (rawRate is num &&
        rawRate.isFinite &&
        rawRate > 0 &&
        rawRate == rawRate.truncateToDouble()) {
      return rawRate.toInt();
    }
    for (final request in requests) {
      if (request.isCustomerPaidFee &&
          request.platformCommissionRateBps != null &&
          request.platformCommissionRateBps! > 0) {
        return request.platformCommissionRateBps;
      }
    }
    return null;
  }

  String _serviceFeeLabel(List<CustomerProviderPaymentRequest> requests) {
    final rateBps = _customerPaidServiceFeeRateBps(requests);
    if (rateBps == null) {
      return 'FEASTA service fee';
    }
    final percent = rateBps / 100;
    final formatted = rateBps % 100 == 0
        ? '${percent.toInt()}'
        : percent
              .toStringAsFixed(2)
              .replaceFirst(RegExp(r'0+$'), '')
              .replaceFirst(RegExp(r'\.$'), '');
    return 'FEASTA service fee ($formatted%)';
  }

  List<Widget> _initialPaymentStatusNotices(
    BuildContext context,
    List<CustomerProviderPaymentRequest> requests,
  ) {
    final notices = <Widget>[];
    final hideDeadlineReminder = const {
      'cancelled',
      'expired',
    }.contains(booking.status);
    final deadlineRequests = hideDeadlineReminder
        ? const <CustomerProviderPaymentRequest>[]
        : requests
              .where((request) => request.showInitialPaymentDeadlineReminder)
              .toList(growable: false);
    final expiredRequests = requests
        .where((request) => request.initialPaymentExpired)
        .toList(growable: false);
    final reviewRequests = requests
        .where((request) => request.initialPaymentReview)
        .toList(growable: false);

    if (deadlineRequests.length == 1) {
      final deadlineLabel =
          deadlineRequests.single.initialPaymentDeadline!.manilaDisplayLabel;
      if (deadlineLabel != null) {
        notices.add(
          Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.sm),
            padding: const EdgeInsets.all(AppSpacing.sm + 2),
            decoration: BoxDecoration(
              color: AppColors.warningSubtle,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: AppColors.warningBorder.withValues(alpha: 0.45),
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.only(top: 2),
                  child: Icon(
                    Icons.schedule_rounded,
                    size: 18,
                    color: AppColors.warning,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Initial payment deadline',
                        style: AppTypography.label.copyWith(
                          color: AppColors.mainText,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        deadlineLabel,
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.mainText,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Complete your initial payment before this deadline to keep your reservation.',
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
        );
      }
    } else if (deadlineRequests.length > 1) {
      notices.add(
        Container(
          margin: const EdgeInsets.only(bottom: AppSpacing.sm),
          padding: const EdgeInsets.all(AppSpacing.sm + 2),
          decoration: BoxDecoration(
            color: AppColors.warningSubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
            border: Border.all(
              color: AppColors.warningBorder.withValues(alpha: 0.45),
            ),
          ),
          child: Text(
            'Each booked service has its own payment deadline. Open Manage Payments to review the deadlines.',
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.mainText,
              height: 1.4,
            ),
          ),
        ),
      );
    }

    if (expiredRequests.isNotEmpty) {
      notices.add(
        Semantics(
          liveRegion: true,
          child: Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.sm),
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: AppColors.errorSubtle,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: AppColors.error.withValues(alpha: 0.25),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Payment expired — Submit a new booking request',
                  style: AppTypography.label.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'The previous reservation is no longer valid. A new request is subject to current availability, prices and policies.',
                  style: AppTypography.bodySmall.copyWith(
                    color: AppColors.mainText,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: AppSpacing.sm),
                FeastaSecondaryButton(
                  label: 'Submit a new booking request',
                  icon: const Icon(Icons.search_rounded),
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) => const CustomerSearchScreen(),
                      ),
                    );
                  },
                ),
              ],
            ),
          ),
        ),
      );
    }

    if (reviewRequests.isNotEmpty) {
      notices.add(
        Semantics(
          liveRegion: true,
          child: Container(
            margin: const EdgeInsets.only(bottom: AppSpacing.sm),
            padding: const EdgeInsets.all(AppSpacing.md),
            decoration: BoxDecoration(
              color: AppColors.warningSubtle,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: AppColors.warningBorder.withValues(alpha: 0.45),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Payment verification required — Contact support',
                  style: AppTypography.label.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'FEASTA must verify the original reservation and payment records. Do not start another payment for this request.',
                  style: AppTypography.bodySmall.copyWith(
                    color: AppColors.mainText,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }

    return notices;
  }

  String _statusFromSnapshot(
    AsyncSnapshot<List<CustomerProviderPaymentRequest>> snapshot,
  ) {
    if (snapshot.hasError) {
      return booking.paymentStatus;
    }

    final requests = snapshot.data;
    if (requests == null) {
      return booking.paymentStatus;
    }

    return aggregateCustomerPaymentStatus(
      bookingPaymentStatus: booking.paymentStatus,
      providerPaymentStatuses: requests.map((request) => request.paymentStatus),
    );
  }

  String _formatManilaDeadline(BuildContext context, DateTime deadline) {
    final manila = deadline.toUtc().add(const Duration(hours: 8));
    final labels = MaterialLocalizations.of(context);
    final date = labels.formatMediumDate(manila);
    final time = labels.formatTimeOfDay(TimeOfDay.fromDateTime(manila));
    return '$date $time PHT';
  }

  Widget _buildLivePaymentSection(
    BuildContext context,
    CustomerProviderPaymentRequest request,
  ) {
    final sections = <Widget>[];
    final arrangedAccepted = request.hasAcceptedArrangement;
    final flexibleArranged = request.arrangedPayment?.isFlexible == true;

    if (request.isPaymentProcessing) {
      sections.add(
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppSpacing.sm + 2),
          decoration: BoxDecoration(
            color: AppColors.infoSubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
            border: Border.all(color: AppColors.info.withValues(alpha: 0.25)),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Payment processing',
                style: AppTypography.label.copyWith(
                  color: AppColors.info,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 2),
              Text(
                'Your payment is being confirmed. You cannot start another payment yet.',
                style: AppTypography.caption.copyWith(
                  color: AppColors.mainText,
                  height: 1.4,
                ),
              ),
            ],
          ),
        ),
      );
    }

    if (request.hasSettledPartialBalance) {
      final settled = (request.grossSettledAmountInCentavos ?? 0) / 100;
      final outstanding = (request.outstandingAmountInCentavos ?? 0) / 100;
      sections.add(
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppSpacing.sm + 2),
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
            border: Border.all(
              color: AppColors.primary.withValues(alpha: 0.2),
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Payment progress',
                style: AppTypography.label.copyWith(
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: AppSpacing.xs + 2),
              _PriceRow(label: 'Amount paid', amount: settled),
              const SizedBox(height: AppSpacing.xs + 2),
              _PriceRow(
                label: 'Remaining balance',
                amount: outstanding,
                accent: true,
              ),
              if (flexibleArranged) ...[
                const SizedBox(height: AppSpacing.xs + 2),
                const _TermsMetaRow(
                  label: 'Balance schedule',
                  value: 'Flexible — pay online or directly',
                ),
              ] else if (request.remainingBalanceDueAt != null) ...[
                const SizedBox(height: AppSpacing.xs + 2),
                _TermsMetaRow(
                  label: 'Balance due',
                  value: _formatManilaDeadline(
                    context,
                    request.remainingBalanceDueAt!,
                  ),
                ),
              ],
            ],
          ),
        ),
      );
    } else if (request.isFullySettled) {
      final settled = (request.grossSettledAmountInCentavos ?? 0) / 100;
      sections.add(
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(AppSpacing.sm + 2),
          decoration: BoxDecoration(
            color: AppColors.successSubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
            border: Border.all(
              color: AppColors.success.withValues(alpha: 0.25),
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _PriceRow(label: 'Amount paid', amount: settled, accent: true),
              const SizedBox(height: AppSpacing.xs + 2),
              const _PriceRow(label: 'Remaining balance', amount: 0),
              const SizedBox(height: AppSpacing.xs),
              Text(
                'Paid in full — no remaining balance.',
                style: AppTypography.caption.copyWith(
                  color: AppColors.success,
                  fontWeight: FontWeight.w700,
                  height: 1.35,
                ),
              ),
            ],
          ),
        ),
      );
    } else if (!request.isPaymentProcessing && request.canStartCheckout) {
      if (request.isOnlyFullPaymentRequired) {
        final fullOption = request.fullCheckoutOption!;
        sections.add(
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.sm + 2),
            decoration: BoxDecoration(
              color: AppColors.primarySubtle,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: AppColors.primary.withValues(alpha: 0.2),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Full payment required',
                  style: AppTypography.label.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
                _PriceRow(
                  label: 'Full payment',
                  amount: fullOption.amount,
                  accent: true,
                ),
                if (request.initialPaymentExplanation != null) ...[
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    request.initialPaymentExplanation!,
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.4,
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.xs),
                Text(
                  'Open Manage Payments below to complete payment.',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        );
      } else {
        final minimum = request.minimumCheckoutOption;
        final full = request.fullCheckoutOption;
        final prospectiveBalance = minimum != null
            ? ((booking.totalAmount - minimum.amount) > 0
                  ? booking.totalAmount - minimum.amount
                  : 0.0)
            : null;

        sections.add(
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(AppSpacing.sm + 2),
            decoration: BoxDecoration(
              color: AppColors.primarySubtle,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: AppColors.primary.withValues(alpha: 0.2),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Available payment options',
                  style: AppTypography.label.copyWith(
                    color: AppColors.primaryStrong,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                if (minimum != null) ...[
                  const SizedBox(height: AppSpacing.sm),
                  _PriceRow(
                    label: arrangedAccepted ? 'Arranged deposit' : 'Deposit',
                    amount: minimum.amount,
                    accent: true,
                  ),
                  if (prospectiveBalance != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      'Remaining after payment: ${FeastaPriceFormatter.format(prospectiveBalance)}'
                      '${request.isCustomerPaidFee ? ' (₱0.00 FEASTA fee)' : ''}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.35,
                      ),
                    ),
                  ],
                  if (flexibleArranged) ...[
                    const SizedBox(height: 2),
                    Text(
                      'Balance schedule: Flexible — pay online or directly',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.35,
                      ),
                    ),
                  ] else if (request.remainingBalanceDueAt != null) ...[
                    const SizedBox(height: 2),
                    Text(
                      'Balance due: ${_formatManilaDeadline(context, request.remainingBalanceDueAt!)}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.35,
                      ),
                    ),
                  ],
                ],
                if (request.canPayCustomAmount) ...[
                  const SizedBox(height: AppSpacing.sm),
                  _TermsMetaRow(
                    label: 'Custom amount',
                    value:
                        '${FeastaPriceFormatter.format(request.customPaymentMinInCentavos! / 100)} – ${FeastaPriceFormatter.format(request.customPaymentMaxInCentavos! / 100)}',
                    emphasizeValue: true,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Pay any amount between the required deposit and full payment.',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.35,
                    ),
                  ),
                ],
                if (full != null) ...[
                  const SizedBox(height: AppSpacing.sm),
                  _PriceRow(label: 'Full payment', amount: full.amount),
                  const SizedBox(height: 2),
                  Text(
                    'Settle the entire booking now with no remaining balance.',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.35,
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.sm),
                Text(
                  'Open Manage Payments below to choose an option and pay.',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        );
      }
    }

    if (sections.isEmpty) {
      return const SizedBox.shrink();
    }

    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var index = 0; index < sections.length; index++) ...[
            sections[index],
            if (index < sections.length - 1)
              const SizedBox(height: AppSpacing.sm),
          ],
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: FutureBuilder<List<CustomerProviderPaymentRequest>>(
        future: _paymentRequests,
        builder: (context, snapshot) {
          final requests =
              snapshot.data ?? const <CustomerProviderPaymentRequest>[];
          final singleRequest = requests.length == 1 ? requests.single : null;
          final serviceFee = _customerPaidServiceFee(requests);
          final primaryDueOption =
              singleRequest != null && singleRequest.canStartCheckout
              ? singleRequest.primaryDueOption
              : null;
          final primaryDueLabel =
              singleRequest != null && singleRequest.canStartCheckout
              ? singleRequest.primaryDueLabel
              : null;

          CustomerProviderPaymentRequest? receiptRequest;
          for (final request in requests) {
            if (request.canViewPaymentReceipt) {
              receiptRequest = request;
              break;
            }
          }

          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Expanded(
                    child: _CardHeading(
                      icon: Icons.payments_outlined,
                      title: 'Payment Details',
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  _PaymentStatusBadge(status: _statusFromSnapshot(snapshot)),
                ],
              ),

              const SizedBox(height: AppSpacing.md),

              _PriceRow(label: 'Package price', amount: booking.packagePrice),

              const SizedBox(height: AppSpacing.xs + 2),

              _PriceRow(label: 'Add-ons', amount: booking.addOnsTotal),

              if (serviceFee != null && serviceFee > 0) ...[
                const SizedBox(height: AppSpacing.xs + 2),
                _PriceRow(
                  label: _serviceFeeLabel(requests),
                  amount: serviceFee,
                ),
              ],

              const Padding(
                padding: EdgeInsets.symmetric(vertical: AppSpacing.sm + 2),
                child: Divider(height: 1, color: AppColors.border),
              ),

              _PriceRow(
                label: 'Total amount',
                amount: booking.totalAmount,
                emphasized: true,
              ),

              if (primaryDueOption != null && primaryDueLabel != null) ...[
                const SizedBox(height: AppSpacing.xs + 2),
                _PriceRow(
                  label: primaryDueLabel,
                  amount: primaryDueOption.amount,
                  accent: true,
                ),
              ],

              if (singleRequest != null)
                _buildLivePaymentSection(context, singleRequest),

              if ((snapshot.hasData && requests.isNotEmpty) ||
                  receiptRequest != null) ...[
                const SizedBox(height: AppSpacing.md),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (snapshot.hasData && requests.isNotEmpty) ...[
                      ..._initialPaymentStatusNotices(context, requests),
                      for (var index = 0; index < requests.length; index++) ...[
                        if (requests[index].discountSnapshot != null)
                          Container(
                            margin: const EdgeInsets.only(
                              bottom: AppSpacing.sm,
                            ),
                            padding: const EdgeInsets.all(AppSpacing.sm),
                            decoration: BoxDecoration(
                              color: AppColors.primarySubtle,
                              borderRadius: BorderRadius.circular(
                                AppRadius.medium,
                              ),
                              border: Border.all(
                                color: AppColors.primary.withValues(alpha: 0.2),
                              ),
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  mainAxisAlignment:
                                      MainAxisAlignment.spaceBetween,
                                  children: [
                                    Expanded(
                                      child: Text(
                                        requests[index]
                                                    .discountSnapshot!
                                                    .items
                                                    .length ==
                                                1
                                            ? 'Promo applied: ${requests[index].discountSnapshot!.items.first.title}'
                                            : '${requests[index].discountSnapshot!.items.length} promos applied',
                                        style: AppTypography.caption.copyWith(
                                          color: AppColors.primaryStrong,
                                          fontWeight: FontWeight.w800,
                                        ),
                                      ),
                                    ),
                                    Text(
                                      '-${FeastaPriceFormatter.format(requests[index].discountSnapshot!.totalDiscountInCentavos / 100)}',
                                      style: AppTypography.caption.copyWith(
                                        color: AppColors.primaryStrong,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'Original subtotal: ${FeastaPriceFormatter.format(requests[index].discountSnapshot!.originalServiceSubtotalInCentavos / 100)} · Discounted: ${FeastaPriceFormatter.format(requests[index].discountSnapshot!.discountedServiceSubtotalInCentavos / 100)}',
                                  style: AppTypography.caption.copyWith(
                                    color: AppColors.secondaryTextAccessible,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        if (requests[index].arrangedPayment != null)
                          _ArrangedPaymentCard(
                            key: ValueKey(requests[index].arrangedPayment!.id),
                            request: requests[index],
                            reload: () => setState(
                              () => _paymentRequests = _loadPaymentRequests(),
                            ),
                          ),
                        CustomerPaymentTaxBreakdown(
                          request: requests[index],
                          compact: true,
                        ),
                        if (index < requests.length - 1)
                          const SizedBox(height: AppSpacing.sm),
                      ],
                    ],
                    if (receiptRequest != null) ...[
                      const SizedBox(height: AppSpacing.md),
                      FeastaSecondaryButton(
                        label: 'View payment receipt',
                        icon: const Icon(Icons.receipt_long_outlined),
                        onPressed: () {
                          Navigator.push(
                            context,
                            MaterialPageRoute<void>(
                              builder: (_) => CustomerPaymentReceiptScreen(
                                bookingId: booking.id,
                                providerRequestId: receiptRequest!.id,
                              ),
                            ),
                          );
                        },
                      ),
                    ],
                  ],
                ),
              ],
            ],
          );
        },
      ),
    );
  }
}

class _ArrangedPaymentCard extends StatefulWidget {
  const _ArrangedPaymentCard({super.key, required this.request, required this.reload});
  final CustomerProviderPaymentRequest request;
  final VoidCallback reload;

  @override
  State<_ArrangedPaymentCard> createState() => _ArrangedPaymentCardState();
}

class _ArrangedPaymentCardState extends State<_ArrangedPaymentCard> {
  bool _busy = false;
  String? _error;

  Future<void> _respond(CustomerArrangedPayment offer, bool accept) async {
    if (_busy) return;
    setState(() { _busy = true; _error = null; });
    try {
      await FirebaseFunctions.instanceFor(region: 'asia-southeast1')
          .httpsCallable('acceptProviderRequest').call({
        'providerRequestId': widget.request.id,
        'offerId': offer.id,
        'action': accept ? 'acceptArrangement' : 'declineArrangement',
      });
      if (mounted) widget.reload();
    } on FirebaseFunctionsException catch (error) {
      if (mounted) setState(() => _error = error.message ?? 'Could not respond to the offer.');
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not respond to the offer.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  String _formatCentavos(int centavos) {
    final pesos = centavos ~/ 100;
    final rem = (centavos % 100).toString().padLeft(2, '0');
    final digits = pesos.toString();
    final buffer = StringBuffer();
    for (var i = 0; i < digits.length; i++) {
      if (i > 0 && (digits.length - i) % 3 == 0) buffer.write(',');
      buffer.write(digits[i]);
    }
    return '₱$buffer.$rem';
  }

  String _formatManilaDateTime(DateTime value) {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ];
    final manila = value.toUtc().add(const Duration(hours: 8));
    final hour12 = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
    final minute = manila.minute.toString().padLeft(2, '0');
    final meridiem = manila.hour < 12 ? 'AM' : 'PM';
    return '${months[manila.month - 1]} ${manila.day}, ${manila.year} $hour12:$minute $meridiem';
  }

  @override
  Widget build(BuildContext context) {
    final offer = widget.request.arrangedPayment!;
    final pending = offer.status == 'offered' &&
        widget.request.status == 'pending' &&
        (offer.schemaVersion == 1
            ? (offer.initialDue != null && DateTime.now().isBefore(offer.initialDue!))
            : true);
    if (!pending && offer.status != 'accepted') return const SizedBox.shrink();
    final hasFeeBreakdown =
        offer.schemaVersion == 2 &&
        offer.serviceDeposit != null &&
        offer.platformFee != null &&
        offer.platformFee! > 0;
    final firstPaymentLine = offer.schemaVersion == 1 && offer.initialDue != null
        ? 'First payment: ${_formatCentavos(offer.upfront)} by ${_formatManilaDateTime(offer.initialDue!)} (Manila time)'
        : hasFeeBreakdown
            ? 'First payment: ${_formatCentavos(offer.upfront)} (${_formatCentavos(offer.serviceDeposit!)} deposit + ${_formatCentavos(offer.platformFee!)} FEASTA service fee)'
            : 'First payment: ${_formatCentavos(offer.upfront)}';
    final balanceLine = offer.schemaVersion == 1 && offer.balanceDue != null
        ? 'Remaining balance: ${_formatCentavos(offer.balance)} by ${_formatManilaDateTime(offer.balanceDue!)} (Manila time)'
        : offer.balanceSchedule == 'flexible'
            ? 'Remaining balance: ${_formatCentavos(offer.balance)} — Flexible (pay online anytime or directly with your caterer${hasFeeBreakdown ? ', ₱0.00 FEASTA fee' : ''})'
            : 'Remaining balance: ${_formatCentavos(offer.balance)} — Due 24 hours before the event${hasFeeBreakdown ? ' (₱0.00 FEASTA fee)' : ''}';
    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
      child: FeastaCard(
        padding: const EdgeInsets.all(AppSpacing.md),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              pending ? 'Arranged payment offer' : 'Arranged payment accepted',
              style: AppTypography.cardTitle,
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              firstPaymentLine,
              style: AppTypography.bodySmall,
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              balanceLine,
              style: AppTypography.bodySmall,
            ),
            if (pending) ...[
              const SizedBox(height: AppSpacing.sm),
              Text(
                'Accepting locks in these arranged payment terms so you can pay the first payment through FEASTA. Your booking is confirmed once the first payment clears.',
                style: AppTypography.bodySmall.copyWith(
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
              Wrap(
                spacing: AppSpacing.sm,
                runSpacing: AppSpacing.xs,
                children: [
                  TextButton(
                    onPressed: _busy ? null : () => _respond(offer, false),
                    child: const Text('Decline offer'),
                  ),
                  FilledButton(
                    onPressed: _busy ? null : () => _respond(offer, true),
                    child: Text(_busy ? 'Saving…' : 'Accept payment terms'),
                  ),
                ],
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: AppSpacing.xs),
              Text(
                _error!,
                style: AppTypography.bodySmall.copyWith(color: AppColors.error),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class BookingAddOnsCard extends StatelessWidget {
  const BookingAddOnsCard({required this.booking, super.key});

  final BookingModel booking;

  List<Map<String, dynamic>> get cateringProviderAddOns {
    return booking.selectedAddOns
        .where((addon) => addon['source'] == 'catering_provider')
        .toList();
  }

  List<Map<String, dynamic>> get marketplaceAddOns {
    return booking.selectedAddOns
        .where((addon) => addon['source'] == 'feasta_addon_provider')
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final marketplace = marketplaceAddOns;

    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const _CardHeading(
            icon: Icons.add_circle_outline_rounded,
            title: 'Add-ons',
          ),

          const SizedBox(height: AppSpacing.lg),

          _AddOnGroup(
            title: 'Caterer add-ons',
            addOns: cateringProviderAddOns,
            emptyText: 'No caterer add-ons selected.',
          ),

          const SizedBox(height: AppSpacing.lg),

          if (marketplace.isEmpty)
            _MarketplaceAddOnGroup(
              booking: booking,
              addOns: marketplace,
              requests: const <AddonRequestModel>[],
            )
          else
            StreamBuilder<List<AddonRequestModel>>(
              stream: FeastaRepository().addonRequestsByBooking(booking.id),
              builder: (context, snapshot) {
                return _MarketplaceAddOnGroup(
                  booking: booking,
                  addOns: marketplace,
                  requests: snapshot.data ?? const <AddonRequestModel>[],
                );
              },
            ),

          if (booking.willArrangeOwnAddOns) ...[
            const SizedBox(height: AppSpacing.lg),
            const Divider(height: 1, color: AppColors.border),
            const SizedBox(height: AppSpacing.lg),
            Text(
              'Customer-arranged add-ons',
              style: AppTypography.cardTitle.copyWith(
                color: AppColors.mainText,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              booking.customerArrangedAddOnsNote.isEmpty
                  ? 'You will arrange your own add-ons.'
                  : booking.customerArrangedAddOnsNote,
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.secondaryTextAccessible,
                height: 1.4,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _AddOnGroup extends StatelessWidget {
  const _AddOnGroup({
    required this.title,
    required this.addOns,
    required this.emptyText,
  });

  final String title;
  final List<Map<String, dynamic>> addOns;
  final String emptyText;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: AppTypography.cardTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),

        const SizedBox(height: AppSpacing.sm),

        if (addOns.isEmpty)
          Text(
            emptyText,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          )
        else
          for (var index = 0; index < addOns.length; index++) ...[
            _SimpleAddOnRow(addOn: addOns[index]),
            if (index != addOns.length - 1)
              const Divider(height: AppSpacing.lg, color: AppColors.border),
          ],
      ],
    );
  }
}

class _SimpleAddOnRow extends StatelessWidget {
  const _SimpleAddOnRow({required this.addOn});

  final Map<String, dynamic> addOn;

  @override
  Widget build(BuildContext context) {
    final name = addOn['name']?.toString() ?? 'Add-on';

    final providerBusinessName =
        addOn['providerBusinessName']?.toString() ?? '';

    final rawPrice = addOn['price'];

    final price = rawPrice is num ? rawPrice.toDouble() : 0.0;

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 38,
          height: 38,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
          ),
          child: const Icon(
            Icons.add_rounded,
            color: AppColors.primaryStrong,
            size: AppSizes.iconSmall,
          ),
        ),

        const SizedBox(width: AppSpacing.sm),

        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                name,
                style: AppTypography.label.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w800,
                ),
              ),
              if (providerBusinessName.trim().isNotEmpty) ...[
                const SizedBox(height: AppSpacing.xxs),
                Text(
                  providerBusinessName,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                  ),
                ),
              ],
            ],
          ),
        ),

        const SizedBox(width: AppSpacing.sm),

        FeastaPriceText(
          amount: price,
          decimalDigits: 0,
          semanticLabel: '$name add-on price',
          style: AppTypography.label.copyWith(
            color: AppColors.primaryStrong,
            fontWeight: FontWeight.w900,
          ),
        ),
      ],
    );
  }
}

class _MarketplaceAddOnGroup extends StatelessWidget {
  const _MarketplaceAddOnGroup({
    required this.booking,
    required this.addOns,
    required this.requests,
  });

  final BookingModel booking;

  final List<Map<String, dynamic>> addOns;

  final List<AddonRequestModel> requests;

  AddonRequestModel? requestForAddon(Map<String, dynamic> addon) {
    final addonId = addon['addonId']?.toString() ?? '';

    for (final request in requests) {
      if (request.addonId == addonId) {
        return request;
      }
    }

    return null;
  }

  String statusLabel(String status) {
    switch (status) {
      case AddonRequestStatus.pending:
        return 'Pending';

      case AddonRequestStatus.accepted:
        return 'Accepted';

      case AddonRequestStatus.rejected:
        return 'Rejected';

      case AddonRequestStatus.completed:
        return 'Completed';

      case AddonRequestStatus.cancelled:
        return 'Cancelled';

      default:
        return status;
    }
  }

  String paymentStatusLabel(String status) {
    switch (status) {
      case 'unpaid':
        return 'Unpaid';

      case 'waiting_payment':
        return 'Waiting for Payment';

      case 'paid':
        return 'Paid';

      case 'cancelled':
        return 'Cancelled';

      case 'refund_review':
        return 'Refund Review';

      case 'refunded':
        return 'Refunded';

      default:
        return status;
    }
  }

  Color statusColor(String status) {
    switch (status) {
      case AddonRequestStatus.accepted:
      case AddonRequestStatus.completed:
        return AppColors.success;

      case AddonRequestStatus.rejected:
      case AddonRequestStatus.cancelled:
        return AppColors.error;

      default:
        return AppColors.primaryStrong;
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'FEASTA Marketplace',
          style: AppTypography.cardTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),

        const SizedBox(height: AppSpacing.sm),

        if (addOns.isEmpty)
          Text(
            'No marketplace add-ons selected.',
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          )
        else
          for (var index = 0; index < addOns.length; index++) ...[
            _MarketplaceAddOnCard(
              booking: booking,
              addOn: addOns[index],
              request: requestForAddon(addOns[index]),
              statusLabel: statusLabel,
              paymentStatusLabel: paymentStatusLabel,
              statusColor: statusColor,
            ),
            if (index != addOns.length - 1)
              const SizedBox(height: AppSpacing.sm),
          ],
      ],
    );
  }
}

class _MarketplaceAddOnCard extends StatelessWidget {
  const _MarketplaceAddOnCard({
    required this.booking,
    required this.addOn,
    required this.request,
    required this.statusLabel,
    required this.paymentStatusLabel,
    required this.statusColor,
  });

  final BookingModel booking;

  final Map<String, dynamic> addOn;

  final AddonRequestModel? request;

  final String Function(String) statusLabel;

  final String Function(String) paymentStatusLabel;

  final Color Function(String) statusColor;

  @override
  Widget build(BuildContext context) {
    final name = addOn['name']?.toString() ?? 'Add-on';

    final providerBusinessName =
        addOn['providerBusinessName']?.toString() ?? '';

    final rawPrice = addOn['price'];

    final price = rawPrice is num ? rawPrice.toDouble() : 0.0;

    final status = request?.status ?? AddonRequestStatus.pending;

    final paymentStatus = request?.paymentStatus ?? 'unpaid';

    final linkStatus = request?.linkStatus ?? AddonLinkStatus.active;

    final canPayAddon =
        request != null &&
        booking.status == BookingStatus.confirmed &&
        request!.status == AddonRequestStatus.accepted &&
        request!.paymentStatus == 'waiting_payment' &&
        linkStatus != AddonLinkStatus.awaitingCustomerRecoverySelection &&
        linkStatus != AddonLinkStatus.cancelledDueToMainBookingFailed;

    final color = statusColor(status);

    return Container(
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.surfaceMuted,
        borderRadius: BorderRadius.circular(AppRadius.large),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      style: AppTypography.label.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    if (providerBusinessName.trim().isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.xxs),
                      Text(
                        providerBusinessName,
                        style: AppTypography.caption.copyWith(
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ],
                  ],
                ),
              ),

              const SizedBox(width: AppSpacing.sm),

              FeastaPriceText(
                amount: price,
                decimalDigits: 0,
                semanticLabel: '$name add-on price',
                style: AppTypography.label.copyWith(
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ],
          ),

          const SizedBox(height: AppSpacing.sm),

          Wrap(
            spacing: AppSpacing.xs,
            runSpacing: AppSpacing.xs,
            children: [
              _CompactStatusBadge(label: statusLabel(status), color: color),
              _CompactStatusBadge(
                label: 'Payment: ${paymentStatusLabel(paymentStatus)}',
                color: paymentStatus == 'paid'
                    ? AppColors.success
                    : AppColors.secondaryTextAccessible,
              ),
            ],
          ),

          if (request?.rejectedReason != null &&
              request!.rejectedReason!.trim().isNotEmpty) ...[
            const SizedBox(height: AppSpacing.sm),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: BoxDecoration(
                color: AppColors.errorSubtle,
                borderRadius: BorderRadius.circular(AppRadius.medium),
              ),
              child: Text(
                'Reason: ${request!.rejectedReason}',
                style: AppTypography.bodySmall.copyWith(
                  color: AppColors.error,
                  height: 1.4,
                ),
              ),
            ),
          ],

          if (canPayAddon) ...[
            const SizedBox(height: AppSpacing.md),
            FeastaPrimaryButton(
              label: 'Pay Add-on Service',
              icon: const Icon(Icons.payment_rounded),
              onPressed: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => AddonPaymentRequiredScreen(
                      booking: booking,
                      addonRequest: request!,
                    ),
                  ),
                );
              },
            ),
          ],
        ],
      ),
    );
  }
}

class ActionButtons extends StatefulWidget {
  const ActionButtons({
    required this.booking,
    this.paymentRequestsFuture,
    this.initiallyExpanded = false,
    super.key,
  });

  final BookingModel booking;
  final Future<List<CustomerProviderPaymentRequest>>? paymentRequestsFuture;
  final bool initiallyExpanded;

  @override
  State<ActionButtons> createState() => _ActionButtonsState();
}

class _ActionButtonsState extends State<ActionButtons> {
  late bool _expanded;
  late Future<List<CustomerProviderPaymentRequest>> _paymentRequestsFuture;

  BookingModel get booking => widget.booking;

  @override
  void initState() {
    super.initState();
    _expanded = widget.initiallyExpanded;
    _paymentRequestsFuture = _loadPaymentRequests();
  }

  @override
  void didUpdateWidget(covariant ActionButtons oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.paymentRequestsFuture != widget.paymentRequestsFuture ||
        oldWidget.booking.id != booking.id ||
        oldWidget.booking.status != booking.status ||
        oldWidget.booking.paymentStatus != booking.paymentStatus ||
        oldWidget.booking.updatedAt != booking.updatedAt) {
      _paymentRequestsFuture = _loadPaymentRequests();
    }
  }

  Future<List<CustomerProviderPaymentRequest>> _loadPaymentRequests() {
    if (widget.paymentRequestsFuture != null) {
      return widget.paymentRequestsFuture!;
    }
    if (booking.providerRequestIds.isEmpty) {
      return Future.value(const <CustomerProviderPaymentRequest>[]);
    }
    return FeastaRepository().customerPaymentRequests(booking: booking);
  }

  Future<void> _cancelBooking(BuildContext context) async {
    try {
      // Validates the complete linked request set against the
      // authenticated customer and the canonical main event.
      final requests = await FeastaRepository().customerPaymentRequests(
        booking: booking,
      );

      if (!context.mounted) return;

      if (requests.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Cancellation options are unavailable because no '
              'provider service could be verified. Contact FEASTA support.',
            ),
          ),
        );
        return;
      }

      CustomerProviderPaymentRequest? selected;

      if (requests.length == 1) {
        selected = requests.single;
      } else {
        final selectedId = await showDialog<String>(
          context: context,
          builder: (dialogContext) => SimpleDialog(
            title: const Text('Choose a provider service'),
            children: [
              for (final request in requests)
                SimpleDialogOption(
                  onPressed: () => Navigator.of(dialogContext).pop(request.id),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          request.providerBusinessName,
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        Text(request.packageName),
                      ],
                    ),
                  ),
                ),
            ],
          ),
        );

        if (!context.mounted || selectedId == null) return;

        for (final request in requests) {
          if (request.id == selectedId) {
            selected = request;
            break;
          }
        }
      }

      if (selected == null) return;

      await showDialog<void>(
        context: context,
        builder: (_) => CustomerCancellationDialog(
          providerRequestId: selected!.id,
          providerName: selected.providerBusinessName,
          serviceName: selected.packageName,
        ),
      );
    } catch (_) {
      if (!context.mounted) return;

      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text(
              'Provider cancellation information could not be verified. '
              'Refresh this booking or contact FEASTA support.',
            ),
          ),
        );
    }
  }

  Future<void> _cancelRecoveryRequest(BuildContext context) async {
    final reasonController = TextEditingController();

    final reason = await showDialog<String>(
      context: context,
      builder: (dialogContext) {
        return _ReasonDialog(
          title: 'Cancel Recovery Request',
          message: 'Tell us why you want to stop the recovery process.',
          controller: reasonController,
          confirmLabel: 'Cancel Recovery',
        );
      },
    );

    reasonController.dispose();

    if (reason == null || reason.trim().isEmpty) {
      return;
    }

    try {
      await FeastaRepository().cancelRecoveryRequest(
        booking: booking,
        reason: reason.trim(),
      );

      if (!context.mounted) {
        return;
      }

      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(content: Text('Recovery request cancelled.')),
        );
    } catch (error) {
      if (!context.mounted) {
        return;
      }

      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(error.toString().replaceAll('Exception: ', '')),
          ),
        );
    }
  }

  String _summaryText({
    required bool canPay,
    required bool hasRecovery,
    required bool hasCancellationRequests,
  }) {
    if (_expanded) {
      return 'Tap to hide actions';
    }
    if (canPay) {
      return 'Manage payments, chat, or cancel';
    }
    if (booking.status == BookingStatus.completed) {
      return 'Write a review, chat, or report an issue';
    }
    if (hasRecovery) {
      return 'Recovery offers, chat, or cancel';
    }
    if (hasCancellationRequests) {
      return 'Chat, report an issue, or cancel';
    }
    return 'Chat with provider or report an issue';
  }

  @override
  Widget build(BuildContext context) {
    // Server eligibility is checked when cancellation options are opened.
    // Match Web: suppress cancellation entry on expired bookings.
    final hasCancellationRequests =
        booking.providerRequestIds.isNotEmpty &&
        booking.status != BookingStatus.expired;

    final hasRecovery =
        booking.recoveryStatus == BookingRecoveryStatus.open ||
        booking.recoveryStatus == BookingRecoveryStatus.offerReceived;

    final disableAnimations = MediaQuery.of(context).disableAnimations;
    final duration = disableAnimations
        ? AppDurations.reduced
        : AppDurations.normal;

    return FeastaCard(
      padding: EdgeInsets.zero,
      child: FutureBuilder<List<CustomerProviderPaymentRequest>>(
        future: _paymentRequestsFuture,
        builder: (context, snapshot) {
          final canPay =
              snapshot.data?.any(
                (request) =>
                    request.canStartCheckout ||
                    request.canResumeProcessingCheckout,
              ) ??
              false;
          final summaryText = _summaryText(
            canPay: canPay,
            hasRecovery: hasRecovery,
            hasCancellationRequests: hasCancellationRequests,
          );

          return Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                button: true,
                expanded: _expanded,
                label: 'Booking actions, $summaryText',
                hint: _expanded
                    ? 'Double tap to collapse booking actions'
                    : 'Double tap to expand booking actions',
                child: Material(
                  color: Colors.transparent,
                  child: InkWell(
                    key: const Key('booking_actions_toggle'),
                    borderRadius: BorderRadius.circular(AppRadius.card),
                    onTap: () => setState(() => _expanded = !_expanded),
                    child: ConstrainedBox(
                      constraints: const BoxConstraints(minHeight: 48),
                      child: Padding(
                        padding: const EdgeInsets.all(AppSpacing.card),
                        child: Row(
                          children: [
                            Container(
                              width: 36,
                              height: 36,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: AppColors.primarySubtle,
                                borderRadius: BorderRadius.circular(
                                  AppRadius.small,
                                ),
                              ),
                              child: const Icon(
                                Icons.tune_rounded,
                                color: AppColors.primaryStrong,
                                size: AppSizes.iconMedium,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.sm),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    'Booking actions',
                                    style: AppTypography.cardTitle.copyWith(
                                      color: AppColors.mainText,
                                      fontWeight: FontWeight.w900,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    summaryText,
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: AppTypography.caption.copyWith(
                                      color: AppColors.secondaryTextAccessible,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            AnimatedRotation(
                              turns: _expanded ? 0.5 : 0.0,
                              duration: duration,
                              curve: AppDurations.emphasizedCurve,
                              child: const Icon(
                                Icons.expand_more_rounded,
                                color: AppColors.secondaryTextAccessible,
                                size: 22,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              AnimatedSize(
                duration: duration,
                curve: AppDurations.emphasizedCurve,
                alignment: Alignment.topCenter,
                child: _expanded
                    ? Padding(
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.card,
                          0,
                          AppSpacing.card,
                          AppSpacing.card,
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            const Divider(height: 1, color: AppColors.border),
                            const SizedBox(height: AppSpacing.md),

                            if (booking.status == BookingStatus.confirmed &&
                                booking.providerRequestIds.isNotEmpty) ...[
                              CustomerBookingChangeStatusCard(
                                key: ValueKey(
                                  'booking-change-${booking.providerRequestIds.first}',
                                ),
                                providerRequestId:
                                    booking.providerRequestIds.first,
                                isConfirmed: true,
                                onMessageProvider: (_) async {
                                  if (!context.mounted) return;
                                  await Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) => ChatScreen(
                                        booking: booking,
                                        currentRole: UserRoles.customer,
                                      ),
                                    ),
                                  );
                                },
                              ),
                              const SizedBox(height: AppSpacing.sm),
                            ],

                            FeastaSecondaryButton(
                              label: 'Chat with Provider',
                              icon: const Icon(
                                Icons.chat_bubble_outline_rounded,
                              ),
                              onPressed: () {
                                Navigator.push(
                                  context,
                                  MaterialPageRoute(
                                    builder: (_) => ChatScreen(
                                      booking: booking,
                                      currentRole: UserRoles.customer,
                                    ),
                                  ),
                                );
                              },
                            ),

                            if (canPay) ...[
                              const SizedBox(height: AppSpacing.sm),
                              FeastaPrimaryButton(
                                label: 'Manage Payments',
                                icon: const Icon(Icons.payment_rounded),
                                onPressed: () {
                                  Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) =>
                                          PaymentRequiredScreen(booking: booking),
                                    ),
                                  );
                                },
                              ),
                            ],

                            const SizedBox(height: AppSpacing.sm),
                            BookingComplaintAction(
                              key: ValueKey('complaint-${booking.id}'),
                              loadServices: () => FeastaRepository()
                                  .bookingComplaintServices(booking),
                              submit: ({
                                required providerRequestId,
                                required category,
                                required description,
                              }) => FeastaRepository().submitBookingComplaint(
                                providerRequestId: providerRequestId,
                                category: category,
                                description: description,
                              ),
                            ),

                            if (booking.status == BookingStatus.completed) ...[
                              const SizedBox(height: AppSpacing.sm),
                              FeastaPrimaryButton(
                                label: 'Write Review',
                                icon: const Icon(Icons.star_outline_rounded),
                                onPressed: () {
                                  Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) =>
                                          ReviewScreen(booking: booking),
                                    ),
                                  );
                                },
                              ),
                            ],

                            if (hasRecovery) ...[
                              const SizedBox(height: AppSpacing.sm),
                              FeastaPrimaryButton(
                                label: 'View Recovery Offers',
                                icon: const Icon(
                                  Icons.replay_circle_filled_rounded,
                                ),
                                onPressed: () {
                                  Navigator.push(
                                    context,
                                    MaterialPageRoute(
                                      builder: (_) =>
                                          RecoveryOffersScreen(booking: booking),
                                    ),
                                  );
                                },
                              ),

                              const SizedBox(height: AppSpacing.sm),

                              _DangerOutlineButton(
                                label: 'Cancel Recovery Request',
                                icon: Icons.cancel_outlined,
                                onPressed: () {
                                  _cancelRecoveryRequest(context);
                                },
                              ),
                            ],

                            if (hasCancellationRequests) ...[
                              const SizedBox(height: AppSpacing.sm),
                              _DangerOutlineButton(
                                label: 'Cancellation options',
                                icon: Icons.event_busy_outlined,
                                onPressed: () {
                                  _cancelBooking(context);
                                },
                              ),
                            ],
                          ],
                        ),
                      )
                    : const SizedBox.shrink(),
              ),
            ],
          );
        },
      ),
    );
  }
}

class _ReasonDialog extends StatelessWidget {
  const _ReasonDialog({
    required this.title,
    required this.message,
    required this.controller,
    required this.confirmLabel,
  });

  final String title;
  final String message;
  final TextEditingController controller;
  final String confirmLabel;

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      backgroundColor: AppColors.surface,
      title: Text(
        title,
        style: AppTypography.sectionTitle.copyWith(
          color: AppColors.mainText,
          fontWeight: FontWeight.w900,
        ),
      ),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            message,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
          const SizedBox(height: AppSpacing.md),
          TextField(
            controller: controller,
            maxLines: 4,
            decoration: InputDecoration(
              hintText: 'Enter your reason',
              filled: true,
              fillColor: AppColors.surfaceMuted,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(AppRadius.large),
              ),
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () {
            Navigator.pop(context);
          },
          child: Text(
            'Close',
            style: AppTypography.label.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),
        FilledButton(
          onPressed: () {
            Navigator.pop(context, controller.text.trim());
          },
          style: FilledButton.styleFrom(
            backgroundColor: AppColors.error,
            foregroundColor: Colors.white,
          ),
          child: Text(
            confirmLabel,
            style: AppTypography.label.copyWith(
              color: Colors.white,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    );
  }
}

class _DangerOutlineButton extends StatelessWidget {
  const _DangerOutlineButton({
    required this.label,
    required this.icon,
    required this.onPressed,
  });

  final String label;
  final IconData icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: double.infinity,
      height: AppSizes.buttonHeight,
      child: OutlinedButton.icon(
        onPressed: onPressed,
        icon: Icon(icon),
        label: Text(
          label,
          style: AppTypography.button.copyWith(fontWeight: FontWeight.w800),
        ),
        style: OutlinedButton.styleFrom(
          foregroundColor: AppColors.error,
          side: const BorderSide(color: AppColors.error),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.large),
          ),
        ),
      ),
    );
  }
}

class _CompactStatusBadge extends StatelessWidget {
  const _CompactStatusBadge({required this.label, required this.color});

  final String label;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        label,
        style: AppTypography.caption.copyWith(
          color: color,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

class _PaymentStatusBadge extends StatelessWidget {
  const _PaymentStatusBadge({required this.status});

  final String status;

  String get label {
    switch (status) {
      case 'unpaid':
        return 'Unpaid';

      case 'pending':
        return 'Pending';

      case 'processing':
        return 'Processing';

      case 'partially_paid':
        return 'Partially Paid';

      case 'paid':
        return 'Paid';

      case 'failed':
        return 'Failed';

      case 'expired':
        return 'Expired';

      case 'cancelled':
        return 'Cancelled';

      case 'partially_refunded':
        return 'Partially Refunded';

      case 'refunded':
        return 'Refunded';

      case 'unavailable':
        return 'Unavailable';

      default:
        return status;
    }
  }

  Color get color {
    switch (status) {
      case 'paid':
        return AppColors.success;

      case 'failed':
      case 'expired':
      case 'cancelled':
        return AppColors.error;

      default:
        return AppColors.primaryStrong;
    }
  }

  @override
  Widget build(BuildContext context) {
    return _CompactStatusBadge(label: label, color: color);
  }
}

class _CustomerRecoveryNoticeCard extends StatelessWidget {
  const _CustomerRecoveryNoticeCard({required this.booking});

  final BookingModel booking;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(AppSpacing.card),
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(AppRadius.card),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 46,
            height: 46,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              color: AppColors.surface,
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.replay_circle_filled_rounded,
              color: AppColors.primaryStrong,
              size: AppSizes.iconLarge,
            ),
          ),

          const SizedBox(width: AppSpacing.md),

          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Recovered Booking',
                  style: AppTypography.cardTitle.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w900,
                  ),
                ),

                const SizedBox(height: AppSpacing.xs),

                Text(
                  'This booking continued through FEASTA’s recovery flow. '
                  'Your current catering provider is '
                  '${booking.providerBusinessName}.',
                  style: AppTypography.bodySmall.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.45,
                  ),
                ),

                if (BookingStatus.isWaitingForPayment(booking.status)) ...[
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    'Complete the required payment to confirm this recovered booking.',
                    style: AppTypography.label.copyWith(
                      color: AppColors.primaryStrong,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ],
              ],
            ),
          ),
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
          width: 36,
          height: 36,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.small),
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

class _CardDivider extends StatelessWidget {
  const _CardDivider();

  @override
  Widget build(BuildContext context) {
    return const Divider(height: AppSpacing.lg, color: AppColors.border);
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({
    required this.icon,
    required this.label,
    required this.value,
  });

  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(
          icon,
          color: AppColors.secondaryTextAccessible,
          size: AppSizes.iconMedium,
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          flex: 4,
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          flex: 6,
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w800,
              height: 1.35,
            ),
          ),
        ),
      ],
    );
  }
}

class _PriceRow extends StatelessWidget {
  const _PriceRow({
    required this.label,
    required this.amount,
    this.emphasized = false,
    this.accent = false,
  });

  final String label;
  final double amount;
  final bool emphasized;
  final bool accent;

  @override
  Widget build(BuildContext context) {
    final stack = MediaQuery.textScalerOf(context).scale(1) >= 1.35;
    final labelStyle =
        (emphasized ? AppTypography.cardTitle : AppTypography.bodySmall)
            .copyWith(
              color: accent ? AppColors.primaryStrong : AppColors.mainText,
              fontWeight: emphasized || accent
                  ? FontWeight.w900
                  : FontWeight.w600,
            );
    final amountStyle =
        (emphasized ? AppTypography.cardTitle : AppTypography.bodySmall)
            .copyWith(
              color: emphasized || accent
                  ? AppColors.primaryStrong
                  : AppColors.mainText,
              fontWeight: emphasized || accent
                  ? FontWeight.w900
                  : FontWeight.w700,
            );

    if (stack) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: labelStyle),
          const SizedBox(height: 2),
          FeastaPriceText(
            amount: amount,
            decimalDigits: 2,
            semanticLabel: label,
            style: amountStyle,
          ),
        ],
      );
    }

    return Row(
      children: [
        Expanded(child: Text(label, style: labelStyle)),
        const SizedBox(width: AppSpacing.md),
        FeastaPriceText(
          amount: amount,
          decimalDigits: 2,
          semanticLabel: label,
          style: amountStyle,
        ),
      ],
    );
  }
}

class _TermsMetaRow extends StatelessWidget {
  const _TermsMetaRow({
    required this.label,
    required this.value,
    this.emphasizeValue = false,
  });

  final String label;
  final String value;
  final bool emphasizeValue;

  @override
  Widget build(BuildContext context) {
    final stack = MediaQuery.textScalerOf(context).scale(1) >= 1.35;
    final labelStyle = AppTypography.bodySmall.copyWith(
      color: AppColors.secondaryTextAccessible,
      fontWeight: FontWeight.w600,
    );
    final valueStyle = AppTypography.bodySmall.copyWith(
      color: emphasizeValue ? AppColors.primaryStrong : AppColors.mainText,
      fontWeight: emphasizeValue ? FontWeight.w900 : FontWeight.w700,
    );

    if (stack) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: labelStyle),
          const SizedBox(height: 2),
          Text(value, style: valueStyle),
        ],
      );
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(child: Text(label, style: labelStyle)),
        const SizedBox(width: AppSpacing.md),
        Flexible(
          child: Text(value, textAlign: TextAlign.right, style: valueStyle),
        ),
      ],
    );
  }
}
