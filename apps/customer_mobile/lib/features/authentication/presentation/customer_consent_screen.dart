import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';

import '../../presentation/screens/legal_document_screen.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart';

/// A fresh affirmative action accepts only the loaded agreement snapshots.
class CustomerConsentScreen extends StatefulWidget {
  const CustomerConsentScreen({
    required this.onAccept,
    required this.onDecline,
    this.loader = loadCurrentLegalDocument,
    this.policiesOutdated = false,
    this.policyRecoveryNotice,
    super.key,
  });
  final Future<void> Function(String termsVersion, String privacyVersion)
  onAccept;
  final Future<void> Function() onDecline;
  final LegalDocumentLoader loader;
  final bool policiesOutdated;
  final String? policyRecoveryNotice;

  @override
  State<CustomerConsentScreen> createState() => _CustomerConsentScreenState();
}

class _CustomerConsentScreenState extends State<CustomerConsentScreen> {
  late Future<List<Map<String, dynamic>?>> _documents;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void didUpdateWidget(covariant CustomerConsentScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.loader != widget.loader) _load();
  }

  void _load() {
    _terms = false;
    _privacy = false;
    _documents =
        Future.wait([
          Future.sync(() => widget.loader(FeastaLegalDocument.termsOfService)),
          Future.sync(() => widget.loader(FeastaLegalDocument.privacyPolicy)),
        ]).then(
          (documents) => documents
              .map(
                (document) => document == null
                    ? null
                    : Map<String, dynamic>.from(
                        jsonDecode(jsonEncode(document)) as Map,
                      ),
              )
              .toList(),
        );
  }

  String _loadFailure(Object? error) {
    if (error is FirebaseFunctionsException &&
        (error.code == 'permission-denied' ||
            error.code == 'unauthenticated')) {
      return 'Policy access could not be authorized. Retry or cancel sign-in. If this continues, contact support.';
    }
    return 'Current policies could not be verified. Retry or cancel sign-in.';
  }

  bool _terms = false;
  bool _privacy = false;
  bool _busy = false;

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: AppColors.background,
    appBar: AppBar(
      backgroundColor: AppColors.background,
      elevation: 0,
      scrolledUnderElevation: 0,
      title: const Text('Review agreements'),
    ),
    body: SafeArea(
      child: FutureBuilder<List<Map<String, dynamic>?>>(
        future: _documents,
        builder: (context, snapshot) {
          final documents = snapshot.data;
          final available =
              snapshot.connectionState == ConnectionState.done &&
              !snapshot.hasError &&
              documents != null &&
              documents.length == 2 &&
              documents.every(validPublishedAgreement);
          final termsVersion = available
              ? documents[0]!['version'] as String
              : null;
          final privacyVersion = available
              ? documents[1]!['version'] as String
              : null;
          return SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.screen,
              AppSpacing.sm,
              AppSpacing.screen,
              AppSpacing.xxl,
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 520),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Review and continue',
                      style: AppTypography.headline.copyWith(fontSize: 26),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'Accept FEASTA\'s current agreements to finish signing in to your customer account.',
                      style: AppTypography.bodySmall.copyWith(
                        fontSize: 15,
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                    if (widget.policyRecoveryNotice != null) ...[
                      const SizedBox(height: AppSpacing.md),
                      _ConsentNoticeBanner(
                        message: widget.policyRecoveryNotice!,
                        isError: true,
                      ),
                    ],
                    if (widget.policiesOutdated) ...[
                      const SizedBox(height: AppSpacing.md),
                      const _ConsentNoticeBanner(
                        message:
                            'Policies have changed. Review both current agreements and accept them again to continue.',
                        isError: false,
                      ),
                    ],
                    if (snapshot.connectionState != ConnectionState.done) ...[
                      const SizedBox(height: AppSpacing.xxl),
                      Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const FeastaLoadingIndicator(
                              label: 'Loading Terms and Privacy Policy',
                            ),
                            const SizedBox(height: AppSpacing.md),
                            Text(
                              'Loading Terms and Privacy Policy\u2026',
                              style: AppTypography.bodySmall.copyWith(
                                color: AppColors.secondaryTextAccessible,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    if (snapshot.connectionState == ConnectionState.done &&
                        !available) ...[
                      const SizedBox(height: AppSpacing.lg),
                      _ConsentNoticeBanner(
                        message: _loadFailure(snapshot.error),
                        isError: true,
                      ),
                      const SizedBox(height: AppSpacing.sm),
                      Align(
                        alignment: Alignment.centerLeft,
                        child: TextButton.icon(
                          onPressed: _busy ? null : () => setState(_load),
                          icon: const Icon(Icons.refresh_rounded, size: 18),
                          label: const Text('Retry policies'),
                        ),
                      ),
                    ],
                    if (available) ...[
                      const SizedBox(height: AppSpacing.lg),
                      for (var index = 0; index < documents.length; index++) ...[
                        if (index > 0) const SizedBox(height: AppSpacing.sm),
                        Material(
                          color: AppColors.surface,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(
                              AppRadius.large,
                            ),
                            side: const BorderSide(color: AppColors.border),
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(
                              AppSpacing.md,
                              AppSpacing.md,
                              AppSpacing.md,
                              AppSpacing.xs,
                            ),
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Container(
                                      width: 40,
                                      height: 40,
                                      decoration: BoxDecoration(
                                        color: AppColors.primarySubtle,
                                        borderRadius: BorderRadius.circular(
                                          AppRadius.small,
                                        ),
                                      ),
                                      child: Icon(
                                        index == 0
                                            ? Icons.description_outlined
                                            : Icons.privacy_tip_outlined,
                                        size: 20,
                                        color: AppColors.primary,
                                      ),
                                    ),
                                    const SizedBox(width: AppSpacing.sm),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            documents[index]!['name'] as String,
                                            style: AppTypography.cardTitle,
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            'Version ${index == 0 ? termsVersion : privacyVersion}',
                                            style: AppTypography.caption
                                                .copyWith(
                                                  color: AppColors
                                                      .secondaryTextAccessible,
                                                ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: AppSpacing.xxs),
                                Align(
                                  alignment: Alignment.centerLeft,
                                  child: TextButton.icon(
                                    icon: const Icon(
                                      Icons.open_in_new_rounded,
                                      size: 16,
                                    ),
                                    onPressed: _busy
                                        ? null
                                        : () {
                                            final snapshot = documents[index]!;
                                            Navigator.of(context).push(
                                              MaterialPageRoute<void>(
                                                builder: (_) =>
                                                    LegalDocumentScreen(
                                                      document:
                                                          FeastaLegalDocument
                                                              .values[index],
                                                      loader: (_) async =>
                                                          snapshot,
                                                    ),
                                              ),
                                            );
                                          },
                                    label: Text(
                                      index == 0
                                          ? 'Terms of Service'
                                          : 'Privacy Policy',
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                      const SizedBox(height: AppSpacing.lg),
                      Material(
                        color: AppColors.surface,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(AppRadius.large),
                          side: const BorderSide(color: AppColors.border),
                        ),
                        clipBehavior: Clip.antiAlias,
                        child: Column(
                          children: [
                            CheckboxListTile(
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: AppSpacing.md,
                                vertical: AppSpacing.xxs,
                              ),
                              controlAffinity: ListTileControlAffinity.leading,
                              activeColor: AppColors.primary,
                              checkboxShape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(5),
                              ),
                              title: Text(
                                'I accept the Terms of Service',
                                style: AppTypography.body.copyWith(
                                  fontSize: 15,
                                  color: AppColors.mainText,
                                ),
                              ),
                              value: _terms,
                              onChanged: _busy
                                  ? null
                                  : (value) =>
                                        setState(() => _terms = value == true),
                            ),
                            const Divider(
                              height: 1,
                              indent: AppSpacing.md,
                              endIndent: AppSpacing.md,
                              color: AppColors.border,
                            ),
                            CheckboxListTile(
                              contentPadding: const EdgeInsets.symmetric(
                                horizontal: AppSpacing.md,
                                vertical: AppSpacing.xxs,
                              ),
                              controlAffinity: ListTileControlAffinity.leading,
                              activeColor: AppColors.primary,
                              checkboxShape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(5),
                              ),
                              title: Text(
                                'I accept the Privacy Policy',
                                style: AppTypography.body.copyWith(
                                  fontSize: 15,
                                  color: AppColors.mainText,
                                ),
                              ),
                              value: _privacy,
                              onChanged: _busy
                                  ? null
                                  : (value) => setState(
                                      () => _privacy = value == true,
                                    ),
                            ),
                          ],
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.symmetric(
                          vertical: AppSpacing.md,
                        ),
                        child: Text(
                          "By selecting Agree and continue, you accept FEASTA's Terms of Service and acknowledge its Privacy Policy.",
                          textAlign: TextAlign.center,
                          style: AppTypography.bodySmall.copyWith(
                            fontSize: 13,
                            height: 1.5,
                            color: AppColors.secondaryTextAccessible,
                          ),
                        ),
                      ),
                      SizedBox(
                        height: 56,
                        child: FilledButton(
                          style: FilledButton.styleFrom(
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(
                                AppRadius.large,
                              ),
                            ),
                            textStyle: AppTypography.button,
                          ),
                          onPressed: !_terms || !_privacy || _busy
                              ? null
                              : () async {
                                  setState(() => _busy = true);
                                  try {
                                    await widget.onAccept(
                                      termsVersion!,
                                      privacyVersion!,
                                    );
                                  } catch (_) {
                                    // Unconfirmed submission failures never imply consent.
                                    if (mounted) setState(_load);
                                  } finally {
                                    if (mounted) setState(() => _busy = false);
                                  }
                                },
                          child: _busy
                              ? const SizedBox(
                                  width: 22,
                                  height: 22,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2.4,
                                    color: AppColors.primaryForeground,
                                  ),
                                )
                              : const Text('Agree and continue'),
                        ),
                      ),
                    ],
                    const SizedBox(height: AppSpacing.sm),
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () async {
                              setState(() => _busy = true);
                              try {
                                await widget.onDecline();
                              } finally {
                                if (mounted) setState(() => _busy = false);
                              }
                            },
                      child: const Text('Cancel sign-in'),
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    ),
  );
}

class _ConsentNoticeBanner extends StatelessWidget {
  const _ConsentNoticeBanner({required this.message, required this.isError});

  final String message;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    final color = isError ? AppColors.error : AppColors.warning;
    final background = isError ? AppColors.errorSubtle : AppColors.warningSubtle;

    return Semantics(
      container: true,
      liveRegion: true,
      child: Container(
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: background,
          borderRadius: BorderRadius.circular(AppRadius.medium),
          border: Border.all(color: color.withValues(alpha: 0.4)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              isError
                  ? Icons.error_outline_rounded
                  : Icons.info_outline_rounded,
              color: color,
              size: 20,
            ),
            const SizedBox(width: AppSpacing.sm),
            Expanded(
              child: Text(
                message,
                style: AppTypography.bodySmall.copyWith(
                  color: color,
                  fontWeight: FontWeight.w500,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
