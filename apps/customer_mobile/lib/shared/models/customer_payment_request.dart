import 'dart:convert';

import 'initial_payment_deadline.dart';
import 'offering_discount.dart';
import '../payments/booking_payment_projection.dart';
import 'package:crypto/crypto.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

enum CustomerPaymentChoice {
  minimum('minimum'),
  full('full'),
  remainingBalance('remaining_balance');

  const CustomerPaymentChoice(this.apiValue);

  final String apiValue;

  String get label {
    switch (this) {
      case CustomerPaymentChoice.minimum:
        return 'Deposit';
      case CustomerPaymentChoice.full:
        return 'Full payment';
      case CustomerPaymentChoice.remainingBalance:
        return 'Remaining balance';
    }
  }
}

class CustomerPaymentOption {
  const CustomerPaymentOption({
    required this.choice,
    required this.amountInCentavos,
    this.isCustomAmount = false,
  });

  final CustomerPaymentChoice choice;
  final int amountInCentavos;
  final bool isCustomAmount;

  double get amount => amountInCentavos / 100;
}

class CustomerBookingVat {
  const CustomerBookingVat({
    required this.taxType,
    required this.includedVatInCentavos,
    required this.grossInCentavos,
  });

  final String taxType;
  final int includedVatInCentavos;
  final int grossInCentavos;

  int get exclusiveInCentavos => grossInCentavos - includedVatInCentavos;
}

/// Display-only projection of the frozen provider-request tax evidence.
/// Null means the evidence is unavailable or inconsistent.
CustomerBookingVat? customerBookingVatFromRequest(
  Map<String, dynamic> request,
) {
  final snapshot = _map(request['financialSnapshot']);
  if (snapshot == null ||
      snapshot['schemaVersion'] != 1 ||
      snapshot['currency'] != 'PHP' ||
      snapshot['providerTaxVerificationStatus'] != 'verified') {
    return null;
  }

  final taxType = snapshot['providerTaxType'];
  if (taxType != 'vat_registered' && taxType != 'non_vat') {
    return null;
  }

  final gross = _centavos(snapshot['grossAmountInCentavos']);
  final rawAmount = request['amount'];

  if (gross == null ||
      gross <= 0 ||
      rawAmount is! num ||
      !rawAmount.isFinite ||
      rawAmount <= 0 ||
      ((rawAmount.toDouble() * 100) - gross).abs() > 0.000001) {
    return null;
  }

  final isCustomerPaid =
      snapshot['platformCommissionModel'] == 'customer_paid_flat_v1';
  final providerTaxBase = isCustomerPaid
      ? (() {
          final subtotal = _centavos(snapshot['serviceSubtotalInCentavos']);
          if (subtotal != null && subtotal > 0 && subtotal <= gross) {
            return subtotal;
          }
          final commission = _centavos(
            snapshot['platformCommissionTotalInCentavos'],
          );
          if (commission != null && commission >= 0 && commission < gross) {
            return gross - commission;
          }
          return gross;
        })()
      : gross;

  if (taxType == 'non_vat') {
    return CustomerBookingVat(
      taxType: 'non_vat',
      includedVatInCentavos: 0,
      grossInCentavos: providerTaxBase,
    );
  }

  // FEASTA's frozen 12% VAT-inclusive component policy.
  // For customer_paid_flat_v1, Provider VAT applies strictly to the provider's
  // service subtotal (never to FEASTA's customer-paid service fee).
  // BigInt preserves exact half-up centavo rounding.
  final included =
      (BigInt.from(providerTaxBase) * BigInt.from(1200) + BigInt.from(5600)) ~/
      BigInt.from(11200);

  if (included > BigInt.from(9007199254740991)) {
    return null;
  }

  return CustomerBookingVat(
    taxType: 'vat_registered',
    includedVatInCentavos: included.toInt(),
    grossInCentavos: providerTaxBase,
  );
}

/// Display-only VAT projection for a special-request price offer.
/// Uses the offer total and its frozen `pricing` snapshot, matching web.
CustomerBookingVat? customerSpecialOfferVat(Map<String, dynamic> offer) {
  final total = _centavos(offer['totalInCentavos']);
  if (total == null || total <= 0) return null;
  return customerBookingVatFromRequest({
    'amount': total / 100,
    'financialSnapshot': offer['pricing'],
  });
}

bool isCustomerPaidSpecialOffer(Map<String, dynamic> offer) {
  final pricing = _map(offer['pricing']);
  return offer['platformCommissionModel'] == 'customer_paid_flat_v1' ||
      pricing?['platformCommissionModel'] == 'customer_paid_flat_v1';
}

int? customerSpecialOfferCommissionRateBps(Map<String, dynamic> offer) {
  final pricing = _map(offer['pricing']);
  final fromPricing = _centavos(pricing?['platformCommissionRateBps']);
  if (fromPricing != null && fromPricing > 0 && fromPricing <= 10000) {
    return fromPricing;
  }
  final fromOffer = _centavos(offer['platformCommissionRateBps']);
  if (fromOffer != null && fromOffer > 0 && fromOffer <= 10000) {
    return fromOffer;
  }
  return null;
}

/// Display-only platform fee/commission from a special-request price offer.
/// Null means the fee breakdown is unavailable or inconsistent.
int? customerSpecialOfferProviderFeeInCentavos(Map<String, dynamic> offer) {
  final total = _centavos(offer['totalInCentavos']);
  final subtotal = _centavos(offer['subtotalInCentavos']);
  final pricing = _map(offer['pricing']);
  if (total == null ||
      subtotal == null ||
      subtotal <= 0 ||
      subtotal > total) {
    return null;
  }

  if (pricing != null &&
      pricing['schemaVersion'] == 1 &&
      pricing['currency'] == 'PHP' &&
      pricing['grossAmountInCentavos'] == total) {
    final fee = _centavos(pricing['platformCommissionTotalInCentavos']);
    if (fee != null && fee >= 0 && fee <= total) {
      return fee;
    }
  }

  if (isCustomerPaidSpecialOffer(offer)) {
    final fee = _centavos(offer['platformFeeInCentavos']);
    if (fee != null && fee >= 0 && subtotal + fee == total) {
      return fee;
    }
  }

  return null;
}

/// Explanation from the saved initial-payment eligibility, never device time.
/// Only server-approved versions/reasons produce customer-facing wording.
String? customerInitialPaymentExplanation(Map<String, dynamic> request) {
  final version = request['initialPaymentEligibilitySchemaVersion'];
  final value = request['initialPaymentEligibility'];
  if (value is! Map || (version != 1 && version != 2 && version != 3)) {
    return null;
  }

  if (value.keys.any((key) => key is! String)) {
    return null;
  }
  final eligibility = Map<String, dynamic>.from(value);
  if (eligibility['mode'] != 'full_only' ||
      eligibility['depositEligible'] != false ||
      eligibility['depositAllowed'] is! bool) {
    return null;
  }

  if (eligibility['reason'] == 'deposit_disabled' &&
      eligibility['depositAllowed'] == false) {
    return 'Full payment is required under the saved booking payment policy.';
  }

  if (eligibility['reason'] != 'short_notice' ||
      eligibility['depositAllowed'] != true) {
    return null;
  }

  final hours = eligibility['depositMinimumNoticeHours'];
  if (hours is! int || hours <= 0 || hours > 24 * 365) {
    return null;
  }

  if (version == 2) {
    if (hours != 72 ||
        eligibility['authorityTimeSource'] != 'booking_submission' ||
        eligibility['submittedAt'] == null ||
        eligibility['evaluatedAt'] == null) {
      return null;
    }

    return 'Full payment is required because the booking was submitted fewer than 3 days before the event.';
  }

  final amount = hours % 24 == 0 ? hours ~/ 24 : hours;
  final unit = hours % 24 == 0 ? 'day' : 'hour';
  final plural = amount == 1 ? '' : 's';

  return 'Full payment is required because fewer than $amount $unit$plural remained before the event when this booking was accepted.';
}

class CustomerArrangedPayment {
  const CustomerArrangedPayment({
    required this.schemaVersion,
    required this.id,
    required this.status,
    required this.upfront,
    required this.balance,
    required this.balanceSchedule,
    this.serviceSubtotal,
    this.platformFee,
    this.serviceDeposit,
    this.initialDue,
    this.balanceDue,
  });

  final int schemaVersion;
  final String id, status, balanceSchedule;
  final int upfront, balance;
  final int? serviceSubtotal, platformFee, serviceDeposit;
  final DateTime? initialDue, balanceDue;

  bool get isFlexible =>
      schemaVersion == 2 &&
      status == 'accepted' &&
      balanceSchedule == 'flexible';

  static CustomerArrangedPayment? fromRecord(Object? value) {
    final row = _map(value);
    if (row == null) return null;
    final id = _string(row['id']);
    final status = _string(row['status']);
    if (id == null || status == null ||
        (status != 'offered' && status != 'accepted')) {
      return null;
    }

    if (row['schemaVersion'] == 2) {
      final schedule = _string(row['balanceSchedule']);
      final serviceSubtotal = _centavos(row['serviceSubtotalInCentavos']);
      final platformFee = _centavos(row['platformFeeInCentavos']);
      final gross = _centavos(row['grossInCentavos']);
      final serviceDeposit = _centavos(row['serviceDepositInCentavos']);
      final upfront = _centavos(row['upfrontInCentavos']);
      final remaining = _centavos(row['remainingBalanceInCentavos']);
      if ((schedule != 'flexible' && schedule != 'standard') ||
          serviceSubtotal == null || serviceSubtotal < 200 ||
          platformFee == null || platformFee < 0 ||
          gross == null || gross != serviceSubtotal + platformFee ||
          serviceDeposit == null || serviceDeposit < 100 ||
          serviceSubtotal - serviceDeposit < 100 ||
          upfront == null || upfront != serviceDeposit + platformFee ||
          remaining == null || remaining != gross - upfront ||
          remaining < 100) {
        return null;
      }
      return CustomerArrangedPayment(
        schemaVersion: 2,
        id: id,
        status: status,
        upfront: upfront,
        balance: remaining,
        balanceSchedule: schedule!,
        serviceSubtotal: serviceSubtotal,
        platformFee: platformFee,
        serviceDeposit: serviceDeposit,
      );
    }

    if (row['schemaVersion'] != 1) return null;
    final upfront = _centavos(row['upfrontInCentavos']);
    final gross = _centavos(row['grossInCentavos']);
    final initialDue = _timestampDate(row['initialDueAt']);
    final balanceDue = _timestampDate(row['balanceDueAt']);
    if (upfront == null || gross == null || upfront < 100 || gross - upfront < 100 ||
        initialDue == null || balanceDue == null || !initialDue.isBefore(balanceDue)) {
      return null;
    }
    return CustomerArrangedPayment(
      schemaVersion: 1,
      id: id,
      status: status,
      upfront: upfront,
      balance: gross - upfront,
      balanceSchedule: 'standard',
      initialDue: initialDue,
      balanceDue: balanceDue,
    );
  }
}

class CustomerProviderPaymentRequest {
  const CustomerProviderPaymentRequest({
    required this.id,
    required this.mainEventId,
    required this.providerId,
    required this.providerBusinessName,
    required this.packageName,
    required this.status,
    required this.paymentStatus,
    required this.settlementStatus,
    required this.grossSettledAmountInCentavos,
    required this.outstandingAmountInCentavos,
    this.remainingBalanceStatus,
    this.remainingBalanceDueAt,
    this.remainingBalanceGraceEndsAt,
    required this.checkoutOptions,
    this.resumableProcessingOption,
    this.customPaymentMinInCentavos,
    this.customPaymentMaxInCentavos,
    this.initialPaymentDeadline,
    this.initialPaymentExplanation,
    this.initialPaymentExpired = false,
    this.initialPaymentReview = false,
    this.initialPaymentExpiredAt,
    this.serviceVat,
    this.agreedPackagePriceInCentavos,
    this.agreedTotalInCentavos,
    this.providerFeeInCentavos,
    this.commissionAccruedInCentavos,
    this.isCustomerPaidFee = false,
    this.serviceSubtotalInCentavos,
    this.platformFeeInCentavos,
    this.platformCommissionRateBps,
    this.paymentId,
    this.initialPaymentId,
    this.remainingBalancePaymentId,
    this.paidAt,
    this.deliveryIncluded = false,
    this.arrangedPayment,
    this.discountSnapshot,
    this.packagePaymentPolicy,
    this.packageFullPaymentAllowed,
    this.packageCustomAmountAllowed,
    this.packageDepositRateBps,
  });

  final String id;
  final String mainEventId;
  final String providerId;
  final String providerBusinessName;
  final String packageName;
  final String status;
  final String paymentStatus;
  final String? settlementStatus;
  final int? grossSettledAmountInCentavos;
  final int? outstandingAmountInCentavos;
  final String? remainingBalanceStatus;
  final DateTime? remainingBalanceDueAt;
  final DateTime? remainingBalanceGraceEndsAt;
  final List<CustomerPaymentOption> checkoutOptions;
  final CustomerPaymentOption? resumableProcessingOption;
  final int? customPaymentMinInCentavos;
  final int? customPaymentMaxInCentavos;
  final InitialPaymentDeadline? initialPaymentDeadline;
  final String? initialPaymentExplanation;
  final bool initialPaymentExpired;
  final bool initialPaymentReview;
  final DateTime? initialPaymentExpiredAt;
  final CustomerBookingVat? serviceVat;
  final int? agreedPackagePriceInCentavos;
  final int? agreedTotalInCentavos;
  final int? providerFeeInCentavos;
  final int? commissionAccruedInCentavos;
  final bool isCustomerPaidFee;
  final int? serviceSubtotalInCentavos;
  final int? platformFeeInCentavos;
  final int? platformCommissionRateBps;
  final String? paymentId;
  final String? initialPaymentId;
  final String? remainingBalancePaymentId;
  final DateTime? paidAt;
  final bool deliveryIncluded;
  final CustomerArrangedPayment? arrangedPayment;
  final BookingDiscountSnapshotModel? discountSnapshot;
  final String? packagePaymentPolicy;
  final bool? packageFullPaymentAllowed;
  final bool? packageCustomAmountAllowed;
  final int? packageDepositRateBps;

  CustomerPaymentOption? _optionFor(CustomerPaymentChoice choice) {
    for (final option in checkoutOptions) {
      if (option.choice == choice) return option;
    }
    return null;
  }

  CustomerPaymentOption? get minimumCheckoutOption =>
      _optionFor(CustomerPaymentChoice.minimum);

  CustomerPaymentOption? get fullCheckoutOption =>
      _optionFor(CustomerPaymentChoice.full);

  CustomerPaymentOption? get remainingBalanceCheckoutOption =>
      _optionFor(CustomerPaymentChoice.remainingBalance);

  /// Mirrors Web's customerBookingPaymentPresentation primary due option.
  CustomerPaymentOption? get primaryDueOption =>
      remainingBalanceCheckoutOption ??
      minimumCheckoutOption ??
      fullCheckoutOption;

  /// Mirrors Web's customerBookingPaymentPresentation dueLabel.
  String? get primaryDueLabel {
    if (remainingBalanceCheckoutOption != null) {
      return 'Remaining balance due';
    }
    if (minimumCheckoutOption != null) {
      return 'Minimum payment today';
    }
    if (fullCheckoutOption != null) {
      return 'Amount due now';
    }
    return null;
  }

  bool get isPaymentProcessing =>
      status == 'payment_processing' || paymentStatus == 'processing';

  bool get isOnlyFullPaymentRequired =>
      canStartCheckout &&
      checkoutOptions.length == 1 &&
      checkoutOptions.single.choice == CustomerPaymentChoice.full &&
      !canPayCustomAmount;

  bool get hasSettledPartialBalance =>
      const {'deposit_settled', 'balance_payment_processing'}
          .contains(settlementStatus) &&
      (outstandingAmountInCentavos ?? 0) > 0;

  bool get isFullySettled =>
      settlementStatus == 'fully_settled' &&
      (grossSettledAmountInCentavos ?? 0) > 0 &&
      (outstandingAmountInCentavos ?? 0) == 0;

  bool get hasAcceptedArrangement => arrangedPayment?.status == 'accepted';

  bool get canStartCheckout =>
      !initialPaymentExpired &&
      !initialPaymentReview &&
      status != 'expired' &&
      checkoutOptions.isNotEmpty;

  bool get canPayCustomAmount =>
      canStartCheckout &&
      customPaymentMinInCentavos != null &&
      customPaymentMaxInCentavos != null &&
      customPaymentMinInCentavos! > 0 &&
      customPaymentMinInCentavos! < customPaymentMaxInCentavos!;

  bool get canResumeProcessingCheckout =>
      !initialPaymentExpired &&
      !initialPaymentReview &&
      status != 'expired' &&
      resumableProcessingOption != null;

  /// Mirrors Web's initialPaymentReminderDeadline in customer-booking-initial-payment-deadline.ts.
  bool get showInitialPaymentDeadlineReminder =>
      status == 'waiting_for_down_payment' &&
      _retryPaymentStatuses.contains(paymentStatus) &&
      paidAt == null &&
      !initialPaymentReview &&
      !initialPaymentExpired &&
      (grossSettledAmountInCentavos ?? 0) <= 0 &&
      initialPaymentDeadline?.hasValidEvidence == true &&
      initialPaymentDeadline?.at != null;

  /// True when the frozen deadline has elapsed before the server worker transitions status.
  bool isInitialPaymentWindowElapsed(DateTime now) {
    final deadline = initialPaymentDeadline;
    return status == 'waiting_for_down_payment' &&
        !initialPaymentExpired &&
        !initialPaymentReview &&
        paidAt == null &&
        (grossSettledAmountInCentavos ?? 0) <= 0 &&
        deadline != null &&
        deadline.hasValidEvidence &&
        deadline.at != null &&
        !now.isBefore(deadline.at!);
  }

  /// Customer-readable receipt entry when settlement or a payment id exists.
  bool get canViewPaymentReceipt {
    const receiptStatuses = {
      'paid',
      'partially_paid',
      'partially_refunded',
      'refunded',
    };
    if (!receiptStatuses.contains(paymentStatus)) {
      return false;
    }
    return paymentReferenceIds.isNotEmpty ||
        (grossSettledAmountInCentavos != null &&
            grossSettledAmountInCentavos! > 0);
  }

  List<String> get paymentReferenceIds {
    return <String?>[
      paymentId,
      initialPaymentId,
      remainingBalancePaymentId,
    ].whereType<String>().where((value) => value.trim().isNotEmpty).toSet().toList(
      growable: false,
    );
  }

  /// Prefer trusted ledger commission; fall back to frozen quote/snapshot/platform fee.
  int? get serviceChargeInCentavos =>
      commissionAccruedInCentavos ??
      providerFeeInCentavos ??
      platformFeeInCentavos;

  factory CustomerProviderPaymentRequest.fromDoc(
    DocumentSnapshot<Map<String, dynamic>> document, {
    required String mainEventStatus,
    DateTime? now,
  }) {
    final data = document.data() ?? const <String, dynamic>{};
    final quote =
        _map(data['acceptedSpecialOffer']) ?? const <String, dynamic>{};
    final financial =
        _map(data['financialSnapshot']) ?? const <String, dynamic>{};
    final total = _centavos(quote['totalInCentavos']);
    final subtotal = _centavos(quote['subtotalInCentavos']);
    final amount = data['amount'];
    final hasQuote =
        total != null &&
        subtotal != null &&
        subtotal > 0 &&
        subtotal <= total &&
        amount is num &&
        amount.isFinite &&
        (amount * 100 - total).abs() < 0.000001;
    final commission = _centavos(
      financial['platformCommissionTotalInCentavos'],
    );
    final isCustomerPaidFee =
        financial['platformCommissionModel'] == 'customer_paid_flat_v1' ||
        data['platformCommissionModel'] == 'customer_paid_flat_v1' ||
        quote['platformCommissionModel'] == 'customer_paid_flat_v1';
    final serviceSubtotalInCentavos =
        _centavos(financial['serviceSubtotalInCentavos']) ??
        _centavos(data['serviceSubtotalInCentavos']);
    final snapshotGross = _centavos(financial['grossAmountInCentavos']);
    final amountMatchesSnapshot =
        snapshotGross != null &&
        snapshotGross > 0 &&
        amount is num &&
        amount.isFinite &&
        amount > 0 &&
        ((amount.toDouble() * 100) - snapshotGross).abs() <= 0.000001;
    final hasSnapshotFee =
        commission != null &&
        amountMatchesSnapshot &&
        commission <= snapshotGross &&
        financial['schemaVersion'] == 1 &&
        financial['currency'] == 'PHP';
    final platformFeeInCentavos =
        (hasSnapshotFee ? commission : null) ??
        (isCustomerPaidFee ? _centavos(data['platformFeeInCentavos']) : null);
    final platformCommissionRateBps =
        _centavos(financial['platformCommissionRateBps']) ??
        _centavos(data['platformCommissionRateBps']);
    final hasFee =
        hasQuote &&
        commission != null &&
        commission <= total &&
        financial['schemaVersion'] == 1 &&
        financial['currency'] == 'PHP' &&
        financial['grossAmountInCentavos'] == total;

    final status = _string(data['status']) ?? '';
    final packageTerms =
        _map(financial['packagePaymentTerms']) ??
        _map(data['packagePaymentTerms']);
    final rawPolicy = _string(packageTerms?['paymentPolicy']);
    final packagePaymentPolicy =
        rawPolicy == 'full_payment' || rawPolicy == 'deposit_then_balance'
        ? rawPolicy
        : null;
    final packageFullPaymentAllowed =
        packagePaymentPolicy == 'deposit_then_balance' &&
            packageTerms?['fullPaymentAllowed'] is bool
        ? packageTerms!['fullPaymentAllowed'] as bool
        : null;
    final packageCustomAmountAllowed =
        packagePaymentPolicy == 'deposit_then_balance' &&
            packageTerms?['customAmountAllowed'] is bool
        ? packageTerms!['customAmountAllowed'] as bool
        : null;
    final packageDepositRateBps = _centavos(packageTerms?['depositRateBps']);
    final initialPaymentExpired =
        status == 'expired' &&
        data['initialPaymentExpirationReason'] ==
            'no_attempt_original_deadline_elapsed';
    final initialPaymentReview =
        data['initialPaymentReview'] != null &&
        const {
          'accepted',
          'waiting_for_down_payment',
          'payment_processing',
        }.contains(status);

    return CustomerProviderPaymentRequest(
      id: document.id,
      mainEventId:
          _string(data['mainEventId']) ?? _string(data['bookingId']) ?? '',
      providerId: _string(data['providerId']) ?? '',
      providerBusinessName: _string(data['providerBusinessName']) ?? 'Provider',
      packageName: _string(data['packageName']) ?? 'Event service',
      status: status,
      paymentStatus: resolveCustomerProviderPaymentStatus(data),
      settlementStatus: _string(data['settlementStatus']),
      grossSettledAmountInCentavos: _centavos(
        data['grossSettledAmountInCentavos'],
      ),
      outstandingAmountInCentavos: _centavos(
        data['outstandingAmountInCentavos'],
      ),
      remainingBalanceStatus: _remainingBalanceStatus(
        data['remainingBalanceStatus'],
      ),
      remainingBalanceDueAt: _timestampDate(data['remainingBalanceDueAt']),
      remainingBalanceGraceEndsAt: _timestampDate(
        data['remainingBalanceGraceEndsAt'],
      ),
      initialPaymentDeadline: InitialPaymentDeadline.fromRecord(data),
      initialPaymentExplanation: customerInitialPaymentExplanation(data),
      initialPaymentExpired: initialPaymentExpired,
      initialPaymentReview: initialPaymentReview,
      initialPaymentExpiredAt:
          _timestampDate(data['initialPaymentExpiredAt']) ??
          _timestampDate(data['expiredAt']),
      serviceVat: customerBookingVatFromRequest(data),
      agreedPackagePriceInCentavos: hasQuote ? subtotal : null,
      agreedTotalInCentavos: hasQuote ? total : null,
      providerFeeInCentavos: hasFee
          ? commission
          : (hasQuote && isCustomerPaidFee ? platformFeeInCentavos : null),
      commissionAccruedInCentavos: _centavos(data['commissionAccruedInCentavos']),
      isCustomerPaidFee: isCustomerPaidFee,
      serviceSubtotalInCentavos: serviceSubtotalInCentavos,
      platformFeeInCentavos: platformFeeInCentavos,
      platformCommissionRateBps: platformCommissionRateBps,
      paymentId: _string(data['paymentId']),
      initialPaymentId: _string(data['initialPaymentId']),
      remainingBalancePaymentId: _string(data['remainingBalancePaymentId']),
      paidAt: _timestampDate(data['paidAt']),
      deliveryIncluded: hasQuote && quote['deliveryIncluded'] == true,
      arrangedPayment: CustomerArrangedPayment.fromRecord(data['arrangedPaymentOffer']),
      discountSnapshot: BookingDiscountSnapshotModel.fromRecord(data['discountSnapshot']),
      packagePaymentPolicy: packagePaymentPolicy,
      packageFullPaymentAllowed: packageFullPaymentAllowed,
      packageCustomAmountAllowed: packageCustomAmountAllowed,
      packageDepositRateBps: packageDepositRateBps,
      checkoutOptions: _checkoutOptions(
        data,
        providerRequestId: document.id,
        mainEventStatus: mainEventStatus,
        now: now ?? DateTime.now(),
      ),
      resumableProcessingOption: _resumableProcessingOption(
        data,
        providerRequestId: document.id,
        mainEventStatus: mainEventStatus,
        now: now ?? DateTime.now(),
      ),
      customPaymentMinInCentavos: _customPaymentBounds(
        data,
        providerRequestId: document.id,
        mainEventStatus: mainEventStatus,
        now: now ?? DateTime.now(),
      )?.minInCentavos,
      customPaymentMaxInCentavos: _customPaymentBounds(
        data,
        providerRequestId: document.id,
        mainEventStatus: mainEventStatus,
        now: now ?? DateTime.now(),
      )?.maxInCentavos,
    );
  }
}

const _remainingBalanceStatuses = <String>{
  'not_applicable',
  'not_due',
  'due_soon',
  'due',
  'grace_period',
  'overdue',
  'paid',
  'cancelled',
};

String? _remainingBalanceStatus(dynamic value) {
  final normalized = _string(value);

  if (normalized == null || !_remainingBalanceStatuses.contains(normalized)) {
    return null;
  }

  return normalized;
}

DateTime? _timestampDate(dynamic value) {
  if (value is Timestamp) {
    return value.toDate();
  }

  if (value is DateTime) {
    return value;
  }

  if (value is String) {
    return DateTime.tryParse(value);
  }

  return null;
}

const _retryPaymentStatuses = <String>{
  'unpaid',
  'pending',
  'failed',
  'expired',
};

enum _InitialEligibility { invalid, minimumOrFull, minimumOnly, fullOnly }

// Read the frozen server decision; amounts and the checkout clock never grant
// deposit permission. Legacy means all three canonical fields are absent/null.
_InitialEligibility _initialPaymentEligibility(Map<String, dynamic> request) {
  final version = request['initialPaymentEligibilitySchemaVersion'];
  if (version == null &&
      request['initialPaymentEligibility'] == null &&
      request['bookingPaymentPolicySnapshot'] == null) {
    return _InitialEligibility.minimumOrFull;
  }
  final data = _map(request['initialPaymentEligibility']);
  final submissionBased = version == 2 || version == 3;
  if ((!submissionBased && version != 1) || data == null) {
    return _InitialEligibility.invalid;
  }
  final mode = data['mode'];
  final reason = data['reason'];
  final hours = _centavos(data['depositMinimumNoticeHours']);
  final isDepositMode = mode == 'minimum_or_full' || mode == 'minimum_only';
  if ((!isDepositMode && mode != 'full_only') ||
      data['depositEligible'] != isDepositMode ||
      data['depositAllowed'] is! bool ||
      !const {
        'deposit_eligible',
        'package_full_payment',
        'deposit_disabled',
        'short_notice',
      }.contains(reason) ||
      (reason == 'deposit_eligible') != data['depositEligible'] ||
      ((reason == 'deposit_eligible' || reason == 'short_notice') &&
          data['depositAllowed'] != true) ||
      (reason == 'deposit_disabled' && data['depositAllowed'] != false) ||
      (version != 3 &&
          reason != 'package_full_payment' &&
          (hours == null || hours <= 0 || hours > 24 * 365)) ||
      (submissionBased &&
          (data['authorityTimeSource'] != 'booking_submission' ||
              data['submittedAt'] == null ||
              data['evaluatedAt'] == null)) ||
      (version == 2 && data['depositMinimumNoticeHours'] != 72) ||
      (version == 3 &&
          (data['depositMinimumNoticeHours'] != null ||
              reason == 'short_notice'))) {
    return _InitialEligibility.invalid;
  }
  final arrangement = CustomerArrangedPayment.fromRecord(request['arrangedPaymentOffer']);
  if (arrangement?.status == 'accepted') {
    final terms = arrangement!;
    final snapshot = _map(request['financialSnapshot']);
    if (!submissionBased || data['depositAllowed'] != true || snapshot == null ||
        snapshot['requiredUpfrontAmountInCentavos'] != terms.upfront ||
        snapshot['remainingBalanceInCentavos'] != terms.balance ||
        snapshot['grossAmountInCentavos'] != terms.upfront + terms.balance) {
      return _InitialEligibility.invalid;
    }
    if (terms.schemaVersion == 2 &&
        snapshot['platformCommissionModel'] == 'customer_paid_flat_v1' &&
        (snapshot['serviceSubtotalInCentavos'] != terms.serviceSubtotal ||
            snapshot['platformCommissionTotalInCentavos'] != terms.platformFee)) {
      return _InitialEligibility.invalid;
    }
    final packageTerms = _map(snapshot['packagePaymentTerms']);
    if (packageTerms?['paymentPolicy'] == 'deposit_then_balance' &&
        packageTerms?['fullPaymentAllowed'] == false) {
      return _InitialEligibility.minimumOnly;
    }
    return _InitialEligibility.minimumOrFull;
  }
  return mode == 'minimum_or_full'
      ? _InitialEligibility.minimumOrFull
      : mode == 'minimum_only'
      ? _InitialEligibility.minimumOnly
      : _InitialEligibility.fullOnly;
}

String _paymentId(String requestId, CustomerPaymentChoice choice) =>
    'payment_${sha256.convert(utf8.encode('provider-request:$requestId:payment-choice:${choice.apiValue}:v1')).toString().substring(0, 32)}';

// Checkout projection of Web's remaining-balance enforcement. The callable
// remains authoritative, including when a device clock or saved view is stale.
bool _balanceEnforcementBlocksActions(
  Map<String, dynamic> request,
  DateTime now,
) {
  final version = request['remainingBalanceTimingSchemaVersion'];
  final enforcement = _map(request['remainingBalanceEnforcement']);
  if (version == 3) {
    final event = _timestampDate(request['eventStartAt']);
    final due = _timestampDate(request['remainingBalanceDueAt']);
    final hard = _timestampDate(request['hardPaymentDeadlineAt']);
    final prep = _timestampDate(request['preparationStartsAt']);
    final policy = _map(request['bookingLifecyclePolicySnapshot']);
    final arrangement = CustomerArrangedPayment.fromRecord(request['arrangedPaymentOffer']);
    final standardDue = event?.subtract(const Duration(hours: 48));
    final expectedDue =
        arrangement?.schemaVersion == 1 && arrangement?.status == 'accepted'
            ? arrangement!.balanceDue
            : standardDue;
    if (event == null ||
        due == null ||
        hard == null ||
        prep == null ||
        request['balanceDueHoursBeforeEvent'] != 48 ||
        due != expectedDue ||
        due.isAfter(standardDue!) ||
        hard != due.add(const Duration(hours: 24)) ||
        prep != event.subtract(const Duration(hours: 24)) ||
        policy == null ||
        policy['schemaVersion'] != 3 ||
        policy['providerStartsManually'] != false ||
        policy['requiresFullPayment'] != true ||
        policy['autoStartAtScheduledTime'] != true ||
        policy['providerConfirmsCompletion'] != true ||
        const {
          'on_hold',
          'reconciliation_required',
          'cancellation_pending',
          'refund_processing',
          'refunded',
        }.contains(enforcement?['status'])) {
      return true;
    }
    return false;
  }
  if (version != 2) return false;
  if (request['remainingBalanceEnforcementSchemaVersion'] != null &&
      (request['remainingBalanceEnforcementSchemaVersion'] != 1 ||
          enforcement?['status'] != 'clear')) {
    return true;
  }
  return false;
}

List<CustomerPaymentOption> _checkoutOptions(
  Map<String, dynamic> request, {
  required String mainEventStatus,
  required String providerRequestId,
  required DateTime now,
}) {
  final financialSnapshot = _map(request['financialSnapshot']);

  if (financialSnapshot == null ||
      financialSnapshot['schemaVersion'] != 1 ||
      financialSnapshot['currency'] != 'PHP') {
    return const [];
  }

  final gross = _centavos(financialSnapshot['grossAmountInCentavos']);
  final upfront = _centavos(
    financialSnapshot['requiredUpfrontAmountInCentavos'],
  );
  final balance = _centavos(financialSnapshot['remainingBalanceInCentavos']);

  if (gross == null ||
      upfront == null ||
      balance == null ||
      gross <= 0 ||
      upfront + balance != gross) {
    return const [];
  }

  if ((request['initialPaymentReview'] != null &&
          const {
            'accepted',
            'waiting_for_down_payment',
            'payment_processing',
          }.contains(request['status'])) ||
      request['lifecycleReconciliationRequired'] == true ||
      request['activeCancellationRequestId'] != null ||
      request['approvedCancellationRequestId'] != null ||
      request['refundExecutionLock'] != null ||
      request['reconciliationRequired'] == true) {
    return const [];
  }

  if (!_validRefundState(request)) {
    return const [];
  }

  final rawInitialChoice = request['initialPaymentChoice'];
  final initialPaymentId = request['initialPaymentId'];
  final remainingBalancePaymentId = request['remainingBalancePaymentId'];
  final currentPaymentId = request['paymentId'];
  final eligibility = _initialPaymentEligibility(request);

  final partialDeposit = upfront > 0 && upfront < gross;

  final initialSelectionAbsent =
      rawInitialChoice == null && initialPaymentId == null;

  if (initialSelectionAbsent) {
    if (currentPaymentId != null ||
        remainingBalancePaymentId != null ||
        request['settlementSchemaVersion'] != null ||
        request['settlementStatus'] != null ||
        !_initialEligible(request, mainEventStatus, now) ||
        eligibility == _InitialEligibility.invalid) {
      return const [];
    }

    if (partialDeposit && eligibility == _InitialEligibility.minimumOrFull) {
      return [
        CustomerPaymentOption(
          choice: CustomerPaymentChoice.minimum,
          amountInCentavos: upfront,
        ),
        CustomerPaymentOption(
          choice: CustomerPaymentChoice.full,
          amountInCentavos: gross,
        ),
      ];
    }

    if (partialDeposit && eligibility == _InitialEligibility.minimumOnly) {
      return [
        CustomerPaymentOption(
          choice: CustomerPaymentChoice.minimum,
          amountInCentavos: upfront,
        ),
      ];
    }

    return [
      CustomerPaymentOption(
        choice: CustomerPaymentChoice.full,
        amountInCentavos: gross,
      ),
    ];
  }

  final initialChoice = _paymentChoice(rawInitialChoice);
  final terms = _map(financialSnapshot['packagePaymentTerms']);
  final customAmountAllowed = terms?['customAmountAllowed'] == true;
  final rawCustomInitial = request['customInitialAmountInCentavos'];
  int? storedCustomInitial;
  if (rawCustomInitial != null) {
    final parsed = _centavos(rawCustomInitial);
    if (parsed == null || parsed <= upfront || parsed >= gross) {
      return const [];
    }
    storedCustomInitial = parsed;
  }
  final effectiveUpfront = storedCustomInitial ?? upfront;
  final effectiveBalance = gross - effectiveUpfront;

  if (initialChoice == null ||
      initialChoice == CustomerPaymentChoice.remainingBalance ||
      initialPaymentId != _paymentId(providerRequestId, initialChoice) ||
      request['settlementSchemaVersion'] != 1) {
    return const [];
  }

  if (initialChoice == CustomerPaymentChoice.minimum && !partialDeposit) {
    return const [];
  }

  if (remainingBalancePaymentId != null &&
      (initialChoice != CustomerPaymentChoice.minimum ||
          remainingBalancePaymentId !=
              _paymentId(
                providerRequestId,
                CustomerPaymentChoice.remainingBalance,
              ))) {
    return const [];
  }

  final validCurrentPointer =
      currentPaymentId == initialPaymentId ||
      (remainingBalancePaymentId != null &&
          currentPaymentId == remainingBalancePaymentId);

  if (!validCurrentPointer) {
    return const [];
  }

  final settlementStatus = request['settlementStatus'];
  final grossSettled = _centavos(request['grossSettledAmountInCentavos']);
  final outstanding = _centavos(request['outstandingAmountInCentavos']);
  final paymentStatus = request['paymentStatus'];

  final arrangement = CustomerArrangedPayment.fromRecord(request['arrangedPaymentOffer']);
  final flexibleBalance = arrangement?.isFlexible == true;
  final balanceRequestStatusOk =
      request['status'] == 'confirmed' ||
      (flexibleBalance && request['status'] == 'in_progress');
  final balanceMainEventStatusOk =
      const {
        'pending_provider_approval',
        'needs_provider_replacement',
        'waiting_for_down_payment',
        'confirmed',
      }.contains(mainEventStatus) ||
      (flexibleBalance && mainEventStatus == 'in_progress');

  final balanceEligible =
      balanceRequestStatusOk &&
      balanceMainEventStatusOk &&
      initialChoice == CustomerPaymentChoice.minimum &&
      settlementStatus == 'deposit_settled' &&
      grossSettled == effectiveUpfront &&
      outstanding == effectiveBalance &&
      effectiveBalance > 0 &&
      (remainingBalancePaymentId == null
          ? const {
              'paid',
              'partially_refunded',
              'refunded',
            }.contains(paymentStatus)
          : currentPaymentId == remainingBalancePaymentId &&
                _retryPaymentStatuses.contains(paymentStatus));

  if (balanceEligible) {
    if (_balanceEnforcementBlocksActions(request, now)) {
      return const [];
    }
    return [
      CustomerPaymentOption(
        choice: CustomerPaymentChoice.remainingBalance,
        amountInCentavos: effectiveBalance,
      ),
    ];
  }

  if (remainingBalancePaymentId != null ||
      !_initialEligible(request, mainEventStatus, now) ||
      grossSettled != 0 ||
      outstanding != gross ||
      !const {
        'unpaid',
        'initial_payment_processing',
      }.contains(settlementStatus)) {
    return const [];
  }

  if (eligibility == _InitialEligibility.invalid ||
      (initialChoice == CustomerPaymentChoice.minimum &&
          eligibility != _InitialEligibility.minimumOrFull &&
          eligibility != _InitialEligibility.minimumOnly) ||
      (initialChoice == CustomerPaymentChoice.full &&
          eligibility == _InitialEligibility.minimumOnly &&
          !customAmountAllowed)) {
    return const [];
  }

  return [
    CustomerPaymentOption(
      choice: initialChoice,
      amountInCentavos: initialChoice == CustomerPaymentChoice.minimum
          ? effectiveUpfront
          : gross,
    ),
  ];
}

({int minInCentavos, int maxInCentavos})? _customPaymentBounds(
  Map<String, dynamic> request, {
  required String mainEventStatus,
  required String providerRequestId,
  required DateTime now,
}) {
  if (request['initialPaymentChoice'] != null ||
      request['initialPaymentId'] != null) {
    return null;
  }
  final financialSnapshot = _map(request['financialSnapshot']);
  final terms = _map(financialSnapshot?['packagePaymentTerms']);
  if (terms?['customAmountAllowed'] != true) {
    return null;
  }
  final gross = _centavos(financialSnapshot?['grossAmountInCentavos']);
  final upfront = _centavos(
    financialSnapshot?['requiredUpfrontAmountInCentavos'],
  );
  if (gross == null || upfront == null || upfront <= 0 || upfront >= gross) {
    return null;
  }
  final options = _checkoutOptions(
    request,
    mainEventStatus: mainEventStatus,
    providerRequestId: providerRequestId,
    now: now,
  );
  if (!options.any((option) => option.choice == CustomerPaymentChoice.minimum)) {
    return null;
  }
  return (minInCentavos: upfront, maxInCentavos: gross);
}

CustomerPaymentOption? _resumableProcessingOption(
  Map<String, dynamic> request, {
  required String mainEventStatus,
  required String providerRequestId,
  required DateTime now,
}) {
  final financialSnapshot = _map(request['financialSnapshot']);
  if (financialSnapshot == null ||
      financialSnapshot['schemaVersion'] != 1 ||
      financialSnapshot['currency'] != 'PHP') {
    return null;
  }

  final gross = _centavos(financialSnapshot['grossAmountInCentavos']);
  final upfront = _centavos(
    financialSnapshot['requiredUpfrontAmountInCentavos'],
  );
  final balance = _centavos(financialSnapshot['remainingBalanceInCentavos']);
  if (gross == null ||
      upfront == null ||
      balance == null ||
      gross <= 0 ||
      upfront + balance != gross) {
    return null;
  }

  if ((request['initialPaymentReview'] != null &&
          const {
            'accepted',
            'waiting_for_down_payment',
            'payment_processing',
          }.contains(request['status'])) ||
      request['lifecycleReconciliationRequired'] == true ||
      request['activeCancellationRequestId'] != null ||
      request['approvedCancellationRequestId'] != null ||
      request['refundExecutionLock'] != null ||
      request['reconciliationRequired'] == true) {
    return null;
  }

  if (!_validRefundState(request)) {
    return null;
  }

  final initialChoice = _paymentChoice(request['initialPaymentChoice']);
  final initialPaymentId = request['initialPaymentId'];
  final remainingBalancePaymentId = request['remainingBalancePaymentId'];
  final currentPaymentId = request['paymentId'];
  final settlementStatus = request['settlementStatus'];
  final rawPaymentStatus = request['paymentStatus'];
  final grossSettled = _centavos(request['grossSettledAmountInCentavos']);
  final outstanding = _centavos(request['outstandingAmountInCentavos']);

  if (initialChoice == null ||
      initialChoice == CustomerPaymentChoice.remainingBalance ||
      initialPaymentId != _paymentId(providerRequestId, initialChoice) ||
      request['settlementSchemaVersion'] != 1) {
    return null;
  }

  final rawCustomInitial = request['customInitialAmountInCentavos'];
  int? storedCustomInitial;
  if (rawCustomInitial != null) {
    final parsed = _centavos(rawCustomInitial);
    if (parsed == null || parsed <= upfront || parsed >= gross) {
      return null;
    }
    storedCustomInitial = parsed;
  }
  final effectiveUpfront = storedCustomInitial ?? upfront;
  final effectiveBalance = gross - effectiveUpfront;

  // Case 1: Active remaining-balance checkout processing.
  if (settlementStatus == 'balance_payment_processing' &&
      rawPaymentStatus == 'processing' &&
      initialChoice == CustomerPaymentChoice.minimum &&
      remainingBalancePaymentId ==
          _paymentId(
            providerRequestId,
            CustomerPaymentChoice.remainingBalance,
          ) &&
      currentPaymentId == remainingBalancePaymentId &&
      grossSettled == effectiveUpfront &&
      outstanding == effectiveBalance &&
      effectiveBalance > 0) {
    final arrangement = CustomerArrangedPayment.fromRecord(
      request['arrangedPaymentOffer'],
    );
    final flexibleBalance = arrangement?.isFlexible == true;
    final statusOk =
        request['status'] == 'confirmed' ||
        (flexibleBalance && request['status'] == 'in_progress');
    if (statusOk && !_balanceEnforcementBlocksActions(request, now)) {
      return CustomerPaymentOption(
        choice: CustomerPaymentChoice.remainingBalance,
        amountInCentavos: effectiveBalance,
      );
    }
    return null;
  }

  // Case 2: Active initial payment checkout processing (deposit or full).
  final deadline = InitialPaymentDeadline.fromRecord(request);
  final deadlineOk =
      deadline.hasValidEvidence &&
      (request['initialPaymentDeadlinePolicyVersion'] == null ||
          (deadline.at != null && now.isBefore(deadline.at!)));
  if (request['status'] == 'payment_processing' &&
      const {
        'pending_provider_approval',
        'needs_provider_replacement',
        'waiting_for_down_payment',
        'payment_processing',
        'confirmed',
      }.contains(mainEventStatus) &&
      remainingBalancePaymentId == null &&
      currentPaymentId == initialPaymentId &&
      grossSettled == 0 &&
      outstanding == gross &&
      deadlineOk &&
      (rawPaymentStatus == 'processing' ||
          settlementStatus == 'initial_payment_processing')) {
    return CustomerPaymentOption(
      choice: initialChoice,
      amountInCentavos: initialChoice == CustomerPaymentChoice.minimum
          ? effectiveUpfront
          : gross,
    );
  }

  return null;
}

bool _initialEligible(
  Map<String, dynamic> request,
  String mainEventStatus,
  DateTime now,
) {
  final paymentStatus = request['paymentStatus'];
  final deadline = InitialPaymentDeadline.fromRecord(request);

  // Device time is never payment authority. The callable checks expiration
  // transactionally on every checkout, including retries and stale app screens.
  return deadline.hasValidEvidence &&
      (request['initialPaymentDeadlinePolicyVersion'] == null ||
          (deadline.at != null && now.isBefore(deadline.at!))) &&
      request['status'] == 'waiting_for_down_payment' &&
      const {
        'pending_provider_approval',
        'needs_provider_replacement',
        'waiting_for_down_payment',
      }.contains(mainEventStatus) &&
      _retryPaymentStatuses.contains(paymentStatus);
}

bool _validRefundState(Map<String, dynamic> request) {
  final hasRefundEvidence =
      request['refundEligibilityState'] != null ||
      request['refundPolicySnapshot'] != null ||
      request['refundPolicyAgreement'] != null;

  if (!hasRefundEvidence) {
    return true;
  }

  final refundState = _map(request['refundEligibilityState']);

  return refundState != null &&
      refundState['schemaVersion'] == 1 &&
      refundState.containsKey('activeCancellationRequestId') &&
      refundState['activeCancellationRequestId'] == null &&
      _storedTruthy(request['refundPolicySnapshot']) &&
      _storedTruthy(request['refundPolicyAgreement']);
}

bool _storedTruthy(dynamic value) =>
    value != null &&
    value != false &&
    value != '' &&
    value != 0 &&
    !(value is double && value.isNaN);

CustomerPaymentChoice? _paymentChoice(dynamic value) {
  switch (value) {
    case 'minimum':
      return CustomerPaymentChoice.minimum;
    case 'full':
      return CustomerPaymentChoice.full;
    case 'remaining_balance':
      return CustomerPaymentChoice.remainingBalance;
    default:
      return null;
  }
}

Map<String, dynamic>? _map(dynamic value) {
  if (value is! Map) {
    return null;
  }

  return value.keys.every((key) => key is String)
      ? Map<String, dynamic>.from(value)
      : null;
}

String? _string(dynamic value) {
  if (value is! String) {
    return null;
  }

  final normalized = value.trim();

  return normalized.isEmpty ? null : normalized;
}

int? _centavos(dynamic value) {
  if (value is num &&
      value.isFinite &&
      value >= 0 &&
      value <= 9007199254740991 &&
      value == value.truncateToDouble()) {
    return value.toInt();
  }

  return null;
}
