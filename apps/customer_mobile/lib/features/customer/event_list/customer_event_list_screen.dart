import 'dart:async';

import 'package:flutter/material.dart';

import '../../../app/router/customer_auth_navigation.dart';
import '../../../core/helpers/platform_service_fee.dart';
import '../../../core/helpers/verification_guard.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/widgets.dart';
import '../../../shared/models/customer_event_list.dart';
import '../../authentication/data/repositories/feasta_repository.dart';
import '../customer_booking_standing_banner.dart';
import '../event_customization_screen.dart';
import 'event_list_catalog.dart';
import 'event_list_configuration_summary.dart';
import 'event_list_controller.dart';
import 'event_list_customization_controller.dart';
import 'event_list_interactive_helpers.dart';
import 'event_list_review_controller.dart';
import 'event_list_review_models.dart';
import 'event_list_scope.dart';
import 'drop_off_quantity_stepper.dart';

class CustomerEventListScreen extends StatefulWidget {
  const CustomerEventListScreen({
    this.catalog,
    this.repository,
    this.bookingEligibilityCheck,
    super.key,
  });

  final EventListCatalog? catalog;
  final FeastaRepository? repository;

  // Production always uses the real verification guard unless a caller
  // explicitly supplies a verifier (used by controlled widget tests).
  final Future<bool> Function(BuildContext context)? bookingEligibilityCheck;

  @override
  State<CustomerEventListScreen> createState() =>
      _CustomerEventListScreenState();
}

class _CustomerEventListScreenState extends State<CustomerEventListScreen>
    with WidgetsBindingObserver {
  bool _busy = false;
  bool _checkingPhoneForBooking = false;
  bool _clearDialogOpen = false;
  final Map<String, int> _optimisticQuantities = <String, int>{};
  final Map<String, Timer> _quantityTimers = <String, Timer>{};
  final Set<String> _savingQuantityKeys = <String>{};
  final Set<String> _deletingKeys = <String>{};
  bool _clearingList = false;
  Map<String, MobileProviderDateReadiness> _providerReadiness = const {};
  String _readinessSignature = '';
  EventListCustomizationController? _customization;
  late final FeastaRepository _repository =
      widget.repository ?? FeastaRepository();
  int _platformCommissionRateBps = defaultPlatformCommissionRateBps;
  EventListReviewController? _review;

  Future<void> _loadCommissionRate() async {
    try {
      final rateBps = await _repository.getActivePlatformCommissionRateBps();
      if (mounted && rateBps != _platformCommissionRateBps) {
        setState(() => _platformCommissionRateBps = rateBps);
      }
    } catch (_) {
      // Keep default fallback rate; authoritative totals remain server-side.
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    // Observe route transitions even if the same list controller is retained.
    // A temporary Clear confirmation is not a mutation or a new entry route.
    if (!_clearDialogOpen &&
        !(ModalRoute.of(context)?.isCurrent ?? false) &&
        (_customization?.verifying ?? false)) {
      _customization?.invalidate();
    }
    final controller = EventListScope.of(context);
    if (_review?.controller == controller) return;
    _review?.removeListener(_reviewChanged);
    _review?.dispose();
    _customization?.removeListener(_reviewChanged);
    _customization?.dispose();
    _customization = EventListCustomizationController(
      controller: controller,
      lookupPackage: (provider, package) =>
          _repository.getEligiblePackageForPreparation(provider, package),
      lookupProvider: (provider) => _repository.getProviderById(provider),
    )..addListener(_reviewChanged);
    _review = EventListReviewController(
      controller: controller,
      catalog: widget.catalog,
    )..addListener(_reviewChanged);
  }

  void _reviewChanged() {
    if (mounted) setState(() {});
  }

  void _scheduleReadinessSync(CustomerEventList list) {
    final targets = <String, ({String providerId, String providerName, String eventDate, String eventLocation})>{};
    for (final entry in list.entries) {
      final config = entry.configuration;
      if (config == null || config.event.eventDate.trim().isEmpty) continue;
      targets.putIfAbsent(
        entry.providerId,
        () => (
          providerId: entry.providerId,
          providerName: entry.providerName,
          eventDate: config.event.eventDate.trim(),
          eventLocation: config.event.eventLocation.trim(),
        ),
      );
    }
    final sig = targets.values
        .map((t) => '${t.providerId}:${t.eventDate}:${t.eventLocation}')
        .join('|');
    if (sig == _readinessSignature) return;
    _readinessSignature = sig;
    if (targets.isEmpty) {
      if (_providerReadiness.isNotEmpty) {
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) setState(() => _providerReadiness = const {});
        });
      }
      return;
    }
    unawaited(
      Future.wait(
        targets.values.map(
          (t) => checkMobileProviderDateReadiness(
            providerId: t.providerId,
            providerName: t.providerName,
            eventDate: t.eventDate,
            eventLocation: t.eventLocation,
            repository: _repository,
          ),
        ),
      ).then((results) {
        if (!mounted || sig != _readinessSignature) return;
        setState(() {
          _providerReadiness = {for (final r in results) r.providerId: r};
        });
      }),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _review?.resume();
    } else {
      _review?.suspend();
    }
  }

  @override
  void dispose() {
    for (final timer in _quantityTimers.values) {
      timer.cancel();
    }
    _quantityTimers.clear();
    WidgetsBinding.instance.removeObserver(this);
    _review?.removeListener(_reviewChanged);
    _review?.dispose();
    _customization?.removeListener(_reviewChanged);
    _customization?.dispose();
    super.dispose();
  }

  CustomerEventListEntry _effectiveEntry(CustomerEventListEntry entry) {
    final overrideQty = _optimisticQuantities[entry.identity.key];
    if (overrideQty == null || entry.configuration == null) return entry;
    final updated = entry.configuration!.copyWithDropOffQuantity(overrideQty);
    if (updated == null) return entry;
    return CustomerEventListEntry(
      providerId: entry.providerId,
      packageId: entry.packageId,
      packageName: entry.packageName,
      providerName: entry.providerName,
      estimatedPrice: entry.estimatedPrice,
      imageUrl: entry.imageUrl,
      configuration: updated,
    );
  }

  void _scheduleDropOffQuantityChange(
    CustomerEventListEntry entry,
    int nextQty,
    EventListController controller,
    EventListAuthSession session,
  ) {
    final key = entry.identity.key;
    setState(() => _optimisticQuantities[key] = nextQty);
    _quantityTimers[key]?.cancel();
    _quantityTimers[key] = Timer(const Duration(milliseconds: 450), () async {
      _quantityTimers.remove(key);
      if (!mounted || session != controller.authentication.session) return;
      setState(() => _savingQuantityKeys.add(key));
      try {
        final result = await controller.updateDropOffQuantity(
          entry.identity,
          nextQty,
        );
        if (!mounted || session != controller.authentication.session) return;
        setState(() {
          _savingQuantityKeys.remove(key);
          _optimisticQuantities.remove(key);
        });
        if (result != EventListResult.saved) {
          ScaffoldMessenger.of(context)
            ..hideCurrentSnackBar()
            ..showSnackBar(
              SnackBar(
                content: Text(
                  eventListMessage(result, cloud: controller.cloudActive),
                ),
              ),
            );
        }
      } catch (_) {
        if (!mounted) return;
        setState(() {
          _savingQuantityKeys.remove(key);
          _optimisticQuantities.remove(key);
        });
      }
    });
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    unawaited(_loadCommissionRate());
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _run(() => EventListScope.of(context).load(), feedback: false);
      }
    });
  }

  Future<void> _run(
    Future<EventListResult> Function() action, {
    bool feedback = true,
    EventListAuthSession? expectedSession,
  }) async {
    if (_busy ||
        (expectedSession != null &&
            expectedSession !=
                EventListScope.of(context).authentication.session)) {
      return;
    }
    setState(() => _busy = true);
    final session = EventListScope.of(context).authentication.session;
    final result = await action();
    if (!mounted) return;
    setState(() => _busy = false);
    if (feedback &&
        result != EventListResult.unauthorized &&
        session == EventListScope.of(context).authentication.session) {
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(
            content: Text(
              eventListMessage(
                result,
                cloud: EventListScope.of(context).cloudActive,
              ),
            ),
          ),
        );
    }
  }

  Future<void> _clear(
    EventListController controller,
    EventListAuthSession session,
  ) async {
    if (_clearDialogOpen || session != controller.authentication.session) {
      return;
    }
    _clearDialogOpen = true;
    final bool? confirmed;
    try {
      confirmed = await showDialog<bool>(
        context: context,
        builder: (context) => AlertDialog(
          title: const Text('Clear Event List?'),
          content: const Text(
            'Remove all saved package selections from this customer’s Event List? Your event drafts and bookings will be kept.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Confirm Clear List'),
            ),
          ],
        ),
      );
    } finally {
      _clearDialogOpen = false;
    }
    if (!mounted ||
        confirmed != true ||
        session != controller.authentication.session) {
      return;
    }
    setState(() => _clearingList = true);
    try {
      await _run(() {
        _customization?.invalidate();
        return controller.clear();
      });
    } finally {
      if (mounted) setState(() => _clearingList = false);
    }
  }

  Future<void> _removeWithSkeleton(
    String deleteKey,
    Future<EventListResult> Function() action, {
    required EventListAuthSession expectedSession,
  }) async {
    setState(() => _deletingKeys.add(deleteKey));
    try {
      await _run(action, expectedSession: expectedSession);
    } finally {
      if (mounted) {
        setState(() => _deletingKeys.remove(deleteKey));
      }
    }
  }

  Future<void> _openPackageFlow(
    CustomerEventListEntry entry,
    EventListController controller,
    EventListAuthSession session, {
    required bool openReviewOnLoad,
  }) async {
    if (session != controller.authentication.session) {
      return;
    }

    final originalUid = session.customerUid;
    final guest = controller.isGuestPlanning;
    if (originalUid == null && !guest) return;
    if (openReviewOnLoad && guest) return;

    final startingRevision = controller.list?.revision;
    setState(() => _checkingPhoneForBooking = true);

    try {
      final verify =
          widget.bookingEligibilityCheck ?? requireVerifiedPhoneForBooking;
      final navigator = Navigator.of(context);
      final verified = guest || await verify(context);

      if (!mounted || !verified) return;

      if (controller.authentication.session.customerUid != originalUid) {
        return;
      }

      if (openReviewOnLoad &&
          (controller.saving ||
              controller.error != null ||
              controller.cloudError != null ||
              controller.list?.revision != startingRevision ||
              (controller.cloudActive && !controller.cloudServerConfirmed))) {
        return;
      }

      if (!(ModalRoute.of(context)?.isCurrent ?? false)) {
        return;
      }

      await _customization?.customize(
        entry,
        originIsCurrent: () =>
            mounted &&
            controller.authentication.session.customerUid == originalUid &&
            (ModalRoute.of(context)?.isCurrent ?? false),
        navigate: (provider, package, binding) async {
          if (!mounted ||
              controller.authentication.session.customerUid != originalUid) {
            return;
          }

          final route = EventCustomizationRoute(
            origin: ModalRoute.of(context),
            builder: (_) => EventCustomizationScreen(
              provider: provider,
              eventPackage: package,
              repository: _repository,
              session: binding,
              initialConfiguration: entry.configuration,
              openReviewOnLoad: openReviewOnLoad,
            ),
          );
          unawaited(navigator.push<void>(route));
          await route.completed;
        },
      );
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Could not verify booking eligibility. Please retry.',
            ),
          ),
        );
      }
    } finally {
      if (mounted) {
        setState(() => _checkingPhoneForBooking = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = EventListScope.of(context);
    final session = controller.authentication.session;
    final authorized =
        session.customerUid != null || controller.isGuestPlanning;
    final list = controller.list;
    if (list != null) {
      _scheduleReadinessSync(list);
    }
    final providerCount = controller.cloudActive
        ? _cloudProviderCount(controller)
        : (list == null ? 0 : groupEventList(list).length);
    final cloudStatusText = !controller.cloudActive
        ? null
        : (_busy || controller.saving)
        ? 'Saving to your account…'
        : controller.cloudError != null || controller.error != null
        ? 'Cloud synchronization failed. Retry to recover your save.'
        : controller.cloudServerConfirmed
        ? null
        : 'Connecting to your Event List…';

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        surfaceTintColor: Colors.transparent,
        foregroundColor: AppColors.primary,
        leading: BackButton(
          onPressed: () {
            final navigator = Navigator.of(context);
            if (navigator.canPop()) {
              navigator.maybePop();
              return;
            }
            returnToCustomerRootWithBusy(context);
          },
        ),
        title: const Text(
          'My Event List',
          style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700),
        ),
        actions: [
          if (authorized &&
              ((list?.entries.isNotEmpty ?? false) ||
                  controller.unsupportedCloudEntries.isNotEmpty))
            IconButton(
              tooltip: 'Clear list',
              onPressed: _busy ? null : () => _clear(controller, session),
              icon: const Icon(Icons.delete_outline),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            if (!authorized)
              const Text(
                'Log in with an authorized customer account to view your Event List.',
              )
            else ...[
              if (session.customerUid != null)
                const CustomerBookingStandingBanner(
                  margin: EdgeInsets.only(bottom: 12),
                ),
              if (_busy || controller.saving)
                const LinearProgressIndicator(
                  semanticsLabel: 'Updating Event List',
                ),
              if (cloudStatusText != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(
                    cloudStatusText,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                ),
              if (controller.error != null ||
                  controller.cloudError != null) ...[
                const Text(
                  'Your Event List could not be verified. Previously verified selections, if shown, may be out of date.',
                ),
                TextButton(
                  onPressed: _busy
                      ? null
                      : () => _run(controller.load, feedback: false),
                  child: const Text('Retry'),
                ),
              ],
              if (list == null && controller.error == null)
                const Center(
                  child: CircularProgressIndicator(
                    semanticsLabel: 'Loading Event List',
                  ),
                ),
              if (list != null) ...[
                if (controller.selectionCount > 0) ...[
                  Text(
                    '$providerCount ${providerCount == 1 ? 'provider' : 'providers'} · ${controller.selectionCount} ${controller.selectionCount == 1 ? 'selection' : 'selections'}',
                    style: Theme.of(context).textTheme.titleSmall?.copyWith(
                      fontWeight: FontWeight.w700,
                      color: AppColors.mainText,
                    ),
                  ),
                  const SizedBox(height: 2),
                  const Text(
                    'Request and pay each provider separately.',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
                for (final entry in controller.unsupportedCloudEntries)
                  _readOnlyCard(entry, controller, session),
                if (list.entries.isEmpty &&
                    controller.unsupportedCloudEntries.isEmpty)
                  _EmptyEventList(
                    onBrowse: () => returnToCustomerRootWithBusy(context),
                  ),
                if (list.entries.isNotEmpty) ...[
                  for (final group in groupEventList(list))
                    for (final entry in group.entries)
                      _card(
                        _effectiveEntry(entry),
                        controller,
                        session,
                        duplicateProvider:
                            group.entries
                                .where((e) => e.kind == 'catering_package')
                                .length >
                            1,
                      ),
                  _eventListEstimatedTotalCard(
                    context: context,
                    prices:
                        controller.cloudActive &&
                            controller.cloudDocument != null &&
                            _optimisticQuantities.isEmpty
                        ? ((controller.cloudDocument!.toJson()['entries']
                                      as List?) ??
                                  const [])
                              .whereType<Map>()
                              .map<double?>((row) {
                                final config = row['configuration'];
                                final raw = config is Map
                                    ? config['estimatedTotal'] ??
                                          row['estimatedPrice']
                                    : row['estimatedPrice'];
                                if (raw is! num || !raw.isFinite || raw < 0) {
                                  return null;
                                }
                                return raw.toDouble();
                              })
                              .toList()
                        : list.entries.map<double?>((rawEntry) {
                            final effective = _effectiveEntry(rawEntry);
                            return effective.configuration == null
                                ? effective.estimatedPrice
                                : effective.configuration!.estimatedTotal;
                          }).toList(),
                    cloudVerified:
                        !controller.cloudActive ||
                        controller.cloudServerConfirmed,
                    platformCommissionRateBps: _platformCommissionRateBps,
                  ),
                ],
              ],
            ],
            const SizedBox(height: 16),
            OutlinedButton(
              style: OutlinedButton.styleFrom(
                foregroundColor: AppColors.primary,
                side: const BorderSide(color: AppColors.primary),
                minimumSize: const Size(double.infinity, 52),
                shape: const StadiumBorder(),
                textStyle: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
              onPressed: () => returnToCustomerRootWithBusy(context),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (authorized && controller.selectionCount > 0) ...[
                    const Icon(Icons.add, size: 20),
                    const SizedBox(width: 8),
                  ],
                  Flexible(
                    child: Text(
                      authorized && controller.selectionCount > 0
                          ? 'Add another provider'
                          : 'Continue Browsing',
                      textAlign: TextAlign.center,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const Padding(
              padding: EdgeInsets.symmetric(horizontal: 8),
              child: Text(
                'Planning only. No reservation or payment until the applicable booking steps are completed.',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 12, color: AppColors.mainText),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _providerTopRow({
    required String providerName,
    required String kind,
    required String removeSemanticsLabel,
    required VoidCallback? onRemove,
  }) => LayoutBuilder(
    builder: (context, constraints) {
      final compact =
          constraints.maxWidth < 280 ||
          MediaQuery.textScalerOf(context).scale(1) > 1.3;
      final providerHeader = Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Container(
            width: 36,
            height: 36,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: AppColors.primarySubtle,
              borderRadius: BorderRadius.circular(10),
            ),
            child: const Icon(
              Icons.storefront_outlined,
              size: 18,
              color: AppColors.primaryStrong,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  providerName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppColors.mainText,
                  ),
                ),
                Text(
                  '$providerName · ${kind == 'catering_package' ? 'Catering' : 'Event service'}',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.secondaryTextAccessible,
                  ),
                ),
              ],
            ),
          ),
        ],
      );
      final removeAction = TextButton.icon(
        onPressed: onRemove,
        icon: const Icon(
          Icons.delete_outline,
          size: 18,
          color: AppColors.secondaryTextAccessible,
        ),
        label: Text(
          'Remove',
          style: const TextStyle(
            fontSize: 12,
            color: AppColors.secondaryTextAccessible,
          ),
          semanticsLabel: removeSemanticsLabel,
        ),
      );
      if (compact) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            providerHeader,
            Align(alignment: Alignment.centerRight, child: removeAction),
          ],
        );
      }
      return Row(
        crossAxisAlignment: CrossAxisAlignment.center,
        children: [
          Expanded(child: providerHeader),
          const SizedBox(width: 4),
          removeAction,
        ],
      );
    },
  );

  Widget _subtotalRow(double? estimatedPrice) => Column(
    crossAxisAlignment: CrossAxisAlignment.stretch,
    children: [
      const Divider(height: 20, color: AppColors.border),
      Wrap(
        alignment: WrapAlignment.spaceBetween,
        crossAxisAlignment: WrapCrossAlignment.center,
        spacing: 8,
        runSpacing: 4,
        children: [
          const Text(
            'Subtotal',
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: AppColors.secondaryTextAccessible,
            ),
          ),
          if (estimatedPrice != null)
            FeastaPriceText(
              amount: estimatedPrice,
              semanticLabel:
                  'Saved estimate: ${FeastaPriceFormatter.format(estimatedPrice, symbol: '')} Philippine pesos.',
            )
          else
            const Text(
              'Price unavailable',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.secondaryTextAccessible,
              ),
            ),
        ],
      ),
    ],
  );

  Widget _deletingCardSkeleton({required String label}) => Semantics(
    label: label,
    liveRegion: true,
    child: Card(
      key: const ValueKey('event_list_deleting_skeleton'),
      margin: const EdgeInsets.symmetric(vertical: 8),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const FeastaSkeleton(width: 36, height: 36, borderRadius: 18),
                const SizedBox(width: 10),
                const Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      FeastaSkeleton(width: 130, height: 14, borderRadius: 999),
                      SizedBox(height: 6),
                      FeastaSkeleton(width: 180, height: 11, borderRadius: 999),
                    ],
                  ),
                ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: const Text(
                    'Removing…',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            const Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                FeastaSkeleton(width: 76, height: 76, borderRadius: 12),
                SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      FeastaSkeleton(width: 160, height: 14, borderRadius: 999),
                      SizedBox(height: 8),
                      FeastaSkeleton(width: 110, height: 11, borderRadius: 999),
                      SizedBox(height: 6),
                      FeastaSkeleton(width: 140, height: 11, borderRadius: 999),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            const Divider(color: AppColors.border, height: 1),
            const SizedBox(height: 12),
            const Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                FeastaSkeleton(width: 64, height: 13, borderRadius: 999),
                FeastaSkeleton(width: 84, height: 16, borderRadius: 999),
              ],
            ),
            const SizedBox(height: 12),
            const FeastaSkeleton(
              width: double.infinity,
              height: 44,
              borderRadius: 999,
            ),
          ],
        ),
      ),
    ),
  );

  Widget _readOnlyCard(
    Map<String, dynamic> entry,
    EventListController controller,
    EventListAuthSession session,
  ) {
    final name = entry['name'] as String;
    final identity = entry['identity'] as String;
    if (_clearingList || _deletingKeys.contains(identity)) {
      return _deletingCardSkeleton(
        label: _clearingList ? 'Clearing Event List' : 'Removing $name',
      );
    }
    final providerName = entry['providerName'] as String;
    final kind = entry['kind'] as String;
    final imageUrl = entry['imageUrl'] as String?;
    final estimatedPrice = (entry['estimatedPrice'] as num?)?.toDouble();

    return Card(
      margin: const EdgeInsets.symmetric(vertical: 8),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _providerTopRow(
              providerName: providerName,
              kind: kind,
              removeSemanticsLabel: 'Remove $name',
              onRemove: _busy || controller.saving
                  ? null
                  : () => _removeWithSkeleton(
                      identity,
                      () => controller.removeCloudEntry(identity),
                      expectedSession: session,
                    ),
            ),
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: FeastaImage.network(
                    imageUrl: imageUrl,
                    compactFallback: true,
                    description: '$name package cover',
                    height: 76,
                    width: 76,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        name,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: AppColors.mainText,
                        ),
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        'Open Web to review or edit this selection. Its full data is preserved.',
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            _subtotalRow(estimatedPrice),
            const SizedBox(height: 12),
            const SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: null,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.edit_outlined, size: 16),
                    SizedBox(width: 6),
                    Text('Edit details', style: TextStyle(fontSize: 13)),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _card(
    CustomerEventListEntry entry,
    EventListController controller,
    EventListAuthSession session, {
    required bool duplicateProvider,
  }) {
    final deleteKey = entry.identity.key;
    if (_clearingList || _deletingKeys.contains(deleteKey)) {
      return _deletingCardSkeleton(
        label: _clearingList
            ? 'Clearing Event List'
            : 'Removing ${entry.packageName}',
      );
    }
    final reviewResult = _review!.resultFor(entry);
    final reviewMessage = reviewResult.status.message.trim();
    final showReviewStatus =
        reviewMessage.isNotEmpty &&
        reviewMessage != 'Latest package details verified';
    final latestPrice = reviewResult.latestPrice;
    final hasPriceChange =
        latestPrice != null && reviewResult.priceChanged(entry);
    final displayPrice = entry.configuration == null
        ? entry.estimatedPrice
        : entry.configuration!.estimatedTotal;

    final actionBlocked =
        entry.kind != 'catering_package' ||
        controller.saving ||
        controller.error != null ||
        controller.cloudError != null ||
        _busy ||
        _checkingPhoneForBooking ||
        (_customization?.busy ?? true);

    final bookingBlocked =
        actionBlocked ||
        duplicateProvider ||
        _savingQuantityKeys.isNotEmpty ||
        (controller.cloudActive && !controller.cloudServerConfirmed);
    final readiness = _providerReadiness[entry.providerId];
    final config = entry.configuration;
    final showDropOffStepper =
        entry.kind == 'catering_package' &&
        config != null &&
        config.canAdjustDropOffQuantity &&
        !controller.isGuestPlanning;

    return Card(
      margin: const EdgeInsets.symmetric(vertical: 8),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _providerTopRow(
              providerName: entry.providerName,
              kind: entry.kind,
              removeSemanticsLabel: 'Remove ${entry.packageName}',
              onRemove: _busy
                  ? null
                  : () => _removeWithSkeleton(
                      deleteKey,
                      () {
                        _customization?.invalidate(identity: entry.identity);
                        return controller.removePackage(entry.identity);
                      },
                      expectedSession: session,
                    ),
            ),
            if (readiness != null &&
                readiness.status != MobileProviderReadinessStatus.unknown) ...[
              const SizedBox(height: 6),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                decoration: BoxDecoration(
                  color: readiness.isBlocked
                      ? const Color(0xFFFEF2F2)
                      : AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  readiness.label,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: readiness.isBlocked
                        ? const Color(0xFFB91C1C)
                        : AppColors.primaryStrong,
                  ),
                ),
              ),
            ],
            const SizedBox(height: 12),
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: FeastaImage.network(
                    imageUrl: entry.imageUrl,
                    compactFallback: true,
                    description: '${entry.packageName} package cover',
                    height: 76,
                    width: 76,
                  ),
                ),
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
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: AppColors.mainText,
                        ),
                      ),
                      EventListConfigurationSummary(
                        key: ValueKey(entry.identity.key),
                        entry: entry,
                        compact: true,
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (showDropOffStepper) ...[
              const SizedBox(height: 10),
              DropOffQuantityStepper(
                quantity: config.effectiveOrderQuantity,
                maxQuantity: config.dropOffOrderLimit,
                packageName: entry.packageName,
                disabled: _busy || controller.saving,
                saving: _savingQuantityKeys.contains(entry.identity.key),
                onChanged: (nextQty) => _scheduleDropOffQuantityChange(
                  entry,
                  nextQty,
                  controller,
                  session,
                ),
              ),
            ],
            if (showReviewStatus || hasPriceChange) ...[
              const SizedBox(height: 10),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (showReviewStatus)
                      Semantics(
                        liveRegion: true,
                        child: Text(
                          reviewMessage,
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.secondaryTextAccessible,
                          ),
                        ),
                      ),
                    if (hasPriceChange) ...[
                      if (showReviewStatus) const SizedBox(height: 6),
                      const Text(
                        'Updated listed estimate',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: AppColors.mainText,
                        ),
                      ),
                      FeastaPriceText(
                        amount: latestPrice,
                        semanticLabel:
                            'Updated listed estimate: ${FeastaPriceFormatter.format(latestPrice, symbol: '')} Philippine pesos.',
                      ),
                      const Text(
                        'The listed price has changed. Final pricing and availability require confirmation.',
                        style: TextStyle(
                          fontSize: 12,
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ],
                    if (reviewMessage != 'Checking latest package details')
                      Align(
                        alignment: Alignment.centerLeft,
                        child: TextButton.icon(
                          onPressed: () {
                            if (session == controller.authentication.session) {
                              _review?.refresh(only: entry.identity);
                            }
                          },
                          icon: const Icon(Icons.refresh, size: 16),
                          label: const Text(
                            'Refresh details',
                            style: TextStyle(fontSize: 12),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ],
            _subtotalRow(displayPrice),
            const SizedBox(height: 12),
            if (duplicateProvider) ...[
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: const Color(0xFFFFFBEB),
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(color: const Color(0xFFFDE68A)),
                ),
                child: Text(
                  'Keep one package from ${entry.providerName} to request a booking.',
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: Color(0xFF92400E),
                  ),
                ),
              ),
              const SizedBox(height: 8),
            ],
            if (entry.configuration != null && !controller.isGuestPlanning) ...[
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(double.infinity, 46),
                    shape: const StadiumBorder(),
                  ),
                  onPressed: bookingBlocked
                      ? null
                      : () => _openPackageFlow(
                          entry,
                          controller,
                          session,
                          openReviewOnLoad: true,
                        ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Flexible(
                        child: Text(
                          'Review & Request Booking',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                          ),
                          semanticsLabel:
                              'Review & Request Booking: ${entry.packageName}',
                        ),
                      ),
                      const SizedBox(width: 6),
                      const Icon(Icons.arrow_forward_rounded, size: 16),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton(
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(double.infinity, 42),
                    shape: const StadiumBorder(),
                  ),
                  onPressed: actionBlocked
                      ? null
                      : () => _openPackageFlow(
                          entry,
                          controller,
                          session,
                          openReviewOnLoad: false,
                        ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(Icons.edit_outlined, size: 16),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          'Edit details',
                          style: const TextStyle(fontSize: 13),
                          semanticsLabel: 'Edit details: ${entry.packageName}',
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ] else ...[
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(double.infinity, 46),
                    shape: const StadiumBorder(),
                  ),
                  onPressed: actionBlocked
                      ? null
                      : () => _openPackageFlow(
                          entry,
                          controller,
                          session,
                          openReviewOnLoad: false,
                        ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        entry.configuration == null
                            ? Icons.event_note_outlined
                            : Icons.edit_outlined,
                        size: 16,
                      ),
                      const SizedBox(width: 6),
                      Flexible(
                        child: Text(
                          entry.configuration == null
                              ? 'Set Event Details'
                              : 'Edit details',
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w700,
                          ),
                          semanticsLabel:
                              '${entry.configuration == null ? 'Set Event Details' : 'Edit details'}: ${entry.packageName}',
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            if (_customization?.selectedKey == entry.identity.key) ...[
              const SizedBox(height: 8),
              if (_customization!.verifying)
                Semantics(
                  liveRegion: true,
                  excludeSemantics: true,
                  label: 'Checking current package: ${entry.packageName}',
                  child: const Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      LinearProgressIndicator(),
                      SizedBox(height: 4),
                      Text('Checking current package\u2026'),
                    ],
                  ),
                ),
              if (_customization!.message != null)
                Semantics(
                  liveRegion: true,
                  child: Text(_customization!.message!),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

int _cloudProviderCount(EventListController controller) {
  final entries =
      (controller.cloudDocument?.toJson()['entries'] as List?) ?? const [];
  return entries
      .whereType<Map>()
      .map((entry) => entry['providerId'])
      .whereType<String>()
      .where((id) => id.trim().isNotEmpty)
      .toSet()
      .length;
}

Widget _eventListEstimatedTotalCard({
  required BuildContext context,
  required List<double?> prices,
  required bool cloudVerified,
  int platformCommissionRateBps = defaultPlatformCommissionRateBps,
}) {
  final known = prices
      .whereType<double>()
      .where((price) => price.isFinite && price >= 0)
      .toList();

  final complete = known.length == prices.length;
  final subtotal = known.fold<double>(0, (sum, price) => sum + price);
  final estimatedServiceFee = complete && subtotal > 0
      ? customerFeastaServiceFeeEstimatePesos(
          subtotal,
          rateBps: platformCommissionRateBps,
        )
      : null;
  final totalWithFee = estimatedServiceFee != null
      ? (customerEstimatedTotalWithServiceFeePesos(
              subtotal,
              rateBps: platformCommissionRateBps,
            ) ??
            subtotal)
      : subtotal;

  final label = known.isEmpty
      ? 'Estimate unavailable'
      : complete
      ? 'Estimated Event Total'
      : 'Partial estimate';

  final amount = known.isEmpty
      ? 'Estimate unavailable'
      : FeastaPriceFormatter.format(totalWithFee);

  return Card(
    margin: const EdgeInsets.only(top: 8),
    child: Padding(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (estimatedServiceFee != null) ...[
            _eventListSummaryRow(
              context,
              label: 'Service subtotal',
              value: FeastaPriceFormatter.format(subtotal),
            ),
            const SizedBox(height: 6),
            _eventListSummaryRow(
              context,
              label:
                  'Estimated FEASTA service fee (${formatPlatformCommissionRatePercent(platformCommissionRateBps)})',
              value: '+${FeastaPriceFormatter.format(estimatedServiceFee)}',
            ),
            const Divider(height: 20, color: AppColors.border),
          ],
          Text(
            label,
            style: Theme.of(context).textTheme.titleMedium?.copyWith(
              fontWeight: FontWeight.w700,
              color: AppColors.primary,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            amount,
            style: Theme.of(context).textTheme.headlineSmall?.copyWith(
              fontWeight: FontWeight.w800,
              color: AppColors.primary,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            known.isEmpty
                ? 'Saved selections do not have a usable price estimate.'
                : complete
                ? 'Planning estimate across saved providers. Each provider is requested and paid separately.'
                : 'Some saved selections have unavailable prices.',
            style: const TextStyle(
              fontSize: 12,
              color: AppColors.secondaryTextAccessible,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            cloudVerified
                ? 'Final prices and availability are confirmed before you send your request.'
                : 'Waiting for server confirmation of your saved Event List.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    ),
  );
}

Widget _eventListSummaryRow(
  BuildContext context, {
  required String label,
  required String value,
}) {
  return LayoutBuilder(
    builder: (context, constraints) {
      final stacked =
          constraints.maxWidth < 300 ||
          MediaQuery.textScalerOf(context).scale(13) > 20;
      const labelStyle = TextStyle(
        fontSize: 13,
        color: AppColors.secondaryTextAccessible,
      );
      const valueStyle = TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: AppColors.mainText,
      );
      if (stacked) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: labelStyle),
            const SizedBox(height: 2),
            Text(value, style: valueStyle),
          ],
        );
      }
      return Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label, style: labelStyle)),
          const SizedBox(width: 12),
          Text(value, textAlign: TextAlign.end, style: valueStyle),
        ],
      );
    },
  );
}

class _EmptyEventList extends StatelessWidget {
  const _EmptyEventList({required this.onBrowse});
  final VoidCallback onBrowse;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 48, bottom: 6),
    child: Column(
      children: [
        const ExcludeSemantics(
          child: SizedBox(
            width: 160,
            height: 148,
            child: CustomPaint(painter: _EventPlanningPainter()),
          ),
        ),
        const SizedBox(height: 20),
        Semantics(
          header: true,
          child: const Text(
            'Your Event List is Empty',
            textAlign: TextAlign.center,
            style: TextStyle(
              fontSize: 22,
              fontWeight: FontWeight.w700,
              color: AppColors.primary,
            ),
          ),
        ),
        const SizedBox(height: 10),
        const Text(
          'Save packages and providers to start planning your event.',
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 15,
            height: 1.6,
            color: AppColors.secondaryTextAccessible,
          ),
        ),
        const SizedBox(height: 22),
        const Wrap(
          alignment: WrapAlignment.center,
          spacing: 16,
          children: [Text('0 saved packages'), Text('0 saved providers')],
        ),
        const SizedBox(height: 10),
        Wrap(
          alignment: WrapAlignment.center,
          spacing: 10,
          runSpacing: 10,
          children: [
            _metric(Icons.inventory_2_outlined, '0 Packages'),
            _metric(Icons.soup_kitchen_outlined, '0 Providers'),
          ],
        ),
      ],
    ),
  );

  Widget _metric(IconData icon, String label) => OutlinedButton.icon(
    onPressed: onBrowse,
    icon: Icon(icon, size: 19),
    label: Text(label),
    style: OutlinedButton.styleFrom(
      backgroundColor: AppColors.surface,
      foregroundColor: AppColors.primary,
      side: const BorderSide(color: AppColors.primary, width: 1.4),
      minimumSize: const Size(136, 46),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
    ),
  );
}

class _EventPlanningPainter extends CustomPainter {
  const _EventPlanningPainter();
  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 160, size.height / 148);
    final ink = Paint()
      ..color = AppColors.primary
      ..strokeWidth = 1.8;
    void box(Rect rect, double radius, Color fill, Color border) {
      final shape = RRect.fromRectAndRadius(rect, Radius.circular(radius));
      canvas.drawRRect(shape, Paint()..color = fill);
      canvas.drawRRect(
        shape,
        Paint()
          ..color = border
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.7,
      );
    }

    box(
      const Rect.fromLTWH(30, 21, 82, 108),
      5,
      AppColors.surface,
      AppColors.borderStrong,
    );
    box(
      const Rect.fromLTWH(36, 27, 70, 96),
      2,
      AppColors.background,
      AppColors.border,
    );
    final clip = Path()
      ..moveTo(53, 33)
      ..lineTo(53, 23)
      ..quadraticBezierTo(53, 17, 64, 17)
      ..cubicTo(64, 3, 81, 3, 81, 17)
      ..quadraticBezierTo(91, 17, 91, 23)
      ..lineTo(91, 33)
      ..close();
    canvas.drawPath(clip, Paint()..color = AppColors.primarySubtleStrong);
    canvas.drawPath(
      clip,
      Paint()
        ..color = ink.color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.8,
    );
    canvas.drawCircle(const Offset(72.5, 15), 2.5, ink);
    for (var i = 0; i < 4; i++) {
      final y = 46.0 + i * 17;
      box(
        Rect.fromLTWH(46, y, 10, 10),
        1,
        i > 1 ? AppColors.primarySubtleStrong : AppColors.surface,
        ink.color,
      );
      canvas.drawLine(
        Offset(64, y + 5),
        Offset(96, y + 5),
        Paint()
          ..color = AppColors.borderStrong
          ..strokeWidth = 1.7,
      );
      if (i < 2) {
        canvas.drawPath(
          Path()
            ..moveTo(48, y + 3)
            ..lineTo(51, y + 6)
            ..lineTo(59, y - 3),
          Paint()
            ..color = ink.color
            ..style = PaintingStyle.stroke
            ..strokeWidth = 1.8,
        );
      }
    }
    final roof = Path()
      ..moveTo(86, 105)
      ..lineTo(112, 82)
      ..lineTo(139, 105)
      ..close();
    canvas.drawPath(roof, Paint()..color = AppColors.primarySubtleStrong);
    canvas.drawPath(
      roof,
      Paint()
        ..color = ink.color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.8,
    );
    box(
      const Rect.fromLTWH(92, 105, 41, 25),
      1,
      AppColors.primarySubtle,
      ink.color,
    );
    for (final x in [92.0, 102.0, 112.0, 122.0]) {
      canvas.drawPath(
        Path()
          ..moveTo(x, 106)
          ..quadraticBezierTo(x + 5, 116, x + 10, 106),
        Paint()
          ..color = ink.color
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1.5,
      );
    }
    final opening = Path()
      ..moveTo(99, 130)
      ..lineTo(112, 110)
      ..lineTo(126, 130)
      ..close();
    canvas.drawPath(opening, Paint()..color = AppColors.primarySubtleStrong);
    canvas.drawPath(
      opening,
      Paint()
        ..color = ink.color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5,
    );
    canvas.drawLine(
      const Offset(92, 105),
      const Offset(80, 131),
      Paint()
        ..color = AppColors.borderStrong
        ..strokeWidth = 1.5,
    );
    canvas.drawLine(
      const Offset(133, 105),
      const Offset(145, 131),
      Paint()
        ..color = AppColors.borderStrong
        ..strokeWidth = 1.5,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _EventPlanningPainter oldDelegate) => false;
}
