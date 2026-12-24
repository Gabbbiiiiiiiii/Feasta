import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';

class DropOffQuantityStepper extends StatelessWidget {
  const DropOffQuantityStepper({
    required this.quantity,
    required this.maxQuantity,
    required this.packageName,
    required this.onChanged,
    this.disabled = false,
    this.saving = false,
    super.key,
  });

  final int quantity;
  final int maxQuantity;
  final String packageName;
  final ValueChanged<int> onChanged;
  final bool disabled;
  final bool saving;

  @override
  Widget build(BuildContext context) {
    final safeMax = maxQuantity.clamp(1, 100);
    final safeQty = quantity.clamp(1, safeMax);
    final atMin = safeQty <= 1;
    final atMax = safeQty >= safeMax;

    if (safeMax <= 1) {
      return const Text(
        'Drop-Off · 1 package max per order',
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w500,
          color: AppColors.secondaryTextAccessible,
        ),
      );
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 6,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text(
                    'Qty',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(999),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        IconButton(
                          key: ValueKey('drop_off_minus_$packageName'),
                          tooltip: 'Decrease quantity for $packageName',
                          visualDensity: VisualDensity.compact,
                          constraints: const BoxConstraints(
                            minWidth: 34,
                            minHeight: 34,
                          ),
                          padding: EdgeInsets.zero,
                          onPressed: disabled || atMin
                              ? null
                              : () => onChanged(safeQty - 1),
                          icon: const Icon(Icons.remove, size: 16),
                        ),
                        SizedBox(
                          width: 28,
                          child: Text(
                            '$safeQty',
                            key: const ValueKey('drop_off_qty_value'),
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w800,
                              color: AppColors.mainText,
                            ),
                          ),
                        ),
                        IconButton(
                          key: ValueKey('drop_off_plus_$packageName'),
                          tooltip: 'Increase quantity for $packageName',
                          visualDensity: VisualDensity.compact,
                          constraints: const BoxConstraints(
                            minWidth: 34,
                            minHeight: 34,
                          ),
                          padding: EdgeInsets.zero,
                          onPressed: disabled || atMax
                              ? null
                              : () => onChanged(safeQty + 1),
                          icon: const Icon(Icons.add, size: 16),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              Text(
                saving ? 'Saving…' : 'Drop-Off · Max $safeMax per order',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
            ],
          ),
          if (atMax) ...[
            const SizedBox(height: 4),
            Semantics(
              liveRegion: true,
              child: Text(
                'Max $safeMax packages per order reached.',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF92400E),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
