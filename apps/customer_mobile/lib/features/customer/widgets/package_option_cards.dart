import 'package:flutter/material.dart';
import '../../../core/helpers/booking_preparation.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart';
import '../../../shared/models/feasta_models.dart';

class ServiceOptionCards extends StatelessWidget {
  const ServiceOptionCards({
    required this.package,
    this.selected,
    this.onSelected,
    this.readOnly = false,
    this.compact = false,
    super.key,
  });
  final PackageModel package;
  final String? selected;
  final ValueChanged<String>? onSelected;
  final bool readOnly;
  final bool compact;
  @override
  Widget build(BuildContext context) {
    final services = preparationServices(package);

    final pricedTiers = services.entries.where((entry) {
      final price = entry.value['price'];
      return price is num && knownPreparationPrice(price);
    }).toList();

    String? premiumTier;

    if (services.length > 1 && pricedTiers.length == services.length) {
      final highestPrice = pricedTiers
          .map((entry) => (entry.value['price'] as num).toDouble())
          .reduce((a, b) => a > b ? a : b);

      final highestTiers = pricedTiers
          .where(
            (entry) => (entry.value['price'] as num).toDouble() == highestPrice,
          )
          .toList();

      if (highestTiers.length == 1) {
        premiumTier = highestTiers.single.key;
      }
    }

    final entries = services.entries.toList();

    return Column(
      children: [
        for (var i = 0; i < entries.length; i++)
          Builder(
            builder: (context) {
              final entry = entries[i];
              final isLast = i == entries.length - 1;
              final isSelected = !readOnly && selected == entry.key;
              final isPremium = premiumTier == entry.key;
              final description = canonicalServiceTierDescription(entry.key);
              final inclusions = {
                ...preparationInclusions(
                  package,
                  'serviceInclusions',
                  entry.key,
                ),
                ...preparationInclusions(
                  package,
                  'decorInclusions',
                  entry.key,
                ),
                ...preparationInclusions(
                  package,
                  'furnitureInclusions',
                  entry.key,
                ),
                ...preparationInclusions(
                  package,
                  'equipmentInclusions',
                  entry.key,
                ),
              }.where((item) => item.trim().isNotEmpty).toList();

              if (compact) {
                return Padding(
                  padding: EdgeInsets.only(bottom: isLast ? 0 : AppSpacing.sm),
                  child: _CompactServiceOptionCard(
                    package: package,
                    tierKey: entry.key,
                    tierData: entry.value,
                    description: description,
                    inclusions: inclusions,
                    isPremium: isPremium,
                    selected: isSelected,
                    readOnly: readOnly,
                    onTap: readOnly || onSelected == null
                        ? null
                        : () => onSelected!(entry.key),
                  ),
                );
              }

              return Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: _OptionCard(
                  compact: false,
                  selected: isSelected,
                  onTap: readOnly || onSelected == null
                      ? null
                      : () => onSelected!(entry.key),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (isPremium)
                        const Padding(
                          padding: EdgeInsets.only(bottom: 6),
                          child: Align(
                            alignment: Alignment.centerLeft,
                            child: Chip(
                              materialTapTargetSize:
                                  MaterialTapTargetSize.shrinkWrap,
                              visualDensity: VisualDensity.compact,
                              labelPadding: EdgeInsets.symmetric(horizontal: 2),
                              avatar: Icon(
                                Icons.workspace_premium_outlined,
                                size: 14,
                              ),
                              label: Text(
                                'Premium Tier',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                        ),
                      Text(
                        serviceOptionTitle(entry.key, entry.value),
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 6),
                      Text(description),
                      const SizedBox(height: 10),
                      Builder(
                        builder: (context) {
                          final rawPrice = entry.value['price'];
                          if (rawPrice is! num ||
                              !knownPreparationPrice(rawPrice)) {
                            return const Text(
                              'Published price unavailable',
                              style: TextStyle(fontWeight: FontWeight.bold),
                            );
                          }
                          final activeDiscount =
                              package.activeDiscount != null &&
                                  package.activeDiscount!.isCurrentlyActive()
                              ? package.activeDiscount!
                              : null;
                          final isFixedOnPerPax =
                              activeDiscount != null &&
                              package.pricingModel == 'per_pax' &&
                              activeDiscount.isFixedAmount;
                          final displayPrice =
                              activeDiscount != null && !isFixedOnPerPax
                              ? activeDiscount.applyToSubtotal(
                                  rawPrice.toDouble(),
                                )
                              : rawPrice.toDouble();
                          return Wrap(
                            spacing: 6,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                FeastaPriceFormatter.format(displayPrice),
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                              if (activeDiscount != null && !isFixedOnPerPax)
                                Text(
                                  FeastaPriceFormatter.format(rawPrice),
                                  style: const TextStyle(
                                    fontSize: 12,
                                    decoration: TextDecoration.lineThrough,
                                    color: Colors.black54,
                                  ),
                                ),
                            ],
                          );
                        },
                      ),
                      if (package.pricingModel != null)
                        Text(
                          package.pricingModel == 'per_pax'
                              ? 'Per guest'
                              : 'Fixed bundle',
                        ),
                      for (final item in inclusions)
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Icon(
                                Icons.check,
                                size: 18,
                                color: AppColors.primary,
                              ),
                              const SizedBox(width: 8),
                              Expanded(child: Text(item)),
                            ],
                          ),
                        ),
                      if (!readOnly) ...[
                        const SizedBox(height: 10),
                        Text(
                          selected == entry.key ? 'Selected' : 'Choose',
                          style: const TextStyle(
                            color: AppColors.primaryStrong,
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              );
            },
          ),
      ],
    );
  }
}

class _CompactServiceOptionCard extends StatelessWidget {
  const _CompactServiceOptionCard({
    required this.package,
    required this.tierKey,
    required this.tierData,
    required this.description,
    required this.inclusions,
    required this.isPremium,
    required this.selected,
    required this.readOnly,
    required this.onTap,
  });

  final PackageModel package;
  final String tierKey;
  final Map<String, dynamic> tierData;
  final String description;
  final List<String> inclusions;
  final bool isPremium;
  final bool selected;
  final bool readOnly;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final rawPrice = tierData['price'];
    final hasPrice = rawPrice is num && knownPreparationPrice(rawPrice);
    final activeDiscount =
        package.activeDiscount != null &&
            package.activeDiscount!.isCurrentlyActive()
        ? package.activeDiscount!
        : null;
    final isFixedOnPerPax =
        activeDiscount != null &&
        package.pricingModel == 'per_pax' &&
        activeDiscount.isFixedAmount;
    final displayPrice = hasPrice
        ? (activeDiscount != null && !isFixedOnPerPax
              ? activeDiscount.applyToSubtotal(rawPrice.toDouble())
              : rawPrice.toDouble())
        : null;

    return Semantics(
      selected: selected,
      button: onTap != null,
      child: Material(
        color: selected ? AppColors.primarySubtle : AppColors.background,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.medium),
          side: BorderSide(
            color: selected ? AppColors.primary : AppColors.border,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppRadius.medium),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: AppSpacing.xs,
                  runSpacing: AppSpacing.xxs,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      serviceOptionTitle(tierKey, tierData),
                      style: AppTypography.cardTitle.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    if (isPremium)
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.primarySubtle,
                          borderRadius: BorderRadius.circular(AppRadius.pill),
                          border: Border.all(
                            color: AppColors.primary.withValues(alpha: 0.2),
                          ),
                        ),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.workspace_premium_outlined,
                              size: 13,
                              color: AppColors.primaryStrong,
                            ),
                            const SizedBox(width: 4),
                            Text(
                              'Premium Tier',
                              style: AppTypography.caption.copyWith(
                                fontSize: 11,
                                color: AppColors.primaryStrong,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                ),
                if (description.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    description,
                    style: AppTypography.bodySmall.copyWith(
                      fontSize: 13.5,
                      color: AppColors.secondaryTextAccessible,
                      height: 1.4,
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.sm),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    if (displayPrice != null) ...[
                      Text(
                        FeastaPriceFormatter.format(
                          displayPrice,
                          decimalDigits: displayPrice % 1 == 0 ? 0 : 2,
                        ),
                        style: AppTypography.cardTitle.copyWith(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: AppColors.primaryStrong,
                        ),
                      ),
                      if (activeDiscount != null && !isFixedOnPerPax)
                        Text(
                          FeastaPriceFormatter.format(
                            rawPrice,
                            decimalDigits: rawPrice % 1 == 0 ? 0 : 2,
                          ),
                          style: AppTypography.caption.copyWith(
                            fontSize: 13,
                            decoration: TextDecoration.lineThrough,
                            color: AppColors.secondaryTextAccessible,
                            fontWeight: FontWeight.w500,
                          ),
                        ),
                    ] else
                      Text(
                        'Published price unavailable',
                        style: AppTypography.label.copyWith(
                          fontWeight: FontWeight.w700,
                          color: AppColors.primaryStrong,
                        ),
                      ),
                    if (package.pricingModel != null)
                      Text(
                        package.priceUnitLabel,
                        style: AppTypography.caption.copyWith(
                          color: AppColors.secondaryTextAccessible,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                  ],
                ),
                if (inclusions.isNotEmpty) ...[
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      vertical: AppSpacing.sm,
                    ),
                    child: Divider(
                      height: 1,
                      color: AppColors.border.withValues(alpha: 0.75),
                    ),
                  ),
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (var idx = 0; idx < inclusions.length; idx++)
                        Padding(
                          padding: EdgeInsets.only(
                            bottom: idx == inclusions.length - 1 ? 0 : 8,
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              const Padding(
                                padding: EdgeInsets.only(top: 2),
                                child: Icon(
                                  Icons.check_rounded,
                                  size: 16,
                                  color: AppColors.success,
                                ),
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  inclusions[idx],
                                  style: AppTypography.bodySmall.copyWith(
                                    fontSize: 13.5,
                                    color: AppColors.mainText,
                                    height: 1.4,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ],
                if (!readOnly) ...[
                  const SizedBox(height: AppSpacing.sm),
                  Align(
                    alignment: Alignment.centerRight,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 5,
                      ),
                      decoration: BoxDecoration(
                        color: selected
                            ? AppColors.primary
                            : AppColors.surface,
                        borderRadius: BorderRadius.circular(AppRadius.pill),
                        border: Border.all(
                          color: selected
                              ? AppColors.primary
                              : AppColors.borderStrong,
                        ),
                      ),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          if (selected) ...[
                            const Icon(
                              Icons.check_rounded,
                              size: 14,
                              color: AppColors.primaryForeground,
                            ),
                            const SizedBox(width: 4),
                          ],
                          Text(
                            selected ? 'Selected' : 'Choose',
                            style: AppTypography.caption.copyWith(
                              color: selected
                                  ? AppColors.primaryForeground
                                  : AppColors.primaryStrong,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

String canonicalServiceTierDescription(String tier) {
  switch (tier) {
    case 'drop_off':
      return 'Package delivery without buffet setup or on-site service staff.';
    case 'buffet_setup':
      return 'Food delivery with provider-defined buffet equipment and setup.';
    case 'full_service':
      return 'Catering with provider-defined setup, staffing, and event service.';
    default:
      return '';
  }
}

String? themeReferenceImage(Map<String, dynamic> theme) {
  final images = theme['imageUrls'];
  if (images is List) {
    for (final image in images) {
      if (image is String && image.trim().isNotEmpty) return image.trim();
    }
  }
  final image = theme['imageUrl'];
  return image is String && image.trim().isNotEmpty ? image.trim() : null;
}

class PackageThemeCards extends StatelessWidget {
  const PackageThemeCards({
    required this.package,
    this.selected,
    this.onSelected,
    super.key,
  });
  final PackageModel package;
  final String? selected;
  final ValueChanged<String>? onSelected;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      for (final theme in preparationThemes(package))
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: _OptionCard(
            themeCard: true,
            selected: selected == theme['id'],
            onTap: onSelected == null
                ? null
                : () => onSelected!(theme['id'] as String),
            child: Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: FeastaImage.network(
                    imageUrl: themeReferenceImage(theme),
                    description: '${theme['name']} theme reference',
                    fallbackLabel: 'Theme image unavailable',
                    compactFallback: true,
                    height: 64,
                    width: 64,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        theme['name'] as String,
                        style: Theme.of(context).textTheme.titleSmall,
                      ),
                      if ((theme['description'] ?? '')
                          .toString()
                          .trim()
                          .isNotEmpty)
                        Text(theme['description'].toString()),
                    ],
                  ),
                ),
                if (onSelected != null) ...[
                  const SizedBox(width: 12),
                  ThemeSelectionIndicator(selected: selected == theme['id']),
                ],
              ],
            ),
          ),
        ),
    ],
  );
}

class ThemeSelectionIndicator extends StatelessWidget {
  const ThemeSelectionIndicator({required this.selected, super.key});
  final bool selected;
  @override
  Widget build(BuildContext context) => Icon(
    selected ? Icons.radio_button_checked : Icons.radio_button_off,
    color: selected ? AppColors.primary : AppColors.secondaryTextAccessible,
  );
}

class ThemeChoiceCard extends StatelessWidget {
  const ThemeChoiceCard({
    required this.title,
    required this.selected,
    required this.onTap,
    this.subtitle,
    super.key,
  });
  final String title;
  final String? subtitle;
  final bool selected;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 12),
    child: _OptionCard(
      themeCard: true,
      selected: selected,
      onTap: onTap,
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: Theme.of(context).textTheme.titleSmall),
                if (subtitle != null) Text(subtitle!),
              ],
            ),
          ),
          const SizedBox(width: 12),
          ThemeSelectionIndicator(selected: selected),
        ],
      ),
    ),
  );
}

class _OptionCard extends StatelessWidget {
  const _OptionCard({
    required this.selected,
    required this.child,
    this.onTap,
    this.themeCard = false,
    this.compact = false,
  });
  final bool selected;
  final Widget child;
  final bool themeCard;
  final bool compact;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Semantics(
    selected: selected,
    button: onTap != null,
    child: Material(
      color: selected
          ? AppColors.primarySubtle
          : (themeCard ? Colors.white : AppColors.surfaceMuted),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: selected ? AppColors.primary : AppColors.border,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: EdgeInsets.all(compact ? 12 : 16),
          child: child,
        ),
      ),
    ),
  );
}

const customizationSteps = [
  'Event Details',
  'Customize package',
  'Review Booking',
];

class CustomizationProgress extends StatelessWidget {
  const CustomizationProgress({required this.step, super.key});
  final int step;
  @override
  Widget build(BuildContext context) => Semantics(
    label: 'Step ${step + 1} of 3: ${customizationSteps[step]}',
    child: Column(
      children: [
        Text(
          'Step ${step + 1} of 3 \u2014 ${customizationSteps[step]}',
          style: Theme.of(context).textTheme.titleSmall,
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            for (var i = 0; i < customizationSteps.length; i++) ...[
              if (i > 0)
                Expanded(
                  child: Container(
                    height: 2,
                    color: i <= step ? AppColors.primary : AppColors.border,
                  ),
                ),
              CircleAvatar(
                radius: 14,
                backgroundColor: i <= step
                    ? AppColors.primary
                    : AppColors.surfaceMuted,
                child: Text(
                  '${i + 1}',
                  style: TextStyle(
                    fontSize: 12,
                    color: i <= step
                        ? Colors.white
                        : AppColors.secondaryTextAccessible,
                  ),
                ),
              ),
            ],
          ],
        ),
      ],
    ),
  );
}
