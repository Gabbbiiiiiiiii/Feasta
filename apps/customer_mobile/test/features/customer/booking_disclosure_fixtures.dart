import 'package:feasta/shared/models/booking_contract.dart';
import 'package:feasta/shared/models/booking_refund_policy.dart';
import 'package:feasta/shared/models/event_customization_data.dart';

Map<String, dynamic> serverAmountDisclosure({
  String provider = 'provider_123',
  int grossAmountInCentavos = 100001,
}) => {'providerId': provider, 'grossAmountInCentavos': grossAmountInCentavos};

BookingSelection disclosureSelection({
  String provider = 'provider_123',
  String package = 'package_123',
  String? tier = 'full_service',
  String? theme = 'garden',
  DateTime? date,
  String start = '14:00',
  String end = '18:00',
  int guests = 50,
  String type = 'wedding',
  String address = 'Main Street',
  String location = 'Ormoc City',
  String notes = '',
  bool own = false,
  String ownNotes = '',
  List<String> foods = const ['Rice'],
  List<String> decor = const ['Flowers'],
  List<String> furniture = const ['Tables'],
  List<Map<String, dynamic>> addons = const [],
}) => BookingSelection(
  providerId: provider,
  packageId: package,
  customization: EventCustomizationData(
    eventType: type,
    eventDate: date ?? DateTime(2030, 1, 5),
    eventTime: start,
    eventEndTime: end,
    guestCount: guests,
    eventLocation: location,
    eventAddress: address,
    selectedFoods: foods,
    selectedDecorations: decor,
    selectedFurniture: furniture,
    selectedAddOns: addons,
    willArrangeOwnAddOns: own,
    customerArrangedAddOnsNote: ownNotes,
    specialRequest: notes,
    serviceTier: tier,
    packageThemeId: theme,
  ),
);

Map<String, dynamic> marketplaceFixture({String id = 'addon_456'}) => {
  'addonId': id,
  'providerId': 'provider_456',
  'source': 'feasta_addon_provider',
};

Future<Set<String>> fixtureProviders(BookingDisclosureRequest request) =>
    request.expectedProviderIds(
      lookupOwner: (id) async => switch (id) {
        'addon_123' => 'provider_123',
        'addon_456' || 'addon_789' => 'provider_456',
        _ => null,
      },
    );
