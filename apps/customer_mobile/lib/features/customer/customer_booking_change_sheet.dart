import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/catering_schedule.dart';
import '../../shared/models/provider_calendar_month.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'customer_booking_change_client.dart';
import 'widgets/provider_calendar.dart';

typedef BookingChangeSubmitter =
    Future<BookingChangeSubmissionResult> Function({
      required String providerRequestId,
      required String reason,
      required Map<String, dynamic> requestedChanges,
      required String idempotencyKey,
    });

class CustomerBookingChangeSheet extends StatefulWidget {
  const CustomerBookingChangeSheet({
    required this.statusData,
    this.client,
    this.loadCalendarMonth,
    this.submitChange,
    super.key,
  });

  final BookingChangeStatusModel statusData;
  final CustomerBookingChangeClient? client;
  final CalendarMonthLoader? loadCalendarMonth;
  final BookingChangeSubmitter? submitChange;

  @override
  State<CustomerBookingChangeSheet> createState() =>
      _CustomerBookingChangeSheetState();
}

class _CustomerBookingChangeSheetState
    extends State<CustomerBookingChangeSheet> {
  static const _quickReasons = [
    'I accidentally selected the wrong event date when booking.',
    'Our event schedule moved to a new date.',
    'We need to update the event time or venue details.',
  ];

  late String _eventDate;
  late String _eventTime;
  late String _eventEndTime;
  late String _eventLocation;
  late final TextEditingController _addressController;
  late final TextEditingController _notesController;
  late final TextEditingController _reasonController;

  bool _submitting = false;
  bool _validationAttempted = false;
  String? _error;
  String? _idempotencyKey;

  bool get _isDropOff =>
      cateringScheduleMode(widget.statusData.serviceTier) ==
      CateringScheduleMode.dropOffTime;

  @override
  void initState() {
    super.initState();
    final current = widget.statusData.currentDetails;
    _eventDate = current.eventDate;
    _eventTime = current.eventTime;
    _eventEndTime = current.eventEndTime ?? '';
    _eventLocation = current.eventLocation;
    _addressController = TextEditingController(text: current.eventAddress);
    _notesController = TextEditingController(text: current.specialRequest);
    _reasonController = TextEditingController();
  }

  @override
  void dispose() {
    _addressController.dispose();
    _notesController.dispose();
    _reasonController.dispose();
    super.dispose();
  }

  Map<String, dynamic> _buildRequestedChanges() {
    final current = widget.statusData.currentDetails;
    final patch = <String, dynamic>{};
    if (_eventDate != current.eventDate) patch['eventDate'] = _eventDate;
    if (_eventTime != current.eventTime) patch['eventTime'] = _eventTime;
    final normalizedEnd = _eventEndTime.trim().isEmpty
        ? null
        : _eventEndTime.trim();
    if (normalizedEnd != current.eventEndTime) {
      patch['eventEndTime'] = normalizedEnd;
    }
    if (_eventLocation.trim() != current.eventLocation) {
      patch['eventLocation'] = _eventLocation.trim();
    }
    if (_addressController.text.trim() != current.eventAddress) {
      patch['eventAddress'] = _addressController.text.trim();
    }
    if (_notesController.text.trim() != current.specialRequest) {
      patch['specialRequest'] = _notesController.text.trim();
    }
    return patch;
  }

  Future<void> _pickDate() async {
    if (_submitting) return;
    final parsed = _parseIsoDate(_eventDate);
    final loader =
        widget.loadCalendarMonth ??
        (String providerId, String month) =>
            FeastaRepository().getProviderCalendarMonth(providerId, month);

    final picked = await showModalBottomSheet<DateTime>(
      context: context,
      isScrollControlled: true,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => ProviderCalendar(
        providerId: widget.statusData.providerId,
        loadMonth: loader,
        selectedDate: parsed,
        allowUnavailableSelection: true,
      ),
    );
    if (!mounted || picked == null) return;
    setState(() {
      _eventDate = calendarDateKey(picked);
      _idempotencyKey = null;
      _error = null;
    });
  }

  Future<void> _pickTime({required bool isEnd}) async {
    if (_submitting) return;
    final parsedStart = _parseTimeOfDay(_eventTime);
    final parsedEnd = _parseTimeOfDay(_eventEndTime);
    final initial = isEnd
        ? (parsedEnd ??
              _suggestedEndTime(parsedStart, dropOff: _isDropOff) ??
              const TimeOfDay(hour: 13, minute: 0))
        : (parsedStart ?? const TimeOfDay(hour: 10, minute: 30));
    final helpText = isEnd
        ? (_isDropOff
              ? 'Select drop-off end time (Manila time)'
              : 'Select event end time (Manila time)')
        : (_isDropOff
              ? 'Select estimated drop-off time (Manila time)'
              : 'Select event start time (Manila time)');
    final picked = await showTimePicker(
      context: context,
      initialTime: initial,
      helpText: helpText,
      builder: (dialogContext, child) => MediaQuery(
        data: MediaQuery.of(
          dialogContext,
        ).copyWith(alwaysUse24HourFormat: false),
        child: child ?? const SizedBox.shrink(),
      ),
    );
    if (!mounted || picked == null) return;
    final formatted =
        '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    setState(() {
      if (isEnd) {
        _eventEndTime = formatted;
      } else {
        _eventTime = formatted;
      }
      _idempotencyKey = null;
      _error = null;
    });
  }

  Future<void> _submit() async {
    if (_submitting) return;
    setState(() {
      _validationAttempted = true;
      _error = null;
    });

    final patch = _buildRequestedChanges();
    final reason = _reasonController.text.trim();

    if (patch.isEmpty) {
      setState(() {
        _error = 'Choose a new event date or update at least one event detail.';
      });
      return;
    }

    final timeEdited =
        patch.containsKey('eventTime') || patch.containsKey('eventEndTime');
    if (timeEdited) {
      final startTime = _parseTimeOfDay(_eventTime);
      final endTime = _parseTimeOfDay(_eventEndTime);
      if (startTime == null) {
        setState(() {
          _error = _isDropOff
              ? 'Select the estimated drop-off time.'
              : 'Select the event start time.';
        });
        return;
      }
      if (endTime == null) {
        setState(() {
          _error = _isDropOff
              ? 'Select the drop-off end time.'
              : 'Select the event end time.';
        });
        return;
      }
      if (_minutesOfDay(endTime) <= _minutesOfDay(startTime)) {
        setState(() {
          _error = 'End time must be later than the start time.';
        });
        return;
      }
    }

    if (reason.length < 10 || reason.length > 500) {
      setState(() {
        _error = 'Please enter a reason between 10 and 500 characters.';
      });
      return;
    }

    final key =
        _idempotencyKey ??
        CustomerBookingChangeClient.createIdempotencyKey(
          widget.statusData.providerRequestId,
        );
    _idempotencyKey = key;

    setState(() => _submitting = true);
    try {
      final submitFn =
          widget.submitChange ??
          (widget.client ?? CustomerBookingChangeClient()).submitChange;
      final result = await submitFn(
        providerRequestId: widget.statusData.providerRequestId,
        reason: reason,
        requestedChanges: patch,
        idempotencyKey: key,
      );
      if (!mounted) return;
      Navigator.of(context).pop(result);
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _error = error.toString().replaceFirst('Bad state: ', '');
      });
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).viewInsets.bottom;
    final reasonLen = _reasonController.text.trim().length;
    final current = widget.statusData.currentDetails;
    final serviceAreas = widget.statusData.providerServiceAreas;

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(bottom: bottomInset),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.screen,
            AppSpacing.md,
            AppSpacing.screen,
            AppSpacing.xl,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Row(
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
                      Icons.edit_calendar_rounded,
                      color: AppColors.primaryStrong,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'Request booking change',
                          style: AppTypography.sectionTitle.copyWith(
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                        Text(
                          'Send to ${widget.statusData.providerName} for calendar review',
                          style: AppTypography.caption.copyWith(
                            color: AppColors.secondaryTextAccessible,
                          ),
                        ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Close',
                    onPressed: _submitting ? null : () => Navigator.pop(context),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Container(
                padding: const EdgeInsets.all(AppSpacing.sm),
                decoration: BoxDecoration(
                  color: AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                  border: Border.all(
                    color: AppColors.primary.withValues(alpha: 0.2),
                  ),
                ),
                child: Text(
                  'Current confirmed schedule: ${_formatReadableDate(current.eventDate)}'
                  '${formatManilaClockTimeRange(current.eventTime, current.eventEndTime).isNotEmpty ? ' · ${formatManilaClockTimeRange(current.eventTime, current.eventEndTime)}' : ''}. '
                  'Your confirmed booking stays active until approved. Package, guest count, and paid amount do not change '
                  '(${widget.statusData.remainingChangesAllowed} of ${widget.statusData.maxApprovedChanges} changes left).',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.mainText,
                    height: 1.4,
                  ),
                ),
              ),
              if (widget.statusData.isMultiProvider) ...[
                const SizedBox(height: AppSpacing.sm),
                Container(
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  decoration: BoxDecoration(
                    color: AppColors.warningBorder.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(AppRadius.medium),
                    border: Border.all(
                      color: AppColors.warningBorder.withValues(alpha: 0.4),
                    ),
                  ),
                  child: Text(
                    'This event includes multiple providers. Remember to send change requests to your other providers if the full event date moves.',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.mainText,
                      height: 1.4,
                    ),
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: AppSpacing.sm),
                Container(
                  padding: const EdgeInsets.all(AppSpacing.sm),
                  decoration: BoxDecoration(
                    color: AppColors.error.withValues(alpha: 0.10),
                    borderRadius: BorderRadius.circular(AppRadius.medium),
                    border: Border.all(
                      color: AppColors.error.withValues(alpha: 0.35),
                    ),
                  ),
                  child: Text(
                    _error!,
                    style: AppTypography.bodySmall.copyWith(
                      color: AppColors.error,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              Text(
                'Preferred event date *',
                style: AppTypography.label.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              OutlinedButton.icon(
                onPressed: _submitting ? null : _pickDate,
                icon: const Icon(Icons.calendar_month_rounded),
                label: Text(_formatReadableDate(_eventDate)),
                style: OutlinedButton.styleFrom(
                  alignment: Alignment.centerLeft,
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.md,
                    vertical: 14,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.medium),
                  ),
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Tap to open ${widget.statusData.providerName}\'s calendar. Requests must be at least 24 hours before the event.',
                style: AppTypography.caption.copyWith(
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                'Reason for change *',
                style: AppTypography.label.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  for (final preset in _quickReasons)
                    ActionChip(
                      label: Text(
                        preset,
                        style: AppTypography.caption.copyWith(
                          color: AppColors.mainText,
                        ),
                      ),
                      onPressed: _submitting
                          ? null
                          : () => setState(() {
                              _reasonController.text = preset;
                              _error = null;
                            }),
                    ),
                ],
              ),
              const SizedBox(height: AppSpacing.xs),
              TextField(
                controller: _reasonController,
                enabled: !_submitting,
                maxLines: 3,
                maxLength: 500,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  hintText:
                      'Example: Accidentally selected Dec 31 instead of Dec 30.',
                  filled: true,
                  fillColor: AppColors.surfaceMuted,
                  errorText: _validationAttempted && reasonLen < 10
                      ? 'Enter at least 10 characters.'
                      : null,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(AppRadius.medium),
                  ),
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Theme(
                data: Theme.of(context).copyWith(
                  dividerColor: Colors.transparent,
                ),
                child: ExpansionTile(
                  tilePadding: EdgeInsets.zero,
                  title: Text(
                    'Also update time, venue, or notes (optional)',
                    style: AppTypography.label.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  children: [
                    if (_isDropOff) ...[
                      Align(
                        alignment: Alignment.centerLeft,
                        child: Text(
                          'Delivery window for your event location, for example 10:30 AM to 11:00 AM (Manila time).',
                          style: AppTypography.caption.copyWith(
                            color: AppColors.secondaryTextAccessible,
                            height: 1.35,
                          ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                    ],
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.end,
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Text(
                                _isDropOff
                                    ? dropOffTimeLabel
                                    : eventStartTimeLabel,
                                style: AppTypography.caption.copyWith(
                                  color: AppColors.mainText,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 4),
                              OutlinedButton.icon(
                                onPressed: _submitting
                                    ? null
                                    : () => _pickTime(isEnd: false),
                                icon: const Icon(
                                  Icons.schedule_rounded,
                                  size: 18,
                                ),
                                label: Text(
                                  _displayTime(_eventTime, fallback: 'Select'),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: AppSpacing.sm),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Text(
                                _isDropOff
                                    ? dropOffEndTimeLabel
                                    : eventEndTimeLabel,
                                style: AppTypography.caption.copyWith(
                                  color: AppColors.mainText,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 4),
                              OutlinedButton.icon(
                                onPressed: _submitting
                                    ? null
                                    : () => _pickTime(isEnd: true),
                                icon: const Icon(
                                  Icons.schedule_rounded,
                                  size: 18,
                                ),
                                label: Text(
                                  _displayTime(
                                    _eventEndTime,
                                    fallback: 'Select',
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Align(
                      alignment: Alignment.centerLeft,
                      child: Text(
                        formatManilaClockTimeRange(
                              _eventTime,
                              _eventEndTime,
                            ).isNotEmpty
                            ? '${_isDropOff ? 'Selected delivery window' : 'Selected schedule'}: '
                                '${formatManilaClockTimeRange(_eventTime, _eventEndTime)} · '
                                'Philippine Standard Time (Manila, 12-hour AM/PM).'
                            : 'All times use Philippine Standard Time (Manila, 12-hour AM/PM).',
                        style: AppTypography.caption.copyWith(
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    if (serviceAreas.isNotEmpty)
                      DropdownButtonFormField<String>(
                        initialValue: serviceAreas.contains(_eventLocation)
                            ? _eventLocation
                            : null,
                        decoration: InputDecoration(
                          labelText: 'City / municipality',
                          filled: true,
                          fillColor: AppColors.surfaceMuted,
                          border: OutlineInputBorder(
                            borderRadius: BorderRadius.circular(
                              AppRadius.medium,
                            ),
                          ),
                        ),
                        items: [
                          for (final area in serviceAreas)
                            DropdownMenuItem(value: area, child: Text(area)),
                        ],
                        onChanged: _submitting
                            ? null
                            : (val) {
                                if (val != null) {
                                  setState(() {
                                    _eventLocation = val;
                                    _idempotencyKey = null;
                                  });
                                }
                              },
                      ),
                    const SizedBox(height: AppSpacing.sm),
                    TextField(
                      controller: _addressController,
                      enabled: !_submitting,
                      maxLength: 500,
                      decoration: InputDecoration(
                        labelText: 'Venue / street address',
                        filled: true,
                        fillColor: AppColors.surfaceMuted,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(AppRadius.medium),
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    TextField(
                      controller: _notesController,
                      enabled: !_submitting,
                      maxLines: 2,
                      maxLength: 1000,
                      decoration: InputDecoration(
                        labelText: 'Event notes (optional)',
                        filled: true,
                        fillColor: AppColors.surfaceMuted,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(AppRadius.medium),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              FeastaPrimaryButton(
                label: _submitting
                    ? 'Checking availability and sending…'
                    : 'Send change request',
                onPressed: _submitting ? null : _submit,
              ),
              const SizedBox(height: AppSpacing.xs),
              TextButton(
                onPressed: _submitting ? null : () => Navigator.pop(context),
                child: const Text('Keep current booking'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

DateTime? _parseIsoDate(String value) {
  final match = RegExp(r'^(\d{4})-(\d{2})-(\d{2})$').firstMatch(value.trim());
  if (match == null) return null;
  return DateTime(
    int.parse(match.group(1)!),
    int.parse(match.group(2)!),
    int.parse(match.group(3)!),
  );
}

TimeOfDay? _parseTimeOfDay(String value) {
  final match = RegExp(r'^([01]\d|2[0-3]):([0-5]\d)$').firstMatch(value.trim());
  if (match == null) return null;
  return TimeOfDay(
    hour: int.parse(match.group(1)!),
    minute: int.parse(match.group(2)!),
  );
}

int _minutesOfDay(TimeOfDay value) => value.hour * 60 + value.minute;

TimeOfDay? _suggestedEndTime(TimeOfDay? start, {required bool dropOff}) {
  if (start == null) return null;
  final total = _minutesOfDay(start) + (dropOff ? 30 : 60);
  if (total >= 24 * 60) return const TimeOfDay(hour: 23, minute: 59);
  return TimeOfDay(hour: total ~/ 60, minute: total % 60);
}

String _displayTime(String value, {required String fallback}) {
  final formatted = formatManilaClockTime(value);
  return formatted.isEmpty ? fallback : formatted;
}

String _formatReadableDate(String dateKey) {
  final date = _parseIsoDate(dateKey);
  if (date == null) return dateKey.isEmpty ? 'Select date' : dateKey;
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
  return '${months[date.month - 1]} ${date.day}, ${date.year}';
}
