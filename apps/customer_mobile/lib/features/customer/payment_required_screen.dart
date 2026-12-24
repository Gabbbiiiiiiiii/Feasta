import 'dart:async';

import 'package:flutter/material.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/security/runtime_security.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/customer_payment_request.dart';
import '../../shared/models/initial_payment_deadline.dart';
import '../../shared/models/feasta_models.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'customer_search_screen.dart';
import 'payment_status_screen.dart';
import 'sandbox_checkout_screen.dart';

class PaymentRequiredScreen extends StatefulWidget {
  const PaymentRequiredScreen({
    required this.booking,
    this.loadRequests,
    this.createSession,
    this.createCustomSession,
    this.completeSandboxCheckout,
    this.onSandboxAuthorized,
    super.key,
  });

  final BookingModel booking;
  final Future<List<CustomerProviderPaymentRequest>> Function()? loadRequests;
  final Future<
    ({
      String paymentId,
      String checkoutUrl,
      String providerRequestId,
      String bookingId,
    })
  >
  Function({
    required String providerRequestId,
    required CustomerPaymentChoice paymentChoice,
  })?
  createSession;
  final Future<
    ({
      String paymentId,
      String checkoutUrl,
      String providerRequestId,
      String bookingId,
    })
  >
  Function({
    required String providerRequestId,
    required CustomerPaymentChoice paymentChoice,
    int? customAmountInCentavos,
  })?
  createCustomSession;
  final CompleteSandboxCheckoutCallback? completeSandboxCheckout;
  final VoidCallback? onSandboxAuthorized;

  @override
  State<PaymentRequiredScreen> createState() => _PaymentRequiredScreenState();
}

class _PaymentRequiredScreenState extends State<PaymentRequiredScreen>
    with WidgetsBindingObserver {
  static const _maxTimerDuration = Duration(milliseconds: 2147483647);

  late final FeastaRepository repository = FeastaRepository();

  late Future<List<CustomerProviderPaymentRequest>> _requestsFuture;

  String? _processingRequestId;
  CustomerPaymentChoice? _processingChoice;
  Timer? _deadlineTimer;

  BookingModel get booking => widget.booking;

  bool get isProcessing => _processingRequestId != null;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _requestsFuture = _loadRequests();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _deadlineTimer?.cancel();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted && !isProcessing) {
      _reload();
    }
  }

  Future<List<CustomerProviderPaymentRequest>> _loadRequests() async {
    final requests =
        await (widget.loadRequests?.call() ??
            repository.customerPaymentRequests(booking: booking));
    if (mounted) {
      _scheduleDeadlineRefresh(requests);
    }
    return requests;
  }

  void _scheduleDeadlineRefresh(List<CustomerProviderPaymentRequest> requests) {
    _deadlineTimer?.cancel();
    _deadlineTimer = null;
    final now = DateTime.now().toUtc();
    DateTime? earliest;
    for (final request in requests) {
      if (!request.showInitialPaymentDeadlineReminder) continue;
      final at = request.initialPaymentDeadline?.at;
      if (at == null || !at.isAfter(now)) continue;
      if (earliest == null || at.isBefore(earliest)) {
        earliest = at;
      }
    }
    if (earliest == null) return;
    final remaining = earliest.difference(now) + const Duration(seconds: 1);
    final delay = remaining > _maxTimerDuration ? _maxTimerDuration : remaining;
    _deadlineTimer = Timer(delay, () {
      if (mounted && !isProcessing) {
        _reload();
      }
    });
  }

  void _reload() {
    setState(() {
      _requestsFuture = _loadRequests();
    });
  }

  Future<void> _continueToPayment(
    CustomerProviderPaymentRequest request,
    CustomerPaymentOption option,
  ) async {
    if (isProcessing) {
      return;
    }

    setState(() {
      _processingRequestId = request.id;
      _processingChoice = option.choice;
    });

    try {
      final session = option.isCustomAmount
          ? await (widget.createCustomSession ??
              repository.createProviderPaymentSession)(
              providerRequestId: request.id,
              paymentChoice: option.choice,
              customAmountInCentavos: option.amountInCentavos,
            )
          : await (widget.createSession ??
              repository.createProviderPaymentSession)(
              providerRequestId: request.id,
              paymentChoice: option.choice,
            );

      if (session.bookingId != booking.id) {
        throw Exception(
          'The secure payment session does not match this booking.',
        );
      }

      final checkoutUri = RuntimeSecurity.requireTrustedPayMongoCheckout(
        session.checkoutUrl,
      );

      if (RuntimeSecurity.isTrustedSandboxCheckoutUri(checkoutUri)) {
        final sandboxPaymentId = RuntimeSecurity.sandboxCheckoutPaymentId(
          checkoutUri,
        );
        if (sandboxPaymentId != session.paymentId) {
          throw Exception(
            'The secure sandbox payment session does not match.',
          );
        }

        if (!mounted) {
          return;
        }

        setState(() {
          _processingRequestId = null;
          _processingChoice = null;
        });

        await Navigator.push<bool>(
          context,
          MaterialPageRoute<bool>(
            builder: (_) => SandboxCheckoutScreen(
              booking: booking,
              request: request,
              option: option,
              paymentId: session.paymentId,
              completeCheckout: widget.completeSandboxCheckout,
              onPaymentAuthorized: widget.onSandboxAuthorized,
            ),
          ),
        );

        if (mounted) {
          _reload();
        }
        return;
      }

      final opened = await launchUrl(
        checkoutUri,
        mode: LaunchMode.externalApplication,
      );

      if (!opened) {
        throw Exception('Unable to open the secure checkout page.');
      }

      if (!mounted) {
        return;
      }

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => PaymentStatusScreen(
            bookingId: booking.id,
            providerRequestId: request.id,
            paymentChoice: option.choice,
            amountInCentavos: option.amountInCentavos,
          ),
        ),
      );
    } catch (error) {
      if (!mounted) {
        return;
      }

      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          SnackBar(content: Text(_checkoutErrorMessage(error))),
        );

      _reload();
    } finally {
      if (mounted) {
        setState(() {
          _processingRequestId = null;
          _processingChoice = null;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(
          'Payments',
          style: AppTypography.sectionTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),
      ),
      body: FutureBuilder<List<CustomerProviderPaymentRequest>>(
        future: _requestsFuture,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(AppSpacing.screen),
                child: CircularProgressIndicator(),
              ),
            );
          }

          if (snapshot.hasError) {
            return FeastaApplicationErrorState(
              kind: FeastaErrorKind.load,
              message:
                  'We could not load the trusted payment information. '
                  'Please try again.',
              onRetry: _reload,
            );
          }

          final requests =
              snapshot.data ?? const <CustomerProviderPaymentRequest>[];

          return RefreshIndicator(
            color: AppColors.primary,
            onRefresh: () async {
              _reload();
              await _requestsFuture;
            },
            child: _PaymentPageContent(
              booking: booking,
              requests: requests,
              processingRequestId: _processingRequestId,
              processingChoice: _processingChoice,
              onPay: _continueToPayment,
            ),
          );
        },
      ),
    );
  }
}

class _PaymentPageContent extends StatelessWidget {
  const _PaymentPageContent({
    required this.booking,
    required this.requests,
    required this.processingRequestId,
    required this.processingChoice,
    required this.onPay,
  });

  final BookingModel booking;
  final List<CustomerProviderPaymentRequest> requests;
  final String? processingRequestId;
  final CustomerPaymentChoice? processingChoice;

  final Future<void> Function(
    CustomerProviderPaymentRequest request,
    CustomerPaymentOption option,
  )
  onPay;

  @override
  Widget build(BuildContext context) {
    final payableCount = requests
        .where((request) => request.canStartCheckout)
        .length;
    final resumableCount = requests
        .where(
          (request) =>
              !request.canStartCheckout && request.canResumeProcessingCheckout,
        )
        .length;
    final hasInitialPaymentExpired = requests.any(
      (request) => request.initialPaymentExpired,
    );
    final hasInitialPaymentReview = requests.any(
      (request) => request.initialPaymentReview,
    );

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: const EdgeInsets.fromLTRB(
        AppSpacing.screen,
        AppSpacing.sm,
        AppSpacing.screen,
        AppSpacing.massive,
      ),
      children: [
        _PaymentHero(
          bookingCode: booking.bookingCode,
          payableCount: payableCount,
          resumableCount: resumableCount,
          hasInitialPaymentExpired: hasInitialPaymentExpired,
          hasInitialPaymentReview: hasInitialPaymentReview,
        ),

        const SizedBox(height: AppSpacing.xl),

        _BookingSummary(booking: booking),

        const SizedBox(height: AppSpacing.xl),

        Text(
          'Provider payments',
          style: AppTypography.sectionTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),

        const SizedBox(height: AppSpacing.xxs),

        Text(
          'Each provider has its own payment requirement. '
          'The final payable amount is verified by FEASTA before checkout.',
          style: AppTypography.bodySmall.copyWith(
            color: AppColors.secondaryTextAccessible,
            height: 1.45,
          ),
        ),

        const SizedBox(height: AppSpacing.md),

        if (requests.isEmpty)
          const FeastaEmptyState(
            icon: Icons.payments_outlined,
            title: 'No provider payments available',
            message:
                'There are no provider payment requests attached '
                'to this booking.',
          )
        else
          for (var index = 0; index < requests.length; index++) ...[
            _ProviderPaymentCard(
              bookingStatus: booking.status,
              request: requests[index],
              processingRequestId: processingRequestId,
              processingChoice: processingChoice,
              onPay: onPay,
            ),
            if (index != requests.length - 1)
              const SizedBox(height: AppSpacing.md),
          ],

        const SizedBox(height: AppSpacing.xl),

        const _SecureCheckoutNotice(),
      ],
    );
  }
}

class _PaymentHero extends StatelessWidget {
  const _PaymentHero({
    required this.bookingCode,
    required this.payableCount,
    this.resumableCount = 0,
    this.hasInitialPaymentExpired = false,
    this.hasInitialPaymentReview = false,
  });

  final String bookingCode;
  final int payableCount;
  final int resumableCount;
  final bool hasInitialPaymentExpired;
  final bool hasInitialPaymentReview;

  @override
  Widget build(BuildContext context) {
    final hasPayment = payableCount > 0;
    final hasResumable = !hasPayment && resumableCount > 0;
    final showReview = !hasPayment && !hasResumable && hasInitialPaymentReview;
    final showExpired =
        !hasPayment && !hasResumable && !showReview && hasInitialPaymentExpired;

    final heroBackground = showExpired
        ? AppColors.errorSubtle
        : showReview
        ? AppColors.warningSubtle
        : AppColors.primarySubtle;
    final heroIconColor = showExpired
        ? AppColors.error
        : showReview
        ? AppColors.warning
        : AppColors.primaryStrong;

    return Container(
      padding: const EdgeInsets.all(AppSpacing.xl),
      decoration: BoxDecoration(
        color: heroBackground,
        borderRadius: BorderRadius.circular(AppRadius.card),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        children: [
          Container(
            width: 82,
            height: 82,
            alignment: Alignment.center,
            decoration: const BoxDecoration(
              color: AppColors.surface,
              shape: BoxShape.circle,
            ),
            child: Icon(
              hasPayment
                  ? Icons.account_balance_wallet_outlined
                  : hasResumable
                  ? Icons.sync_rounded
                  : showReview
                  ? Icons.support_agent_outlined
                  : showExpired
                  ? Icons.timer_off_outlined
                  : Icons.verified_outlined,
              color: heroIconColor,
              size: 40,
            ),
          ),

          const SizedBox(height: AppSpacing.md),

          Text(
            hasPayment
                ? 'Payment available'
                : hasResumable
                ? 'Payment in progress'
                : showReview
                ? 'Payment verification required'
                : showExpired
                ? 'Payment expired'
                : 'No payment due right now',
            textAlign: TextAlign.center,
            style: AppTypography.pageTitle.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w900,
            ),
          ),

          const SizedBox(height: AppSpacing.xs),

          Text(
            hasPayment
                ? '$payableCount provider '
                      '${payableCount == 1 ? 'payment is' : 'payments are'} '
                      'ready for secure checkout.'
                : hasResumable
                ? 'You have an active checkout session waiting to be completed.'
                : showReview
                ? 'FEASTA must verify the original reservation and payment records before any new payment.'
                : showExpired
                ? 'The initial payment window passed. Submit a new booking request subject to current availability.'
                : 'FEASTA found no payment action currently available.',
            textAlign: TextAlign.center,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
              height: 1.45,
            ),
          ),

          const SizedBox(height: AppSpacing.sm),

          Text(
            bookingCode,
            style: AppTypography.caption.copyWith(
              color: AppColors.secondaryTextAccessible,
              fontWeight: FontWeight.w800,
            ),
          ),
        ],
      ),
    );
  }
}

class _BookingSummary extends StatelessWidget {
  const _BookingSummary({required this.booking});

  final BookingModel booking;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Booking',
            style: AppTypography.cardTitle.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w900,
            ),
          ),

          const SizedBox(height: AppSpacing.md),

          _DetailRow(label: 'Event', value: booking.eventType),

          const Divider(height: AppSpacing.lg, color: AppColors.border),

          _DetailRow(label: 'Booking total', value: _peso(booking.totalAmount)),
        ],
      ),
    );
  }
}

class _ProviderPaymentCard extends StatelessWidget {
  const _ProviderPaymentCard({
    required this.bookingStatus,
    required this.request,
    required this.processingRequestId,
    required this.processingChoice,
    required this.onPay,
  });

  final String bookingStatus;
  final CustomerProviderPaymentRequest request;
  final String? processingRequestId;
  final CustomerPaymentChoice? processingChoice;

  final Future<void> Function(
    CustomerProviderPaymentRequest request,
    CustomerPaymentOption option,
  )
  onPay;

  bool get anyCheckoutRunning => processingRequestId != null;

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 46,
                height: 46,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: AppColors.primarySubtle,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                ),
                child: const Icon(
                  Icons.storefront_outlined,
                  color: AppColors.primaryStrong,
                ),
              ),

              const SizedBox(width: AppSpacing.sm),

              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      request.providerBusinessName,
                      style: AppTypography.cardTitle.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w900,
                      ),
                    ),

                    const SizedBox(height: AppSpacing.xxs),

                    Text(
                      request.packageName,
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: AppSpacing.md),

          _DetailRow(
            label: 'Request status',
            value: request.initialPaymentExpired
                ? 'Payment expired'
                : request.initialPaymentReview
                ? 'Payment verification required — Contact support'
                : request.status == 'waiting_for_down_payment'
                ? 'Accepted - payment required'
                : _humanize(request.status),
          ),

          if (!const {'cancelled', 'expired'}.contains(bookingStatus) &&
              request.showInitialPaymentDeadlineReminder)
            InitialPaymentDeadlineNotice(
              deadline: request.initialPaymentDeadline,
            ),

          const Divider(height: AppSpacing.lg, color: AppColors.border),

          _DetailRow(
            label: 'Payment status',
            value: _humanize(request.paymentStatus),
          ),

          const SizedBox(height: AppSpacing.sm),

          if (request.checkoutOptions.length == 1 &&
              request.checkoutOptions.single.choice ==
                  CustomerPaymentChoice.full) ...[
            const Text(
              'Full payment required',
              style: TextStyle(fontWeight: FontWeight.w700),
            ),
            if (request.initialPaymentExplanation != null)
              Text(request.initialPaymentExplanation!),
            const SizedBox(height: AppSpacing.sm),
          ],

          if (request.agreedTotalInCentavos case final total?) ...[
            if (request.agreedPackagePriceInCentavos case final price?)
              _DetailRow(
                label: 'Agreed package price',
                value: _peso(price / 100),
              ),
            if (request.deliveryIncluded)
              const _DetailRow(label: 'Delivery', value: 'Included'),
            if (request.isCustomerPaidFee &&
                request.providerFeeInCentavos != null)
              _DetailRow(
                label: 'FEASTA service fee',
                value: '+${_peso(request.providerFeeInCentavos! / 100)}',
              ),
            _DetailRow(label: 'Total payable', value: _peso(total / 100)),
            for (final option in request.checkoutOptions)
              if (option.choice == CustomerPaymentChoice.minimum)
                _DetailRow(
                  label: 'Remaining after payment',
                  value: _peso((total - option.amountInCentavos) / 100),
                ),
            if (request.remainingBalanceDueAt case final dueAt?)
              _DetailRow(
                label: 'Balance payment deadline',
                value: _manilaDeadline(context, dueAt),
              ),
            if (request.providerFeeInCentavos case final fee?)
              Text(
                request.isCustomerPaidFee
                    ? 'Includes FEASTA service fee (${_peso(fee / 100)}) paid by '
                          'the customer. Your provider receives 100% of the '
                          'package price.'
                    : 'Service charge ${_peso(fee / 100)} is deducted from provider '
                          'proceeds. It is not an additional customer charge.',
              )
            else
              const Text('This booking has no recorded service fee breakdown.'),
          ] else if (request.isCustomerPaidFee &&
              request.serviceSubtotalInCentavos != null &&
              request.platformFeeInCentavos != null) ...[
            _DetailRow(
              label: 'Service subtotal',
              value: _peso(request.serviceSubtotalInCentavos! / 100),
            ),
            _DetailRow(
              label: 'FEASTA service fee',
              value: '+${_peso(request.platformFeeInCentavos! / 100)}',
            ),
          ],
          if (request.serviceVat == null)
            Text(
              request.agreedTotalInCentavos == null
                  ? 'VAT breakdown unavailable for this booking.'
                  : 'This booking has no verified provider VAT breakdown. '
                        'Your accepted total still applies.',
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            )
          else if (request.serviceVat!.taxType == 'vat_registered') ...[
            _DetailRow(
              label: request.agreedTotalInCentavos == null
                  ? 'Included provider VAT (12%)'
                  : 'Included provider VAT',
              value: _peso(request.serviceVat!.includedVatInCentavos / 100),
            ),
            ExpansionTile(
              title: const Text('Tax breakdown'),
              tilePadding: EdgeInsets.zero,
              childrenPadding: EdgeInsets.zero,
              children: [
                _DetailRow(
                  label: 'VAT-exclusive service amount',
                  value: _peso(request.serviceVat!.exclusiveInCentavos / 100),
                ),
              ],
            ),
            const SizedBox(height: AppSpacing.xxs),
            Text(
              'VAT is already included in the service price. '
              'No additional charge.',
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ] else
            Text(
              'Non-VAT service. No provider VAT is added to the '
              'service price.',
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),

          if (request.initialPaymentExpired) ...[
            const SizedBox(height: AppSpacing.md),
            Semantics(
              liveRegion: true,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: AppColors.errorSubtle,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                  border: Border.all(
                    color: AppColors.error.withValues(alpha: 0.25),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Payment expired — Submit a new booking request',
                      style: AppTypography.label.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'The previous reservation is no longer valid. A new request is subject to current availability, prices and policies.',
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.mainText,
                        height: 1.4,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.sm),
                    FeastaSecondaryButton(
                      label: 'Submit a new booking request',
                      icon: const Icon(Icons.search_rounded),
                      onPressed: () {
                        Navigator.push(
                          context,
                          MaterialPageRoute<void>(
                            builder: (_) => const CustomerSearchScreen(),
                          ),
                        );
                      },
                    ),
                  ],
                ),
              ),
            ),
          ] else if (request.initialPaymentReview) ...[
            const SizedBox(height: AppSpacing.md),
            Semantics(
              liveRegion: true,
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(AppSpacing.md),
                decoration: BoxDecoration(
                  color: AppColors.warningSubtle,
                  borderRadius: BorderRadius.circular(AppRadius.medium),
                  border: Border.all(
                    color: AppColors.warningBorder.withValues(alpha: 0.45),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Payment verification required — Contact support',
                      style: AppTypography.label.copyWith(
                        color: AppColors.mainText,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    Text(
                      'FEASTA must verify the original reservation and payment records. Do not start another payment for this request.',
                      style: AppTypography.bodySmall.copyWith(
                        color: AppColors.mainText,
                        height: 1.4,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ] else if (request.canStartCheckout) ...[
            const SizedBox(height: AppSpacing.lg),
            if (request.checkoutOptions.length > 1 ||
                request.canPayCustomAmount) ...[
              const Text(
                'Payment options',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: AppSpacing.xxs),
              Text(
                request.canPayCustomAmount
                    ? request.checkoutOptions.length > 1
                          ? 'Choose a deposit, enter a custom amount between the deposit and full payment, or pay in full now.'
                          : 'Pay the required deposit or enter a custom amount between the deposit and full payment.'
                    : 'Choose a deposit or pay the entire service price now.',
                style: AppTypography.bodySmall.copyWith(
                  color: AppColors.secondaryTextAccessible,
                ),
              ),
              const SizedBox(height: AppSpacing.sm),
            ],

            for (
              var index = 0;
              index < request.checkoutOptions.length;
              index++
            ) ...[
              _PaymentOptionButton(
                request: request,
                option: request.checkoutOptions[index],
                onlyFullPayment:
                    request.checkoutOptions.length == 1 &&
                    !request.canPayCustomAmount &&
                    request.checkoutOptions[index].choice ==
                        CustomerPaymentChoice.full,
                disabled: anyCheckoutRunning,
                isLoading:
                    processingRequestId == request.id &&
                    processingChoice == request.checkoutOptions[index].choice,
                primary: index == 0,
                onPay: onPay,
              ),
              if (index != request.checkoutOptions.length - 1 ||
                  request.canPayCustomAmount)
                const SizedBox(height: AppSpacing.sm),
            ],

            if (request.canPayCustomAmount)
              _CustomPaymentAmountSection(
                request: request,
                disabled: anyCheckoutRunning,
                isLoading: processingRequestId == request.id,
                onPay: onPay,
              ),
          ] else if (request.canResumeProcessingCheckout &&
              request.resumableProcessingOption != null) ...[
            const SizedBox(height: AppSpacing.md),

            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: BoxDecoration(
                color: AppColors.primarySubtle.withValues(alpha: 0.7),
                borderRadius: BorderRadius.circular(AppRadius.medium),
                border: Border.all(
                  color: AppColors.primary.withValues(alpha: 0.2),
                ),
              ),
              child: Text(
                'A checkout session is already open for this payment. '
                'Continue to complete it.',
                style: AppTypography.bodySmall.copyWith(
                  color: AppColors.mainText,
                  height: 1.4,
                ),
              ),
            ),

            const SizedBox(height: AppSpacing.sm),

            FeastaPrimaryButton(
              label:
                  'Continue checkout · ${_peso(request.resumableProcessingOption!.amount)}',
              loadingLabel: 'Opening checkout',
              isLoading:
                  processingRequestId == request.id &&
                  processingChoice == request.resumableProcessingOption!.choice,
              icon: const Icon(Icons.payment_rounded),
              onPressed: anyCheckoutRunning
                  ? null
                  : () => onPay(request, request.resumableProcessingOption!),
            ),
          ] else ...[
            const SizedBox(height: AppSpacing.md),

            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(AppSpacing.sm),
              decoration: BoxDecoration(
                color: AppColors.surfaceMuted,
                borderRadius: BorderRadius.circular(AppRadius.medium),
              ),
              child: Text(
                _noPaymentMessage(request),
                style: AppTypography.bodySmall.copyWith(
                  color: AppColors.secondaryTextAccessible,
                  height: 1.4,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _PaymentOptionButton extends StatelessWidget {
  const _PaymentOptionButton({
    required this.request,
    required this.option,
    required this.onlyFullPayment,
    required this.disabled,
    required this.isLoading,
    required this.primary,
    required this.onPay,
  });

  final CustomerProviderPaymentRequest request;
  final CustomerPaymentOption option;
  final bool onlyFullPayment;
  final bool disabled;
  final bool isLoading;
  final bool primary;

  final Future<void> Function(
    CustomerProviderPaymentRequest request,
    CustomerPaymentOption option,
  )
  onPay;

  String get actionLabel {
    if (onlyFullPayment && option.choice == CustomerPaymentChoice.full) {
      return 'Pay in full';
    }

    switch (option.choice) {
      case CustomerPaymentChoice.minimum:
        return 'Pay deposit';

      case CustomerPaymentChoice.full:
        return 'Pay full';

      case CustomerPaymentChoice.remainingBalance:
        return 'Pay balance';
    }
  }

  @override
  Widget build(BuildContext context) {
    final label = '$actionLabel · ${_peso(option.amount)}';

    final callback = disabled
        ? null
        : () {
            onPay(request, option);
          };

    if (primary) {
      return FeastaPrimaryButton(
        label: label,
        loadingLabel: 'Preparing secure checkout',
        isLoading: isLoading,
        icon: const Icon(Icons.payment_rounded),
        onPressed: callback,
      );
    }

    return FeastaSecondaryButton(
      label: label,
      loadingLabel: 'Preparing secure checkout',
      isLoading: isLoading,
      icon: const Icon(Icons.payment_rounded),
      onPressed: callback,
    );
  }
}

class _CustomPaymentAmountSection extends StatefulWidget {
  const _CustomPaymentAmountSection({
    required this.request,
    required this.disabled,
    required this.isLoading,
    required this.onPay,
  });

  final CustomerProviderPaymentRequest request;
  final bool disabled;
  final bool isLoading;
  final Future<void> Function(
    CustomerProviderPaymentRequest request,
    CustomerPaymentOption option,
  )
  onPay;

  @override
  State<_CustomPaymentAmountSection> createState() =>
      _CustomPaymentAmountSectionState();
}

class _CustomPaymentAmountSectionState
    extends State<_CustomPaymentAmountSection> {
  final TextEditingController _controller = TextEditingController();
  bool _submittingCustom = false;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  ({int? centavos, String? error}) _validate(int minCentavos, int maxCentavos) {
    final cleaned = _controller.text.replaceAll(',', '').trim();
    if (cleaned.isEmpty) {
      return (centavos: null, error: null);
    }
    if (!RegExp(r'^\d+(?:\.\d{1,2})?$').hasMatch(cleaned)) {
      return (
        centavos: null,
        error: 'Enter a valid amount in pesos (up to 2 decimal places).',
      );
    }
    final parsed = double.tryParse(cleaned);
    if (parsed == null || !parsed.isFinite || parsed <= 0) {
      return (centavos: null, error: 'Enter a valid positive amount.');
    }
    final centavos = (parsed * 100).round();
    if (centavos < minCentavos) {
      return (
        centavos: null,
        error:
            'Amount cannot be below the required deposit of ${_peso(minCentavos / 100)}.',
      );
    }
    if (centavos > maxCentavos) {
      return (
        centavos: null,
        error:
            'Amount cannot exceed the full payment amount of ${_peso(maxCentavos / 100)}.',
      );
    }
    return (centavos: centavos, error: null);
  }

  @override
  Widget build(BuildContext context) {
    final minCentavos = widget.request.customPaymentMinInCentavos!;
    final maxCentavos = widget.request.customPaymentMaxInCentavos!;
    final result = _validate(minCentavos, maxCentavos);
    final validCentavos = result.centavos;
    final remainingCentavos = validCentavos != null
        ? maxCentavos - validCentavos
        : null;

    if (!widget.isLoading && _submittingCustom) {
      _submittingCustom = false;
    }

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(AppSpacing.md),
      decoration: BoxDecoration(
        color: AppColors.surfaceMuted,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Pay custom amount',
            style: AppTypography.label.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w800,
            ),
          ),
          const SizedBox(height: AppSpacing.xxs),
          Text(
            'Enter an amount between ${_peso(minCentavos / 100)} (deposit) and ${_peso(maxCentavos / 100)} (full payment).',
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
              height: 1.4,
            ),
          ),
          const SizedBox(height: AppSpacing.sm),
          TextField(
            controller: _controller,
            enabled: !widget.disabled,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Custom amount (PHP)',
              prefixText: '₱ ',
              hintText:
                  '${(minCentavos / 100).toStringAsFixed(2)} – ${(maxCentavos / 100).toStringAsFixed(2)}',
              errorText: result.error,
              filled: true,
              fillColor: AppColors.surface,
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(AppRadius.small),
              ),
            ),
            onChanged: (_) => setState(() {}),
          ),
          if (validCentavos != null && remainingCentavos != null) ...[
            const SizedBox(height: AppSpacing.xs),
            Text(
              remainingCentavos == 0
                  ? 'Settles the full booking amount now. No remaining balance after this payment.'
                  : 'Remaining after payment: ${_peso(remainingCentavos / 100)}${widget.request.isCustomerPaidFee ? ' (₱0.00 FEASTA fee)' : ''}',
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.secondaryTextAccessible,
              ),
            ),
          ],
          const SizedBox(height: AppSpacing.sm),
          FeastaSecondaryButton(
            label: validCentavos != null
                ? 'Pay custom amount · ${_peso(validCentavos / 100)}'
                : 'Pay custom amount',
            loadingLabel: 'Preparing secure checkout',
            isLoading: widget.isLoading && _submittingCustom,
            icon: const Icon(Icons.payment_rounded),
            onPressed: widget.disabled || validCentavos == null
                ? null
                : () {
                    setState(() => _submittingCustom = true);
                    final option = CustomerPaymentOption(
                      choice: validCentavos == maxCentavos
                          ? CustomerPaymentChoice.full
                          : CustomerPaymentChoice.minimum,
                      amountInCentavos: validCentavos,
                      isCustomAmount: true,
                    );
                    widget.onPay(widget.request, option);
                  },
          ),
        ],
      ),
    );
  }
}

class _SecureCheckoutNotice extends StatelessWidget {
  const _SecureCheckoutNotice();

  @override
  Widget build(BuildContext context) {
    return FeastaCard(
      padding: const EdgeInsets.all(AppSpacing.card),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.verified_user_outlined, color: AppColors.success),

          const SizedBox(width: AppSpacing.sm),

          Expanded(
            child: Text(
              'Checkout opens securely through FEASTA Sandbox or PayMongo. '
              'The mobile app does not send an authoritative payment amount. '
              'FEASTA updates the payment only after trusted confirmation.',
              style: AppTypography.bodySmall.copyWith(
                color: AppColors.secondaryTextAccessible,
                height: 1.45,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Displays stored evidence only; eligibility is checked by the payment callable.
class InitialPaymentDeadlineNotice extends StatelessWidget {
  const InitialPaymentDeadlineNotice({super.key, required this.deadline});

  final InitialPaymentDeadline? deadline;

  @override
  Widget build(BuildContext context) {
    final label = deadline?.manilaLabel;
    if (label == null) return const SizedBox.shrink();
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: AppSpacing.sm),
      padding: const EdgeInsets.all(AppSpacing.sm),
      decoration: BoxDecoration(
        color: AppColors.warningSubtle,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        border: Border.all(
          color: AppColors.warningBorder.withValues(alpha: 0.45),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _DetailRow(label: 'Initial payment deadline', value: label),
          const SizedBox(height: AppSpacing.xxs),
          Text(
            'Complete your initial payment before this deadline to keep your reservation. '
            'FEASTA checks the payment window when you continue.',
            style: AppTypography.caption.copyWith(
              color: AppColors.mainText,
              height: 1.4,
            ),
          ),
        ],
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          flex: 4,
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),

        const SizedBox(width: AppSpacing.md),

        Expanded(
          flex: 6,
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ],
    );
  }
}

String _checkoutErrorMessage(Object error) {
  if (error is FirebaseFunctionsException &&
      error.code == 'invalid-argument') {
    final details = error.details;
    if (details is Map) {
      if (details['reason'] == 'custom_amount_below_deposit') {
        return 'Custom payment amount cannot be below the required deposit amount.';
      }
      if (details['reason'] == 'custom_amount_above_full') {
        return 'Custom payment amount cannot exceed the full payment amount.';
      }
    }
  }
  if (error is FirebaseFunctionsException &&
      error.code == 'failed-precondition') {
    final details = error.details;
    if (details is Map && details['reason'] == 'custom_amount_not_allowed') {
      return 'Custom payment amount is not enabled for this booking.';
    }
    if (details is Map &&
        details['reason'] == 'initial_payment_reservation_unavailable') {
      final issues = details['issues'];
      if (issues is List && issues.isNotEmpty && issues.first is Map) {
        final first = issues.first as Map;
        final rawMessage = first['message'];
        final message = rawMessage is String ? rawMessage.trim() : '';
        if (first['code'] == 'TIME_CONFLICT' &&
            message.isNotEmpty &&
            message.length <= 180) {
          return '$message Choose another event time, or wait until the conflicting reservation is released.';
        }
      }
      return 'This provider reservation is no longer available for payment. Refresh the booking or choose another time.';
    }
    return 'Payment options have changed. Please review the refreshed options.';
  }
  return 'We could not start secure checkout. Please try again.';
}

String _noPaymentMessage(CustomerProviderPaymentRequest request) {
  if (request.status == 'accepted') {
    return 'Acceptance verification pending. The provider must verify the original acceptance before payment can become available. An elapsed reservation cannot be renewed.';
  }

  if (request.isInitialPaymentWindowElapsed(DateTime.now().toUtc())) {
    return 'The initial payment deadline has passed. FEASTA is updating this booking\'s reservation status.';
  }

  switch (request.paymentStatus) {
    case 'processing':
      return 'Payment confirmation is currently in progress.';

    case 'paid':
      return 'No additional payment is currently due for this provider.';

    case 'failed':
    case 'expired':
      return 'This payment is not currently eligible for another checkout.';

    default:
      return 'No online payment action is currently available.';
  }
}

String _humanize(String value) {
  final normalized = value.trim();

  if (normalized.isEmpty) {
    return 'Unavailable';
  }

  return normalized
      .split('_')
      .where((part) => part.isNotEmpty)
      .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
      .join(' ');
}

String _manilaDeadline(BuildContext context, DateTime deadline) {
  final local = deadline.toUtc().add(const Duration(hours: 8));
  final labels = MaterialLocalizations.of(context);
  final date = labels.formatMediumDate(local);
  final time = labels.formatTimeOfDay(TimeOfDay.fromDateTime(local));
  return '$date $time PHT';
}

String _peso(double amount) {
  final fixed = amount.toStringAsFixed(2);
  final parts = fixed.split('.');
  final digits = parts[0];

  final buffer = StringBuffer();

  for (var index = 0; index < digits.length; index++) {
    final remaining = digits.length - index;

    buffer.write(digits[index]);

    if (remaining > 1 && remaining % 3 == 1) {
      buffer.write(',');
    }
  }

  return '₱${buffer.toString()}.${parts[1]}';
}
