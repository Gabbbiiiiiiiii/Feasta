import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:printing/printing.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_typography.dart';
import '../../core/widgets/widgets.dart';
import '../../shared/models/customer_payment_request.dart';
import '../../shared/models/feasta_models.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import 'customer_payment_receipt_pdf.dart';
import 'customer_payment_tax_breakdown.dart';

typedef ReceiptPdfAction =
    Future<void> Function(Uint8List pdfBytes, String fileName);

/// Printable FEASTA platform payment receipt for a settled provider request.
/// Uses customer-readable provider-request settlement fields only.
/// Payment documents remain admin/server-only, matching web receipt authority.
class CustomerPaymentReceiptScreen extends StatefulWidget {
  const CustomerPaymentReceiptScreen({
    required this.bookingId,
    required this.providerRequestId,
    this.bookingStream,
    this.requestStream,
    this.onPrintPdf,
    this.onSharePdf,
    super.key,
  });

  final String bookingId;
  final String providerRequestId;
  final Stream<BookingModel?>? bookingStream;
  final Stream<CustomerProviderPaymentRequest?>? requestStream;
  final ReceiptPdfAction? onPrintPdf;
  final ReceiptPdfAction? onSharePdf;

  @override
  State<CustomerPaymentReceiptScreen> createState() =>
      _CustomerPaymentReceiptScreenState();
}

class _CustomerPaymentReceiptScreenState
    extends State<CustomerPaymentReceiptScreen> {
  late Stream<BookingModel?> _bookingStream;
  Stream<CustomerProviderPaymentRequest?>? _requestStream;
  String? _boundRequestKey;
  bool _printing = false;
  bool _sharing = false;

  bool get _busy => _printing || _sharing;

  @override
  void initState() {
    super.initState();
    _bookingStream =
        widget.bookingStream ?? FeastaRepository().bookingById(widget.bookingId);
  }

  @override
  void didUpdateWidget(covariant CustomerPaymentReceiptScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.bookingId != widget.bookingId ||
        oldWidget.bookingStream != widget.bookingStream) {
      _bookingStream =
          widget.bookingStream ??
          FeastaRepository().bookingById(widget.bookingId);
      _requestStream = null;
      _boundRequestKey = null;
    } else if (oldWidget.providerRequestId != widget.providerRequestId ||
        oldWidget.requestStream != widget.requestStream) {
      _requestStream = null;
      _boundRequestKey = null;
    }
  }

  Stream<CustomerProviderPaymentRequest?> _resolveRequestStream(
    BookingModel booking,
  ) {
    if (widget.requestStream != null) {
      return widget.requestStream!;
    }
    final key = '${booking.id}:${booking.status}:${widget.providerRequestId}';
    if (_requestStream == null || _boundRequestKey != key) {
      _boundRequestKey = key;
      _requestStream = FeastaRepository().customerPaymentRequestById(
        bookingId: booking.id,
        mainEventStatus: booking.status,
        providerRequestId: widget.providerRequestId,
      );
    }
    return _requestStream!;
  }

  Future<void> _printReceipt(
    BookingModel booking,
    CustomerProviderPaymentRequest request,
  ) async {
    if (_busy) return;
    setState(() => _printing = true);
    try {
      final fileName = receiptPdfFileName(booking);
      if (widget.onPrintPdf != null) {
        final bytes = await buildPaymentReceiptPdf(
          booking: booking,
          request: request,
        );
        await widget.onPrintPdf!(bytes, fileName);
      } else {
        await Printing.layoutPdf(
          name: fileName,
          onLayout: (format) => buildPaymentReceiptPdf(
            booking: booking,
            request: request,
            format: format,
          ),
        );
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text(
              'Unable to open print preview right now. Please try again.',
            ),
          ),
        );
    } finally {
      if (mounted) {
        setState(() => _printing = false);
      }
    }
  }

  Future<void> _shareReceipt(
    BookingModel booking,
    CustomerProviderPaymentRequest request,
  ) async {
    if (_busy) return;
    setState(() => _sharing = true);
    try {
      final fileName = receiptPdfFileName(booking);
      final bytes = await buildPaymentReceiptPdf(
        booking: booking,
        request: request,
      );
      if (widget.onSharePdf != null) {
        await widget.onSharePdf!(bytes, fileName);
      } else {
        await Printing.sharePdf(bytes: bytes, filename: fileName);
      }
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context)
        ..hideCurrentSnackBar()
        ..showSnackBar(
          const SnackBar(
            content: Text(
              'Unable to share this PDF receipt right now. Please try again.',
            ),
          ),
        );
    } finally {
      if (mounted) {
        setState(() => _sharing = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    return StreamBuilder<BookingModel?>(
      stream: _bookingStream,
      builder: (context, bookingSnapshot) {
        final booking = bookingSnapshot.data;

        if (bookingSnapshot.connectionState == ConnectionState.waiting &&
            booking == null) {
          return _buildShell(
            body: const Center(child: CircularProgressIndicator()),
          );
        }

        if (bookingSnapshot.hasError || booking == null) {
          return _buildShell(
            body: const FeastaApplicationErrorState(
              kind: FeastaErrorKind.load,
              message: 'We could not load the booking for this receipt.',
            ),
          );
        }

        return StreamBuilder<CustomerProviderPaymentRequest?>(
          stream: _resolveRequestStream(booking),
          builder: (context, requestSnapshot) {
            final request = requestSnapshot.data;

            if (requestSnapshot.connectionState == ConnectionState.waiting &&
                request == null) {
              return _buildShell(
                body: const Center(child: CircularProgressIndicator()),
              );
            }

            if (requestSnapshot.hasError || request == null) {
              return _buildShell(
                body: const FeastaApplicationErrorState(
                  kind: FeastaErrorKind.load,
                  message: 'This payment receipt is unavailable.',
                ),
              );
            }

            if (!request.canViewPaymentReceipt) {
              return _buildShell(
                body: const FeastaEmptyState(
                  icon: Icons.receipt_long_outlined,
                  title: 'Receipt not ready',
                  message:
                      'A payment receipt appears after FEASTA confirms a '
                      'settled provider payment for this booking.',
                ),
              );
            }

            return _buildShell(
              actions: [
                IconButton(
                  key: const Key('receipt_appbar_print'),
                  tooltip: 'Print receipt',
                  onPressed: _busy ? null : () => _printReceipt(booking, request),
                  icon: _printing
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: AppColors.primaryStrong,
                          ),
                        )
                      : const Icon(
                          Icons.print_outlined,
                          color: AppColors.primaryStrong,
                        ),
                ),
              ],
              body: ListView(
                padding: const EdgeInsets.fromLTRB(
                  AppSpacing.screen,
                  AppSpacing.sm,
                  AppSpacing.screen,
                  AppSpacing.massive,
                ),
                children: [
                  _ReceiptPaper(booking: booking, request: request),
                  const SizedBox(height: AppSpacing.lg),
                  FeastaPrimaryButton(
                    key: const Key('receipt_print_button'),
                    label: _printing
                        ? 'Preparing print preview...'
                        : 'Print / Save as PDF',
                    icon: const Icon(Icons.print_rounded),
                    onPressed: _busy
                        ? null
                        : () => _printReceipt(booking, request),
                  ),
                  const SizedBox(height: AppSpacing.sm),
                  FeastaSecondaryButton(
                    key: const Key('receipt_share_button'),
                    label: _sharing
                        ? 'Preparing PDF receipt...'
                        : 'Share PDF receipt',
                    icon: const Icon(Icons.share_outlined),
                    onPressed: _busy
                        ? null
                        : () => _shareReceipt(booking, request),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }

  Widget _buildShell({required Widget body, List<Widget>? actions}) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        title: Text(
          'Payment Receipt',
          style: AppTypography.sectionTitle.copyWith(
            color: AppColors.mainText,
            fontWeight: FontWeight.w900,
          ),
        ),
        actions: actions,
      ),
      body: body,
    );
  }
}

class _ReceiptPaper extends StatelessWidget {
  const _ReceiptPaper({required this.booking, required this.request});

  final BookingModel booking;
  final CustomerProviderPaymentRequest request;

  @override
  Widget build(BuildContext context) {
    final bookingRef = booking.bookingCode.trim().isNotEmpty
        ? booking.bookingCode.trim()
        : booking.id;
    final references = request.paymentReferenceIds;
    final settled = request.grossSettledAmountInCentavos;
    final outstanding = request.outstandingAmountInCentavos;
    final serviceCharge = request.serviceChargeInCentavos;
    final paidAt = request.paidAt;
    final statusStyle = _statusStyle(request.paymentStatus);

    return DecoratedBox(
      decoration: BoxDecoration(
        boxShadow: [
          BoxShadow(
            color: AppColors.shadow.withValues(alpha: 0.12),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            decoration: const BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.only(
                topLeft: Radius.circular(AppRadius.large),
                topRight: Radius.circular(AppRadius.large),
              ),
              border: Border(
                top: BorderSide(color: AppColors.border),
                left: BorderSide(color: AppColors.border),
                right: BorderSide(color: AppColors.border),
              ),
            ),
            child: ClipRRect(
              borderRadius: const BorderRadius.only(
                topLeft: Radius.circular(AppRadius.large - 1),
                topRight: Radius.circular(AppRadius.large - 1),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Top FEASTA emerald receipt stripe.
                  Container(height: 6, color: AppColors.primary),

                  // Receipt header band.
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpacing.card,
                      AppSpacing.lg,
                      AppSpacing.card,
                      AppSpacing.md,
                    ),
                    child: Column(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          alignment: Alignment.center,
                          decoration: const BoxDecoration(
                            color: AppColors.primarySubtle,
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(
                            Icons.receipt_long_rounded,
                            color: AppColors.primaryStrong,
                            size: 22,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        Text(
                          'FEASTA',
                          textAlign: TextAlign.center,
                          style: AppTypography.label.copyWith(
                            color: AppColors.primaryStrong,
                            fontWeight: FontWeight.w900,
                            letterSpacing: 2.4,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          'OFFICIAL PLATFORM PAYMENT RECEIPT',
                          textAlign: TextAlign.center,
                          style: AppTypography.caption.copyWith(
                            color: AppColors.secondaryTextAccessible,
                            fontWeight: FontWeight.w700,
                            letterSpacing: 0.9,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.sm + 2),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: AppSpacing.md,
                            vertical: AppSpacing.xs,
                          ),
                          decoration: BoxDecoration(
                            color: statusStyle.background,
                            borderRadius: BorderRadius.circular(AppRadius.pill),
                            border: Border.all(
                              color: statusStyle.foreground.withValues(
                                alpha: 0.25,
                              ),
                            ),
                          ),
                          child: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              Icon(
                                statusStyle.icon,
                                size: 15,
                                color: statusStyle.foreground,
                              ),
                              const SizedBox(width: 6),
                              Flexible(
                                child: Text(
                                  _humanize(request.paymentStatus),
                                  style: AppTypography.caption.copyWith(
                                    color: statusStyle.foreground,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        if (paidAt != null) ...[
                          const SizedBox(height: AppSpacing.xs + 2),
                          Text(
                            _formatPaidAt(paidAt),
                            textAlign: TextAlign.center,
                            style: AppTypography.caption.copyWith(
                              color: AppColors.secondaryTextAccessible,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),

                  const _TicketDivider(),

                  // Amount paid centerpiece.
                  Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: AppSpacing.card,
                      vertical: AppSpacing.md,
                    ),
                    child: Column(
                      children: [
                        Text(
                          'AMOUNT PAID',
                          style: AppTypography.caption.copyWith(
                            color: AppColors.secondaryTextAccessible,
                            fontWeight: FontWeight.w800,
                            letterSpacing: 1.2,
                          ),
                        ),
                        const SizedBox(height: AppSpacing.xs),
                        if (settled != null)
                          FeastaPriceText(
                            amount: settled / 100,
                            decimalDigits: 2,
                            semanticLabel: 'Amount paid',
                            style: AppTypography.pageTitle.copyWith(
                              fontSize: 28,
                              color: AppColors.primaryStrong,
                              fontWeight: FontWeight.w900,
                            ),
                          )
                        else
                          Text(
                            'Unavailable',
                            style: AppTypography.cardTitle.copyWith(
                              color: AppColors.secondaryTextAccessible,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        if (outstanding != null && outstanding == 0) ...[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Paid in full · ₱0.00 balance',
                            textAlign: TextAlign.center,
                            style: AppTypography.caption.copyWith(
                              color: AppColors.success,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ] else if (outstanding != null && outstanding > 0) ...[
                          const SizedBox(height: AppSpacing.xs),
                          Text(
                            'Remaining balance: ${FeastaPriceFormatter.format(outstanding / 100)}',
                            textAlign: TextAlign.center,
                            style: AppTypography.caption.copyWith(
                              color: AppColors.secondaryTextAccessible,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),

                  const _DashedRule(),

                  // Receipt metadata block.
                  Padding(
                    padding: const EdgeInsets.all(AppSpacing.card),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const _ReceiptSectionLabel('RECEIPT DETAILS'),
                        const SizedBox(height: AppSpacing.sm + 2),
                        _ReceiptInfoRow(
                          label: 'Booking ref.',
                          value: bookingRef,
                          monospace: true,
                          copyable: true,
                        ),
                        if (references.isNotEmpty) ...[
                          const SizedBox(height: AppSpacing.sm),
                          _ReceiptInfoRow(
                            label: references.length == 1
                                ? 'Payment ref.'
                                : 'Payment refs.',
                            value: references.join('\n'),
                            monospace: true,
                            copyable: true,
                          ),
                        ],
                        const SizedBox(height: AppSpacing.sm),
                        _ReceiptInfoRow(
                          label: 'Provider',
                          value: request.providerBusinessName,
                        ),
                        const SizedBox(height: AppSpacing.sm),
                        _ReceiptInfoRow(
                          label: 'Service',
                          value: request.packageName,
                        ),
                        if (request.settlementStatus != null) ...[
                          const SizedBox(height: AppSpacing.sm),
                          _ReceiptInfoRow(
                            label: 'Settlement',
                            value: _humanize(request.settlementStatus!),
                          ),
                        ],
                      ],
                    ),
                  ),

                  const _DashedRule(),

                  // Itemized transaction summary.
                  Padding(
                    padding: const EdgeInsets.all(AppSpacing.card),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const _ReceiptSectionLabel('TRANSACTION SUMMARY'),
                        const SizedBox(height: AppSpacing.sm + 2),
                        if (settled != null &&
                            request.isCustomerPaidFee &&
                            serviceCharge != null &&
                            serviceCharge <= settled) ...[
                          _AmountRow(
                            label: 'Service subtotal',
                            amountInCentavos: settled - serviceCharge,
                          ),
                          const SizedBox(height: AppSpacing.xs + 2),
                          _AmountRow(
                            label: _serviceFeeLabel(request),
                            amountInCentavos: serviceCharge,
                            prefix: '+',
                          ),
                          const Padding(
                            padding: EdgeInsets.symmetric(
                              vertical: AppSpacing.sm,
                            ),
                            child: Divider(height: 1, color: AppColors.border),
                          ),
                          _AmountRow(
                            label: 'Total paid',
                            amountInCentavos: settled,
                            emphasized: true,
                          ),
                          const SizedBox(height: AppSpacing.xs + 2),
                          Text(
                            'Customer-paid platform service fee. Your provider receives '
                            '100% of the service subtotal directly, and FEASTA retains '
                            'only the service fee.',
                            style: AppTypography.caption.copyWith(
                              color: AppColors.secondaryTextAccessible,
                              height: 1.4,
                            ),
                          ),
                        ] else ...[
                          if (settled != null)
                            _AmountRow(
                              label: 'Amount paid',
                              amountInCentavos: settled,
                              emphasized: true,
                            )
                          else
                            Text(
                              'Settled amount unavailable for this receipt.',
                              style: AppTypography.bodySmall.copyWith(
                                color: AppColors.secondaryTextAccessible,
                              ),
                            ),
                          if (serviceCharge != null) ...[
                            const SizedBox(height: AppSpacing.sm),
                            _AmountRow(
                              label: 'Service charge',
                              amountInCentavos: serviceCharge,
                            ),
                            const SizedBox(height: AppSpacing.xs),
                            Text(
                              'Service charge is deducted from provider proceeds. '
                              'It is not an additional customer charge.',
                              style: AppTypography.caption.copyWith(
                                color: AppColors.secondaryTextAccessible,
                                height: 1.4,
                              ),
                            ),
                          ],
                        ],
                        if (outstanding != null) ...[
                          const Padding(
                            padding: EdgeInsets.symmetric(
                              vertical: AppSpacing.sm,
                            ),
                            child: Divider(height: 1, color: AppColors.border),
                          ),
                          _AmountRow(
                            label: 'Remaining balance',
                            amountInCentavos: outstanding,
                          ),
                        ],
                      ],
                    ),
                  ),

                  const _DashedRule(),

                  // Service VAT information inside receipt.
                  Padding(
                    padding: const EdgeInsets.all(AppSpacing.card),
                    child: CustomerPaymentTaxBreakdown(
                      request: request,
                      compact: true,
                    ),
                  ),

                  const _DashedRule(),

                  // Footer disclaimer.
                  Padding(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpacing.card,
                      AppSpacing.md,
                      AppSpacing.card,
                      AppSpacing.lg,
                    ),
                    child: Text(
                      'This Payment Receipt is a FEASTA platform payment record for the '
                      'settled provider request shown. It is not a statutory fiscal document.',
                      textAlign: TextAlign.center,
                      style: AppTypography.caption.copyWith(
                        color: AppColors.secondaryTextAccessible,
                        height: 1.45,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
          // Serrated / scalloped bottom paper receipt edge.
          const SizedBox(
            height: 12,
            child: CustomPaint(painter: _ReceiptTearEdgePainter()),
          ),
        ],
      ),
    );
  }
}

class _ReceiptSectionLabel extends StatelessWidget {
  const _ReceiptSectionLabel(this.title);

  final String title;

  @override
  Widget build(BuildContext context) {
    return Text(
      title,
      style: AppTypography.caption.copyWith(
        color: AppColors.secondaryTextAccessible,
        fontWeight: FontWeight.w800,
        letterSpacing: 1.1,
      ),
    );
  }
}

class _ReceiptInfoRow extends StatelessWidget {
  const _ReceiptInfoRow({
    required this.label,
    required this.value,
    this.monospace = false,
    this.copyable = false,
  });

  final String label;
  final String value;
  final bool monospace;
  final bool copyable;

  Future<void> _copy(BuildContext context) async {
    await Clipboard.setData(ClipboardData(text: value));
    if (!context.mounted) return;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text('$label copied.'),
          duration: const Duration(seconds: 2),
        ),
      );
  }

  @override
  Widget build(BuildContext context) {
    final stack = MediaQuery.textScalerOf(context).scale(1) >= 1.35;
    final labelStyle = AppTypography.bodySmall.copyWith(
      color: AppColors.secondaryTextAccessible,
      fontWeight: FontWeight.w600,
    );
    final valueStyle = AppTypography.bodySmall.copyWith(
      color: AppColors.mainText,
      fontWeight: FontWeight.w700,
      fontFamily: monospace ? 'monospace' : null,
      fontSize: monospace ? 12.5 : null,
    );

    final valueWidget = copyable
        ? InkWell(
            borderRadius: BorderRadius.circular(AppRadius.small),
            onTap: () => _copy(context),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Flexible(
                    child: Text(
                      value,
                      textAlign: stack ? TextAlign.left : TextAlign.right,
                      style: valueStyle,
                    ),
                  ),
                  const SizedBox(width: 4),
                  const Padding(
                    padding: EdgeInsets.only(top: 1),
                    child: Icon(
                      Icons.copy_rounded,
                      size: 14,
                      color: AppColors.secondaryTextAccessible,
                    ),
                  ),
                ],
              ),
            ),
          )
        : Text(
            value,
            textAlign: stack ? TextAlign.left : TextAlign.right,
            style: valueStyle,
          );

    if (stack) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: labelStyle),
          const SizedBox(height: 2),
          valueWidget,
        ],
      );
    }

    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Expanded(flex: 2, child: Text(label, style: labelStyle)),
        const SizedBox(width: AppSpacing.md),
        Expanded(
          flex: 3,
          child: Align(
            alignment: Alignment.centerRight,
            child: valueWidget,
          ),
        ),
      ],
    );
  }
}

class _AmountRow extends StatelessWidget {
  const _AmountRow({
    required this.label,
    required this.amountInCentavos,
    this.emphasized = false,
    this.prefix = '',
  });

  final String label;
  final int amountInCentavos;
  final bool emphasized;
  final String prefix;

  @override
  Widget build(BuildContext context) {
    final stack = MediaQuery.textScalerOf(context).scale(1) >= 1.35;
    final labelStyle =
        (emphasized ? AppTypography.cardTitle : AppTypography.bodySmall)
            .copyWith(
              color: AppColors.mainText,
              fontWeight: emphasized ? FontWeight.w900 : FontWeight.w600,
            );
    final formatted =
        '$prefix${FeastaPriceFormatter.format(amountInCentavos / 100)}';
    final amountStyle =
        (emphasized ? AppTypography.cardTitle : AppTypography.bodySmall)
            .copyWith(
              color: emphasized ? AppColors.primaryStrong : AppColors.mainText,
              fontWeight: emphasized ? FontWeight.w900 : FontWeight.w800,
            );

    if (stack) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: labelStyle),
          const SizedBox(height: 2),
          Text(formatted, style: amountStyle),
        ],
      );
    }

    return Row(
      children: [
        Expanded(child: Text(label, style: labelStyle)),
        const SizedBox(width: AppSpacing.md),
        Text(formatted, style: amountStyle),
      ],
    );
  }
}

class _TicketDivider extends StatelessWidget {
  const _TicketDivider();

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 22,
      child: Stack(
        alignment: Alignment.center,
        children: [
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: _DashedLine(),
          ),
          Positioned(
            left: -11,
            child: Container(
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                color: AppColors.background,
                shape: BoxShape.circle,
                border: Border.all(color: AppColors.border),
              ),
            ),
          ),
          Positioned(
            right: -11,
            child: Container(
              width: 22,
              height: 22,
              decoration: BoxDecoration(
                color: AppColors.background,
                shape: BoxShape.circle,
                border: Border.all(color: AppColors.border),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _DashedRule extends StatelessWidget {
  const _DashedRule();

  @override
  Widget build(BuildContext context) {
    return const Padding(
      padding: EdgeInsets.symmetric(horizontal: AppSpacing.card),
      child: _DashedLine(),
    );
  }
}

class _DashedLine extends StatelessWidget {
  const _DashedLine();

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 1,
      width: double.infinity,
      child: CustomPaint(painter: _DashedLinePainter()),
    );
  }
}

class _DashedLinePainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = AppColors.border
      ..strokeWidth = 1;
    const dashWidth = 5.0;
    const dashSpace = 4.0;
    var x = 0.0;
    while (x < size.width) {
      canvas.drawLine(
        Offset(x, 0),
        Offset((x + dashWidth).clamp(0.0, size.width), 0),
        paint,
      );
      x += dashWidth + dashSpace;
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _ReceiptTearEdgePainter extends CustomPainter {
  const _ReceiptTearEdgePainter();

  @override
  void paint(Canvas canvas, Size size) {
    const toothWidth = 14.0;
    final fillPaint = Paint()
      ..color = AppColors.surface
      ..style = PaintingStyle.fill;
    final borderPaint = Paint()
      ..color = AppColors.border
      ..strokeWidth = 1
      ..style = PaintingStyle.stroke;

    final count = (size.width / toothWidth).floor().clamp(1, 200);
    final actualWidth = size.width / count;

    final fillPath = Path()..moveTo(0, 0);
    final edgePath = Path()..moveTo(0, 0);

    for (var i = 0; i < count; i++) {
      final left = i * actualWidth;
      final mid = left + actualWidth / 2;
      final right = left + actualWidth;
      fillPath
        ..lineTo(mid, size.height - 1)
        ..lineTo(right, 0);
      edgePath
        ..lineTo(mid, size.height - 1)
        ..lineTo(right, 0);
    }

    fillPath
      ..lineTo(size.width, 0)
      ..close();

    canvas.drawPath(fillPath, fillPaint);
    canvas.drawPath(edgePath, borderPaint);
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

({Color background, Color foreground, IconData icon}) _statusStyle(
  String status,
) {
  switch (status) {
    case 'paid':
      return (
        background: AppColors.successSubtle,
        foreground: AppColors.success,
        icon: Icons.check_circle_outline_rounded,
      );
    case 'partially_refunded':
    case 'refunded':
      return (
        background: AppColors.warningSubtle,
        foreground: AppColors.warning,
        icon: Icons.replay_rounded,
      );
    default:
      return (
        background: AppColors.primarySubtle,
        foreground: AppColors.primaryStrong,
        icon: Icons.verified_outlined,
      );
  }
}

String _serviceFeeLabel(CustomerProviderPaymentRequest request) {
  final rateBps = request.platformCommissionRateBps;
  if (rateBps == null || rateBps <= 0) {
    return 'FEASTA service fee';
  }
  final percent = rateBps / 100;
  final formatted = rateBps % 100 == 0
      ? '${percent.toInt()}'
      : percent
            .toStringAsFixed(2)
            .replaceFirst(RegExp(r'0+$'), '')
            .replaceFirst(RegExp(r'\.$'), '');
  return 'FEASTA service fee ($formatted%)';
}

String _humanize(String value) {
  if (value.trim().isEmpty) return value;
  return value
      .split('_')
      .where((part) => part.isNotEmpty)
      .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
      .join(' ');
}

String _formatPaidAt(DateTime value) {
  final manila = value.toUtc().add(const Duration(hours: 8));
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
  final hour = manila.hour % 12 == 0 ? 12 : manila.hour % 12;
  final minute = manila.minute.toString().padLeft(2, '0');
  final period = manila.hour >= 12 ? 'PM' : 'AM';
  return '${months[manila.month - 1]} ${manila.day}, ${manila.year} · '
      '$hour:$minute $period PHT';
}
