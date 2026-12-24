/// Customer-facing estimate helpers for FEASTA's customer-paid service fee.
///
/// Mirrors `packages/shared-types/src/payment.ts` and
/// `apps/web/src/lib/customer/bookings/customer-feasta-commission-estimate.ts`.
/// Authoritative totals are always computed and frozen server-side.
const int defaultPlatformCommissionRateBps = 20;
const int _basisPointsScale = 10000;
const int _centavosPerPeso = 100;

/// Extracts a valid basis-point rate (`1..10000`) from `appSettings/platform`
/// data, falling back to [defaultPlatformCommissionRateBps].
int resolvePlatformCommissionRateBps(Map<String, dynamic>? platformSettings) {
  final raw = platformSettings?['platformCommissionRateBps'];
  if (raw is int && raw > 0 && raw <= _basisPointsScale) {
    return raw;
  }
  if (raw is num &&
      raw.isFinite &&
      raw == raw.truncateToDouble() &&
      raw > 0 &&
      raw <= _basisPointsScale) {
    return raw.toInt();
  }
  return defaultPlatformCommissionRateBps;
}

/// Dynamic uncapped customer-paid FEASTA service fee in integer centavos using
/// deterministic half-up rounding, matching `computeCustomerPaidPlatformFeeInCentavos`.
int? computeCustomerPaidPlatformFeeInCentavos(
  int serviceSubtotalInCentavos, {
  int rateBps = defaultPlatformCommissionRateBps,
}) {
  if (serviceSubtotalInCentavos < 0 ||
      rateBps <= 0 ||
      rateBps > _basisPointsScale) {
    return null;
  }
  return (serviceSubtotalInCentavos * rateBps + (_basisPointsScale ~/ 2)) ~/
      _basisPointsScale;
}

/// Customer-facing estimate of the FEASTA service fee in pesos.
double? customerFeastaServiceFeeEstimatePesos(
  num? serviceSubtotalPesos, {
  int rateBps = defaultPlatformCommissionRateBps,
}) {
  if (serviceSubtotalPesos == null ||
      !serviceSubtotalPesos.isFinite ||
      serviceSubtotalPesos < 0) {
    return null;
  }
  final subtotalCentavos = (serviceSubtotalPesos * _centavosPerPeso).round();
  final feeCentavos = computeCustomerPaidPlatformFeeInCentavos(
    subtotalCentavos,
    rateBps: rateBps,
  );
  if (feeCentavos == null) return null;
  return feeCentavos / _centavosPerPeso;
}

/// Computes `subtotal + serviceFee` in pesos using integer centavo addition to
/// avoid floating-point drift.
double? customerEstimatedTotalWithServiceFeePesos(
  num? serviceSubtotalPesos, {
  int rateBps = defaultPlatformCommissionRateBps,
}) {
  if (serviceSubtotalPesos == null ||
      !serviceSubtotalPesos.isFinite ||
      serviceSubtotalPesos < 0) {
    return null;
  }
  final subtotalCentavos = (serviceSubtotalPesos * _centavosPerPeso).round();
  final feeCentavos =
      computeCustomerPaidPlatformFeeInCentavos(
        subtotalCentavos,
        rateBps: rateBps,
      ) ??
      0;
  return (subtotalCentavos + feeCentavos) / _centavosPerPeso;
}

/// Formats basis points as a clean percentage string (e.g., `20` -> `0.2%`,
/// `200` -> `2%`, `150` -> `1.5%`), matching Web's `formatPlatformCommissionRatePercent`.
String formatPlatformCommissionRatePercent([
  int rateBps = defaultPlatformCommissionRateBps,
]) {
  final percent = rateBps / 100;
  if (percent == percent.roundToDouble()) {
    return '${percent.toInt()}%';
  }
  final trimmed = percent
      .toStringAsFixed(2)
      .replaceFirst(RegExp(r'0+$'), '')
      .replaceFirst(RegExp(r'\.$'), '');
  return '$trimmed%';
}
