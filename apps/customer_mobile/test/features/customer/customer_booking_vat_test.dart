// ignore_for_file: subtype_of_sealed_class
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:feasta/core/theme/app_theme.dart';
import 'package:feasta/features/customer/customer_payment_tax_breakdown.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:feasta/shared/models/customer_payment_request.dart';

class _FakeDoc extends Fake
    implements DocumentSnapshot<Map<String, dynamic>> {
  _FakeDoc(this._id, this._data);

  final String _id;
  final Map<String, dynamic> _data;

  @override
  String get id => _id;

  @override
  Map<String, dynamic>? data() => _data;
}

void main() {
  final validRequest = <String, dynamic>{
    'amount': 20000,
    'financialSnapshot': <String, dynamic>{
      'schemaVersion': 1,
      'currency': 'PHP',
      'grossAmountInCentavos': 2000000,
      'providerTaxType': 'vat_registered',
      'providerTaxVerificationStatus': 'verified',
    },
  };

  test('shows the VAT already included in the service price', () {
    final vat = customerBookingVatFromRequest(validRequest);
    expect(vat?.taxType, 'vat_registered');
    expect(vat?.includedVatInCentavos, 214286);
    expect(vat?.grossInCentavos, 2000000);
    expect(vat?.exclusiveInCentavos, 1785714);
    expect(
      vat!.exclusiveInCentavos + vat.includedVatInCentavos,
      vat.grossInCentavos,
    );
  });

  test('verified Non-VAT has no VAT component', () {
    final snapshot = Map<String, dynamic>.from(
      validRequest['financialSnapshot'] as Map,
    );
    snapshot['providerTaxType'] = 'non_vat';

    final vat = customerBookingVatFromRequest({
      ...validRequest,
      'financialSnapshot': snapshot,
    });

    expect(vat?.taxType, 'non_vat');
    expect(vat?.includedVatInCentavos, 0);
  });

  test('unverified status cannot produce VAT disclosure', () {
    final snapshot = Map<String, dynamic>.from(
      validRequest['financialSnapshot'] as Map,
    );
    snapshot['providerTaxVerificationStatus'] = 'pending';

    expect(
      customerBookingVatFromRequest({
        ...validRequest,
        'financialSnapshot': snapshot,
      }),
      isNull,
    );
  });

  test('mismatched booking amount is rejected', () {
    expect(
      customerBookingVatFromRequest({...validRequest, 'amount': 19000}),
      isNull,
    );
  });

  test('missing snapshot is unavailable', () {
    expect(customerBookingVatFromRequest({'amount': 20000}), isNull);
  });

  test('fractional centavo amount is rejected', () {
    expect(
      customerBookingVatFromRequest({...validRequest, 'amount': 20000.001}),
      isNull,
    );
  });

  test('special offer VAT and service charge use frozen pricing evidence', () {
    final offer = <String, dynamic>{
      'subtotalInCentavos': 2000000,
      'totalInCentavos': 2000000,
      'deliveryIncluded': true,
      'pricing': <String, dynamic>{
        'schemaVersion': 1,
        'currency': 'PHP',
        'grossAmountInCentavos': 2000000,
        'platformCommissionTotalInCentavos': 150000,
        'providerTaxType': 'vat_registered',
        'providerTaxVerificationStatus': 'verified',
      },
    };

    final vat = customerSpecialOfferVat(offer);
    expect(vat?.taxType, 'vat_registered');
    expect(vat?.includedVatInCentavos, 214286);
    expect(customerSpecialOfferProviderFeeInCentavos(offer), 150000);

    expect(
      customerSpecialOfferProviderFeeInCentavos({
        ...offer,
        'pricing': {
          ...(offer['pricing'] as Map),
          'grossAmountInCentavos': 1900000,
        },
      }),
      isNull,
    );
  });

  test(
    'customer_paid_flat_v1 computes Provider VAT strictly on provider subtotal',
    () {
      final vat = customerBookingVatFromRequest({
        'amount': 1002,
        'financialSnapshot': <String, dynamic>{
          'schemaVersion': 1,
          'currency': 'PHP',
          'serviceSubtotalInCentavos': 100000,
          'grossAmountInCentavos': 100200,
          'platformCommissionModel': 'customer_paid_flat_v1',
          'platformCommissionRateBps': 20,
          'platformCommissionTotalInCentavos': 200,
          'providerTaxType': 'vat_registered',
          'providerTaxVerificationStatus': 'verified',
        },
      });
      expect(vat?.taxType, 'vat_registered');
      expect(vat?.includedVatInCentavos, 10714);
      expect(vat?.grossInCentavos, 100000);
      expect(vat?.exclusiveInCentavos, 89286);
    },
  );

  test(
    'CustomerProviderPaymentRequest.fromDoc reads frozen snapshot commission for regular provider-paid bookings',
    () {
      final request = CustomerProviderPaymentRequest.fromDoc(
        _FakeDoc('req-1', {
          'mainEventId': 'booking-1',
          'providerId': 'provider-1',
          'providerBusinessName': 'Feast Co',
          'packageName': 'Celebration Package',
          'status': 'waiting_for_down_payment',
          'paymentStatus': 'unpaid',
          'amount': 20000,
          'financialSnapshot': {
            'schemaVersion': 1,
            'currency': 'PHP',
            'grossAmountInCentavos': 2000000,
            'platformCommissionTotalInCentavos': 100000,
            'providerTaxType': 'vat_registered',
            'providerTaxVerificationStatus': 'verified',
          },
        }),
        mainEventStatus: 'waiting_for_down_payment',
      );

      expect(request.serviceChargeInCentavos, 100000);
      expect(request.serviceVat?.taxType, 'vat_registered');
      expect(request.serviceVat?.includedVatInCentavos, 214286);
    },
  );

  testWidgets(
    'CustomerPaymentTaxBreakdown matches web Service VAT information across all states without overflow at 320px/2.0x',
    (tester) async {
      tester.view.physicalSize = const Size(320, 740);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);

      const vatRequest = CustomerProviderPaymentRequest(
        id: 'req-vat',
        mainEventId: 'booking-1',
        providerId: 'provider-1',
        providerBusinessName: 'Feast Co',
        packageName: 'Celebration Package',
        status: 'waiting_for_down_payment',
        paymentStatus: 'unpaid',
        settlementStatus: null,
        grossSettledAmountInCentavos: null,
        outstandingAmountInCentavos: null,
        isCustomerPaidFee: true,
        platformFeeInCentavos: 1020,
        platformCommissionRateBps: 20,
        serviceVat: CustomerBookingVat(
          taxType: 'vat_registered',
          includedVatInCentavos: 54643,
          grossInCentavos: 510000,
        ),
        checkoutOptions: [],
      );

      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: const TextScaler.linear(2.0)),
            child: child!,
          ),
          home: const Scaffold(
            body: SingleChildScrollView(
              child: CustomerPaymentTaxBreakdown(
                request: vatRequest,
                compact: true,
              ),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Service VAT information'), findsOneWidget);
      expect(find.text('Included provider VAT (12%)'), findsOneWidget);
      expect(find.text('₱546.43'), findsOneWidget);
      expect(find.text('FEASTA service fee'), findsNothing);
      expect(
        find.text('This booking has no recorded service charge breakdown.'),
        findsNothing,
      );

      await tester.tap(find.text('Tax breakdown'));
      await tester.pumpAndSettle();

      expect(find.text('VAT-exclusive service amount'), findsOneWidget);
      expect(find.text('₱4,553.57'), findsOneWidget);
      expect(tester.takeException(), isNull);

      // Pending request shows waiting-for-acceptance explanation instead of unavailable.
      const pendingRequest = CustomerProviderPaymentRequest(
        id: 'req-pending',
        mainEventId: 'booking-1',
        providerId: 'provider-1',
        providerBusinessName: 'Feast Co',
        packageName: 'Celebration Package',
        status: 'pending',
        paymentStatus: 'unpaid',
        settlementStatus: null,
        grossSettledAmountInCentavos: null,
        outstandingAmountInCentavos: null,
        checkoutOptions: [],
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: const Scaffold(
            body: CustomerPaymentTaxBreakdown(
              request: pendingRequest,
              compact: true,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.text(
          'VAT breakdown is confirmed once the provider accepts this booking.',
        ),
        findsOneWidget,
      );

      // Explicit showServiceCharge (e.g. PaymentStatusScreen) renders fee rate cleanly.
      await tester.pumpWidget(
        MaterialApp(
          theme: AppTheme.light,
          home: const Scaffold(
            body: CustomerPaymentTaxBreakdown(
              request: vatRequest,
              showServiceCharge: true,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.text('FEASTA service fee (0.2%)'), findsOneWidget);
      expect(find.text('₱10.20'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );
}
