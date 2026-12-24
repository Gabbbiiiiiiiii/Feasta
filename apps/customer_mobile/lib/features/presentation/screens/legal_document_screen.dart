import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_shadows.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart';

enum FeastaLegalDocument { termsOfService, privacyPolicy }

typedef LegalDocumentLoader =
    Future<Map<String, dynamic>?> Function(FeastaLegalDocument document);

Future<Map<String, dynamic>?> loadCurrentLegalDocument(
  FeastaLegalDocument document,
) async {
  final result = await FirebaseFunctions.instanceFor(region: 'asia-southeast1')
      .httpsCallable('getCurrentLegalAgreement')
      .call<Map<String, dynamic>>({
        'purpose': document == FeastaLegalDocument.termsOfService
            ? 'platform_terms'
            : 'privacy_notice',
      });
  final agreement = result.data['agreement'];
  return agreement is Map ? Map<String, dynamic>.from(agreement) : null;
}

class LegalDocumentScreen extends StatefulWidget {
  const LegalDocumentScreen({
    required this.document,
    this.loader = loadCurrentLegalDocument,
    super.key,
  });

  final FeastaLegalDocument document;
  final LegalDocumentLoader loader;

  @override
  State<LegalDocumentScreen> createState() => _LegalDocumentScreenState();
}

class _LegalDocumentScreenState extends State<LegalDocumentScreen> {
  late Future<Map<String, dynamic>?> _agreement;

  bool get _isTerms => widget.document == FeastaLegalDocument.termsOfService;
  String get _title => _isTerms ? 'Terms of Service' : 'Privacy Policy';

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant LegalDocumentScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.document != widget.document ||
        oldWidget.loader != widget.loader) {
      _load();
    }
  }

  void _load() {
    _agreement = Future.sync(() => widget.loader(widget.document));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        foregroundColor: AppColors.mainText,
        elevation: 0,
        scrolledUnderElevation: 0,
        leading: IconButton(
          tooltip: 'Close $_title',
          onPressed: () => Navigator.pop(context),
          icon: const Icon(Icons.close_rounded),
        ),
        title: Text(_title),
      ),
      body: SafeArea(
        child: FutureBuilder<Map<String, dynamic>?>(
          future: _agreement,
          builder: (context, snapshot) {
            if (snapshot.connectionState != ConnectionState.done) {
              return Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    FeastaLoadingIndicator(label: 'Loading $_title'),
                    const SizedBox(height: AppSpacing.md),
                    Text(
                      'Loading $_title\u2026',
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  ],
                ),
              );
            }
            final agreement = snapshot.data;
            if (snapshot.hasError || !validPublishedAgreement(agreement)) {
              return FeastaErrorState(
                title: _isTerms
                    ? 'Terms of Service are currently unavailable.'
                    : 'Privacy Policy is currently unavailable.',
                message: 'Check your connection and try again.',
                retryLabel: 'Try again',
                onRetry: () => setState(_load),
              );
            }

            final summary = agreement!['summary'];
            final hasSummary = summary is String && summary.trim().isNotEmpty;
            final effectiveDate = agreement['effectiveDate'];
            final hasEffectiveDate =
                effectiveDate is String && effectiveDate.trim().isNotEmpty;
            final sections = agreement['sections'] as List;

            return SelectionArea(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.screen,
                  AppSpacing.sm,
                  AppSpacing.screen,
                  AppSpacing.xxl,
                ),
                child: Center(
                  child: ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 720),
                    child: DecoratedBox(
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(AppRadius.card),
                        border: Border.all(color: AppColors.border),
                        boxShadow: AppShadows.card,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Padding(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: AppSpacing.sm,
                                    vertical: AppSpacing.xxs + 2,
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
                                      Icon(
                                        _isTerms
                                            ? Icons.description_outlined
                                            : Icons.privacy_tip_outlined,
                                        size: 16,
                                        color: AppColors.primary,
                                      ),
                                      const SizedBox(width: AppSpacing.xxs + 2),
                                      Text(
                                        _title,
                                        style: AppTypography.caption.copyWith(
                                          color: AppColors.primary,
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(height: AppSpacing.sm),
                                Text(
                                  agreement['name'] as String,
                                  style: AppTypography.pageTitle.copyWith(
                                    fontSize: 24,
                                  ),
                                ),
                                if (hasSummary) ...[
                                  const SizedBox(height: AppSpacing.sm),
                                  Text(
                                    summary,
                                    style: AppTypography.body.copyWith(
                                      color: AppColors.secondaryTextAccessible,
                                      height: 1.55,
                                    ),
                                  ),
                                ],
                                const SizedBox(height: AppSpacing.md),
                                Wrap(
                                  spacing: AppSpacing.xs,
                                  runSpacing: AppSpacing.xs,
                                  children: [
                                    _DocumentMetaPill(
                                      label: 'Version ${agreement['version']}',
                                    ),
                                    if (hasEffectiveDate)
                                      _DocumentMetaPill(
                                        label: 'Effective date: $effectiveDate',
                                      ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                          const Divider(height: 1, color: AppColors.border),
                          Padding(
                            padding: const EdgeInsets.all(AppSpacing.xl),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                for (var i = 0; i < sections.length; i++) ...[
                                  if (i > 0) ...[
                                    const SizedBox(height: AppSpacing.xl),
                                    const Divider(
                                      height: 1,
                                      color: AppColors.border,
                                    ),
                                    const SizedBox(height: AppSpacing.xl),
                                  ],
                                  Text(
                                    sections[i]['title'] as String,
                                    style: AppTypography.title.copyWith(
                                      fontSize: 18,
                                      height: 1.35,
                                    ),
                                  ),
                                  for (final paragraph
                                      in sections[i]['paragraphs'] as List) ...[
                                    const SizedBox(height: AppSpacing.sm),
                                    Text(
                                      paragraph as String,
                                      style: AppTypography.body.copyWith(
                                        fontSize: 15,
                                        height: 1.6,
                                        color: AppColors.mainText,
                                      ),
                                    ),
                                  ],
                                ],
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}

class _DocumentMetaPill extends StatelessWidget {
  const _DocumentMetaPill({required this.label});

  final String label;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: AppSpacing.sm,
        vertical: AppSpacing.xxs + 2,
      ),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(AppRadius.pill),
        border: Border.all(color: AppColors.border),
      ),
      child: Text(
        label,
        style: AppTypography.caption.copyWith(
          color: AppColors.secondaryTextAccessible,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

bool validPublishedAgreement(Map<String, dynamic>? document) {
  bool text(Object? value) => value is String && value.trim().isNotEmpty;
  if (document == null ||
      !text(document['version']) ||
      !text(document['name']) ||
      document['sections'] is! List) {
    return false;
  }
  final sections = document['sections'] as List;
  return sections.isNotEmpty &&
      sections.every(
        (section) =>
            section is Map &&
            text(section['title']) &&
            section['paragraphs'] is List &&
            (section['paragraphs'] as List).isNotEmpty &&
            (section['paragraphs'] as List).every(text),
      );
}
