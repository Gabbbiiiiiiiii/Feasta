import 'dart:math';

import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';

class BookingChangeScheduleDetails {
  const BookingChangeScheduleDetails({
    required this.eventDate,
    required this.eventTime,
    required this.eventEndTime,
    required this.eventLocation,
    required this.eventAddress,
    required this.specialRequest,
  });

  final String eventDate;
  final String eventTime;
  final String? eventEndTime;
  final String eventLocation;
  final String eventAddress;
  final String specialRequest;

  factory BookingChangeScheduleDetails.fromMap(Map<String, dynamic> map) {
    final rawEnd = map['eventEndTime'];
    return BookingChangeScheduleDetails(
      eventDate: (map['eventDate'] ?? '').toString().trim(),
      eventTime: (map['eventTime'] ?? '').toString().trim(),
      eventEndTime: rawEnd is String && rawEnd.trim().isNotEmpty
          ? rawEnd.trim()
          : null,
      eventLocation: (map['eventLocation'] ?? '').toString().trim(),
      eventAddress: (map['eventAddress'] ?? '').toString().trim(),
      specialRequest: (map['specialRequest'] ?? '').toString().trim(),
    );
  }
}

class BookingChangeRequestModel {
  const BookingChangeRequestModel({
    required this.id,
    required this.providerRequestId,
    required this.mainEventId,
    required this.providerId,
    required this.status,
    required this.reason,
    required this.changedFields,
    required this.previousDetails,
    required this.requestedDetails,
    this.customerName,
    this.declineReason,
    this.providerNote,
    this.reviewedBy,
    this.reviewedByName,
    this.updatedBookingStatus,
    this.submittedAt,
    this.reviewedAt,
  });

  final String id;
  final String providerRequestId;
  final String mainEventId;
  final String providerId;
  final String status;
  final String reason;
  final List<String> changedFields;
  final BookingChangeScheduleDetails previousDetails;
  final BookingChangeScheduleDetails requestedDetails;
  final String? customerName;
  final String? declineReason;
  final String? providerNote;
  final String? reviewedBy;
  final String? reviewedByName;
  final String? updatedBookingStatus;
  final String? submittedAt;
  final String? reviewedAt;

  factory BookingChangeRequestModel.fromMap(Map<String, dynamic> map) {
    return BookingChangeRequestModel(
      id: (map['id'] ?? '').toString().trim(),
      providerRequestId: (map['providerRequestId'] ?? '').toString().trim(),
      mainEventId: (map['mainEventId'] ?? '').toString().trim(),
      providerId: (map['providerId'] ?? '').toString().trim(),
      status: (map['status'] ?? '').toString().trim(),
      reason: (map['reason'] ?? '').toString().trim(),
      changedFields: (map['changedFields'] is List)
          ? (map['changedFields'] as List)
                .map((e) => e.toString().trim())
                .where((e) => e.isNotEmpty)
                .toList()
          : const [],
      previousDetails: BookingChangeScheduleDetails.fromMap(
        _asMap(map['previousDetails']),
      ),
      requestedDetails: BookingChangeScheduleDetails.fromMap(
        _asMap(map['requestedDetails']),
      ),
      customerName: _optionalString(map['customerName']),
      declineReason: _optionalString(map['declineReason']),
      providerNote: _optionalString(map['providerNote']),
      reviewedBy: _optionalString(map['reviewedBy']),
      reviewedByName: _optionalString(map['reviewedByName']),
      updatedBookingStatus: _optionalString(map['updatedBookingStatus']),
      submittedAt: _optionalString(map['submittedAt']),
      reviewedAt: _optionalString(map['reviewedAt']),
    );
  }
}

class BookingChangeStatusModel {
  const BookingChangeStatusModel({
    required this.providerRequestId,
    required this.mainEventId,
    required this.providerId,
    required this.providerName,
    required this.serviceTier,
    required this.isMultiProvider,
    required this.eligible,
    required this.ineligibleReason,
    required this.ineligibleMessage,
    required this.approvedChangeCount,
    required this.maxApprovedChanges,
    required this.remainingChangesAllowed,
    required this.currentDetails,
    required this.providerServiceAreas,
    required this.activeRequest,
    required this.latestRequest,
    this.history = const [],
  });

  final String providerRequestId;
  final String mainEventId;
  final String providerId;
  final String providerName;
  final String? serviceTier;
  final bool isMultiProvider;
  final bool eligible;
  final String? ineligibleReason;
  final String? ineligibleMessage;
  final int approvedChangeCount;
  final int maxApprovedChanges;
  final int remainingChangesAllowed;
  final BookingChangeScheduleDetails currentDetails;
  final List<String> providerServiceAreas;
  final BookingChangeRequestModel? activeRequest;
  final BookingChangeRequestModel? latestRequest;
  final List<BookingChangeRequestModel> history;

  factory BookingChangeStatusModel.fromMap(Map<String, dynamic> map) {
    final activeRaw = map['activeRequest'];
    final latestRaw = map['latestRequest'];
    final historyRaw = map['history'];
    return BookingChangeStatusModel(
      providerRequestId: (map['providerRequestId'] ?? '').toString().trim(),
      mainEventId: (map['mainEventId'] ?? '').toString().trim(),
      providerId: (map['providerId'] ?? '').toString().trim(),
      providerName: (map['providerName'] ?? 'Provider').toString().trim(),
      serviceTier: _optionalString(map['serviceTier']),
      isMultiProvider: map['isMultiProvider'] == true,
      eligible: map['eligible'] == true,
      ineligibleReason: _optionalString(map['ineligibleReason']),
      ineligibleMessage: _optionalString(map['ineligibleMessage']),
      approvedChangeCount: _asInt(map['approvedChangeCount'], 0),
      maxApprovedChanges: _asInt(map['maxApprovedChanges'], 2),
      remainingChangesAllowed: _asInt(map['remainingChangesAllowed'], 0),
      currentDetails: BookingChangeScheduleDetails.fromMap(
        _asMap(map['currentDetails']),
      ),
      providerServiceAreas: (map['providerServiceAreas'] is List)
          ? (map['providerServiceAreas'] as List)
                .map((e) => e.toString().trim())
                .where((e) => e.isNotEmpty)
                .toList()
          : const [],
      activeRequest: activeRaw is Map
          ? BookingChangeRequestModel.fromMap(_asMap(activeRaw))
          : null,
      latestRequest: latestRaw is Map
          ? BookingChangeRequestModel.fromMap(_asMap(latestRaw))
          : null,
      history: historyRaw is List
          ? historyRaw
                .whereType<Map<dynamic, dynamic>>()
                .map((entry) => BookingChangeRequestModel.fromMap(_asMap(entry)))
                .toList()
          : const [],
    );
  }
}

class BookingChangeSubmissionResult {
  const BookingChangeSubmissionResult({
    required this.changeRequest,
    required this.advisoryStatus,
    required this.advisoryMessage,
  });

  final BookingChangeRequestModel changeRequest;
  final String advisoryStatus;
  final String advisoryMessage;
}

class CustomerBookingChangeClient {
  CustomerBookingChangeClient({
    FirebaseFunctions? functions,
    FirebaseAuth? auth,
  }) : _functions =
           functions ?? FirebaseFunctions.instanceFor(region: 'asia-southeast1'),
       _auth = auth ?? FirebaseAuth.instance;

  final FirebaseFunctions _functions;
  final FirebaseAuth _auth;

  static String createIdempotencyKey(String providerRequestId) {
    final random = Random.secure();
    final suffix = List.generate(
      16,
      (_) => random.nextInt(16).toRadixString(16),
    ).join();
    final prefix = providerRequestId.length > 40
        ? providerRequestId.substring(0, 40)
        : providerRequestId;
    return 'mob_bchg_${prefix}_$suffix';
  }

  void _ensureSignedIn() {
    if (_auth.currentUser == null) {
      throw StateError('Your session has expired. Sign in again to continue.');
    }
  }

  Future<BookingChangeStatusModel> getStatus(String providerRequestId) async {
    _ensureSignedIn();
    try {
      final response = await _functions
          .httpsCallable(
            'getProviderRequestChangeStatus',
            options: HttpsCallableOptions(
              timeout: const Duration(seconds: 30),
            ),
          )
          .call<dynamic>({'providerRequestId': providerRequestId.trim()});
      return BookingChangeStatusModel.fromMap(_asMap(response.data));
    } on FirebaseFunctionsException catch (error) {
      throw StateError(
        error.message?.trim().isNotEmpty == true
            ? error.message!.trim()
            : 'We couldn\'t load booking change options right now.',
      );
    }
  }

  Future<BookingChangeSubmissionResult> submitChange({
    required String providerRequestId,
    required String reason,
    required Map<String, dynamic> requestedChanges,
    required String idempotencyKey,
  }) async {
    _ensureSignedIn();
    try {
      final response = await _functions
          .httpsCallable(
            'submitProviderRequestChangeRequest',
            options: HttpsCallableOptions(
              timeout: const Duration(seconds: 30),
            ),
          )
          .call<dynamic>({
            'providerRequestId': providerRequestId.trim(),
            'reason': reason.trim(),
            'requestedChanges': requestedChanges,
            'idempotencyKey': idempotencyKey.trim(),
          });
      final map = _asMap(response.data);
      final advisory = _asMap(map['advisoryAvailability']);
      return BookingChangeSubmissionResult(
        changeRequest: BookingChangeRequestModel.fromMap(
          _asMap(map['changeRequest']),
        ),
        advisoryStatus: (advisory['status'] ?? 'available').toString().trim(),
        advisoryMessage: (advisory['message'] ??
                'Your booking change request has been sent to the provider.')
            .toString()
            .trim(),
      );
    } on FirebaseFunctionsException catch (error) {
      throw StateError(
        error.message?.trim().isNotEmpty == true
            ? error.message!.trim()
            : 'We couldn\'t send your booking change request. Your entries are saved — please try again.',
      );
    }
  }

  Future<void> withdrawChange({
    required String providerRequestId,
    required String changeRequestId,
  }) async {
    _ensureSignedIn();
    try {
      await _functions
          .httpsCallable(
            'withdrawProviderRequestChangeRequest',
            options: HttpsCallableOptions(
              timeout: const Duration(seconds: 30),
            ),
          )
          .call<dynamic>({
            'providerRequestId': providerRequestId.trim(),
            'changeRequestId': changeRequestId.trim(),
          });
    } on FirebaseFunctionsException catch (error) {
      throw StateError(
        error.message?.trim().isNotEmpty == true
            ? error.message!.trim()
            : 'We couldn\'t withdraw your booking change request right now.',
      );
    }
  }

  Future<String> openChatRoom(String providerRequestId) async {
    _ensureSignedIn();
    try {
      final response = await _functions
          .httpsCallable(
            'openProviderRequestChat',
            options: HttpsCallableOptions(
              timeout: const Duration(seconds: 30),
            ),
          )
          .call<dynamic>({'providerRequestId': providerRequestId.trim()});
      final map = _asMap(response.data);
      final roomId = _optionalString(map['chatRoomId']);
      if (roomId == null) {
        throw StateError('The conversation could not be opened.');
      }
      return roomId;
    } on FirebaseFunctionsException catch (error) {
      throw StateError(
        error.message?.trim().isNotEmpty == true
            ? error.message!.trim()
            : 'The conversation could not be opened. Please try again.',
      );
    }
  }
}

Map<String, dynamic> _asMap(dynamic value) {
  if (value is Map) {
    return Map<String, dynamic>.from(value);
  }
  return <String, dynamic>{};
}

String? _optionalString(dynamic value) {
  if (value is! String) return null;
  final trimmed = value.trim();
  return trimmed.isEmpty ? null : trimmed;
}

int _asInt(dynamic value, int fallback) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  return fallback;
}

/// Formats a canonical 24-hour Manila clock string ("HH:MM") into standard
/// 12-hour Philippine Standard Time (e.g. "6:00 PM" or "6:00 PM PHT").
String formatManilaClockTime(String? raw, {bool includeSuffix = false}) {
  if (raw == null) return '';
  final match = RegExp(r'^(\d{1,2}):(\d{2})(?::\d{2})?$').firstMatch(raw.trim());
  if (match == null) return '';
  final hour24 = int.parse(match.group(1)!);
  final minute = int.parse(match.group(2)!);
  if (hour24 > 23 || minute > 59) return '';
  final hour12 = hour24 % 12 == 0 ? 12 : hour24 % 12;
  final paddedMinute = minute.toString().padLeft(2, '0');
  final period = hour24 >= 12 ? 'PM' : 'AM';
  return includeSuffix
      ? '$hour12:$paddedMinute $period PHT'
      : '$hour12:$paddedMinute $period';
}

/// Formats a Manila start/end window in 12-hour standard time (e.g. "6:00 PM–9:00 PM PHT").
String formatManilaClockTimeRange(
  String? start,
  String? end, {
  bool includeSuffix = true,
}) {
  final formattedStart = formatManilaClockTime(start);
  if (formattedStart.isEmpty) return '';
  final formattedEnd = formatManilaClockTime(end);
  final suffix = includeSuffix ? ' PHT' : '';
  if (formattedEnd.isEmpty || formattedEnd == formattedStart) {
    return '$formattedStart$suffix';
  }
  return '$formattedStart–$formattedEnd$suffix';
}
