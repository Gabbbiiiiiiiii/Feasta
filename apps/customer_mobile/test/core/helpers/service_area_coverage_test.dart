import 'package:feasta/core/helpers/best_fit_area.dart';
import 'package:feasta/core/helpers/booking_preparation.dart';
import 'package:feasta/shared/models/feasta_models.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('Leyte province-wide coverage matches all Leyte municipalities including Kananga', () {
    final covered = evaluateServiceAreaCoverage(
      ['All of Leyte'],
      'Kananga, Leyte',
    );
    expect(covered.status, ServiceAreaCoverageStatus.covered);

    final legacyProvince = evaluateServiceAreaCoverage(
      ['leyte'],
      'Tacloban City',
    );
    expect(legacyProvince.status, ServiceAreaCoverageStatus.covered);

    final outsideLeyte = evaluateServiceAreaCoverage(
      ['All of Leyte'],
      'Cebu City, Cebu',
    );
    expect(outsideLeyte.status, ServiceAreaCoverageStatus.outOfCoverage);
  });

  test('out-of-coverage Kananga event is hard-blocked by validatePreparation', () {
    final pkg = PackageModel(
      id: 'pkg_ormoc_01',
      providerId: 'prov_ormoc_01',
      name: 'Classic Buffet',
      description: 'Buffet catering',
      eventType: 'wedding',
      price: 45000,
      downPaymentPercentage: 20,
      downPaymentAmount: 9000,
      guestCapacity: 200,
      minimumGuests: 30,
      maximumGuests: 200,
      foodInclusions: const ['Lechon'],
      decorInclusions: const [],
      furnitureInclusions: const [],
      serviceInclusions: const [],
      isCustomizable: false,
      isActive: true,
      isPublished: true,
      providerPubliclyVisible: true,
      status: 'published',
    );

    final blocked = validatePreparation(
      package: pkg,
      providerId: 'prov_ormoc_01',
      date: DateTime(2099, 6, 15),
      startMinutes: 600,
      endMinutes: 840,
      guests: 80,
      city: 'Kananga, Leyte',
      address: 'Brgy. Poblacion, Kananga, Leyte',
      foods: const ['Lechon'],
      decorations: const [],
      furniture: const [],
      providerServiceAreas: const ['Ormoc City, Leyte', 'Albuera, Leyte'],
      providerName: 'Ormoc Feast Catering',
      now: DateTime(2099, 6, 1),
    );
    expect(blocked, contains('Ormoc Feast Catering does not serve Kananga, Leyte'));
    expect(blocked, contains('Ormoc City, Albuera'));

    final allowed = validatePreparation(
      package: pkg,
      providerId: 'prov_ormoc_01',
      date: DateTime(2099, 6, 15),
      startMinutes: 600,
      endMinutes: 840,
      guests: 80,
      city: 'Ormoc City, Leyte',
      address: 'Brgy. Cogon, Ormoc City, Leyte',
      foods: const ['Lechon'],
      decorations: const [],
      furniture: const [],
      providerServiceAreas: const ['Ormoc City, Leyte', 'Albuera, Leyte'],
      providerName: 'Ormoc Feast Catering',
      now: DateTime(2099, 6, 1),
    );
    expect(allowed, isNull);
  });
}
