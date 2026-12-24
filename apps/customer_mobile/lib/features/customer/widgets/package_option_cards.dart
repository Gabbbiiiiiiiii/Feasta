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

List<String> themeReferenceImages(Map<String, dynamic> theme) {
  final results = <String>[];
  final images = theme['imageUrls'];
  if (images is List) {
    for (final image in images) {
      if (image is String) {
        final trimmed = image.trim();
        if (trimmed.isNotEmpty && !results.contains(trimmed)) {
          results.add(trimmed);
          if (results.length == 4) break;
        }
      }
    }
  }
  if (results.isEmpty) {
    final image = theme['imageUrl'];
    if (image is String && image.trim().isNotEmpty) {
      results.add(image.trim());
    }
  }
  return results;
}

String? themeReferenceImage(Map<String, dynamic> theme) {
  final images = themeReferenceImages(theme);
  return images.isEmpty ? null : images.first;
}

class PackageThemeCards extends StatelessWidget {
  const PackageThemeCards({
    required this.package,
    this.selected,
    this.onSelected,
    this.compact = false,
    super.key,
  });
  final PackageModel package;
  final String? selected;
  final ValueChanged<String>? onSelected;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final themes = preparationThemes(package);
    if (compact) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (var i = 0; i < themes.length; i++)
            Padding(
              padding: EdgeInsets.only(
                bottom: i == themes.length - 1 ? 0 : AppSpacing.sm,
              ),
              child: _CompactPackageThemeCard(
                theme: themes[i],
                selected: onSelected != null && selected == themes[i]['id'],
                interactive: onSelected != null,
                onTap: onSelected == null
                    ? null
                    : () => onSelected!(themes[i]['id'] as String),
              ),
            ),
        ],
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final theme in themes)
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
}

class _CompactPackageThemeCard extends StatelessWidget {
  const _CompactPackageThemeCard({
    required this.theme,
    required this.selected,
    required this.interactive,
    this.onTap,
  });

  final Map<String, dynamic> theme;
  final bool selected;
  final bool interactive;
  final VoidCallback? onTap;

  void _openPreview(BuildContext context, List<String> images, int initialPage) {
    if (images.isEmpty) return;
    final name = theme['name'] as String;
    final description = (theme['description'] ?? '').toString().trim();
    showDialog<void>(
      context: context,
      barrierColor: Colors.black.withValues(alpha: 0.88),
      builder: (_) => _ThemePhotoViewerDialog(
        title: name,
        description: description,
        imageUrls: images,
        initialIndex: initialPage,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final name = theme['name'] as String;
    final description = (theme['description'] ?? '').toString().trim();
    final images = themeReferenceImages(theme);

    if (images.isEmpty) {
      return Semantics(
        selected: selected,
        button: interactive,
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
              padding: const EdgeInsets.all(12),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  ClipRRect(
                    borderRadius: BorderRadius.circular(AppRadius.small),
                    child: FeastaImage.network(
                      imageUrl: null,
                      description: '$name theme reference',
                      fallbackLabel: 'Theme image unavailable',
                      compactFallback: true,
                      height: 56,
                      width: 56,
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name,
                          style: AppTypography.cardTitle.copyWith(
                            fontSize: 15,
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (description.isNotEmpty) ...[
                          const SizedBox(height: 3),
                          Text(
                            description,
                            style: AppTypography.bodySmall.copyWith(
                              fontSize: 13,
                              color: AppColors.secondaryTextAccessible,
                              height: 1.4,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (interactive) ...[
                    const SizedBox(width: AppSpacing.sm),
                    ThemeSelectionIndicator(selected: selected),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Semantics(
      selected: selected,
      button: interactive,
      child: Material(
        color: selected ? AppColors.primarySubtle : AppColors.background,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.medium),
          side: BorderSide(
            color: selected ? AppColors.primary : AppColors.border,
            width: selected ? 1.5 : 1,
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _ThemeImageGallery(
              themeName: name,
              imageUrls: images,
              tapImageToPreview: !interactive,
              onPreview: (index) => _openPreview(context, images, index),
              onCardTap: onTap,
            ),
            InkWell(
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            name,
                            style: AppTypography.cardTitle.copyWith(
                              fontSize: 15.5,
                              color: AppColors.mainText,
                              fontWeight: FontWeight.w800,
                            ),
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
                        ],
                      ),
                    ),
                    if (interactive) ...[
                      const SizedBox(width: AppSpacing.sm),
                      Padding(
                        padding: const EdgeInsets.only(top: 1),
                        child: ThemeSelectionIndicator(selected: selected),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ThemeImageGallery extends StatefulWidget {
  const _ThemeImageGallery({
    required this.themeName,
    required this.imageUrls,
    required this.tapImageToPreview,
    required this.onPreview,
    this.onCardTap,
  });

  final String themeName;
  final List<String> imageUrls;
  final bool tapImageToPreview;
  final ValueChanged<int> onPreview;
  final VoidCallback? onCardTap;

  @override
  State<_ThemeImageGallery> createState() => _ThemeImageGalleryState();
}

class _ThemeImageGalleryState extends State<_ThemeImageGallery> {
  int _page = 0;

  @override
  Widget build(BuildContext context) {
    final images = widget.imageUrls;
    final activeIndex = _page.clamp(0, images.length - 1);

    return SizedBox(
      height: 156,
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (images.length == 1)
            GestureDetector(
              onTap: widget.tapImageToPreview
                  ? () => widget.onPreview(0)
                  : widget.onCardTap,
              child: FeastaImage.network(
                imageUrl: images.first,
                description: '${widget.themeName} theme reference',
                fallbackLabel: 'Theme image unavailable',
                borderRadius: 0,
                height: 156,
                width: double.infinity,
              ),
            )
          else
            PageView.builder(
              itemCount: images.length,
              onPageChanged: (index) => setState(() => _page = index),
              itemBuilder: (context, index) => GestureDetector(
                onTap: widget.tapImageToPreview
                    ? () => widget.onPreview(index)
                    : widget.onCardTap,
                child: FeastaImage.network(
                  imageUrl: images[index],
                  description:
                      '${widget.themeName} theme reference ${index + 1} of ${images.length}',
                  fallbackLabel: 'Theme image unavailable',
                  borderRadius: 0,
                  height: 156,
                  width: double.infinity,
                ),
              ),
            ),
          if (images.length > 1)
            Positioned(
              top: 10,
              left: 10,
              child: IgnorePointer(
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: Colors.black.withValues(alpha: 0.62),
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                  child: Text(
                    '${activeIndex + 1} / ${images.length}',
                    style: AppTypography.caption.copyWith(
                      fontSize: 11,
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ),
          Positioned(
            top: 8,
            right: 8,
            child: Material(
              color: Colors.black.withValues(alpha: 0.58),
              shape: const CircleBorder(),
              child: IconButton(
                tooltip: 'Preview ${widget.themeName} photo',
                onPressed: () => widget.onPreview(activeIndex),
                icon: const Icon(
                  Icons.open_in_full_rounded,
                  size: 16,
                  color: Colors.white,
                ),
                constraints: const BoxConstraints(minWidth: 36, minHeight: 36),
                padding: EdgeInsets.zero,
              ),
            ),
          ),
          if (images.length > 1)
            Positioned(
              left: 0,
              right: 0,
              bottom: 8,
              child: IgnorePointer(
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    for (var i = 0; i < images.length; i++)
                      Container(
                        width: i == activeIndex ? 16 : 6,
                        height: 6,
                        margin: const EdgeInsets.symmetric(horizontal: 2.5),
                        decoration: BoxDecoration(
                          color: i == activeIndex
                              ? Colors.white
                              : Colors.white.withValues(alpha: 0.55),
                          borderRadius: BorderRadius.circular(AppRadius.pill),
                        ),
                      ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _ThemePhotoViewerDialog extends StatefulWidget {
  const _ThemePhotoViewerDialog({
    required this.title,
    required this.description,
    required this.imageUrls,
    required this.initialIndex,
  });

  final String title;
  final String description;
  final List<String> imageUrls;
  final int initialIndex;

  @override
  State<_ThemePhotoViewerDialog> createState() =>
      _ThemePhotoViewerDialogState();
}

class _ThemePhotoViewerDialogState extends State<_ThemePhotoViewerDialog> {
  late final PageController _controller;
  late int _index;

  @override
  void initState() {
    super.initState();
    _index = widget.initialIndex.clamp(0, widget.imageUrls.length - 1);
    _controller = PageController(initialPage: _index);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Dialog.fullscreen(
      backgroundColor: Colors.black,
      child: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.sm,
                vertical: AppSpacing.xs,
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          widget.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: AppTypography.cardTitle.copyWith(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (widget.imageUrls.length > 1)
                          Text(
                            'Photo ${_index + 1} of ${widget.imageUrls.length}',
                            style: AppTypography.caption.copyWith(
                              color: Colors.white70,
                            ),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: 'Close photo preview',
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(Icons.close_rounded, color: Colors.white),
                  ),
                ],
              ),
            ),
            Expanded(
              child: PageView.builder(
                controller: _controller,
                itemCount: widget.imageUrls.length,
                onPageChanged: (value) => setState(() => _index = value),
                itemBuilder: (context, idx) => InteractiveViewer(
                  minScale: 1,
                  maxScale: 3.5,
                  child: Center(
                    child: FeastaImage.network(
                      imageUrl: widget.imageUrls[idx],
                      description:
                          '${widget.title} theme reference ${idx + 1} of ${widget.imageUrls.length}',
                      fallbackLabel: 'Theme image unavailable',
                      fit: BoxFit.contain,
                      borderRadius: 0,
                    ),
                  ),
                ),
              ),
            ),
            if (widget.description.isNotEmpty)
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.md,
                  AppSpacing.xs,
                  AppSpacing.md,
                  AppSpacing.md,
                ),
                child: Text(
                  widget.description,
                  textAlign: TextAlign.center,
                  style: AppTypography.bodySmall.copyWith(
                    color: Colors.white70,
                    height: 1.45,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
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
    this.compact = false,
    this.icon,
    super.key,
  });
  final String title;
  final String? subtitle;
  final bool selected;
  final VoidCallback onTap;
  final bool compact;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    if (compact) {
      return Semantics(
        selected: selected,
        button: true,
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
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  if (icon != null) ...[
                    Container(
                      width: 36,
                      height: 36,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: selected
                            ? AppColors.surface
                            : AppColors.primarySubtle,
                        borderRadius: BorderRadius.circular(AppRadius.small),
                      ),
                      child: Icon(
                        icon,
                        size: 18,
                        color: AppColors.primaryStrong,
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                  ],
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          title,
                          style: AppTypography.cardTitle.copyWith(
                            fontSize: 15,
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (subtitle != null && subtitle!.isNotEmpty) ...[
                          const SizedBox(height: 2),
                          Text(
                            subtitle!,
                            style: AppTypography.caption.copyWith(
                              fontSize: 12.5,
                              color: AppColors.secondaryTextAccessible,
                              height: 1.35,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  const SizedBox(width: AppSpacing.sm),
                  ThemeSelectionIndicator(selected: selected),
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Padding(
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
}

class CollapsibleThemeOptionsSection extends StatefulWidget {
  const CollapsibleThemeOptionsSection({
    required this.package,
    this.readOnly = false,
    this.initiallyExpanded = false,
    this.expanded,
    this.onExpandedChanged,
    this.selectedThemeId,
    this.themeChoice,
    this.onThemeSelected,
    this.onThemeChoiceChanged,
    this.customThemeController,
    this.onCustomThemeChanged,
    this.customThemeInputDecoration,
    super.key,
  });

  final PackageModel package;
  final bool readOnly;
  final bool initiallyExpanded;
  final bool? expanded;
  final ValueChanged<bool>? onExpandedChanged;
  final String? selectedThemeId;
  final String? themeChoice;
  final ValueChanged<String>? onThemeSelected;
  final ValueChanged<String?>? onThemeChoiceChanged;
  final TextEditingController? customThemeController;
  final ValueChanged<String>? onCustomThemeChanged;
  final InputDecoration? customThemeInputDecoration;

  @override
  State<CollapsibleThemeOptionsSection> createState() =>
      _CollapsibleThemeOptionsSectionState();
}

class _CollapsibleThemeOptionsSectionState
    extends State<CollapsibleThemeOptionsSection> {
  late bool _localExpanded;
  bool _storageInitialized = false;

  Object get _storageIdentifier =>
      'collapsible-theme-options:${widget.package.id}:${widget.readOnly}';

  bool get _expanded => widget.expanded ?? _localExpanded;

  @override
  void initState() {
    super.initState();
    _localExpanded = widget.expanded ?? widget.initiallyExpanded;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_storageInitialized && widget.expanded == null) {
      _storageInitialized = true;
      final stored = PageStorage.maybeOf(
        context,
      )?.readState(context, identifier: _storageIdentifier);
      if (stored is bool) {
        _localExpanded = stored;
      }
    }
  }

  void _toggle() {
    final next = !_expanded;
    if (widget.expanded == null) {
      setState(() => _localExpanded = next);
      PageStorage.maybeOf(
        context,
      )?.writeState(context, next, identifier: _storageIdentifier);
    }
    widget.onExpandedChanged?.call(next);
  }

  Map<String, dynamic>? _findSelectedTheme(List<Map<String, dynamic>> themes) {
    final id = widget.selectedThemeId;
    if (id == null) return null;
    for (final theme in themes) {
      if (theme['id'] == id) return theme;
    }
    return null;
  }

  @override
  Widget build(BuildContext context) {
    final themes = preparationThemes(widget.package);
    final selectedTheme = widget.readOnly ? null : _findSelectedTheme(themes);
    final disableAnimations = MediaQuery.disableAnimationsOf(context);
    final animDuration = disableAnimations
        ? Duration.zero
        : const Duration(milliseconds: 220);

    final String pillLabel;
    final bool pillEmphasized;
    final IconData? pillIcon;
    if (widget.readOnly) {
      pillLabel = '${themes.length} ${themes.length == 1 ? 'style' : 'styles'}';
      pillEmphasized = true;
      pillIcon = null;
    } else if (selectedTheme != null) {
      pillLabel = 'Selected';
      pillEmphasized = true;
      pillIcon = Icons.check_rounded;
    } else if (widget.themeChoice == 'none') {
      pillLabel = 'No theme';
      pillEmphasized = false;
      pillIcon = null;
    } else if (widget.themeChoice == 'custom') {
      pillLabel = 'Custom';
      pillEmphasized = true;
      pillIcon = Icons.auto_awesome_outlined;
    } else {
      pillLabel = 'Optional';
      pillEmphasized = false;
      pillIcon = null;
    }

    return FeastaCard(
      showBorder: true,
      padding: EdgeInsets.zero,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Semantics(
            button: true,
            expanded: _expanded,
            label:
                'Theme Options, $pillLabel. ${_expanded ? 'Tap to collapse' : 'Tap to expand'}',
            child: Material(
              color: Colors.transparent,
              child: InkWell(
                key: const ValueKey('theme-options-header'),
                onTap: _toggle,
                borderRadius: BorderRadius.vertical(
                  top: const Radius.circular(AppRadius.card),
                  bottom: _expanded
                      ? Radius.zero
                      : const Radius.circular(AppRadius.card),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(AppSpacing.md),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            width: 36,
                            height: 36,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: AppColors.primarySubtle,
                              borderRadius: BorderRadius.circular(
                                AppRadius.small,
                              ),
                            ),
                            child: const Icon(
                              Icons.palette_outlined,
                              color: AppColors.primaryStrong,
                              size: 19,
                            ),
                          ),
                          const SizedBox(width: AppSpacing.sm),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Wrap(
                                  spacing: AppSpacing.xs,
                                  runSpacing: 4,
                                  crossAxisAlignment: WrapCrossAlignment.center,
                                  children: [
                                    Text(
                                      'Theme Options',
                                      style: AppTypography.cardTitle.copyWith(
                                        fontSize: 17,
                                        height: 1.25,
                                        color: AppColors.mainText,
                                        fontWeight: FontWeight.w800,
                                        letterSpacing: -0.2,
                                      ),
                                    ),
                                    _ThemeStatusPill(
                                      label: pillLabel,
                                      emphasized: pillEmphasized,
                                      icon: pillIcon,
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 3),
                                _buildSubtitle(
                                  themes: themes,
                                  selectedTheme: selectedTheme,
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: AppSpacing.xs),
                          Container(
                            width: 30,
                            height: 30,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: _expanded
                                  ? AppColors.primarySubtle
                                  : AppColors.background,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: _expanded
                                    ? AppColors.primary.withValues(alpha: 0.22)
                                    : AppColors.border,
                              ),
                            ),
                            child: AnimatedRotation(
                              turns: _expanded ? 0.5 : 0.0,
                              duration: animDuration,
                              curve: Curves.easeOutCubic,
                              child: Icon(
                                Icons.keyboard_arrow_down_rounded,
                                size: 20,
                                color: _expanded
                                    ? AppColors.primaryStrong
                                    : AppColors.mainText,
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (widget.readOnly && !_expanded && themes.isNotEmpty) ...[
                        const SizedBox(height: AppSpacing.sm),
                        _CollapsedThemePreviewStrip(themes: themes),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
          Builder(
            builder: (context) {
              final expandedBody = _expanded
                  ? Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Divider(
                          height: 1,
                          color: AppColors.border.withValues(alpha: 0.75),
                        ),
                        Padding(
                          padding: const EdgeInsets.all(AppSpacing.md),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              if (themes.isNotEmpty) ...[
                                PackageThemeCards(
                                  package: widget.package,
                                  selected: widget.readOnly
                                      ? null
                                      : widget.selectedThemeId,
                                  onSelected: widget.readOnly
                                      ? null
                                      : widget.onThemeSelected,
                                  compact: true,
                                ),
                              ],
                              if (!widget.readOnly) ...[
                                if (themes.isNotEmpty) ...[
                                  const SizedBox(height: AppSpacing.md),
                                  Divider(
                                    height: 1,
                                    color: AppColors.border.withValues(
                                      alpha: 0.75,
                                    ),
                                  ),
                                  const SizedBox(height: AppSpacing.sm),
                                  Text(
                                    'Other options',
                                    style: AppTypography.caption.copyWith(
                                      color: AppColors.secondaryTextAccessible,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  const SizedBox(height: AppSpacing.xs),
                                ],
                                ThemeChoiceCard(
                                  compact: true,
                                  icon: Icons.do_not_disturb_alt_outlined,
                                  selected: widget.themeChoice == 'none',
                                  title: 'No theme needed',
                                  subtitle:
                                      'Keep the provider\'s standard published setup.',
                                  onTap: () => widget.onThemeChoiceChanged
                                      ?.call('none'),
                                ),
                                const SizedBox(height: AppSpacing.sm),
                                ThemeChoiceCard(
                                  compact: true,
                                  icon: Icons.auto_awesome_outlined,
                                  selected: widget.themeChoice == 'custom',
                                  title: 'Request a custom theme',
                                  subtitle:
                                      'Provider confirmation required. Price is not yet confirmed.',
                                  onTap: () => widget.onThemeChoiceChanged
                                      ?.call('custom'),
                                ),
                                if (widget.themeChoice == 'custom' &&
                                    widget.customThemeController != null) ...[
                                  const SizedBox(height: AppSpacing.sm),
                                  Container(
                                    padding: const EdgeInsets.all(14),
                                    decoration: BoxDecoration(
                                      color: AppColors.background,
                                      borderRadius: BorderRadius.circular(
                                        AppRadius.medium,
                                      ),
                                      border: Border.all(
                                        color: AppColors.primary.withValues(
                                          alpha: 0.25,
                                        ),
                                      ),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          'Describe your requested theme',
                                          style: AppTypography.label.copyWith(
                                            color: AppColors.mainText,
                                            fontWeight: FontWeight.w700,
                                          ),
                                        ),
                                        const SizedBox(height: AppSpacing.xs),
                                        TextField(
                                          controller:
                                              widget.customThemeController,
                                          maxLines: 3,
                                          decoration:
                                              widget
                                                  .customThemeInputDecoration ??
                                              const InputDecoration(
                                                hintText:
                                                    'E.g., Rustic outdoor, fairytale, modern glam...',
                                              ),
                                          onChanged:
                                              widget.onCustomThemeChanged,
                                        ),
                                        const SizedBox(height: AppSpacing.xs),
                                        SizedBox(
                                          width: double.infinity,
                                          child: Wrap(
                                            alignment:
                                                WrapAlignment.spaceBetween,
                                            crossAxisAlignment:
                                                WrapCrossAlignment.center,
                                            spacing: AppSpacing.xs,
                                            children: [
                                              Text(
                                                'Sent as a note with your request.',
                                                style: AppTypography.caption
                                                    .copyWith(
                                                      color: AppColors
                                                          .secondaryTextAccessible,
                                                    ),
                                              ),
                                              TextButton(
                                                onPressed: () => widget
                                                    .onThemeChoiceChanged
                                                    ?.call(null),
                                                child: const Text(
                                                  'Cancel request',
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ],
                          ),
                        ),
                      ],
                    )
                  : const SizedBox.shrink();

              if (disableAnimations) {
                return expandedBody;
              }
              return AnimatedSize(
                duration: animDuration,
                curve: Curves.easeOutCubic,
                alignment: Alignment.topCenter,
                child: expandedBody,
              );
            },
          ),
        ],
      ),
    );
  }

  Widget _buildSubtitle({
    required List<Map<String, dynamic>> themes,
    required Map<String, dynamic>? selectedTheme,
  }) {
    final baseStyle = AppTypography.caption.copyWith(
      color: AppColors.secondaryTextAccessible,
      height: 1.35,
    );

    if (widget.readOnly) {
      return Text(
        _expanded
            ? 'Visual styles apply to Buffet Setup and Full-Service Catering at no extra charge.'
            : 'Explore available visual styles included with setup.',
        style: baseStyle,
      );
    }

    if (selectedTheme != null) {
      final name = selectedTheme['name'] as String;
      final thumb = themeReferenceImage(selectedTheme);
      return Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          if (!_expanded && thumb != null) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(5),
              child: FeastaImage.network(
                imageUrl: thumb,
                description: '$name thumbnail',
                compactFallback: true,
                width: 20,
                height: 20,
              ),
            ),
            const SizedBox(width: 6),
          ],
          Expanded(
            child: Text(
              _expanded ? '$name · No extra charge' : '$name · Tap to change',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: baseStyle.copyWith(
                color: AppColors.primaryStrong,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      );
    }

    if (widget.themeChoice == 'none') {
      return Text(
        _expanded ? 'No theme needed' : 'No theme needed · Tap to change',
        style: baseStyle.copyWith(
          color: AppColors.mainText,
          fontWeight: FontWeight.w600,
        ),
      );
    }

    if (widget.themeChoice == 'custom') {
      final controller = widget.customThemeController;
      if (controller == null) {
        return Text(
          'Custom theme requested',
          style: baseStyle.copyWith(
            color: AppColors.primaryStrong,
            fontWeight: FontWeight.w700,
          ),
        );
      }
      return ValueListenableBuilder<TextEditingValue>(
        valueListenable: controller,
        builder: (context, value, _) {
          final text = value.text.trim();
          return Text(
            text.isEmpty
                ? 'Custom theme requested · Add details'
                : 'Custom: $text',
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: baseStyle.copyWith(
              color: AppColors.primaryStrong,
              fontWeight: FontWeight.w700,
            ),
          );
        },
      );
    }

    if (themes.isNotEmpty) {
      return Text(
        _expanded
            ? 'Choose a published visual style (no extra charge) or request a custom look.'
            : '${themes.length} published ${themes.length == 1 ? 'style' : 'styles'} · No extra charge',
        style: baseStyle,
      );
    }

    return Text(
      _expanded
          ? 'No published visual styles. Skip or request a custom look.'
          : 'Skip or request a custom look',
      style: baseStyle,
    );
  }
}

class _ThemeStatusPill extends StatelessWidget {
  const _ThemeStatusPill({
    required this.label,
    required this.emphasized,
    this.icon,
  });

  final String label;
  final bool emphasized;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: emphasized ? AppColors.primarySubtle : AppColors.background,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(
          color: emphasized
              ? AppColors.primary.withValues(alpha: 0.22)
              : AppColors.border,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 12, color: AppColors.primaryStrong),
            const SizedBox(width: 4),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.caption.copyWith(
                fontSize: 11.5,
                color: emphasized
                    ? AppColors.primaryStrong
                    : AppColors.secondaryTextAccessible,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CollapsedThemePreviewStrip extends StatelessWidget {
  const _CollapsedThemePreviewStrip({required this.themes});

  final List<Map<String, dynamic>> themes;

  @override
  Widget build(BuildContext context) {
    final visible = themes.take(3).toList();
    final remaining = themes.length - visible.length;
    return Wrap(
      spacing: AppSpacing.xs,
      runSpacing: AppSpacing.xs,
      children: [
        for (final theme in visible)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: BorderRadius.circular(AppRadius.small),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                if (themeReferenceImage(theme) != null) ...[
                  ClipRRect(
                    borderRadius: BorderRadius.circular(4),
                    child: FeastaImage.network(
                      imageUrl: themeReferenceImage(theme),
                      description: '${theme['name']} preview',
                      compactFallback: true,
                      width: 18,
                      height: 18,
                    ),
                  ),
                  const SizedBox(width: 6),
                ] else ...[
                  Container(
                    width: 6,
                    height: 6,
                    decoration: BoxDecoration(
                      color: AppColors.primary.withValues(alpha: 0.55),
                      shape: BoxShape.circle,
                    ),
                  ),
                  const SizedBox(width: 6),
                ],
                Flexible(
                  child: Text(
                    theme['name'] as String,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.caption.copyWith(
                      fontSize: 12,
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
        if (remaining > 0)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
            decoration: BoxDecoration(
              color: AppColors.primarySubtle,
              borderRadius: BorderRadius.circular(AppRadius.small),
              border: Border.all(
                color: AppColors.primary.withValues(alpha: 0.2),
              ),
            ),
            child: Text(
              '+$remaining more',
              style: AppTypography.caption.copyWith(
                fontSize: 12,
                color: AppColors.primaryStrong,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
      ],
    );
  }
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
