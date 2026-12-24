import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart' show FeastaPriceFormatter;
import '../../../shared/models/customer_event_list.dart';
import 'event_list_count_badge.dart';
import 'event_list_navigation.dart';

const Duration _flyDuration = Duration(milliseconds: 580);
const Duration _arrivePulseDuration = Duration(milliseconds: 420);
const double _arrivePulseThreshold = 0.84;

enum _EventListAddedAction { viewEventList, browseMore }

class _RegisteredEventListTarget {
  const _RegisteredEventListTarget({
    required this.key,
    required this.onPulse,
  });

  final GlobalKey key;
  final VoidCallback onPulse;
}

class _ResolvedEventListTarget {
  const _ResolvedEventListTarget({
    required this.center,
    required this.onPulse,
  });

  final Offset center;
  final VoidCallback onPulse;
}

abstract final class _EventListTargetRegistry {
  static final List<_RegisteredEventListTarget> _targets = [];

  static void register(_RegisteredEventListTarget target) {
    _targets.add(target);
  }

  static void unregister(_RegisteredEventListTarget target) {
    _targets.remove(target);
  }

  static _ResolvedEventListTarget? activeTarget() {
    for (var i = _targets.length - 1; i >= 0; i -= 1) {
      final entry = _targets[i];
      final targetContext = entry.key.currentContext;
      if (targetContext == null || !targetContext.mounted) continue;
      final route = ModalRoute.of(targetContext);
      if (route != null && !route.isCurrent) continue;
      final center = _globalCenterForKey(entry.key);
      if (center == null) continue;
      return _ResolvedEventListTarget(center: center, onPulse: entry.onPulse);
    }
    return null;
  }
}

Offset? _globalCenterForKey(GlobalKey key) {
  final renderObject = key.currentContext?.findRenderObject();
  if (renderObject is! RenderBox || !renderObject.hasSize) return null;
  final size = renderObject.size;
  if (size.width <= 0 || size.height <= 0) return null;
  return renderObject.localToGlobal(size.center(Offset.zero));
}

String? _formatPhpPrice(double? price) {
  if (price == null || !price.isFinite || price < 0) return null;
  final formatted = FeastaPriceFormatter.format(
    (price * 100).round() / 100,
    symbol: 'PHP ',
  );
  return formatted.endsWith('.00')
      ? formatted.substring(0, formatted.length - 3)
      : formatted;
}

/// Top-right Event List icon action for customer review AppBars.
///
/// Registers itself as the landing target for the smooth fly-to-icon
/// transition when a customer adds a package to their Event List.
class EventListAppBarAction extends StatefulWidget {
  const EventListAppBarAction({super.key});

  @override
  State<EventListAppBarAction> createState() => _EventListAppBarActionState();
}

class _EventListAppBarActionState extends State<EventListAppBarAction>
    with SingleTickerProviderStateMixin {
  final GlobalKey _iconKey = GlobalKey();
  late final _RegisteredEventListTarget _registration;
  late final AnimationController _pulseController;
  Timer? _highlightTimer;
  bool _highlighted = false;

  @override
  void initState() {
    super.initState();
    _pulseController = AnimationController(
      vsync: this,
      duration: _arrivePulseDuration,
    );
    _pulseController.addStatusListener((status) {
      if (status == AnimationStatus.completed ||
          status == AnimationStatus.dismissed) {
        if (mounted && _highlighted) {
          setState(() => _highlighted = false);
        }
      }
    });
    _registration = _RegisteredEventListTarget(
      key: _iconKey,
      onPulse: _triggerPulse,
    );
    _EventListTargetRegistry.register(_registration);
  }

  void _triggerPulse() {
    if (!mounted) return;
    _highlightTimer?.cancel();
    final disableAnimations = MediaQuery.disableAnimationsOf(context);
    setState(() => _highlighted = true);
    if (disableAnimations) {
      _highlightTimer = Timer(_arrivePulseDuration, () {
        if (mounted && _highlighted) {
          setState(() => _highlighted = false);
        }
      });
      return;
    }
    _pulseController.forward(from: 0);
  }

  @override
  void dispose() {
    _highlightTimer?.cancel();
    _EventListTargetRegistry.unregister(_registration);
    _pulseController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: AnimatedBuilder(
        animation: _pulseController,
        builder: (context, child) {
          final value = _pulseController.value;
          final scale = _pulseController.isAnimating
              ? (value < 0.45
                    ? 1.0 + (value / 0.45) * 0.16
                    : 1.16 - ((value - 0.45) / 0.55) * 0.16)
              : 1.0;
          final ringAlpha = _pulseController.isAnimating
              ? ((1.0 - value) * 0.34).clamp(0.0, 0.34)
              : 0.0;
          final ringSpread = _pulseController.isAnimating ? value * 10.0 : 0.0;

          return Transform.scale(
            scale: scale,
            child: DecoratedBox(
              key: _iconKey,
              decoration: BoxDecoration(
                color: _highlighted
                    ? AppColors.primarySubtle
                    : Colors.transparent,
                borderRadius: BorderRadius.circular(AppRadius.medium),
                border: _highlighted
                    ? Border.all(
                        color: AppColors.primary.withValues(alpha: 0.3),
                      )
                    : null,
                boxShadow: ringAlpha > 0
                    ? [
                        BoxShadow(
                          color: AppColors.focus.withValues(alpha: ringAlpha),
                          spreadRadius: ringSpread,
                          blurRadius: 0,
                        ),
                      ]
                    : null,
              ),
              child: child,
            ),
          );
        },
        child: IconButton(
          key: const ValueKey('event-list-appbar-action'),
          tooltip: 'Event List',
          onPressed: () => openCustomerEventList(context),
          icon: const EventListCountBadge(
            child: Icon(
              Icons.checklist_rounded,
              color: AppColors.primaryStrong,
            ),
          ),
        ),
      ),
    );
  }
}

/// Runs the smooth fly-to-icon transition followed by the "Added to your
/// Event List" confirmation dialog with "View Event List" and "Browse more".
Future<void> showEventListAddedFeedback({
  required BuildContext context,
  required GlobalKey sourceKey,
  required CustomerEventListEntry entry,
  required double? displayPrice,
  required int selectionCount,
  required bool Function() isCurrent,
  required Future<void> Function() onViewEventList,
  required Future<void> Function() onBrowseMore,
}) async {
  if (!context.mounted || !isCurrent()) return;

  final reduceMotion = MediaQuery.disableAnimationsOf(context);
  final sourceCenter = _globalCenterForKey(sourceKey);
  final target = _EventListTargetRegistry.activeTarget();
  final overlay = Overlay.maybeOf(context, rootOverlay: true);

  if (!reduceMotion &&
      sourceCenter != null &&
      target != null &&
      overlay != null) {
    final screenSize = MediaQuery.sizeOf(context);
    final clampedStart = Offset(
      sourceCenter.dx.clamp(115.0, math.max(115.0, screenSize.width - 115.0)),
      sourceCenter.dy.clamp(40.0, math.max(40.0, screenSize.height - 40.0)),
    );
    await _runFlyToTargetAnimation(
      overlay: overlay,
      start: clampedStart,
      end: target.center,
      entry: entry,
      displayPrice: displayPrice,
      onArrive: () {
        HapticFeedback.lightImpact();
        target.onPulse();
      },
    );
  } else if (target != null) {
    target.onPulse();
  }

  if (!context.mounted || !isCurrent()) return;

  final count = selectionCount < 1 ? 1 : selectionCount;
  final formattedPrice = _formatPhpPrice(displayPrice);

  final action = await showDialog<_EventListAddedAction>(
    context: context,
    barrierDismissible: true,
    builder: (dialogContext) => _AddedToEventListDialog(
      entry: entry,
      formattedPrice: formattedPrice,
      selectionCount: count,
    ),
  );

  if (!context.mounted || !isCurrent() || action == null) return;

  switch (action) {
    case _EventListAddedAction.viewEventList:
      await onViewEventList();
    case _EventListAddedAction.browseMore:
      await onBrowseMore();
  }
}

Future<void> _runFlyToTargetAnimation({
  required OverlayState overlay,
  required Offset start,
  required Offset end,
  required CustomerEventListEntry entry,
  required double? displayPrice,
  required VoidCallback onArrive,
}) {
  final completer = Completer<void>();
  late final OverlayEntry overlayEntry;

  void finish() {
    if (overlayEntry.mounted) {
      overlayEntry.remove();
    }
    if (!completer.isCompleted) {
      completer.complete();
    }
  }

  overlayEntry = OverlayEntry(
    builder: (_) => _EventListFlyOverlay(
      start: start,
      end: end,
      entry: entry,
      formattedPrice: _formatPhpPrice(displayPrice),
      onArrive: onArrive,
      onFinished: finish,
    ),
  );

  overlay.insert(overlayEntry);
  return completer.future;
}

class _EventListFlyOverlay extends StatefulWidget {
  const _EventListFlyOverlay({
    required this.start,
    required this.end,
    required this.entry,
    required this.formattedPrice,
    required this.onArrive,
    required this.onFinished,
  });

  final Offset start;
  final Offset end;
  final CustomerEventListEntry entry;
  final String? formattedPrice;
  final VoidCallback onArrive;
  final VoidCallback onFinished;

  @override
  State<_EventListFlyOverlay> createState() => _EventListFlyOverlayState();
}

class _EventListFlyOverlayState extends State<_EventListFlyOverlay>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  bool _arrived = false;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(vsync: this, duration: _flyDuration);
    _controller.addListener(_handleTick);
    _controller.addStatusListener((status) {
      if (status == AnimationStatus.completed) {
        if (!_arrived) {
          _arrived = true;
          widget.onArrive();
        }
        widget.onFinished();
      }
    });
    _controller.forward();
  }

  void _handleTick() {
    if (!_arrived && _controller.value >= _arrivePulseThreshold) {
      _arrived = true;
      widget.onArrive();
    }
  }

  @override
  void dispose() {
    _controller.removeListener(_handleTick);
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final dx = widget.end.dx - widget.start.dx;
    final dy = widget.end.dy - widget.start.dy;
    final controlX = dx * 0.35;
    final controlY = dy * 0.65 - 40.0;

    return IgnorePointer(
      child: ExcludeSemantics(
        child: Material(
          color: Colors.transparent,
          child: Stack(
            children: [
              AnimatedBuilder(
                animation: _controller,
                builder: (context, child) {
                  final t = _controller.value;
                  final eased = Curves.easeInOutQuad.transform(t);
                  final inverse = 1.0 - eased;

                  final x =
                      widget.start.dx +
                      2 * inverse * eased * controlX +
                      eased * eased * dx;
                  final y =
                      widget.start.dy +
                      2 * inverse * eased * controlY +
                      eased * eased * dy;
                  final scale = 1.0 - 0.72 * math.pow(t, 1.6).toDouble();
                  final opacity = t < 0.78
                      ? 1.0
                      : (1.0 - ((t - 0.78) / 0.22) * 0.85).clamp(0.0, 1.0);

                  return Positioned(
                    left: x,
                    top: y,
                    child: FractionalTranslation(
                      translation: const Offset(-0.5, -0.5),
                      child: Opacity(
                        opacity: opacity,
                        child: Transform.scale(scale: scale, child: child),
                      ),
                    ),
                  );
                },
                child: _FlyingPackageCard(
                  entry: widget.entry,
                  formattedPrice: widget.formattedPrice,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _FlyingPackageCard extends StatelessWidget {
  const _FlyingPackageCard({
    required this.entry,
    required this.formattedPrice,
  });

  final CustomerEventListEntry entry;
  final String? formattedPrice;

  @override
  Widget build(BuildContext context) {
    return Stack(
      clipBehavior: Clip.none,
      children: [
        Container(
          key: const ValueKey('event-list-fly-chip'),
          constraints: const BoxConstraints(maxWidth: 230),
          padding: const EdgeInsets.fromLTRB(8, 8, 14, 8),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(AppRadius.large),
            border: Border.all(color: AppColors.primary, width: 2),
            boxShadow: const [
              BoxShadow(
                color: Color(0x38093B26),
                blurRadius: 24,
                offset: Offset(0, 10),
              ),
            ],
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              _PackageThumbnail(imageUrl: entry.imageUrl, size: 44),
              const SizedBox(width: 10),
              Flexible(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      entry.packageName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.mainText,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        height: 1.3,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      entry.providerName,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        color: AppColors.secondaryTextAccessible,
                        fontSize: 11,
                        height: 1.25,
                      ),
                    ),
                    if (formattedPrice != null) ...[
                      const SizedBox(height: 2),
                      Text(
                        formattedPrice!,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: AppColors.primaryStrong,
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                          height: 1.25,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
        Positioned(
          right: -8,
          top: -8,
          child: Container(
            width: 24,
            height: 24,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: AppColors.primary,
              shape: BoxShape.circle,
              border: Border.all(color: AppColors.surface, width: 2),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x26093B26),
                  blurRadius: 6,
                  offset: Offset(0, 2),
                ),
              ],
            ),
            child: const Text(
              '+1',
              style: TextStyle(
                color: AppColors.primaryForeground,
                fontSize: 10,
                fontWeight: FontWeight.w700,
                height: 1,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _AddedToEventListDialog extends StatelessWidget {
  const _AddedToEventListDialog({
    required this.entry,
    required this.formattedPrice,
    required this.selectionCount,
  });

  final CustomerEventListEntry entry;
  final String? formattedPrice;
  final int selectionCount;

  @override
  Widget build(BuildContext context) {
    final itemWord = selectionCount == 1 ? 'item' : 'items';
    return Dialog(
      backgroundColor: AppColors.surface,
      surfaceTintColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 24),
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(AppRadius.dialog),
        side: const BorderSide(color: AppColors.border),
      ),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(AppSpacing.lg),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: AppColors.primarySubtle,
                      borderRadius: BorderRadius.circular(AppRadius.large),
                    ),
                    child: const Icon(
                      Icons.check_rounded,
                      color: AppColors.primaryStrong,
                      size: 22,
                    ),
                  ),
                  const Spacer(),
                  IconButton(
                    tooltip: 'Close',
                    visualDensity: VisualDensity.compact,
                    onPressed: () => Navigator.of(context).pop(),
                    icon: const Icon(
                      Icons.close_rounded,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.sm),
              Text(
                'Added to your Event List',
                style: AppTypography.title.copyWith(
                  color: AppColors.mainText,
                  fontWeight: FontWeight.w700,
                ),
              ),
              const SizedBox(height: 6),
              const Text(
                'Saved for planning. Nothing is booked or reserved yet.',
                style: AppTypography.bodySmall,
              ),
              const SizedBox(height: AppSpacing.md),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(AppRadius.large),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  children: [
                    _PackageThumbnail(imageUrl: entry.imageUrl, size: 56),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            entry.packageName,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.mainText,
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              height: 1.35,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            entry.providerName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: AppColors.secondaryTextAccessible,
                              fontSize: 12,
                              height: 1.3,
                            ),
                          ),
                          if (formattedPrice != null) ...[
                            const SizedBox(height: 4),
                            Text(
                              formattedPrice!,
                              style: const TextStyle(
                                color: AppColors.primaryStrong,
                                fontSize: 14,
                                fontWeight: FontWeight.w800,
                                height: 1.25,
                              ),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  const Icon(
                    Icons.checklist_rounded,
                    size: 16,
                    color: AppColors.primaryStrong,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'You now have $selectionCount $itemWord in your Event List.',
                      style: const TextStyle(
                        color: AppColors.secondaryTextAccessible,
                        fontSize: 12,
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: AppSpacing.lg),
              FilledButton(
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: AppColors.primaryForeground,
                  minimumSize: const Size.fromHeight(48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                ),
                onPressed: () => Navigator.of(
                  context,
                ).pop(_EventListAddedAction.viewEventList),
                child: const Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      'View Event List',
                      style: TextStyle(fontWeight: FontWeight.w700),
                    ),
                    SizedBox(width: 6),
                    Icon(Icons.arrow_forward_rounded, size: 18),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              FilledButton.tonal(
                style: FilledButton.styleFrom(
                  backgroundColor: AppColors.secondary,
                  foregroundColor: AppColors.mainText,
                  minimumSize: const Size.fromHeight(48),
                  side: const BorderSide(color: AppColors.border),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                ),
                onPressed: () => Navigator.of(
                  context,
                ).pop(_EventListAddedAction.browseMore),
                child: const Text(
                  'Browse more',
                  style: TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PackageThumbnail extends StatelessWidget {
  const _PackageThumbnail({required this.imageUrl, required this.size});

  final String? imageUrl;
  final double size;

  @override
  Widget build(BuildContext context) {
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        borderRadius: BorderRadius.circular(AppRadius.medium),
      ),
      child: Icon(
        Icons.inventory_2_outlined,
        size: size * 0.45,
        color: AppColors.primaryStrong,
      ),
    );

    if (imageUrl == null) return fallback;

    return ClipRRect(
      borderRadius: BorderRadius.circular(AppRadius.medium),
      child: Image.network(
        imageUrl!,
        width: size,
        height: size,
        fit: BoxFit.cover,
        errorBuilder: (_, _, _) => fallback,
      ),
    );
  }
}
