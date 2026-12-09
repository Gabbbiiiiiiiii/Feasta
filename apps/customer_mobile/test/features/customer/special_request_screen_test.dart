import 'package:feasta/core/widgets/widgets.dart';
import 'package:feasta/features/customer/package_details_screen.dart';
import 'package:feasta/features/customer/special_request_screen.dart';
import 'package:feasta/shared/models/provider_calendar_month.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_auth_platform_interface/firebase_auth_platform_interface.dart';
import 'package:firebase_core/firebase_core.dart';
// ignore: depend_on_referenced_packages
import 'package:firebase_core_platform_interface/test.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'booking_preparation_flow_test.dart'
    show PreparationAuth, PreparationRepository;
import 'booking_preparation_test.dart' show preparationPackage;
import 'provider_discovery_test.dart' show GuestAuth, provider;

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUpAll(() async {
    setupFirebaseCoreMocks();
    await Firebase.initializeApp();
    FirebaseAuthPlatform.instance = PreparationAuth();
  });

  test('special request status labels match web customer copy', () {
    expect(specialRequestStatus('pending_review').label, 'Under review');
    expect(
      specialRequestStatus('needs_clarification').label,
      'Provider needs more details',
    );
    expect(
      specialRequestStatus('quotation_sent').label,
      'Price offer received',
    );
    expect(
      specialRequestStatus('converted_to_booking').tone,
      FeastaStatusTone.success,
    );
    expect(specialRequestStatus('declined').tone, FeastaStatusTone.error);
  });

  test('event dates use civil calendar keys like the provider calendar', () {
    expect(calendarDateKey(DateTime(2027, 2, 5)), '2027-02-05');
    expect(calendarDateKey(DateTime(2027, 11, 20)), '2027-11-20');
  });

  test('money formatting stays peso-prefixed for published estimates', () {
    expect(specialRequestMoney(1250), '₱1250.00');
    expect(specialRequestMoney(99.5), '₱99.50');
  });

  testWidgets(
    'PackageDetailsScreen hides Special Request CTA so Customize is the only new Drop-Off entry',
    (tester) async {
      GuestAuth.signedIn = true;
      PreparationAuth.owner = 'customer-1';

      await tester.pumpWidget(
        MaterialApp(
          home: PackageDetailsScreen(
            provider: provider(),
            eventPackage: preparationPackage({
              'serviceOptions': {
                'drop_off': {'enabled': true, 'price': 6000},
              },
            }),
            repository: PreparationRepository(),
            bookingEligibilityCheck: (_) async => true,
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Special Request'), findsNothing);
      expect(find.byType(SpecialRequestForm), findsNothing);
      expect(find.text('Select Package'), findsOneWidget);
    },
  );
}
