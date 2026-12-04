/// Normalized locality supplied by an address picker or a provider's service area.
typedef Municipality = ({String name, String? province});

const String kLeyteProvinceAreaLabel = 'All of Leyte';
const String kLeyteProvinceAreaKey = 'province:leyte';

/// Canonical normalized names for all 43 official cities & municipalities in Leyte.
const Set<String> kLeyteMunicipalityNames = {
  'abuyog',
  'alangalang',
  'albuera',
  'babatngon',
  'barugo',
  'bato',
  'baybay',
  'burauen',
  'calubian',
  'capoocan',
  'carigara',
  'dagami',
  'dulag',
  'hilongos',
  'hindang',
  'inopacan',
  'isabel',
  'jaro',
  'javier',
  'bugho',
  'javier (bugho)',
  'julita',
  'kananga',
  'la paz',
  'lapaz',
  'leyte',
  'leyte (municipality)',
  'leyte municipality',
  'macarthur',
  'mac arthur',
  'mahaplag',
  'matag ob',
  'matagob',
  'matalom',
  'mayorga',
  'merida',
  'ormoc',
  'palo',
  'palompon',
  'pastrana',
  'san isidro',
  'san miguel',
  'santa fe',
  'sta. fe',
  'sta fe',
  'tabango',
  'tabontabon',
  'tabon tabon',
  'tacloban',
  'tanauan',
  'tolosa',
  'tunga',
  'villaba',
};

enum ServiceAreaCoverageStatus {
  covered,
  outOfCoverage,
  unrecognizedEventArea,
  providerUnconfigured,
}

typedef ServiceAreaCoverageCheck = ({
  ServiceAreaCoverageStatus status,
  String? coveredSummary,
});

String _normalizeAreaToken(String text) => text
    .trim()
    .toLowerCase()
    .replaceAll(RegExp(r'[-‐‑–—]+'), ' ')
    .replaceAll(RegExp(r'\s+'), ' ');

bool isLeyteProvinceWideArea(String value) {
  final normalized = _normalizeAreaToken(value)
      .replaceAll(RegExp(r'\s*,\s*'), ',');
  return const {
    'province:leyte',
    'all of leyte',
    'whole leyte',
    'entire leyte',
    'leyte province',
    'province of leyte',
    'leyte (province)',
    'leyte',
  }.contains(normalized);
}

Municipality? normalizeBestFitArea(String value, {String? province}) {
  final parts = value.split(RegExp(r'[,|]')).map(_normalizeAreaToken).toList();
  final rawName = parts.first
      .replaceFirst(RegExp(r'^(city|municipality|town) of '), '')
      .replaceFirst(RegExp(r' city$'), '')
      .trim();
  if (!RegExp(r'\p{L}', unicode: true).hasMatch(rawName)) return null;

  final name = switch (rawName) {
    'sta. fe' || 'sta fe' => 'santa fe',
    'lapaz' => 'la paz',
    'mac arthur' => 'macarthur',
    'matagob' => 'matag ob',
    'tabon tabon' => 'tabontabon',
    'bugho' || 'javier (bugho)' => 'javier',
    'leyte (municipality)' || 'leyte municipality' => 'leyte',
    _ => rawName,
  };

  final provinces = <String>{};
  for (final part in [
    ...parts.skip(1),
    if (province != null) _normalizeAreaToken(province),
  ]) {
    final qualifier = part.replaceFirst(RegExp(r'^province of '), '');
    if (qualifier.isEmpty ||
        const {'philippines', 'ph', 'phl'}.contains(qualifier) ||
        RegExp(
          r'\bregion\b|^(western|central|eastern) visayas$|^metro manila$',
        ).hasMatch(qualifier)) {
      continue;
    }
    provinces.add(qualifier);
  }

  if (provinces.length > 1) return null;
  return (name: name, province: provinces.firstOrNull);
}

/// A short locality label can match a qualified pin, but conflicting provinces
/// must never match just because their municipalities have the same name.
bool sameMunicipality(Municipality? left, Municipality? right) =>
    left != null &&
    right != null &&
    left.name == right.name &&
    (left.province == null ||
        right.province == null ||
        left.province == right.province);

bool isKnownLeyteMunicipality(Municipality? area) =>
    area != null &&
    (area.province == null || area.province == 'leyte') &&
    kLeyteMunicipalityNames.contains(area.name);

String? formatServiceAreasSummary(
  List<String> serviceAreas, {
  int maxVisible = 3,
}) {
  final cleaned = serviceAreas
      .map((area) => area.trim())
      .where((area) => area.isNotEmpty)
      .toList();
  if (cleaned.isEmpty) return null;
  if (cleaned.any(isLeyteProvinceWideArea)) {
    return kLeyteProvinceAreaLabel;
  }
  final shortLabels = cleaned
      .map((area) => area.replaceFirst(RegExp(r',\s*Leyte$', caseSensitive: false), ''))
      .toSet()
      .toList();
  if (shortLabels.length <= maxVisible) {
    return shortLabels.join(', ');
  }
  return '${shortLabels.take(maxVisible).join(', ')} +${shortLabels.length - maxVisible} more';
}

ServiceAreaCoverageCheck evaluateServiceAreaCoverage(
  List<String> providerServiceAreas,
  String eventLocation, {
  String? province,
}) {
  final cleanedAreas = providerServiceAreas
      .map((area) => area.trim())
      .where((area) => area.isNotEmpty)
      .toList();
  if (cleanedAreas.isEmpty) {
    return (
      status: ServiceAreaCoverageStatus.providerUnconfigured,
      coveredSummary: null,
    );
  }

  final summary = formatServiceAreasSummary(cleanedAreas, maxVisible: 4);
  if (isLeyteProvinceWideArea(eventLocation) &&
      (province == null || province.trim().isEmpty)) {
    return (
      status: ServiceAreaCoverageStatus.unrecognizedEventArea,
      coveredSummary: summary,
    );
  }

  final eventArea = normalizeBestFitArea(eventLocation, province: province);
  if (eventArea == null) {
    return (
      status: ServiceAreaCoverageStatus.unrecognizedEventArea,
      coveredSummary: summary,
    );
  }

  final coversAllLeyte = cleanedAreas.any(isLeyteProvinceWideArea);
  if (coversAllLeyte) {
    return isKnownLeyteMunicipality(eventArea)
        ? (
            status: ServiceAreaCoverageStatus.covered,
            coveredSummary: summary,
          )
        : (
            status: ServiceAreaCoverageStatus.outOfCoverage,
            coveredSummary: summary,
          );
  }

  final matched = cleanedAreas.any(
    (area) =>
        !isLeyteProvinceWideArea(area) &&
        sameMunicipality(normalizeBestFitArea(area), eventArea),
  );
  return matched
      ? (status: ServiceAreaCoverageStatus.covered, coveredSummary: summary)
      : (
          status: ServiceAreaCoverageStatus.outOfCoverage,
          coveredSummary: summary,
        );
}
