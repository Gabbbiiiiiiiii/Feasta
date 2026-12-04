import 'package:feasta/features/customer/event_list/drop_off_quantity_stepper.dart';
import 'package:feasta/features/customer/event_list/event_list_date_check_dialog.dart';
import 'package:feasta/features/customer/event_list/event_list_interactive_helpers.dart';
import 'package:feasta/shared/models/customer_event_list.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

CustomerEventListConfiguration _dropOffConfig({
  String serviceTier = 'drop_off',
  int? orderQuantity = 1,
  String? pricingModel = 'per_bundle',
  int? maxLimit = 3,
  String eventDate = '2030-12-01',
}) => CustomerEventListConfiguration.fromJson({
  'event': {
    'eventType': 'birthday',
    'eventDate': eventDate,
    'eventTime': '17:50',
    'eventEndTime': '18:50',
    'guestCount': 20,
    'eventLocation': 'Ormoc City',
    'eventAddress': 'Brgy. Cogon, Ormoc City',
    'specialRequest': '',
  },
  'serviceTier': serviceTier,
  'orderQuantity': ?orderQuantity,
  'customTheme': '',
  'selectedFoods': <String>[],
  'selectedDecorations': <String>[],
  'selectedFurniture': <String>[],
  'foodChoiceSelections': <Object>[],
  'selectedAddOns': <Object>[],
  'willArrangeOwnAddOns': false,
  'customerArrangedAddOnsNote': '',
  'estimatedTotal': 5100.0,
  'pricingContext': {
    'currency': 'PHP',
    'pricingModel': pricingModel,
    'displayedServicePrice': 5100.0,
    'maxDropOffOrderQuantity': ?maxLimit,
  },
});

void main() {
  group('Drop-Off orderQuantity model validation', () {
    test('allows Drop-Off per_bundle quantities up to provider threshold', () {
      final base = _dropOffConfig();
      expect(base.canAdjustDropOffQuantity, isTrue);
      expect(base.dropOffOrderLimit, 3);

      final updated = base.copyWithDropOffQuantity(3);
      expect(updated, isNotNull);
      expect(updated!.effectiveOrderQuantity, 3);
      expect(updated.estimatedTotal, 15300.0);

      expect(base.copyWithDropOffQuantity(4), isNull);
    });

    test('disables quantity stepper for non-drop-off, per_pax, and max=1', () {
      expect(
        _dropOffConfig(serviceTier: 'buffet_setup').canAdjustDropOffQuantity,
        isFalse,
      );
      expect(
        _dropOffConfig(serviceTier: 'full_service').canAdjustDropOffQuantity,
        isFalse,
      );
      expect(
        _dropOffConfig(pricingModel: 'per_pax').canAdjustDropOffQuantity,
        isFalse,
      );
      expect(_dropOffConfig(maxLimit: 1).canAdjustDropOffQuantity, isFalse);

      expect(
        () => _dropOffConfig(serviceTier: 'buffet_setup', orderQuantity: 2),
        throwsFormatException,
      );
      expect(
        () => _dropOffConfig(orderQuantity: 4, maxLimit: 3),
        throwsFormatException,
      );
    });
  });

  group('DropOffQuantityStepper widget', () {
    testWidgets('displays threshold and disables + with notice at limit', (
      tester,
    ) async {
      int latest = 1;
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: DropOffQuantityStepper(
              quantity: 1,
              maxQuantity: 3,
              packageName: 'Lechon Belly Package',
              onChanged: (value) => latest = value,
            ),
          ),
        ),
      );

      expect(find.text('Drop-Off · Max 3 per order'), findsOneWidget);
      await tester.tap(
        find.byKey(const ValueKey('drop_off_plus_Lechon Belly Package')),
      );
      expect(latest, 2);

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: DropOffQuantityStepper(
              quantity: 3,
              maxQuantity: 3,
              packageName: 'Lechon Belly Package',
              onChanged: (value) => latest = value,
            ),
          ),
        ),
      );

      expect(find.text('Max 3 packages per order reached.'), findsOneWidget);
      final plusButton = tester.widget<IconButton>(
        find.byKey(const ValueKey('drop_off_plus_Lechon Belly Package')),
      );
      expect(plusButton.onPressed, isNull);
    });
  });

  group('EventListDateCheckDialog widget', () {
    testWidgets(
      'allows adding on Different date without Book separately or overwriting existing dates',
      (tester) async {
        const plan = ActiveMobileEventPlan(
          eventDate: '2030-12-01',
          eventLocation: 'Ormoc City',
          hasDateMismatch: false,
          distinctDates: ['2030-12-01'],
          configuredProviders: [],
        );
        EventListDateCheckResult? result;

        await tester.pumpWidget(
          MaterialApp(
            home: Builder(
              builder: (context) => Scaffold(
                body: ElevatedButton(
                  onPressed: () async {
                    result = await showEventListDateCheckDialog(
                      context: context,
                      targetProviderId: 'provider_1234',
                      targetProviderName: 'bagong business',
                      targetPackageName: 'Lechon Belly Package',
                      activePlan: plan,
                      targetProviderServiceAreas: const ['Ormoc City, Leyte'],
                    );
                  },
                  child: const Text('Open'),
                ),
              ),
            ),
          ),
        );

        await tester.tap(find.text('Open'));
        await tester.pumpAndSettle();

        expect(find.text('Different date'), findsOneWidget);

        // Select Different date -> Add to Event List remains enabled and no Book separately option
        await tester.tap(find.text('Different date'));
        await tester.pumpAndSettle();
        expect(find.textContaining('Book'), findsOneWidget); // only dialog title
        expect(find.textContaining('separately'), findsNothing);
        final addBtn = tester.widget<FilledButton>(
          find.widgetWithText(FilledButton, 'Add to Event List'),
        );
        expect(addBtn.onPressed, isNotNull);

        await tester.tap(find.widgetWithText(FilledButton, 'Add to Event List'));
        await tester.pumpAndSettle();

        expect(result?.kind, EventListDateCheckOutcomeKind.proceedAdd);
        expect(result?.resolvedEventDate, isNull);
      },
    );
  });
}
