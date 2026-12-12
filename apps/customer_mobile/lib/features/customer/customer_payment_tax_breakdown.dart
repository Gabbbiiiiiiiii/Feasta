import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/badges/feasta_price_text.dart';
import '../../shared/models/customer_payment_request.dart';

/// Shared Service VAT information (and optional service fee section) aligned
/// with Web's CustomerBookingProviderRequestCard and CustomerPaymentReceiptView.
class CustomerPaymentTaxBreakdown extends StatelessWidget {
  const CustomerPaymentTaxBreakdown({
    required this.request,
    this.compact = false,
    this.showServiceCharge = false,
    super.key,
  });

  final CustomerProviderPaymentRequest request;
  final bool compact;

  /// Shows the service fee / service charge block below VAT info.
  /// Booking Details and Payment Receipt already show FEASTA service fee in
  /// their top price breakdown (matching Web), so regular bookings hide the
  /// duplicate block unless explicitly requested (e.g. PaymentStatusScreen)
  /// or when this booking is an accepted special offer.
  final bool showServiceCharge;

  String _formatCommissionRate(int rateBps) {
    final percent = rateBps / 100;
    if (rateBps % 100 == 0) {
      return '${percent.toInt()}%';
    }
    final formatted = percent
        .toStringAsFixed(2)
        .replaceFirst(RegExp(r'0+$'), '')
        .replaceFirst(RegExp(r'\.$'), '');
    return '$formatted%';
  }

  String _serviceFeeHeading() {
    if (!request.isCustomerPaidFee) {
      return 'Service charge';
    }
    final rateBps = request.platformCommissionRateBps;
    if (rateBps != null && rateBps > 0) {
      return 'FEASTA service fee (${_formatCommissionRate(rateBps)})';
    }
    return 'FEASTA service fee';
  }

  @override
  Widget build(BuildContext context) {
    final vat = request.serviceVat;
    final serviceCharge = request.serviceChargeInCentavos;
    final isSpecialOffer = request.agreedTotalInCentavos != null;
    final displayServiceFeeSection = showServiceCharge || isSpecialOffer;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          width: double.infinity,
          padding: EdgeInsets.all(compact ? AppSpacing.sm + 2 : AppSpacing.card),
          decoration: BoxDecoration(
            color: compact ? AppColors.background : AppColors.surface,
            borderRadius: BorderRadius.circular(
              compact ? AppRadius.medium : AppRadius.large,
            ),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Service VAT information',
                style:
                    (compact ? AppTypography.label : AppTypography.cardTitle)
                        .copyWith(
                          color: AppColors.mainText,
                          fontWeight: compact
                              ? FontWeight.w800
                              : FontWeight.w900,
                        ),
              ),
              SizedBox(height: compact ? AppSpacing.xs + 2 : AppSpacing.md),
              if (vat == null)
                Text(
                  isSpecialOffer
                      ? 'This booking has no verified provider VAT breakdown. '
                            'Your accepted total still applies.'
                      : request.status == 'pending'
                      ? 'VAT breakdown is confirmed once the provider accepts this booking.'
                      : 'VAT breakdown unavailable for this booking.',
                  style: AppTypography.bodySmall.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.4,
                  ),
                )
              else if (vat.taxType == 'vat_registered') ...[
                _MoneyRow(
                  label: isSpecialOffer
                      ? 'Included provider VAT'
                      : 'Included provider VAT (12%)',
                  amountInCentavos: vat.includedVatInCentavos,
                ),
                const SizedBox(height: AppSpacing.sm),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: AppSpacing.sm + 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(AppRadius.small),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Theme(
                    data: Theme.of(
                      context,
                    ).copyWith(dividerColor: Colors.transparent),
                    child: ExpansionTile(
                      title: Text(
                        'Tax breakdown',
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.mainText,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      tilePadding: EdgeInsets.zero,
                      childrenPadding: const EdgeInsets.only(
                        bottom: AppSpacing.sm,
                      ),
                      visualDensity: VisualDensity.compact,
                      shape: const Border(),
                      collapsedShape: const Border(),
                      children: [
                        _MoneyRow(
                          label: 'VAT-exclusive service amount',
                          amountInCentavos: vat.exclusiveInCentavos,
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: AppSpacing.xs + 2),
                Text(
                  'VAT is already included in the provider\'s service price. '
                  'No additional charge.',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.4,
                  ),
                ),
              ] else
                Text(
                  'Non-VAT service. No provider VAT is added to the listed service price.',
                  style: AppTypography.bodySmall.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    height: 1.4,
                  ),
                ),
            ],
          ),
        ),
        if (displayServiceFeeSection) ...[
          const SizedBox(height: AppSpacing.sm),
          Container(
            width: double.infinity,
            padding: EdgeInsets.all(
              compact ? AppSpacing.sm + 2 : AppSpacing.card,
            ),
            decoration: BoxDecoration(
              color: compact ? AppColors.background : AppColors.surface,
              borderRadius: BorderRadius.circular(
                compact ? AppRadius.medium : AppRadius.large,
              ),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (serviceCharge != null) ...[
                  _MoneyRow(
                    label: _serviceFeeHeading(),
                    amountInCentavos: serviceCharge,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    request.isCustomerPaidFee
                        ? 'FEASTA service fee is included in your total payable. '
                              'Your provider receives 100% of the service subtotal.'
                        : 'Service charge is deducted from provider proceeds. '
                              'It is not an additional customer charge.',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.4,
                    ),
                  ),
                ] else
                  Text(
                    'This booking has no recorded fee breakdown.',
                    style: AppTypography.bodySmall.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.4,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _MoneyRow extends StatelessWidget {
  const _MoneyRow({required this.label, required this.amountInCentavos});

  final String label;
  final int amountInCentavos;

  @override
  Widget build(BuildContext context) {
    final stack = MediaQuery.textScalerOf(context).scale(1) >= 1.35;
    final labelStyle = AppTypography.bodySmall.copyWith(
      color: AppColors.mainText,
      fontWeight: FontWeight.w600,
    );
    final amountStyle = AppTypography.bodySmall.copyWith(
      color: AppColors.mainText,
      fontWeight: FontWeight.w800,
    );

    if (stack) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: labelStyle),
          const SizedBox(height: 2),
          FeastaPriceText(
            amount: amountInCentavos / 100,
            decimalDigits: 2,
            semanticLabel: label,
            style: amountStyle,
          ),
        ],
      );
    }

    return Row(
      children: [
        Expanded(child: Text(label, style: labelStyle)),
        const SizedBox(width: AppSpacing.sm),
        FeastaPriceText(
          amount: amountInCentavos / 100,
          decimalDigits: 2,
          semanticLabel: label,
          style: amountStyle,
        ),
      ],
    );
  }
}
