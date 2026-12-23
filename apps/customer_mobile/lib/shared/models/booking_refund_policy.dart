import 'dart:convert';
import 'package:cloud_functions/cloud_functions.dart';
import 'booking_contract.dart';

typedef RefundProviderResolver =
    Future<Set<String>> Function(BookingDisclosureRequest request);

/// Immutable, transient disclosure context. Never a durable submission attempt.
class BookingDisclosureRequest {
  BookingDisclosureRequest(BookingSelection selection, this.clientRequestId)
    : _json = jsonEncode(selection.toJson(clientRequestId: clientRequestId)),
      _addonOwnership = List.unmodifiable(
        selection.customization.selectedAddOns.map(
          (addon) => Map<String, Object?>.unmodifiable({
            'addonId': addon['addonId'],
            'providerId': addon['providerId'],
            'source': addon['source'],
          }),
        ),
      );
  final String clientRequestId;
  final String _json;
  final List<Map<String, Object?>> _addonOwnership;
  Map<String, dynamic> toJson() => jsonDecode(_json) as Map<String, dynamic>;

  /// Local ownership is only a comparison snapshot, never ownership authority.
  /// The production lookup reads current eligible add-ons from the server.
  Future<Set<String>> expectedProviderIds({
    Future<String?> Function(String addonId)? lookupOwner,
  }) async {
    const failure = RefundReviewFailure(
      'Selected service ownership or availability changed. Return to your selections, then reload refund policies.',
    );
    final payload = toJson();
    final catering = payload['providerId'] as String;
    final providers = <String>{catering};
    final owners = <String, String>{};
    for (final addon in _addonOwnership) {
      final rawId = addon['addonId'];
      final owner = addon['providerId'];
      if (rawId is! String ||
          owner is! String ||
          !RegExp(r'^[A-Za-z0-9_-]{8,160}$').hasMatch(owner) ||
          addon['source'] !=
              (owner == catering
                  ? 'catering_provider'
                  : 'feasta_addon_provider')) {
        throw failure;
      }
      final id = rawId.trim();
      if (owners.containsKey(id) && owners[id] != owner) throw failure;
      owners[id] = owner;
    }
    final ids = (payload['addonIds'] as List).cast<String>();
    if (owners.length != ids.length) throw failure;
    for (final id in ids) {
      if (lookupOwner == null) throw failure;
      final currentOwner = await lookupOwner(id);
      if (currentOwner == null || currentOwner != owners[id]) throw failure;
      providers.add(currentOwner);
    }
    return Set.unmodifiable(providers);
  }
}

String bookingSelectionSignature(BookingSelection selection, String? owner) {
  Object? canonical(Object? value) {
    if (value is Map) {
      final keys = value.keys.map((key) => key.toString()).toList()..sort();
      return {for (final key in keys) key: canonical(value[key])};
    }
    if (value is List) return value.map(canonical).toList();
    if (value is num) return value.isFinite ? value : value.toString();
    if (value == null || value is String || value is bool) {
      return value;
    }
    return value.toString();
  }

  // Include local add-on provider/quantity/context edits even when transport
  // currently supports only IDs. These fields are never sent to the callable.
  return jsonEncode(
    canonical({
      'owner': owner,
      'selection': selection.toJson(clientRequestId: 'selection_signature'),
      'addonContext': selection.customization.selectedAddOns,
    }),
  );
}

class RefundReviewFailure implements Exception {
  const RefundReviewFailure(this.message);
  final String message;
}

RefundReviewFailure refundReviewFailure(Object error) {
  if (error is RefundReviewFailure) return error;
  if (error is FirebaseFunctionsException) {
    final reason = error.details is Map ? error.details['reason'] : null;
    final message = switch (reason) {
      'REFUND_POLICY_REQUIRED' =>
        'A selected provider has no published refund policy. Choose an available service or retry after the provider updates it.',
      'REFUND_POLICY_INVALID' =>
        'Refund policy configuration is unavailable. Retry later or choose another service.',
      'REFUND_POLICY_CHANGED' =>
        'A refund policy changed. Reload and review every current policy again.',
      'REFUND_POLICY_ACKNOWLEDGEMENT_REQUIRED' ||
      'REFUND_POLICY_ACKNOWLEDGEMENT_INVALID' =>
        'Reload and explicitly acknowledge every current provider refund policy.',
      _ => switch (error.code) {
        'unauthenticated' => 'Sign in again to review refund policies.',
        'permission-denied' =>
          'Check your account verification and eligibility, then retry.',
        'not-found' || 'failed-precondition' =>
          'A selected service or policy is unavailable. Return to your selections or retry later.',
        'deadline-exceeded' =>
          'Refund policy loading timed out. Check your connection and retry.',
        'resource-exhausted' =>
          'Too many review requests. Wait a moment, then retry.',
        _ =>
          'Refund policies could not be loaded. Check your connection and retry.',
      },
    };
    return RefundReviewFailure(message);
  }
  return const RefundReviewFailure(
    'Refund policies could not be loaded. Check your connection and retry.',
  );
}

Never _invalid() => throw const RefundReviewFailure(
  'The server returned invalid or incomplete refund policies. Reload or return to your selections.',
);
Map _record(Object? value, Set<String> fields) {
  if (value is! Map ||
      value.length != fields.length ||
      value.keys.any((k) => !fields.contains(k))) {
    _invalid();
  }
  return value;
}

const refundStages = [
  'preparation_not_started',
  'preparation_started',
  'service_started',
];
const refundStageLabels = [
  'Before preparation starts',
  'After preparation starts',
  'After service starts',
];
String refundPercentage(int basisPoints) =>
    '${(basisPoints / 100).toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '')}%';

String formatCancellationCutoffDuration(int totalHours) {
  final safe = totalHours > 0 ? totalHours : 0;
  final days = safe ~/ 24;
  final hours = safe % 24;
  final parts = <String>[];
  if (days > 0) parts.add('$days ${days == 1 ? 'day' : 'days'}');
  if (hours > 0 || parts.isEmpty) {
    parts.add('$hours ${hours == 1 ? 'hour' : 'hours'}');
  }
  return parts.join(' ');
}

String formatCancellationPolicyVersionLabel({
  required String sourceKind,
  int? adminPolicyVersion,
  int? providerPolicyVersion,
}) {
  if (sourceKind == 'provider_custom') {
    return providerPolicyVersion != null && providerPolicyVersion >= 1
        ? 'Custom Policy v$providerPolicyVersion'
        : 'Custom Policy';
  }
  return adminPolicyVersion != null && adminPolicyVersion >= 1
      ? 'Admin Default v$adminPolicyVersion'
      : 'Admin Default';
}

class CancellationCutoffDisclosure {
  const CancellationCutoffDisclosure({
    required this.sourceKind,
    required this.cutoffHoursBeforeEvent,
    this.guidanceNote,
    this.adminPolicyVersion,
    this.providerPolicyVersion,
  });

  final String sourceKind;
  final int cutoffHoursBeforeEvent;
  final String? guidanceNote;
  final int? adminPolicyVersion;
  final int? providerPolicyVersion;

  String get versionLabel => formatCancellationPolicyVersionLabel(
    sourceKind: sourceKind,
    adminPolicyVersion: adminPolicyVersion,
    providerPolicyVersion: providerPolicyVersion,
  );

  factory CancellationCutoffDisclosure.fromJson(Object? value) {
    if (value is! Map) _invalid();
    final allowed = {
      'sourceKind',
      'cutoffHoursBeforeEvent',
      'guidanceNote',
      'adminPolicyVersion',
      'providerPolicyVersion',
    };
    if (value.keys.any((k) => !allowed.contains(k))) _invalid();
    final source = value['sourceKind'];
    final hours = value['cutoffHoursBeforeEvent'];
    final note = value['guidanceNote'];
    final adminVersion = value['adminPolicyVersion'];
    final providerVersion = value['providerPolicyVersion'];
    if (!['admin_default', 'provider_custom'].contains(source) ||
        hours is! int ||
        hours < 1 ||
        hours > 24 * 365 ||
        (note != null && (note is! String || note.length > 1000)) ||
        (adminVersion != null && (adminVersion is! int || adminVersion < 1)) ||
        (providerVersion != null &&
            (providerVersion is! int || providerVersion < 1))) {
      _invalid();
    }
    final trimmed = note is String && note.trim().isNotEmpty
        ? note.trim()
        : null;
    return CancellationCutoffDisclosure(
      sourceKind: source as String,
      cutoffHoursBeforeEvent: hours,
      guidanceNote: trimmed,
      adminPolicyVersion: adminVersion as int?,
      providerPolicyVersion: providerVersion as int?,
    );
  }
}

class RefundRule {
  const RefundRule(this.stage, this.refundBasisPoints);
  final String stage;
  final int refundBasisPoints;
}

class BookingRefundPolicy {
  BookingRefundPolicy._(
    this.providerId,
    this.providerName,
    this.effectivePolicyKey,
    this.sourceKind,
    this.policyVersion,
    this.rules,
    this.terms,
    this.cancellationCutoff,
  );
  final String providerId, providerName, effectivePolicyKey, sourceKind;
  final int policyVersion;
  final List<RefundRule> rules;
  final String? terms;
  final CancellationCutoffDisclosure? cancellationCutoff;

  int get beforeCutoffRefundBasisPoints => rules
      .firstWhere(
        (rule) => rule.stage == 'preparation_not_started',
        orElse: () => const RefundRule('preparation_not_started', 0),
      )
      .refundBasisPoints;

  Map<String, String> get acknowledgement => Map.unmodifiable({
    'providerId': providerId,
    'effectivePolicyKey': effectivePolicyKey,
  });
  factory BookingRefundPolicy.fromJson(Object? value) {
    const requiredFields = {
      'providerId',
      'providerName',
      'effectivePolicyKey',
      'sourceKind',
      'policyVersion',
      'rules',
      'terms',
    };
    const optionalFields = {'cancellationCutoff'};
    if (value is! Map ||
        !requiredFields.every(value.containsKey) ||
        value.keys.any(
          (k) => !requiredFields.contains(k) && !optionalFields.contains(k),
        )) {
      _invalid();
    }
    final v = value;
    final id = v['providerId'],
        name = v['providerName'],
        key = v['effectivePolicyKey'],
        source = v['sourceKind'],
        version = v['policyVersion'],
        terms = v['terms'];
    if (id is! String ||
        !RegExp(r'^[A-Za-z0-9_-]{1,128}$').hasMatch(id) ||
        name is! String ||
        name.trim().isEmpty ||
        name.length > 160 ||
        key is! String ||
        key.length > 180 ||
        !RegExp(r'^[A-Za-z0-9_:-]+$').hasMatch(key) ||
        !['provider_default', 'package_override'].contains(source) ||
        version is! int ||
        version < 1 ||
        version > 9007199254740991 ||
        (terms != null && (terms is! String || terms.length > 4000))) {
      _invalid();
    }
    // Validate server key metadata without constructing a policy key locally.
    final parts = key.split(':');
    if (parts.length != 3 ||
        parts[0] != source ||
        !RegExp(r'^[A-Za-z0-9_-]{1,128}$').hasMatch(parts[1]) ||
        parts[2] != 'v$version' ||
        (source == 'provider_default' && parts[1] != id)) {
      _invalid();
    }
    final raw = v['rules'];
    if (raw is! List || raw.length != 3) _invalid();
    final rules = <String, RefundRule>{};
    for (final candidate in raw) {
      final r = _record(candidate, {'stage', 'refundBasisPoints'});
      final stage = r['stage'], rate = r['refundBasisPoints'];
      if (stage is! String ||
          !refundStages.contains(stage) ||
          rules.containsKey(stage) ||
          rate is! int ||
          rate < 0 ||
          rate > 10000) {
        _invalid();
      }
      rules[stage] = RefundRule(stage, rate);
    }
    final cutoff = v['cancellationCutoff'] != null
        ? CancellationCutoffDisclosure.fromJson(v['cancellationCutoff'])
        : null;
    return BookingRefundPolicy._(
      id,
      name,
      key,
      source as String,
      version,
      List.unmodifiable(refundStages.map((s) => rules[s]!)),
      terms as String?,
      cutoff,
    );
  }
}

class RefundDisclosures {
  RefundDisclosures._(
    this.rolloutMode,
    this.acknowledgementsRequired,
    this.policies,
  );
  final String rolloutMode;
  final bool acknowledgementsRequired;
  final List<BookingRefundPolicy> policies;
  factory RefundDisclosures.fromJson(Object? value) {
    final v = _record(value, {
      'rolloutMode',
      'acknowledgementsRequired',
      'policies',
    });
    final mode = v['rolloutMode'],
        required = v['acknowledgementsRequired'],
        raw = v['policies'];
    if (!['off', 'required'].contains(mode) ||
        required is! bool ||
        required != (mode == 'required') ||
        raw is! List ||
        raw.isEmpty ||
        raw.length > 21) {
      _invalid();
    }
    final policies = raw.map(BookingRefundPolicy.fromJson).toList();
    if (policies.map((p) => p.providerId).toSet().length != policies.length) {
      _invalid();
    }
    return RefundDisclosures._(
      mode as String,
      required,
      List.unmodifiable(policies),
    );
  }
}

/// Narrow transport projection of the immutable, validated disclosure snapshot.
Map<String, dynamic> refundDisclosureRequest(BookingDisclosureRequest request) {
  final json = request.toJson();
  return {
    for (final key in [
      'providerId',
      'packageId',
      'addonIds',
      'cateringSelectionType',
    ])
      key: json[key],
  };
}
