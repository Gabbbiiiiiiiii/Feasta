import 'package:flutter/material.dart';

import '../../../core/helpers/booking_preparation.dart';
import '../../../core/theme/app_colors.dart';
import '../../../shared/models/customer_event_list.dart';
import '../../../shared/models/feasta_models.dart';
import 'shared_event_details.dart';

class EventListConfigurationSummary extends StatelessWidget {
  const EventListConfigurationSummary({
    required this.entry,
    this.lookupPackage,
    this.compact = false,
    super.key,
  });

  final CustomerEventListEntry entry;
  final bool compact;
  final Future<PackageModel?> Function(String, String)? lookupPackage;

  @override
  Widget build(BuildContext context) {
    final config = entry.configuration;
    if (config == null) {
      return Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: const Color(0xFFFFFBEB),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: const Color(0xFFFDE68A)),
          ),
          child: const Text(
            'Needs event details',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w700,
              color: Color(0xFF92400E),
            ),
          ),
        ),
      );
    }

    final formattedDate = formatSharedEventDate(config.event.eventDate);
    final startClock =
        formatSharedEventClock(config.event.eventTime) ??
        config.event.eventTime;
    final endClock =
        formatSharedEventClock(config.event.eventEndTime) ??
        config.event.eventEndTime;
    final serviceLabel = preparationServiceLabels[config.serviceTier];
    final orderQty = config.effectiveOrderQuantity;
    final addOnCount = config.selectedAddOns.length;

    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 4,
                ),
                decoration: BoxDecoration(
                  color: AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(
                    color: AppColors.primary.withValues(alpha: 0.2),
                  ),
                ),
                child: const Text(
                  'Ready to review',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: AppColors.primaryStrong,
                  ),
                ),
              ),
              if (serviceLabel != null)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.background,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Text(
                    serviceLabel,
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                ),
              if (config.serviceTier == 'drop_off' && orderQty > 1)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.primarySubtle,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(
                      color: AppColors.primary.withValues(alpha: 0.25),
                    ),
                  ),
                  child: Text(
                    '×$orderQty packages',
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primaryStrong,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            '$formattedDate · $startClock–$endClock · ${config.event.guestCount} guests',
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: AppColors.mainText,
            ),
          ),
          if (config.event.eventLocation.trim().isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              config.event.eventLocation,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                fontSize: 12,
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ],
          if (addOnCount > 0) ...[
            const SizedBox(height: 3),
            Text(
              '+$addOnCount event ${addOnCount == 1 ? 'service' : 'services'} included',
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: AppColors.primaryStrong,
              ),
            ),
          ],
        ],
      ),
    );
  }
}
