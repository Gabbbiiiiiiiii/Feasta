import 'package:flutter/material.dart';
import '../../../core/helpers/booking_preparation.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart';
import '../../../shared/models/feasta_models.dart';
import 'package_payment_terms_summary.dart';

String preparationEstimateText(
  PackageModel package,
  List<Map<String, dynamic>> addons, {
  String? serviceTier,
  int? guests,
  int orderQuantity = 1,
}) {
  final services = preparationServices(package);
  if (services.isNotEmpty && !services.containsKey(serviceTier)) {
    return 'Choose a service to see your estimate';
  }
  final total = preparationEstimate(
    package,
    addons,
    serviceTier: serviceTier,
    guests: guests,
    orderQuantity: orderQuantity,
  );
  return total == null
      ? 'Estimate unavailable - published pricing needs confirmation'
      : 'Known estimate: ${FeastaPriceFormatter.format(total)}';
}

class BookingPreparationPrice extends StatelessWidget {
  const BookingPreparationPrice({
    required this.package,
    required this.addons,
    this.serviceTier,
    this.guests,
    this.orderQuantity = 1,
    this.hasUnconfirmedRequests = false,
    super.key,
  });
  final PackageModel package;
  final List<Map<String, dynamic>> addons;
  final String? serviceTier;
  final int? guests;
  final int orderQuantity;
  final bool hasUnconfirmedRequests;
  @override
  Widget build(BuildContext context) {
    final services = preparationServices(package);
    final base = preparationEstimate(
      package,
      const [],
      serviceTier: serviceTier,
      guests: guests,
      orderQuantity: orderQuantity,
    );
    final needsSelection =
        services.isNotEmpty && !services.containsKey(serviceTier);
    String money(dynamic value) => value is num && knownPreparationPrice(value)
        ? FeastaPriceFormatter.format(value)
        : 'Published price unavailable';
    final estimateSummary = preparationEstimateText(
      package,
      addons,
      serviceTier: serviceTier,
      guests: guests,
      orderQuantity: orderQuantity,
    );
    final hasKnownEstimate = estimateSummary.startsWith('Known estimate:');

    return FeastaCard(
      showBorder: true,
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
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
                  Icons.receipt_long_outlined,
                  size: 18,
                  color: AppColors.primaryStrong,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Price estimate',
                      style: AppTypography.cardTitle.copyWith(
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                        color: AppColors.mainText,
                      ),
                    ),
                    Text(
                      package.name,
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          _PriceRow(
            label: services.isEmpty
                ? 'Published package price'
                : 'Selected service: ${services.containsKey(serviceTier) ? serviceOptionTitle(serviceTier!, services[serviceTier]!) : 'Choose a service option'}',
            value: needsSelection ? 'Selection required' : money(base),
            mutedValue: needsSelection,
          ),
          if (guests != null && guests! > 0)
            _PriceRow(label: 'Guests', value: '$guests'),
          if (serviceTier == 'drop_off' && orderQuantity > 1)
            _PriceRow(
              label: 'Drop-Off quantity',
              value: '$orderQuantity packages',
            ),
          if (addons.isEmpty)
            const _PriceRow(
              label: 'Additional priced services',
              value: 'None selected',
              mutedValue: true,
            ),
          for (final addon in addons)
            _PriceRow(
              label: (addon['name'] ?? 'Add-on').toString(),
              value: money(addon['price']),
            ),
          const SizedBox(height: AppSpacing.sm),
          Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.sm,
              vertical: 10,
            ),
            decoration: BoxDecoration(
              color: hasKnownEstimate
                  ? AppColors.primarySubtle
                  : AppColors.background,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: hasKnownEstimate
                    ? AppColors.primary.withValues(alpha: 0.2)
                    : AppColors.border,
              ),
            ),
            child: Text(
              estimateSummary,
              textAlign: TextAlign.end,
              style: AppTypography.label.copyWith(
                fontSize: 14.5,
                fontWeight: FontWeight.w800,
                color: hasKnownEstimate
                    ? AppColors.primaryStrong
                    : AppColors.mainText,
              ),
            ),
          ),
          if (hasUnconfirmedRequests) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(
              'Customer-arranged services and special requests: costs unconfirmed and excluded from the known estimate.',
              style: AppTypography.caption.copyWith(
                color: AppColors.secondaryTextAccessible,
                height: 1.4,
              ),
            ),
          ],
          if (package.paymentPolicy == 'deposit_then_balance' ||
              package.paymentPolicy == 'full_payment') ...[
            const SizedBox(height: AppSpacing.sm),
            PackagePaymentTermsCard(package: package),
          ],
          const SizedBox(height: AppSpacing.sm),
          Text(
            'Based on published prices for selected services. This is not a confirmed whole-event total. Final charges and availability are subject to booking confirmation.',
            style: AppTypography.caption.copyWith(
              color: AppColors.secondaryTextAccessible,
              height: 1.4,
            ),
          ),
        ],
      ),
    );
  }
}

class _PriceRow extends StatelessWidget {
  const _PriceRow({
    required this.label,
    required this.value,
    this.mutedValue = false,
  });

  final String label;
  final String value;
  final bool mutedValue;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            flex: 3,
            child: Text(
              label,
              softWrap: true,
              style: AppTypography.bodySmall.copyWith(
                fontSize: 13.5,
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ),
          const SizedBox(width: 12),
          Flexible(
            flex: 2,
            child: Align(
              alignment: Alignment.centerRight,
              child: Text(
                value,
                textAlign: TextAlign.end,
                softWrap: true,
                style: AppTypography.bodySmall.copyWith(
                  fontSize: 13.5,
                  color: mutedValue
                      ? AppColors.secondaryTextAccessible
                      : AppColors.mainText,
                  fontWeight: mutedValue ? FontWeight.w500 : FontWeight.w700,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
