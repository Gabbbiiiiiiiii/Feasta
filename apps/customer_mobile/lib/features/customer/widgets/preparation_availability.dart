import 'dart:async';
import 'dart:convert';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';

typedef PreparationAvailabilityCheck =
    Future<dynamic> Function(Map<String, dynamic> input);

/// Read-only advisory check. Never reserves capacity or submits a booking.
class PreparationAvailability extends StatefulWidget {
  const PreparationAvailability({
    super.key,
    required this.packageId,
    required this.providerId,
    required this.date,
    required this.start,
    required this.end,
    required this.guests,
    this.serviceTier,
    this.addonIds = const [],
    this.providerName = 'Provider',
    this.check,
  });
  final String packageId, providerId;
  final String providerName;
  final DateTime? date;
  final TimeOfDay? start, end;
  final int guests;
  final String? serviceTier;
  final List<String> addonIds;
  final PreparationAvailabilityCheck? check;
  @override
  State<PreparationAvailability> createState() =>
      _PreparationAvailabilityState();
}

class _PreparationAvailabilityState extends State<PreparationAvailability> {
  bool _available = false;
  Timer? _timer;
  int _generation = 0;
  String? _key;
  String _message =
      'Select a valid date, start/end time and guest count to check availability.';
  static const _reasons = {
    'PROVIDER_NOT_OPERATIONAL',
    'PROVIDER_SCHEDULE_INVALID',
    'SERVICE_CATEGORY_NOT_SUPPORTED',
    'EVENT_DATE_INVALID',
    'EVENT_TIME_INVALID',
    'OUTSIDE_OPERATING_DAY',
    'BLOCKED_DATE',
    'LEAD_TIME_NOT_MET',
    'MAX_EVENTS_REACHED',
    'TIME_CONFLICT',
    'GUEST_CAPACITY_BELOW_MINIMUM',
    'GUEST_CAPACITY_EXCEEDED',
  };
  @override
  void initState() {
    super.initState();
    _schedule();
  }

  @override
  void didUpdateWidget(covariant PreparationAvailability oldWidget) {
    super.didUpdateWidget(oldWidget);
    _schedule();
  }

  void _schedule() {
    final date = widget.date;
    final start = widget.start;
    final end = widget.end;
    final dropOff = widget.serviceTier == 'drop_off';
    Map<String, dynamic>? input;
    if (date != null &&
        start != null &&
        widget.guests > 0 &&
        DateTime(
          date.year,
          date.month,
          date.day,
          start.hour,
          start.minute,
        ).isAfter(DateTime.now()) &&
        end != null &&
        end.hour * 60 + end.minute > start.hour * 60 + start.minute) {
      String time(TimeOfDay value) =>
          '${value.hour.toString().padLeft(2, '0')}:${value.minute.toString().padLeft(2, '0')}';
      input = {
        'packageId': widget.packageId,
        'addonIds': widget.addonIds.toSet().toList()..sort(),
        'eventDate':
            '${date.year}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}',
        'eventTime': time(start),
        'eventEndTime': time(end),
        if (widget.serviceTier != null) 'serviceTier': widget.serviceTier,
        'guestCount': widget.guests,
      };
    }
    final key = input == null
        ? null
        : '${widget.providerId}:${jsonEncode(input)}';
    if (key == _key) return;
    _key = key;
    _available = false;
    final generation = ++_generation;
    _timer?.cancel();
    _message = input == null
        ? (dropOff
              ? 'Select a valid date, estimated drop-off time, end time and guest count to check availability.'
              : 'Select a valid date, start/end time and guest count to check availability.')
        : 'Checking availability…';
    if (input != null) {
      final payload = input;
      _timer = Timer(
        const Duration(milliseconds: 600),
        () => _run(payload, generation),
      );
    }
  }

  Future<void> _run(Map<String, dynamic> input, int generation) async {
    String message;
    bool verifiedAvailable = false;
    try {
      final dynamic response = widget.check != null
          ? await widget.check!(input)
          : (await FirebaseFunctions.instanceFor(region: 'asia-southeast1')
                    .httpsCallable(
                      'checkCustomerProviderAvailability',
                      options: HttpsCallableOptions(
                        timeout: const Duration(seconds: 30),
                      ),
                    )
                    .call<dynamic>(input))
                .data;
      final results = response is Map ? response['results'] : null;
      if (results is! List) throw const FormatException();
      final matching = results
          .where(
            (item) => item is Map && item['providerId'] == widget.providerId,
          )
          .toList();
      if (matching.length != 1) throw const FormatException();
      final result = matching.single as Map;
      final available = result['available'];
      final reason = result['reasonCode'];
      final detail = result['message'];
      if (available is! bool ||
          detail is! String ||
          detail.trim().isEmpty ||
          detail.length > 240 ||
          (available ? reason != null : !_reasons.contains(reason))) {
        throw const FormatException();
      }
      verifiedAvailable = available;
      message = available
          ? 'Available for your selected event.'
          : 'Unavailable: ${detail.trim()}';
    } catch (_) {
      message =
          'Availability could not be verified. Check your connection and sign-in, then retry.';
    }
    if (!mounted || generation != _generation) return;
    setState(() {
      _message = message;
      _available = verifiedAvailable;
    });
  }

  @override
  void dispose() {
    ++_generation;
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isChecking = _message.startsWith('Checking availability');
    final isUnavailable = _message.startsWith('Unavailable:');
    final isError = _message.startsWith('Availability could');

    final Color bgColor;
    final Color borderColor;
    final Color iconColor;
    final Color textColor;
    final IconData icon;

    if (_available) {
      bgColor = AppColors.successSubtle;
      borderColor = AppColors.success.withValues(alpha: 0.28);
      iconColor = AppColors.success;
      textColor = AppColors.success;
      icon = Icons.check_circle_rounded;
    } else if (isUnavailable || isError) {
      bgColor = AppColors.errorSubtle;
      borderColor = AppColors.error.withValues(alpha: 0.28);
      iconColor = AppColors.error;
      textColor = AppColors.error;
      icon = Icons.event_busy_rounded;
    } else if (isChecking) {
      bgColor = AppColors.primarySubtle;
      borderColor = AppColors.primary.withValues(alpha: 0.22);
      iconColor = AppColors.primaryStrong;
      textColor = AppColors.primaryStrong;
      icon = Icons.schedule_rounded;
    } else {
      bgColor = AppColors.surface;
      borderColor = AppColors.border;
      iconColor = AppColors.secondaryTextAccessible;
      textColor = AppColors.secondaryTextAccessible;
      icon = Icons.event_available_outlined;
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Semantics(
            liveRegion: true,
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(
                horizontal: 14,
                vertical: 12,
              ),
              decoration: BoxDecoration(
                color: bgColor,
                borderRadius: BorderRadius.circular(AppRadius.medium),
                border: Border.all(color: borderColor),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(top: 1),
                    child: Icon(icon, size: 18, color: iconColor),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (_available) ...[
                          Text(
                            '${widget.providerName} is available',
                            style: AppTypography.label.copyWith(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                              color: AppColors.success,
                            ),
                          ),
                          const SizedBox(height: 2),
                        ],
                        Text(
                          _message,
                          style: AppTypography.caption.copyWith(
                            fontSize: 13,
                            height: 1.4,
                            color: textColor,
                            fontWeight: _available || isUnavailable || isChecking
                                ? FontWeight.w600
                                : FontWeight.w500,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          if (isError)
            Padding(
              padding: const EdgeInsets.only(top: AppSpacing.xxs),
              child: TextButton.icon(
                onPressed: () {
                  setState(() {
                    _key = null;
                    _schedule();
                  });
                },
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Retry availability'),
              ),
            ),
        ],
      ),
    );
  }
}
