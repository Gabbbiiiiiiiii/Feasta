import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import 'customer_cancellation_attempt_store.dart';

import 'customer_cancellation_client.dart';

typedef CancellationSubmission =
    Future<Map<String, dynamic>> Function({
      required String providerRequestId,
      required String reason,
      required String idempotencyKey,
      required bool acknowledged,
    });

/// Opens cancellation options for one canonical provider request.
/// Other services in the same event are never selected implicitly.
class CustomerCancellationDialog extends StatefulWidget {
  const CustomerCancellationDialog({
    required this.providerRequestId,
    required this.providerName,
    required this.serviceName,
    this.client,
    this.attemptStore,
    this.loadOptions,
    this.loadStatus,
    this.submitCancellation,
    this.createAttemptKey,
    this.currentCustomerUid,
    super.key,
  });

  final String providerRequestId;
  final String providerName;
  final String serviceName;
  final CustomerCancellationClient? client;
  final CancellationAttemptStore? attemptStore;

  /// Overrides for isolated widget tests. Production uses Firebase.
  final Future<Map<String, dynamic>> Function(String)? loadOptions;
  final Future<Map<String, dynamic>> Function(String)? loadStatus;
  final CancellationSubmission? submitCancellation;
  final String Function()? createAttemptKey;
  final String? Function()? currentCustomerUid;

  @override
  State<CustomerCancellationDialog> createState() =>
      _CustomerCancellationDialogState();
}

class _CustomerCancellationDialogState extends State<CustomerCancellationDialog>
    with WidgetsBindingObserver {
  CustomerCancellationClient? _client;

  CustomerCancellationClient get _api =>
      _client ??= CustomerCancellationClient();

  Future<Map<String, dynamic>> _getOptions(String id) =>
      widget.loadOptions?.call(id) ?? _api.getOptions(id);

  Future<Map<String, dynamic>> _getStatus(String id) =>
      widget.loadStatus?.call(id) ?? _api.getStatus(id);

  String? _uid() => widget.currentCustomerUid != null
      ? widget.currentCustomerUid!()
      : FirebaseAuth.instance.currentUser?.uid;
  late final CancellationAttemptStore _attemptStore;
  Timer? _eligibilityTimer;
  CancellationAttempt? _savedAttempt;
  bool _eligibilityFresh = false;
  final _reason = TextEditingController();

  Map<String, dynamic>? _options;
  Map<String, dynamic>? _status;
  Map<String, dynamic>? _submitted;

  String? _error;
  String? _attemptKey;
  String? _attemptReason;

  bool _loading = true;
  bool _submitting = false;
  bool _submissionUncertain = false;
  bool _acknowledged = false;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    _client = widget.client;
    _attemptStore =
        widget.attemptStore ?? const SecureCancellationAttemptStore();
    WidgetsBinding.instance.addObserver(this);
    _load();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && !_submitting) {
      _load();
    }
  }

  @override
  void dispose() {
    ++_generation;
    _eligibilityTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    _reason.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (_submitting || !mounted) return;
    final generation = ++_generation;
    _eligibilityTimer?.cancel();
    _eligibilityTimer = null;
    _eligibilityFresh = false;

    setState(() {
      _loading = true;
      _error = null;
      _options = null;
      _status = null;
    });

    try {
      final uid = _uid();
      if (uid == null) {
        throw StateError('Customer session unavailable.');
      }

      // Read persistent attempt identity before enabling submission.
      // Storage errors fail closed.
      final saved = await _attemptStore.read(
        uid: uid,
        providerRequestId: widget.providerRequestId,
      );

      if (!mounted || generation != _generation) return;

      // Remember an existing attempt even if later network reads fail.
      if (saved != null) {
        _savedAttempt = saved;
        _submissionUncertain = true;
      }

      final results = await Future.wait([
        _getOptions(widget.providerRequestId),
        _getStatus(widget.providerRequestId),
      ]);

      if (!mounted || generation != _generation) return;

      final options = results[0];
      final status = results[1];
      final expiry = options['eligibilityExpiresInMs'];

      // A zero or extremely short TTL cannot authorize submission.
      final fresh = expiry == null || (expiry is int && expiry >= 1000);

      setState(() {
        _options = options;
        _status = status;
        _savedAttempt = saved;
        _submissionUncertain =
            saved != null &&
            options['activeCancellation'] == null &&
            status['cancellation'] == null &&
            _submitted == null;
        _eligibilityFresh = fresh;
        _loading = false;
      });

      if (fresh && expiry is int && expiry >= 1000) {
        _eligibilityTimer = Timer(Duration(milliseconds: expiry), () {
          if (!mounted || _submitting || generation != _generation) {
            return;
          }

          setState(() => _eligibilityFresh = false);
          _load();
        });
      }
    } catch (_) {
      if (!mounted || generation != _generation) return;
      setState(() {
        _loading = false;
        _error =
            'Cancellation information could not be verified. '
            'Please try again or contact FEASTA support.';
      });
    }
  }

  String? get _validationError {
    final count = _reason.text.trim().length;
    if (count < 5 || count > 1000) {
      return 'Enter a cancellation reason between 5 and 1,000 characters.';
    }
    return null;
  }

  bool get _canSubmit =>
      !_loading &&
      !_submitting &&
      !_submissionUncertain &&
      _savedAttempt == null &&
      _eligibilityFresh &&
      _status?['cancellation'] == null &&
      _error == null &&
      _submitted == null &&
      _options?['cancellationAllowed'] == true &&
      _options?['activeCancellation'] == null &&
      _validationError == null &&
      _acknowledged;

  Future<void> _confirmAndSubmit() async {
    if (!_canSubmit) return;

    final reason = _reason.text.trim();
    final preview = _options?['refundPreview'];
    final reasonCode = _options?['reasonCode'] as String?;
    final isUnpaid =
        preview is Map<String, dynamic> &&
        preview['paidAmountInCentavos'] is int &&
        (preview['paidAmountInCentavos'] as int) == 0;

    final confirmed = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Confirm cancellation request?'),
        content: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Are you sure you want to submit a cancellation request for '
                '${widget.providerName}\'s ${widget.serviceName}? '
                'Once submitted, this request cannot be undone.',
              ),
              const SizedBox(height: 12),
              Text(
                'Reason: $reason',
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              if (preview is Map<String, dynamic> && !isUnpaid) ...[
                const SizedBox(height: 8),
                Text(
                  'Estimated refundable amount: '
                  '${_money(preview['refundAmountInCentavos'])}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ],
              const SizedBox(height: 10),
              Text(
                reasonCode == 'LEGACY_MANUAL_REVIEW'
                    ? 'FEASTA must review this request before determining any refund. '
                          'Other services in your event will not be cancelled.'
                    : isUnpaid
                    ? 'No settled payment is recorded for this service. '
                          'Confirming will cancel this service with no refund due. '
                          'Other services in your event will not be cancelled.'
                    : 'Submitting does not guarantee or complete a refund. '
                          'FEASTA will review your request under the recorded policy. '
                          'Other services in your event will not be cancelled.',
                style: Theme.of(dialogContext).textTheme.bodySmall,
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(false),
            child: const Text('Go back'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Theme.of(dialogContext).colorScheme.error,
              foregroundColor: Theme.of(dialogContext).colorScheme.onError,
            ),
            onPressed: () => Navigator.of(dialogContext).pop(true),
            child: const Text('Confirm and submit'),
          ),
        ],
      ),
    );

    if (confirmed != true || !mounted || !_canSubmit) return;

    await _submit();
  }

  String _submissionConfirmationMessage(Map<String, dynamic> result) {
    if (result['created'] == false) {
      return 'This cancellation request was already recorded.';
    }
    switch (result['status']) {
      case 'cancelled_no_refund':
        return 'Provider service cancelled.';
      case 'awaiting_payment_resolution':
        return 'Cancellation request recorded. Waiting for payment resolution.';
      case 'under_review':
        return 'Cancellation request submitted for FEASTA review.';
      default:
        return 'Cancellation request submitted.';
    }
  }

  Future<void> _submit() async {
    if (!_canSubmit) return;

    final reason = _reason.text.trim();

    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      // Revalidate immediately before submitting; device time is
      // never used to grant cancellation eligibility.
      final latest = await _getOptions(widget.providerRequestId);

      if (!mounted) return;

      if (latest['cancellationAllowed'] != true ||
          latest['activeCancellation'] != null) {
        setState(() {
          _options = latest;
          _error =
              'Cancellation eligibility has changed. '
              'Review the latest status before continuing.';
        });
        return;
      }

      if (_attemptKey == null || _attemptReason != reason) {
        _attemptKey =
            widget.createAttemptKey?.call() ?? _api.createIdempotencyKey();
        _attemptReason = reason;
      }

      final uid = _uid();
      if (uid == null) {
        throw StateError('Customer session unavailable.');
      }

      final attempt = CancellationAttempt(
        uid: uid,
        providerRequestId: widget.providerRequestId,
        idempotencyKey: _attemptKey!,
        reason: reason,
      );

      // The Firebase submission MUST NOT run unless storage
      // has persisted and verified this exact attempt.
      await _attemptStore.save(attempt);

      _savedAttempt = attempt;
      _submissionUncertain = true;

      final result = widget.submitCancellation != null
          ? await widget.submitCancellation!(
              providerRequestId: widget.providerRequestId,
              reason: reason,
              idempotencyKey: _attemptKey!,
              acknowledged: true,
            )
          : await _api.submit(
              providerRequestId: widget.providerRequestId,
              reason: reason,
              idempotencyKey: _attemptKey!,
              acknowledged: true,
            );

      if (!mounted) return;

      setState(() {
        _submitted = result;
        _savedAttempt = attempt;
        _submissionUncertain = false;
        _options = latest;
      });

      final messenger = ScaffoldMessenger.maybeOf(context);
      messenger?.showSnackBar(
        SnackBar(
          content: Text(_submissionConfirmationMessage(result)),
        ),
      );

      try {
        final status = await _getStatus(widget.providerRequestId);
        if (mounted) setState(() => _status = status);
      } catch (_) {
        // Successful submission remains authoritative.
        // A later refresh can retrieve its full progress.
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error =
            'The cancellation request could not be confirmed. '
            'Check its status before attempting again.';
      });
    } finally {
      if (mounted) {
        setState(() => _submitting = false);
      }
    }
  }

  String _label(String value) => value
      .split('_')
      .map(
        (word) => word.isEmpty
            ? word
            : '${word[0].toUpperCase()}${word.substring(1)}',
      )
      .join(' ');

  String _money(dynamic centavos) {
    if (centavos is! int || centavos < 0) return 'Unavailable';
    return 'PHP ${(centavos / 100).toStringAsFixed(2)}';
  }

  Widget _panel(
    String title,
    String description, {
    IconData? icon,
    Color? backgroundColor,
    Color? accentColor,
  }) {
    return Card(
      color: backgroundColor,
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon ?? Icons.info_outline, size: 20, color: accentColor),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontWeight: FontWeight.bold,
                      color: accentColor,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(description),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  bool _isUnifiedCutoffPolicy(List<dynamic> rules, Object? cutoffAt) {
    if (cutoffAt is! String || cutoffAt.isEmpty) return false;
    int? before;
    int? prep;
    int? service;
    for (final entry in rules) {
      if (entry is! Map) continue;
      final stage = entry['stage'];
      final bps = entry['refundBasisPoints'];
      if (bps is! int) continue;
      if (stage == 'preparation_not_started') before = bps;
      if (stage == 'preparation_started') prep = bps;
      if (stage == 'service_started') service = bps;
    }
    return before != null && service == 0 && (prep == 0 || prep == before);
  }

  String _formatPercent(int basisPoints) =>
      '${(basisPoints / 100).toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '')}%';

  Widget _policyPanel(Map<String, dynamic> policy) {
    final rules = policy['rules'] as List;
    final preview = _options?['refundPreview'];
    final unified = _isUnifiedCutoffPolicy(
      rules,
      _options?['cancellationCutoffAt'],
    );
    int beforeBps = 0;
    for (final entry in rules) {
      if (entry is Map &&
          entry['stage'] == 'preparation_not_started' &&
          entry['refundBasisPoints'] is int) {
        beforeBps = entry['refundBasisPoints'] as int;
      }
    }

    final cutoffSource = _options?['cancellationPolicySourceKind'];
    final cutoffVersionLabel = cutoffSource is String &&
            (cutoffSource == 'admin_default' ||
                cutoffSource == 'provider_custom')
        ? (cutoffSource == 'provider_custom'
              ? (_options?['cancellationProviderPolicyVersion'] is int
                    ? 'Custom Policy v${_options!['cancellationProviderPolicyVersion']}'
                    : 'Custom Policy')
              : (_options?['cancellationAdminPolicyVersion'] is int
                    ? 'Admin Default v${_options!['cancellationAdminPolicyVersion']}'
                    : 'Admin Default'))
        : null;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const Text(
          'Recorded refund policy',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        if (unified && cutoffVersionLabel != null) ...[
          const SizedBox(height: 4),
          Text('Cancellation cutoff policy: $cutoffVersionLabel'),
        ],
        const SizedBox(height: 6),
        if (unified) ...[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 3),
            child: Text(
              'Before cancellation cutoff: ${_formatPercent(beforeBps)} refundable',
            ),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 3),
            child: Text(
              'After cancellation cutoff: 0% refundable (Cancellation closed)',
            ),
          ),
        ] else
          for (final entry in rules)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Text(
                '${_label(entry['stage'] as String)}: '
                '${((entry['refundBasisPoints'] as int) / 100).toStringAsFixed(0)}% refundable',
              ),
            ),
        if (policy['terms'] is String &&
            (policy['terms'] as String).isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(policy['terms'] as String),
        ],
        if (preview is Map<String, dynamic>) ...[
          const Divider(),
          Text(
            unified
                ? 'Eligible window: Before cancellation cutoff'
                : 'Recorded stage: ${_label(preview['frozenStage'] as String)}',
          ),
          if (preview['paidAmountInCentavos'] is int &&
              preview['nonRefundableAmountInCentavos'] is int) ...[
            const SizedBox(height: 6),
            Text(
              'Total originally paid: '
              '${_money(preview['paidAmountInCentavos'])}',
            ),
            Text(
              'Estimated refundable amount: '
              '${_money(preview['refundAmountInCentavos'])}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            Text(
              'Non-refundable amount: '
              '${_money(preview['nonRefundableAmountInCentavos'])}',
            ),
            const SizedBox(height: 4),
            Text(
              (preview['paidAmountInCentavos'] as int) == 0
                  ? 'No settled payment is recorded for this service. '
                        'Cancelling will cancel this service with no refund due.'
                  : (preview['refundAmountInCentavos'] as int? ?? 0) == 0
                  ? 'You may request cancellation of this service, but no '
                        'additional refund is currently available under the agreed policy.'
                  : (preview['nonRefundableAmountInCentavos'] as int) == 0
                  ? 'Your cancellation is eligible for a full refund, subject to review.'
                  : 'Your cancellation is eligible for a partial refund, subject to review.',
            ),
          ] else ...[
            Text(
              'Estimated refundable amount: '
              '${_money(preview['refundAmountInCentavos'])}',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
            const Text(
              'This is an informational estimate, not a completed '
              'or guaranteed refund.',
            ),
          ],
        ],
      ],
    );
  }

  (String title, String description) _cancellationStatusCopy(String status) {
    switch (status) {
      case 'submitted':
        return (
          'Cancellation request submitted',
          'FEASTA recorded the request and will process it using the applicable workflow.',
        );
      case 'awaiting_payment_resolution':
        return (
          'Waiting for payment resolution',
          'FEASTA must resolve the current payment state before the cancellation can continue.',
        );
      case 'under_review':
        return (
          'Cancellation: Under Review',
          'FEASTA is reviewing this cancellation request before any refund decision is made.',
        );
      case 'approved':
        return (
          'Cancellation approved',
          'The cancellation was approved. Refund progress is shown below when applicable.',
        );
      case 'rejected':
        return (
          'Cancellation request rejected',
          'FEASTA reviewed this cancellation request and did not approve it.',
        );
      case 'refund_processing':
        return (
          'Refund processing',
          'An approved refund is being processed. Completion is not yet confirmed.',
        );
      case 'refund_failed':
        return (
          'Refund needs attention',
          'Refund processing did not complete and FEASTA is handling the next safe step.',
        );
      case 'refund_completed':
        return (
          'Refund completed',
          'The trusted refund record confirms completion.',
        );
      case 'cancelled_no_refund':
        return (
          'Service cancelled without refund',
          'This provider service was cancelled and no refund is due under the workflow.',
        );
      default:
        return (
          'Cancellation: ${_label(status)}',
          'FEASTA recorded this cancellation status.',
        );
    }
  }

  (String title, String description) _refundStatusCopy(
    String cancellationStatus,
    Map<String, dynamic> refund,
  ) {
    final status = refund['status'] as String? ?? 'none';
    switch (status) {
      case 'none':
        return cancellationStatus == 'cancelled_no_refund'
            ? (
                'No refund due',
                'No payment was settled or no refund is due for this cancellation.',
              )
            : (
                'No refund progress yet',
                'No refund completion has been recorded yet.',
              );
      case 'manual_review':
        return (
          'Refund: Manual Review',
          'No refund amount is promised while FEASTA reviews the request.',
        );
      case 'approved':
        return (
          'Refund approved',
          'Approved amount: ${_money(refund['amountInCentavos'])}. '
              'Completion has not yet been confirmed.',
        );
      case 'processing':
        return (
          'Refund processing',
          'Amount in progress: ${_money(refund['amountInCentavos'])}. '
              'Completion is not yet confirmed.',
        );
      case 'failed_retry_pending':
        return (
          'Refund retry pending',
          'Amount: ${_money(refund['amountInCentavos'])}. '
              'FEASTA is handling the safe retry workflow.',
        );
      case 'failed_reconciliation_required':
        return (
          'FEASTA support required',
          'Amount: ${_money(refund['amountInCentavos'])}. '
              'Refund processing requires FEASTA support.',
        );
      case 'partial_completed':
        return (
          'Partial refund completed',
          'Completed refund: ${_money(refund['completedAmountInCentavos'])}.',
        );
      case 'full_completed':
        return (
          'Full refund completed',
          'Completed refund: ${_money(refund['completedAmountInCentavos'])}.',
        );
      default:
        return (
          'Refund: ${_label(status)}',
          'Refund status recorded by FEASTA.',
        );
    }
  }

  (String title, String description) _submissionBannerCopy(
    Map<String, dynamic> result,
  ) {
    final status = result['status'] as String? ?? 'submitted';
    if (result['created'] == false) {
      return (
        'Cancellation request already recorded',
        'This cancellation request for ${widget.providerName}\'s '
            '${widget.serviceName} was already recorded.',
      );
    }
    switch (status) {
      case 'cancelled_no_refund':
        return (
          'Provider service cancelled',
          '${widget.providerName}\'s ${widget.serviceName} has been cancelled. '
              'No refund is due under the workflow. Other services in your event are not affected.',
        );
      case 'awaiting_payment_resolution':
        return (
          'Cancellation request recorded',
          'Your cancellation request for ${widget.providerName}\'s '
              '${widget.serviceName} has been recorded. FEASTA must resolve '
              'the current payment state before the cancellation can continue. '
              'Submission does not guarantee or complete a refund.',
        );
      case 'under_review':
        return (
          'Cancellation request recorded',
          'Your cancellation request for ${widget.providerName}\'s '
              '${widget.serviceName} has been submitted for FEASTA review. '
              'Manual review is required before any refund decision.',
        );
      default:
        return (
          'Cancellation request recorded',
          'Your cancellation request for ${widget.providerName}\'s '
              '${widget.serviceName} has been submitted. FEASTA will process '
              'your request under the recorded policy. Submission does not '
              'guarantee or complete a refund.',
        );
    }
  }

  (String title, String description) _unavailableCopy(
    String reasonCode,
    String? providerRequestStatus,
  ) {
    switch (reasonCode) {
      case 'CANCELLATION_CUTOFF_PASSED':
        return (
          'Cancellation closed — cutoff passed',
          'The cancellation cutoff date has passed. New cancellation requests '
              'are no longer accepted. Report an Issue remains available if you need help.',
        );
      case 'EVENT_ENDED':
        return (
          'Cancellation closed — event ended',
          'New cancellation requests are no longer accepted. Existing requests '
              'continue through their normal review and refund workflow. '
              'Report an Issue and booking history remain available.',
        );
      case 'SCHEDULE_RECONCILIATION_REQUIRED':
        return (
          'New cancellation unavailable',
          'The event schedule needs review before a new cancellation request '
              'can be accepted. Report an Issue remains available.',
        );
      case 'ROLLOUT_DISABLED':
        return (
          'New cancellation unavailable',
          'Customer cancellation requests are currently disabled by FEASTA. '
              'Contact FEASTA support to request cancellation of this service.',
        );
      case 'ACTIVE_CANCELLATION_EXISTS':
        return (
          'New cancellation unavailable',
          'Another cancellation request cannot be submitted while the current request is active.',
        );
      case 'PAYMENT_REFUND_INELIGIBLE':
        return (
          'New cancellation unavailable',
          'A refund is already recorded or being processed for this service. '
              'Another cancellation request cannot be submitted.',
        );
      case 'PROVIDER_REQUEST_STATUS_INELIGIBLE':
        if (providerRequestStatus == 'cancelled') {
          return (
            'Service already cancelled',
            'This provider service has already been cancelled. '
                'No further cancellation request is needed.',
          );
        }
        return (
          'New cancellation unavailable',
          'This service can no longer be cancelled under its current status. '
              'Existing cancellation and refund requests continue through their normal workflow.',
        );
      default:
        return (
          'New cancellation unavailable',
          'This service cannot be cancelled right now. '
              'Existing cancellation and refund requests continue through their normal workflow.',
        );
    }
  }

  Widget _cancellationProgress(Map<String, dynamic> cancellation) {
    final cancellationStatus = cancellation['status'] as String;
    final refund = cancellation['refund'] as Map<String, dynamic>;
    final (statusTitle, statusDesc) = _cancellationStatusCopy(
      cancellationStatus,
    );
    final (refundTitle, refundDesc) = _refundStatusCopy(
      cancellationStatus,
      refund,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _panel(
          statusTitle,
          statusDesc,
          icon: Icons.assignment_turned_in_outlined,
        ),
        _panel(
          refundTitle,
          refundDesc,
          icon: Icons.receipt_long_outlined,
        ),
      ],
    );
  }

  Widget _body() {
    final options = _options;

    if (_loading) {
      return const Padding(
        padding: EdgeInsets.all(24),
        child: Center(child: CircularProgressIndicator()),
      );
    }

    if (options == null) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _panel(
            'Cancellation information unavailable',
            'The service could not be verified.',
            icon: Icons.error_outline,
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerLeft,
            child: OutlinedButton(
              onPressed: _submitting ? null : _load,
              child: const Text('Try again'),
            ),
          ),
        ],
      );
    }

    final reasonCode = options['reasonCode'] as String;
    final providerRequestStatus = options['providerRequestStatus'] as String?;
    final allowed = options['cancellationAllowed'] == true;
    final active = options['activeCancellation'];
    final policy = options['policy'];
    final statusCancellation = _status?['cancellation'];
    final submittedBanner = _submitted != null
        ? _submissionBannerCopy(_submitted!)
        : null;
    final unavailableCopy = !allowed
        ? _unavailableCopy(reasonCode, providerRequestStatus)
        : null;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (providerRequestStatus != null)
          Text(
            'Service status: '
            '${_label(providerRequestStatus)}',
          ),
        if (submittedBanner != null)
          _panel(
            submittedBanner.$1,
            submittedBanner.$2,
            icon: Icons.check_circle_outline,
            backgroundColor: Colors.green.shade50,
            accentColor: Colors.green.shade800,
          ),
        if (active is Map<String, dynamic>)
          _cancellationProgress(active)
        else if (statusCancellation is Map<String, dynamic>)
          _cancellationProgress(statusCancellation),
        if (!_eligibilityFresh && allowed && _submitted == null)
          _panel(
            'Eligibility must be refreshed',
            'The previous cancellation eligibility has expired. '
                'Reopen this dialog to retrieve the current server decision.',
            icon: Icons.refresh_outlined,
          ),
        if (_submissionUncertain && _submitted == null)
          _panel(
            'Submission status needs verification',
            'Your previous cancellation request may have been '
                'recorded. Reopen this dialog to check its latest status '
                'before taking further action. A new submission is disabled.',
            icon: Icons.warning_amber_outlined,
          ),
        if (policy is Map<String, dynamic>) ...[
          const SizedBox(height: 12),
          _policyPanel(policy),
        ],
        if (reasonCode == 'LEGACY_MANUAL_REVIEW')
          _panel(
            'Manual review required',
            'FEASTA must review this cancellation before '
                'determining any refund.',
          ),
        if (reasonCode == 'PAYMENT_RECONCILIATION_REQUIRED')
          _panel(
            'Payment resolution required',
            'FEASTA must first verify the recorded payment state.',
          ),
        if (!allowed && unavailableCopy != null)
          _panel(
            unavailableCopy.$1,
            unavailableCopy.$2,
          ),
        if (allowed &&
            active == null &&
            statusCancellation == null &&
            !_submissionUncertain &&
            _savedAttempt == null &&
            _submitted == null) ...[
          const SizedBox(height: 12),
          TextField(
            controller: _reason,
            enabled: !_submitting && _eligibilityFresh,
            maxLength: 1000,
            minLines: 3,
            maxLines: 5,
            decoration: InputDecoration(
              labelText: 'Cancellation reason',
              hintText: 'Explain why you need to cancel this service.',
              helperText: 'Minimum 5 characters.',
              errorText: _reason.text.isEmpty ? null : _validationError,
              border: const OutlineInputBorder(),
            ),
            onChanged: (_) {
              setState(() {
                _error = null;
              });
            },
          ),
          const Text(
            'Submitting a cancellation request does not mean '
            'that a refund has been approved or completed.',
          ),
          CheckboxListTile(
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: _acknowledged,
            onChanged: _submitting || !_eligibilityFresh
                ? null
                : (value) => setState(() {
                    _acknowledged = value == true;
                  }),
            title: Text(
              reasonCode == 'LEGACY_MANUAL_REVIEW'
                  ? 'I understand that FEASTA must review this '
                        'cancellation before determining any refund.'
                  : 'I understand that this cancellation is subject '
                        'to the refund policy accepted for this booking.',
            ),
          ),
        ],
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_submitting,
      child: Dialog(
        insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560, maxHeight: 720),
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Cancel ${widget.providerName} service?',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
                const SizedBox(height: 8),
                Text(widget.serviceName),
                const SizedBox(height: 6),
                const Text(
                  'Only this provider service is affected. '
                  'Other services in your event are not automatically cancelled.',
                ),
                const Divider(),
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.only(top: 6),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _body(),
                        if (_error != null)
                          _panel(
                            'Please review',
                            _error!,
                            icon: Icons.warning_amber_outlined,
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (_submitting) const LinearProgressIndicator(),
                if (_options?['cancellationAllowed'] == true &&
                    _submitted == null) ...[
                  FilledButton(
                    onPressed: _canSubmit ? _confirmAndSubmit : null,
                    child: Text(
                      _submitting
                          ? 'Submitting...'
                          : 'Submit cancellation request',
                    ),
                  ),
                  const SizedBox(height: 4),
                ],
                Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: _submitting
                        ? null
                        : () => Navigator.of(context).pop(),
                    child: Text(
                      _submitted != null ||
                              _options?['cancellationAllowed'] != true
                          ? 'Close'
                          : 'Keep service',
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
