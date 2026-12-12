import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';

/// Mirrors apps/web/src/lib/customer/bookings/customer-booking-standing-client.ts.
enum CustomerBookingStandingStatus {
  clear('clear'),
  warning('warning'),
  finalWarning('final_warning'),
  restricted('restricted');

  const CustomerBookingStandingStatus(this.apiValue);
  final String apiValue;

  static CustomerBookingStandingStatus? tryParse(Object? value) {
    if (value is! String) return null;
    for (final status in values) {
      if (status.apiValue == value) return status;
    }
    return null;
  }
}

class CustomerBookingStanding {
  const CustomerBookingStanding({
    required this.activeCount,
    required this.status,
    required this.restrictionExpiresAt,
    required this.restrictionExpiresAtIso,
    required this.serverTime,
  });

  final int activeCount;
  final CustomerBookingStandingStatus status;
  final DateTime? restrictionExpiresAt;
  final String? restrictionExpiresAtIso;
  final DateTime serverTime;

  /// Parses and validates server standing strictly.
  /// An unavailable or incompatible response must never look like clear standing.
  factory CustomerBookingStanding.fromJson(Object? raw) {
    if (raw is! Map) {
      throw const FormatException('Booking standing is unavailable.');
    }

    final rawCount = raw['activeCount'];
    if (rawCount is! int || rawCount < 0 || rawCount > 3) {
      throw const FormatException('Booking standing is unavailable.');
    }

    final status = CustomerBookingStandingStatus.tryParse(raw['status']);
    if (status == null) {
      throw const FormatException('Booking standing is unavailable.');
    }

    final rawServerTime = raw['serverTime'];
    final serverTime = rawServerTime is String
        ? DateTime.tryParse(rawServerTime)?.toUtc()
        : null;
    if (serverTime == null) {
      throw const FormatException('Booking standing is unavailable.');
    }

    final rawExpiry = raw['restrictionExpiresAt'];
    DateTime? restrictionExpiresAt;
    String? restrictionExpiresAtIso;
    if (rawExpiry != null) {
      if (rawExpiry is! String) {
        throw const FormatException('Booking standing is unavailable.');
      }
      restrictionExpiresAt = DateTime.tryParse(rawExpiry)?.toUtc();
      if (restrictionExpiresAt == null) {
        throw const FormatException('Booking standing is unavailable.');
      }
      restrictionExpiresAtIso = rawExpiry;
    }

    if ((status == CustomerBookingStandingStatus.clear && rawCount != 0) ||
        (status == CustomerBookingStandingStatus.warning && rawCount != 1) ||
        (status == CustomerBookingStandingStatus.finalWarning &&
            rawCount != 2) ||
        (status != CustomerBookingStandingStatus.restricted &&
            restrictionExpiresAt != null)) {
      throw const FormatException('Booking standing is unavailable.');
    }

    return CustomerBookingStanding(
      activeCount: rawCount,
      status: status,
      restrictionExpiresAt: restrictionExpiresAt,
      restrictionExpiresAtIso: restrictionExpiresAtIso,
      serverTime: serverTime,
    );
  }
}

typedef CustomerBookingStandingLoader = Future<CustomerBookingStanding> Function();

Future<CustomerBookingStanding> loadCustomerBookingStanding({
  FirebaseAuth? auth,
  FirebaseFunctions? functions,
}) async {
  if (auth == null && Firebase.apps.isEmpty) {
    throw StateError('Sign in to check booking standing.');
  }
  final resolvedAuth = auth ?? FirebaseAuth.instance;
  if (resolvedAuth.currentUser == null) {
    throw StateError('Sign in to check booking standing.');
  }
  final resolvedFunctions =
      functions ?? FirebaseFunctions.instanceFor(region: 'asia-southeast1');
  final response = await resolvedFunctions
      .httpsCallable('getCustomerBookingStanding')
      .call(<String, dynamic>{});
  return CustomerBookingStanding.fromJson(response.data);
}

const _longMonths = <String>[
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

const _shortMonths = <String>[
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

/// Explicit Asia/Manila (UTC+08:00 year-round) date/time with seconds.
/// Matches Web's en-PH dateStyle: "long", timeStyle: "long", timeZone: "Asia/Manila".
String formatManilaStandingExpiry(DateTime utcInstant) {
  final manila = utcInstant.toUtc().add(const Duration(hours: 8));
  final hour12 = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
  final minute = manila.minute.toString().padLeft(2, '0');
  final second = manila.second.toString().padLeft(2, '0');
  final period = manila.hour < 12 ? 'AM' : 'PM';
  return '${_longMonths[manila.month - 1]} ${manila.day}, ${manila.year} '
      'at $hour12:$minute:$second $period GMT+8';
}

/// Explicit Asia/Manila medium date and short time.
/// Matches Web's en-PH dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila".
String formatManilaMediumDateTime(DateTime utcInstant) {
  final manila = utcInstant.toUtc().add(const Duration(hours: 8));
  final hour12 = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
  final minute = manila.minute.toString().padLeft(2, '0');
  final period = manila.hour < 12 ? 'AM' : 'PM';
  return '${_shortMonths[manila.month - 1]} ${manila.day}, ${manila.year}, '
      '$hour12:$minute $period (Manila time)';
}

/// Normalizes server-side 3-strike booking restriction errors into customer copy.
/// Mirrors apps/web/src/lib/customer/bookings/customer-booking-submission-client.ts.
String? customerBookingRestrictionMessage(Object error) {
  if (error is! FirebaseFunctionsException) return null;
  final details = error.details;
  if (details is! Map) return null;
  final reason = details['reason'];
  if (reason == 'customer_booking_restricted') {
    final rawExpiresAt = details['expiresAt'];
    final parsed = rawExpiresAt is String
        ? DateTime.tryParse(rawExpiresAt)?.toUtc()
        : null;
    final expiry = parsed != null ? formatManilaMediumDateTime(parsed) : null;
    return 'New bookings are restricted after three verified unpaid booking expirations within 30 days.'
        '${expiry != null ? ' Your restriction ends $expiry.' : ' Contact support for the restriction end date.'}'
        ' Existing bookings, permitted payments, messages and support remain available.';
  }
  if (reason == 'customer_booking_restriction_review_required') {
    return 'Booking access requires account support review. '
        'Existing bookings, permitted payments, messages and support remain available.';
  }
  return null;
}
