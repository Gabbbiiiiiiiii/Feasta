import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../core/constants/status_constants.dart';
import '../../shared/models/feasta_models.dart';

final RegExp _safeReviewDocumentIdPattern = RegExp(r'^[A-Za-z0-9_-]{1,160}$');

bool isSafeReviewDocumentId(String value) =>
    _safeReviewDocumentIdPattern.hasMatch(value.trim());

/// Deterministic review document ID matching backend `canonicalReviewId`
/// (`functions/src/content/review-domain.ts`) and web
/// `canonicalCustomerReviewId` (`customer-booking-service.ts`).
String canonicalCustomerReviewId(String providerRequestId, String customerId) {
  final digest = sha256.convert(
    utf8.encode('${providerRequestId.trim()}\u0000${customerId.trim()}'),
  );
  return 'review_$digest';
}

/// Customer-safe descriptor for a completed, unreviewed provider service.
class CompletedReviewPromptItem {
  const CompletedReviewPromptItem({
    required this.bookingId,
    required this.bookingCode,
    required this.providerRequestId,
    required this.providerId,
    required this.providerName,
    required this.serviceName,
    required this.eventType,
    this.eventDate,
    this.completedAt,
  });

  final String bookingId;
  final String bookingCode;
  final String providerRequestId;
  final String providerId;
  final String providerName;
  final String serviceName;
  final String eventType;
  final DateTime? eventDate;
  final DateTime? completedAt;
}

/// Sorts completed, non-deleted bookings with canonical provider requests
/// newest-completed first so the most recent completed event is prompted first.
List<BookingModel> sortCompletedBookingsForReviewPrompt(
  Iterable<BookingModel> bookings,
) {
  final eligible = bookings
      .where(
        (booking) =>
            booking.status == BookingStatus.completed &&
            booking.lifecycleData['isDeleted'] != true &&
            booking.providerRequestIds.any((id) => isSafeReviewDocumentId(id)),
      )
      .toList();

  eligible.sort((a, b) {
    final aTime =
        a.completedAt ??
        a.updatedAt ??
        a.eventDate ??
        a.createdAt ??
        DateTime.fromMillisecondsSinceEpoch(0);
    final bTime =
        b.completedAt ??
        b.updatedAt ??
        b.eventDate ??
        b.createdAt ??
        DateTime.fromMillisecondsSinceEpoch(0);
    final timeCompare = bTime.compareTo(aTime);
    if (timeCompare != 0) return timeCompare;
    return b.id.compareTo(a.id);
  });

  return eligible;
}

/// Tracks handled (dismissed or submitted) completed-event review prompts per
/// customer account and prevents duplicate concurrent dialogs across screens.
class CustomerReviewPromptStore {
  CustomerReviewPromptStore();

  static final CustomerReviewPromptStore shared = CustomerReviewPromptStore();

  static const String _keyPrefix = 'feasta:completed_review_prompt_handled:';
  static const int _maxStoredIds = 100;

  final Map<String, Set<String>> _sessionHandledByUid = <String, Set<String>>{};
  bool _promptActive = false;

  bool get isPromptActive => _promptActive;

  bool tryAcquirePrompt() {
    if (_promptActive) return false;
    _promptActive = true;
    return true;
  }

  void releasePrompt() {
    _promptActive = false;
  }

  Future<Set<String>> handledIds(String uid) async {
    final normalizedUid = uid.trim();
    if (normalizedUid.isEmpty) return const <String>{};

    final combined = <String>{
      ...(_sessionHandledByUid[normalizedUid] ?? const <String>{}),
    };

    try {
      final prefs = await SharedPreferences.getInstance();
      final stored = prefs.getStringList('$_keyPrefix$normalizedUid');
      if (stored != null) {
        for (final id in stored) {
          final trimmed = id.trim();
          if (trimmed.isNotEmpty) {
            combined.add(trimmed);
          }
        }
      }
    } catch (_) {
      // Ignore storage errors and keep session-level suppression active.
    }

    return combined;
  }

  Future<void> markHandled(String uid, String providerRequestId) {
    return markManyHandled(uid, <String>[providerRequestId]);
  }

  Future<void> markManyHandled(
    String uid,
    Iterable<String> providerRequestIds,
  ) async {
    final normalizedUid = uid.trim();
    if (normalizedUid.isEmpty) return;

    final additions = providerRequestIds
        .map((id) => id.trim())
        .where((id) => id.isNotEmpty)
        .toList(growable: false);
    if (additions.isEmpty) return;

    final sessionSet = _sessionHandledByUid.putIfAbsent(
      normalizedUid,
      () => <String>{},
    );
    sessionSet.addAll(additions);

    try {
      final prefs = await SharedPreferences.getInstance();
      final key = '$_keyPrefix$normalizedUid';
      final ordered = <String>[
        ...(prefs.getStringList(key) ?? const <String>[]),
      ];
      for (final id in additions) {
        ordered.remove(id);
        ordered.add(id);
      }
      final bounded = ordered.length > _maxStoredIds
          ? ordered.sublist(ordered.length - _maxStoredIds)
          : ordered;
      await prefs.setStringList(key, bounded);
    } catch (_) {
      // Ignore storage errors; in-memory suppression still protects this session.
    }
  }

  @visibleForTesting
  void resetForTesting() {
    _sessionHandledByUid.clear();
    _promptActive = false;
  }
}
