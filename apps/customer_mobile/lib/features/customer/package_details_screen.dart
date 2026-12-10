import 'dart:async';
import '../../core/security/customer_session_coordinator.dart';
import 'customization_session.dart';
import 'widgets/package_option_cards.dart';
import 'widgets/provider_brand_visual.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../../core/helpers/auth_guard.dart';
import '../../core/helpers/verification_guard.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_shadows.dart';
import '../../core/theme/app_sizes.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/feasta_models.dart';
import '../../shared/widgets/loading_skeleton.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'event_customization_screen.dart';
import 'best_fit_controller.dart';
import '../../core/helpers/booking_preparation.dart';

class PackageDetailsScreen extends StatefulWidget {
  const PackageDetailsScreen({
    required this.provider,
    required this.eventPackage,
    this.repository,
    this.sessions,
    this.bookingEligibilityCheck,
    this.bestFitEvent,
    this.onReturnToBestFit,
    this.openCustomizationOnLoad = false,
    this.initialServiceTier,
    super.key,
  });

  final BestFitEvent? bestFitEvent;
  final VoidCallback? onReturnToBestFit;
  final bool openCustomizationOnLoad;
  final String? initialServiceTier;
  final FeastaRepository? repository;
  final CustomerSessionCoordinator? sessions;

  // Production uses the real verification guard by default.
  // A controlled widget test may supply an explicit verifier.
  final Future<bool> Function(BuildContext context)? bookingEligibilityCheck;
  final ProviderModel provider;
  final PackageModel eventPackage;

  @override
  State<PackageDetailsScreen> createState() => _PackageDetailsScreenState();
}

class _PackageDetailsScreenState extends State<PackageDetailsScreen> {
  late final FeastaRepository _repository;
  late PackageModel _currentPackage;
  String? _selectedServiceTier;
  bool _checkingPackage = false;
  bool _checkingPhoneForBooking = false;
  String? _selectionError;

  @override
  void initState() {
    super.initState();
    _repository = widget.repository ?? FeastaRepository();
    _currentPackage = widget.eventPackage;
    if (preparationServices(
      _currentPackage,
    ).containsKey(widget.initialServiceTier)) {
      _selectedServiceTier = widget.initialServiceTier;
    }
    if (widget.openCustomizationOnLoad) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted && (ModalRoute.of(context)?.isCurrent ?? false)) {
          _customizeEvent();
        }
      });
    }
  }

  bool _isUpdatingFavorite = false;

  ProviderModel get provider => widget.provider;

  PackageModel get eventPackage => _currentPackage;

  Future<void> _toggleFavorite(bool isFavorite) async {
    if (_isUpdatingFavorite) {
      return;
    }

    if (isGuestUser) {
      await requireLogin(
        context,
        message:
            'Please log in or create an account to add this provider to favorites.',
      );

      return;
    }

    setState(() {
      _isUpdatingFavorite = true;
    });

    try {
      if (isFavorite) {
        await _repository.removeFromFavorites(provider.id);
      } else {
        await _repository.addToFavorites(provider: provider);
      }

      if (!mounted) {
        return;
      }

      FeastaSnackbars.show(
        context,
        message: isFavorite ? 'Removed from favorites.' : 'Added to favorites.',
        tone: FeastaSnackbarTone.success,
      );
    } catch (error) {
      if (!mounted) {
        return;
      }

      FeastaSnackbars.show(
        context,
        message: error.toString().replaceFirst('Exception: ', ''),
        tone: FeastaSnackbarTone.error,
      );
    } finally {
      if (mounted) {
        setState(() {
          _isUpdatingFavorite = false;
        });
      }
    }
  }

  Future<void> _customizeEvent() async {
    if (_checkingPackage || _checkingPhoneForBooking) return;
    if (isGuestUser) {
      await requireLogin(
        context,
        message:
            'Please log in or create an account to customize your event and continue booking.',
      );

      return;
    }

    if (!mounted) {
      return;
    }

    // Match Web: verification is required before creating a booking draft.
    setState(() => _checkingPhoneForBooking = true);

    bool verifiedForBooking = false;
    try {
      final verify =
          widget.bookingEligibilityCheck ?? requireVerifiedPhoneForBooking;
      verifiedForBooking = await verify(context);
    } catch (_) {
      if (mounted) {
        FeastaSnackbars.show(
          context,
          message: 'Could not verify your booking eligibility. Please retry.',
          tone: FeastaSnackbarTone.error,
        );
      }
    } finally {
      if (mounted) {
        setState(() => _checkingPhoneForBooking = false);
      }
    }

    if (!mounted ||
        !verifiedForBooking ||
        !(ModalRoute.of(context)?.isCurrent ?? false)) {
      return;
    }

    final sessions = widget.sessions ?? CustomerSessionCoordinator.shared;
    final captured = sessions.readSnapshot();
    if (captured.customerUid == null) {
      FeastaSnackbars.show(
        context,
        message: 'Please sign in again to customize your event.',
        tone: FeastaSnackbarTone.error,
      );
      return;
    }
    final binding = CustomizationSession(
      uid: captured.customerUid!,
      generation: captured.generation,
      changes: sessions,
      isCurrent: () => sessions.isCurrent(captured),
    );
    final origin = ModalRoute.of(context);
    setState(() {
      _checkingPackage = true;
      _selectionError = null;
    });
    try {
      final fresh = await _repository.getEligiblePackageForPreparation(
        provider.id,
        eventPackage.id,
      );
      if (!mounted || !binding.authorized || !(origin?.isCurrent ?? false)) {
        return;
      }
      if (fresh == null || !eligiblePreparationPackage(fresh, provider.id)) {
        setState(
          () => _selectionError =
              'This package is no longer available. Please choose another published package.',
        );
        FeastaSnackbars.show(
          context,
          message: _selectionError!,
          tone: FeastaSnackbarTone.error,
        );
        return;
      }
      setState(() => _currentPackage = fresh);
      late final EventCustomizationRoute route;
      route = EventCustomizationRoute(
        origin: origin,
        builder: (_) => EventCustomizationScreen(
          provider: provider,
          eventPackage: fresh,
          repository: _repository,
          session: binding,
          initialServiceTier: _selectedServiceTier,
          bestFitEvent: widget.bestFitEvent,
          onReturnToBestFit: widget.onReturnToBestFit,
          onServiceChanged: (tier) {
            if (mounted && binding.authorized && route.isActive) {
              setState(() => _selectedServiceTier = tier);
            }
          },
        ),
      );
      unawaited(Navigator.push<void>(context, route));
      await route.completed;
    } catch (_) {
      if (mounted && binding.authorized) {
        setState(
          () => _selectionError =
              'We could not verify this package. It may be unavailable. Please retry or choose another package.',
        );
        FeastaSnackbars.show(
          context,
          message: _selectionError!,
          tone: FeastaSnackbarTone.error,
        );
      }
    } finally {
      binding.dispose();
      if (mounted) setState(() => _checkingPackage = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (widget.openCustomizationOnLoad) {
      final checking = _checkingPackage || _checkingPhoneForBooking;
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(title: const Text('Event details')),
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(AppSpacing.screen),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (checking)
                    const CircularProgressIndicator(
                      semanticsLabel: 'Preparing event details',
                    )
                  else ...[
                    if (_selectionError != null)
                      Text(_selectionError!, textAlign: TextAlign.center),
                    TextButton(
                      onPressed: _customizeEvent,
                      child: const Text('Try again'),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        bottom: false,
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverToBoxAdapter(
              child: _PackageHero(
                fromBestFit: widget.onReturnToBestFit != null,
                provider: provider,
                eventPackage: eventPackage,
                repository: _repository,
                isUpdatingFavorite: _isUpdatingFavorite,
                onToggleFavorite: _toggleFavorite,
              ),
            ),
            SliverToBoxAdapter(
              child: _PackageOverviewCard(
                provider: provider,
                eventPackage: eventPackage,
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.screen,
                AppSpacing.xs,
                AppSpacing.screen,
                AppSpacing.xl,
              ),
              sliver: SliverList.list(
                children: [
                  if (_selectionError != null) ...[
                    Text(
                      _selectionError!,
                      style: const TextStyle(color: AppColors.error),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (!eligiblePreparationPackage(eventPackage, provider.id))
                    const Text('This package is unavailable for selection.'),
                  if (preparationServices(eventPackage).isNotEmpty)
                    _PackageSectionCard(
                      title: 'Available service options',
                      icon: Icons.room_service_outlined,
                      child: ServiceOptionCards(
                        package: eventPackage,
                        readOnly: true,
                        compact: true,
                      ),
                    ),
                  const SizedBox(height: AppSpacing.md),
                  if (preparationThemes(eventPackage).isNotEmpty) ...[
                    _PackageSectionCard(
                      title: 'Theme Options',
                      icon: Icons.palette_outlined,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Explore the available visual styles.'),
                          const SizedBox(height: 12),
                          PackageThemeCards(package: eventPackage),
                        ],
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                  ],
                  if (eventPackage.description.trim().isNotEmpty) ...[
                    _PackageSectionCard(
                      title: 'About this package',
                      icon: Icons.description_outlined,
                      child: Text(
                        eventPackage.description.trim(),
                        style: AppTypography.body.copyWith(
                          color: AppColors.secondaryTextAccessible,
                          height: 1.4,
                        ),
                      ),
                    ),
                    const SizedBox(height: AppSpacing.md),
                  ],
                  InclusionSection(
                    icon: Icons.restaurant_rounded,
                    title: 'Food Inclusions',
                    items: eventPackage.foodInclusions,
                  ),
                  if (eventPackage.foodInclusions.isNotEmpty)
                    const SizedBox(height: AppSpacing.md),
                  InclusionSection(
                    icon: Icons.auto_awesome_rounded,
                    title: 'Decoration & Setup',
                    items: eventPackage.decorInclusions,
                  ),
                  if (eventPackage.decorInclusions.isNotEmpty)
                    const SizedBox(height: AppSpacing.md),
                  InclusionSection(
                    icon: Icons.chair_outlined,
                    title: 'Tables & Chairs',
                    items: eventPackage.furnitureInclusions,
                  ),
                  if (eventPackage.furnitureInclusions.isNotEmpty)
                    const SizedBox(height: AppSpacing.md),
                  InclusionSection(
                    icon: Icons.room_service_outlined,
                    title: 'Service Inclusions',
                    items: eventPackage.serviceInclusions,
                  ),
                  const SizedBox(height: AppSpacing.md),
                  for (final group in eventPackage.foodChoiceGroups)
                    Padding(
                      padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                      child: _PackageSectionCard(
                        title: '${group.title}: choose ${group.selectionCount}',
                        icon: Icons.restaurant_menu_rounded,
                        child: Text(group.options.values.join(', ')),
                      ),
                    ),
                  Text(eventPackage.priceUnitLabel),
                  Text(eventPackage.occasionDisplayLabel),
                  _AvailableAddonsSection(
                    providerId: provider.id,
                    repository: _repository,
                  ),
                  const SizedBox(height: AppSpacing.md),
                ],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: _PackageBottomAction(
        price: (eventPackage.activeDiscount != null &&
                eventPackage.activeDiscount!.isCurrentlyActive() &&
                !(eventPackage.pricingModel == 'per_pax' &&
                    eventPackage.activeDiscount!.isFixedAmount))
            ? eventPackage.activeDiscount!.applyToSubtotal(eventPackage.price)
            : eventPackage.price,
        unitLabel: eventPackage.priceUnitLabel,
        onPressed: _checkingPackage || _checkingPhoneForBooking
            ? null
            : _customizeEvent,
      ),
    );
  }
}

class _PackageHero extends StatefulWidget {
  const _PackageHero({
    required this.fromBestFit,
    required this.provider,
    required this.eventPackage,
    required this.repository,
    required this.isUpdatingFavorite,
    required this.onToggleFavorite,
  });

  final bool fromBestFit;
  final ProviderModel provider;
  final PackageModel eventPackage;
  final FeastaRepository repository;

  final bool isUpdatingFavorite;

  final Future<void> Function(bool isFavorite) onToggleFavorite;

  @override
  State<_PackageHero> createState() => _PackageHeroState();
}

class _PackageHeroState extends State<_PackageHero> {
  bool _imageFailed = false;
  @override
  void didUpdateWidget(covariant _PackageHero oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.eventPackage.imageUrl != widget.eventPackage.imageUrl) {
      _imageFailed = false;
    }
  }

  PackageModel get eventPackage => widget.eventPackage;
  ProviderModel get provider => widget.provider;
  FeastaRepository get repository => widget.repository;
  bool get isUpdatingFavorite => widget.isUpdatingFavorite;
  Future<void> Function(bool) get onToggleFavorite => widget.onToggleFavorite;
  @override
  Widget build(BuildContext context) {
    return SizedBox(
      key: const ValueKey('package-details-hero'),
      height: eventPackage.imageUrl?.trim().isNotEmpty == true && !_imageFailed
          ? 220
          : 112,
      child: Stack(
        fit: StackFit.expand,
        children: [
          _PackageHeroImage(
            imageUrl: eventPackage.imageUrl,
            packageName: eventPackage.name,
            onFailure: () {
              if (_imageFailed) return;
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (mounted) setState(() => _imageFailed = true);
              });
            },
          ),
          const DecoratedBox(
            decoration: BoxDecoration(
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.center,
                colors: [Color(0x66000000), Colors.transparent],
              ),
            ),
          ),
          Positioned(
            top: AppSpacing.md,
            left: AppSpacing.screen,
            child: widget.fromBestFit
                ? FilledButton.tonalIcon(
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.arrow_back_rounded),
                    label: const Text('Back to Best Fit'),
                  )
                : _FloatingPackageButton(
                    tooltip: 'Back',
                    icon: Icons.arrow_back_rounded,
                    onPressed: () => Navigator.pop(context),
                  ),
          ),
          Positioned(
            top: AppSpacing.md,
            right: AppSpacing.screen,
            child: isGuestUser
                ? _PackageFavoriteButton(
                    isFavorite: false,
                    isLoading: false,
                    onPressed: () {
                      requireLogin(
                        context,
                        message:
                            'Please log in or create an account to add this provider to favorites.',
                      );
                    },
                  )
                : StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                    stream: repository.myFavorites(),
                    builder: (context, snapshot) {
                      final docs =
                          snapshot.data?.docs ??
                          const <QueryDocumentSnapshot<Map<String, dynamic>>>[];

                      final isFavorite = docs.any(
                        (doc) =>
                            doc.data()['providerId']?.toString() == provider.id,
                      );

                      return _PackageFavoriteButton(
                        isFavorite: isFavorite,
                        isLoading:
                            isUpdatingFavorite ||
                            snapshot.connectionState == ConnectionState.waiting,
                        onPressed: () {
                          onToggleFavorite(isFavorite);
                        },
                      );
                    },
                  ),
          ),
          Positioned(
            left: AppSpacing.screen,
            right: AppSpacing.screen,
            bottom: AppSpacing.lg,
            child: Row(
              children: [
                Expanded(
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.sm,
                      vertical: AppSpacing.xs,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.46),
                      borderRadius: BorderRadius.circular(AppRadius.pill),
                    ),
                    child: Text(
                      provider.businessName,
                      style: AppTypography.label.copyWith(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _PackageHeroImage extends StatelessWidget {
  const _PackageHeroImage({
    required this.imageUrl,
    required this.packageName,
    required this.onFailure,
  });

  final VoidCallback onFailure;

  final String? imageUrl;
  final String packageName;

  @override
  Widget build(BuildContext context) {
    final url = imageUrl?.trim();

    if (url == null || url.isEmpty) {
      return Container(
        color: AppColors.surfaceMuted,
        alignment: Alignment.center,
        child: const Icon(
          Icons.image_outlined,
          size: 36,
          color: AppColors.secondaryTextAccessible,
        ),
      );
    }

    return Image.network(
      url,
      fit: BoxFit.cover,
      semanticLabel: '$packageName package image',
      loadingBuilder: (context, child, progress) {
        if (progress == null) {
          return child;
        }

        return Container(
          color: AppColors.surfaceMuted,
          alignment: Alignment.center,
          child: const CircularProgressIndicator(
            strokeWidth: 2.5,
            color: AppColors.primary,
          ),
        );
      },
      errorBuilder: (context, error, stackTrace) {
        onFailure();
        return Container(
          color: AppColors.surfaceMuted,
          alignment: Alignment.center,
          child: const Icon(
            Icons.broken_image_outlined,
            size: 36,
            color: AppColors.secondaryTextAccessible,
          ),
        );
      },
    );
  }
}

class _FloatingPackageButton extends StatelessWidget {
  const _FloatingPackageButton({
    required this.tooltip,
    required this.icon,
    required this.onPressed,
  });

  final String tooltip;
  final IconData icon;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface.withValues(alpha: 0.96),
      shape: const CircleBorder(),
      elevation: 3,
      child: IconButton(
        tooltip: tooltip,
        onPressed: onPressed,
        icon: Icon(icon, color: AppColors.mainText),
      ),
    );
  }
}

class _PackageFavoriteButton extends StatelessWidget {
  const _PackageFavoriteButton({
    required this.isFavorite,
    required this.isLoading,
    required this.onPressed,
  });

  final bool isFavorite;
  final bool isLoading;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: isFavorite
          ? 'Remove provider from favorites'
          : 'Add provider to favorites',
      child: Material(
        color: AppColors.surface.withValues(alpha: 0.96),
        shape: const CircleBorder(),
        elevation: 3,
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: isLoading ? null : onPressed,
          child: SizedBox(
            width: 48,
            height: 48,
            child: Center(
              child: isLoading
                  ? const SizedBox(
                      width: 19,
                      height: 19,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: AppColors.primary,
                      ),
                    )
                  : Icon(
                      isFavorite
                          ? Icons.favorite_rounded
                          : Icons.favorite_border_rounded,
                      color: isFavorite
                          ? AppColors.primary
                          : AppColors.mainText,
                      size: 24,
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

class _PackageOverviewCard extends StatelessWidget {
  const _PackageOverviewCard({
    required this.provider,
    required this.eventPackage,
  });

  final ProviderModel provider;
  final PackageModel eventPackage;

  @override
  Widget build(BuildContext context) {
    return Transform.translate(
      offset: const Offset(0, -12),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
        child: FeastaCard(
          padding: const EdgeInsets.all(AppSpacing.md),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Text(
                      eventPackage.name,
                      style: AppTypography.pageTitle.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                  ),
                  if (provider.isApproved) ...[
                    const SizedBox(width: AppSpacing.xs),
                    const Tooltip(
                      message: 'Verified provider',
                      child: Icon(
                        Icons.verified_rounded,
                        color: AppColors.success,
                        size: 24,
                      ),
                    ),
                  ],
                ],
              ),
              const SizedBox(height: AppSpacing.xs),
              Row(
                children: [
                  const Icon(
                    Icons.storefront_outlined,
                    size: AppSizes.iconMedium,
                    color: AppColors.secondaryTextAccessible,
                  ),
                  const SizedBox(width: AppSpacing.xs),
                  Expanded(
                    child: Text(
                      provider.businessName,
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
              ),
              if (provider.showPremiumBadge) ...[
                const SizedBox(height: AppSpacing.xs),
                const ProviderPremiumBadge(
                  style: ProviderPremiumBadgeStyle.inline,
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              Wrap(
                spacing: AppSpacing.sm,
                runSpacing: AppSpacing.sm,
                children: [
                  if (eventPackage.pricingModel != null)
                    _PackageInfoPill(
                      icon: Icons.sell_outlined,
                      label: eventPackage.pricingModel == 'per_pax'
                          ? 'Per Pax'
                          : 'Fixed bundle',
                    ),
                  if (eventPackage.guestCapacity > 0 ||
                      (eventPackage.minimumGuests <= 0 &&
                          eventPackage.maximumGuests <= 0))
                    _PackageInfoPill(
                      icon: Icons.people_outline_rounded,
                      label: eventPackage.guestCapacity > 0
                          ? '${eventPackage.guestCapacity} guests'
                          : 'Capacity not published',
                    ),
                  if (eventPackage.minimumGuests > 0)
                    _PackageInfoPill(
                      icon: Icons.people_outline_rounded,
                      label: 'Minimum: ${eventPackage.minimumGuests} guests',
                    ),
                  if (eventPackage.maximumGuests > 0)
                    _PackageInfoPill(
                      icon: Icons.people_outline_rounded,
                      label: 'Maximum: ${eventPackage.maximumGuests} guests',
                    ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Text(
                eventPackage.priceUnitLabel,
                style: AppTypography.caption.copyWith(
                  color: AppColors.secondaryTextAccessible,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: AppSpacing.xxs),
              Builder(
                builder: (context) {
                  final activeDiscount =
                      eventPackage.activeDiscount != null &&
                          eventPackage.activeDiscount!.isCurrentlyActive()
                      ? eventPackage.activeDiscount!
                      : null;
                  final isFixedOnPerPax =
                      activeDiscount != null &&
                      eventPackage.pricingModel == 'per_pax' &&
                      activeDiscount.isFixedAmount;
                  final displayPrice = activeDiscount != null && !isFixedOnPerPax
                      ? activeDiscount.applyToSubtotal(eventPackage.price)
                      : eventPackage.price;
                  final remainingSlots = activeDiscount?.remainingSlots;

                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: AppSpacing.sm,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          FeastaPriceText(
                            amount: displayPrice,
                            decimalDigits: displayPrice % 1 == 0 ? 0 : 2,
                            semanticLabel:
                                "${FeastaPriceFormatter.format(displayPrice, decimalDigits: displayPrice % 1 == 0 ? 0 : 2)} ${eventPackage.priceUnitLabel}",
                            style: AppTypography.pageTitle.copyWith(
                              color: AppColors.primaryStrong,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          if (activeDiscount != null && !isFixedOnPerPax)
                            Text(
                              FeastaPriceFormatter.format(
                                eventPackage.price,
                                decimalDigits: eventPackage.price % 1 == 0 ? 0 : 2,
                              ),
                              style: AppTypography.body.copyWith(
                                color: AppColors.secondaryTextAccessible,
                                decoration: TextDecoration.lineThrough,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                        ],
                      ),
                      if (activeDiscount != null) ...[
                        const SizedBox(height: AppSpacing.sm),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(AppSpacing.sm),
                          decoration: BoxDecoration(
                            color: AppColors.primarySubtle,
                            borderRadius: BorderRadius.circular(AppRadius.medium),
                            border: Border.all(
                              color: AppColors.primary.withValues(alpha: 0.25),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  const Icon(
                                    Icons.local_offer_outlined,
                                    size: 16,
                                    color: AppColors.primaryStrong,
                                  ),
                                  const SizedBox(width: AppSpacing.xs),
                                  Expanded(
                                    child: Text(
                                      '${activeDiscount.badgeLabel(perPaxTotal: isFixedOnPerPax)} · ${activeDiscount.title}',
                                      style: AppTypography.caption.copyWith(
                                        color: AppColors.primaryStrong,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 2),
                              Text(
                                isFixedOnPerPax
                                    ? 'Applied once to your package subtotal when you book.'
                                    : 'Discount applies automatically when you submit your booking.',
                                style: AppTypography.caption.copyWith(
                                  color: AppColors.secondaryTextAccessible,
                                ),
                              ),
                              if (remainingSlots != null) ...[
                                const SizedBox(height: 2),
                                Text(
                                  '$remainingSlots of ${activeDiscount.maxBookings} promo slot${remainingSlots == 1 ? '' : 's'} left',
                                  style: AppTypography.caption.copyWith(
                                    color: AppColors.primaryStrong,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ],
                    ],
                  );
                },
              ),
              const SizedBox(height: AppSpacing.md),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(AppRadius.large),
                ),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Icon(
                      Icons.account_balance_wallet_outlined,
                      color: AppColors.primaryStrong,
                      size: AppSizes.iconMedium,
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Full Payment',
                            style: AppTypography.caption.copyWith(
                              color: AppColors.secondaryTextAccessible,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: AppSpacing.xxs),
                          Text(
                            'You pay the full amount after the provider accepts your request.',
                            style: AppTypography.caption.copyWith(
                              color: AppColors.secondaryTextAccessible,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PackageInfoPill extends StatelessWidget {
  const _PackageInfoPill({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: AppColors.surfaceMuted,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(
            icon,
            size: AppSizes.iconSmall,
            color: AppColors.secondaryTextAccessible,
          ),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              label,
              style: AppTypography.caption.copyWith(
                color: AppColors.mainText,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _PackageSectionCard extends StatelessWidget {
  const _PackageSectionCard({
    required this.title,
    required this.icon,
    required this.child,
  });

  final String title;
  final IconData icon;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 32,
                height: 32,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                ),
                child: Icon(
                  icon,
                  color: AppColors.primaryStrong,
                  size: AppSizes.iconMedium,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Text(
                  title,
                  style: AppTypography.sectionTitle.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: AppSpacing.md),
          child,
        ],
      ),
    );
  }
}

class InclusionSection extends StatelessWidget {
  const InclusionSection({
    required this.icon,
    required this.title,
    required this.items,
    super.key,
  });

  final IconData icon;
  final String title;
  final List<String> items;

  @override
  Widget build(BuildContext context) {
    if (items.isEmpty) {
      return const SizedBox.shrink();
    }

    return _PackageSectionCard(
      icon: icon,
      title: title,
      child: Column(
        children: [
          for (var index = 0; index < items.length; index++) ...[
            _InclusionRow(text: items[index]),
            if (index != items.length - 1)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
                child: Divider(height: 1, color: AppColors.border),
              ),
          ],
        ],
      ),
    );
  }
}

class _InclusionRow extends StatelessWidget {
  const _InclusionRow({required this.text});

  final String text;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 20,
          height: 20,
          alignment: Alignment.center,
          decoration: const BoxDecoration(
            color: AppColors.successSubtle,
            shape: BoxShape.circle,
          ),
          child: const Icon(
            Icons.check_rounded,
            color: AppColors.success,
            size: 17,
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 3),
            child: Text(
              text,
              style: AppTypography.body.copyWith(
                color: AppColors.mainText,
                height: 1.4,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _AvailableAddonsSection extends StatelessWidget {
  const _AvailableAddonsSection({
    required this.providerId,
    required this.repository,
  });

  final String providerId;
  final FeastaRepository repository;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<AddonModel>>(
      stream: repository.addonsByProvider(providerId),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const FeastaSkeletonPulse(
            child: Column(
              children: [
                FeastaSkeletonBox(height: 96, radius: AppRadius.large),
                SizedBox(height: AppSpacing.sm),
                FeastaSkeletonBox(height: 96, radius: AppRadius.large),
              ],
            ),
          );
        }

        if (snapshot.hasError) {
          return const _PackageSectionCard(
            icon: Icons.add_circle_outline_rounded,
            title: 'Available Add-ons',
            child: Text(
              'Add-ons could not be loaded right now.',
              style: TextStyle(color: AppColors.secondaryTextAccessible),
            ),
          );
        }

        final addons = snapshot.data ?? const <AddonModel>[];

        if (addons.isEmpty) {
          return const SizedBox.shrink();
        }

        return _PackageSectionCard(
          icon: Icons.add_circle_outline_rounded,
          title: 'Available Add-ons',
          child: Column(
            children: [
              for (var index = 0; index < addons.length; index++) ...[
                _AddonRow(addon: addons[index]),
                if (index != addons.length - 1)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: AppSpacing.xs),
                    child: Divider(height: 1, color: AppColors.border),
                  ),
              ],
            ],
          ),
        );
      },
    );
  }
}

class _AddonRow extends StatelessWidget {
  const _AddonRow({required this.addon});

  final AddonModel addon;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.center,
      children: [
        Container(
          width: 44,
          height: 44,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.medium),
          ),
          child: const Icon(
            Icons.add_rounded,
            color: AppColors.primaryStrong,
            size: AppSizes.iconMedium,
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                addon.name,
                style: AppTypography.label.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: AppSpacing.xxs),
              Text(
                addon.category,
                style: AppTypography.caption.copyWith(
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Column(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            Text(
              '+',
              style: AppTypography.caption.copyWith(
                color: AppColors.primaryStrong,
                fontWeight: FontWeight.w800,
              ),
            ),
            FeastaPriceText(
              amount: addon.price,
              decimalDigits: 0,
              semanticLabel: '${addon.name} add-on price',
              style: AppTypography.label.copyWith(
                color: AppColors.primaryStrong,
                fontWeight: FontWeight.w900,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _PackageBottomAction extends StatelessWidget {
  const _PackageBottomAction({
    required this.price,
    required this.onPressed,
    this.unitLabel = 'Package price',
  });

  final double price;
  final String unitLabel;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.screen,
        AppSpacing.sm,
        AppSpacing.screen,
        AppSpacing.md,
      ),
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: const Border(top: BorderSide(color: AppColors.border)),
        boxShadow: AppShadows.navigation,
      ),
      child: SafeArea(
        top: false,
        child: LayoutBuilder(
          builder: (context, constraints) {
            final stacked =
                constraints.maxWidth < 340 ||
                MediaQuery.textScalerOf(context).scale(14) > 18;
            final priceSummary = Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  unitLabel,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                  ),
                ),
                FeastaPriceText(
                  amount: price,
                  decimalDigits: 0,
                  semanticLabel: unitLabel,
                  style: AppTypography.cardTitle.copyWith(
                    color: AppColors.primaryStrong,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ],
            );
            final button = FeastaPrimaryButton(
              label: onPressed == null
                  ? 'Checking package...'
                  : 'Select Package',
              onPressed: onPressed,
            );
            if (stacked) {
              return Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [priceSummary, const SizedBox(height: 8), button],
              );
            }
            return Row(
              children: [
                Expanded(flex: 4, child: priceSummary),
                const SizedBox(width: 12),
                Expanded(flex: 6, child: button),
              ],
            );
          },
        ),
      ),
    );
  }
}
