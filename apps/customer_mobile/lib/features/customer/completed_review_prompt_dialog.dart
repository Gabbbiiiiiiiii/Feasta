import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'completed_review_prompt.dart';

typedef CompletedReviewSubmitter =
    Future<bool> Function({
      required CompletedReviewPromptItem item,
      required int rating,
      required String comment,
    });

/// Presents the post-completion rate & review popup for one or more completed,
/// unreviewed provider services. Uses [CustomerReviewPromptStore] to guarantee
/// only one review prompt is active at a time and to persist dismissals.
Future<void> showCompletedReviewPromptDialog({
  required BuildContext context,
  required List<CompletedReviewPromptItem> items,
  required String customerUid,
  CustomerReviewPromptStore? store,
  CompletedReviewSubmitter? onSubmitReview,
  VoidCallback? onReviewSubmitted,
}) async {
  if (items.isEmpty || customerUid.trim().isEmpty) return;

  final promptStore = store ?? CustomerReviewPromptStore.shared;
  if (!promptStore.tryAcquirePrompt()) return;

  try {
    await showDialog<void>(
      context: context,
      barrierDismissible: true,
      builder: (dialogContext) => CompletedReviewPromptDialog(
        items: items,
        customerUid: customerUid,
        store: promptStore,
        onSubmitReview: onSubmitReview,
        onReviewSubmitted: onReviewSubmitted,
      ),
    );
  } finally {
    promptStore.releasePrompt();
  }
}

class CompletedReviewPromptDialog extends StatefulWidget {
  const CompletedReviewPromptDialog({
    required this.items,
    required this.customerUid,
    required this.store,
    this.onSubmitReview,
    this.onReviewSubmitted,
    super.key,
  });

  final List<CompletedReviewPromptItem> items;
  final String customerUid;
  final CustomerReviewPromptStore store;
  final CompletedReviewSubmitter? onSubmitReview;
  final VoidCallback? onReviewSubmitted;

  @override
  State<CompletedReviewPromptDialog> createState() =>
      _CompletedReviewPromptDialogState();
}

class _CompletedReviewPromptDialogState
    extends State<CompletedReviewPromptDialog> {
  final TextEditingController _commentController = TextEditingController();
  FeastaRepository? _repository;

  int _currentIndex = 0;
  int? _selectedRating;
  bool _submitting = false;
  bool _handledAllOnClose = false;
  String? _ratingError;
  String? _commentError;
  String? _submissionError;
  String? _previousSubmittedProviderName;

  CompletedReviewPromptItem get _current => widget.items[_currentIndex];
  bool get _hasNext => _currentIndex + 1 < widget.items.length;

  FeastaRepository get _repo => _repository ??= FeastaRepository();

  @override
  void dispose() {
    if (!_handledAllOnClose) {
      final remaining = widget.items
          .skip(_currentIndex)
          .map((item) => item.providerRequestId);
      widget.store.markManyHandled(widget.customerUid, remaining);
    }
    _commentController.dispose();
    super.dispose();
  }

  String _ratingDescriptor(int? rating) => switch (rating) {
    1 => '1/5 · Poor',
    2 => '2/5 · Fair',
    3 => '3/5 · Good',
    4 => '4/5 · Very good',
    5 => '5/5 · Excellent',
    _ => 'Tap a star to rate',
  };

  String? _formatEventContext(BuildContext context, CompletedReviewPromptItem item) {
    final parts = <String>[];
    final eventType = item.eventType.trim();
    if (eventType.isNotEmpty) {
      parts.add(_titleCaseEventType(eventType));
    }
    if (item.eventDate != null) {
      final manila = item.eventDate!.toUtc().add(const Duration(hours: 8));
      parts.add(MaterialLocalizations.of(context).formatMediumDate(manila));
    }
    if (parts.isEmpty && item.bookingCode.trim().isNotEmpty) {
      parts.add(item.bookingCode.trim());
    }
    return parts.isEmpty ? null : parts.join(' · ');
  }

  String _titleCaseEventType(String value) {
    final normalized = value.replaceAll('_', ' ').trim();
    if (normalized.isEmpty) return '';
    return normalized
        .split(RegExp(r'\s+'))
        .map(
          (word) => word.isEmpty
              ? ''
              : '${word[0].toUpperCase()}${word.substring(1).toLowerCase()}',
        )
        .join(' ');
  }

  Future<void> _dismissAll() async {
    if (_submitting) return;
    _handledAllOnClose = true;
    final remaining = widget.items
        .skip(_currentIndex)
        .map((item) => item.providerRequestId);
    await widget.store.markManyHandled(widget.customerUid, remaining);
    if (mounted) {
      Navigator.of(context).pop();
    }
  }

  Future<void> _skipCurrent() async {
    if (_submitting) return;
    await widget.store.markHandled(
      widget.customerUid,
      _current.providerRequestId,
    );
    if (!mounted) return;
    if (_hasNext) {
      setState(() {
        _currentIndex++;
        _selectedRating = null;
        _commentController.clear();
        _ratingError = null;
        _commentError = null;
        _submissionError = null;
        _previousSubmittedProviderName = null;
      });
    } else {
      _handledAllOnClose = true;
      Navigator.of(context).pop();
    }
  }

  Future<void> _submit() async {
    if (_submitting) return;

    final comment = _commentController.text.trim();
    final nextRatingError = _selectedRating == null
        ? 'Choose a rating from 1 to 5 stars.'
        : null;
    final nextCommentError = comment.length < 2
        ? 'Please write at least 2 characters about your experience.'
        : comment.length > 2000
        ? 'Keep your review within 2,000 characters.'
        : null;

    setState(() {
      _ratingError = nextRatingError;
      _commentError = nextCommentError;
      _submissionError = null;
    });

    if (nextRatingError != null ||
        nextCommentError != null ||
        _selectedRating == null) {
      return;
    }

    setState(() => _submitting = true);

    try {
      final item = _current;
      final created = widget.onSubmitReview != null
          ? await widget.onSubmitReview!(
              item: item,
              rating: _selectedRating!,
              comment: comment,
            )
          : await _repo.submitReviewForProviderRequest(
              providerRequestId: item.providerRequestId,
              rating: _selectedRating!,
              comment: comment,
            );

      await widget.store.markHandled(
        widget.customerUid,
        item.providerRequestId,
      );
      widget.onReviewSubmitted?.call();

      if (!mounted) return;

      if (_hasNext) {
        setState(() {
          _previousSubmittedProviderName = item.providerName;
          _currentIndex++;
          _selectedRating = null;
          _commentController.clear();
          _ratingError = null;
          _commentError = null;
          _submissionError = null;
          _submitting = false;
        });
        return;
      }

      _handledAllOnClose = true;
      final messenger = ScaffoldMessenger.maybeOf(context);
      Navigator.of(context).pop();
      messenger
        ?..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              created
                  ? 'Thank you! Your review for ${item.providerName} was submitted.'
                  : 'Your review for ${item.providerName} was already submitted.',
            ),
          ),
        );
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _submissionError = error.toString().replaceFirst('Exception: ', '');
        _submitting = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final item = _current;
    final contextLine = _formatEventContext(context, item);
    final total = widget.items.length;
    final compactWidth = MediaQuery.sizeOf(context).width < 380;
    final contentHorizontalPadding = compactWidth
        ? AppSpacing.md
        : AppSpacing.lg;

    return PopScope(
      canPop: !_submitting,
      child: Dialog(
        backgroundColor: Colors.transparent,
        elevation: 0,
        insetPadding: EdgeInsets.symmetric(
          horizontal: compactWidth ? AppSpacing.sm : AppSpacing.md,
          vertical: AppSpacing.md,
        ),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: Material(
            color: AppColors.surface,
            elevation: 8,
            shadowColor: Colors.black.withValues(alpha: 0.16),
            borderRadius: BorderRadius.circular(AppRadius.dialog),
            clipBehavior: Clip.antiAlias,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const SizedBox(
                  height: 4,
                  child: ColoredBox(color: AppColors.primary),
                ),
                Flexible(
                  child: SingleChildScrollView(
                    padding: EdgeInsets.fromLTRB(
                      contentHorizontalPadding,
                      AppSpacing.sm + 2,
                      contentHorizontalPadding,
                      AppSpacing.md,
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.center,
                          children: [
                            Expanded(
                              child: Wrap(
                                spacing: AppSpacing.xs,
                                runSpacing: AppSpacing.xs,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: AppSpacing.sm,
                                      vertical: 5,
                                    ),
                                    decoration: BoxDecoration(
                                      color: AppColors.primarySubtle,
                                      borderRadius: BorderRadius.circular(
                                        AppRadius.pill,
                                      ),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        const Icon(
                                          Icons.check_circle_rounded,
                                          size: 14,
                                          color: AppColors.primaryStrong,
                                        ),
                                        const SizedBox(width: 5),
                                        Flexible(
                                          child: Text(
                                            'Event completed',
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: AppTypography.caption.copyWith(
                                              color: AppColors.primaryStrong,
                                              fontWeight: FontWeight.w800,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  if (total > 1)
                                    Container(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: AppSpacing.sm,
                                        vertical: 5,
                                      ),
                                      decoration: BoxDecoration(
                                        color: AppColors.surfaceMuted,
                                        borderRadius: BorderRadius.circular(
                                          AppRadius.pill,
                                        ),
                                        border: Border.all(
                                          color: AppColors.border,
                                        ),
                                      ),
                                      child: Text(
                                        '${_currentIndex + 1} of $total',
                                        style: AppTypography.caption.copyWith(
                                          color: AppColors.secondaryTextAccessible,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            IconButton(
                              key: const Key('completed_review_close'),
                              tooltip: 'Close',
                              onPressed: _submitting ? null : _dismissAll,
                              icon: const Icon(
                                Icons.close_rounded,
                                color: AppColors.secondaryTextAccessible,
                              ),
                            ),
                          ],
                        ),
                        if (_previousSubmittedProviderName != null) ...[
                          const SizedBox(height: AppSpacing.sm),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: AppSpacing.sm,
                              vertical: AppSpacing.xs + 2,
                            ),
                            decoration: BoxDecoration(
                              color: AppColors.successSubtle,
                              borderRadius: BorderRadius.circular(
                                AppRadius.medium,
                              ),
                              border: Border.all(
                                color: AppColors.success.withValues(alpha: 0.25),
                              ),
                            ),
                            child: Row(
                              children: [
                                const Icon(
                                  Icons.verified_rounded,
                                  size: 16,
                                  color: AppColors.success,
                                ),
                                const SizedBox(width: AppSpacing.xs),
                                Expanded(
                                  child: Text(
                                    'Review submitted for $_previousSubmittedProviderName.',
                                    style: AppTypography.caption.copyWith(
                                      color: AppColors.success,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          'How was ${item.providerName}?',
                          style: AppTypography.sectionTitle.copyWith(
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xxs),
                        Text(
                          'Rate your completed booking and share a short review to help other customers.',
                          style: AppTypography.bodySmall.copyWith(
                            color: AppColors.secondaryTextAccessible,
                            height: 1.4,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        Container(
                          padding: const EdgeInsets.all(AppSpacing.sm + 2),
                          decoration: BoxDecoration(
                            color: AppColors.surfaceMuted,
                            borderRadius: BorderRadius.circular(
                              AppRadius.medium,
                            ),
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
                                  color: AppColors.primarySubtle,
                                  borderRadius: BorderRadius.circular(
                                    AppRadius.small,
                                  ),
                                ),
                                child: const Icon(
                                  Icons.storefront_rounded,
                                  size: 18,
                                  color: AppColors.primaryStrong,
                                ),
                              ),
                              const SizedBox(width: AppSpacing.sm),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      item.serviceName,
                                      style: AppTypography.label.copyWith(
                                        color: AppColors.mainText,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    if (contextLine != null) ...[
                                      const SizedBox(height: 2),
                                      Text(
                                        contextLine,
                                        style: AppTypography.caption.copyWith(
                                          color:
                                              AppColors.secondaryTextAccessible,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: AppSpacing.md),
                        Text(
                          'Your rating',
                          style: AppTypography.label.copyWith(
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        Semantics(
                          label: _selectedRating == null
                              ? 'Review rating. Not selected yet.'
                              : 'Review rating. $_selectedRating out of 5 stars.',
                          child: Wrap(
                            alignment: WrapAlignment.center,
                            spacing: 2,
                            runSpacing: 2,
                            children: List.generate(5, (index) {
                              final starValue = index + 1;
                              final selected =
                                  _selectedRating != null &&
                                  starValue <= _selectedRating!;
                              return IconButton(
                                key: Key('completed_review_star_$starValue'),
                                tooltip:
                                    '$starValue star${starValue == 1 ? '' : 's'}',
                                onPressed: _submitting
                                    ? null
                                    : () {
                                        setState(() {
                                          _selectedRating = starValue;
                                          _ratingError = null;
                                        });
                                      },
                                icon: Icon(
                                  selected
                                      ? Icons.star_rounded
                                      : Icons.star_border_rounded,
                                  color: selected
                                      ? AppColors.rating
                                      : AppColors.secondaryTextAccessible,
                                  size: 36,
                                ),
                              );
                            }),
                          ),
                        ),
                        Text(
                          _ratingDescriptor(_selectedRating),
                          textAlign: TextAlign.center,
                          style: AppTypography.caption.copyWith(
                            color: _selectedRating == null
                                ? AppColors.secondaryTextAccessible
                                : AppColors.primaryStrong,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (_ratingError != null) ...[
                          const SizedBox(height: AppSpacing.xs),
                          Semantics(
                            liveRegion: true,
                            child: Text(
                              _ratingError!,
                              textAlign: TextAlign.center,
                              style: AppTypography.caption.copyWith(
                                color: AppColors.error,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: AppSpacing.md),
                        Text(
                          'Your review',
                          style: AppTypography.label.copyWith(
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        TextField(
                          key: const Key('completed_review_comment'),
                          controller: _commentController,
                          enabled: !_submitting,
                          minLines: 2,
                          maxLines: 4,
                          maxLength: 2000,
                          textCapitalization: TextCapitalization.sentences,
                          onChanged: (_) {
                            if (_commentError != null) {
                              setState(() => _commentError = null);
                            }
                          },
                          decoration: InputDecoration(
                            hintText:
                                'Share what stood out about the food, service, or setup...',
                            errorText: _commentError,
                            filled: true,
                            fillColor: AppColors.surfaceMuted,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(
                                AppRadius.medium,
                              ),
                              borderSide: const BorderSide(
                                color: AppColors.border,
                              ),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(
                                AppRadius.medium,
                              ),
                              borderSide: const BorderSide(
                                color: AppColors.border,
                              ),
                            ),
                            focusedBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(
                                AppRadius.medium,
                              ),
                              borderSide: const BorderSide(
                                color: AppColors.primaryStrong,
                                width: 2,
                              ),
                            ),
                          ),
                        ),
                        if (_submissionError != null) ...[
                          const SizedBox(height: AppSpacing.xs),
                          Semantics(
                            liveRegion: true,
                            child: Container(
                              padding: const EdgeInsets.all(AppSpacing.sm),
                              decoration: BoxDecoration(
                                color: AppColors.errorSubtle,
                                borderRadius: BorderRadius.circular(
                                  AppRadius.medium,
                                ),
                                border: Border.all(
                                  color: AppColors.error.withValues(
                                    alpha: 0.25,
                                  ),
                                ),
                              ),
                              child: Text(
                                _submissionError!,
                                style: AppTypography.caption.copyWith(
                                  color: AppColors.error,
                                  fontWeight: FontWeight.w700,
                                  height: 1.35,
                                ),
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: AppSpacing.md),
                        FeastaPrimaryButton(
                          key: const Key('completed_review_submit'),
                          label: 'Submit Review',
                          icon: const Icon(Icons.star_rounded),
                          isLoading: _submitting,
                          onPressed: _submitting ? null : _submit,
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        SizedBox(
                          height: 48,
                          child: TextButton(
                            key: const Key('completed_review_later'),
                            onPressed: _submitting ? null : _skipCurrent,
                            child: Text(
                              _hasNext ? 'Skip for now' : 'Maybe later',
                              style: AppTypography.label.copyWith(
                                color: AppColors.secondaryTextAccessible,
                                fontWeight: FontWeight.w700,
                              ),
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
        ),
      ),
    );
  }
}
