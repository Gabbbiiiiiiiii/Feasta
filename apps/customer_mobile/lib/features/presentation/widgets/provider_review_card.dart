import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_sizes.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart';

class ProviderReviewCard extends StatelessWidget {
  const ProviderReviewCard({required this.data, super.key});

  final Map<String, dynamic> data;

  @override
  Widget build(BuildContext context) {
    final explicitReviewerName =
        data['reviewerName']?.toString().trim().replaceAll(RegExp(r'\s+'), ' ') ??
        '';
    final firstName = data['customerFirstName']?.toString().trim() ?? '';
    final lastName = data['customerLastName']?.toString().trim() ?? '';

    final legacyFullName = [
      firstName,
      lastName,
    ].where((value) => value.isNotEmpty).join(' ');

    final resolvedName = explicitReviewerName.isNotEmpty
        ? explicitReviewerName
        : legacyFullName;
    final displayName = resolvedName.isEmpty ? 'Customer' : resolvedName;
    final avatarUrl = trustedReviewAvatarUrl(
      data['reviewerAvatarUrl']?.toString() ??
          data['customerAvatarUrl']?.toString() ??
          data['profileImageUrl']?.toString(),
    );
    final isVerifiedBooking = data['isVerifiedBooking'] == true;
    final initials = _reviewerInitials(
      resolvedName: resolvedName,
      firstName: firstName,
    );

    final rawRating = data['rating'];

    final rating = rawRating is num ? rawRating.toInt().clamp(0, 5) : 0;

    final comment = data['comment']?.toString().trim() ?? '';
    final providerReply = data['providerReply']?.toString().trim() ?? '';

    final dateText = formatProviderReviewDate(data['createdAt']);

    final replyDateText = formatProviderReviewDate(data['providerReplyAt']);

    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              _ReviewerAvatar(
                displayName: displayName,
                initials: initials,
                avatarUrl: avatarUrl,
              ),
              const SizedBox(width: AppSpacing.sm),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      displayName,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: AppTypography.cardTitle.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    if (isVerifiedBooking || dateText.isNotEmpty) ...[
                      const SizedBox(height: AppSpacing.xxs),
                      Wrap(
                        spacing: AppSpacing.xs,
                        runSpacing: 4,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          if (isVerifiedBooking)
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: AppColors.primarySubtle,
                                borderRadius: BorderRadius.circular(
                                  AppRadius.pill,
                                ),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(
                                    Icons.verified_rounded,
                                    size: 13,
                                    color: AppColors.primaryStrong,
                                  ),
                                  const SizedBox(width: 4),
                                  Text(
                                    'Verified booking',
                                    style: AppTypography.caption.copyWith(
                                      color: AppColors.primaryStrong,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          if (dateText.isNotEmpty)
                            Text(
                              dateText,
                              style: AppTypography.caption.copyWith(
                                color: AppColors.secondaryTextAccessible,
                              ),
                            ),
                        ],
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: AppSpacing.md),

          Semantics(
            label: '$rating out of 5 stars',
            container: true,
            child: ExcludeSemantics(
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: List.generate(
                  5,
                  (index) => Icon(
                    index < rating
                        ? Icons.star_rounded
                        : Icons.star_border_rounded,
                    size: 18,
                    color: AppColors.rating,
                  ),
                ),
              ),
            ),
          ),

          if (comment.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.sm),
            Text(
              comment,
              style: AppTypography.body.copyWith(
                color: AppColors.secondaryTextAccessible,
                height: 1.45,
              ),
            ),
          ],

          if (providerReply.isNotEmpty) ...[
            const SizedBox(height: AppSpacing.md),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.md),
              decoration: BoxDecoration(
                color: AppColors.primarySubtle,
                borderRadius: BorderRadius.circular(AppRadius.large),
                border: Border.all(
                  color: AppColors.primary.withValues(alpha: 0.18),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.storefront_rounded,
                        size: AppSizes.iconMedium,
                        color: AppColors.primaryStrong,
                      ),
                      const SizedBox(width: AppSpacing.xs),
                      Expanded(
                        child: Text(
                          'Provider response',
                          style: AppTypography.label.copyWith(
                            color: AppColors.primaryStrong,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      if (replyDateText.isNotEmpty) ...[
                        const SizedBox(width: AppSpacing.sm),
                        Flexible(
                          child: Text(
                            replyDateText,
                            textAlign: TextAlign.end,
                            style: AppTypography.caption.copyWith(
                              color: AppColors.secondaryTextAccessible,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  Text(
                    providerReply,
                    style: AppTypography.bodySmall.copyWith(
                      color: AppColors.mainText,
                      height: 1.45,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}

String formatProviderReviewDate(dynamic value) {
  if (value is! Timestamp) {
    return '';
  }

  final date = value.toDate();

  const months = <String>[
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

  return '${months[date.month - 1]} ${date.day}, ${date.year}';
}

String? trustedReviewAvatarUrl(String? raw) {
  final trimmed = raw?.trim() ?? '';
  if (trimmed.isEmpty || trimmed.length > 1024) {
    return null;
  }

  final uri = Uri.tryParse(trimmed);
  if (uri == null ||
      uri.scheme != 'https' ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasPort) {
    return null;
  }

  final host = uri.host.toLowerCase();
  final trusted =
      host == 'firebasestorage.googleapis.com' ||
      host == 'storage.googleapis.com' ||
      host == 'res.cloudinary.com' ||
      host == 'lh3.googleusercontent.com' ||
      RegExp(r'^[a-z0-9-]+\.googleusercontent\.com$').hasMatch(host);

  return trusted ? uri.toString() : null;
}

String _reviewerInitials({
  required String resolvedName,
  required String firstName,
}) {
  if (resolvedName.isEmpty) {
    return firstName.isNotEmpty ? firstName[0].toUpperCase() : 'F';
  }
  final parts = resolvedName
      .split(RegExp(r'\s+'))
      .where((part) => part.isNotEmpty)
      .toList();
  if (parts.isEmpty) return 'F';
  if (parts.length == 1) return parts.first[0].toUpperCase();
  return '${parts.first[0]}${parts.last[0]}'.toUpperCase();
}

class _ReviewerAvatar extends StatelessWidget {
  const _ReviewerAvatar({
    required this.displayName,
    required this.initials,
    required this.avatarUrl,
  });

  final String displayName;
  final String initials;
  final String? avatarUrl;

  @override
  Widget build(BuildContext context) {
    Widget fallback() => Center(
      child: Text(
        initials,
        style: AppTypography.label.copyWith(
          color: AppColors.primaryStrong,
          fontWeight: FontWeight.w900,
        ),
      ),
    );

    return Container(
      width: 44,
      height: 44,
      decoration: BoxDecoration(
        color: AppColors.primarySubtle,
        shape: BoxShape.circle,
        border: Border.all(color: AppColors.border),
      ),
      child: ClipOval(
        child: avatarUrl == null
            ? fallback()
            : Image.network(
                avatarUrl!,
                width: 44,
                height: 44,
                fit: BoxFit.cover,
                semanticLabel: '$displayName profile photo',
                errorBuilder: (_, _, _) => fallback(),
              ),
      ),
    );
  }
}
