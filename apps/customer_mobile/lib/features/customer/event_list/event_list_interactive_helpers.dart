import '../../../core/helpers/best_fit_area.dart';
import '../../../shared/models/customer_event_list.dart';
import '../../../shared/models/customer_event_list_cloud_contract.dart';
import '../../../shared/models/provider_calendar_month.dart';
import '../../authentication/data/repositories/feasta_repository.dart';

class MobileEventPlanProvider {
  const MobileEventPlanProvider({
    required this.providerId,
    required this.providerName,
    required this.packageId,
    required this.eventDate,
    required this.eventLocation,
  });

  final String providerId;
  final String providerName;
  final String packageId;
  final String eventDate;
  final String eventLocation;
}

class ActiveMobileEventPlan {
  const ActiveMobileEventPlan({
    required this.eventDate,
    required this.eventLocation,
    required this.hasDateMismatch,
    required this.distinctDates,
    required this.configuredProviders,
  });

  final String eventDate;
  final String? eventLocation;
  final bool hasDateMismatch;
  final List<String> distinctDates;
  final List<MobileEventPlanProvider> configuredProviders;
}

ActiveMobileEventPlan? extractActiveEventListPlan(
  CustomerEventList? list, {
  CloudCustomerEventList? cloudDocument,
  String? excludeProviderId,
  String? excludePackageId,
}) {
  final dates = <String>[];
  final locations = <String>[];
  final configuredProviders = <MobileEventPlanProvider>[];

  for (final entry in list?.entries ?? const <CustomerEventListEntry>[]) {
    if (excludeProviderId != null &&
        excludePackageId != null &&
        entry.providerId == excludeProviderId &&
        entry.packageId == excludePackageId) {
      continue;
    }
    final config = entry.configuration;
    if (config == null) continue;
    final date = config.event.eventDate.trim();
    final location = config.event.eventLocation.trim();
    if (date.isNotEmpty && !dates.contains(date)) dates.add(date);
    if (location.isNotEmpty && !locations.contains(location)) {
      locations.add(location);
    }
    configuredProviders.add(
      MobileEventPlanProvider(
        providerId: entry.providerId,
        providerName: entry.providerName,
        packageId: entry.packageId,
        eventDate: date,
        eventLocation: location,
      ),
    );
  }

  final schedule = cloudDocument?.toJson()['schedule'];
  if (schedule is Map &&
      (excludeProviderId == null || configuredProviders.isNotEmpty)) {
    final schedDate = (schedule['eventDate'] as String?)?.trim() ?? '';
    final schedLoc = (schedule['eventLocation'] as String?)?.trim() ?? '';
    if (schedDate.isNotEmpty && !dates.contains(schedDate)) {
      dates.add(schedDate);
    }
    if (schedLoc.isNotEmpty && !locations.contains(schedLoc)) {
      locations.add(schedLoc);
    }
  }

  if (dates.isEmpty) return null;
  return ActiveMobileEventPlan(
    eventDate: dates.first,
    eventLocation: locations.isEmpty ? null : locations.first,
    hasDateMismatch: dates.length > 1,
    distinctDates: List.unmodifiable(dates),
    configuredProviders: List.unmodifiable(configuredProviders),
  );
}

enum MobileProviderReadinessStatus {
  available,
  unavailable,
  outOfCoverage,
  unknown,
}

class MobileProviderDateReadiness {
  const MobileProviderDateReadiness({
    required this.providerId,
    required this.eventDate,
    required this.status,
    required this.label,
    required this.detail,
  });

  final String providerId;
  final String eventDate;
  final MobileProviderReadinessStatus status;
  final String label;
  final String detail;

  bool get isBlocked =>
      status == MobileProviderReadinessStatus.unavailable ||
      status == MobileProviderReadinessStatus.outOfCoverage;
}

Future<MobileProviderDateReadiness> checkMobileProviderDateReadiness({
  required String providerId,
  required String providerName,
  required String eventDate,
  String? eventLocation,
  List<String>? providerServiceAreas,
  FeastaRepository? repository,
}) async {
  final repo = repository;
  var areas = providerServiceAreas ?? const <String>[];
  if (areas.isEmpty &&
      eventLocation != null &&
      eventLocation.trim().isNotEmpty &&
      repo != null) {
    try {
      final profile = await repo.getProviderById(providerId);
      areas = profile?.serviceAreas ?? const <String>[];
    } catch (_) {
      areas = const <String>[];
    }
  }

  String areaLabel = '';
  if (eventLocation != null &&
      eventLocation.trim().isNotEmpty &&
      areas.isNotEmpty) {
    final coverage = evaluateServiceAreaCoverage(areas, eventLocation);
    if (coverage.status == ServiceAreaCoverageStatus.outOfCoverage) {
      final summary = coverage.coveredSummary;
      return MobileProviderDateReadiness(
        providerId: providerId,
        eventDate: eventDate,
        status: MobileProviderReadinessStatus.outOfCoverage,
        label: 'Out of service area',
        detail:
            '$providerName does not serve $eventLocation.${summary != null ? ' Covered areas: $summary.' : ''}',
      );
    }
    if (coverage.status == ServiceAreaCoverageStatus.covered) {
      areaLabel = 'Serves ${eventLocation.split(',').first.trim()}';
    }
  }

  if (repo == null || eventDate.length < 7) {
    return MobileProviderDateReadiness(
      providerId: providerId,
      eventDate: eventDate,
      status: MobileProviderReadinessStatus.unknown,
      label: areaLabel.isNotEmpty
          ? areaLabel
          : 'Availability verified on review',
      detail: 'Availability will be confirmed before submitting your request.',
    );
  }

  try {
    final month = eventDate.substring(0, 7);
    final calendar = await repo.getProviderCalendarMonth(providerId, month);
    final state = calendar.dates[eventDate];
    if (state != null &&
        state != CalendarAvailability.available &&
        state != CalendarAvailability.unknown) {
      final reason = switch (state) {
        CalendarAvailability.booked => 'fully booked',
        CalendarAvailability.onHold => 'temporarily on hold',
        CalendarAvailability.unavailable => 'unavailable',
        CalendarAvailability.available ||
        CalendarAvailability.unknown => 'unavailable',
      };
      return MobileProviderDateReadiness(
        providerId: providerId,
        eventDate: eventDate,
        status: MobileProviderReadinessStatus.unavailable,
        label: 'Unavailable on this date',
        detail: '$providerName is $reason on $eventDate.',
      );
    }
    return MobileProviderDateReadiness(
      providerId: providerId,
      eventDate: eventDate,
      status: MobileProviderReadinessStatus.available,
      label: areaLabel.isNotEmpty ? 'Available · $areaLabel' : 'Available',
      detail: areaLabel.isNotEmpty
          ? '$providerName is open on this date and serves your event area.'
          : '$providerName is open on this date.',
    );
  } catch (_) {
    return MobileProviderDateReadiness(
      providerId: providerId,
      eventDate: eventDate,
      status: MobileProviderReadinessStatus.unknown,
      label: areaLabel.isNotEmpty
          ? areaLabel
          : 'Availability verified on review',
      detail: 'Calendar check unavailable right now; revalidated before booking.',
    );
  }
}

String formatIsoDateKey(DateTime date) =>
    '${date.year.toString().padLeft(4, '0')}-${date.month.toString().padLeft(2, '0')}-${date.day.toString().padLeft(2, '0')}';
