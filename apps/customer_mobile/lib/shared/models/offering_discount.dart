import 'package:cloud_firestore/cloud_firestore.dart';

const int minDiscountPercentage = 1;
const int maxDiscountPercentage = 80;
const int minFixedDiscountCentavos = 100;
const int maxFixedDiscountCentavos = 500000000;
const int minDiscountedSubtotalCentavos = 100;

DateTime? _parseDateTime(Object? value) {
  if (value == null) return null;
  if (value is Timestamp) return value.toDate().toUtc();
  if (value is DateTime) return value.toUtc();
  if (value is String) return DateTime.tryParse(value)?.toUtc();
  if (value is int) {
    return DateTime.fromMillisecondsSinceEpoch(value, isUtc: true);
  }
  if (value is Map) {
    final seconds = value['seconds'] ?? value['_seconds'];
    final nanos = value['nanoseconds'] ?? value['_nanoseconds'] ?? 0;
    if (seconds is num && nanos is num) {
      final ms = (seconds.toInt() * 1000) + (nanos.toInt() ~/ 1000000);
      return DateTime.fromMillisecondsSinceEpoch(ms, isUtc: true);
    }
  }
  return null;
}

int? _strictInt(Object? value) {
  if (value is int) return value;
  if (value is num && value.isFinite && value == value.truncateToDouble()) {
    return value.toInt();
  }
  return null;
}

/// Sanitized active discount projection mirrored onto `packages/{id}` and
/// `addons/{id}`. Mirrors `@feasta/shared-types/provider-discount`.
class OfferingDiscountModel {
  const OfferingDiscountModel({
    required this.discountId,
    required this.title,
    required this.discountType,
    required this.startsAt,
    required this.endsAt,
    this.discountPercentage,
    this.discountAmountInCentavos,
    this.maxBookings,
    this.usedBookings = 0,
  });

  final String discountId;
  final String title;
  final String discountType; // 'percentage' | 'fixed_amount'
  final int? discountPercentage;
  final int? discountAmountInCentavos;
  final DateTime startsAt;
  final DateTime endsAt;
  final int? maxBookings;
  final int usedBookings;

  bool get isPercentage => discountType == 'percentage';
  bool get isFixedAmount => discountType == 'fixed_amount';

  int? get remainingSlots {
    if (maxBookings == null) return null;
    final rem = maxBookings! - usedBookings;
    return rem < 0 ? 0 : rem;
  }

  bool isCurrentlyActive([DateTime? now]) {
    final check = (now ?? DateTime.now()).toUtc();
    if (check.isBefore(startsAt) || check.isAfter(endsAt)) return false;
    if (maxBookings != null && usedBookings >= maxBookings!) return false;
    return true;
  }

  /// Exact half-up integer-centavo discount math matching Cloud Functions.
  ({
    int originalSubtotalInCentavos,
    int discountAmountInCentavos,
    int discountedSubtotalInCentavos,
  }) computeForSubtotalCentavos(int originalSubtotalInCentavos) {
    if (originalSubtotalInCentavos <= minDiscountedSubtotalCentavos) {
      final safe = originalSubtotalInCentavos < 0 ? 0 : originalSubtotalInCentavos;
      return (
        originalSubtotalInCentavos: safe,
        discountAmountInCentavos: 0,
        discountedSubtotalInCentavos: safe,
      );
    }

    final maxAllowed =
        originalSubtotalInCentavos - minDiscountedSubtotalCentavos;
    var raw = 0;
    if (isPercentage) {
      final pct = discountPercentage ?? 0;
      if (pct >= minDiscountPercentage && pct <= maxDiscountPercentage) {
        raw = ((originalSubtotalInCentavos * pct) + 50) ~/ 100;
      }
    } else if (isFixedAmount) {
      final fixed = discountAmountInCentavos ?? 0;
      if (fixed >= minFixedDiscountCentavos &&
          fixed <= maxFixedDiscountCentavos) {
        raw = fixed;
      }
    }

    final applied = raw < 0 ? 0 : (raw > maxAllowed ? maxAllowed : raw);
    return (
      originalSubtotalInCentavos: originalSubtotalInCentavos,
      discountAmountInCentavos: applied,
      discountedSubtotalInCentavos: originalSubtotalInCentavos - applied,
    );
  }

  double applyToSubtotal(double originalSubtotal, {DateTime? now}) {
    if (!originalSubtotal.isFinite ||
        originalSubtotal <= 0 ||
        !isCurrentlyActive(now)) {
      return originalSubtotal;
    }
    final centavos = (originalSubtotal * 100).round();
    final computed = computeForSubtotalCentavos(centavos);
    return computed.discountedSubtotalInCentavos / 100;
  }

  String badgeLabel({bool perPaxTotal = false}) {
    if (isPercentage && discountPercentage != null) {
      return '$discountPercentage% OFF';
    }
    final cents = discountAmountInCentavos ?? 0;
    final whole = cents % 100 == 0;
    final pesos = cents / 100;
    final formatted = whole ? pesos.toStringAsFixed(0) : pesos.toStringAsFixed(2);
    return perPaxTotal ? '₱$formatted OFF total' : '₱$formatted OFF';
  }

  static OfferingDiscountModel? fromRecord(Object? value) {
    if (value is! Map) return null;
    if (value['schemaVersion'] != 1) return null;
    final discountId = value['discountId']?.toString().trim() ?? '';
    final title = value['title']?.toString().trim() ?? '';
    final discountType = value['discountType']?.toString().trim() ?? '';
    final startsAt = _parseDateTime(value['startsAt']);
    final endsAt = _parseDateTime(value['endsAt']);

    if (discountId.isEmpty ||
        title.length < 3 ||
        title.length > 80 ||
        (discountType != 'percentage' && discountType != 'fixed_amount') ||
        startsAt == null ||
        endsAt == null ||
        !endsAt.isAfter(startsAt)) {
      return null;
    }

    int? discountPercentage;
    int? discountAmountInCentavos;
    if (discountType == 'percentage') {
      discountPercentage = _strictInt(value['discountPercentage']);
      if (discountPercentage == null ||
          discountPercentage < minDiscountPercentage ||
          discountPercentage > maxDiscountPercentage) {
        return null;
      }
    } else {
      discountAmountInCentavos = _strictInt(value['discountAmountInCentavos']);
      if (discountAmountInCentavos == null ||
          discountAmountInCentavos < minFixedDiscountCentavos ||
          discountAmountInCentavos > maxFixedDiscountCentavos) {
        return null;
      }
    }

    int? maxBookings;
    if (value['maxBookings'] != null) {
      maxBookings = _strictInt(value['maxBookings']);
      if (maxBookings == null || maxBookings < 1) return null;
    }

    final usedBookings = _strictInt(value['usedBookings']) ?? 0;

    return OfferingDiscountModel(
      discountId: discountId,
      title: title,
      discountType: discountType,
      discountPercentage: discountPercentage,
      discountAmountInCentavos: discountAmountInCentavos,
      startsAt: startsAt,
      endsAt: endsAt,
      maxBookings: maxBookings,
      usedBookings: usedBookings < 0 ? 0 : usedBookings,
    );
  }
}

class BookingDiscountSnapshotItemModel {
  const BookingDiscountSnapshotItemModel({
    required this.targetType,
    required this.targetId,
    required this.targetName,
    required this.discountId,
    required this.title,
    required this.discountType,
    required this.discountAmountInCentavos,
    required this.originalSubtotalInCentavos,
    required this.discountedSubtotalInCentavos,
    this.discountPercentage,
  });

  final String targetType;
  final String targetId;
  final String targetName;
  final String discountId;
  final String title;
  final String discountType;
  final int? discountPercentage;
  final int discountAmountInCentavos;
  final int originalSubtotalInCentavos;
  final int discountedSubtotalInCentavos;
}

class BookingDiscountSnapshotModel {
  const BookingDiscountSnapshotModel({
    required this.appliedAt,
    required this.originalServiceSubtotalInCentavos,
    required this.totalDiscountInCentavos,
    required this.discountedServiceSubtotalInCentavos,
    required this.items,
    required this.reservationState,
  });

  final DateTime appliedAt;
  final int originalServiceSubtotalInCentavos;
  final int totalDiscountInCentavos;
  final int discountedServiceSubtotalInCentavos;
  final List<BookingDiscountSnapshotItemModel> items;
  final String reservationState;

  static BookingDiscountSnapshotModel? fromRecord(Object? value) {
    if (value is! Map || value['schemaVersion'] != 1) return null;
    final appliedAt = _parseDateTime(value['appliedAt']);
    final orig = _strictInt(value['originalServiceSubtotalInCentavos']);
    final saved = _strictInt(value['totalDiscountInCentavos']);
    final after = _strictInt(value['discountedServiceSubtotalInCentavos']);
    final rawItems = value['items'];
    if (appliedAt == null ||
        orig == null ||
        saved == null ||
        after == null ||
        orig <= 0 ||
        saved <= 0 ||
        after < minDiscountedSubtotalCentavos ||
        orig - saved != after ||
        rawItems is! List ||
        rawItems.isEmpty) {
      return null;
    }

    final items = <BookingDiscountSnapshotItemModel>[];
    for (final entry in rawItems) {
      if (entry is! Map) return null;
      final targetType = entry['targetType']?.toString() ?? '';
      final targetId = entry['targetId']?.toString().trim() ?? '';
      final targetName = entry['targetName']?.toString().trim() ?? '';
      final discountId = entry['discountId']?.toString().trim() ?? '';
      final title = entry['title']?.toString().trim() ?? '';
      final discountType = entry['discountType']?.toString() ?? '';
      final itemOrig = _strictInt(entry['originalSubtotalInCentavos']);
      final itemSaved = _strictInt(entry['discountAmountInCentavos']);
      final itemAfter = _strictInt(entry['discountedSubtotalInCentavos']);

      if ((targetType != 'package' && targetType != 'addon') ||
          targetId.isEmpty ||
          targetName.isEmpty ||
          discountId.isEmpty ||
          title.isEmpty ||
          (discountType != 'percentage' && discountType != 'fixed_amount') ||
          itemOrig == null ||
          itemSaved == null ||
          itemAfter == null ||
          itemOrig <= 0 ||
          itemSaved <= 0 ||
          itemAfter < minDiscountedSubtotalCentavos ||
          itemOrig - itemSaved != itemAfter) {
        return null;
      }

      items.add(
        BookingDiscountSnapshotItemModel(
          targetType: targetType,
          targetId: targetId,
          targetName: targetName,
          discountId: discountId,
          title: title,
          discountType: discountType,
          discountPercentage: discountType == 'percentage'
              ? _strictInt(entry['discountPercentage'])
              : null,
          discountAmountInCentavos: itemSaved,
          originalSubtotalInCentavos: itemOrig,
          discountedSubtotalInCentavos: itemAfter,
        ),
      );
    }

    return BookingDiscountSnapshotModel(
      appliedAt: appliedAt,
      originalServiceSubtotalInCentavos: orig,
      totalDiscountInCentavos: saved,
      discountedServiceSubtotalInCentavos: after,
      items: List.unmodifiable(items),
      reservationState: value['reservationState'] == 'released'
          ? 'released'
          : 'reserved',
    );
  }
}
