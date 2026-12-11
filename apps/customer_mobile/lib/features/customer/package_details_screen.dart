import 'dart:async';
import '../../core/security/customer_session_coordinator.dart';
import 'customization_session.dart';
import 'widgets/package_option_cards.dart';
import 'widgets/package_payment_terms_summary.dart';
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
import '../../shared/models/offering_discount.dart';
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
  bool? _optimisticFavorite;

  ProviderModel get provider => widget.provider;

  PackageModel get eventPackage => _currentPackage;

  void _syncOptimisticFavoriteWithStream(bool streamFavorite) {
    if (_optimisticFavorite != null &&
        !_isUpdatingFavorite &&
        streamFavorite == _optimisticFavorite) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted || _isUpdatingFavorite) return;
        if (_optimisticFavorite == streamFavorite) {
          setState(() {
            _optimisticFavorite = null;
          });
        }
      });
    }
  }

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

    final nextFavorite = !isFavorite;
    setState(() {
      _optimisticFavorite = nextFavorite;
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

      final providerName = provider.businessName.trim();
      final successMessage = nextFavorite
          ? (providerName.isNotEmpty
                ? '$providerName was added to your favorites.'
                : 'Added to favorites.')
          : (providerName.isNotEmpty
                ? '$providerName was removed from your favorites.'
                : 'Removed from favorites.');

      FeastaSnackbars.show(
        context,
        message: successMessage,
        tone: FeastaSnackbarTone.success,
      );
    } catch (_) {
      if (!mounted) {
        return;
      }

      setState(() {
        _optimisticFavorite = null;
      });

      FeastaSnackbars.show(
        context,
        message: 'Your favorites could not be updated. Please try again.',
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

    final pricing = _PackagePricingDisplay.fromPackage(eventPackage);
    final services = preparationServices(eventPackage);
    final themes = preparationThemes(eventPackage);
    final sections = <Widget>[
      if (_selectionError != null)
        _InlineNoticeBanner(
          icon: Icons.error_outline_rounded,
          message: _selectionError!,
          tone: _NoticeBannerTone.error,
        ),
      if (!eligiblePreparationPackage(eventPackage, provider.id))
        const _InlineNoticeBanner(
          icon: Icons.info_outline_rounded,
          message: 'This package is unavailable for selection.',
          tone: _NoticeBannerTone.warning,
        ),
      if (services.isNotEmpty)
        _PackageSectionCard(
          title: 'Available service options',
          subtitle: services.length > 1
              ? 'Compare tiers and choose one when customizing.'
              : 'Included catering service level.',
          icon: Icons.room_service_outlined,
          child: ServiceOptionCards(
            package: eventPackage,
            readOnly: true,
            compact: true,
          ),
        ),
      if (themes.isNotEmpty)
        _PackageSectionCard(
          title: 'Theme Options',
          subtitle: 'Explore the available visual styles.',
          icon: Icons.palette_outlined,
          child: PackageThemeCards(package: eventPackage),
        ),
      if (eventPackage.description.trim().isNotEmpty)
        _PackageSectionCard(
          title: 'About this package',
          icon: Icons.description_outlined,
          child: Text(
            eventPackage.description.trim(),
            style: AppTypography.bodySmall.copyWith(
              fontSize: 14.5,
              color: AppColors.secondaryTextAccessible,
              height: 1.55,
            ),
          ),
        ),
      if (eventPackage.foodInclusions.isNotEmpty)
        InclusionSection(
          icon: Icons.restaurant_rounded,
          title: 'Food Inclusions',
          items: eventPackage.foodInclusions,
        ),
      if (eventPackage.decorInclusions.isNotEmpty)
        InclusionSection(
          icon: Icons.auto_awesome_rounded,
          title: 'Decoration & Setup',
          items: eventPackage.decorInclusions,
        ),
      if (eventPackage.furnitureInclusions.isNotEmpty)
        InclusionSection(
          icon: Icons.chair_outlined,
          title: 'Tables & Chairs',
          items: eventPackage.furnitureInclusions,
        ),
      if (eventPackage.serviceInclusions.isNotEmpty)
        InclusionSection(
          icon: Icons.room_service_outlined,
          title: 'Service Inclusions',
          items: eventPackage.serviceInclusions,
        ),
      for (final group in eventPackage.foodChoiceGroups)
        _PackageSectionCard(
          title: group.title,
          subtitle:
              'Pick ${group.selectionCount} from ${group.options.length} ${group.options.length == 1 ? 'option' : 'options'} when customizing.',
          icon: Icons.restaurant_menu_rounded,
          trailing: _SectionCountPill(
            label: 'Choose ${group.selectionCount}',
            emphasized: true,
          ),
          child: Wrap(
            spacing: AppSpacing.xs,
            runSpacing: AppSpacing.xs,
            children: [
              for (final optionName in group.options.values)
                _MenuChoiceChip(label: optionName),
            ],
          ),
        ),
      _AvailableAddonsSection(
        providerId: provider.id,
        repository: _repository,
      ),
    ];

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
                optimisticFavorite: _optimisticFavorite,
                onStreamFavoriteObserved: _syncOptimisticFavoriteWithStream,
                onToggleFavorite: _toggleFavorite,
              ),
            ),
            SliverToBoxAdapter(
              child: _PackageOverviewCard(
                provider: provider,
                eventPackage: eventPackage,
                pricing: pricing,
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.md,
                AppSpacing.none,
                AppSpacing.md,
                AppSpacing.xl,
              ),
              sliver: SliverList.separated(
                itemCount: sections.length,
                separatorBuilder: (_, _) =>
                    const SizedBox(height: AppSpacing.md),
                itemBuilder: (_, index) => sections[index],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: _PackageBottomAction(
        price: pricing.displayPrice,
        originalPrice: pricing.showStrikethrough ? eventPackage.price : null,
        unitLabel: eventPackage.priceUnitLabel,
        onPressed: _checkingPackage || _checkingPhoneForBooking
            ? null
            : _customizeEvent,
      ),
    );
  }
}

class _PackagePricingDisplay {
  const _PackagePricingDisplay({
    required this.displayPrice,
    required this.activeDiscount,
    required this.isFixedOnPerPax,
  });

  factory _PackagePricingDisplay.fromPackage(PackageModel eventPackage) {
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
    return _PackagePricingDisplay(
      displayPrice: displayPrice,
      activeDiscount: activeDiscount,
      isFixedOnPerPax: isFixedOnPerPax,
    );
  }

  final double displayPrice;
  final OfferingDiscountModel? activeDiscount;
  final bool isFixedOnPerPax;

  bool get showStrikethrough => activeDiscount != null && !isFixedOnPerPax;
}

class _PackageHero extends StatefulWidget {
  const _PackageHero({
    required this.fromBestFit,
    required this.provider,
    required this.eventPackage,
    required this.repository,
    required this.isUpdatingFavorite,
    required this.optimisticFavorite,
    required this.onStreamFavoriteObserved,
    required this.onToggleFavorite,
  });

  final bool fromBestFit;
  final ProviderModel provider;
  final PackageModel eventPackage;
  final FeastaRepository repository;

  final bool isUpdatingFavorite;
  final bool? optimisticFavorite;
  final ValueChanged<bool> onStreamFavoriteObserved;

  final Future<void> Function(bool isFavorite) onToggleFavorite;

  @override
  State<_PackageHero> createState() => _PackageHeroState();
}

class _PackageHeroState extends State<_PackageHero> {
  final Set<String> _failedUrls = <String>{};
  late final PageController _pageController;
  Stream<QuerySnapshot<Map<String, dynamic>>>? _favoritesStream;
  int _currentPage = 0;

  @override
  void initState() {
    super.initState();
    _pageController = PageController();
  }

  Stream<QuerySnapshot<Map<String, dynamic>>> _ensureFavoritesStream() {
    return _favoritesStream ??= repository.myFavorites();
  }

  @override
  void dispose() {
    _pageController.dispose();
    super.dispose();
  }

  @override
  void didUpdateWidget(covariant _PackageHero oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.repository != widget.repository) {
      _favoritesStream = null;
    }
    if (oldWidget.eventPackage.imageUrl != widget.eventPackage.imageUrl ||
        oldWidget.eventPackage.imageUrls.length !=
            widget.eventPackage.imageUrls.length) {
      _failedUrls.clear();
      _currentPage = 0;
    }
  }

  PackageModel get eventPackage => widget.eventPackage;
  ProviderModel get provider => widget.provider;
  FeastaRepository get repository => widget.repository;
  bool get isUpdatingFavorite => widget.isUpdatingFavorite;
  Future<void> Function(bool) get onToggleFavorite => widget.onToggleFavorite;

  List<String> get _galleryUrls {
    final seen = <String>{};
    final result = <String>[];
    for (final raw in eventPackage.imageUrls) {
      final trimmed = raw.trim();
      if (trimmed.isNotEmpty && seen.add(trimmed)) {
        result.add(trimmed);
      }
    }
    final single = eventPackage.imageUrl?.trim() ?? '';
    if (single.isNotEmpty && seen.add(single)) {
      result.add(single);
    }
    return result;
  }

  void _markUrlFailed(String url) {
    if (_failedUrls.contains(url)) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        setState(() => _failedUrls.add(url));
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final urls = _galleryUrls;
    final hasUsableImage =
        urls.isNotEmpty && urls.any((url) => !_failedUrls.contains(url));
    final safePage = urls.isEmpty
        ? 0
        : _currentPage.clamp(0, urls.length - 1);

    return SizedBox(
      key: const ValueKey('package-details-hero'),
      height: hasUsableImage ? 256 : 112,
      child: Stack(
        fit: StackFit.expand,
        children: [
          if (urls.length > 1 && hasUsableImage)
            PageView.builder(
              controller: _pageController,
              itemCount: urls.length,
              onPageChanged: (index) {
                if (mounted) setState(() => _currentPage = index);
              },
              itemBuilder: (context, index) => _PackageHeroImage(
                imageUrl: urls[index],
                packageName: eventPackage.name,
                onFailure: () => _markUrlFailed(urls[index]),
              ),
            )
          else
            _PackageHeroImage(
              imageUrl: urls.isEmpty ? null : urls.first,
              packageName: eventPackage.name,
              onFailure: () {
                if (urls.isNotEmpty) {
                  _markUrlFailed(urls.first);
                }
              },
            ),
          const IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.center,
                  colors: [Color(0x52000000), Colors.transparent],
                ),
              ),
            ),
          ),
          if (hasUsableImage)
            const IgnorePointer(
              child: Align(
                alignment: Alignment.bottomCenter,
                child: SizedBox(
                  height: 72,
                  width: double.infinity,
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.bottomCenter,
                        end: Alignment.topCenter,
                        colors: [Color(0x3D000000), Colors.transparent],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          Positioned(
            top: AppSpacing.sm,
            left: AppSpacing.md,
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
            top: AppSpacing.sm,
            right: AppSpacing.md,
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
                    stream: _ensureFavoritesStream(),
                    builder: (context, snapshot) {
                      final docs =
                          snapshot.data?.docs ??
                          const <QueryDocumentSnapshot<Map<String, dynamic>>>[];

                      final streamFavorite = docs.any(
                        (doc) =>
                            doc.data()['providerId']?.toString() == provider.id,
                      );
                      if (snapshot.hasData) {
                        widget.onStreamFavoriteObserved(streamFavorite);
                      }
                      final isFavorite =
                          widget.optimisticFavorite ?? streamFavorite;
                      final isWaiting =
                          snapshot.connectionState == ConnectionState.waiting;

                      return _PackageFavoriteButton(
                        isFavorite: isFavorite,
                        isLoading: isUpdatingFavorite,
                        onPressed: isWaiting || isUpdatingFavorite
                            ? null
                            : () {
                                onToggleFavorite(isFavorite);
                              },
                      );
                    },
                  ),
          ),
          if (urls.length > 1 && hasUsableImage)
            Positioned(
              left: AppSpacing.md,
              right: AppSpacing.md,
              bottom: 26,
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      for (var i = 0; i < urls.length; i++)
                        Container(
                          width: i == safePage ? 16 : 6,
                          height: 6,
                          margin: const EdgeInsets.only(right: 4),
                          decoration: BoxDecoration(
                            color: i == safePage
                                ? AppColors.surface
                                : AppColors.surface.withValues(alpha: 0.55),
                            borderRadius: BorderRadius.circular(AppRadius.pill),
                          ),
                        ),
                    ],
                  ),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.black.withValues(alpha: 0.55),
                      borderRadius: BorderRadius.circular(AppRadius.pill),
                    ),
                    child: Text(
                      '${safePage + 1} / ${urls.length}',
                      style: AppTypography.caption.copyWith(
                        color: AppColors.surface,
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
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
          size: 32,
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
            size: 32,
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
      shape: const CircleBorder(
        side: BorderSide(color: AppColors.border, width: 0.75),
      ),
      elevation: 2,
      shadowColor: const Color(0x26000000),
      child: IconButton(
        tooltip: tooltip,
        onPressed: onPressed,
        icon: Icon(icon, color: AppColors.mainText, size: 22),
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
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: isFavorite
          ? 'Remove provider from favorites'
          : 'Add provider to favorites',
      child: Material(
        color: AppColors.surface.withValues(alpha: 0.96),
        shape: const CircleBorder(
          side: BorderSide(color: AppColors.border, width: 0.75),
        ),
        elevation: 2,
        shadowColor: const Color(0x26000000),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: isLoading ? null : onPressed,
          child: SizedBox(
            width: AppSizes.minimumTouchTarget,
            height: AppSizes.minimumTouchTarget,
            child: Center(
              child: Opacity(
                opacity: isLoading ? 0.65 : 1,
                child: Icon(
                  isFavorite
                      ? Icons.favorite_rounded
                      : Icons.favorite_border_rounded,
                  color: isFavorite ? AppColors.primary : AppColors.mainText,
                  size: 22,
                ),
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
    required this.pricing,
  });

  final ProviderModel provider;
  final PackageModel eventPackage;
  final _PackagePricingDisplay pricing;

  @override
  Widget build(BuildContext context) {
    final occasionLabel = eventPackage.occasionDisplayLabel.trim();
    final activeDiscount = pricing.activeDiscount;
    final remainingSlots = activeDiscount?.remainingSlots;
    final capacitySpecs = <Widget>[
      if (eventPackage.guestCapacity > 0 ||
          (eventPackage.minimumGuests <= 0 && eventPackage.maximumGuests <= 0))
        _QuickSpecItem(
          icon: Icons.people_outline_rounded,
          label: eventPackage.guestCapacity > 0
              ? '${eventPackage.guestCapacity} guests'
              : 'Capacity not published',
        ),
      if (eventPackage.minimumGuests > 0)
        _QuickSpecItem(
          icon: Icons.people_outline_rounded,
          label: 'Minimum: ${eventPackage.minimumGuests} guests',
        ),
      if (eventPackage.maximumGuests > 0)
        _QuickSpecItem(
          icon: Icons.groups_outlined,
          label: 'Maximum: ${eventPackage.maximumGuests} guests',
        ),
    ];

    return Transform.translate(
      offset: const Offset(0, -16),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
        child: FeastaCard(
          showBorder: true,
          padding: const EdgeInsets.all(AppSpacing.card),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (occasionLabel.isNotEmpty) ...[
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primarySubtle,
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.celebration_outlined,
                        size: 14,
                        color: AppColors.primaryStrong,
                      ),
                      const SizedBox(width: 5),
                      Flexible(
                        child: Text(
                          occasionLabel,
                          softWrap: true,
                          style: AppTypography.caption.copyWith(
                            color: AppColors.primaryStrong,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: AppSpacing.xs),
              ],
              Text(
                eventPackage.name,
                style: AppTypography.sectionTitle.copyWith(
                  fontSize: 23,
                  height: 1.22,
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.35,
                ),
              ),
              const SizedBox(height: AppSpacing.xs),
              Wrap(
                spacing: AppSpacing.xs,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Container(
                        width: 24,
                        height: 24,
                        alignment: Alignment.center,
                        decoration: const BoxDecoration(
                          color: AppColors.primarySubtle,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.storefront_rounded,
                          size: 14,
                          color: AppColors.primaryStrong,
                        ),
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          provider.businessName,
                          style: AppTypography.bodySmall.copyWith(
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      if (provider.isApproved) ...[
                        const SizedBox(width: 4),
                        const Tooltip(
                          message: 'Verified provider',
                          child: Icon(
                            Icons.verified_rounded,
                            color: AppColors.success,
                            size: 18,
                          ),
                        ),
                      ],
                    ],
                  ),
                  if (provider.showPremiumBadge)
                    const ProviderPremiumBadge(
                      style: ProviderPremiumBadgeStyle.inline,
                    ),
                ],
              ),
              const SizedBox(height: AppSpacing.md),
              Wrap(
                spacing: AppSpacing.xs,
                runSpacing: AppSpacing.xxs,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  FeastaPriceText(
                    amount: pricing.displayPrice,
                    decimalDigits: pricing.displayPrice % 1 == 0 ? 0 : 2,
                    semanticLabel:
                        "${FeastaPriceFormatter.format(pricing.displayPrice, decimalDigits: pricing.displayPrice % 1 == 0 ? 0 : 2)} ${eventPackage.priceUnitLabel}",
                    style: AppTypography.pageTitle.copyWith(
                      fontSize: 26,
                      height: 1.15,
                      color: AppColors.primaryStrong,
                      fontWeight: FontWeight.w800,
                      letterSpacing: -0.4,
                    ),
                  ),
                  if (pricing.showStrikethrough)
                    Text(
                      FeastaPriceFormatter.format(
                        eventPackage.price,
                        decimalDigits: eventPackage.price % 1 == 0 ? 0 : 2,
                      ),
                      style: AppTypography.bodySmall.copyWith(
                        fontSize: 15,
                        color: AppColors.secondaryTextAccessible,
                        decoration: TextDecoration.lineThrough,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 3,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(AppRadius.xSmall),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Text(
                      eventPackage.priceUnitLabel,
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        fontWeight: FontWeight.w700,
                      ),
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
                      color: AppColors.primary.withValues(alpha: 0.2),
                    ),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 28,
                        height: 28,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(AppRadius.xSmall),
                        ),
                        child: const Icon(
                          Icons.local_offer_rounded,
                          size: 15,
                          color: AppColors.primaryStrong,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${activeDiscount.badgeLabel(perPaxTotal: pricing.isFixedOnPerPax)} · ${activeDiscount.title}',
                              style: AppTypography.caption.copyWith(
                                fontSize: 12.5,
                                color: AppColors.primaryStrong,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              pricing.isFixedOnPerPax
                                  ? 'Applied once to your package subtotal when you book.'
                                  : 'Discount applies automatically when you submit your booking.',
                              style: AppTypography.caption.copyWith(
                                color: AppColors.secondaryTextAccessible,
                                height: 1.35,
                              ),
                            ),
                            if (remainingSlots != null) ...[
                              const SizedBox(height: 3),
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
                  ),
                ),
              ],
              const SizedBox(height: AppSpacing.md),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.sm,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                  border: Border.all(
                    color: AppColors.border.withValues(alpha: 0.8),
                  ),
                ),
                child: Wrap(
                  spacing: AppSpacing.md,
                  runSpacing: AppSpacing.xs,
                  children: capacitySpecs,
                ),
              ),
              Padding(
                padding: const EdgeInsets.symmetric(vertical: AppSpacing.md),
                child: Divider(
                  height: 1,
                  color: AppColors.border.withValues(alpha: 0.8),
                ),
              ),
              PackagePaymentTermsOverview(
                package: eventPackage,
                fullPaymentLabel: 'Full Payment',
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _QuickSpecItem extends StatelessWidget {
  const _QuickSpecItem({required this.icon, required this.label});

  final IconData icon;
  final String label;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: AppSizes.iconSmall, color: AppColors.primary),
        const SizedBox(width: 6),
        Flexible(
          child: Text(
            label,
            softWrap: true,
            style: AppTypography.caption.copyWith(
              fontSize: 13,
              color: AppColors.mainText,
              fontWeight: FontWeight.w600,
            ),
          ),
        ),
      ],
    );
  }
}

enum _NoticeBannerTone { error, warning }

class _InlineNoticeBanner extends StatelessWidget {
  const _InlineNoticeBanner({
    required this.icon,
    required this.message,
    required this.tone,
  });

  final IconData icon;
  final String message;
  final _NoticeBannerTone tone;

  @override
  Widget build(BuildContext context) {
    final isError = tone == _NoticeBannerTone.error;
    final bg = isError ? AppColors.errorSubtle : AppColors.warningSubtle;
    final fg = isError ? AppColors.error : AppColors.warning;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(color: fg.withValues(alpha: 0.28)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(top: 1),
            child: Icon(icon, size: 18, color: fg),
          ),
          const SizedBox(width: AppSpacing.xs),
          Expanded(
            child: Text(
              message,
              style: AppTypography.bodySmall.copyWith(
                fontSize: 13.5,
                color: fg,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _SectionCountPill extends StatelessWidget {
  const _SectionCountPill({required this.label, this.emphasized = false});

  final String label;
  final bool emphasized;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: emphasized ? AppColors.primarySubtle : AppColors.background,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(
          color: emphasized
              ? AppColors.primary.withValues(alpha: 0.22)
              : AppColors.border,
        ),
      ),
      child: Text(
        label,
        style: AppTypography.caption.copyWith(
          fontSize: 11.5,
          color: emphasized
              ? AppColors.primaryStrong
              : AppColors.secondaryTextAccessible,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

class _MenuChoiceChip extends StatelessWidget {
  const _MenuChoiceChip({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(AppRadius.small),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(
              color: AppColors.primary.withValues(alpha: 0.55),
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 7),
          Flexible(
            child: Text(
              label,
              softWrap: true,
              style: AppTypography.caption.copyWith(
                fontSize: 12.5,
                color: AppColors.mainText,
                fontWeight: FontWeight.w600,
                height: 1.25,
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
    this.subtitle,
    this.trailing,
  });

  final String title;
  final String? subtitle;
  final IconData icon;
  final Widget? trailing;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      showBorder: true,
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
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
                child: Icon(
                  icon,
                  color: AppColors.primaryStrong,
                  size: 18,
                ),
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    SizedBox(
                      width: double.infinity,
                      child: Wrap(
                        alignment: WrapAlignment.spaceBetween,
                        spacing: AppSpacing.xs,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            title,
                            style: AppTypography.cardTitle.copyWith(
                              fontSize: 17,
                              height: 1.25,
                              color: AppColors.mainText,
                              fontWeight: FontWeight.w800,
                              letterSpacing: -0.2,
                            ),
                          ),
                          ?trailing,
                        ],
                      ),
                    ),
                    if (subtitle != null && subtitle!.isNotEmpty) ...[
                      const SizedBox(height: 2),
                      Text(
                        subtitle!,
                        style: AppTypography.caption.copyWith(
                          color: AppColors.secondaryTextAccessible,
                          height: 1.35,
                        ),
                      ),
                    ],
                  ],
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
      trailing: _SectionCountPill(
        label: '${items.length} ${items.length == 1 ? 'item' : 'items'}',
      ),
      child: Column(
        children: [
          for (var index = 0; index < items.length; index++) ...[
            _InclusionRow(text: items[index]),
            if (index != items.length - 1)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Divider(
                  height: 1,
                  color: AppColors.border.withValues(alpha: 0.65),
                ),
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
        Padding(
          padding: const EdgeInsets.only(top: 1),
          child: Container(
            width: 22,
            height: 22,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              color: AppColors.successSubtle,
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.check_rounded,
              color: AppColors.success,
              size: 14,
            ),
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          child: Text(
            text,
            style: AppTypography.bodySmall.copyWith(
              fontSize: 14.5,
              color: AppColors.mainText,
              fontWeight: FontWeight.w500,
              height: 1.4,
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
                FeastaSkeletonBox(height: 88, radius: AppRadius.card),
                SizedBox(height: AppSpacing.sm),
                FeastaSkeletonBox(height: 88, radius: AppRadius.card),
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
          subtitle: 'Optional extras you can include when customizing.',
          trailing: _SectionCountPill(
            label: '${addons.length} ${addons.length == 1 ? 'item' : 'items'}',
          ),
          child: Column(
            children: [
              for (var index = 0; index < addons.length; index++) ...[
                _AddonRow(addon: addons[index]),
                if (index != addons.length - 1)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    child: Divider(
                      height: 1,
                      color: AppColors.border.withValues(alpha: 0.65),
                    ),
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
          width: 40,
          height: 40,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.small),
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
                  fontSize: 14.5,
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w700,
                ),
              ),
              if (addon.category.trim().isNotEmpty) ...[
                const SizedBox(height: 2),
                Text(
                  addon.category,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                  ),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: AppColors.primarySubtle,
            borderRadius: BorderRadius.circular(AppRadius.small),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                '+',
                style: AppTypography.caption.copyWith(
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(width: 2),
              FeastaPriceText(
                amount: addon.price,
                decimalDigits: addon.price % 1 == 0 ? 0 : 2,
                semanticLabel: '${addon.name} add-on price',
                style: AppTypography.label.copyWith(
                  fontSize: 13.5,
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _PackageBottomAction extends StatelessWidget {
  const _PackageBottomAction({
    required this.price,
    required this.onPressed,
    this.originalPrice,
    this.unitLabel = 'Package price',
  });

  final double price;
  final double? originalPrice;
  final String unitLabel;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.md,
        AppSpacing.sm,
        AppSpacing.md,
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
                constraints.maxWidth < 290 ||
                MediaQuery.textScalerOf(context).scale(14) > 20;
            final priceSummary = Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  unitLabel,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 1),
                Wrap(
                  spacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    FeastaPriceText(
                      amount: price,
                      decimalDigits: price % 1 == 0 ? 0 : 2,
                      semanticLabel: unitLabel,
                      style: AppTypography.title.copyWith(
                        fontSize: 20,
                        height: 1.2,
                        color: AppColors.primaryStrong,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    if (originalPrice != null)
                      Text(
                        FeastaPriceFormatter.format(
                          originalPrice!,
                          decimalDigits: originalPrice! % 1 == 0 ? 0 : 2,
                        ),
                        style: AppTypography.caption.copyWith(
                          color: AppColors.secondaryTextAccessible,
                          decoration: TextDecoration.lineThrough,
                        ),
                      ),
                  ],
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
                Expanded(flex: 5, child: priceSummary),
                const SizedBox(width: AppSpacing.sm),
                Expanded(flex: 6, child: button),
              ],
            );
          },
        ),
      ),
    );
  }
}
