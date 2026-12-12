import '../../shared/models/feasta_models.dart';
import 'provider_category_helper.dart';
import '../domain/service_category.dart';

/// Matches the backend's canonical list with a legacy primary-category fallback.
Set<String> providerDiscoveryCategories(ProviderModel provider) =>
    (provider.serviceCategories ?? [provider.providerCategory])
        .where(isServiceCategoryCode)
        .toSet();

/// Mirrors the public profile contract; the server owns the visibility flag.
bool isDiscoverableProvider(ProviderModel provider) =>
    provider.publiclyVisible &&
    provider.isPubliclyAvailable &&
    [
      provider.businessName,
      provider.description,
      provider.address,
      provider.city,
      provider.province,
    ].every((value) => value.trim().isNotEmpty) &&
    const {
      'catering',
      'addon',
      'both',
    }.contains(provider.providerServiceType) &&
    const {'ormoc', 'ormoc city'}.contains(provider.city.trim().toLowerCase());

bool matchesProviderDiscovery(
  ProviderModel provider, {
  String keyword = '',
  Map<String, String> categoryNames = const {},
  String? categoryCode,
  String eventType = 'All',
  String location = '',
  double? minBudget,
  double? maxBudget,
}) {
  if (!isDiscoverableProvider(provider)) return false;
  final category = categoryCode?.trim().toLowerCase() ?? '';
  if (category.isNotEmpty &&
      !providerDiscoveryCategories(provider).contains(category)) {
    return false;
  }
  final categories = {
    provider.providerCategory,
    ...providerDiscoveryCategories(provider),
  };
  final searchable = [
    provider.businessName,
    provider.providerServiceType,
    for (final code in categories) ...[
      code,
      providerCategoryLabel(code, categoryNames: categoryNames),
    ],
  ].join(' ').toLowerCase().replaceAll('_', ' ');
  final terms = keyword.trim().toLowerCase().split(RegExp(r'[\s_/&-]+'));
  if (!terms.every((term) => searchable.contains(term))) return false;
  if (eventType.toLowerCase() != 'all' &&
      eventType.trim().isNotEmpty &&
      !provider.eventTypesSupported.any(
        (type) => type.toLowerCase() == eventType.toLowerCase(),
      )) {
    return false;
  }
  final area = '${provider.location} ${provider.address} ${provider.city}'
      .toLowerCase();
  if (!area.contains(location.trim().toLowerCase())) return false;
  if (minBudget != null || maxBudget != null) {
    // Missing/zero prices are unknown, never a free or budget-friendly offer.
    if (!provider.minPrice.isFinite || provider.minPrice <= 0) return false;
    if (minBudget != null && (!minBudget.isFinite || minBudget < 0)) {
      return false;
    }
    if (maxBudget != null && (!maxBudget.isFinite || maxBudget < 0)) {
      return false;
    }
    if (minBudget != null && maxBudget != null && minBudget > maxBudget) {
      return false;
    }
    final upper = provider.maxPrice >= provider.minPrice
        ? provider.maxPrice
        : provider.minPrice;
    if (minBudget != null && upper < minBudget) return false;
    if (maxBudget != null && provider.minPrice > maxBudget) return false;
  }
  return true;
}

/// Name relevance only; eligibility and supported keyword fields stay unchanged.
/// Lower ranks appear first. An empty query has no name preference.
int providerBusinessNameSearchRank(ProviderModel provider, String keyword) {
  final query = keyword.trim().toLowerCase();
  if (query.isEmpty) return 0;
  final name = provider.businessName.trim().toLowerCase();
  if (name.startsWith(query)) return 0;
  // Punctuation, including apostrophes and hyphens, separates name words.
  final words = name.split(RegExp(r"[^\p{L}\p{N}]+", unicode: true));
  if (words.any((word) => word.startsWith(query))) return 1;
  if (name.contains(query)) return 2;
  return 3;
}

/// Deterministic ties do not depend on Firestore snapshot order or sort stability.
int compareProviderSearchRelevance(
  ProviderModel a,
  ProviderModel b,
  String keyword,
) {
  final rank = providerBusinessNameSearchRank(
    a,
    keyword,
  ).compareTo(providerBusinessNameSearchRank(b, keyword));
  if (rank != 0) return rank;
  final name = a.businessName.trim().toLowerCase().compareTo(
    b.businessName.trim().toLowerCase(),
  );
  return name != 0 ? name : a.id.compareTo(b.id);
}

/// Matches web discovery ordering: server-owned subscription boost first, then
/// favorites descending, then deterministic document ID descending.
int compareProviderDiscoveryOrder(ProviderModel a, ProviderModel b) {
  final boost = b.subscriptionDiscoveryBoost.compareTo(
    a.subscriptionDiscoveryBoost,
  );
  if (boost != 0) return boost;
  final favorites = b.favoriteCount.compareTo(a.favoriteCount);
  if (favorites != 0) return favorites;
  return b.id.compareTo(a.id);
}

/// Mirrors web's providerDiscoverySections popularity boundary: missing,
/// invalid, and zero favorite counts cannot establish popularity.
bool isPopularProvider(ProviderModel provider) =>
    isDiscoverableProvider(provider) && provider.favoriteCount > 0;

/// Deduplicates discoverable providers saved by customers and preserves web's
/// canonical boost-first, favorites-descending, document-ID-descending order.
List<ProviderModel> selectPopularProviders(
  Iterable<ProviderModel> providers,
) {
  final unique = <String, ProviderModel>{};
  for (final provider in providers.where(isPopularProvider)) {
    unique.putIfAbsent(provider.id, () => provider);
  }
  final popular = unique.values.toList()..sort(compareProviderDiscoveryOrder);
  return popular;
}

/// Mirrors web's Popular Providers section rule: requires at least two saved
/// providers so a single favorite cannot manufacture a popularity row.
List<ProviderModel> homePopularProvidersSection(
  Iterable<ProviderModel> providers, {
  int maxItems = 10,
}) {
  final popular = selectPopularProviders(providers);
  if (popular.length < 2) {
    return const <ProviderModel>[];
  }
  return popular.take(maxItems).toList(growable: false);
}

/// Removes providers already displayed in the Popular Providers row from a
/// home category row on the unfiltered "All services" view (matching web's
/// partition-once rule so a provider is never duplicated across rows).
List<ProviderModel> homeCategoryProvidersExcludingPopular(
  Iterable<ProviderModel> categoryProviders,
  Set<String> popularProviderIds,
) {
  if (popularProviderIds.isEmpty) {
    return categoryProviders.toList(growable: false);
  }
  return categoryProviders
      .where((provider) => !popularProviderIds.contains(provider.id))
      .toList(growable: false);
}

/// Groups the authoritative public category assignment, deduplicating stable IDs.
Map<String, List<ProviderModel>> groupDiscoverableProviders(
  Iterable<ProviderModel> providers,
) {
  final unique = <String, ProviderModel>{};
  for (final provider in providers.where(isDiscoverableProvider)) {
    unique.putIfAbsent(provider.id, () => provider);
  }
  final groups = <String, List<ProviderModel>>{'': unique.values.toList()};
  for (final provider in unique.values) {
    for (final category in providerDiscoveryCategories(provider)) {
      (groups[category] ??= []).add(provider);
    }
  }
  return groups;
}
