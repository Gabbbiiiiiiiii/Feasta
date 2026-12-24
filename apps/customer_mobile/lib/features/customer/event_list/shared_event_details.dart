import 'dart:convert';

import '../../../core/helpers/best_fit_area.dart';
import '../../../shared/models/catering_schedule.dart';
import '../../../shared/models/customer_event_list.dart';
import '../../../shared/models/provider_calendar_month.dart';

Map<String, dynamic> sharedEventDetails(CustomerEventListEvent event) =>
    Map.of(event.toJson())..remove('specialRequest');

String sharedEventSignature(CustomerEventListEvent event) =>
    jsonEncode(sharedEventDetails(event));

/// Keep every distinct plan visible; never choose a conflicting plan implicitly.
List<CustomerEventListEntry> sharedEventCandidates(
  Iterable<CustomerEventListEntry> entries,
  String providerId, {
  bool includeSameProvider = false,
}) {
  final seen = <String>{};
  return entries.where((entry) {
    final event = entry.configuration?.event;
    return (includeSameProvider || entry.providerId != providerId) &&
        event != null &&
        seen.add(sharedEventSignature(event));
  }).toList();
}

Map<String, dynamic> compatibleSharedEvent(
  CustomerEventListEvent event, {
  required List<String> eventTypes,
  required int minimum,
  int? maximum,
  required DateTime now,
}) {
  final futureDate =
      event.eventDate.compareTo(calendarDateKey(manilaToday(now))) > 0;
  final locationValid = normalizeBestFitArea(event.eventLocation) != null;
  return {
    if (eventTypes.contains(event.eventType)) 'eventType': event.eventType,
    if (futureDate) ...{
      'eventDate': event.eventDate,
      'eventTime': event.eventTime,
      'eventEndTime': event.eventEndTime,
    },
    if (event.guestCount >= minimum && event.guestCount <= (maximum ?? 10000))
      'guestCount': event.guestCount,
    if (locationValid) ...{
      'eventLocation': event.eventLocation,
      'eventAddress': event.eventAddress,
    },
  };
}

class SharedEventPrefillPlan {
  const SharedEventPrefillPlan({
    this.eventType,
    this.eventDate,
    this.eventTime,
    this.eventEndTime,
    this.guestCount,
    this.eventLocation,
    this.eventAddress,
    this.matchedServiceTier,
    required this.skippedReasons,
    required this.summary,
  });

  final String? eventType;
  final String? eventDate;
  final String? eventTime;
  final String? eventEndTime;
  final int? guestCount;
  final String? eventLocation;
  final String? eventAddress;
  final String? matchedServiceTier;
  final List<String> skippedReasons;
  final String summary;
}

String formatSharedEventDate(String dateKey) {
  final parsed = DateTime.tryParse(dateKey);
  if (parsed == null) return dateKey;
  const months = [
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
  return '${months[parsed.month - 1]} ${parsed.day}, ${parsed.year}';
}

String? formatSharedEventClock(String raw) {
  final trimmed = raw.trim();
  final match = RegExp(r'^([01]\d|2[0-3]):([0-5]\d)').firstMatch(trimmed);
  if (match == null) return null;
  final hour24 = int.parse(match.group(1)!);
  final minute = match.group(2)!;
  final period = hour24 >= 12 ? 'PM' : 'AM';
  final hour12 = hour24 % 12 == 0 ? 12 : hour24 % 12;
  return '$hour12:$minute $period';
}

SharedEventPrefillPlan planSharedEventPrefill(
  CustomerEventListEntry candidate, {
  List<String>? eventTypes,
  int? minimum,
  int? maximum,
  required DateTime now,
  bool allowToday = false,
  bool dateUnavailable = false,
  bool requireValidArea = true,
  CateringScheduleMode? targetScheduleMode,
  String? selectedServiceTier,
  Iterable<String>? availableTiers,
}) {
  final config = candidate.configuration!;
  final event = config.event;
  final skippedReasons = <String>[];

  final candidateTier = config.serviceTier;
  final matchedServiceTier =
      selectedServiceTier == null &&
          candidateTier != null &&
          (availableTiers?.contains(candidateTier) ?? false)
      ? candidateTier
      : null;

  final effectiveTargetTier = selectedServiceTier ?? matchedServiceTier;
  final sourceMode = cateringScheduleMode(candidateTier);
  final targetMode =
      targetScheduleMode ??
      (effectiveTargetTier != null
          ? cateringScheduleMode(effectiveTargetTier)
          : CateringScheduleMode.eventRange);

  String? eventType;
  if (eventTypes != null) {
    if (eventTypes.contains(event.eventType)) {
      eventType = event.eventType;
    } else if (event.eventType.trim().isNotEmpty) {
      skippedReasons.add(
        'Your saved event type is not supported by this package — choose an event type.',
      );
    }
  }

  String? eventDate;
  String? eventTime;
  String? eventEndTime;
  final todayKey = calendarDateKey(manilaToday(now));
  final dateAllowed = allowToday
      ? event.eventDate.compareTo(todayKey) >= 0
      : event.eventDate.compareTo(todayKey) > 0;
  if (!dateAllowed) {
    skippedReasons.add(
      'Your saved event date has passed — choose a future date.',
    );
  } else if (dateUnavailable) {
    skippedReasons.add(
      '${formatSharedEventDate(event.eventDate)} is unavailable for this provider — choose another date.',
    );
  } else {
    eventDate = event.eventDate;
    if (sourceMode == targetMode) {
      if (event.eventTime.trim().isNotEmpty) {
        eventTime = event.eventTime.trim();
      }
      if (event.eventEndTime.trim().isNotEmpty) {
        eventEndTime = event.eventEndTime.trim();
      }
    } else if (targetMode == CateringScheduleMode.dropOffTime) {
      skippedReasons.add(
        'Enter your preferred drop-off time (your saved item used an event schedule).',
      );
    } else {
      skippedReasons.add(
        'Enter your event start and end time (your saved item used a drop-off delivery window).',
      );
    }
  }

  int? guestCount;
  if (minimum != null || maximum != null) {
    final min = minimum ?? 1;
    final max = maximum ?? 10000;
    if (event.guestCount >= min && event.guestCount <= max) {
      guestCount = event.guestCount;
    } else {
      skippedReasons.add(
        '${event.guestCount} guests is outside this package\'s $min–$max guest range — enter a valid guest count.',
      );
    }
  }

  String? eventLocation;
  String? eventAddress;
  final areaValid =
      !requireValidArea || normalizeBestFitArea(event.eventLocation) != null;
  if (areaValid) {
    eventLocation = event.eventLocation;
    eventAddress = event.eventAddress;
  } else if (event.eventLocation.trim().isNotEmpty ||
      event.eventAddress.trim().isNotEmpty) {
    skippedReasons.add('Confirm your event city or municipality.');
  }

  final summary = skippedReasons.isNotEmpty
      ? 'Saved event details applied where supported. ${skippedReasons.join(' ')}'
      : 'Shared event details applied where supported. Review the date, guest count and venue. Availability and current terms still require verification.';

  return SharedEventPrefillPlan(
    eventType: eventType,
    eventDate: eventDate,
    eventTime: eventTime,
    eventEndTime: eventEndTime,
    guestCount: guestCount,
    eventLocation: eventLocation,
    eventAddress: eventAddress,
    matchedServiceTier: matchedServiceTier,
    skippedReasons: skippedReasons,
    summary: summary,
  );
}
