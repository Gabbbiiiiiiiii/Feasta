import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/constants/firestore_collections.dart';
import '../../core/constants/status_constants.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_durations.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/feasta_models.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import '../chat/chat_screen.dart';
import '../customer/account/presentation/customer_account_management_screen.dart';
import '../customer/addon_payment_required_screen.dart';
import '../customer/booking_details_screen.dart';
import '../customer/customer_account_screen.dart';
import '../customer/customer_main_screen.dart';
import '../customer/customer_payment_history_screen.dart';
import 'announcements_screen.dart';
import 'customer_notification_destination.dart';

const Color _primary = AppColors.primary;
const Color _textPrimary = AppColors.mainText;
const Color _textSecondary = AppColors.secondaryTextAccessible;
const Color _textMuted = AppColors.secondaryText;
const Color _border = AppColors.border;
const Color _bannerSurface = Color(0xFFF2F3EC);
const Color _bannerBadgeSurface = Color(0xFFE3E6DC);
const Color _unreadCardSurface = Color(0xFFF0FAF4);
const Color _unreadPillSurface = Color(0xFFDCF3E7);
const Color _bookingChipSurface = Color(0xFFDCEBE3);
const Color _updateChipSurface = Color(0xFFE5EAEF);
const Color _updateChipForeground = Color(0xFF334155);
const Color _accountChipSurface = Color(0xFFF3EEFF);
const Color _accountChipForeground = Color(0xFF6D28D9);
const String _lastSeenAnnouncementKey = 'feasta_last_seen_announcement_id';

class NotificationInboxItem {
  final String id;
  final Map<String, dynamic> data;

  const NotificationInboxItem({required this.id, required this.data});

  factory NotificationInboxItem.fromDoc(
    QueryDocumentSnapshot<Map<String, dynamic>> doc,
  ) {
    return NotificationInboxItem(id: doc.id, data: doc.data());
  }
}

enum NotificationInboxFilter { all, unread, bookings, updates, announcements }

class NotificationsScreen extends StatefulWidget {
  final FeastaRepository? repository;
  final Stream<List<NotificationInboxItem>>? notificationsStream;
  final Stream<bool>? hasNewAnnouncementsStream;
  final Future<void> Function()? onMarkAllAsRead;
  final VoidCallback? onOpenAnnouncements;
  final VoidCallback? onOpenSettings;
  final Future<void> Function(NotificationInboxItem item)? onOpenNotification;
  final DateTime Function()? now;

  const NotificationsScreen({
    super.key,
    this.repository,
    this.notificationsStream,
    this.hasNewAnnouncementsStream,
    this.onMarkAllAsRead,
    this.onOpenAnnouncements,
    this.onOpenSettings,
    this.onOpenNotification,
    this.now,
  });

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  FeastaRepository? _lazyRepository;
  late Stream<List<NotificationInboxItem>> _notificationsStream;
  late Stream<bool> _hasNewAnnouncementsStream;

  NotificationInboxFilter _selectedFilter = NotificationInboxFilter.all;
  bool _isMarkingAll = false;
  String? _latestAnnouncementId;
  String? _lastSeenAnnouncementId;

  FeastaRepository get _repository =>
      widget.repository ?? (_lazyRepository ??= FeastaRepository());

  @override
  void initState() {
    super.initState();
    _notificationsStream = _createNotificationsStream();
    _hasNewAnnouncementsStream = _createHasNewAnnouncementsStream();
    _loadLastSeenAnnouncement();
  }

  @override
  void didUpdateWidget(covariant NotificationsScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.notificationsStream != widget.notificationsStream ||
        oldWidget.repository != widget.repository) {
      _notificationsStream = _createNotificationsStream();
    }
    if (oldWidget.hasNewAnnouncementsStream !=
        widget.hasNewAnnouncementsStream) {
      _hasNewAnnouncementsStream = _createHasNewAnnouncementsStream();
    }
  }

  Stream<List<NotificationInboxItem>> _createNotificationsStream() {
    final override = widget.notificationsStream;
    if (override != null) {
      return override;
    }

    return _repository.myNotifications().map(
      (snapshot) =>
          snapshot.docs.map(NotificationInboxItem.fromDoc).toList(),
    );
  }

  Stream<bool> _createHasNewAnnouncementsStream() {
    final override = widget.hasNewAnnouncementsStream;
    if (override != null) {
      return override;
    }

    if (FirebaseAuth.instance.currentUser == null) {
      return Stream.value(false);
    }

    return FirebaseFirestore.instance
        .collection('announcements')
        .where('status', isEqualTo: 'published')
        .where('isDeleted', isEqualTo: false)
        .where('audience', whereIn: ['everyone', 'customers'])
        .orderBy('publishedAt', descending: true)
        .limit(1)
        .snapshots()
        .map((snapshot) {
          for (final doc in snapshot.docs) {
            if (isCustomerAnnouncement(doc.data())) {
              _latestAnnouncementId = doc.id;
              return _lastSeenAnnouncementId != doc.id;
            }
          }
          _latestAnnouncementId = null;
          return false;
        })
        .handleError((_) {});
  }

  Future<void> _loadLastSeenAnnouncement() async {
    if (widget.hasNewAnnouncementsStream != null) {
      return;
    }

    try {
      final prefs = await SharedPreferences.getInstance();
      final seenId = prefs.getString(_lastSeenAnnouncementKey);
      if (!mounted) return;
      setState(() {
        _lastSeenAnnouncementId = seenId;
      });
    } catch (_) {
      // Non-blocking preference lookup.
    }
  }

  Future<void> _openAnnouncements() async {
    final latestId = _latestAnnouncementId;
    if (latestId != null && latestId != _lastSeenAnnouncementId) {
      setState(() {
        _lastSeenAnnouncementId = latestId;
      });
      try {
        final prefs = await SharedPreferences.getInstance();
        await prefs.setString(_lastSeenAnnouncementKey, latestId);
      } catch (_) {
        // Non-blocking preference write.
      }
    }

    if (!mounted) return;

    final customHandler = widget.onOpenAnnouncements;
    if (customHandler != null) {
      customHandler();
      return;
    }

    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const AnnouncementsScreen()),
    );
  }

  Future<void> _openSettings() async {
    final customHandler = widget.onOpenSettings;
    if (customHandler != null) {
      customHandler();
      return;
    }

    await Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => const AccountSettingsScreen()),
    );
  }

  Future<void> _markAllAsRead(int unreadCount) async {
    if (unreadCount == 0 || _isMarkingAll) {
      return;
    }

    setState(() {
      _isMarkingAll = true;
    });

    try {
      final customAction = widget.onMarkAllAsRead;
      if (customAction != null) {
        await customAction();
      } else {
        await _repository.markAllNotificationsAsRead();
      }

      if (!mounted) return;

      FeastaSnackbars.show(
        context,
        message: 'All notifications marked as read.',
        tone: FeastaSnackbarTone.success,
      );
    } catch (_) {
      if (!mounted) return;

      FeastaSnackbars.show(
        context,
        message: 'Unable to update notifications. Please try again.',
        tone: FeastaSnackbarTone.error,
      );
    } finally {
      if (mounted) {
        setState(() {
          _isMarkingAll = false;
        });
      }
    }
  }

  void _retryStream() {
    setState(() {
      _notificationsStream = _createNotificationsStream();
      _hasNewAnnouncementsStream = _createHasNewAnnouncementsStream();
    });
  }

  @override
  Widget build(BuildContext context) {
    final currentTime = widget.now?.call() ?? DateTime.now();

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        backgroundColor: AppColors.background,
        body: StreamBuilder<List<NotificationInboxItem>>(
          stream: _notificationsStream,
          builder: (context, snapshot) {
            final isLoading =
                snapshot.connectionState == ConnectionState.waiting &&
                !snapshot.hasData &&
                !snapshot.hasError;

            final items = [...?snapshot.data];

            items.sort((first, second) {
              final firstDate = _extractNotificationDate(first.data['createdAt']);
              final secondDate = _extractNotificationDate(
                second.data['createdAt'],
              );

              if (firstDate != null && secondDate != null) {
                return secondDate.compareTo(firstDate);
              }
              if (firstDate != null) return -1;
              if (secondDate != null) return 1;
              return 0;
            });

            final totalCount = items.length;
            final unreadCount = items
                .where((item) => item.data['isRead'] != true)
                .length;

            final visibleItems = items
                .where(
                  (item) =>
                      _matchesNotificationFilter(item.data, _selectedFilter),
                )
                .toList();

            return Column(
              children: [
                _NotificationInboxHeader(
                  unreadCount: unreadCount,
                  isMarkingAll: _isMarkingAll,
                  onBack: () {
                    Navigator.of(context).maybePop();
                  },
                  onMarkAll: () {
                    _markAllAsRead(unreadCount);
                  },
                  onSettings: _openSettings,
                ),
                Expanded(
                  child: SafeArea(
                    top: false,
                    child: Column(
                      children: [
                        StreamBuilder<bool>(
                          stream: _hasNewAnnouncementsStream,
                          initialData: false,
                          builder: (context, announcementSnapshot) {
                            final hasNew =
                                (announcementSnapshot.data ?? false) &&
                                (_latestAnnouncementId == null ||
                                    _latestAnnouncementId !=
                                        _lastSeenAnnouncementId);
                            return _OfficialAnnouncementsBanner(
                              hasNewAnnouncements: hasNew,
                              onTap: _openAnnouncements,
                            );
                          },
                        ),
                        _NotificationFilterBar(
                          selectedFilter: _selectedFilter,
                          totalCount: totalCount,
                          unreadCount: unreadCount,
                          onChanged: (filter) {
                            if (filter == _selectedFilter) return;
                            setState(() {
                              _selectedFilter = filter;
                            });
                          },
                        ),
                        Expanded(
                          child: _NotificationBody(
                            isLoading: isLoading,
                            error: snapshot.error,
                            items: visibleItems,
                            totalCount: totalCount,
                            selectedFilter: _selectedFilter,
                            repository: widget.onOpenNotification == null
                                ? _repository
                                : widget.repository,
                            onRetry: _retryStream,
                            onResetFilter: () {
                              setState(() {
                                _selectedFilter = NotificationInboxFilter.all;
                              });
                            },
                            onOpenAnnouncements: _openAnnouncements,
                            onOpenNotification: widget.onOpenNotification,
                            now: currentTime,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _NotificationInboxHeader extends StatelessWidget {
  final int unreadCount;
  final bool isMarkingAll;
  final VoidCallback onBack;
  final VoidCallback onMarkAll;
  final VoidCallback onSettings;

  const _NotificationInboxHeader({
    required this.unreadCount,
    required this.isMarkingAll,
    required this.onBack,
    required this.onMarkAll,
    required this.onSettings,
  });

  @override
  Widget build(BuildContext context) {
    final subtitle = unreadCount == 0
        ? "You're all caught up"
        : '$unreadCount unread update${unreadCount == 1 ? '' : 's'}';
    final canMarkAll = unreadCount > 0 && !isMarkingAll;

    return Container(
      width: double.infinity,
      color: _primary,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(4, 10, 4, 16),
          child: Row(
            children: [
              IconButton(
                onPressed: onBack,
                tooltip: 'Back',
                constraints: const BoxConstraints(
                  minWidth: 44,
                  minHeight: 44,
                ),
                padding: EdgeInsets.zero,
                icon: const Icon(
                  Icons.arrow_back_rounded,
                  color: AppColors.primaryForeground,
                  size: 24,
                ),
              ),
              const SizedBox(width: 2),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'Notifications',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: AppColors.primaryForeground,
                        fontSize: 20,
                        fontWeight: FontWeight.w700,
                        height: 1.15,
                        letterSpacing: -0.2,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: AppColors.primaryForeground.withValues(
                          alpha: 0.74,
                        ),
                        fontSize: 12.5,
                        fontWeight: FontWeight.w500,
                        height: 1.2,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 6),
              OutlinedButton(
                onPressed: canMarkAll ? onMarkAll : null,
                style: OutlinedButton.styleFrom(
                  foregroundColor: AppColors.primaryForeground,
                  disabledForegroundColor: AppColors.primaryForeground
                      .withValues(alpha: 0.48),
                  backgroundColor: canMarkAll
                      ? Colors.white.withValues(alpha: 0.14)
                      : Colors.white.withValues(alpha: 0.06),
                  side: BorderSide(
                    color: canMarkAll
                        ? Colors.white.withValues(alpha: 0.28)
                        : Colors.white.withValues(alpha: 0.14),
                  ),
                  minimumSize: const Size(0, 38),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 11,
                    vertical: 8,
                  ),
                  tapTargetSize: MaterialTapTargetSize.padded,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (isMarkingAll)
                      const SizedBox(
                        height: 14,
                        width: 14,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: AppColors.primaryForeground,
                        ),
                      )
                    else
                      const Icon(Icons.check_rounded, size: 16),
                    const SizedBox(width: 5),
                    Text(
                      isMarkingAll ? 'Updating…' : 'Mark all read',
                      maxLines: 1,
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        height: 1.1,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: onSettings,
                tooltip: 'Notification settings',
                constraints: const BoxConstraints(
                  minWidth: 44,
                  minHeight: 44,
                ),
                padding: EdgeInsets.zero,
                icon: const Icon(
                  Icons.settings_outlined,
                  color: AppColors.primaryForeground,
                  size: 23,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _OfficialAnnouncementsBanner extends StatelessWidget {
  final bool hasNewAnnouncements;
  final VoidCallback onTap;

  const _OfficialAnnouncementsBanner({
    required this.hasNewAnnouncements,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, AppSpacing.md, AppSpacing.md, 0),
      child: Semantics(
        button: true,
        label: hasNewAnnouncements
            ? 'Official announcements, New. FEASTA updates for everyone and customers. View.'
            : 'Official announcements. FEASTA updates for everyone and customers. View.',
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: _bannerSurface,
            borderRadius: BorderRadius.circular(AppRadius.medium),
            border: Border.all(color: _border),
            boxShadow: const [
              BoxShadow(
                color: Color(0x08000000),
                blurRadius: 10,
                offset: Offset(0, 2),
              ),
            ],
          ),
          child: Material(
            color: Colors.transparent,
            borderRadius: BorderRadius.circular(AppRadius.medium),
            child: InkWell(
              borderRadius: BorderRadius.circular(AppRadius.medium),
              onTap: onTap,
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 14,
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.campaign_outlined,
                      color: _textPrimary,
                      size: 24,
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Wrap(
                            spacing: 6,
                            runSpacing: 4,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                              Text(
                                'Official announcements',
                                style: AppTypography.cardTitle.copyWith(
                                  color: _textPrimary,
                                  fontSize: 14.5,
                                  fontWeight: FontWeight.w700,
                                  height: 1.2,
                                ),
                              ),
                              if (hasNewAnnouncements)
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 2,
                                  ),
                                  decoration: BoxDecoration(
                                    color: _bannerBadgeSurface,
                                    borderRadius: BorderRadius.circular(
                                      AppRadius.pill,
                                    ),
                                  ),
                                  child: const Text(
                                    'New',
                                    style: TextStyle(
                                      color: _textPrimary,
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      height: 1.2,
                                    ),
                                  ),
                                ),
                            ],
                          ),
                          const SizedBox(height: 3),
                          Text(
                            'FEASTA updates for everyone and customers',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: AppTypography.caption.copyWith(
                              color: _textSecondary,
                              fontSize: 12.5,
                              fontWeight: FontWeight.w500,
                              height: 1.3,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    const Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          'View',
                          style: TextStyle(
                            color: _textPrimary,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        SizedBox(width: 2),
                        Icon(
                          Icons.chevron_right_rounded,
                          color: _textPrimary,
                          size: 18,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NotificationFilterBar extends StatelessWidget {
  final NotificationInboxFilter selectedFilter;
  final int totalCount;
  final int unreadCount;
  final ValueChanged<NotificationInboxFilter> onChanged;

  const _NotificationFilterBar({
    required this.selectedFilter,
    required this.totalCount,
    required this.unreadCount,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, 14, AppSpacing.md, 10),
      child: Row(
        children: [
          _FilterPill(
            label: totalCount > 0 ? 'All ($totalCount)' : 'All',
            selected: selectedFilter == NotificationInboxFilter.all,
            onTap: () => onChanged(NotificationInboxFilter.all),
          ),
          const SizedBox(width: AppSpacing.xs),
          _FilterPill(
            label: 'Unread',
            badgeCount: unreadCount > 0 ? unreadCount : null,
            selected: selectedFilter == NotificationInboxFilter.unread,
            onTap: () => onChanged(NotificationInboxFilter.unread),
          ),
          const SizedBox(width: AppSpacing.xs),
          _FilterPill(
            label: 'Bookings',
            selected: selectedFilter == NotificationInboxFilter.bookings,
            onTap: () => onChanged(NotificationInboxFilter.bookings),
          ),
          const SizedBox(width: AppSpacing.xs),
          _FilterPill(
            label: 'Updates',
            selected: selectedFilter == NotificationInboxFilter.updates,
            onTap: () => onChanged(NotificationInboxFilter.updates),
          ),
          const SizedBox(width: AppSpacing.xs),
          _FilterPill(
            label: 'Announcements',
            selected: selectedFilter == NotificationInboxFilter.announcements,
            onTap: () => onChanged(NotificationInboxFilter.announcements),
          ),
        ],
      ),
    );
  }
}

class _FilterPill extends StatelessWidget {
  final String label;
  final int? badgeCount;
  final bool selected;
  final VoidCallback onTap;

  const _FilterPill({
    required this.label,
    this.badgeCount,
    required this.selected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final duration = MediaQuery.disableAnimationsOf(context)
        ? AppDurations.reduced
        : AppDurations.fast;

    return Semantics(
      button: true,
      selected: selected,
      child: AnimatedContainer(
        duration: duration,
        curve: AppDurations.standardCurve,
        decoration: BoxDecoration(
          color: selected ? _primary : AppColors.surface,
          borderRadius: BorderRadius.circular(AppRadius.pill),
          border: Border.all(color: selected ? _primary : _border),
        ),
        child: Material(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(AppRadius.pill),
          child: InkWell(
            borderRadius: BorderRadius.circular(AppRadius.pill),
            onTap: onTap,
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 36),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 13,
                  vertical: 7,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      label,
                      style: TextStyle(
                        color: selected
                            ? AppColors.primaryForeground
                            : _textPrimary,
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                        height: 1.15,
                      ),
                    ),
                    if (badgeCount != null) ...[
                      const SizedBox(width: 6),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6.5,
                          vertical: 1.5,
                        ),
                        decoration: BoxDecoration(
                          color: selected
                              ? Colors.white.withValues(alpha: 0.22)
                              : _unreadPillSurface,
                          borderRadius: BorderRadius.circular(AppRadius.pill),
                        ),
                        child: Text(
                          '$badgeCount',
                          style: TextStyle(
                            color: selected
                                ? AppColors.primaryForeground
                                : AppColors.success,
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            height: 1.15,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NotificationBody extends StatelessWidget {
  final bool isLoading;
  final Object? error;
  final List<NotificationInboxItem> items;
  final int totalCount;
  final NotificationInboxFilter selectedFilter;
  final FeastaRepository? repository;
  final VoidCallback onRetry;
  final VoidCallback onResetFilter;
  final VoidCallback onOpenAnnouncements;
  final Future<void> Function(NotificationInboxItem item)? onOpenNotification;
  final DateTime now;

  const _NotificationBody({
    required this.isLoading,
    required this.error,
    required this.items,
    required this.totalCount,
    required this.selectedFilter,
    required this.repository,
    required this.onRetry,
    required this.onResetFilter,
    required this.onOpenAnnouncements,
    required this.onOpenNotification,
    required this.now,
  });

  @override
  Widget build(BuildContext context) {
    if (isLoading) {
      return const FeastaListSkeleton(
        itemCount: 5,
        padding: EdgeInsets.fromLTRB(AppSpacing.md, 14, AppSpacing.md, 24),
      );
    }

    if (error != null) {
      return Center(
        child: FeastaApplicationErrorState(
          kind: FeastaErrorKind.load,
          message: 'We could not load your notifications. Please try again.',
          onRetry: onRetry,
        ),
      );
    }

    if (items.isEmpty) {
      return _buildEmptyState();
    }

    final groups = _groupNotifications(items, now: now);

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(AppSpacing.md, 4, AppSpacing.md, 24),
      itemCount: groups.length,
      itemBuilder: (context, groupIndex) {
        final group = groups[groupIndex];

        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: EdgeInsets.only(
                top: groupIndex == 0 ? 4 : 16,
                bottom: 10,
                left: 2,
              ),
              child: Text(
                group.label,
                style: const TextStyle(
                  color: _textSecondary,
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            ...group.items.map(
              (item) => Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: NotificationCard(
                  notificationId: item.id,
                  data: item.data,
                  repository: repository,
                  onTapOverride: onOpenNotification == null
                      ? null
                      : () => onOpenNotification!(item),
                  now: now,
                ),
              ),
            ),
          ],
        );
      },
    );
  }

  Widget _buildEmptyState() {
    switch (selectedFilter) {
      case NotificationInboxFilter.unread:
        return FeastaEmptyState(
          icon: Icons.mark_email_read_outlined,
          title: 'No unread notifications',
          message: "You're all caught up for now.",
          actionLabel: totalCount > 0 ? 'Show all notifications' : null,
          onAction: totalCount > 0 ? onResetFilter : null,
        );
      case NotificationInboxFilter.bookings:
        return FeastaEmptyState(
          icon: Icons.event_available_outlined,
          title: 'No booking notifications',
          message:
              'Updates about your event requests and bookings will appear here.',
          actionLabel: totalCount > 0 ? 'Show all notifications' : null,
          onAction: totalCount > 0 ? onResetFilter : null,
        );
      case NotificationInboxFilter.updates:
        return FeastaEmptyState(
          icon: Icons.notifications_none_rounded,
          title: 'No general updates',
          message:
              'Payment, message, review, and account notices will appear here.',
          actionLabel: totalCount > 0 ? 'Show all notifications' : null,
          onAction: totalCount > 0 ? onResetFilter : null,
        );
      case NotificationInboxFilter.announcements:
        return FeastaEmptyState(
          icon: Icons.campaign_outlined,
          title: 'No announcement notices here',
          message:
              'Official FEASTA updates for everyone and customers are posted in Official announcements.',
          actionLabel: 'View official announcements',
          onAction: onOpenAnnouncements,
        );
      case NotificationInboxFilter.all:
        return const FeastaEmptyState(
          icon: Icons.notifications_none_rounded,
          title: 'No notifications',
          message:
              'Booking updates, chat messages, and payment notices will appear here.',
        );
    }
  }
}

class NotificationCard extends StatefulWidget {
  final String notificationId;
  final Map<String, dynamic> data;
  final FeastaRepository? repository;
  final Future<void> Function()? onTapOverride;
  final DateTime? now;

  const NotificationCard({
    super.key,
    required this.notificationId,
    required this.data,
    this.repository,
    this.onTapOverride,
    this.now,
  });

  @override
  State<NotificationCard> createState() => _NotificationCardState();
}

class _NotificationCardState extends State<NotificationCard> {
  bool _isOpening = false;

  String get title => widget.data['title']?.toString() ?? 'Notification';

  String get message => widget.data['message']?.toString() ?? '';

  String get type => widget.data['type']?.toString() ?? NotificationType.system;

  bool get isRead => widget.data['isRead'] == true;

  DateTime? get createdAt => _extractNotificationDate(widget.data['createdAt']);

  _NotificationVisualStyle get visualStyle => _notificationVisualStyle(type);

  String get typeLabel => _notificationTypeLabel(type);

  String? get relatedCollection {
    final value = widget.data['relatedCollection']?.toString().trim();

    if (value == null || value.isEmpty) {
      return null;
    }

    return value;
  }

  String? get relatedId {
    final value = widget.data['relatedId']?.toString().trim();

    if (value == null || value.isEmpty) {
      return null;
    }

    return value;
  }

  CustomerNotificationDestination? get destination =>
      resolveCustomerNotificationDestination(
        type: type,
        relatedCollection: relatedCollection,
        relatedId: relatedId,
      );

  bool get hasDestination =>
      destination != null &&
      destination!.kind != CustomerNotificationDestinationKind.notifications;

  String get actionLabel {
    final normalizedType = type.trim().toLowerCase();
    if (normalizedType == 'special_request' || normalizedType == 'account') {
      return 'View Details';
    }
    return 'View';
  }

  Future<void> _markAsRead(BuildContext context) async {
    if (isRead) return;
    final repo = widget.repository;
    if (repo == null) return;

    try {
      await repo.markNotificationAsRead(widget.notificationId);
    } catch (_) {
      if (!context.mounted) return;

      FeastaSnackbars.show(
        context,
        message: 'Unable to update this notification.',
        tone: FeastaSnackbarTone.error,
      );
    }
  }

  bool _isMainEventCollection(String? collectionName) {
    return collectionName == FirestoreCollections.mainEvents ||
        collectionName == FirestoreCollections.bookings;
  }

  String _resolveMainEventCollection(String? collectionName) {
    if (collectionName == FirestoreCollections.bookings) {
      return FirestoreCollections.bookings;
    }

    return FirestoreCollections.mainEvents;
  }

  Future<BookingModel?> _getBookingById({
    required String bookingId,
    String? preferredCollection,
  }) async {
    final normalizedBookingId = bookingId.trim();

    if (normalizedBookingId.isEmpty) {
      return null;
    }

    final collectionsToTry = <String>[];

    if (preferredCollection != null &&
        _isMainEventCollection(preferredCollection)) {
      collectionsToTry.add(_resolveMainEventCollection(preferredCollection));
    }

    if (!collectionsToTry.contains(FirestoreCollections.mainEvents)) {
      collectionsToTry.add(FirestoreCollections.mainEvents);
    }

    if (!collectionsToTry.contains(FirestoreCollections.bookings)) {
      collectionsToTry.add(FirestoreCollections.bookings);
    }

    for (final collectionName in collectionsToTry) {
      final bookingDoc = await FirebaseFirestore.instance
          .collection(collectionName)
          .doc(normalizedBookingId)
          .get();

      if (bookingDoc.exists) {
        return BookingModel.fromDoc(bookingDoc);
      }
    }

    return null;
  }

  Future<AddonRequestModel?> _getAddonRequest(String addonRequestId) async {
    final normalizedId = addonRequestId.trim();

    if (normalizedId.isEmpty) {
      return null;
    }

    final doc = await FirebaseFirestore.instance
        .collection(FirestoreCollections.addonRequests)
        .doc(normalizedId)
        .get();

    if (!doc.exists) {
      return null;
    }

    return AddonRequestModel.fromDoc(doc);
  }

  String _resolveAddonBookingId(AddonRequestModel request) {
    final currentMainBookingId = request.currentMainBookingId.trim();

    if (currentMainBookingId.isNotEmpty) {
      return currentMainBookingId;
    }

    return request.bookingId.trim();
  }

  bool _shouldOpenAddonPayment(AddonRequestModel request) {
    final requestStatus = request.status.trim().toLowerCase();
    final paymentStatus = request.paymentStatus.trim().toLowerCase();

    final accepted =
        requestStatus == 'accepted' ||
        requestStatus == 'waiting_payment' ||
        requestStatus == 'waiting_for_payment' ||
        requestStatus == 'waiting_for_down_payment';

    final unpaid =
        paymentStatus.isEmpty ||
        paymentStatus == 'unpaid' ||
        paymentStatus == 'pending' ||
        paymentStatus == 'waiting_payment' ||
        paymentStatus == 'waiting_for_payment' ||
        paymentStatus == 'waiting_for_down_payment';

    return request.paymentRequired && accepted && unpaid;
  }

  Future<void> _openBookingNotification(
    BuildContext context, {
    required String bookingId,
    String? preferredCollection,
  }) async {
    final booking = await _getBookingById(
      bookingId: bookingId,
      preferredCollection: preferredCollection,
    );

    if (!context.mounted) return;

    if (booking == null) {
      _showMessage(context, 'Booking details could not be found.');
      return;
    }

    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => BookingDetailsScreen(bookingId: booking.id),
      ),
    );
  }

  Future<void> _openChatNotification(
    BuildContext context, {
    required String chatRoomId,
  }) async {
    final normalizedChatRoomId = chatRoomId.trim();
    if (normalizedChatRoomId.isEmpty) {
      _showMessage(context, 'Chat conversation could not be found.');
      return;
    }

    final chatRoomDoc = await FirebaseFirestore.instance
        .collection(FirestoreCollections.chatRooms)
        .doc(normalizedChatRoomId)
        .get();

    if (!context.mounted) return;

    if (!chatRoomDoc.exists) {
      _showMessage(context, 'Chat conversation could not be found.');
      return;
    }

    final data = chatRoomDoc.data();
    final currentUid = widget.repository?.currentUid ?? '';
    final isCustomer = data?['customerId']?.toString() == currentUid;
    final rawTitle = isCustomer
        ? (data?['providerBusinessName'])
        : (data?['customerName']);
    final title = rawTitle?.toString().trim();
    final providerId = data?['providerId']?.toString().trim();
    final providerLogoUrl = data?['providerLogoUrl']?.toString().trim();

    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => ChatScreen(
          chatRoomId: normalizedChatRoomId,
          chatTitle: (title != null && title.isNotEmpty) ? title : null,
          providerId: (providerId != null && providerId.isNotEmpty)
              ? providerId
              : null,
          providerLogoUrl:
              (providerLogoUrl != null && providerLogoUrl.isNotEmpty)
              ? providerLogoUrl
              : null,
          currentRole: isCustomer ? UserRoles.customer : UserRoles.provider,
          repository: widget.repository,
        ),
      ),
    );
  }

  Future<void> _openAddonNotification(
    BuildContext context, {
    required String addonRequestId,
  }) async {
    final request = await _getAddonRequest(addonRequestId);

    if (!context.mounted) return;

    if (request == null) {
      _showMessage(context, 'This add-on request could not be found.');
      return;
    }

    final currentUid = widget.repository?.currentUid.trim() ?? '';

    if (currentUid.isNotEmpty &&
        request.customerId.trim().isNotEmpty &&
        request.customerId.trim() != currentUid) {
      _showMessage(
        context,
        'This add-on request is not available for this account.',
      );
      return;
    }

    final bookingId = _resolveAddonBookingId(request);

    if (bookingId.isEmpty) {
      _showMessage(
        context,
        'The booking connected to this add-on could not be found.',
      );
      return;
    }

    final booking = await _getBookingById(bookingId: bookingId);

    if (!context.mounted) return;

    if (booking == null) {
      _showMessage(
        context,
        'The booking connected to this add-on could not be found.',
      );
      return;
    }

    if (_shouldOpenAddonPayment(request)) {
      await Navigator.of(context).push(
        MaterialPageRoute(
          builder: (_) => AddonPaymentRequiredScreen(
            booking: booking,
            addonRequest: request,
          ),
        ),
      );

      return;
    }

    await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => BookingDetailsScreen(bookingId: booking.id),
      ),
    );
  }

  void _showMessage(BuildContext context, String message) {
    if (!context.mounted) return;

    FeastaSnackbars.show(
      context,
      message: message,
      tone: FeastaSnackbarTone.neutral,
    );
  }

  Future<void> _openNotification(BuildContext context) async {
    if (_isOpening) {
      return;
    }

    setState(() {
      _isOpening = true;
    });

    try {
      final override = widget.onTapOverride;
      if (override != null) {
        await override();
        return;
      }

      await _markAsRead(context);

      if (!context.mounted) return;

      final target = destination;
      if (target == null) {
        _showMessage(
          context,
          'This notification does not have a destination yet.',
        );
        return;
      }

      switch (target.kind) {
        case CustomerNotificationDestinationKind.chatRoom:
          await _openChatNotification(context, chatRoomId: target.relatedId!);
        case CustomerNotificationDestinationKind.bookingDetail:
          await _openBookingNotification(
            context,
            bookingId: target.relatedId!,
            preferredCollection: FirestoreCollections.mainEvents,
          );
        case CustomerNotificationDestinationKind.bookingsList:
          await Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => const CustomerMainScreen(initialIndex: 2),
            ),
          );
        case CustomerNotificationDestinationKind.paymentHistory:
          await Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => const CustomerPaymentHistoryScreen(),
            ),
          );
        case CustomerNotificationDestinationKind.account:
          await Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => const CustomerAccountManagementScreen(),
            ),
          );
        case CustomerNotificationDestinationKind.notifications:
          return;
        case CustomerNotificationDestinationKind.addonRequest:
          await _openAddonNotification(
            context,
            addonRequestId: target.relatedId!,
          );
      }
    } on FirebaseException {
      if (context.mounted) {
        _showMessage(
          context,
          'We could not open this update. Please try again.',
        );
      }
    } catch (_) {
      if (context.mounted) {
        _showMessage(
          context,
          'We could not open this update. Please try again.',
        );
      }
    } finally {
      if (mounted) {
        setState(() {
          _isOpening = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final timeText = _relativeNotificationTime(createdAt, now: widget.now);
    final duration = MediaQuery.disableAnimationsOf(context)
        ? AppDurations.reduced
        : AppDurations.fast;
    final style = visualStyle;
    final unread = !isRead;

    return Semantics(
      button: true,
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(AppRadius.medium),
          boxShadow: unread
              ? const [
                  BoxShadow(
                    color: Color(0x0D003520),
                    blurRadius: 12,
                    offset: Offset(0, 4),
                  ),
                ]
              : const [
                  BoxShadow(
                    color: Color(0x0A000000),
                    blurRadius: 12,
                    offset: Offset(0, 4),
                  ),
                ],
        ),
        child: Material(
          color: unread ? _unreadCardSurface : AppColors.surface,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.medium),
            side: BorderSide(
              color: unread
                  ? AppColors.accent.withValues(alpha: 0.45)
                  : _border,
              width: unread ? 1.2 : 1,
            ),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: _isOpening
                ? null
                : () {
                    _openNotification(context);
                  },
            child: IntrinsicHeight(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  AnimatedContainer(
                    duration: duration,
                    curve: AppDurations.standardCurve,
                    width: unread ? 4 : 0,
                    color: AppColors.accent,
                  ),
                  Expanded(
                    child: Padding(
                      padding: EdgeInsets.fromLTRB(
                        unread ? 12 : 16,
                        14,
                        14,
                        14,
                      ),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            height: 44,
                            width: 44,
                            decoration: BoxDecoration(
                              color: style.surfaceColor,
                              borderRadius: BorderRadius.circular(
                                AppRadius.small,
                              ),
                            ),
                            child: _isOpening
                                ? Padding(
                                    padding: const EdgeInsets.all(12),
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2.2,
                                      color: style.foregroundColor,
                                    ),
                                  )
                                : Icon(
                                    style.icon,
                                    color: style.foregroundColor,
                                    size: 22,
                                  ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.center,
                                  children: [
                                    Expanded(
                                      child: Align(
                                        alignment: Alignment.centerLeft,
                                        child: _NotificationTypeChip(
                                          label: typeLabel,
                                          backgroundColor: style.surfaceColor,
                                          foregroundColor:
                                              style.foregroundColor,
                                        ),
                                      ),
                                    ),
                                    if (timeText.isNotEmpty || unread) ...[
                                      const SizedBox(width: 8),
                                      Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          if (timeText.isNotEmpty)
                                            Text(
                                              timeText,
                                              style: const TextStyle(
                                                color: _textMuted,
                                                fontSize: 12.5,
                                                fontWeight: FontWeight.w500,
                                              ),
                                            ),
                                          if (unread) ...[
                                            if (timeText.isNotEmpty)
                                              const SizedBox(width: 6),
                                            ExcludeSemantics(
                                              child: Container(
                                                width: 8,
                                                height: 8,
                                                decoration: const BoxDecoration(
                                                  color: AppColors.accent,
                                                  shape: BoxShape.circle,
                                                ),
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ],
                                  ],
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  title,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    color: _textPrimary,
                                    fontSize: 15.5,
                                    height: 1.25,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                if (message.isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Text(
                                    message,
                                    maxLines: 3,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: _textSecondary,
                                      fontSize: 13,
                                      height: 1.4,
                                      fontWeight: FontWeight.w400,
                                    ),
                                  ),
                                ],
                                const SizedBox(height: 12),
                                Row(
                                  children: [
                                    if (unread)
                                      Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 10,
                                          vertical: 3,
                                        ),
                                        decoration: BoxDecoration(
                                          color: _unreadPillSurface,
                                          borderRadius: BorderRadius.circular(
                                            AppRadius.pill,
                                          ),
                                        ),
                                        child: const Text(
                                          'Unread',
                                          style: TextStyle(
                                            color: AppColors.success,
                                            fontSize: 11.5,
                                            fontWeight: FontWeight.w700,
                                            height: 1.2,
                                          ),
                                        ),
                                      )
                                    else
                                      const Text(
                                        'Opened',
                                        style: TextStyle(
                                          color: _textMuted,
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w500,
                                        ),
                                      ),
                                    const Spacer(),
                                    if (hasDestination)
                                      Row(
                                        mainAxisSize: MainAxisSize.min,
                                        children: [
                                          Text(
                                            _isOpening
                                                ? 'Opening…'
                                                : actionLabel,
                                            style: const TextStyle(
                                              color: _textPrimary,
                                              fontSize: 13,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                          const SizedBox(width: 2),
                                          Icon(
                                            _isOpening
                                                ? Icons.hourglass_top_rounded
                                                : Icons.chevron_right_rounded,
                                            color: _textPrimary,
                                            size: 18,
                                          ),
                                        ],
                                      ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _NotificationTypeChip extends StatelessWidget {
  final String label;
  final Color backgroundColor;
  final Color foregroundColor;

  const _NotificationTypeChip({
    required this.label,
    required this.backgroundColor,
    required this.foregroundColor,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(AppRadius.pill),
      ),
      child: Text(
        label,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: TextStyle(
          color: foregroundColor,
          fontSize: 11.5,
          fontWeight: FontWeight.w600,
          height: 1.15,
        ),
      ),
    );
  }
}

class _NotificationVisualStyle {
  final IconData icon;
  final Color surfaceColor;
  final Color foregroundColor;

  const _NotificationVisualStyle({
    required this.icon,
    required this.surfaceColor,
    required this.foregroundColor,
  });
}

class _NotificationGroup {
  final String label;
  final List<NotificationInboxItem> items;

  const _NotificationGroup({required this.label, required this.items});
}

DateTime? _extractNotificationDate(dynamic value) {
  if (value is Timestamp) {
    return value.toDate();
  }
  if (value is DateTime) {
    return value;
  }
  return null;
}

bool _isAnnouncementNotification(Map<String, dynamic> data) {
  final type = (data['type']?.toString() ?? '').trim().toLowerCase();
  final collection = (data['relatedCollection']?.toString() ?? '')
      .trim()
      .toLowerCase();

  return type == 'announcement' ||
      type == 'promotion_activated' ||
      type == 'birthday_promotion_started' ||
      type == 'featured_provider_updated' ||
      collection == 'announcements';
}

bool _isBookingNotification(Map<String, dynamic> data) {
  final type = (data['type']?.toString() ?? '').trim().toLowerCase();
  final collection = (data['relatedCollection']?.toString() ?? '')
      .trim()
      .toLowerCase();

  if (type == NotificationType.booking ||
      type == 'cancellation_requested' ||
      type == 'cancellation_rejected' ||
      type == 'customer_cancellation_requested' ||
      type == 'provider_accepted' ||
      type == 'provider_rejected' ||
      type == 'preparation_started' ||
      type == 'in_progress' ||
      type == 'payment_default_cancelled') {
    return true;
  }

  if ((type.isEmpty || type == NotificationType.system) &&
      (collection == 'mainevents' ||
          collection == 'bookings' ||
          collection == 'providerrequests' ||
          collection == 'addonrequests')) {
    return true;
  }

  return false;
}

bool _matchesNotificationFilter(
  Map<String, dynamic> data,
  NotificationInboxFilter filter,
) {
  switch (filter) {
    case NotificationInboxFilter.all:
      return true;
    case NotificationInboxFilter.unread:
      return data['isRead'] != true;
    case NotificationInboxFilter.bookings:
      return _isBookingNotification(data);
    case NotificationInboxFilter.announcements:
      return _isAnnouncementNotification(data);
    case NotificationInboxFilter.updates:
      return !_isBookingNotification(data) &&
          !_isAnnouncementNotification(data);
  }
}

List<_NotificationGroup> _groupNotifications(
  List<NotificationInboxItem> items, {
  required DateTime now,
}) {
  final groups = <_NotificationGroup>[];

  for (final item in items) {
    final createdAt = _extractNotificationDate(item.data['createdAt']);

    final label = createdAt != null
        ? _notificationSectionLabel(createdAt, now: now)
        : 'Earlier';

    if (groups.isEmpty || groups.last.label != label) {
      groups.add(_NotificationGroup(label: label, items: [item]));
    } else {
      groups.last.items.add(item);
    }
  }

  return groups;
}

String _notificationSectionLabel(DateTime date, {required DateTime now}) {
  final today = DateTime(now.year, now.month, now.day);
  final target = DateTime(date.year, date.month, date.day);
  final dayDifference = today.difference(target).inDays;

  if (dayDifference == 0) {
    return 'Today';
  }

  if (dayDifference == 1) {
    return 'Yesterday';
  }

  if (dayDifference > 1 && dayDifference < 7) {
    return 'This week';
  }

  return '${_monthName(date.month)} ${date.year}';
}

String _relativeNotificationTime(DateTime? date, {DateTime? now}) {
  if (date == null) {
    return '';
  }

  final reference = now ?? DateTime.now();
  final difference = reference.difference(date);

  if (difference.isNegative || difference.inMinutes < 1) {
    return 'Just now';
  }

  if (difference.inMinutes < 60) {
    return '${difference.inMinutes}m ago';
  }

  if (difference.inHours < 24) {
    return '${difference.inHours}h ago';
  }

  if (difference.inDays < 7) {
    return '${difference.inDays}d ago';
  }

  return '${date.month}/${date.day}/${date.year}';
}

_NotificationVisualStyle _notificationVisualStyle(String type) {
  switch (type.trim().toLowerCase()) {
    case NotificationType.booking:
    case 'cancellation_requested':
    case 'cancellation_rejected':
    case 'customer_cancellation_requested':
    case 'provider_accepted':
    case 'provider_rejected':
    case 'preparation_started':
    case 'in_progress':
    case 'payment_default_cancelled':
      return const _NotificationVisualStyle(
        icon: Icons.event_available_outlined,
        surfaceColor: _bookingChipSurface,
        foregroundColor: _primary,
      );

    case NotificationType.payment:
    case 'refund_processing':
    case 'refund_failed':
    case 'remaining_balance_due':
    case 'remaining_balance_overdue':
    case 'remaining_balance_paid_directly':
      return const _NotificationVisualStyle(
        icon: Icons.account_balance_wallet_outlined,
        surfaceColor: AppColors.successSubtle,
        foregroundColor: AppColors.success,
      );

    case NotificationType.chat:
      return const _NotificationVisualStyle(
        icon: Icons.chat_bubble_outline_rounded,
        surfaceColor: AppColors.infoSubtle,
        foregroundColor: AppColors.info,
      );

    case NotificationType.review:
      return const _NotificationVisualStyle(
        icon: Icons.star_outline_rounded,
        surfaceColor: AppColors.warningSubtle,
        foregroundColor: AppColors.warning,
      );

    case NotificationType.verification:
    case 'account':
      return const _NotificationVisualStyle(
        icon: Icons.verified_user_outlined,
        surfaceColor: _accountChipSurface,
        foregroundColor: _accountChipForeground,
      );

    case 'announcement':
    case 'promotion_activated':
    case 'birthday_promotion_started':
    case 'featured_provider_updated':
      return const _NotificationVisualStyle(
        icon: Icons.campaign_outlined,
        surfaceColor: AppColors.primarySubtle,
        foregroundColor: _primary,
      );

    case NotificationType.system:
    default:
      return const _NotificationVisualStyle(
        icon: Icons.notifications_none_rounded,
        surfaceColor: _updateChipSurface,
        foregroundColor: _updateChipForeground,
      );
  }
}

String _notificationTypeLabel(String type) {
  switch (type.trim().toLowerCase()) {
    case NotificationType.booking:
    case 'cancellation_requested':
    case 'cancellation_rejected':
    case 'customer_cancellation_requested':
    case 'provider_accepted':
    case 'provider_rejected':
    case 'preparation_started':
    case 'in_progress':
    case 'payment_default_cancelled':
      return 'Booking';

    case NotificationType.payment:
    case 'refund_processing':
    case 'refund_failed':
    case 'remaining_balance_due':
    case 'remaining_balance_overdue':
    case 'remaining_balance_paid_directly':
      return 'Payment';

    case NotificationType.chat:
      return 'Message';

    case NotificationType.review:
      return 'Review';

    case NotificationType.verification:
    case 'account':
      return 'Account';

    case 'announcement':
    case 'promotion_activated':
    case 'birthday_promotion_started':
    case 'featured_provider_updated':
      return 'Announcement';

    case NotificationType.system:
    default:
      return 'Update';
  }
}

String _monthName(int month) {
  const names = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  if (month < 1 || month > names.length) {
    return 'Earlier';
  }

  return names[month - 1];
}
