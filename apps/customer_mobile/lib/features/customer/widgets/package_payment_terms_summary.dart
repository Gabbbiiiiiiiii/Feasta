import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../shared/models/feasta_models.dart';

class PackagePaymentTermFact {
  const PackagePaymentTermFact({required this.label, required this.detail});

  final String label;
  final String detail;
}

/// Shared payment-terms presentation for customer package views so Package
/// Details and Event Customization always display identical canonical terms.
class PackagePaymentTermsPresentation {
  const PackagePaymentTermsPresentation({
    required this.isDepositPolicy,
    required this.isFullPaymentPolicy,
    required this.allowsFullPayment,
    required this.allowsCustomAmount,
    required this.badgeLabel,
    required this.facts,
    required this.fullPaymentDetail,
  });

  factory PackagePaymentTermsPresentation.fromPackage(
    PackageModel package, {
    String fullPaymentLabel = 'Full Payment',
  }) {
    final isDeposit = package.paymentPolicy == 'deposit_then_balance';
    final isFull = package.paymentPolicy == 'full_payment';
    final allowsFull = isDeposit && package.fullPaymentAllowed == true;
    final allowsCustom = isDeposit && package.customAmountAllowed == true;

    final badgeLabel = !isDeposit
        ? fullPaymentLabel
        : allowsFull && allowsCustom
        ? 'Down Payment, Custom Amount & Full Payment'
        : allowsCustom
        ? 'Down Payment & Custom Amount'
        : allowsFull
        ? 'Down Payment & Full Payment'
        : 'Down Payment';

    final facts = <PackagePaymentTermFact>[];
    if (isDeposit) {
      final percent = _formatPercent(package.depositPercentage);
      facts.add(
        PackagePaymentTermFact(
          label: 'Down payment',
          detail: percent != null
              ? 'Pay $percent% first, then the remaining balance'
              : 'Pay a down payment first, then the remaining balance',
        ),
      );
      if (allowsCustom) {
        facts.add(
          const PackagePaymentTermFact(
            label: 'Custom amount',
            detail:
                'Customers may pay any amount between the down payment and full payment',
          ),
        );
      }
      if (allowsFull) {
        facts.add(
          const PackagePaymentTermFact(
            label: 'Full payment',
            detail: 'Customers may also pay 100% upfront',
          ),
        );
      }
      final balanceDue = _balanceDueDetail(package);
      if (balanceDue != null) {
        facts.add(
          PackagePaymentTermFact(label: 'Balance due', detail: balanceDue),
        );
      }
    }

    return PackagePaymentTermsPresentation(
      isDepositPolicy: isDeposit,
      isFullPaymentPolicy: isFull,
      allowsFullPayment: allowsFull,
      allowsCustomAmount: allowsCustom,
      badgeLabel: badgeLabel,
      facts: List.unmodifiable(facts),
      fullPaymentDetail:
          'You pay the full amount after the provider accepts your request.',
    );
  }

  final bool isDepositPolicy;
  final bool isFullPaymentPolicy;
  final bool allowsFullPayment;
  final bool allowsCustomAmount;
  final String badgeLabel;
  final List<PackagePaymentTermFact> facts;
  final String fullPaymentDetail;

  bool get hasExplicitPolicy => isDepositPolicy || isFullPaymentPolicy;

  static String? _formatPercent(double? value) {
    if (value == null || !value.isFinite || value < 0 || value > 100) {
      return null;
    }
    return value.toStringAsFixed(2).replaceFirst(RegExp(r'\.?0+$'), '');
  }

  static String? _balanceDueDetail(PackageModel package) {
    if (package.paymentTermsSchemaVersion == 2) {
      return 'Remaining balance is due 24 hours before the event';
    }
    final hours = package.balanceDueHoursBeforeEvent;
    if (hours != null && hours > 0) {
      final unit = hours == 1 ? 'hour' : 'hours';
      return 'Remaining balance is due $hours $unit before the event';
    }
    final days = package.balanceDueDaysBeforeEvent;
    if (days != null && days > 0) {
      final unit = days == 1 ? 'day' : 'days';
      return 'Remaining balance is due $days $unit before the event';
    }
    return null;
  }
}

/// Compact payment terms section inside Package Details overview card.
class PackagePaymentTermsOverview extends StatelessWidget {
  const PackagePaymentTermsOverview({
    required this.package,
    this.fullPaymentLabel = 'Full Payment',
    super.key,
  });

  final PackageModel package;
  final String fullPaymentLabel;

  @override
  Widget build(BuildContext context) {
    final terms = PackagePaymentTermsPresentation.fromPackage(
      package,
      fullPaymentLabel: fullPaymentLabel,
    );

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 34,
          height: 34,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.small),
          ),
          child: const Icon(
            Icons.account_balance_wallet_outlined,
            color: AppColors.primaryStrong,
            size: 18,
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: terms.isDepositPolicy
              ? Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: AppSpacing.xs,
                      runSpacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          'Payment terms',
                          style: AppTypography.label.copyWith(
                            fontSize: 13.5,
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        _PaymentPolicyPill(label: terms.badgeLabel),
                      ],
                    ),
                    for (final fact in terms.facts)
                      _PackagePaymentTermFactRow(fact: fact),
                  ],
                )
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      terms.badgeLabel,
                      style: AppTypography.label.copyWith(
                        fontSize: 13.5,
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      terms.fullPaymentDetail,
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
        ),
      ],
    );
  }
}

/// Framed payment terms box used inside Event Customization pricing summary.
class PackagePaymentTermsCard extends StatelessWidget {
  const PackagePaymentTermsCard({required this.package, super.key});

  final PackageModel package;

  @override
  Widget build(BuildContext context) {
    final terms = PackagePaymentTermsPresentation.fromPackage(package);
    if (!terms.hasExplicitPolicy) {
      return const SizedBox.shrink();
    }

    return DecoratedBox(
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(color: AppColors.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(AppSpacing.sm),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                spacing: AppSpacing.xs,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    'Payment terms',
                    style: AppTypography.label.copyWith(
                      fontSize: 13.5,
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  _PaymentPolicyPill(label: terms.badgeLabel),
                ],
              ),
            ),
            if (!terms.isDepositPolicy) ...[
              const SizedBox(height: 6),
              Text(
                terms.fullPaymentDetail,
                style: AppTypography.caption.copyWith(
                  color: AppColors.secondaryTextAccessible,
                  height: 1.4,
                ),
              ),
            ] else
              for (final fact in terms.facts)
                _PackagePaymentTermFactRow(fact: fact),
          ],
        ),
      ),
    );
  }
}

class _PaymentPolicyPill extends StatelessWidget {
  const _PaymentPolicyPill({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        label,
        style: AppTypography.caption.copyWith(
          fontSize: 11.5,
          color: AppColors.primaryStrong,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _PackagePaymentTermFactRow extends StatelessWidget {
  const _PackagePaymentTermFactRow({required this.fact});

  final PackagePaymentTermFact fact;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            fact.label,
            style: AppTypography.caption.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 1),
          Text(
            fact.detail,
            style: AppTypography.caption.copyWith(
              color: AppColors.secondaryTextAccessible,
              height: 1.35,
            ),
          ),
        ],
      ),
    );
  }
}
