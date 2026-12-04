import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../authentication/data/repositories/feasta_repository.dart';
import 'event_list_interactive_helpers.dart';
import 'shared_event_details.dart';

enum EventListDateCheckOutcomeKind {
  proceedAdd,
  cancelled,
}

class EventListDateCheckResult {
  const EventListDateCheckResult({
    required this.kind,
    this.resolvedEventDate,
  });

  final EventListDateCheckOutcomeKind kind;
  final String? resolvedEventDate;
}

Future<EventListDateCheckResult> showEventListDateCheckDialog({
  required BuildContext context,
  required String targetProviderId,
  required String targetProviderName,
  required String targetPackageName,
  required ActiveMobileEventPlan activePlan,
  List<String>? targetProviderServiceAreas,
  FeastaRepository? repository,
  bool initialDifferentDate = false,
  String? proposedDifferentDate,
}) async {
  final result = await showDialog<EventListDateCheckResult>(
    context: context,
    barrierDismissible: true,
    builder: (dialogContext) => _EventListDateCheckDialog(
      targetProviderId: targetProviderId,
      targetProviderName: targetProviderName,
      targetPackageName: targetPackageName,
      activePlan: activePlan,
      targetProviderServiceAreas: targetProviderServiceAreas,
      repository: repository,
      initialDifferentDate: initialDifferentDate,
      proposedDifferentDate: proposedDifferentDate,
    ),
  );
  return result ??
      const EventListDateCheckResult(
        kind: EventListDateCheckOutcomeKind.cancelled,
      );
}

class _EventListDateCheckDialog extends StatefulWidget {
  const _EventListDateCheckDialog({
    required this.targetProviderId,
    required this.targetProviderName,
    required this.targetPackageName,
    required this.activePlan,
    this.targetProviderServiceAreas,
    this.repository,
    this.initialDifferentDate = false,
    this.proposedDifferentDate,
  });

  final String targetProviderId;
  final String targetProviderName;
  final String targetPackageName;
  final ActiveMobileEventPlan activePlan;
  final List<String>? targetProviderServiceAreas;
  final FeastaRepository? repository;
  final bool initialDifferentDate;
  final String? proposedDifferentDate;

  @override
  State<_EventListDateCheckDialog> createState() =>
      _EventListDateCheckDialogState();
}

class _EventListDateCheckDialogState extends State<_EventListDateCheckDialog> {
  late String _activeDate;
  late String _choice;
  String? _nextDate;
  bool _checkingCurrent = true;
  MobileProviderDateReadiness? _currentReadiness;
  bool _checkingNew = false;
  MobileProviderDateReadiness? _differentDateReadiness;

  @override
  void initState() {
    super.initState();
    _activeDate = widget.activePlan.eventDate;
    _choice = widget.initialDifferentDate ? 'different_date' : 'same_date';
    if (widget.proposedDifferentDate != null &&
        widget.proposedDifferentDate != _activeDate) {
      _nextDate = widget.proposedDifferentDate;
    }
    _checkCurrent();
    if (_choice == 'different_date' && _nextDate != null) {
      _checkDifferentDate(_nextDate!);
    }
  }

  Future<void> _checkCurrent() async {
    setState(() => _checkingCurrent = true);
    final result = await checkMobileProviderDateReadiness(
      providerId: widget.targetProviderId,
      providerName: widget.targetProviderName,
      eventDate: _activeDate,
      eventLocation: widget.activePlan.eventLocation,
      providerServiceAreas: widget.targetProviderServiceAreas,
      repository: widget.repository,
    );
    if (!mounted) return;
    setState(() {
      _currentReadiness = result;
      _checkingCurrent = false;
      if (result.isBlocked) {
        _choice = 'different_date';
      }
    });
  }

  Future<void> _checkDifferentDate(String dateKey) async {
    setState(() {
      _checkingNew = true;
      _differentDateReadiness = null;
    });
    final result = await checkMobileProviderDateReadiness(
      providerId: widget.targetProviderId,
      providerName: widget.targetProviderName,
      eventDate: dateKey,
      eventLocation: widget.activePlan.eventLocation,
      providerServiceAreas: widget.targetProviderServiceAreas,
      repository: widget.repository,
    );
    if (!mounted) return;
    setState(() {
      _differentDateReadiness = result;
      _checkingNew = false;
    });
  }

  Future<void> _pickDifferentDate() async {
    final tomorrow = DateTime.now().add(const Duration(days: 1));
    final initial = DateTime.tryParse(_nextDate ?? _activeDate) ?? tomorrow;
    final picked = await showDatePicker(
      context: context,
      initialDate: initial.isBefore(tomorrow) ? tomorrow : initial,
      firstDate: tomorrow,
      lastDate: DateTime(tomorrow.year + 3, 12, 31),
    );
    if (picked == null || !mounted) return;
    final key = formatIsoDateKey(picked);
    setState(() => _nextDate = key);
    await _checkDifferentDate(key);
  }

  @override
  Widget build(BuildContext context) {
    final formattedActive = formatSharedEventDate(_activeDate);
    final sameDateBlocked = _currentReadiness?.isBlocked ?? false;
    final differentDateBlocked = _differentDateReadiness?.isBlocked ?? false;
    final canConfirmAdd = _choice == 'same_date'
        ? !_checkingCurrent && !sameDateBlocked
        : !_checkingNew && !differentDateBlocked;

    return AlertDialog(
      title: Text(
        widget.activePlan.hasDateMismatch
            ? 'Add to your Event List?'
            : 'Book for your $formattedActive event?',
        style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700),
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              widget.activePlan.hasDateMismatch
                  ? 'Your Event List already has ${widget.activePlan.distinctDates.length} event dates. Choose whether ${widget.targetProviderName} · ${widget.targetPackageName} is for $formattedActive or a different date.'
                  : 'Your Event List is planned for $formattedActive'
                        '${widget.activePlan.eventLocation != null ? ' in ${widget.activePlan.eventLocation}' : ''}. '
                        'Confirm whether ${widget.targetProviderName} · ${widget.targetPackageName} is for the same date or a different date.',
              style: const TextStyle(
                fontSize: 13,
                color: AppColors.secondaryTextAccessible,
              ),
            ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: sameDateBlocked
                    ? const Color(0xFFFEF2F2)
                    : AppColors.primarySubtle,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (_checkingCurrent)
                    const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  else
                    Icon(
                      sameDateBlocked
                          ? Icons.warning_amber_rounded
                          : Icons.check_circle_outline_rounded,
                      size: 18,
                      color: sameDateBlocked
                          ? const Color(0xFFB91C1C)
                          : AppColors.primaryStrong,
                    ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _checkingCurrent
                              ? 'Checking availability & service area…'
                              : _currentReadiness?.label ?? 'Ready to review',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: sameDateBlocked
                                ? const Color(0xFFB91C1C)
                                : AppColors.primaryStrong,
                          ),
                        ),
                        if (!_checkingCurrent &&
                            _currentReadiness?.detail != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(
                              _currentReadiness!.detail,
                              style: const TextStyle(
                                fontSize: 11,
                                color: AppColors.secondaryTextAccessible,
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            RadioGroup<String>(
              groupValue: _choice,
              onChanged: (v) {
                if (v == null) return;
                if (v == 'same_date' && sameDateBlocked) return;
                setState(() => _choice = v);
              },
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  RadioListTile<String>(
                    contentPadding: EdgeInsets.zero,
                    value: 'same_date',
                    enabled: !sameDateBlocked,
                    title: Text(
                      'Same date — $formattedActive',
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(
                      sameDateBlocked
                          ? 'Unavailable for this date. Select Different date below.'
                          : 'Add to your Event List for this same event date.',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                  RadioListTile<String>(
                    contentPadding: EdgeInsets.zero,
                    value: 'different_date',
                    title: const Text(
                      'Different date',
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    subtitle: Text(
                      'Add to your Event List for another date without changing your $formattedActive booking.',
                      style: const TextStyle(fontSize: 12),
                    ),
                  ),
                ],
              ),
            ),
            if (_choice == 'different_date') ...[
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Check date availability for ${widget.targetProviderName} (optional)',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: AppColors.mainText,
                      ),
                    ),
                    const SizedBox(height: 8),
                    OutlinedButton.icon(
                      onPressed: _pickDifferentDate,
                      icon: const Icon(Icons.calendar_today_outlined, size: 16),
                      label: Text(
                        _nextDate == null
                            ? 'Check another date (optional)'
                            : formatSharedEventDate(_nextDate!),
                      ),
                    ),
                    if (_checkingNew) ...[
                      const SizedBox(height: 8),
                      const Text(
                        'Checking provider availability…',
                        style: TextStyle(fontSize: 12),
                      ),
                    ] else if (_differentDateReadiness != null) ...[
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              '${widget.targetProviderName} · ${formatSharedEventDate(_nextDate!)}',
                              style: const TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          Text(
                            _differentDateReadiness!.label,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w700,
                              color: differentDateBlocked
                                  ? const Color(0xFFB91C1C)
                                  : AppColors.primaryStrong,
                            ),
                          ),
                        ],
                      ),
                    ] else ...[
                      const SizedBox(height: 6),
                      const Text(
                        'You can set the exact date and time when customizing this package from your Event List. Existing bookings stay unchanged.',
                        style: TextStyle(
                          fontSize: 11,
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(
            const EventListDateCheckResult(
              kind: EventListDateCheckOutcomeKind.cancelled,
            ),
          ),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: canConfirmAdd
              ? () => Navigator.of(context).pop(
                    EventListDateCheckResult(
                      kind: EventListDateCheckOutcomeKind.proceedAdd,
                      resolvedEventDate: _choice == 'same_date'
                          ? _activeDate
                          : _nextDate,
                    ),
                  )
              : null,
          child: const Text('Add to Event List'),
        ),
      ],
    );
  }
}
