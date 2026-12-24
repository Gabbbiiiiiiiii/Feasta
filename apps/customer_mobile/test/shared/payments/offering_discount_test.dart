import 'package:flutter_test/flutter_test.dart';
import 'package:feasta/core/helpers/booking_preparation.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:feasta/shared/models/offering_discount.dart';

void main() {
  final now = DateTime.utc(2026, 12, 15, 12, 0);
  final activeWindow = {
    'startsAt': '2026-12-10T00:00:00.000Z',
    'endsAt': '2026-12-26T15:59:00.000Z',
  };

  group('OfferingDiscountModel', () {
    test('parses percentage and fixed records and checks active window + cap', () {
      final pct = OfferingDiscountModel.fromRecord({
        'schemaVersion': 1,
        'discountId': 'disc_xmas',
        'title': 'Christmas Feast Promo',
        'discountType': 'percentage',
        'discountPercentage': 10,
        'discountAmountInCentavos': null,
        ...activeWindow,
        'maxBookings': 5,
        'usedBookings': 2,
      });

      expect(pct, isNotNull);
      expect(pct!.isCurrentlyActive(now), isTrue);
      expect(pct.remainingSlots, 3);
      expect(pct.badgeLabel(), '10% OFF');
      expect(pct.applyToSubtotal(20000, now: now), 18000);

      final capped = OfferingDiscountModel.fromRecord({
        'schemaVersion': 1,
        'discountId': 'disc_xmas',
        'title': 'Christmas Feast Promo',
        'discountType': 'percentage',
        'discountPercentage': 10,
        ...activeWindow,
        'maxBookings': 5,
        'usedBookings': 5,
      });
      expect(capped!.isCurrentlyActive(now), isFalse);
      expect(capped.remainingSlots, 0);
    });

    test('matches Cloud Functions half-up integer rounding and ₱1.00 floor', () {
      final pct = OfferingDiscountModel.fromRecord({
        'schemaVersion': 1,
        'discountId': 'disc_15',
        'title': 'Holiday 15%',
        'discountType': 'percentage',
        'discountPercentage': 15,
        ...activeWindow,
      })!;
      final halfUp = pct.computeForSubtotalCentavos(10033);
      expect(halfUp.discountAmountInCentavos, 1505);
      expect(halfUp.discountedSubtotalInCentavos, 8528);

      final fixed = OfferingDiscountModel.fromRecord({
        'schemaVersion': 1,
        'discountId': 'disc_fixed',
        'title': 'Big Promo',
        'discountType': 'fixed_amount',
        'discountAmountInCentavos': 90000,
        ...activeWindow,
      })!;
      final clamped = fixed.computeForSubtotalCentavos(50000);
      expect(clamped.discountAmountInCentavos, 49900);
      expect(clamped.discountedSubtotalInCentavos, 100);
      expect(fixed.badgeLabel(perPaxTotal: true), '₱900 OFF total');
    });

    test('rejects invalid schema or out-of-range discounts', () {
      expect(
        OfferingDiscountModel.fromRecord({
          'schemaVersion': 1,
          'discountId': 'disc_bad',
          'title': 'Too high',
          'discountType': 'percentage',
          'discountPercentage': 95,
          ...activeWindow,
        }),
        isNull,
      );
      expect(
        OfferingDiscountModel.fromRecord({
          'schemaVersion': 1,
          'discountId': 'disc_inv',
          'title': 'Inverted dates',
          'discountType': 'percentage',
          'discountPercentage': 10,
          'startsAt': '2026-12-26T00:00:00.000Z',
          'endsAt': '2026-12-10T00:00:00.000Z',
        }),
        isNull,
      );
    });
  });

  group('BookingDiscountSnapshotModel & preparationEstimate', () {
    test('parses valid locked booking discount snapshot', () {
      final snap = BookingDiscountSnapshotModel.fromRecord({
        'schemaVersion': 1,
        'appliedAt': '2026-12-15T12:00:00.000Z',
        'originalServiceSubtotalInCentavos': 2000000,
        'totalDiscountInCentavos': 200000,
        'discountedServiceSubtotalInCentavos': 1800000,
        'items': [
          {
            'targetType': 'package',
            'targetId': 'pkg_1',
            'targetName': 'Holiday Buffet',
            'discountId': 'disc_xmas',
            'title': 'Christmas Feast Promo',
            'discountType': 'percentage',
            'discountPercentage': 10,
            'discountAmountInCentavos': 200000,
            'originalSubtotalInCentavos': 2000000,
            'discountedSubtotalInCentavos': 1800000,
          },
        ],
        'reservationState': 'reserved',
      });

      expect(snap, isNotNull);
      expect(snap!.totalDiscountInCentavos, 200000);
      expect(snap.items.single.title, 'Christmas Feast Promo');
    });

    test('preparationEstimate applies active package and addon discounts', () {
      final activeNow = DateTime.now().toUtc();
      final pkg = PackageModel.fromMap('pkg_1', {
        'providerId': 'prov_1',
        'name': 'Holiday Buffet',
        'description': 'Festive menu',
        'eventType': 'christmas',
        'pricingModel': 'per_pax',
        'price': 400,
        'minimumGuests': 20,
        'maximumGuests': 100,
        'guestCapacity': 100,
        'downPaymentPercentage': 30,
        'downPaymentAmount': 0,
        'foodInclusions': const <String>[],
        'decorInclusions': const <String>[],
        'furnitureInclusions': const <String>[],
        'serviceInclusions': const <String>[],
        'isActive': true,
        'isPublished': true,
        'providerPubliclyVisible': true,
        'status': 'published',
        'activeDiscount': {
          'schemaVersion': 1,
          'discountId': 'disc_pkg',
          'title': 'Holiday ₱1,000 Off',
          'discountType': 'fixed_amount',
          'discountAmountInCentavos': 100000,
          'startsAt': activeNow
              .subtract(const Duration(days: 1))
              .toIso8601String(),
          'endsAt': activeNow.add(const Duration(days: 5)).toIso8601String(),
        },
      });

      final estimate = preparationEstimate(
        pkg,
        [
          {
            'price': 5000,
            'activeDiscount': {
              'schemaVersion': 1,
              'discountId': 'disc_addon',
              'title': '10% Off Addon',
              'discountType': 'percentage',
              'discountPercentage': 10,
              'startsAt': activeNow
                  .subtract(const Duration(days: 1))
                  .toIso8601String(),
              'endsAt': activeNow
                  .add(const Duration(days: 5))
                  .toIso8601String(),
            },
          },
        ],
        guests: 50,
      );

      // Package: 400 * 50 = 20,000 - 1,000 = 19,000; Addon: 5,000 - 500 = 4,500 => 23,500
      expect(estimate, 23500);
    });
  });
}
