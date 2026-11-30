import 'package:flutter/material.dart';

import '../../../core/helpers/booking_preparation.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../shared/models/customer_event_list.dart';
import 'shared_event_details.dart';

class SharedEventDetailsCard extends StatelessWidget {
  const SharedEventDetailsCard({
    super.key,
    required this.candidates,
    required this.onSelect,
    required this.onDismiss,
    this.busySignature,
    this.compact = false,
  });

  final List<CustomerEventListEntry> candidates;
  final ValueChanged<CustomerEventListEntry> onSelect;
  final VoidCallback onDismiss;
  final String? busySignature;
  final bool compact;

  String _formatEventType(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return '';
    return trimmed
        .replaceAll('_', ' ')
        .replaceAll('-', ' ')
        .split(RegExp(r'\s+'))
        .where((part) => part.isNotEmpty)
        .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
        .join(' ');
  }

  String? _formatTimeRange(CustomerEventListEvent event) {
    final start = formatSharedEventClock(event.eventTime);
    final end = formatSharedEventClock(event.eventEndTime);
    if (start != null && end != null) return '$start – $end';
    return start ?? end;
  }

  @override
  Widget build(BuildContext context) {
    if (candidates.isEmpty) return const SizedBox.shrink();

    final hasConflict = candidates.length > 1;
    final anyBusy = busySignature != null;

    return Container(
      margin: const EdgeInsets.only(bottom: AppSpacing.md),
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.primarySubtle.withValues(alpha: 0.65),
        borderRadius: BorderRadius.circular(AppRadius.large),
        border: Border.all(color: AppColors.primary.withValues(alpha: 0.22)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                ),
                child: const Icon(
                  Icons.checklist_rounded,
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
                      hasConflict
                          ? 'Saved event details conflict. Choose the event plan to reuse, or enter new details.'
                          : 'Reuse your saved event details for this provider?',
                      style: AppTypography.label.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'All details stay editable. Availability is checked for this provider before applying.',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          for (final entry in candidates) ...[
            _CandidateTile(
              entry: entry,
              compact: compact,
              eventTypeLabel: _formatEventType(
                entry.configuration!.event.eventType,
              ),
              timeLabel: _formatTimeRange(entry.configuration!.event),
              isBusy:
                  busySignature ==
                  sharedEventSignature(entry.configuration!.event),
              anyBusy: anyBusy,
              onSelect: () => onSelect(entry),
            ),
            const SizedBox(height: AppSpacing.xs),
          ],
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: anyBusy ? null : onDismiss,
              child: const Text('Enter new details'),
            ),
          ),
        ],
      ),
    );
  }
}

class _CandidateTile extends StatelessWidget {
  const _CandidateTile({
    required this.entry,
    required this.compact,
    required this.eventTypeLabel,
    required this.timeLabel,
    required this.isBusy,
    required this.anyBusy,
    required this.onSelect,
  });

  final CustomerEventListEntry entry;
  final bool compact;
  final String eventTypeLabel;
  final String? timeLabel;
  final bool isBusy;
  final bool anyBusy;
  final VoidCallback onSelect;

  @override
  Widget build(BuildContext context) {
    final config = entry.configuration!;
    final event = config.event;
    final tierLabel = config.serviceTier != null
        ? preparationServiceLabels[config.serviceTier]
        : null;
    final addressParts = <String>[
      if (event.eventAddress.trim().isNotEmpty) event.eventAddress.trim(),
      if (event.eventLocation.trim().isNotEmpty &&
          event.eventLocation.trim() != event.eventAddress.trim())
        event.eventLocation.trim(),
    ];

    return Container(
      padding: const EdgeInsets.all(AppSpacing.sm + 2),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: AppSpacing.xs,
            runSpacing: AppSpacing.xxs,
            children: [
              Text(
                'From ${entry.providerName} · ${entry.packageName}',
                style: AppTypography.caption.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (tierLabel != null)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primarySubtle,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    tierLabel,
                    style: AppTypography.caption.copyWith(
                      color: AppColors.primaryStrong,
                      fontWeight: FontWeight.w700,
                      fontSize: 11,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: AppSpacing.xs),
          Wrap(
            spacing: AppSpacing.sm,
            runSpacing: AppSpacing.xxs,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (eventTypeLabel.isNotEmpty)
                Text(
                  eventTypeLabel,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              if (event.eventDate.trim().isNotEmpty)
                _MetaItem(
                  icon: Icons.calendar_today_outlined,
                  label: formatSharedEventDate(event.eventDate),
                ),
              if (timeLabel != null)
                _MetaItem(icon: Icons.schedule_outlined, label: timeLabel!),
              if (!compact && event.guestCount > 0)
                _MetaItem(
                  icon: Icons.groups_outlined,
                  label: '${event.guestCount} guests',
                ),
            ],
          ),
          if (addressParts.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.xxs),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Padding(
                  padding: EdgeInsets.only(top: 2),
                  child: Icon(
                    Icons.location_on_outlined,
                    size: 14,
                    color: AppColors.primaryStrong,
                  ),
                ),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    addressParts.join(' · '),
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: AppSpacing.sm),
          OutlinedButton(
            onPressed: anyBusy ? null : onSelect,
            style: OutlinedButton.styleFrom(
              foregroundColor: AppColors.primaryStrong,
              backgroundColor: AppColors.primarySubtle.withValues(alpha: 0.45),
              side: BorderSide(
                color: AppColors.primary.withValues(alpha: 0.35),
              ),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(AppRadius.medium),
              ),
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.sm,
                vertical: 10,
              ),
            ),
            child: isBusy
                ? const Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      SizedBox(
                        width: 14,
                        height: 14,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      ),
                      SizedBox(width: AppSpacing.xs),
                      Text('Checking availability…'),
                    ],
                  )
                : Text(
                    'Use ${entry.providerName}: apply saved details',
                    textAlign: TextAlign.center,
                  ),
          ),
        ],
      ),
    );
  }
}

class _MetaItem extends StatelessWidget {
  const _MetaItem({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 13, color: AppColors.primaryStrong),
        const SizedBox(width: 4),
        Text(
          label,
          style: AppTypography.caption.copyWith(
            color: AppColors.secondaryTextAccessible,
          ),
        ),
      ],
    );
  }
}
