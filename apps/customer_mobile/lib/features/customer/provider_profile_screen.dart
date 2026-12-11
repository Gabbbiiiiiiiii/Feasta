import 'public_provider_reviews_sliver.dart';
import 'widgets/provider_brand_visual.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../../core/helpers/auth_guard.dart';
import '../../core/helpers/provider_category_helper.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_sizes.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/feasta_models.dart';
import '../../shared/widgets/loading_skeleton.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'package_details_screen.dart';

class ProviderProfileScreen extends StatefulWidget {
  const ProviderProfileScreen({
    required this.provider,
    this.repository,
    super.key,
  });

  final ProviderModel provider;
  final FeastaRepository? repository;

  @override
  State<ProviderProfileScreen> createState() => _ProviderProfileScreenState();
}

class _ProviderProfileScreenState extends State<ProviderProfileScreen>
    with WidgetsBindingObserver {
  late final FeastaRepository _repository;
  late final Future<Map<String, String>> _serviceCategoryNames;
  Stream<QuerySnapshot<Map<String, dynamic>>>? _favoritesStream;
  bool _isUpdatingFavorite = false;
  bool? _optimisticFavorite;

  List<String> get _tabs => providerProfileTabs(widget.provider);

  Stream<QuerySnapshot<Map<String, dynamic>>> _ensureFavoritesStream() {
    return _favoritesStream ??= _repository.myFavorites();
  }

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

  @override
  void didUpdateWidget(covariant ProviderProfileScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.provider.id != widget.provider.id) {
      _optimisticFavorite = null;
    }
    if (oldWidget.provider.id != widget.provider.id ||
        oldWidget.provider.providerCategory !=
            widget.provider.providerCategory ||
        oldWidget.provider.providerServiceType !=
            widget.provider.providerServiceType) {
      _selectedTab = 0;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);

    _repository = widget.repository ?? FeastaRepository();
    _serviceCategoryNames = _repository.getServiceCategoryNameMap();

    // View counts are server-owned; public browsing must not write providers.
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed || !mounted) return;

    // Rebuild package StreamBuilder with a fresh verified package stream.
    setState(() {});
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  int _selectedTab = 0;

  void _selectTab(int index) {
    if (_selectedTab == index) {
      return;
    }

    setState(() {
      _selectedTab = index;
    });
  }

  Future<void> _toggleFavorite(bool isFavorite) async {
    if (_isUpdatingFavorite) {
      return;
    }

    if (isGuestUser) {
      await requireLogin(
        context,
        message:
            'Please log in or create an account to add providers to favorites.',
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
        await _repository.removeFromFavorites(widget.provider.id);
      } else {
        await _repository.addToFavorites(provider: widget.provider);
      }

      if (!mounted) {
        return;
      }

      final providerName = widget.provider.businessName.trim();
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

  Future<void> _handleChat() async {
    final allowed = await requireLogin(
      context,
      message: 'Please log in or create an account to message this provider.',
    );

    if (!allowed || !mounted) {
      return;
    }

    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        const SnackBar(
          content: Text(
            'You can message this provider after submitting a booking request.',
          ),
        ),
      );
  }

  Future<void> _handleBookNow() async {
    if (isGuestUser) {
      await requireLogin(
        context,
        message:
            'Please log in or create an account before booking. '
            'You can browse packages first.',
      );

      return;
    }

    if (!mounted) {
      return;
    }

    setState(() {
      _selectedTab = 0;
    });

    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        const SnackBar(
          content: Text('Please choose a package below to continue booking.'),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      body: SafeArea(
        bottom: false,
        child: CustomScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          slivers: [
            SliverToBoxAdapter(
              child: Stack(
                key: const ValueKey('profile-header'),
                clipBehavior: Clip.none,
                children: [
                  // Paint the cover first. All overlap stays inside this sliver.
                  _ProviderHero(
                    provider: widget.provider,
                    favoritesStream: isGuestUser
                        ? null
                        : _ensureFavoritesStream(),
                    isUpdatingFavorite: _isUpdatingFavorite,
                    optimisticFavorite: _optimisticFavorite,
                    onStreamFavoriteObserved: _syncOptimisticFavoriteWithStream,
                    onToggleFavorite: _toggleFavorite,
                  ),
                  Padding(
                    padding: const EdgeInsets.only(top: 212, bottom: 16),
                    child: FutureBuilder<Map<String, String>>(
                      future: _serviceCategoryNames,
                      builder: (context, snapshot) => _ProviderIdentitySection(
                        provider: widget.provider,
                        categoryNames:
                            snapshot.data ?? const <String, String>{},
                        onChat: _handleChat,
                        onBook: _handleBookNow,
                      ),
                    ),
                  ),
                ],
              ),
            ),

            SliverToBoxAdapter(
              child: _ProviderTabSelector(
                tabs: _tabs,
                selectedIndex: _selectedTab,
                onSelected: _selectTab,
              ),
            ),

            const SliverToBoxAdapter(child: SizedBox(height: AppSpacing.md)),

            ..._buildSelectedContent(),

            const SliverToBoxAdapter(
              child: SizedBox(height: AppSpacing.massive),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _buildSelectedContent() {
    switch (_tabs[_selectedTab]) {
      case 'Packages':
        return [
          _ProviderPackagesSliver(
            provider: widget.provider,
            repository: _repository,
          ),
        ];

      case 'Menu':
        return [
          SliverToBoxAdapter(
            child: ProviderMenuSection(
              providerId: widget.provider.id,
              repository: _repository,
            ),
          ),
        ];

      case 'Photos':
      case 'Portfolio':
        return [
          SliverToBoxAdapter(
            child: ProviderPhotosSection(
              provider: widget.provider,
              isPortfolio: _tabs[_selectedTab] == 'Portfolio',
            ),
          ),
        ];

      case 'Reviews':
        return [PublicProviderReviewsSliver(providerId: widget.provider.id)];

      default:
        return const [];
    }
  }
}

class _ProviderHero extends StatelessWidget {
  const _ProviderHero({
    required this.provider,
    required this.favoritesStream,
    required this.isUpdatingFavorite,
    required this.optimisticFavorite,
    required this.onStreamFavoriteObserved,
    required this.onToggleFavorite,
  });

  final ProviderModel provider;
  final Stream<QuerySnapshot<Map<String, dynamic>>>? favoritesStream;
  final bool isUpdatingFavorite;
  final bool? optimisticFavorite;
  final ValueChanged<bool> onStreamFavoriteObserved;
  final Future<void> Function(bool isFavorite) onToggleFavorite;

  @override
  Widget build(BuildContext context) {
    final imageUrl = provider.coverImageUrl?.trim();

    return SizedBox(
      key: const ValueKey('profile-cover'),
      height: 260,
      child: Stack(
        fit: StackFit.expand,
        children: [
          _HeroImage(imageUrl: imageUrl, businessName: provider.businessName),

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
            child: _FloatingCircleButton(
              tooltip: 'Back',
              icon: Icons.arrow_back_rounded,
              onPressed: () {
                Navigator.pop(context);
              },
            ),
          ),

          Positioned(
            top: AppSpacing.md,
            right: AppSpacing.screen,
            child: favoritesStream == null
                ? _FloatingFavoriteButton(
                    isFavorite: false,
                    isLoading: false,
                    onPressed: () {
                      onToggleFavorite(false);
                    },
                  )
                : StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
                    stream: favoritesStream,
                    builder: (context, snapshot) {
                      final docs = snapshot.data?.docs ?? [];

                      final streamFavorite = docs.any(
                        (doc) =>
                            doc.data()['providerId']?.toString() == provider.id,
                      );
                      if (snapshot.hasData) {
                        onStreamFavoriteObserved(streamFavorite);
                      }

                      final isFavorite = optimisticFavorite ?? streamFavorite;
                      final isWaiting =
                          snapshot.connectionState == ConnectionState.waiting;

                      return _FloatingFavoriteButton(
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
        ],
      ),
    );
  }
}

class _HeroImage extends StatelessWidget {
  const _HeroImage({required this.imageUrl, required this.businessName});

  final String? imageUrl;
  final String businessName;

  @override
  Widget build(BuildContext context) {
    if (imageUrl == null || imageUrl!.isEmpty) {
      return Container(
        color: AppColors.surfaceMuted,
        alignment: Alignment.center,
        child: const Icon(
          Icons.image_outlined,
          size: 64,
          color: AppColors.secondaryTextAccessible,
        ),
      );
    }

    return Image.network(
      imageUrl!,
      fit: BoxFit.cover,
      semanticLabel: '$businessName cover image',
      loadingBuilder: (context, child, progress) {
        if (progress == null) {
          return child;
        }

        return Semantics(
          label: 'Loading provider cover image',
          child: const FeastaSkeletonBox(height: 280, radius: 0),
        );
      },
      errorBuilder: (context, error, stackTrace) {
        return Container(
          color: AppColors.surfaceMuted,
          alignment: Alignment.center,
          child: const Icon(
            Icons.broken_image_outlined,
            size: 54,
            color: AppColors.secondaryTextAccessible,
          ),
        );
      },
    );
  }
}

class _FloatingCircleButton extends StatelessWidget {
  const _FloatingCircleButton({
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

class _FloatingFavoriteButton extends StatelessWidget {
  const _FloatingFavoriteButton({
    required this.isFavorite,
    required this.onPressed,
    this.isLoading = false,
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
        shape: const CircleBorder(),
        elevation: 3,
        child: IconButton(
          tooltip: isFavorite ? 'Remove from favorites' : 'Add to favorites',
          onPressed: isLoading ? null : onPressed,
          icon: Opacity(
            opacity: isLoading ? 0.65 : 1,
            child: Icon(
              isFavorite
                  ? Icons.favorite_rounded
                  : Icons.favorite_border_rounded,
              color: isFavorite
                  ? AppColors.primary
                  : customerDecorativeIconColor,
            ),
          ),
        ),
      ),
    );
  }
}

class _ProviderIdentitySection extends StatelessWidget {
  const _ProviderIdentitySection({
    required this.provider,
    required this.categoryNames,
    required this.onChat,
    required this.onBook,
  });

  final ProviderModel provider;
  final Map<String, String> categoryNames;
  final VoidCallback onChat;
  final VoidCallback onBook;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
      child: Stack(
        key: const ValueKey('profile-identity-stack'),
        clipBehavior: Clip.none,
        children: [
          // The clipped card is only a background sibling, never an avatar ancestor.
          Positioned.fill(
            top: 24,
            child: FeastaCard(
              key: const ValueKey('profile-card-background'),
              padding: EdgeInsets.zero,
              child: const SizedBox.expand(),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 0, 18, 18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ProviderLogoBadge(
                      key: const ValueKey('profile-avatar'),
                      provider: provider,
                      size: 80,
                      circular: true,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(top: 36),
                        child: Column(
                          key: const ValueKey('profile-name-category'),
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text.rich(
                              TextSpan(
                                children: [
                                  TextSpan(text: provider.businessName),
                                  if (provider.isApproved)
                                    const WidgetSpan(
                                      alignment: PlaceholderAlignment.middle,
                                      child: Padding(
                                        padding: EdgeInsets.only(left: 6),
                                        child: Tooltip(
                                          message: 'Verified provider',
                                          child: Icon(
                                            Icons.verified_rounded,
                                            color: AppColors.success,
                                            size: 22,
                                          ),
                                        ),
                                      ),
                                    ),
                                ],
                              ),
                              style: AppTypography.sectionTitle.copyWith(
                                color: AppColors.mainText,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            if (provider.showPremiumBadge)
                              Wrap(
                                spacing: AppSpacing.xs,
                                runSpacing: AppSpacing.xs,
                                crossAxisAlignment: WrapCrossAlignment.center,
                                children: [
                                  const ProviderPremiumBadge(
                                    style: ProviderPremiumBadgeStyle.inline,
                                  ),
                                  _ProviderCategoryPill(
                                    category: provider.providerCategory,
                                    categoryNames: categoryNames,
                                  ),
                                ],
                              )
                            else
                              _ProviderCategoryPill(
                                category: provider.providerCategory,
                                categoryNames: categoryNames,
                              ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: AppSpacing.lg),

                if (provider.reviewCount > 0)
                  _ProviderMetaItem(
                    icon: Icons.star_rounded,
                    iconColor: AppColors.rating,
                    value:
                        '${provider.ratingAverage.toStringAsFixed(1)} (${provider.reviewCount} reviews)',
                    label: '',
                  )
                else
                  const Text(
                    'No reviews yet',
                    style: TextStyle(color: AppColors.secondaryTextAccessible),
                  ),
                const SizedBox(height: AppSpacing.sm),
                _ProviderMetaItem(
                  icon: Icons.location_on_outlined,
                  value: provider.location,
                  label: '',
                ),

                if (provider.description.trim().isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.lg),
                  Text(
                    provider.description.trim(),
                    style: AppTypography.body.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.55,
                    ),
                  ),
                ],

                const SizedBox(height: AppSpacing.xl),

                LayoutBuilder(
                  builder: (context, constraints) {
                    final book = FeastaPrimaryButton(
                      label: 'Book Now',
                      icon: const Icon(Icons.calendar_month_rounded),
                      onPressed: onBook,
                    );
                    final chat = FeastaSecondaryButton(
                      label: 'Chat',
                      icon: const Icon(Icons.chat_bubble_outline_rounded),
                      onPressed: onChat,
                    );
                    if (constraints.maxWidth < 420 ||
                        MediaQuery.textScalerOf(context).scale(1) > 1.6) {
                      return Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [book, const SizedBox(height: 8), chat],
                      );
                    }
                    return Row(
                      children: [
                        Expanded(flex: 3, child: book),
                        const SizedBox(width: 8),
                        Expanded(flex: 2, child: chat),
                      ],
                    );
                  },
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _ProviderCategoryPill extends StatelessWidget {
  const _ProviderCategoryPill({
    required this.category,
    required this.categoryNames,
  });

  final String category;
  final Map<String, String> categoryNames;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xs,
      ),
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        providerCategoryLabel(category, categoryNames: categoryNames),
        style: AppTypography.caption.copyWith(
          color: AppColors.primaryStrong,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

class _ProviderMetaItem extends StatelessWidget {
  const _ProviderMetaItem({
    required this.icon,
    required this.value,
    required this.label,
    this.iconColor,
  });

  final IconData icon;
  final String value;
  final String label;
  final Color? iconColor;

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          icon,
          size: AppSizes.iconMedium,
          color: iconColor ?? customerDecorativeIconColor,
        ),
        const SizedBox(width: AppSpacing.xs),
        Flexible(
          child: Text(
            value,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.label.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
        if (label.isNotEmpty) const SizedBox(width: 4),
        if (label.isNotEmpty)
          Text(
            label,
            style: AppTypography.caption.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
      ],
    );
  }
}

class _ProviderTabSelector extends StatelessWidget {
  const _ProviderTabSelector({
    required this.tabs,
    required this.selectedIndex,
    required this.onSelected,
  });

  final List<String> tabs;
  final int selectedIndex;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.screen,
        0,
        AppSpacing.screen,
        AppSpacing.xs,
      ),
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(
          children: List.generate(tabs.length, (index) {
            final selected = selectedIndex == index;

            return Padding(
              padding: EdgeInsets.only(
                right: index == tabs.length - 1 ? 0 : AppSpacing.xs,
              ),
              child: ChoiceChip(
                selected: selected,
                showCheckmark: false,
                label: Text(tabs[index]),
                onSelected: (_) {
                  onSelected(index);
                },
                backgroundColor: AppColors.surface,
                selectedColor: AppColors.primarySubtle,
                side: BorderSide(
                  color: selected ? AppColors.primary : AppColors.border,
                ),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                ),
                labelStyle: AppTypography.label.copyWith(
                  color: selected
                      ? AppColors.primaryStrong
                      : AppColors.secondaryTextAccessible,
                  fontWeight: FontWeight.w800,
                ),
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.sm,
                  vertical: AppSpacing.xs,
                ),
              ),
            );
          }),
        ),
      ),
    );
  }
}

class _ProviderPackagesSliver extends StatelessWidget {
  const _ProviderPackagesSliver({
    required this.provider,
    required this.repository,
  });

  final ProviderModel provider;
  final FeastaRepository repository;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<PackageModel>>(
      stream: repository.packagesByProvider(provider.id),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const SliverToBoxAdapter(
            child: SizedBox(
              height: 500,
              child: FeastaSkeletonList(
                itemCount: 3,
                padding: EdgeInsets.all(AppSpacing.screen),
                showLeading: false,
                showTrailing: false,
                showImage: true,
                imageHeight: 180,
              ),
            ),
          );
        }

        if (snapshot.hasError) {
          return const SliverFillRemaining(
            hasScrollBody: false,
            child: FeastaApplicationErrorState(
              kind: FeastaErrorKind.load,
              message: 'We couldn\'t load this provider\'s packages.',
            ),
          );
        }

        final packages = snapshot.data ?? const <PackageModel>[];

        if (packages.isEmpty) {
          return SliverToBoxAdapter(
            child: FeastaEmptyState(
              icon: _tabsPackageIcon(provider),
              title: 'No packages available yet',
              message: 'This provider has not published any packages yet.',
            ),
          );
        }

        return SliverPadding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.screen,
            AppSpacing.xs,
            AppSpacing.screen,
            AppSpacing.xl,
          ),
          sliver: SliverList.separated(
            itemCount: packages.length,
            separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.md),
            itemBuilder: (context, index) {
              return PackageCard(
                eventPackage: packages[index],
                provider: provider,
                repository: repository,
              );
            },
          ),
        );
      },
    );
  }
}

class PackageCard extends StatelessWidget {
  const PackageCard({
    required this.eventPackage,
    required this.provider,
    this.repository,
    super.key,
  });

  final FeastaRepository? repository;
  final PackageModel eventPackage;
  final ProviderModel provider;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: EdgeInsets.zero,
      onTap: () {
        Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => PackageDetailsScreen(
              provider: provider,
              eventPackage: eventPackage,
              repository: repository,
            ),
          ),
        );
      },
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: const BorderRadius.vertical(
              top: Radius.circular(AppRadius.card),
            ),
            child: AspectRatio(
              aspectRatio: 16 / 9,
              child: FeastaImage.network(
                imageUrl: eventPackage.imageUrl,
                description: '${eventPackage.name} package image',
                fallbackLabel: '${eventPackage.name} image unavailable',
                width: double.infinity,
                borderRadius: 0,
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(AppSpacing.card),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Text(
                        eventPackage.name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: AppTypography.sectionTitle.copyWith(
                          color: AppColors.mainText,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                    const SizedBox(width: AppSpacing.sm),
                    const Icon(
                      Icons.chevron_right_rounded,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.sm),
                Row(
                  children: [
                    const Icon(
                      Icons.people_outline_rounded,
                      color: AppColors.secondaryTextAccessible,
                      size: AppSizes.iconMedium,
                    ),
                    const SizedBox(width: AppSpacing.xs),
                    Expanded(
                      child: Text(
                        eventPackage.minimumGuests > 0 &&
                                eventPackage.maximumGuests >=
                                    eventPackage.minimumGuests
                            ? eventPackage.minimumGuests ==
                                      eventPackage.maximumGuests
                                  ? '${eventPackage.minimumGuests} guests'
                                  : '${eventPackage.minimumGuests}–${eventPackage.maximumGuests} guests'
                            : eventPackage.minimumGuests > 0
                            ? 'At least ${eventPackage.minimumGuests} guests'
                            : eventPackage.maximumGuests > 0
                            ? 'Up to ${eventPackage.maximumGuests} guests'
                            : eventPackage.guestCapacity > 0
                            ? 'Good for ${eventPackage.guestCapacity} guests'
                            : 'Capacity not published',
                        style: AppTypography.bodySmall.copyWith(
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: AppSpacing.md),
                Text(eventPackage.priceUnitLabel),
                FeastaPriceText(
                  amount: eventPackage.price,
                  decimalDigits: 0,
                  style: AppTypography.sectionTitle.copyWith(
                    color: AppColors.primaryStrong,
                    fontWeight: FontWeight.w900,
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

class ProviderMenuSection extends StatelessWidget {
  const ProviderMenuSection({
    required this.providerId,
    required this.repository,
    super.key,
  });

  final String providerId;
  final FeastaRepository repository;

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<List<MenuItemModel>>(
      stream: repository.menuItemsByProvider(providerId),
      builder: (context, snapshot) {
        if (snapshot.connectionState == ConnectionState.waiting) {
          return const SizedBox(
            height: 400,
            child: FeastaSkeletonList(
              itemCount: 3,
              padding: EdgeInsets.all(AppSpacing.screen),
              showLeading: false,
              showTrailing: false,
            ),
          );
        }

        if (snapshot.hasError) {
          return const Padding(
            padding: EdgeInsets.all(AppSpacing.screen),
            child: FeastaApplicationErrorState(
              kind: FeastaErrorKind.load,
              message: 'We couldn\'t load this provider\'s menu.',
            ),
          );
        }

        final items = snapshot.data ?? const <MenuItemModel>[];

        if (items.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(
              horizontal: AppSpacing.screen,
              vertical: AppSpacing.massive,
            ),
            child: FeastaEmptyState(
              icon: Icons.restaurant_menu_rounded,
              title: 'No menu items yet',
              message: 'This provider has not published menu items yet.',
            ),
          );
        }

        return ListView.separated(
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.screen,
            AppSpacing.xs,
            AppSpacing.screen,
            AppSpacing.xl,
          ),
          itemCount: items.length,
          separatorBuilder: (_, _) => const SizedBox(height: AppSpacing.sm),
          itemBuilder: (context, index) {
            return _MenuItemCard(item: items[index]);
          },
        );
      },
    );
  }
}

class _MenuItemCard extends StatelessWidget {
  const _MenuItemCard({required this.item});

  final MenuItemModel item;

  @override
  Widget build(BuildContext context) {
    final imageUrl = item.imageUrl?.trim();

    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.md),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(AppRadius.large),
            child: SizedBox(
              width: 92,
              height: 92,
              child: imageUrl != null && imageUrl.isNotEmpty
                  ? Image.network(
                      imageUrl,
                      fit: BoxFit.cover,
                      errorBuilder: (context, error, stackTrace) {
                        return _MenuImageFallback();
                      },
                    )
                  : const _MenuImageFallback(),
            ),
          ),
          const SizedBox(width: AppSpacing.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  item.name,
                  style: AppTypography.cardTitle.copyWith(
                    color: AppColors.mainText,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                const SizedBox(height: AppSpacing.xxs),
                Text(
                  item.category,
                  style: AppTypography.caption.copyWith(
                    color: AppColors.primaryStrong,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if (item.description.trim().isNotEmpty) ...[
                  const SizedBox(height: AppSpacing.xs),
                  Text(
                    item.description,
                    maxLines: 3,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.bodySmall.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.4,
                    ),
                  ),
                ],
                const SizedBox(height: AppSpacing.sm),
                FeastaPriceText(
                  amount: item.pricePerServing,
                  decimalDigits: 0,
                  semanticLabel: 'Price per serving',
                  style: AppTypography.label.copyWith(
                    color: AppColors.primaryStrong,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                Text(
                  'per serving',
                  style: AppTypography.caption.copyWith(
                    color: AppColors.secondaryTextAccessible,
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

class _MenuImageFallback extends StatelessWidget {
  const _MenuImageFallback();

  @override
  Widget build(BuildContext context) {
    return Container(
      color: AppColors.primarySubtle,
      alignment: Alignment.center,
      child: const Icon(
        Icons.restaurant_menu_rounded,
        color: customerDecorativeIconColor,
        size: 32,
      ),
    );
  }
}

/// Displays only photo URLs present on the public provider profile.
class ProviderPhotosSection extends StatelessWidget {
  const ProviderPhotosSection({
    required this.provider,
    this.isPortfolio = false,
    super.key,
  });
  final ProviderModel provider;
  final bool isPortfolio;

  @override
  Widget build(BuildContext context) {
    final photos = <String>{
      if (provider.coverImageUrl?.trim().isNotEmpty ?? false)
        provider.coverImageUrl!.trim(),
      if (provider.logoUrl?.trim().isNotEmpty ?? false)
        provider.logoUrl!.trim(),
    };
    if (photos.isEmpty) {
      return FeastaEmptyState(
        icon: isPortfolio
            ? Icons.camera_alt_outlined
            : Icons.photo_library_outlined,
        title: 'No photos available yet',
        message: isPortfolio
            ? 'This provider has not added public portfolio photos yet.'
            : 'This provider has not added public photos yet.',
      );
    }
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
      child: Column(
        children: [
          for (final photo in photos)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpacing.md),
              child: FeastaImage.network(
                imageUrl: photo,
                aspectRatio: 4 / 3,
                description: '${provider.businessName} public photo',
                fallbackLabel: 'Provider photo unavailable',
              ),
            ),
        ],
      ),
    );
  }
}

IconData _tabsPackageIcon(ProviderModel provider) {
  final tabs = providerProfileTabs(provider);
  if (tabs.contains('Menu')) return Icons.restaurant_menu_rounded;
  if (tabs.contains('Portfolio')) return Icons.camera_alt_outlined;
  if (provider.providerCategory.toLowerCase().contains('flor')) {
    return Icons.local_florist_outlined;
  }
  return Icons.inventory_2_outlined;
}
