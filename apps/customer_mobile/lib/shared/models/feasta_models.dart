import 'food_choice_v2.dart';
import 'offering_discount.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import '../../core/constants/status_constants.dart';
import '../../core/enums/domain_enum_serializers.dart' as domain;
import '../../core/domain/provider_onboarding.dart';

DateTime? dateFromTimestamp(dynamic value) {
  if (value == null) return null;
  if (value is Timestamp) return value.toDate();
  return null;
}

double doubleFromValue(dynamic value) {
  if (value == null) return 0;
  if (value is int) return value.toDouble();
  if (value is double) return value;
  return 0;
}

int intFromValue(dynamic value) {
  if (value == null) return 0;
  if (value is int) return value;
  if (value is double) return value.toInt();
  return 0;
}

List<String> stringListFromValue(dynamic value) {
  if (value == null) return [];
  return List<String>.from(value);
}

List<Map<String, dynamic>> mapListFromValue(dynamic value) {
  if (value == null) return [];
  return List<Map<String, dynamic>>.from(value);
}

class UserModel {
  final String id;
  final String uid;
  final String firstName;
  final String lastName;
  final String email;
  final String phoneNumber;
  final String role;
  final String? profileImageUrl;
  final bool isEmailVerified;
  final bool isPhoneVerified;
  final bool isActive;
  final bool isBlocked;
  final String accountStatus;
  final bool marketingConsent;
  final bool pushNotificationsEnabled;
  final bool emailNotificationsEnabled;
  final String termsPolicyVersion;
  final String privacyPolicyVersion;
  final DateTime? preferencesUpdatedAt;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final DateTime? lastLoginAt;

  UserModel({
    required this.id,
    required this.uid,
    required this.firstName,
    required this.lastName,
    required this.email,
    required this.phoneNumber,
    required this.role,
    this.profileImageUrl,
    required this.isEmailVerified,
    required this.isPhoneVerified,
    required this.isActive,
    required this.isBlocked,
    this.accountStatus = 'active',
    this.marketingConsent = false,
    this.pushNotificationsEnabled = true,
    this.emailNotificationsEnabled = true,
    this.termsPolicyVersion = 'unversioned',
    this.privacyPolicyVersion = 'unversioned',
    this.preferencesUpdatedAt,
    this.createdAt,
    this.updatedAt,
    this.lastLoginAt,
  });

  String get fullName => '$firstName $lastName';

  factory UserModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return UserModel(
      id: doc.id,
      uid: data['uid'] ?? doc.id,
      firstName: data['firstName'] ?? '',
      lastName: data['lastName'] ?? '',
      email: data['email'] ?? '',
      phoneNumber: data['phoneNumber'] ?? '',
      role: data['role'] ?? 'customer',
      profileImageUrl: data['profileImageUrl'],
      isEmailVerified: data['isEmailVerified'] ?? false,
      isPhoneVerified: data['isPhoneVerified'] ?? false,
      isActive: data['isActive'] ?? true,
      isBlocked: data['isBlocked'] ?? false,
      accountStatus: data['accountStatus'] ?? 'disabled',
      marketingConsent: data['marketingConsent'] ?? false,
      pushNotificationsEnabled: data['pushNotificationsEnabled'] ?? true,
      emailNotificationsEnabled: data['emailNotificationsEnabled'] ?? true,
      termsPolicyVersion: data['termsPolicyVersion'] ?? 'unversioned',
      privacyPolicyVersion: data['privacyPolicyVersion'] ?? 'unversioned',
      preferencesUpdatedAt: dateFromTimestamp(data['preferencesUpdatedAt']),
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
      lastLoginAt: dateFromTimestamp(data['lastLoginAt']),
    );
  }
}

class CustomerModel {
  final String id;
  final String userId;
  final String firstName;
  final String lastName;
  final String email;
  final String phoneNumber;
  final String address;
  final String city;
  final String province;
  final String? profileImageUrl;
  final int totalBookings;
  final int completedBookings;
  final int cancelledBookings;
  final bool isActive;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  CustomerModel({
    required this.id,
    required this.userId,
    required this.firstName,
    required this.lastName,
    required this.email,
    required this.phoneNumber,
    required this.address,
    required this.city,
    required this.province,
    this.profileImageUrl,
    required this.totalBookings,
    required this.completedBookings,
    required this.cancelledBookings,
    required this.isActive,
    this.createdAt,
    this.updatedAt,
  });

  String get fullName => '$firstName $lastName';

  factory CustomerModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return CustomerModel(
      id: doc.id,
      userId: data['userId'] ?? doc.id,
      firstName: data['firstName'] ?? '',
      lastName: data['lastName'] ?? '',
      email: data['email'] ?? '',
      phoneNumber: data['phoneNumber'] ?? '',
      address: data['address'] ?? '',
      city: data['city'] ?? '',
      province: data['province'] ?? '',
      profileImageUrl: data['profileImageUrl'],
      totalBookings: intFromValue(data['totalBookings']),
      completedBookings: intFromValue(data['completedBookings']),
      cancelledBookings: intFromValue(data['cancelledBookings']),
      isActive: data['isActive'] ?? true,
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
    );
  }
}

class ProviderModel {
  final String id;
  final String ownerId;
  final String businessName;
  final String businessEmail;
  final String businessPhone;
  final String ownerFirstName;
  final String ownerLastName;
  final String description;
  final String location;
  final String address;
  final String city;
  final String province;
  final String? coverImageUrl;
  final String? logoUrl;
  final List<String> serviceAreas;
  final List<String> eventTypesSupported;
  final double minPrice;
  final double maxPrice;
  final double ratingAverage;
  final int reviewCount;
  final int totalCompletedBookings;
  final int totalViews;
  final int favoriteCount;
  final String verificationStatus;
  final String providerServiceType;
  final String providerCategory;

  /// Canonical assignments; null identifies older single-category records.
  final List<String>? serviceCategories;
  final String? businessPermitUrl;
  final String? validIdUrl;
  final String? birDocumentUrl;
  final String? dtiDocumentUrl;
  final int maxEventsPerDay;
  final int availableStaffCount;
  final int availableEquipmentCount;
  final bool acceptsMultipleEventsPerDay;
  final bool isActive;
  final bool isFeatured;
  final bool isPremiumSubscriber;
  final int subscriptionDiscoveryBoost;
  final bool publiclyVisible;
  final bool isSuspended;
  final bool isDeleted;
  final int maxGuestsPerEvent;
  final ProviderLocationCoordinates? locationCoordinates;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  ProviderModel({
    required this.id,
    required this.ownerId,
    required this.businessName,
    required this.businessEmail,
    required this.businessPhone,
    required this.ownerFirstName,
    required this.ownerLastName,
    required this.description,
    required this.location,
    required this.address,
    required this.city,
    required this.province,
    this.coverImageUrl,
    this.logoUrl,
    required this.serviceAreas,
    required this.eventTypesSupported,
    required this.minPrice,
    required this.maxPrice,
    required this.ratingAverage,
    required this.reviewCount,
    required this.totalCompletedBookings,
    required this.totalViews,
    required this.favoriteCount,
    required this.verificationStatus,
    required this.providerServiceType,
    required this.providerCategory,
    this.serviceCategories,
    this.businessPermitUrl,
    this.validIdUrl,
    this.birDocumentUrl,
    this.dtiDocumentUrl,
    required this.maxEventsPerDay,
    required this.availableStaffCount,
    required this.availableEquipmentCount,
    required this.acceptsMultipleEventsPerDay,
    required this.isActive,
    required this.isFeatured,
    this.isPremiumSubscriber = false,
    this.subscriptionDiscoveryBoost = 0,
    this.publiclyVisible = false,
    this.isSuspended = false,
    this.isDeleted = false,
    this.maxGuestsPerEvent = 0,
    this.locationCoordinates,
    this.createdAt,
    this.updatedAt,
  });

  bool get isApproved =>
      verificationStatus == ProviderVerificationStatus.approved;

  bool get showPremiumBadge => isApproved && isPremiumSubscriber;

  bool get isPubliclyAvailable =>
      isApproved && isActive && !isSuspended && !isDeleted;

  factory ProviderModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;
    final rawVerificationStatus = data['verificationStatus'];
    final parsedVerificationStatus = domain.tryParseProviderVerificationStatus(
      rawVerificationStatus,
    );
    final rawServiceType = data['providerServiceType'];
    final parsedServiceType = domain.tryParseProviderServiceType(
      rawServiceType,
    );

    return ProviderModel(
      id: doc.id,
      ownerId: data['ownerId'] ?? '',
      businessName: data['businessName'] ?? '',
      businessEmail: data['businessEmail'] ?? '',
      businessPhone: data['businessPhone'] ?? '',
      ownerFirstName: data['ownerFirstName'] ?? '',
      ownerLastName: data['ownerLastName'] ?? '',
      description: data['description'] ?? '',
      location: data['location'] ?? '',
      address: data['address'] ?? '',
      city: data['city'] ?? '',
      province: data['province'] ?? '',
      coverImageUrl: data['coverImageUrl'],
      logoUrl: data['logoUrl'],
      serviceAreas: stringListFromValue(data['serviceAreas']),
      eventTypesSupported: stringListFromValue(data['eventTypesSupported']),
      minPrice: doubleFromValue(data['minPrice']),
      maxPrice: doubleFromValue(data['maxPrice']),
      ratingAverage: doubleFromValue(data['ratingAverage']),
      reviewCount: intFromValue(data['reviewCount']),
      totalCompletedBookings: ((data['totalCompletedBookings'] ?? 0) as num)
          .toInt(),
      totalViews: ((data['totalViews'] ?? 0) as num).toInt(),
      favoriteCount: _safeFavoriteCount(data['favoriteCount']),
      verificationStatus: rawVerificationStatus == null
          ? ProviderVerificationStatus.draft
          : parsedVerificationStatus == null
          ? ''
          : domain.providerVerificationStatusToJson(parsedVerificationStatus),
      providerServiceType: rawServiceType == null
          ? 'catering'
          : parsedServiceType == null
          ? ''
          : domain.providerServiceTypeToJson(parsedServiceType),
      providerCategory: data['providerCategory'] is String
          ? (data['providerCategory'] as String).trim()
          : '',
      serviceCategories: data['serviceCategories'] is List
          ? (data['serviceCategories'] as List).whereType<String>().toList()
          : null,
      businessPermitUrl: data['businessPermitUrl'],
      validIdUrl: data['validIdUrl'],
      birDocumentUrl: data['birDocumentUrl'],
      dtiDocumentUrl: data['dtiDocumentUrl'],
      maxEventsPerDay: intFromValue(data['maxEventsPerDay']),
      availableStaffCount: intFromValue(data['availableStaffCount']),
      availableEquipmentCount: intFromValue(data['availableEquipmentCount']),
      acceptsMultipleEventsPerDay: data['acceptsMultipleEventsPerDay'] ?? false,
      isActive: data['isActive'] is bool ? data['isActive'] as bool : false,
      publiclyVisible: data['publiclyVisible'] == true,
      isFeatured: data['isFeatured'] is bool
          ? data['isFeatured'] as bool
          : false,
      isPremiumSubscriber: data['isPremiumSubscriber'] == true,
      subscriptionDiscoveryBoost: _safeSubscriptionDiscoveryBoost(
        data['subscriptionDiscoveryBoost'],
      ),
      isSuspended: data['isSuspended'] is bool
          ? data['isSuspended'] as bool
          : data['isSuspended'] != null,
      isDeleted: data['isDeleted'] is bool
          ? data['isDeleted'] as bool
          : data['isDeleted'] != null,
      maxGuestsPerEvent: intFromValue(
        data['maxGuestsPerEvent'] ?? data['guestCapacity'],
      ),
      locationCoordinates: _providerCoordinates(data['locationCoordinates']),
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
    );
  }
}

int _safeSubscriptionDiscoveryBoost(dynamic value) {
  if (value is int) {
    return value >= 0 && value <= 10000 ? value : 0;
  }
  if (value is num && value.isFinite && value == value.truncateToDouble()) {
    final parsed = value.toInt();
    return parsed >= 0 && parsed <= 10000 ? parsed : 0;
  }
  return 0;
}

int _safeFavoriteCount(dynamic value) {
  if (value is int) {
    return value >= 0 ? value : 0;
  }
  if (value is num &&
      value.isFinite &&
      value >= 0 &&
      value == value.truncateToDouble()) {
    return value.toInt();
  }
  return 0;
}

ProviderLocationCoordinates? _providerCoordinates(dynamic value) {
  if (value is GeoPoint) {
    return ProviderLocationCoordinates(
      latitude: value.latitude,
      longitude: value.longitude,
    );
  }
  if (value is! Map) return null;
  final latitude = value['latitude'];
  final longitude = value['longitude'];
  if (latitude is! num ||
      longitude is! num ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180) {
    return null;
  }
  return ProviderLocationCoordinates(
    latitude: latitude.toDouble(),
    longitude: longitude.toDouble(),
  );
}

class PackageModel {
  String get priceUnitLabel => pricingModel == 'per_pax' ? 'Per guest' : pricingModel == 'per_bundle' ? 'Fixed bundle' : 'Package price';
  String get occasionDisplayLabel {
    if (occasionScope == 'all') return 'Fits All';
    final ids = sharedContractVersion == 2
        ? occasionMatchIds
        : (eventType.isNotEmpty ? [eventType] : const <String>[]);
    if (customOccasionLabels.isEmpty || !ids.contains('other')) {
      return ids.join(', ');
    }
    final labels = <String>[];
    final seen = <String>{};
    void add(String label) {
      final key = label.trim().toLowerCase();
      if (key.isEmpty || !seen.add(key)) return;
      labels.add(label.trim());
    }
    for (final id in ids) {
      if (id == 'other') {
        for (final label in customOccasionLabels) {
          add(label);
        }
      } else {
        add(id);
      }
    }
    return labels.join(', ');
  }

  final int? sharedContractVersion;
  final int? revision;
  final String? offerStructure;
  final String? paymentPolicy;
  final bool? fullPaymentAllowed;
  final bool? customAmountAllowed;
  final int? paymentTermsSchemaVersion;
  final double? depositPercentage;
  final int? balanceDueDaysBeforeEvent;
  final int? balanceDueHoursBeforeEvent;
  final List<String> imageUrls;
  final String? pricingModel;
  final int? maxDropOffOrderQuantity;
  final String? serviceCategoryCode;
  final String? occasionScope;
  final List<String> occasionMatchIds;
  final List<String> customOccasionLabels;
  final List<String> equipmentInclusions;
  final List<FoodChoiceGroupV2> foodChoiceGroups;
  final String id;
  final String providerId;
  final String name;
  final String description;
  final String eventType;
  final double price;
  final double downPaymentPercentage;
  final double downPaymentAmount;
  final int guestCapacity;
  final int minimumGuests;
  final int maximumGuests;
  final String? imageUrl;
  final List<String> foodInclusions;
  final List<String> decorInclusions;
  final List<String> furnitureInclusions;
  final List<String> serviceInclusions;
  final bool isCustomizable;
  final bool isActive;
  final bool isPublished;
  final bool providerPubliclyVisible;
  final bool isDeleted;
  final String status;
  final Map<String, Map<String, dynamic>> serviceOptions;
  final List<Map<String, dynamic>> themeOptions;
  final OfferingDiscountModel? activeDiscount;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  PackageModel({
    this.sharedContractVersion,
    this.revision,
    this.offerStructure,
    this.paymentPolicy,
    this.fullPaymentAllowed,
    this.customAmountAllowed,
    this.paymentTermsSchemaVersion,
    this.depositPercentage,
    this.balanceDueDaysBeforeEvent,
    this.balanceDueHoursBeforeEvent,
    this.imageUrls = const [],
    this.pricingModel,
    this.maxDropOffOrderQuantity,
    this.serviceCategoryCode,
    this.occasionScope,
    this.occasionMatchIds = const [],
    this.customOccasionLabels = const [],
    this.equipmentInclusions = const [],
    this.foodChoiceGroups = const [],
    required this.id,
    required this.providerId,
    required this.name,
    required this.description,
    required this.eventType,
    required this.price,
    required this.downPaymentPercentage,
    required this.downPaymentAmount,
    required this.guestCapacity,
    required this.minimumGuests,
    required this.maximumGuests,
    this.imageUrl,
    this.isPublished = false,
    this.providerPubliclyVisible = false,
    this.isDeleted = false,
    this.status = '',
    this.serviceOptions = const {},
    this.themeOptions = const [],
    this.activeDiscount,
    required this.foodInclusions,
    required this.decorInclusions,
    required this.furnitureInclusions,
    required this.serviceInclusions,
    required this.isCustomizable,
    required this.isActive,
    this.createdAt,
    this.updatedAt,
  });

  factory PackageModel.fromDoc(DocumentSnapshot doc) {
    return PackageModel.fromMap(doc.id, doc.data() as Map<String, dynamic>);
  }

  factory PackageModel.fromMap(String id, Map<String, dynamic> data) {
    final imageUrls = stringListFromValue(data['imageUrls']);
    final image = data['imageUrl']?.toString().trim() ?? '';
    return PackageModel(
      sharedContractVersion: data['sharedContractVersion'] == 2 ? 2 : null,
      revision: data['revision'] is int ? data['revision'] as int : null,
      offerStructure: ['fixed', 'customizable'].contains(data['offerStructure'])
          ? data['offerStructure'] as String : null,
      paymentPolicy: ['full_payment', 'deposit_then_balance'].contains(data['paymentPolicy'])
          ? data['paymentPolicy'] as String : null,
      fullPaymentAllowed: data['paymentPolicy'] == 'deposit_then_balance' && data['fullPaymentAllowed'] is bool
          ? data['fullPaymentAllowed'] as bool : null,
      customAmountAllowed: data['paymentPolicy'] == 'deposit_then_balance' && data['customAmountAllowed'] is bool
          ? data['customAmountAllowed'] as bool : null,
      paymentTermsSchemaVersion: data['paymentTermsSchemaVersion'] == 2 ? 2 : null,
      depositPercentage: data['depositPercentage'] is num
          ? (data['depositPercentage'] as num).toDouble() : null,
      balanceDueDaysBeforeEvent: data['paymentTermsSchemaVersion'] == 2 ? null
          : data['balanceDueDaysBeforeEvent'] as int?,
      balanceDueHoursBeforeEvent: data['balanceDueHoursBeforeEvent'] as int?,
      imageUrls: List.unmodifiable(imageUrls.isNotEmpty ? imageUrls : [if (image.isNotEmpty) image]),
      serviceCategoryCode: data['serviceCategoryCode'] is String ? data['serviceCategoryCode'] as String : null,
      maxDropOffOrderQuantity: data['maxDropOffOrderQuantity'] is int
          ? data['maxDropOffOrderQuantity'] as int
          : null,
      pricingModel: ['per_pax', 'per_bundle'].contains(data['pricingModel'])
          ? data['pricingModel'] as String : null, occasionScope: data['occasionScope'] as String?,
      occasionMatchIds: stringListFromValue(data['occasionMatchIds']),
      customOccasionLabels: stringListFromValue(data['customOccasionLabels']),
      equipmentInclusions: stringListFromValue(data['equipmentInclusions']),
      id: id,
      providerId: data['providerId'] ?? '',
      name: data['name'] ?? '',
      description: data['description'] ?? '',
      eventType: data['eventType'] ?? '',
      price: data['price'] is num
          ? (data['price'] as num).toDouble()
          : double.tryParse(data['price']?.toString() ?? '') ?? double.nan,
      downPaymentPercentage: doubleFromValue(data['downPaymentPercentage']),
      downPaymentAmount: doubleFromValue(data['downPaymentAmount']),
      guestCapacity: intFromValue(data['guestCapacity']),
      minimumGuests: intFromValue(data['minimumGuests']),
      maximumGuests: intFromValue(data['maximumGuests']),
      imageUrl: imageUrls.isNotEmpty
          ? imageUrls.first
          : (image.isEmpty ? null : image),
      foodChoiceGroups: FoodChoiceGroupV2.parse(data['foodChoiceGroups']),
      foodInclusions: stringListFromValue(data['foodInclusions']),
      decorInclusions: stringListFromValue(data['decorInclusions']),
      furnitureInclusions: stringListFromValue(data['furnitureInclusions']),
      serviceInclusions: stringListFromValue(data['serviceInclusions']),
      isCustomizable: data['offerStructure'] == 'fixed' ? false
          : data['offerStructure'] == 'customizable' ? true
          : data['isCustomizable'] ?? true,
      isActive: data['isActive'] == true,
      activeDiscount: OfferingDiscountModel.fromRecord(data['activeDiscount']),
      isPublished: data['isPublished'] == true,
      providerPubliclyVisible: data['providerPubliclyVisible'] == true,
      isDeleted: data['isDeleted'] != false,
      status: data['status']?.toString() ?? '',
      serviceOptions: data['serviceOptions'] is Map
          ? {
              for (final entry in (data['serviceOptions'] as Map).entries)
                if (entry.value is Map)
                  entry.key.toString(): Map<String, dynamic>.from(
                    entry.value as Map,
                  ),
            }
          : {},
      themeOptions: data['themeOptions'] is List
          ? [
              for (final item in data['themeOptions'] as List)
                if (item is Map) Map<String, dynamic>.from(item),
            ]
          : [],
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
    );
  }
}

class MenuItemModel {
  final String id;
  final String providerId;
  final String name;
  final String description;
  final String category;
  final double pricePerServing;
  final String? imageUrl;
  final bool isAvailable;
  final bool isActive;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  MenuItemModel({
    required this.id,
    required this.providerId,
    required this.name,
    required this.description,
    required this.category,
    required this.pricePerServing,
    this.imageUrl,
    required this.isAvailable,
    required this.isActive,
    this.createdAt,
    this.updatedAt,
  });

  factory MenuItemModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return MenuItemModel(
      id: doc.id,
      providerId: data['providerId'] ?? '',
      name: data['name'] ?? '',
      description: data['description'] ?? '',
      category: data['category'] ?? '',
      pricePerServing: doubleFromValue(data['pricePerServing']),
      imageUrl: data['imageUrl'],
      isAvailable: data['isAvailable'] ?? true,
      isActive: data['isActive'] ?? true,
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
    );
  }
}

class AddonRequestModel {
  final String id;
  final String bookingId;
  final String addonId;
  final String addonProviderId;
  final String addonProviderBusinessName;

  final String customerId;
  final String customerFirstName;
  final String customerLastName;

  final DateTime? eventDate;
  final String eventTime;
  final String eventEndTime;
  final String eventAddress;

  final String addonName;
  final String category;
  final double price;

  final String status;

  final String linkStatus;
  final String mainBookingStatus;
  final String currentMainBookingId;
  final String originalCateringProviderId;
  final String? currentCateringProviderId;

  final String paymentStatus;
  final bool paymentRequired;
  final String paymentType;
  final String? paymentId;
  final DateTime? paidAt;

  final DateTime? acceptedAt;
  final DateTime? rejectedAt;
  final String? rejectedReason;

  final DateTime? createdAt;
  final DateTime? updatedAt;

  AddonRequestModel({
    required this.id,
    required this.bookingId,
    required this.addonId,
    required this.addonProviderId,
    required this.addonProviderBusinessName,
    required this.customerId,
    required this.customerFirstName,
    required this.customerLastName,
    required this.eventDate,
    required this.eventTime,
    required this.eventEndTime,
    required this.eventAddress,
    required this.addonName,
    required this.category,
    required this.price,
    required this.status,

    required this.linkStatus,
    required this.mainBookingStatus,
    required this.currentMainBookingId,
    required this.originalCateringProviderId,
    this.currentCateringProviderId,

    required this.paymentStatus,
    required this.paymentRequired,
    required this.paymentType,
    this.paymentId,
    this.paidAt,

    this.acceptedAt,
    this.rejectedAt,
    this.rejectedReason,
    this.createdAt,
    this.updatedAt,
  });

  factory AddonRequestModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return AddonRequestModel(
      id: doc.id,
      bookingId: data['bookingId'] ?? '',
      addonId: data['addonId'] ?? '',
      addonProviderId: data['addonProviderId'] ?? '',
      addonProviderBusinessName: data['addonProviderBusinessName'] ?? '',
      customerId: data['customerId'] ?? '',
      customerFirstName: data['customerFirstName'] ?? '',
      customerLastName: data['customerLastName'] ?? '',
      eventDate: dateFromTimestamp(data['eventDate']),
      eventTime: data['eventTime'] ?? '',
      eventEndTime: data['eventEndTime'] ?? '',
      eventAddress: data['eventAddress'] ?? '',
      addonName: data['addonName'] ?? '',
      category: data['category'] ?? '',
      price: doubleFromValue(data['price']),
      status: data['status'] ?? 'pending',

      linkStatus: data['linkStatus'] ?? AddonLinkStatus.active,
      mainBookingStatus: data['mainBookingStatus'] ?? BookingStatus.pending,
      currentMainBookingId:
          data['currentMainBookingId'] ?? data['bookingId'] ?? '',
      originalCateringProviderId: data['originalCateringProviderId'] ?? '',
      currentCateringProviderId: data['currentCateringProviderId'],

      paymentStatus: data['paymentStatus'] ?? 'unpaid',
      paymentRequired: data['paymentRequired'] ?? true,
      paymentType: data['paymentType'] ?? 'full_payment',
      paymentId: data['paymentId'],
      paidAt: dateFromTimestamp(data['paidAt']),

      acceptedAt: dateFromTimestamp(data['acceptedAt']),
      rejectedAt: dateFromTimestamp(data['rejectedAt']),
      rejectedReason: data['rejectedReason'],
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
    );
  }
}

class AddonModel {
  /// Catalog metadata only; mixed booking must refresh and revalidate it.
  /// Null keeps legacy services browsable without inventing booking authority.
  final int? revision;
  final int? bookingLeadTimeDays;
  final String id;
  final String providerId;
  final String name;
  final String description;
  final String category;
  final String? pricingType;
  final double price;
  final String? imageUrl;
  final bool isAvailable;
  final bool isActive;
  final String providerBusinessName;
  final String providerType;
  final OfferingDiscountModel? activeDiscount;

  AddonModel({
    int? revision,
    this.bookingLeadTimeDays,
    required this.id,
    required this.providerId,
    required this.name,
    required this.description,
    required this.category,
    this.pricingType,
    required this.price,
    this.imageUrl,
    required this.isAvailable,
    required this.isActive,
    required this.providerBusinessName,
    required this.providerType,
    this.activeDiscount,
  }) : revision = _serviceRevision(revision);

  static int? _serviceRevision(Object? value) =>
      value is num &&
          value.isFinite &&
          value > 0 &&
          value <= 9007199254740991 &&
          value == value.truncateToDouble()
      ? value.toInt()
      : null;

  /// Metadata presence is not proof of current availability or booking approval.
  bool get hasMarketplaceSubmissionMetadata =>
      providerType == 'addon_provider' &&
      revision != null &&
      RegExp(r'^[A-Za-z0-9_-]{8,160}$').hasMatch(id) &&
      RegExp(r'^[A-Za-z0-9_-]{8,160}$').hasMatch(providerId);

  /// Parse the existing owner-verified catalog response without changing display.
  factory AddonModel.fromCatalog(Map raw) {
    if (raw['id'] is! String ||
        raw['providerId'] is! String ||
        raw['name'] is! String ||
        raw['providerName'] is! String) {
      throw const FormatException('Invalid event service.');
    }
    return AddonModel(
      id: raw['id'] as String,
      providerId: raw['providerId'] as String,
      revision: _serviceRevision(raw['revision']),
      name: raw['name'] as String,
      description: raw['description'] as String? ?? '',
      category: raw['category'] as String? ?? '',
      price: (raw['price'] as num?)?.toDouble() ?? double.nan,
      imageUrl: raw['imageUrl'] as String?,
      bookingLeadTimeDays: raw['bookingLeadTimeDays'] as int?,
      providerBusinessName: raw['providerName'] as String,
      providerType: raw['source'] == 'catering_provider'
          ? 'catering_provider'
          : 'addon_provider',
      isActive: true,
      isAvailable: true,
      activeDiscount: OfferingDiscountModel.fromRecord(raw['activeDiscount']),
    );
  }

  factory AddonModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return AddonModel(
      id: doc.id,
      providerId: data['providerId'] ?? '',
      name: data['name'] ?? '',
      description: data['description'] ?? '',
      category: data['category'] ?? '',
      pricingType: data['pricingType'] is String ? data['pricingType'] as String : null,
      price: data['price'] is num
          ? (data['price'] as num).toDouble()
          : double.tryParse(data['price']?.toString() ?? '') ?? double.nan,
      imageUrl: data['imageUrl'],
      isAvailable: data['isAvailable'] ?? true,
      isActive: data['isActive'] ?? true,
      providerBusinessName: data['providerBusinessName'] ?? '',
      providerType: data['providerType'] ?? 'catering_provider',
      activeDiscount: OfferingDiscountModel.fromRecord(data['activeDiscount']),
    );
  }

  Map<String, dynamic> toBookingMap({String source = 'catering_provider'}) {
    return {
      'addonId': id,
      'providerId': providerId,
      'providerBusinessName': providerBusinessName,
      'providerType': providerType,
      'name': name,
      'category': category,
      'price': price,
      'source': source,
    };
  }
}

class BookingModel {
  /// Version-2 singular provider fields are only a first-assignment projection.
  bool get hasIndependentProviderAssignments =>
      lifecycleData['packageAssignmentVersion'] == 2 ||
      lifecycleData.containsKey('providerAssignments');

  final Map<String, dynamic> lifecycleData;
  final String id;
  final String bookingCode;
  final String customerId;
  final String providerId;
  final List<String> providerRequestIds;
  final String packageId;
  final String customerFirstName;
  final String customerLastName;
  final String customerEmail;
  final String customerPhoneNumber;
  final String providerBusinessName;
  final String packageName;
  final String eventType;
  final DateTime? eventDate;
  final String eventTime;
  final String eventEndTime;
  final int guestCount;
  final String eventLocation;
  final String eventAddress;
  final List<String> selectedFoods;
  final List<String> selectedDecorations;
  final List<String> selectedFurniture;
  final List<Map<String, dynamic>> selectedAddOns;
  final bool willArrangeOwnAddOns;
  final String customerArrangedAddOnsNote;
  final String specialRequest;
  final double packagePrice;
  final double addOnsTotal;
  final double totalAmount;
  final double downPaymentPercentage;
  final double downPaymentAmount;
  final double remainingBalance;
  final int? pendingProviderRequestCount;
  final int? rejectedProviderRequestCount;
  final String status;
  final String paymentStatus;
  final String? cancellationReason;
  final String? rejectedReason;

  final String cancellationStatus;
  final String refundStatus;
  final double refundAmount;
  final String? refundPolicyType;
  final double refundPercentage;

  final String recoveryStatus;
  final String originalProviderId;
  final String currentProviderId;
  final List<String> rejectedByProviderIds;
  final String? selectedRecoveryOfferId;
  final DateTime? recoveryOpenedAt;
  final DateTime? recoveryCompletedAt;

  final DateTime? paymentDeadline;
  final DateTime? acceptedAt;
  final DateTime? confirmedAt;
  final DateTime? completedAt;
  final DateTime? cancelledAt;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  BookingModel({
    this.lifecycleData = const {},
    required this.id,
    required this.bookingCode,
    required this.customerId,
    required this.providerId,
    required this.providerRequestIds,
    required this.packageId,
    required this.customerFirstName,
    required this.customerLastName,
    required this.customerEmail,
    required this.customerPhoneNumber,
    required this.providerBusinessName,
    required this.packageName,
    required this.eventType,
    this.eventDate,
    required this.eventTime,
    required this.eventEndTime,
    required this.guestCount,
    required this.eventLocation,
    required this.eventAddress,
    required this.selectedFoods,
    required this.selectedDecorations,
    required this.selectedFurniture,
    required this.selectedAddOns,
    required this.willArrangeOwnAddOns,
    required this.customerArrangedAddOnsNote,
    required this.specialRequest,
    required this.packagePrice,
    required this.addOnsTotal,
    required this.totalAmount,
    required this.downPaymentPercentage,
    required this.downPaymentAmount,
    required this.remainingBalance,
    this.pendingProviderRequestCount,
    this.rejectedProviderRequestCount,
    required this.status,
    required this.paymentStatus,
    this.cancellationReason,
    this.rejectedReason,

    required this.cancellationStatus,
    required this.refundStatus,
    required this.refundAmount,
    this.refundPolicyType,
    required this.refundPercentage,

    required this.recoveryStatus,
    required this.originalProviderId,
    required this.currentProviderId,
    required this.rejectedByProviderIds,
    this.selectedRecoveryOfferId,
    this.recoveryOpenedAt,
    this.recoveryCompletedAt,

    this.paymentDeadline,
    this.acceptedAt,
    this.confirmedAt,
    this.completedAt,
    this.cancelledAt,
    this.createdAt,
    this.updatedAt,
  });

  static int? _responseCount(dynamic value) =>
      value is int && value >= 0 ? value : null;

  factory BookingModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return BookingModel(
      lifecycleData: Map<String, dynamic>.unmodifiable(data),
      id: doc.id,
      bookingCode: data['bookingCode'] ?? '',
      customerId: data['customerId'] ?? '',
      providerId: data['providerId'] ?? '',
      providerRequestIds: stringListFromValue(data['providerRequestIds']),
      packageId: data['packageId'] ?? '',
      customerFirstName: data['customerFirstName'] ?? '',
      customerLastName: data['customerLastName'] ?? '',
      customerEmail: data['customerEmail'] ?? '',
      customerPhoneNumber: data['customerPhoneNumber'] ?? '',
      providerBusinessName: data['providerBusinessName'] ?? '',
      packageName: data['packageName'] ?? '',
      eventType: data['eventType'] ?? '',
      eventDate: dateFromTimestamp(data['eventDate']),
      eventTime: data['eventTime'] ?? '',
      eventEndTime: data['eventEndTime'] ?? '',
      guestCount: intFromValue(data['guestCount']),
      eventLocation: data['eventLocation'] ?? '',
      eventAddress: data['eventAddress'] ?? '',
      selectedFoods: stringListFromValue(data['selectedFoods']),
      selectedDecorations: stringListFromValue(data['selectedDecorations']),
      selectedFurniture: stringListFromValue(data['selectedFurniture']),
      selectedAddOns: mapListFromValue(data['selectedAddOns']),
      willArrangeOwnAddOns: data['willArrangeOwnAddOns'] ?? false,
      customerArrangedAddOnsNote: data['customerArrangedAddOnsNote'] ?? '',
      specialRequest: data['specialRequest'] ?? '',
      packagePrice: doubleFromValue(data['packagePrice']),
      addOnsTotal: doubleFromValue(data['addOnsTotal']),
      totalAmount: doubleFromValue(data['totalAmount']),
      downPaymentPercentage: doubleFromValue(data['downPaymentPercentage']),
      downPaymentAmount: doubleFromValue(data['downPaymentAmount']),
      remainingBalance: doubleFromValue(data['remainingBalance']),
      pendingProviderRequestCount: _responseCount(
        data['pendingProviderRequestCount'],
      ),
      rejectedProviderRequestCount: _responseCount(
        data['rejectedProviderRequestCount'],
      ),
      // Preserve strings exactly; absent or malformed data must not enable actions.
      status: data['status'] is String ? data['status'] as String : '',
      paymentStatus: data['paymentStatus'] ?? 'unpaid',
      cancellationReason: data['cancellationReason'],
      rejectedReason: data['rejectedReason'],

      recoveryStatus: data['recoveryStatus'] ?? BookingRecoveryStatus.none,
      originalProviderId:
          data['originalProviderId'] ?? data['providerId'] ?? '',
      currentProviderId: data['currentProviderId'] ?? data['providerId'] ?? '',
      rejectedByProviderIds: stringListFromValue(data['rejectedByProviderIds']),
      selectedRecoveryOfferId: data['selectedRecoveryOfferId'],
      recoveryOpenedAt: dateFromTimestamp(data['recoveryOpenedAt']),
      recoveryCompletedAt: dateFromTimestamp(data['recoveryCompletedAt']),

      cancellationStatus: data['cancellationStatus'] ?? 'none',
      refundStatus: data['refundStatus'] ?? 'none',
      refundAmount: doubleFromValue(data['refundAmount']),
      refundPolicyType: data['refundPolicyType'],
      refundPercentage: doubleFromValue(data['refundPercentage']),

      paymentDeadline: dateFromTimestamp(data['paymentDeadline']),
      acceptedAt: dateFromTimestamp(data['acceptedAt']),
      confirmedAt: dateFromTimestamp(data['confirmedAt']),
      completedAt: dateFromTimestamp(data['completedAt']),
      cancelledAt: dateFromTimestamp(data['cancelledAt']),
      createdAt: dateFromTimestamp(data['createdAt']),
      updatedAt: dateFromTimestamp(data['updatedAt']),
    );
  }
}

class RecoveryOfferModel {
  final String id;
  final String bookingId;
  final String customerId;

  final String originalProviderId;
  final String offeringProviderId;
  final String offeringProviderBusinessName;

  final String message;
  final double estimatedPrice;
  final String status;

  final DateTime? createdAt;
  final DateTime? selectedAt;
  final DateTime? declinedAt;
  final DateTime? expiredAt;

  RecoveryOfferModel({
    required this.id,
    required this.bookingId,
    required this.customerId,
    required this.originalProviderId,
    required this.offeringProviderId,
    required this.offeringProviderBusinessName,
    required this.message,
    required this.estimatedPrice,
    required this.status,
    this.createdAt,
    this.selectedAt,
    this.declinedAt,
    this.expiredAt,
  });

  factory RecoveryOfferModel.fromDoc(DocumentSnapshot doc) {
    final data = doc.data() as Map<String, dynamic>;

    return RecoveryOfferModel(
      id: doc.id,
      bookingId: data['bookingId'] ?? '',
      customerId: data['customerId'] ?? '',
      originalProviderId: data['originalProviderId'] ?? '',
      offeringProviderId: data['offeringProviderId'] ?? '',
      offeringProviderBusinessName: data['offeringProviderBusinessName'] ?? '',
      message: data['message'] ?? '',
      estimatedPrice: doubleFromValue(data['estimatedPrice']),
      status: data['status'] ?? 'offered',
      createdAt: dateFromTimestamp(data['createdAt']),
      selectedAt: dateFromTimestamp(data['selectedAt']),
      declinedAt: dateFromTimestamp(data['declinedAt']),
      expiredAt: dateFromTimestamp(data['expiredAt']),
    );
  }
}
