import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../authentication/data/repositories/feasta_repository.dart';
import 'event_list_interactive_helpers.dart';
import 'shared_event_details.dart';

class EventListPlanBar extends StatefulWidget {
  const EventListPlanBar({
    required this.plan,
    required this.onRescheduleDate,
    this.repository,
    this.disabled = false,
    this.onReadinessUpdated,
    super.key,
  });

  final ActiveMobileEventPlan plan;
  final Future<void> Function(String nextDate) onRescheduleDate;
  final FeastaRepository? repository;
  final bool disabled;
  final ValueChanged<Map<String, MobileProviderDateReadiness>>?
      onReadinessUpdated;

  @override
  State<EventListPlanBar> createState() => _EventListPlanBarState();
}

class _EventListPlanBarState extends State<EventListPlanBar> {
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _refreshReadiness();
  }

  @override
  void didUpdateWidget(covariant EventListPlanBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.plan.eventDate != widget.plan.eventDate ||
        oldWidget.plan.eventLocation != widget.plan.eventLocation ||
        oldWidget.plan.configuredProviders.length !=
            widget.plan.configuredProviders.length) {
      _refreshReadiness();
    }
  }

  Future<void> _refreshReadiness() async {
    if (widget.onReadinessUpdated == null ||
        widget.plan.configuredProviders.isEmpty) {
      return;
    }
    final seen = <String, MobileEventPlanProvider>{};
    for (final row in widget.plan.configuredProviders) {
      seen.putIfAbsent(row.providerId, () => row);
    }
    final results = await Future.wait(
      seen.values.map(
        (row) => checkMobileProviderDateReadiness(
          providerId: row.providerId,
          providerName: row.providerName,
          eventDate: row.eventDate.isNotEmpty
              ? row.eventDate
              : widget.plan.eventDate,
          eventLocation: row.eventLocation.isNotEmpty
              ? row.eventLocation
              : widget.plan.eventLocation,
          repository: widget.repository,
        ),
      ),
    );
    if (!mounted) return;
    widget.onReadinessUpdated!({
      for (final result in results) result.providerId: result,
    });
  }

  Future<void> _changeDate() async {
    if (widget.disabled || _saving) return;
    final tomorrow = DateTime.now().add(const Duration(days: 1));
    final current = DateTime.tryParse(widget.plan.eventDate) ?? tomorrow;
    final picked = await showDatePicker(
      context: context,
      initialDate: current.isBefore(tomorrow) ? tomorrow : current,
      firstDate: tomorrow,
      lastDate: DateTime(tomorrow.year + 3, 12, 31),
    );
    if (picked == null || !mounted) return;
    final key = formatIsoDateKey(picked);
    if (!widget.plan.hasDateMismatch && key == widget.plan.eventDate) return;
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      await widget.onRescheduleDate(key);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Could not update the shared event date.');
      }
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final formattedDate = formatSharedEventDate(widget.plan.eventDate);

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.primarySubtle.withValues(alpha: 0.65),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.primary.withValues(alpha: 0.22)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.calendar_today_rounded,
                size: 16,
                color: AppColors.primaryStrong,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'EVENT PLAN',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w800,
                        letterSpacing: 0.7,
                        color: AppColors.primaryStrong,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      widget.plan.hasDateMismatch
                          ? '${widget.plan.distinctDates.length} event dates'
                          : widget.plan.eventLocation != null
                          ? '$formattedDate · ${widget.plan.eventLocation}'
                          : formattedDate,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w800,
                        color: AppColors.mainText,
                      ),
                    ),
                  ],
                ),
              ),
              OutlinedButton(
                style: OutlinedButton.styleFrom(
                  backgroundColor: Colors.white,
                  foregroundColor: AppColors.primaryStrong,
                  side: BorderSide(
                    color: AppColors.primary.withValues(alpha: 0.28),
                  ),
                  visualDensity: VisualDensity.compact,
                  shape: const StadiumBorder(),
                ),
                onPressed: widget.disabled || _saving ? null : _changeDate,
                child: Text(
                  _saving
                      ? 'Saving…'
                      : widget.plan.hasDateMismatch
                      ? 'Align dates'
                      : 'Change',
                ),
              ),
            ],
          ),
          if (widget.plan.hasDateMismatch)
            const Padding(
              padding: EdgeInsets.only(top: 6),
              child: Text(
                'Each provider keeps its own date, or tap Align dates to set one shared date.',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w500,
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
            ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                _error!,
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFFB91C1C),
                ),
              ),
            ),
        ],
      ),
    );
  }
}
