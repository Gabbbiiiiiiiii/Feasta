import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';

import '../../core/constants/firestore_collections.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import 'booking_details_screen.dart';
import 'customer_payment_receipt_screen.dart';

/// Customer-safe payment transaction record projected from customer-readable
/// `providerRequests` documents (payment collection documents remain server/admin-only).
class CustomerPaymentHistoryEntry {
  const CustomerPaymentHistoryEntry({
    required this.providerRequestId,
    required this.bookingId,
    required this.providerName,
    required this.serviceName,
    required this.paymentStatus,
    required this.requestStatus,
    required this.agreedAmountPesos,
    required this.paidAmountPesos,
    required this.remainingBalancePesos,
    this.paymentReference,
    this.settlementStatus,
    this.activityAt,
    this.paidAt,
    this.refundedAt,
    this.canViewReceipt = false,
  });

  final String providerRequestId;
  final String bookingId;
  final String providerName;
  final String serviceName;
  final String paymentStatus;
  final String requestStatus;
  final double agreedAmountPesos;
  final double paidAmountPesos;
  final double remainingBalancePesos;
  final String? paymentReference;
  final String? settlementStatus;
  final DateTime? activityAt;
  final DateTime? paidAt;
  final DateTime? refundedAt;
  final bool canViewReceipt;

  static CustomerPaymentHistoryEntry? fromMap(
    String id,
    Map<String, dynamic> data,
  ) {
    final bookingId =
        (data['mainEventId'] ?? data['bookingId'] ?? '').toString().trim();
    if (bookingId.isEmpty) return null;

    final rawPaymentStatus =
        (data['paymentStatus'] ?? 'unpaid').toString().trim().toLowerCase();
    final settlementStatus = _optString(data['settlementStatus']);
    final requestStatus =
        (data['status'] ?? 'pending').toString().trim().toLowerCase();

    final agreedCentavos = _centavosFromSnapshotOrPesos(
      data['financialSnapshot'] is Map
          ? (data['financialSnapshot'] as Map)['grossAmountInCentavos']
          : null,
      data['amount'],
    );
    final settledCentavos = _intValue(data['grossSettledAmountInCentavos']);
    final outstandingCentavos = _intValue(data['outstandingAmountInCentavos']);

    final normalizedStatus = _effectiveStatus(
      rawPaymentStatus: rawPaymentStatus,
      settlementStatus: settlementStatus,
      settledCentavos: settledCentavos,
      outstandingCentavos: outstandingCentavos,
    );

    final paidCentavos = settledCentavos ??
        (normalizedStatus == 'paid' ? agreedCentavos : 0);
    final remainingCentavos = outstandingCentavos ??
        (normalizedStatus == 'paid' || normalizedStatus == 'refunded'
            ? 0
            : (agreedCentavos - paidCentavos).clamp(0, agreedCentavos));

    final paymentRef = _optString(data['paymentId']) ??
        _optString(data['initialPaymentId']) ??
        _optString(data['remainingBalancePaymentId']);
    final paidAt = _parseDate(data['paidAt']);
    final refundedAt =
        _parseDate(data['refundedAt']) ??
        _parseDate(data['lastRefundCompletedAt']);
    final updatedAt =
        _parseDate(data['settlementUpdatedAt']) ??
        _parseDate(data['updatedAt']) ??
        _parseDate(data['requestedAt']) ??
        _parseDate(data['createdAt']);

    final canViewReceipt =
        paymentRef != null &&
        const {'paid', 'partially_paid', 'partially_refunded', 'refunded'}
            .contains(normalizedStatus);

    return CustomerPaymentHistoryEntry(
      providerRequestId: id,
      bookingId: bookingId,
      providerName:
          _optString(data['providerBusinessName']) ?? 'Event provider',
      serviceName: _optString(data['packageName']) ?? 'Event service',
      paymentStatus: normalizedStatus,
      requestStatus: requestStatus,
      agreedAmountPesos: agreedCentavos / 100.0,
      paidAmountPesos: paidCentavos / 100.0,
      remainingBalancePesos: remainingCentavos / 100.0,
      paymentReference: paymentRef,
      settlementStatus: settlementStatus,
      activityAt: refundedAt ?? paidAt ?? updatedAt,
      paidAt: paidAt,
      refundedAt: refundedAt,
      canViewReceipt: canViewReceipt,
    );
  }
}

class CustomerPaymentHistoryScreen extends StatefulWidget {
  const CustomerPaymentHistoryScreen({
    this.entriesStream,
    super.key,
  });

  /// Injectable stream for widget tests. Production queries Firestore `providerRequests`.
  final Stream<List<CustomerPaymentHistoryEntry>>? entriesStream;

  @override
  State<CustomerPaymentHistoryScreen> createState() =>
      _CustomerPaymentHistoryScreenState();
}

class _CustomerPaymentHistoryScreenState
    extends State<CustomerPaymentHistoryScreen> {
  String _selectedFilter = 'all';
  late Stream<List<CustomerPaymentHistoryEntry>> _stream;

  @override
  void initState() {
    super.initState();
    _stream = widget.entriesStream ?? _defaultStream();
  }

  Stream<List<CustomerPaymentHistoryEntry>> _defaultStream() {
    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid == null || uid.isEmpty) {
      return Stream.value(const []);
    }
    return FirebaseFirestore.instance
        .collection(FirestoreCollections.providerRequests)
        .where('customerId', isEqualTo: uid)
        .limit(100)
        .snapshots()
        .map((snap) {
          final entries = <CustomerPaymentHistoryEntry>[];
          for (final doc in snap.docs) {
            final entry = CustomerPaymentHistoryEntry.fromMap(
              doc.id,
              doc.data(),
            );
            if (entry != null) {
              entries.add(entry);
            }
          }
          entries.sort((a, b) {
            final aMs = a.activityAt?.millisecondsSinceEpoch ?? 0;
            final bMs = b.activityAt?.millisecondsSinceEpoch ?? 0;
            return bMs.compareTo(aMs);
          });
          return entries;
        });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        title: const Text('Payments & Receipts'),
        backgroundColor: AppColors.surface,
        foregroundColor: AppColors.mainText,
        elevation: 0,
      ),
      body: StreamBuilder<List<CustomerPaymentHistoryEntry>>(
        stream: _stream,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting &&
              !snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snapshot.hasError) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.screen),
                child: FeastaErrorState(
                  title: 'Payment history unavailable',
                  message:
                      'We could not load your payment records right now. Please try again.',
                  onRetry: () => setState(() {
                    _stream = widget.entriesStream ?? _defaultStream();
                  }),
                ),
              ),
            );
          }

          final allEntries = snapshot.data ?? const [];
          final filtered = _selectedFilter == 'all'
              ? allEntries
              : allEntries.where((entry) {
                  if (_selectedFilter == 'refunded') {
                    return entry.paymentStatus == 'refunded' ||
                        entry.paymentStatus == 'partially_refunded';
                  }
                  if (_selectedFilter == 'pending') {
                    return const {
                      'unpaid',
                      'pending',
                      'processing',
                      'failed',
                      'expired',
                    }.contains(entry.paymentStatus);
                  }
                  return entry.paymentStatus == _selectedFilter;
                }).toList();

          final totalPaid = allEntries.fold<double>(
            0,
            (total, entry) => total + entry.paidAmountPesos,
          );
          final totalRemaining = allEntries.fold<double>(
            0,
            (total, entry) => total + entry.remainingBalancePesos,
          );

          return ListView(
            padding: const EdgeInsets.all(AppSpacing.screen),
            children: [
              FeastaCard(
                padding: const EdgeInsets.all(AppSpacing.card),
                child: Row(
                  children: [
                    Expanded(
                      child: _SummaryMetric(
                        label: 'Total settled',
                        amountPesos: totalPaid,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.md),
                    Expanded(
                      child: _SummaryMetric(
                        label: 'Remaining balance',
                        amountPesos: totalRemaining,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final option in const [
                      ('all', 'All'),
                      ('paid', 'Paid'),
                      ('partially_paid', 'Partially paid'),
                      ('pending', 'Pending / Unpaid'),
                      ('refunded', 'Refunded'),
                    ])
                      Padding(
                        padding: const EdgeInsets.only(right: AppSpacing.xs),
                        child: ChoiceChip(
                          label: Text(option.$2),
                          selected: _selectedFilter == option.$1,
                          selectedColor: AppColors.primarySubtle,
                          onSelected: (_) =>
                              setState(() => _selectedFilter = option.$1),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpacing.md),
              if (filtered.isEmpty)
                const FeastaEmptyState(
                  icon: Icons.receipt_long_outlined,
                  title: 'No payment records found',
                  message:
                      'Payments and receipts for your FEASTA bookings will appear here once submitted.',
                )
              else
                for (final entry in filtered)
                  Padding(
                    padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                    child: _PaymentHistoryCard(entry: entry),
                  ),
            ],
          );
        },
      ),
    );
  }
}

class _SummaryMetric extends StatelessWidget {
  const _SummaryMetric({required this.label, required this.amountPesos});

  final String label;
  final double amountPesos;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: AppTypography.caption.copyWith(
            color: AppColors.secondaryTextAccessible,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 4),
        FeastaPriceText(amount: amountPesos),
      ],
    );
  }
}

class _PaymentHistoryCard extends StatelessWidget {
  const _PaymentHistoryCard({required this.entry});

  final CustomerPaymentHistoryEntry entry;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      entry.providerName,
                      style: AppTypography.cardTitle.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      entry.serviceName,
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: AppSpacing.xs),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: _badgeBackground(entry.paymentStatus),
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                ),
                child: Text(
                  _statusLabel(entry.paymentStatus),
                  style: AppTypography.caption.copyWith(
                    color: _badgeForeground(entry.paymentStatus),
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.sm),
          if (entry.paymentReference != null) ...[
            Text(
              'Reference: ${entry.paymentReference}',
              style: AppTypography.caption.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
            const SizedBox(height: 4),
          ],
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Agreed total',
                style: AppTypography.caption.copyWith(
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
              FeastaPriceText(amount: entry.agreedAmountPesos),
            ],
          ),
          const SizedBox(height: 4),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Paid',
                style: AppTypography.caption.copyWith(
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
              FeastaPriceText(amount: entry.paidAmountPesos),
            ],
          ),
          if (entry.remainingBalancePesos > 0) ...[
            const SizedBox(height: 4),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'Remaining balance',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                  ),
                ),
                FeastaPriceText(amount: entry.remainingBalancePesos),
              ],
            ),
          ],
          if (entry.paidAt != null) ...[
            const SizedBox(height: 4),
            Text(
              'Paid on: ${_formatManilaDateTime(entry.paidAt!)}',
              style: AppTypography.caption.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ],
          if (entry.refundedAt != null) ...[
            const SizedBox(height: 2),
            Text(
              'Refunded on: ${_formatManilaDateTime(entry.refundedAt!)}',
              style: AppTypography.caption.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ],
          const SizedBox(height: AppSpacing.sm),
          Wrap(
            spacing: AppSpacing.xs,
            runSpacing: AppSpacing.xs,
            children: [
              if (entry.canViewReceipt)
                FilledButton.icon(
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute<void>(
                        builder: (_) => CustomerPaymentReceiptScreen(
                          bookingId: entry.bookingId,
                          providerRequestId: entry.providerRequestId,
                        ),
                      ),
                    );
                  },
                  icon: const Icon(Icons.receipt_long_outlined, size: 18),
                  label: const Text('View receipt'),
                ),
              OutlinedButton.icon(
                onPressed: () {
                  Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) =>
                          BookingDetailsScreen(bookingId: entry.bookingId),
                    ),
                  );
                },
                icon: const Icon(Icons.event_note_outlined, size: 18),
                label: const Text('View booking'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

String _effectiveStatus({
  required String rawPaymentStatus,
  required String? settlementStatus,
  required int? settledCentavos,
  required int? outstandingCentavos,
}) {
  if (rawPaymentStatus == 'refunded' ||
      rawPaymentStatus == 'partially_refunded') {
    return rawPaymentStatus;
  }
  if (settlementStatus == 'fully_settled') return 'paid';
  if (settlementStatus == 'deposit_settled' ||
      (settledCentavos != null &&
          settledCentavos > 0 &&
          outstandingCentavos != null &&
          outstandingCentavos > 0)) {
    return 'partially_paid';
  }
  return rawPaymentStatus.isEmpty ? 'unpaid' : rawPaymentStatus;
}

String _statusLabel(String status) {
  switch (status) {
    case 'paid':
      return 'Paid';
    case 'partially_paid':
      return 'Partially paid';
    case 'partially_refunded':
      return 'Partially refunded';
    case 'refunded':
      return 'Refunded';
    case 'processing':
      return 'Processing';
    case 'pending':
      return 'Pending';
    case 'failed':
      return 'Failed';
    case 'expired':
      return 'Expired';
    default:
      return 'Unpaid';
  }
}

Color _badgeBackground(String status) {
  switch (status) {
    case 'paid':
      return AppColors.success.withValues(alpha: 0.12);
    case 'partially_paid':
    case 'partially_refunded':
    case 'pending':
    case 'processing':
      return AppColors.warningSubtle;
    case 'failed':
    case 'expired':
      return AppColors.errorSubtle;
    default:
      return AppColors.surfaceMuted;
  }
}

Color _badgeForeground(String status) {
  switch (status) {
    case 'paid':
      return AppColors.success;
    case 'failed':
    case 'expired':
      return AppColors.error;
    default:
      return AppColors.mainText;
  }
}

int _centavosFromSnapshotOrPesos(dynamic snapshotCentavos, dynamic rawPesos) {
  final snap = _intValue(snapshotCentavos);
  if (snap != null && snap >= 0) return snap;
  if (rawPesos is num && rawPesos.isFinite && rawPesos >= 0) {
    return (rawPesos.toDouble() * 100).round();
  }
  return 0;
}

int? _intValue(dynamic value) {
  if (value is int) return value;
  if (value is num && value.isFinite) return value.round();
  return null;
}

String? _optString(dynamic value) {
  final text = value?.toString().trim() ?? '';
  return text.isEmpty ? null : text;
}

DateTime? _parseDate(dynamic value) {
  if (value is Timestamp) return value.toDate();
  if (value is DateTime) return value;
  if (value is String) return DateTime.tryParse(value);
  return null;
}

String _formatManilaDateTime(DateTime date) {
  final manila = date.toUtc().add(const Duration(hours: 8));
  const months = [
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
  final hour = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
  final minute = manila.minute.toString().padLeft(2, '0');
  final period = manila.hour >= 12 ? 'PM' : 'AM';
  return '${months[manila.month - 1]} ${manila.day}, ${manila.year}, $hour:$minute $period PHT';
}
