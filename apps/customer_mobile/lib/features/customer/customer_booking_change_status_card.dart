import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';

import '../../core/constants/status_constants.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../chat/chat_screen.dart';
import 'customer_booking_change_client.dart';
import 'customer_booking_change_sheet.dart';
import 'widgets/provider_calendar.dart';

class CustomerBookingChangeStatusCard extends StatefulWidget {
  const CustomerBookingChangeStatusCard({
    required this.providerRequestId,
    required this.isConfirmed,
    this.client,
    this.loadStatus,
    this.withdrawChange,
    this.loadCalendarMonth,
    this.submitChange,
    this.onMessageProvider,
    super.key,
  });

  final String providerRequestId;
  final bool isConfirmed;
  final CustomerBookingChangeClient? client;
  final Future<BookingChangeStatusModel> Function(String providerRequestId)?
  loadStatus;
  final Future<void> Function({
    required String providerRequestId,
    required String changeRequestId,
  })?
  withdrawChange;
  final CalendarMonthLoader? loadCalendarMonth;
  final BookingChangeSubmitter? submitChange;
  final Future<void> Function(BookingChangeStatusModel status)?
  onMessageProvider;

  @override
  State<CustomerBookingChangeStatusCard> createState() =>
      _CustomerBookingChangeStatusCardState();
}

class _CustomerBookingChangeStatusCardState
    extends State<CustomerBookingChangeStatusCard> {
  CustomerBookingChangeClient? _client;
  BookingChangeStatusModel? _status;
  bool _loading = false;
  bool _withdrawing = false;
  bool _openingChat = false;
  String? _error;

  CustomerBookingChangeClient get _api =>
      _client ??= widget.client ?? CustomerBookingChangeClient();

  @override
  void initState() {
    super.initState();
    if (widget.isConfirmed) {
      _load();
    }
  }

  @override
  void didUpdateWidget(covariant CustomerBookingChangeStatusCard oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.providerRequestId != widget.providerRequestId ||
        oldWidget.isConfirmed != widget.isConfirmed) {
      if (widget.isConfirmed) {
        _load();
      } else {
        setState(() {
          _status = null;
          _error = null;
        });
      }
    }
  }

  Future<void> _load() async {
    if (widget.loadStatus == null &&
        widget.client == null &&
        Firebase.apps.isEmpty) {
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final data =
          await (widget.loadStatus?.call(widget.providerRequestId) ??
              _api.getStatus(widget.providerRequestId));
      if (!mounted) return;
      setState(() => _status = data);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Bad state: ', '');
      });
    } finally {
      if (mounted) {
        setState(() => _loading = false);
      }
    }
  }

  Future<void> _openChangeSheet(BookingChangeStatusModel data) async {
    final result = await showModalBottomSheet<BookingChangeSubmissionResult>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => CustomerBookingChangeSheet(
        statusData: data,
        client: _api,
        loadCalendarMonth: widget.loadCalendarMonth,
        submitChange: widget.submitChange,
      ),
    );
    if (!mounted || result == null) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(result.advisoryMessage)));
    await _load();
  }

  Future<void> _handleWithdraw(BookingChangeRequestModel active) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Withdraw booking change request?'),
        content: Text(
          'Your request will be cancelled and your original confirmed booking on '
          '${_formatDate(active.previousDetails.eventDate)} will remain unchanged.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext, false),
            child: const Text('Keep request'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialogContext, true),
            child: const Text('Withdraw request'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() => _withdrawing = true);
    try {
      final fn = widget.withdrawChange ?? _api.withdrawChange;
      await fn(
        providerRequestId: widget.providerRequestId,
        changeRequestId: active.id,
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text(
              'Change request withdrawn. Your original confirmed booking remains active.',
            ),
          ),
        );
      await _load();
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(error.toString().replaceFirst('Bad state: ', '')),
          ),
        );
    } finally {
      if (mounted) setState(() => _withdrawing = false);
    }
  }

  Future<void> _handleMessageProvider(BookingChangeStatusModel data) async {
    if (_openingChat) return;
    if (widget.onMessageProvider != null) {
      await widget.onMessageProvider!(data);
      return;
    }
    setState(() => _openingChat = true);
    try {
      final roomId = await _api.openChatRoom(widget.providerRequestId);
      if (!mounted) return;
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => ChatScreen(
            chatRoomId: roomId,
            chatTitle: data.providerName,
            providerId: data.providerId,
            currentRole: UserRoles.customer,
          ),
        ),
      );
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(error.toString().replaceFirst('Bad state: ', '')),
          ),
        );
    } finally {
      if (mounted) setState(() => _openingChat = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.isConfirmed) return const SizedBox.shrink();

    if (_loading && _status == null) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
        child: Row(
          children: [
            SizedBox(
              width: 16,
              height: 16,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            SizedBox(width: AppSpacing.sm),
            Text('Checking reschedule options…'),
          ],
        ),
      );
    }

    if (_error != null && _status == null) {
      return Row(
        children: [
          Expanded(
            child: Text(
              _error!,
              style: AppTypography.caption.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ),
          TextButton(onPressed: _load, child: const Text('Retry')),
        ],
      );
    }

    final status = _status;
    if (status == null) return const SizedBox.shrink();

    final active = status.activeRequest;
    final latest = status.latestRequest;

    // 1. Active pending change request
    if (active != null) {
      return Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: AppColors.warningBorder.withValues(alpha: 0.10),
          borderRadius: BorderRadius.circular(AppRadius.medium),
          border: Border.all(
            color: AppColors.warningBorder.withValues(alpha: 0.45),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(
                  Icons.pending_actions_rounded,
                  color: AppColors.warningBorder,
                  size: 20,
                ),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    'Booking change request pending',
                    style: AppTypography.label.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              _buildPendingSummary(active, status.providerName),
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.mainText,
                height: 1.4,
              ),
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              'Your reason: ${active.reason}',
              style: AppTypography.caption.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            OutlinedButton.icon(
              onPressed: _withdrawing ? null : () => _handleWithdraw(active),
              icon: const Icon(Icons.undo_rounded, size: 18),
              label: Text(
                _withdrawing ? 'Withdrawing…' : 'Withdraw request',
              ),
            ),
            if (status.history.isNotEmpty) ...[
              const SizedBox(height: AppSpacing.sm),
              _BookingChangeHistorySection(
                history: status.history,
                providerName: status.providerName,
              ),
            ],
          ],
        ),
      );
    }

    // 2. Latest request declined -> Recovery card
    if (latest != null && latest.status == 'declined') {
      return Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: AppColors.error.withValues(alpha: 0.06),
          borderRadius: BorderRadius.circular(AppRadius.medium),
          border: Border.all(color: AppColors.error.withValues(alpha: 0.30)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(
                  Icons.event_busy_rounded,
                  color: AppColors.error,
                  size: 20,
                ),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    'Booking change request declined',
                    style: AppTypography.label.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.xs),
            Text(
              '${status.providerName} couldn\'t approve moving to ${_formatDate(latest.requestedDetails.eventDate)}.',
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.mainText,
                height: 1.4,
              ),
            ),
            if (latest.declineReason != null) ...[
              const SizedBox(height: AppSpacing.xs),
              Container(
                padding: const EdgeInsets.all(AppSpacing.sm),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(AppRadius.small),
                  border: Border.all(color: AppColors.border),
                ),
                child: Text(
                  'Provider\'s reason: ${latest.declineReason}',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.mainText,
                    height: 1.4,
                  ),
                ),
              ),
            ],
            const SizedBox(height: AppSpacing.xs),
            Text(
              'Your original confirmed booking for ${_formatDate(status.currentDetails.eventDate)} remains active and unchanged.',
              style: AppTypography.caption.copyWith(
                color: AppColors.primaryStrong,
                fontWeight: FontWeight.w800,
                height: 1.4,
              ),
            ),
            const SizedBox(height: AppSpacing.sm),
            if (status.eligible) ...[
              FeastaPrimaryButton(
                label: 'Choose another date',
                icon: const Icon(Icons.edit_calendar_rounded),
                onPressed: () => _openChangeSheet(status),
              ),
              const SizedBox(height: AppSpacing.xs),
            ],
            FeastaSecondaryButton(
              label: _openingChat ? 'Opening chat…' : 'Message Provider',
              icon: const Icon(Icons.chat_bubble_outline_rounded),
              onPressed: _openingChat
                  ? null
                  : () => _handleMessageProvider(status),
            ),
            if (status.history.isNotEmpty) ...[
              const SizedBox(height: AppSpacing.sm),
              _BookingChangeHistorySection(
                history: status.history,
                providerName: status.providerName,
              ),
            ],
          ],
        ),
      );
    }

    // 3. Approved banner + normal Request booking change CTA
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (latest != null && latest.status == 'approved') ...[
          Container(
            padding: const EdgeInsets.all(AppSpacing.sm),
            decoration: BoxDecoration(
              color: AppColors.success.withValues(alpha: 0.10),
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: AppColors.success.withValues(alpha: 0.30),
              ),
            ),
            child: Text(
              _buildApprovedSummary(latest),
              style: AppTypography.caption.copyWith(
                color: AppColors.mainText,
                fontWeight: FontWeight.w700,
                height: 1.4,
              ),
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
        ],
        if (status.eligible)
          FeastaSecondaryButton(
            label: 'Request booking change',
            icon: const Icon(Icons.edit_calendar_rounded),
            onPressed: () => _openChangeSheet(status),
          )
        else if (status.ineligibleMessage != null)
          Text(
            status.ineligibleMessage!,
            style: AppTypography.caption.copyWith(
              color: AppColors.secondaryTextAccessible,
              height: 1.4,
            ),
          ),
        if (status.history.isNotEmpty) ...[
          const SizedBox(height: AppSpacing.sm),
          _BookingChangeHistorySection(
            history: status.history,
            providerName: status.providerName,
          ),
        ],
      ],
    );
  }
}

class _BookingChangeHistorySection extends StatelessWidget {
  const _BookingChangeHistorySection({
    required this.history,
    required this.providerName,
  });

  final List<BookingChangeRequestModel> history;
  final String providerName;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.medium),
        side: const BorderSide(color: AppColors.border),
      ),
      clipBehavior: Clip.antiAlias,
      child: ExpansionTile(
        tilePadding: const EdgeInsets.symmetric(horizontal: AppSpacing.sm),
        childrenPadding: const EdgeInsets.fromLTRB(
          AppSpacing.sm,
          0,
          AppSpacing.sm,
          AppSpacing.sm,
        ),
        title: Text(
          'Rescheduling & change history (${history.length})',
          style: AppTypography.caption.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w800,
          ),
        ),
        children: [
          for (final entry in history)
            Container(
              width: double.infinity,
              margin: const EdgeInsets.only(top: AppSpacing.xs),
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(AppRadius.small),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Decision: ${_capitalize(entry.status)}',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Original date: ${_formatDate(entry.previousDetails.eventDate)}',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                  Text(
                    'Requested date: ${_formatDate(entry.requestedDetails.eventDate)}',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.mainText,
                    ),
                  ),
                  if (entry.submittedAt != null)
                    Text(
                      'Requested on: ${_formatIsoManila(entry.submittedAt!)}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  Text(
                    'Requested by: ${entry.customerName ?? 'Customer'}',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                  Text(
                    'Reason: ${entry.reason}',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.mainText,
                    ),
                  ),
                  if (entry.reviewedAt != null)
                    Text(
                      'Reviewed by: ${entry.reviewedByName ?? providerName} on ${_formatIsoManila(entry.reviewedAt!)}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  if (entry.declineReason != null)
                    Text(
                      'Decline reason: ${entry.declineReason}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.error,
                      ),
                    ),
                  if (entry.updatedBookingStatus != null)
                    Text(
                      'Updated booking status: ${_capitalize(entry.updatedBookingStatus!.replaceAll('_', ' '))}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.primaryStrong,
                        fontWeight: FontWeight.w700,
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

String _capitalize(String value) {
  final trimmed = value.trim();
  if (trimmed.isEmpty) return trimmed;
  return '${trimmed[0].toUpperCase()}${trimmed.substring(1)}';
}

String _formatIsoManila(String iso) {
  final parsed = DateTime.tryParse(iso);
  if (parsed == null) return iso;
  final manila = parsed.toUtc().add(const Duration(hours: 8));
  final dateKey =
      '${manila.year.toString().padLeft(4, '0')}-${manila.month.toString().padLeft(2, '0')}-${manila.day.toString().padLeft(2, '0')}';
  final hour = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
  final minute = manila.minute.toString().padLeft(2, '0');
  final period = manila.hour >= 12 ? 'PM' : 'AM';
  return '${_formatDate(dateKey)}, $hour:$minute $period PHT';
}

String _buildPendingSummary(
  BookingChangeRequestModel active,
  String providerName,
) {
  final parts = <String>[];
  if (active.changedFields.contains('eventDate')) {
    parts.add(
      'Requested date: ${_formatDate(active.requestedDetails.eventDate)} '
      '(from ${_formatDate(active.previousDetails.eventDate)}).',
    );
  }
  if (active.changedFields.contains('eventTime') ||
      active.changedFields.contains('eventEndTime')) {
    final prevTime = formatManilaClockTimeRange(
      active.previousDetails.eventTime,
      active.previousDetails.eventEndTime,
    );
    final nextTime = formatManilaClockTimeRange(
      active.requestedDetails.eventTime,
      active.requestedDetails.eventEndTime,
    );
    if (nextTime.isNotEmpty) {
      parts.add(
        prevTime.isNotEmpty
            ? 'Requested time: $nextTime (from $prevTime).'
            : 'Requested time: $nextTime.',
      );
    }
  }
  if (parts.isEmpty) {
    parts.add('Requested booking details update.');
  }
  parts.add(
    'Waiting for $providerName to check calendar availability. '
    'Your original confirmed booking remains active.',
  );
  return parts.join(' ');
}

String _buildApprovedSummary(BookingChangeRequestModel latest) {
  final datePart = _formatDate(latest.requestedDetails.eventDate);
  final timePart = formatManilaClockTimeRange(
    latest.requestedDetails.eventTime,
    latest.requestedDetails.eventEndTime,
  );
  final schedule = timePart.isNotEmpty ? '$datePart · $timePart' : datePart;
  final note = latest.providerNote != null
      ? ' Provider note: "${latest.providerNote}"'
      : '';
  return 'Booking change approved — updated to $schedule.$note';
}

String _formatDate(String dateKey) {
  final match = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(dateKey.trim());
  if (match == null) return dateKey.isEmpty ? 'Date unavailable' : dateKey;
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  final monthIndex = int.parse(match.group(2)!) - 1;
  final day = int.parse(match.group(3)!);
  final year = match.group(1)!;
  if (monthIndex < 0 || monthIndex >= 12) return dateKey;
  return '${months[monthIndex]} $day, $year';
}
