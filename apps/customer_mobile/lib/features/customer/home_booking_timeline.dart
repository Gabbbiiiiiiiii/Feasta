import 'dart:async';
import 'package:flutter/material.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_durations.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../shared/models/feasta_models.dart';
import '../../shared/models/independent_booking.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'booking_details_screen.dart';
import 'booking_lifecycle_presentation.dart';
import 'customer_booking_presentation.dart';
import 'customer_bookings_controller.dart';
import 'customer_bookings_screen.dart';
import 'home_text_colors.dart';

/// Max upcoming-event cards shown on the home preview.
const int homeUpcomingPreviewLimit = 3;

const List<String> _shortMonths = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

const List<String> _titleMonths = [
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

const List<String> _fullMonths = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const List<String> _shortWeekdays = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

/// Display only; the device clock never advances booking status.
int homeBookingStage(String status) => switch (status) {
  'accepted' ||
  'waiting_payment' ||
  'waiting_for_down_payment' ||
  'payment_processing' => 0,
  'confirmed' => 1,
  'in_progress' => 3,
  _ => -1,
};

List<BookingModel> homeActiveBookings(
  List<BookingModel> bookings,
  DateTime now,
) {
  final active = bookings.where((b) {
    if (b.lifecycleData['isDeleted'] == true ||
        !const ['confirmed', 'in_progress'].contains(b.status)) {
      return false;
    }
    final end = scheduledBookingEnd({
      ...b.lifecycleData,
      'eventDate': b.eventDate,
      'eventTime': b.eventTime,
      'eventEndTime': b.eventEndTime,
    });
    return end == null || now.isBefore(end);
  }).toList();
  active.sort((a, b) {
    final day = (a.eventDate ?? DateTime(9999)).compareTo(
      b.eventDate ?? DateTime(9999),
    );
    if (day != 0) return day;
    final time = a.eventTime.compareTo(b.eventTime);
    return time != 0 ? time : a.id.compareTo(b.id);
  });
  return active;
}

/// First [homeUpcomingPreviewLimit] active bookings for the home strip.
List<BookingModel> homeUpcomingPreview(List<BookingModel> bookings) =>
    bookings.take(homeUpcomingPreviewLimit).toList();

/// Human-friendly event label for the home strip; never alters stored data.
String formatHomeEventType(String raw) {
  final cleaned = raw.trim().replaceAll(RegExp(r'[_\s]+'), ' ');
  if (cleaned.isEmpty) return 'Upcoming event';
  return cleaned
      .split(' ')
      .map(
        (word) =>
            word.isEmpty ? word : '${word[0].toUpperCase()}${word.substring(1)}',
      )
      .join(' ');
}

/// Converts 24-hour `HH:mm` Manila clock strings to 12-hour display format.
String formatHomeClockTime(String raw) {
  final trimmed = raw.trim();
  if (trimmed.isEmpty) return '';
  final match = RegExp(r'^([01]?\d|2[0-3]):([0-5]\d)$').firstMatch(trimmed);
  if (match == null) return trimmed;
  final hour24 = int.parse(match.group(1)!);
  final minute = match.group(2)!;
  final period = hour24 >= 12 ? 'PM' : 'AM';
  final hour12 = hour24 % 12 == 0 ? 12 : hour24 % 12;
  return '$hour12:$minute $period';
}

/// Formats a compact event time or range for the home card.
String formatHomeTimeRange(String start, String end) {
  final startLabel = formatHomeClockTime(start);
  final endLabel = formatHomeClockTime(end);
  if (startLabel.isEmpty) return endLabel;
  if (endLabel.isEmpty) return startLabel;
  return '$startLabel – $endLabel';
}

/// Display-only provider summary; never presents the first provider as the whole
/// multi-provider event.
String homeBookingProviderSummary(BookingModel booking) {
  if (booking.hasIndependentProviderAssignments) {
    try {
      final event = IndependentBooking.fromBooking(booking);
      final count = event.assignments.length;
      return count == 1 ? '1 provider' : '$count providers';
    } on FormatException {
      return 'Coordinated event';
    }
  }
  return booking.providerBusinessName.trim();
}

DateTime _toManila(DateTime value) =>
    value.toUtc().add(const Duration(hours: 8));

DateTime _manilaDayStart(DateTime value) {
  final manila = _toManila(value);
  return DateTime.utc(manila.year, manila.month, manila.day);
}

({String label, bool emphasized})? _timingCue(
  BookingModel booking,
  DateTime now,
) {
  final eventDate = booking.eventDate;
  if (eventDate == null) return null;
  final eventDay = _manilaDayStart(eventDate);
  final today = _manilaDayStart(now);
  final weekday = _shortWeekdays[eventDay.weekday - 1];
  final daysUntil = eventDay.difference(today).inDays;

  if (booking.status == 'in_progress') {
    return (
      label: eventDay.year != today.year ? '$weekday, ${eventDay.year}' : weekday,
      emphasized: false,
    );
  }
  if (daysUntil == 0) return (label: 'Today', emphasized: true);
  if (daysUntil == 1) return (label: 'Tomorrow', emphasized: true);
  if (daysUntil >= 2 && daysUntil <= 7) {
    return (label: 'In $daysUntil days', emphasized: false);
  }
  if (eventDay.year != today.year) {
    return (label: '$weekday, ${eventDay.year}', emphasized: false);
  }
  return (label: weekday, emphasized: false);
}

class HomeBookingTimeline extends StatefulWidget {
  const HomeBookingTimeline({
    required this.repository,
    this.onSeeAll,
    this.bookingsSource,
    this.nowProvider,
    super.key,
  });

  final FeastaRepository repository;
  final VoidCallback? onSeeAll;
  final CustomerBookingsSource? bookingsSource;
  final DateTime Function()? nowProvider;

  @override
  State<HomeBookingTimeline> createState() => _HomeBookingTimelineState();
}

class _HomeBookingTimelineState extends State<HomeBookingTimeline> {
  late Stream<List<BookingModel>> _bookings;
  late final ScrollController _scrollController;
  final ValueNotifier<int> _activeIndex = ValueNotifier<int>(0);
  double _snapStep = 280;
  int _previewCount = 0;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _scrollController = ScrollController()..addListener(_handleScroll);
    _load();
    _timer = Timer.periodic(const Duration(minutes: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _scrollController
      ..removeListener(_handleScroll)
      ..dispose();
    _activeIndex.dispose();
    super.dispose();
  }

  void _load() {
    _bookings = widget.repository.customerActiveBookings();
  }

  void _handleScroll() {
    if (!_scrollController.hasClients || _snapStep <= 0 || _previewCount <= 1) {
      return;
    }
    final next = (_scrollController.offset / _snapStep)
        .round()
        .clamp(0, _previewCount - 1);
    if (next != _activeIndex.value) {
      _activeIndex.value = next;
    }
  }

  void _openAllBookings() {
    final onSeeAll = widget.onSeeAll;
    if (onSeeAll != null) {
      onSeeAll();
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => Scaffold(
          backgroundColor: AppColors.background,
          appBar: AppBar(
            backgroundColor: AppColors.background,
            surfaceTintColor: Colors.transparent,
            elevation: 0,
          ),
          body: CustomerBookingsScreen(
            source: widget.bookingsSource,
            initialFilter: 'Upcoming',
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => StreamBuilder<List<BookingModel>>(
    stream: _bookings,
    builder: (context, snapshot) {
      if (snapshot.hasError) {
        return Padding(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.screen,
            AppSpacing.xs,
            AppSpacing.screen,
            AppSpacing.sm,
          ),
          child: Container(
            padding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.sm,
              vertical: AppSpacing.xs,
            ),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(color: AppColors.border),
            ),
            child: Row(
              children: [
                const Icon(
                  Icons.error_outline_rounded,
                  size: 18,
                  color: AppColors.error,
                ),
                const SizedBox(width: AppSpacing.xs),
                Expanded(
                  child: Text(
                    'Could not load upcoming events.',
                    style: AppTypography.bodySmall.copyWith(
                      color: HomeTextColors.primary,
                    ),
                  ),
                ),
                TextButton(
                  onPressed: () => setState(_load),
                  style: TextButton.styleFrom(
                    foregroundColor: AppColors.primaryStrong,
                    minimumSize: const Size(44, 44),
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                  ),
                  child: const Text(
                    'Retry',
                    style: TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
          ),
        );
      }

      final now = (widget.nowProvider ?? DateTime.now)();
      final bookings = homeActiveBookings(snapshot.data ?? const [], now);
      if (bookings.isEmpty) return const SizedBox.shrink();

      final preview = homeUpcomingPreview(bookings);
      final extraCount = bookings.length - preview.length;
      _previewCount = preview.length;
      final headerScale = MediaQuery.textScalerOf(context).scale(1);

      final titleGroup = Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Flexible(
            child: Text(
              'Upcoming events',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.title.copyWith(
                fontSize: 18,
                color: HomeTextColors.primary,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.2,
              ),
            ),
          ),
          if (bookings.length > 1) ...[
            const SizedBox(width: AppSpacing.xs),
            Container(
              key: const ValueKey('upcoming-events-count'),
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
              decoration: BoxDecoration(
                color: AppColors.primarySubtle,
                borderRadius: BorderRadius.circular(AppRadius.pill),
              ),
              child: Text(
                '${bookings.length}',
                style: AppTypography.caption.copyWith(
                  color: AppColors.primaryStrong,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
          ],
        ],
      );

      final seeAllButton = TextButton(
        onPressed: _openAllBookings,
        style: TextButton.styleFrom(
          foregroundColor: AppColors.primaryStrong,
          minimumSize: const Size(44, 44),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text('See all', style: TextStyle(fontWeight: FontWeight.w800)),
            SizedBox(width: 2),
            ExcludeSemantics(
              child: Icon(Icons.chevron_right_rounded, size: 18),
            ),
          ],
        ),
      );

      return Padding(
        padding: const EdgeInsets.only(bottom: AppSpacing.sm),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpacing.screen),
              child: headerScale >= 1.35
                  ? Wrap(
                      alignment: WrapAlignment.spaceBetween,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      spacing: AppSpacing.xs,
                      children: [titleGroup, seeAllButton],
                    )
                  : Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Expanded(child: titleGroup),
                        seeAllButton,
                      ],
                    ),
            ),
            const SizedBox(height: 4),
            if (preview.length == 1)
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: AppSpacing.screen,
                ),
                child: HomeBookingProgressCard(
                  key: ValueKey('upcoming-event-${preview.first.id}'),
                  booking: preview.first,
                  now: now,
                ),
              )
            else
              LayoutBuilder(
                builder: (context, constraints) {
                  final availableWidth =
                      constraints.maxWidth - AppSpacing.screen * 2;
                  final peekAllowance = availableWidth >= 332 ? 28.0 : 20.0;
                  final cardWidth = (availableWidth - peekAllowance).clamp(
                    220.0,
                    340.0,
                  );
                  _snapStep = cardWidth + AppSpacing.sm;
                  final textScale = MediaQuery.textScalerOf(context).scale(1);
                  final moreCardWidth = textScale >= 1.35 ? 136.0 : 112.0;

                  return Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      SingleChildScrollView(
                        key: const PageStorageKey('home-upcoming-events-rail'),
                        controller: _scrollController,
                        scrollDirection: Axis.horizontal,
                        clipBehavior: Clip.none,
                        physics: _CardSnapScrollPhysics(itemExtent: _snapStep),
                        padding: const EdgeInsets.symmetric(
                          horizontal: AppSpacing.screen,
                        ),
                        child: IntrinsicHeight(
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              for (var i = 0; i < preview.length; i++) ...[
                                if (i > 0) const SizedBox(width: AppSpacing.sm),
                                SizedBox(
                                  width: cardWidth,
                                  child: HomeBookingProgressCard(
                                    key: ValueKey(
                                      'upcoming-event-${preview[i].id}',
                                    ),
                                    booking: preview[i],
                                    now: now,
                                    availableWidth: cardWidth,
                                  ),
                                ),
                              ],
                              if (extraCount > 0) ...[
                                const SizedBox(width: AppSpacing.sm),
                                SizedBox(
                                  width: moreCardWidth,
                                  child: _UpcomingEventsMoreCard(
                                    extraCount: extraCount,
                                    onTap: _openAllBookings,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: AppSpacing.xs),
                      ExcludeSemantics(
                        child: Center(
                          child: ValueListenableBuilder<int>(
                            valueListenable: _activeIndex,
                            builder: (context, active, _) {
                              final clamped = active.clamp(
                                0,
                                preview.length - 1,
                              );
                              final duration = MediaQuery.of(context)
                                      .disableAnimations
                                  ? AppDurations.reduced
                                  : AppDurations.fast;
                              return Row(
                                key: const ValueKey(
                                  'upcoming-events-indicator',
                                ),
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  for (var i = 0; i < preview.length; i++) ...[
                                    if (i > 0) const SizedBox(width: 5),
                                    AnimatedContainer(
                                      duration: duration,
                                      curve: AppDurations.standardCurve,
                                      width: i == clamped ? 18 : 5,
                                      height: 5,
                                      decoration: BoxDecoration(
                                        color: i == clamped
                                            ? AppColors.primary
                                            : AppColors.borderStrong,
                                        borderRadius: BorderRadius.circular(
                                          AppRadius.pill,
                                        ),
                                      ),
                                    ),
                                  ],
                                ],
                              );
                            },
                          ),
                        ),
                      ),
                    ],
                  );
                },
              ),
          ],
        ),
      );
    },
  );
}

class HomeBookingProgressCard extends StatelessWidget {
  const HomeBookingProgressCard({
    required this.booking,
    this.now,
    this.availableWidth,
    super.key,
  });

  final BookingModel booking;
  final DateTime? now;
  final double? availableWidth;

  @override
  Widget build(BuildContext context) {
    final presentation = CustomerBookingPresentation(booking);
    final effectiveNow = now ?? DateTime.now();
    final isLive = booking.status == 'in_progress';
    final manilaDate = booking.eventDate == null
        ? null
        : _toManila(booking.eventDate!);
    final title = formatHomeEventType(booking.eventType);
    final cue = _timingCue(booking, effectiveNow);
    final timeRange = formatHomeTimeRange(
      booking.eventTime,
      booking.eventEndTime,
    );
    final providerSummary = homeBookingProviderSummary(booking);
    final location = booking.eventLocation.trim();
    final detailsLine = [
      if (providerSummary.isNotEmpty) providerSummary,
      if (location.isNotEmpty) location,
    ].join(' · ');

    final fullDateForSemantics = manilaDate == null
        ? null
        : '${_fullMonths[manilaDate.month - 1]} ${manilaDate.day}, ${manilaDate.year}';

    final semanticSummary = [
      title,
      presentation.label,
      if (cue != null && cue.emphasized) cue.label,
      ?fullDateForSemantics,
      if (timeRange.isNotEmpty) timeRange,
      if (detailsLine.isNotEmpty) detailsLine,
    ].join(', ');

    return Semantics(
      container: true,
      button: true,
      label: semanticSummary,
      hint: 'Opens booking details',
      child: DecoratedBox(
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(AppRadius.large),
          boxShadow: const [
            BoxShadow(
              color: Color(0x0A000000),
              blurRadius: 12,
              offset: Offset(0, 4),
            ),
          ],
        ),
        child: Material(
          color: AppColors.surface,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(AppRadius.large),
            side: BorderSide(
              color: isLive
                  ? AppColors.primary.withValues(alpha: 0.35)
                  : AppColors.border,
            ),
          ),
          child: InkWell(
            borderRadius: BorderRadius.circular(AppRadius.large),
            onTap: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => BookingDetailsScreen(bookingId: booking.id),
              ),
            ),
            child: ExcludeSemantics(
              child: Padding(
                padding: const EdgeInsets.all(AppSpacing.sm),
                child: Builder(
                  builder: (context) {
                    final textScale = MediaQuery.textScalerOf(context).scale(1);
                    final effectiveWidth =
                        availableWidth ?? MediaQuery.sizeOf(context).width;
                    final stacked = textScale >= 1.35 || effectiveWidth < 252;

                    if (stacked) {
                      return _StackedCardBody(
                        title: title,
                        manilaDate: manilaDate,
                        effectiveNow: effectiveNow,
                        isLive: isLive,
                        presentation: presentation,
                        cue: cue,
                        timeRange: timeRange,
                        detailsLine: detailsLine,
                      );
                    }

                    return Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        _EventDateBadge(
                          manilaDate: manilaDate,
                          isLive: isLive,
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            mainAxisAlignment: MainAxisAlignment.center,
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Row(
                                crossAxisAlignment: CrossAxisAlignment.center,
                                children: [
                                  Expanded(
                                    child: Text(
                                      title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppTypography.cardTitle.copyWith(
                                        fontSize: 15,
                                        color: HomeTextColors.primary,
                                        fontWeight: FontWeight.w800,
                                        height: 1.25,
                                      ),
                                    ),
                                  ),
                                  const SizedBox(width: AppSpacing.xs),
                                  _StatusPill(
                                    label: presentation.label,
                                    foreground: presentation.foreground,
                                    background: presentation.background,
                                  ),
                                ],
                              ),
                              if (cue != null || timeRange.isNotEmpty) ...[
                                const SizedBox(height: 4),
                                Row(
                                  children: [
                                    Icon(
                                      Icons.schedule_rounded,
                                      size: 13,
                                      color: cue?.emphasized == true
                                          ? AppColors.primaryStrong
                                          : HomeTextColors.secondary,
                                    ),
                                    const SizedBox(width: 4),
                                    Expanded(
                                      child: _TimingLine(
                                        cue: cue,
                                        timeRange: timeRange,
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                              if (detailsLine.isNotEmpty) ...[
                                const SizedBox(height: 3),
                                Row(
                                  children: [
                                    Icon(
                                      providerSummary.isNotEmpty
                                          ? Icons.storefront_outlined
                                          : Icons.place_outlined,
                                      size: 13,
                                      color: HomeTextColors.secondary,
                                    ),
                                    const SizedBox(width: 4),
                                    Expanded(
                                      child: Text(
                                        detailsLine,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: AppTypography.caption.copyWith(
                                          color: HomeTextColors.secondary,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ],
                          ),
                        ),
                        const SizedBox(width: AppSpacing.xxs),
                        const Icon(
                          Icons.chevron_right_rounded,
                          size: 16,
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ],
                    );
                  },
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _StackedCardBody extends StatelessWidget {
  const _StackedCardBody({
    required this.title,
    required this.manilaDate,
    required this.effectiveNow,
    required this.isLive,
    required this.presentation,
    required this.cue,
    required this.timeRange,
    required this.detailsLine,
  });

  final String title;
  final DateTime? manilaDate;
  final DateTime effectiveNow;
  final bool isLive;
  final CustomerBookingPresentation presentation;
  final ({String label, bool emphasized})? cue;
  final String timeRange;
  final String detailsLine;

  @override
  Widget build(BuildContext context) {
    final todayYear = _toManila(effectiveNow).year;
    final compactDateLabel = manilaDate == null
        ? null
        : manilaDate!.year != todayYear
        ? '${_titleMonths[manilaDate!.month - 1]} ${manilaDate!.day}, ${manilaDate!.year}'
        : '${_titleMonths[manilaDate!.month - 1]} ${manilaDate!.day}';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Wrap(
          spacing: AppSpacing.xs,
          runSpacing: AppSpacing.xxs,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            if (compactDateLabel != null)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: isLive ? AppColors.primary : AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                ),
                child: Text(
                  compactDateLabel,
                  style: AppTypography.caption.copyWith(
                    color: isLive
                        ? AppColors.primaryForeground
                        : AppColors.primaryStrong,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            _StatusPill(
              label: presentation.label,
              foreground: presentation.foreground,
              background: presentation.background,
            ),
          ],
        ),
        const SizedBox(height: AppSpacing.xs),
        Text(
          title,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: AppTypography.cardTitle.copyWith(
            color: HomeTextColors.primary,
            fontWeight: FontWeight.w800,
          ),
        ),
        if (cue != null || timeRange.isNotEmpty) ...[
          const SizedBox(height: 4),
          _TimingLine(cue: cue, timeRange: timeRange, maxLines: 2),
        ],
        if (detailsLine.isNotEmpty) ...[
          const SizedBox(height: 2),
          Text(
            detailsLine,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: AppTypography.bodySmall.copyWith(
              color: HomeTextColors.secondary,
            ),
          ),
        ],
      ],
    );
  }
}

class _EventDateBadge extends StatelessWidget {
  const _EventDateBadge({
    required this.manilaDate,
    required this.isLive,
  });

  final DateTime? manilaDate;
  final bool isLive;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minWidth: 46, minHeight: 52),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
      decoration: BoxDecoration(
        color: isLive ? AppColors.primary : AppColors.primarySubtle,
        borderRadius: BorderRadius.circular(14),
        border: isLive
            ? null
            : Border.all(color: AppColors.primarySubtleStrong),
      ),
      child: manilaDate == null
          ? Icon(
              Icons.event_available_outlined,
              size: 20,
              color: isLive ? AppColors.primaryForeground : AppColors.primary,
            )
          : Column(
              mainAxisAlignment: MainAxisAlignment.center,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  _shortMonths[manilaDate!.month - 1],
                  style: TextStyle(
                    fontSize: 10,
                    height: 1.1,
                    fontWeight: FontWeight.w800,
                    letterSpacing: 0.7,
                    color: isLive
                        ? AppColors.primaryForeground.withValues(alpha: 0.85)
                        : AppColors.accent,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  '${manilaDate!.day}',
                  style: TextStyle(
                    fontSize: 19,
                    height: 1.05,
                    fontWeight: FontWeight.w800,
                    color: isLive
                        ? AppColors.primaryForeground
                        : AppColors.primaryStrong,
                  ),
                ),
              ],
            ),
    );
  }
}

class _StatusPill extends StatelessWidget {
  const _StatusPill({
    required this.label,
    required this.foreground,
    required this.background,
  });

  final String label;
  final Color foreground;
  final Color background;

  @override
  Widget build(BuildContext context) {
    return Container(
      key: const ValueKey('booking-status-pill'),
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: background,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: foreground.withValues(alpha: 0.16)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(
              color: foreground,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 5),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: AppTypography.caption.copyWith(
                fontSize: 11,
                color: foreground,
                fontWeight: FontWeight.w700,
                height: 1.2,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _TimingLine extends StatelessWidget {
  const _TimingLine({
    required this.cue,
    required this.timeRange,
    this.maxLines = 1,
  });

  final ({String label, bool emphasized})? cue;
  final String timeRange;
  final int maxLines;

  @override
  Widget build(BuildContext context) {
    final baseStyle = AppTypography.caption.copyWith(
      color: HomeTextColors.secondary,
      fontWeight: FontWeight.w600,
    );

    if (cue == null) {
      return Text(
        timeRange,
        maxLines: maxLines,
        overflow: TextOverflow.ellipsis,
        style: baseStyle,
      );
    }

    if (timeRange.isEmpty) {
      return Text(
        cue!.label,
        maxLines: maxLines,
        overflow: TextOverflow.ellipsis,
        style: cue!.emphasized
            ? baseStyle.copyWith(
                color: AppColors.primaryStrong,
                fontWeight: FontWeight.w800,
              )
            : baseStyle,
      );
    }

    return Text.rich(
      TextSpan(
        children: [
          TextSpan(
            text: cue!.label,
            style: cue!.emphasized
                ? baseStyle.copyWith(
                    color: AppColors.primaryStrong,
                    fontWeight: FontWeight.w800,
                  )
                : baseStyle,
          ),
          TextSpan(text: ' · $timeRange', style: baseStyle),
        ],
      ),
      maxLines: maxLines,
      overflow: TextOverflow.ellipsis,
    );
  }
}

class _UpcomingEventsMoreCard extends StatelessWidget {
  const _UpcomingEventsMoreCard({
    required this.extraCount,
    required this.onTap,
  });

  final int extraCount;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: 'View $extraCount more upcoming events',
      child: Material(
        color: AppColors.primarySubtle,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(AppRadius.large),
          side: const BorderSide(color: AppColors.primarySubtleStrong),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(AppRadius.large),
          onTap: onTap,
          child: ExcludeSemantics(
            child: Padding(
              padding: const EdgeInsets.symmetric(
                horizontal: AppSpacing.sm,
                vertical: AppSpacing.sm,
              ),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 32,
                    height: 32,
                    alignment: Alignment.center,
                    decoration: const BoxDecoration(
                      color: AppColors.surface,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.arrow_forward_rounded,
                      size: 18,
                      color: AppColors.primaryStrong,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    '+$extraCount more',
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: AppTypography.caption.copyWith(
                      color: AppColors.primaryStrong,
                      fontWeight: FontWeight.w800,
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

class _CardSnapScrollPhysics extends ScrollPhysics {
  const _CardSnapScrollPhysics({required this.itemExtent, super.parent});

  final double itemExtent;

  @override
  _CardSnapScrollPhysics applyTo(ScrollPhysics? ancestor) =>
      _CardSnapScrollPhysics(
        itemExtent: itemExtent,
        parent: buildParent(ancestor),
      );

  double _targetPixels(
    ScrollMetrics position,
    Tolerance tolerance,
    double velocity,
  ) {
    var page = position.pixels / itemExtent;
    if (velocity < -tolerance.velocity) {
      page -= 0.5;
    } else if (velocity > tolerance.velocity) {
      page += 0.5;
    }
    return (page.roundToDouble() * itemExtent).clamp(
      position.minScrollExtent,
      position.maxScrollExtent,
    );
  }

  @override
  Simulation? createBallisticSimulation(
    ScrollMetrics position,
    double velocity,
  ) {
    if (itemExtent <= 0 ||
        (velocity <= 0.0 && position.pixels <= position.minScrollExtent) ||
        (velocity >= 0.0 && position.pixels >= position.maxScrollExtent)) {
      return super.createBallisticSimulation(position, velocity);
    }
    final tolerance = toleranceFor(position);
    final target = _targetPixels(position, tolerance, velocity);
    if ((target - position.pixels).abs() < 0.5) return null;
    return ScrollSpringSimulation(
      spring,
      position.pixels,
      target,
      velocity,
      tolerance: tolerance,
    );
  }

  @override
  bool get allowImplicitScrolling => false;
}
