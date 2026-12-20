import '../../core/theme/app_colors.dart';
import '../../core/theme/app_radius.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/widgets/widgets.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../app/router/customer_route_guard.dart';
import '../../app/router/customer_auth_navigation.dart';
import '../../core/helpers/auth_guard.dart';
import '../../core/services/customer_push_notification_service.dart';
import '../../shared/models/feasta_models.dart';
import '../../shared/widgets/loading_skeleton.dart';
import '../authentication/application/customer_auth_scope.dart';
import '../authentication/data/repositories/auth_repository.dart';
import '../authentication/data/repositories/feasta_repository.dart';
import '../notifications/notifications_screen.dart';
import '../presentation/widgets/customer_login_modal.dart';
import 'account/data/firebase_customer_account_repository.dart';
import 'account/domain/customer_account_management.dart';
import 'account/presentation/customer_account_management_screen.dart';
import 'customer_main_screen.dart';
import 'customer_payment_history_screen.dart';
import 'phone_verification_screen.dart';

const Color _primary = AppColors.primary;
const Color _textPrimary = AppColors.mainText;
const Color _textSecondary = AppColors.secondaryTextAccessible;
const Color _surface = AppColors.secondary;
const Color _divider = AppColors.border;
const String _appVersion = '1.0.0';

class CustomerAccountScreen extends StatefulWidget {
  final ValueChanged<int>? onOpenTab;

  const CustomerAccountScreen({super.key, this.onOpenTab});

  @override
  State<CustomerAccountScreen> createState() => _CustomerAccountScreenState();
}

class _CustomerAccountScreenState extends State<CustomerAccountScreen> {
  final AuthRepository authRepository = AuthRepository();
  final FeastaRepository repository = FeastaRepository();

  late Future<CustomerModel?> customerFuture;

  @override
  void initState() {
    super.initState();
    customerFuture = _loadCustomer();
  }

  Future<CustomerModel?> _loadCustomer() async {
    if (isGuestUser) return null;

    try {
      return await repository.getCurrentCustomer();
    } catch (_) {
      return null;
    }
  }

  Future<void> _refresh() async {
    setState(() {
      customerFuture = _loadCustomer();
    });

    await customerFuture;
  }

  void _openTab(int index) {
    widget.onOpenTab?.call(index);
  }

  Future<void> _openLogin() async {
    final gateController = CustomerAuthenticationScope.maybeOf(context);

    if (gateController == null) {
      debugPrint(
        'FEASTA ACCOUNT LOGIN: authentication scope is missing; '
        'refusing to replace the root route.',
      );
      return;
    }

    final signedIn = await showCustomerLoginModal(
      context,
      intendedLocation: CustomerAppLocations.customer,
      contextMessage:
          'Log in or create a Feasta account to manage your profile.',
    );

    if (!mounted || !signedIn) {
      return;
    }

    _openTab(0);
    setState(() {
      customerFuture = _loadCustomer();
    });
  }

  Future<void> _logout() async {
    final gateController = CustomerAuthenticationScope.maybeOf(context);

    if (gateController != null) {
      await gateController.signOut();
    } else {
      await authRepository.logout();
    }

    if (!mounted) return;

    final returned = await returnToCustomerRootWithBusy(context);
    if (!returned || !mounted) return;

    if (gateController == null) {
      Navigator.pushAndRemoveUntil(
        context,
        MaterialPageRoute(builder: (_) => const CustomerMainScreen()),
        (_) => false,
      );
    }
  }

  Future<void> _openSettings() async {
    await Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => isGuestUser
            ? const AccountSettingsScreen()
            : const CustomerAccountManagementScreen(),
      ),
    );

    if (mounted && !isGuestUser) {
      await _refresh();
    }
  }

  void _openNotifications() {
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const NotificationsScreen()),
    );
  }

  void _openPaymentHistory() {
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const CustomerPaymentHistoryScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: _surface,
      body: SafeArea(
        child: isGuestUser
            ? _SignedOutAccount(
                onLogin: () => _openLogin(),
                onSettings: _openSettings,
              )
            : StreamBuilder<UserModel?>(
                stream: repository.currentUserData(),
                builder: (context, userSnapshot) {
                  if (userSnapshot.connectionState == ConnectionState.waiting) {
                    return const FeastaSkeletonDetailPage(
                      padding: EdgeInsets.all(20),
                      showHero: false,
                    );
                  }

                  if (userSnapshot.hasError) {
                    return _AccountErrorState(
                      message:
                          'We could not load your account. Check your connection and try again.',
                      onRetry: () => setState(() {}),
                    );
                  }

                  final user = userSnapshot.data;

                  if (user == null) {
                    return _SignedOutAccount(
                      onLogin: () => _openLogin(),
                      onSettings: _openSettings,
                    );
                  }

                  return FutureBuilder<CustomerModel?>(
                    future: customerFuture,
                    builder: (context, customerSnapshot) {
                      if (customerSnapshot.connectionState ==
                          ConnectionState.waiting) {
                        return const FeastaSkeletonDetailPage(
                          padding: EdgeInsets.all(20),
                          showHero: false,
                        );
                      }

                      final customer = customerSnapshot.data;

                      return RefreshIndicator(
                        color: _primary,
                        onRefresh: _refresh,
                        child: ListView(
                          padding: EdgeInsets.zero,
                          children: [
                            _AccountTopBar(onSettings: _openSettings),
                            _AccountIdentityCard(
                              user: user,
                              customer: customer,
                              onVerifyPhone: user.isPhoneVerified
                                  ? null
                                  : () {
                                      Navigator.push(
                                        context,
                                        MaterialPageRoute(
                                          builder: (_) =>
                                              const PhoneVerificationScreen(),
                                        ),
                                      );
                                    },
                            ),
                            const SizedBox(height: 18),
                            _AccountSection(
                              title: 'Your activity',
                              children: [
                                _AccountMenuItem(
                                  icon: Icons.event_note_outlined,
                                  title: 'Bookings',
                                  subtitle: 'Requests, payments, and chats',
                                  onTap: () => _openTab(2),
                                ),
                                _AccountMenuItem(
                                  icon: Icons.receipt_long_outlined,
                                  title: 'Payments & receipts',
                                  subtitle: 'Transaction history and receipts',
                                  onTap: _openPaymentHistory,
                                ),
                                _AccountMenuItem(
                                  icon: Icons.favorite_border_rounded,
                                  title: 'Saved caterers',
                                  subtitle: 'Providers you want to revisit',
                                  onTap: () => _openTab(3),
                                ),
                                _AccountMenuItem(
                                  icon: Icons.notifications_none_rounded,
                                  title: 'Notifications',
                                  subtitle: 'Booking and account updates',
                                  onTap: _openNotifications,
                                ),
                              ],
                            ),
                            Padding(
                              padding: const EdgeInsets.fromLTRB(
                                20,
                                18,
                                20,
                                12,
                              ),
                              child: OutlinedButton(
                                onPressed: _logout,
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: _textPrimary,
                                  side: const BorderSide(
                                    color: _textPrimary,
                                    width: 1.4,
                                  ),
                                  minimumSize: const Size.fromHeight(56),
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(14),
                                  ),
                                ),
                                child: const Text(
                                  'Log out',
                                  style: TextStyle(
                                    fontSize: 17,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                            const Center(
                              child: Padding(
                                padding: EdgeInsets.only(bottom: 26),
                                child: Text(
                                  'Version $_appVersion',
                                  style: TextStyle(
                                    color: _textSecondary,
                                    fontSize: 15,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
      ),
    );
  }
}

class _AccountTopBar extends StatelessWidget {
  final VoidCallback onSettings;

  const _AccountTopBar({required this.onSettings});

  @override
  Widget build(BuildContext context) {
    return Container(
      color: Colors.white,
      padding: const EdgeInsets.fromLTRB(20, 18, 14, 16),
      child: Row(
        children: [
          const Expanded(
            child: Text(
              'Account',
              style: TextStyle(
                color: _textPrimary,
                fontSize: 30,
                fontWeight: FontWeight.w900,
              ),
            ),
          ),
          IconButton(
            tooltip: 'Settings',
            onPressed: onSettings,
            icon: const Icon(
              Icons.settings_outlined,
              color: _textPrimary,
              size: 30,
            ),
          ),
        ],
      ),
    );
  }
}

class _AccountIdentityCard extends StatelessWidget {
  final UserModel user;
  final CustomerModel? customer;
  final VoidCallback? onVerifyPhone;

  const _AccountIdentityCard({
    required this.user,
    required this.customer,
    required this.onVerifyPhone,
  });

  @override
  Widget build(BuildContext context) {
    final imageUrl = _firstFilled([
      customer?.profileImageUrl,
      user.profileImageUrl,
    ]);

    return Container(
      margin: const EdgeInsets.fromLTRB(20, 12, 20, 0),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: _divider),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0D000000),
            blurRadius: 18,
            offset: Offset(0, 8),
          ),
        ],
      ),
      child: Row(
        children: [
          CircleAvatar(
            radius: 31,
            backgroundColor: AppColors.primarySubtleStrong,
            backgroundImage: imageUrl == null ? null : NetworkImage(imageUrl),
            child: imageUrl == null
                ? const Icon(Icons.person_rounded, color: _primary, size: 34)
                : null,
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _profileName(user, customer),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _textPrimary,
                    fontSize: 18,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  _firstFilled([customer?.email, user.email]) ?? 'No email',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: _textSecondary,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 10),
                _AccountStatusPill(
                  label: user.isPhoneVerified
                      ? 'Phone verified'
                      : 'Phone needs verification',
                  verified: user.isPhoneVerified,
                ),
              ],
            ),
          ),
          if (onVerifyPhone != null)
            TextButton(
              onPressed: onVerifyPhone,
              child: const Text(
                'Verify',
                style: TextStyle(fontWeight: FontWeight.w900),
              ),
            ),
        ],
      ),
    );
  }
}

class _AccountStatusPill extends StatelessWidget {
  final String label;
  final bool verified;

  const _AccountStatusPill({required this.label, required this.verified});

  @override
  Widget build(BuildContext context) {
    final color = verified ? AppColors.success : AppColors.warning;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        label,
        style: TextStyle(
          color: color,
          fontSize: 11,
          fontWeight: FontWeight.w900,
        ),
      ),
    );
  }
}

class _AccountSection extends StatelessWidget {
  final String title;
  final List<Widget> children;

  const _AccountSection({required this.title, required this.children});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Text(
              title,
              style: const TextStyle(
                color: _textPrimary,
                fontSize: 25,
                fontWeight: FontWeight.w900,
              ),
            ),
          ),
          Material(
            color: Colors.white,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
              side: const BorderSide(color: _divider),
            ),
            clipBehavior: Clip.antiAlias,
            child: Column(
              children: [
                for (var i = 0; i < children.length; i++) ...[
                  children[i],
                  if (i != children.length - 1)
                    const Divider(height: 1, indent: 64, color: _divider),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _AccountMenuItem extends StatelessWidget {
  final IconData icon;
  final String title;
  final String? subtitle;
  final VoidCallback onTap;

  const _AccountMenuItem({
    required this.icon,
    required this.title,
    this.subtitle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return ListTile(
      minLeadingWidth: 0,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      leading: Icon(icon, color: _textPrimary, size: 29),
      title: Text(
        title,
        style: const TextStyle(
          color: _textPrimary,
          fontSize: 17,
          fontWeight: FontWeight.w700,
        ),
      ),
      subtitle: subtitle == null
          ? null
          : Text(
              subtitle!,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(
                color: _textSecondary,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
      trailing: const Icon(
        Icons.chevron_right_rounded,
        color: _textPrimary,
        size: 28,
      ),
      onTap: onTap,
    );
  }
}

class AccountSettingsScreen extends StatefulWidget {
  final Future<CustomerPrivacyPreferences?> Function()? loadServerPreferences;
  final Future<void> Function(CustomerPrivacyPreferences preferences)?
  saveServerPreferences;
  final Future<CustomerPushSyncResult> Function({required bool enabled})?
  applyPushPreference;
  final bool? isSignedIn;

  const AccountSettingsScreen({
    super.key,
    this.loadServerPreferences,
    this.saveServerPreferences,
    this.applyPushPreference,
    this.isSignedIn,
  });

  @override
  State<AccountSettingsScreen> createState() => _AccountSettingsScreenState();
}

class _AccountSettingsScreenState extends State<AccountSettingsScreen> {
  static const _pushNotificationsKey =
      CustomerPushNotificationService.pushPreferenceStorageKey;
  static const _emailOffersKey =
      CustomerPushNotificationService.emailOffersStorageKey;

  bool pushNotifications = true;
  bool emailOffers = false;
  bool _emailNotificationsEnabled = true;
  bool isLoading = true;
  bool _isSaving = false;
  String? _loadError;

  bool get _hasSignedInAccount {
    final override = widget.isSignedIn;
    if (override != null) {
      return override;
    }
    if (Firebase.apps.isEmpty) {
      return false;
    }
    return FirebaseAuth.instance.currentUser != null;
  }

  @override
  void initState() {
    super.initState();
    _loadSettings();
  }

  Future<CustomerPrivacyPreferences?> _fetchServerPreferences() async {
    final customLoader = widget.loadServerPreferences;
    if (customLoader != null) {
      return customLoader();
    }

    if (Firebase.apps.isEmpty) {
      return null;
    }
    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid == null || uid.isEmpty) {
      return null;
    }

    final snapshot = await FirebaseFirestore.instance
        .collection('users')
        .doc(uid)
        .get();
    final data = snapshot.data();
    if (data == null) {
      return null;
    }

    return CustomerPrivacyPreferences(
      marketingConsent: data['marketingConsent'] == true,
      pushNotificationsEnabled: data['pushNotificationsEnabled'] != false,
      emailNotificationsEnabled: data['emailNotificationsEnabled'] != false,
    );
  }

  Future<void> _persistServerPreferences(
    CustomerPrivacyPreferences preferences,
  ) async {
    final customSaver = widget.saveServerPreferences;
    if (customSaver != null) {
      await customSaver(preferences);
      return;
    }

    await FirebaseCustomerAccountRepository().updatePreferences(preferences);
  }

  Future<CustomerPushSyncResult> _syncDevicePush(bool enabled) async {
    final customSync = widget.applyPushPreference;
    if (customSync != null) {
      return customSync(enabled: enabled);
    }

    return CustomerPushNotificationService.shared.applyPushPreference(
      enabled: enabled,
      requestPermissionIfNeeded: true,
      registerWithServer: _hasSignedInAccount,
    );
  }

  Future<void> _loadSettings() async {
    if (mounted) {
      setState(() {
        isLoading = true;
        _loadError = null;
      });
    }

    final prefs = await SharedPreferences.getInstance();
    var nextPush = prefs.getBool(_pushNotificationsKey) ?? true;
    var nextEmailOffers = prefs.getBool(_emailOffersKey) ?? false;
    var nextEmailNotifications = true;

    if (_hasSignedInAccount) {
      try {
        final serverPrefs = await _fetchServerPreferences();
        if (serverPrefs != null) {
          nextPush = serverPrefs.pushNotificationsEnabled;
          nextEmailOffers = serverPrefs.marketingConsent;
          nextEmailNotifications = serverPrefs.emailNotificationsEnabled;
          await prefs.setBool(_pushNotificationsKey, nextPush);
          await prefs.setBool(_emailOffersKey, nextEmailOffers);
        }
      } catch (_) {
        if (!mounted) return;
        setState(() {
          isLoading = false;
          _loadError =
              'We could not load your saved notification preferences. Check your connection and try again.';
        });
        return;
      }
    }

    if (!mounted) return;

    setState(() {
      pushNotifications = nextPush;
      emailOffers = nextEmailOffers;
      _emailNotificationsEnabled = nextEmailNotifications;
      isLoading = false;
      _loadError = null;
    });
  }

  Future<void> _setLocalPreference(String key, bool value) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(key, value);
  }

  Future<void> _updatePreferences({
    required bool nextPush,
    required bool nextEmailOffers,
    required bool pushChanged,
  }) async {
    if (_isSaving) return;

    final previousPush = pushNotifications;
    final previousEmailOffers = emailOffers;

    setState(() {
      pushNotifications = nextPush;
      emailOffers = nextEmailOffers;
      _isSaving = true;
    });

    try {
      if (_hasSignedInAccount) {
        await _persistServerPreferences(
          CustomerPrivacyPreferences(
            marketingConsent: nextEmailOffers,
            pushNotificationsEnabled: nextPush,
            emailNotificationsEnabled: _emailNotificationsEnabled,
          ),
        );
      }

      await _setLocalPreference(_pushNotificationsKey, nextPush);
      await _setLocalPreference(_emailOffersKey, nextEmailOffers);

      if (pushChanged) {
        final syncResult = await _syncDevicePush(nextPush);
        if (mounted && nextPush) {
          if (syncResult == CustomerPushSyncResult.permissionDenied) {
            FeastaSnackbars.show(
              context,
              message:
                  'Preference saved. Allow notifications for FEASTA in device settings to receive alerts.',
              tone: FeastaSnackbarTone.warning,
            );
          } else if (syncResult == CustomerPushSyncResult.unavailable) {
            FeastaSnackbars.show(
              context,
              message:
                  'Preference saved. Device alerts will connect automatically when push service is available.',
              tone: FeastaSnackbarTone.info,
            );
          }
        }
      }
    } catch (error) {
      if (!mounted) return;
      setState(() {
        pushNotifications = previousPush;
        emailOffers = previousEmailOffers;
      });
      final message = error is CustomerAccountException
          ? error.friendlyMessage
          : 'Could not save your preference. Check your connection and try again.';
      FeastaSnackbars.show(
        context,
        message: message,
        tone: FeastaSnackbarTone.error,
      );
    } finally {
      if (mounted) {
        setState(() {
          _isSaving = false;
        });
      }
    }
  }

  Future<void> _togglePushNotifications(bool value) async {
    await _updatePreferences(
      nextPush: value,
      nextEmailOffers: emailOffers,
      pushChanged: true,
    );
  }

  Future<void> _toggleEmailOffers(bool value) async {
    await _updatePreferences(
      nextPush: pushNotifications,
      nextEmailOffers: value,
      pushChanged: false,
    );
  }

  @override
  Widget build(BuildContext context) {
    final signedIn = _hasSignedInAccount;

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.dark,
      child: Scaffold(
        backgroundColor: AppColors.background,
        body: Column(
          children: [
            _SettingsTopBar(onBack: () => Navigator.of(context).maybePop()),
            Expanded(
              child: isLoading
                  ? const FeastaSkeletonList(
                      itemCount: 2,
                      padding: EdgeInsets.all(AppSpacing.md),
                    )
                  : _loadError != null
                  ? Center(
                      child: FeastaApplicationErrorState(
                        kind: FeastaErrorKind.load,
                        message: _loadError,
                        onRetry: _loadSettings,
                      ),
                    )
                  : ListView(
                      padding: const EdgeInsets.fromLTRB(
                        AppSpacing.md,
                        20,
                        AppSpacing.md,
                        24,
                      ),
                      children: [
                        const Padding(
                          padding: EdgeInsets.only(left: 2, bottom: 10),
                          child: Text(
                            'NOTIFICATIONS & PREFERENCES',
                            style: TextStyle(
                              color: _textSecondary,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              letterSpacing: 0.7,
                            ),
                          ),
                        ),
                        DecoratedBox(
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(
                              AppRadius.medium,
                            ),
                            boxShadow: const [
                              BoxShadow(
                                color: Color(0x08000000),
                                blurRadius: 12,
                                offset: Offset(0, 3),
                              ),
                            ],
                          ),
                          child: Material(
                            color: AppColors.surface,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(
                                AppRadius.medium,
                              ),
                              side: const BorderSide(color: _divider),
                            ),
                            clipBehavior: Clip.antiAlias,
                            child: Column(
                              children: [
                                _SettingsToggleRow(
                                  leading: const Icon(
                                    Icons.notifications_none_rounded,
                                    color: _primary,
                                    size: 21,
                                  ),
                                  title: 'Receive push notifications',
                                  subtitle:
                                      'Get real-time updates about your services, bookings, and alerts',
                                  value: pushNotifications,
                                  enabled: !_isSaving,
                                  onChanged: _togglePushNotifications,
                                ),
                                Divider(
                                  height: 1,
                                  thickness: 1,
                                  indent: 16,
                                  endIndent: 16,
                                  color: _divider.withValues(alpha: 0.7),
                                ),
                                _SettingsToggleRow(
                                  leading: const Icon(
                                    Icons.mail_outline_rounded,
                                    color: _primary,
                                    size: 21,
                                  ),
                                  title: 'Receive offers by email',
                                  subtitle:
                                      'Stay updated on promotions, discounts, and news',
                                  value: emailOffers,
                                  enabled: !_isSaving,
                                  onChanged: _toggleEmailOffers,
                                ),
                              ],
                            ),
                          ),
                        ),
                        if (!signedIn)
                          const Padding(
                            padding: EdgeInsets.fromLTRB(4, 12, 4, 0),
                            child: Text(
                              'Sign in to sync your notification preferences across your FEASTA account.',
                              style: TextStyle(
                                color: AppColors.secondaryText,
                                fontSize: 12.5,
                                height: 1.4,
                              ),
                            ),
                          ),
                      ],
                    ),
            ),
            const _SettingsFooter(),
          ],
        ),
      ),
    );
  }
}

class _SettingsTopBar extends StatelessWidget {
  final VoidCallback onBack;

  const _SettingsTopBar({required this.onBack});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(bottom: BorderSide(color: _divider)),
      ),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(4, 10, 16, 12),
          child: Row(
            children: [
              IconButton(
                tooltip: 'Back',
                onPressed: onBack,
                icon: const Icon(
                  Icons.arrow_back_rounded,
                  color: _textPrimary,
                  size: 24,
                ),
              ),
              const SizedBox(width: 4),
              const Text(
                'Settings',
                style: TextStyle(
                  color: _textPrimary,
                  fontSize: 23,
                  fontWeight: FontWeight.w800,
                  letterSpacing: -0.3,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SettingsToggleRow extends StatelessWidget {
  final Widget leading;
  final String title;
  final String subtitle;
  final bool value;
  final bool enabled;
  final ValueChanged<bool> onChanged;

  const _SettingsToggleRow({
    required this.leading,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.enabled,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: enabled ? () => onChanged(!value) : null,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            ExcludeSemantics(
              child: Container(
                width: 42,
                height: 42,
                decoration: const BoxDecoration(
                  color: AppColors.primarySubtle,
                  shape: BoxShape.circle,
                ),
                alignment: Alignment.center,
                child: leading,
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: _textPrimary,
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      height: 1.25,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      color: _textSecondary,
                      fontSize: 13,
                      fontWeight: FontWeight.w400,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 12),
            Switch(
              value: value,
              onChanged: enabled ? onChanged : null,
              thumbColor: const WidgetStatePropertyAll(AppColors.surface),
              trackColor: WidgetStateProperty.resolveWith((states) {
                if (states.contains(WidgetState.selected)) {
                  return AppColors.accent;
                }
                return AppColors.borderStrong;
              }),
              trackOutlineColor: const WidgetStatePropertyAll(
                Colors.transparent,
              ),
              materialTapTargetSize: MaterialTapTargetSize.padded,
            ),
          ],
        ),
      ),
    );
  }
}

class _SettingsFooter extends StatelessWidget {
  const _SettingsFooter();

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      top: false,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: AppSpacing.md),
            child: Divider(
              height: 1,
              thickness: 1,
              color: _divider.withValues(alpha: 0.65),
            ),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 16, 16, 18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  'Version $_appVersion (1)',
                  style: TextStyle(
                    color: _textPrimary,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                SizedBox(height: 3),
                Text(
                  'FEASTA App',
                  style: TextStyle(
                    color: AppColors.secondaryText,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _SignedOutAccount extends StatelessWidget {
  final VoidCallback onLogin;
  final VoidCallback onSettings;

  const _SignedOutAccount({required this.onLogin, required this.onSettings});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: EdgeInsets.zero,
      children: [
        _AccountTopBar(onSettings: onSettings),
        Padding(
          padding: const EdgeInsets.all(22),
          child: Container(
            padding: const EdgeInsets.all(22),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: _divider),
            ),
            child: Column(
              children: [
                const Icon(
                  Icons.lock_outline_rounded,
                  color: _primary,
                  size: 58,
                ),
                const SizedBox(height: 14),
                const Text(
                  'Log in to manage your account',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: _textPrimary,
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Access bookings, saved caterers, notifications, and settings.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    color: _textSecondary,
                    height: 1.35,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 18),
                SizedBox(
                  width: double.infinity,
                  height: 54,
                  child: ElevatedButton(
                    onPressed: onLogin,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: _primary,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                      ),
                    ),
                    child: const Text(
                      'Log in / Sign up',
                      style: TextStyle(fontWeight: FontWeight.w900),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _AccountErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;

  const _AccountErrorState({required this.message, required this.onRetry});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.error_outline_rounded, color: _primary, size: 68),
            const SizedBox(height: 14),
            const Text(
              'Account could not load',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: _textPrimary,
                fontSize: 22,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              message.replaceAll('Exception: ', ''),
              textAlign: TextAlign.center,
              style: const TextStyle(color: _textSecondary, height: 1.35),
            ),
            const SizedBox(height: 18),
            ElevatedButton(onPressed: onRetry, child: const Text('Try again')),
          ],
        ),
      ),
    );
  }
}

String _profileName(UserModel user, CustomerModel? customer) {
  final customerName = customer?.fullName.trim() ?? '';

  if (customerName.isNotEmpty) {
    return customerName;
  }

  final userName = user.fullName.trim();

  if (userName.isNotEmpty) {
    return userName;
  }

  return 'Feasta customer';
}

String? _firstFilled(List<String?> values) {
  for (final value in values) {
    if (value != null && value.trim().isNotEmpty) {
      return value.trim();
    }
  }

  return null;
}
