import 'package:cloud_functions/cloud_functions.dart';
import 'package:flutter/material.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/customer_payment_request.dart';
import '../../shared/models/feasta_models.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'payment_status_screen.dart';

typedef CompleteSandboxCheckoutCallback =
    Future<
      ({
        String paymentId,
        String bookingId,
        String providerRequestId,
        String outcome,
        bool applied,
        bool duplicate,
      })
    >
    Function({
      required String paymentId,
      required String outcome,
      required String paymentMethod,
    });

class SandboxCheckoutScreen extends StatefulWidget {
  const SandboxCheckoutScreen({
    required this.booking,
    required this.request,
    required this.option,
    required this.paymentId,
    this.completeCheckout,
    this.onPaymentAuthorized,
    super.key,
  });

  final BookingModel booking;
  final CustomerProviderPaymentRequest request;
  final CustomerPaymentOption option;
  final String paymentId;
  final CompleteSandboxCheckoutCallback? completeCheckout;
  final VoidCallback? onPaymentAuthorized;

  @override
  State<SandboxCheckoutScreen> createState() => _SandboxCheckoutScreenState();
}

class _SandboxMethodOption {
  const _SandboxMethodOption({
    required this.id,
    required this.label,
    required this.description,
    required this.badge,
    required this.icon,
  });

  final String id;
  final String label;
  final String description;
  final String badge;
  final IconData icon;
}

const _sandboxMethods = <_SandboxMethodOption>[
  _SandboxMethodOption(
    id: 'gcash',
    label: 'GCash (Sandbox)',
    description: 'Simulated instant e-wallet authorization',
    badge: 'E-Wallet',
    icon: Icons.smartphone_rounded,
  ),
  _SandboxMethodOption(
    id: 'paymaya',
    label: 'Maya (Sandbox)',
    description: 'Simulated instant Maya wallet confirmation',
    badge: 'E-Wallet',
    icon: Icons.account_balance_wallet_outlined,
  ),
  _SandboxMethodOption(
    id: 'card',
    label: 'Test Card •••• 4242',
    description: 'Simulated Visa debit/credit authorization',
    badge: 'Card',
    icon: Icons.credit_card_rounded,
  ),
];

class _SandboxCheckoutScreenState extends State<SandboxCheckoutScreen> {
  late final FeastaRepository _repository = FeastaRepository();

  String _selectedMethod = 'gcash';
  bool _isSubmitting = false;
  String? _errorMessage;

  String get _amountFormatted =>
      FeastaPriceFormatter.format(widget.option.amountInCentavos / 100);

  ({int providerShareCentavos, int platformFeeCentavos})? get _splitBreakdown {
    final request = widget.request;
    if (!request.isCustomerPaidFee) return null;
    final totalFee =
        request.platformFeeInCentavos ?? request.providerFeeInCentavos;
    if (totalFee == null || totalFee <= 0) return null;

    if (widget.option.choice == CustomerPaymentChoice.remainingBalance) {
      return (
        providerShareCentavos: widget.option.amountInCentavos,
        platformFeeCentavos: 0,
      );
    }

    if (widget.option.amountInCentavos <= totalFee) return null;
    return (
      providerShareCentavos: widget.option.amountInCentavos - totalFee,
      platformFeeCentavos: totalFee,
    );
  }

  Future<void> _authorizePayment() async {
    if (_isSubmitting) return;

    setState(() {
      _isSubmitting = true;
      _errorMessage = null;
    });

    try {
      final complete =
          widget.completeCheckout ?? _repository.completeSandboxMockCheckout;
      await complete(
        paymentId: widget.paymentId,
        outcome: 'paid',
        paymentMethod: _selectedMethod,
      );

      if (!mounted) return;

      if (widget.onPaymentAuthorized != null) {
        setState(() => _isSubmitting = false);
        widget.onPaymentAuthorized!();
        return;
      }
      Navigator.pushReplacement(
        context,
        MaterialPageRoute<void>(
          builder: (_) => PaymentStatusScreen(
            bookingId: widget.booking.id,
            providerRequestId: widget.request.id,
            paymentChoice: widget.option.choice,
            amountInCentavos: widget.option.amountInCentavos,
          ),
        ),
      );
    } on FirebaseFunctionsException catch (error) {
      if (!mounted) return;
      final detail = error.message?.trim() ?? '';
      setState(() {
        _errorMessage = detail.isNotEmpty
            ? detail
            : 'We could not complete this sandbox payment. Please try again.';
        _isSubmitting = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _errorMessage =
            'We could not complete this sandbox payment. Please try again.';
        _isSubmitting = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final split = _splitBreakdown;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(
          'FEASTA Sandbox Checkout',
          style: AppTypography.sectionTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(
            AppSpacing.screen,
            AppSpacing.xs,
            AppSpacing.screen,
            AppSpacing.xl,
          ),
          children: [
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 10,
                  vertical: 5,
                ),
                decoration: BoxDecoration(
                  color: AppColors.warningSubtle,
                  borderRadius: BorderRadius.circular(AppRadius.pill),
                  border: Border.all(
                    color: AppColors.warning.withValues(alpha: 0.3),
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Icon(
                      Icons.science_outlined,
                      size: 14,
                      color: AppColors.warning,
                    ),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(
                        'Sandbox Test Mode · No Real Charge',
                        style: AppTypography.caption.copyWith(
                          color: AppColors.warning,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),

            const SizedBox(height: AppSpacing.md),

            FeastaCard(
              padding: const EdgeInsets.all(AppSpacing.card),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Payment summary',
                    style: AppTypography.cardTitle.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    'Booking ${widget.booking.bookingCode}',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  _SummaryRow(
                    label: 'Provider',
                    value: widget.request.providerBusinessName,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  _SummaryRow(
                    label: 'Service',
                    value: widget.request.packageName,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  _SummaryRow(
                    label: 'Payment type',
                    value: widget.option.choice.label,
                  ),
                  if (split != null) ...[
                    const Padding(
                      padding: EdgeInsets.symmetric(vertical: AppSpacing.sm),
                      child: Divider(height: 1, color: AppColors.border),
                    ),
                    _SummaryRow(
                      label: 'Direct to ${widget.request.providerBusinessName}',
                      value: FeastaPriceFormatter.format(
                        split.providerShareCentavos / 100,
                      ),
                    ),
                    const SizedBox(height: AppSpacing.xs),
                    _SummaryRow(
                      label: 'FEASTA service fee',
                      value: FeastaPriceFormatter.format(
                        split.platformFeeCentavos / 100,
                      ),
                    ),
                  ],
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: AppSpacing.sm),
                    child: Divider(height: 1, color: AppColors.border),
                  ),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          'Total due now',
                          style: AppTypography.cardTitle.copyWith(
                            color: AppColors.mainText,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                      const SizedBox(width: AppSpacing.sm),
                      Text(
                        _amountFormatted,
                        style: AppTypography.sectionTitle.copyWith(
                          color: AppColors.primaryStrong,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),

            const SizedBox(height: AppSpacing.md),

            FeastaCard(
              padding: const EdgeInsets.all(AppSpacing.card),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Choose a simulated payment method',
                    style: AppTypography.cardTitle.copyWith(
                      color: AppColors.mainText,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'Authorizing executes FEASTA payment confirmation and updates your booking without charging real funds.',
                    style: AppTypography.caption.copyWith(
                      color: AppColors.secondaryTextAccessible,
                      height: 1.4,
                    ),
                  ),
                  const SizedBox(height: AppSpacing.md),
                  for (var i = 0; i < _sandboxMethods.length; i++) ...[
                    _MethodTile(
                      option: _sandboxMethods[i],
                      selected: _selectedMethod == _sandboxMethods[i].id,
                      disabled: _isSubmitting,
                      onTap: () {
                        setState(() {
                          _selectedMethod = _sandboxMethods[i].id;
                        });
                      },
                    ),
                    if (i != _sandboxMethods.length - 1)
                      const SizedBox(height: AppSpacing.sm),
                  ],
                  if (_errorMessage != null) ...[
                    const SizedBox(height: AppSpacing.md),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(AppSpacing.sm),
                      decoration: BoxDecoration(
                        color: AppColors.errorSubtle,
                        borderRadius: BorderRadius.circular(AppRadius.medium),
                        border: Border.all(
                          color: AppColors.error.withValues(alpha: 0.28),
                        ),
                      ),
                      child: Text(
                        _errorMessage!,
                        style: AppTypography.caption.copyWith(
                          color: AppColors.error,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ],
                  const SizedBox(height: AppSpacing.lg),
                  FeastaPrimaryButton(
                    label: 'Authorize test payment ($_amountFormatted)',
                    loadingLabel: 'Authorizing test payment...',
                    isLoading: _isSubmitting,
                    icon: const Icon(Icons.lock_outline_rounded),
                    onPressed: _isSubmitting ? null : _authorizePayment,
                  ),
                  const SizedBox(height: AppSpacing.xs),
                  SizedBox(
                    width: double.infinity,
                    child: TextButton(
                      onPressed: _isSubmitting
                          ? null
                          : () => Navigator.of(context).pop(false),
                      child: Text(
                        'Cancel & return',
                        style: AppTypography.label.copyWith(
                          color: AppColors.secondaryTextAccessible,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _MethodTile extends StatelessWidget {
  const _MethodTile({
    required this.option,
    required this.selected,
    required this.disabled,
    required this.onTap,
  });

  final _SandboxMethodOption option;
  final bool selected;
  final bool disabled;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      selected: selected,
      button: true,
      label: '${option.label}, ${option.description}',
      child: Material(
        color: selected
            ? AppColors.primarySubtle.withValues(alpha: 0.7)
            : AppColors.background,
        borderRadius: BorderRadius.circular(AppRadius.medium),
        child: InkWell(
          onTap: disabled ? null : onTap,
          borderRadius: BorderRadius.circular(AppRadius.medium),
          child: Container(
            padding: const EdgeInsets.all(AppSpacing.sm + 2),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(AppRadius.medium),
              border: Border.all(
                color: selected ? AppColors.primary : AppColors.border,
                width: selected ? 1.5 : 1,
              ),
            ),
            child: Row(
              children: [
                Container(
                  width: 38,
                  height: 38,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: selected ? AppColors.primary : AppColors.surface,
                    borderRadius: BorderRadius.circular(AppRadius.small),
                  ),
                  child: Icon(
                    option.icon,
                    size: 20,
                    color: selected
                        ? AppColors.surface
                        : AppColors.secondaryTextAccessible,
                  ),
                ),
                const SizedBox(width: AppSpacing.sm),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        option.label,
                        style: AppTypography.label.copyWith(
                          color: AppColors.mainText,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      const SizedBox(height: 1),
                      Text(
                        option.description,
                        style: AppTypography.caption.copyWith(
                          color: AppColors.secondaryTextAccessible,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: AppSpacing.xs),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(AppRadius.pill),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Text(
                    option.badge,
                    style: AppTypography.caption.copyWith(
                      fontSize: 11,
                      color: AppColors.secondaryTextAccessible,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _SummaryRow extends StatelessWidget {
  const _SummaryRow({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(
          flex: 5,
          child: Text(
            label,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.secondaryTextAccessible,
            ),
          ),
        ),
        const SizedBox(width: AppSpacing.sm),
        Expanded(
          flex: 5,
          child: Text(
            value,
            textAlign: TextAlign.right,
            style: AppTypography.bodySmall.copyWith(
              color: AppColors.mainText,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
      ],
    );
  }
}
