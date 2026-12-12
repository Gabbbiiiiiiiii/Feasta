import 'dart:async';

import 'package:flutter/material.dart';
import '../../../app/router/customer_auth_navigation.dart';

import '../../../core/theme/app_breakpoints.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_radius.dart';
import '../../../core/theme/app_spacing.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/widgets/widgets.dart';
import '../../authentication/application/customer_auth_scope.dart';
import '../../authentication/application/customer_login_controller.dart';
import '../../authentication/application/customer_registration_controller.dart';
import '../../authentication/data/repositories/auth_repository.dart';
import '../../authentication/domain/customer_login.dart';
import '../../authentication/domain/google_consent.dart';
import '../../authentication/domain/customer_registration.dart';
import '../widgets/google_consent_button.dart';
import '../../authentication/application/google_policy_loader.dart';
import '../../authentication/presentation/authentication_loading.dart';
import 'email_verification_screen.dart';
import 'login_screen.dart';
import 'legal_document_screen.dart';

enum _RegistrationPolicyState { loading, ready, error }

class CustomerRegisterScreen extends StatefulWidget {
  const CustomerRegisterScreen({
    this.registrationGateway,
    this.legalDocumentLoader = loadCurrentLegalDocument,
    this.googleLoginGateway,
    this.onRegistrationComplete,
    super.key,
  });

  final CustomerRegistrationGateway? registrationGateway;
  final LegalDocumentLoader legalDocumentLoader;
  final CustomerLoginGateway? googleLoginGateway;

  final FutureOr<void> Function(CustomerRegistrationResult result)?
  onRegistrationComplete;

  @override
  State<CustomerRegisterScreen> createState() => _CustomerRegisterScreenState();
}

class _CustomerRegisterScreenState extends State<CustomerRegisterScreen> {
  final _firstNameController = TextEditingController();
  final _lastNameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  final _firstNameFocus = FocusNode();
  final _lastNameFocus = FocusNode();
  final _emailFocus = FocusNode();
  final _passwordFocus = FocusNode();
  final _confirmPasswordFocus = FocusNode();

  late final CustomerRegistrationController _registrationController;
  late final CustomerLoginController _googleController;

  Map<String, dynamic>? _termsDocument;
  Map<String, dynamic>? _privacyDocument;
  _RegistrationPolicyState _policyState = _RegistrationPolicyState.loading;
  bool get _loadingPolicies => _policyState == _RegistrationPolicyState.loading;
  int _policyGeneration = 0;
  Future<void>? _activePolicyLoad;
  bool get _policiesReady =>
      _policyState == _RegistrationPolicyState.ready &&
      _termsDocument != null &&
      _privacyDocument != null;

  bool _acceptedTerms = false;
  bool _acceptedPrivacy = false;
  bool _touchedFirstName = false;
  bool _touchedLastName = false;
  bool _touchedEmail = false;
  bool _touchedPassword = false;
  bool _touchedConfirmPassword = false;
  bool _touchedTerms = false;
  bool _touchedPrivacy = false;
  bool _attemptedSubmit = false;
  bool _completingGoogleSignIn = false;

  bool get _hasAcceptedPolicies => _acceptedTerms && _acceptedPrivacy;

  bool get _isSubmitting =>
      _registrationController.state.isSubmitting ||
      _googleController.state.isSubmitting ||
      _completingGoogleSignIn;

  bool get _canSubmit => !_isSubmitting && _policiesReady && _hasAcceptedPolicies;

  Future<void> _loadPolicies() async {
    final generation = ++_policyGeneration;
    setState(() {
      _policyState = _RegistrationPolicyState.loading;
      _termsDocument = null;
      _privacyDocument = null;
      _acceptedTerms = false;
      _acceptedPrivacy = false;
      _touchedTerms = false;
      _touchedPrivacy = false;
      _attemptedSubmit = false;
    });
    final load = _runPolicyLoad(generation);
    _activePolicyLoad = load;
    await load;
  }

  Future<void> _runPolicyLoad(int generation) async {
    try {
      final consent = await GooglePolicyLoader.shared.load(
        widget.legalDocumentLoader,
      );
      if (!mounted || generation != _policyGeneration) return;
      if (consent != null) {
        final documents = consent.documents;
        _termsDocument = documents[0];
        _privacyDocument = documents[1];
      }
    } catch (_) {
      // Fail closed; retry never submits consent.
    } finally {
      if (mounted && generation == _policyGeneration) {
        setState(
          () =>
              _policyState = _termsDocument != null && _privacyDocument != null
              ? _RegistrationPolicyState.ready
              : _RegistrationPolicyState.error,
        );
      }
    }
  }

  @override
  void didUpdateWidget(covariant CustomerRegisterScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.legalDocumentLoader != widget.legalDocumentLoader) {
      _loadPolicies();
    }
  }

  @override
  void initState() {
    super.initState();
    _loadPolicies();

    //
    // Only construct Firebase-backed AuthRepository when at least one
    // production dependency is actually required.
    //
    // Widget tests can provide both gateways and therefore never touch
    // FirebaseAuth.instance.
    //
    final needsProductionRepository =
        widget.registrationGateway == null || widget.googleLoginGateway == null;

    final AuthRepository? authRepository = needsProductionRepository
        ? AuthRepository()
        : null;

    _registrationController = CustomerRegistrationController(
      gateway: widget.registrationGateway ?? authRepository!,
    )..addListener(_handleStateChanged);

    _googleController = CustomerLoginController(
      gateway: widget.googleLoginGateway ?? authRepository!,
    )..addListener(_handleStateChanged);

    _firstNameFocus.addListener(_handleFirstNameFocus);
    _lastNameFocus.addListener(_handleLastNameFocus);
    _emailFocus.addListener(_handleEmailFocus);
    _passwordFocus.addListener(_handlePasswordFocus);
    _confirmPasswordFocus.addListener(_handleConfirmPasswordFocus);
  }

  void _handleFirstNameFocus() {
    if (!_firstNameFocus.hasFocus && !_touchedFirstName && mounted) {
      setState(() => _touchedFirstName = true);
    }
  }

  void _handleLastNameFocus() {
    if (!_lastNameFocus.hasFocus && !_touchedLastName && mounted) {
      setState(() => _touchedLastName = true);
    }
  }

  void _handleEmailFocus() {
    if (!_emailFocus.hasFocus && !_touchedEmail && mounted) {
      setState(() => _touchedEmail = true);
    }
  }

  void _handlePasswordFocus() {
    if (!_passwordFocus.hasFocus && !_touchedPassword && mounted) {
      setState(() => _touchedPassword = true);
    }
  }

  void _handleConfirmPasswordFocus() {
    if (!_confirmPasswordFocus.hasFocus &&
        !_touchedConfirmPassword &&
        mounted) {
      setState(() => _touchedConfirmPassword = true);
    }
  }

  void _handleStateChanged() {
    if (!mounted) return;

    setState(() {});
  }

  String? _firstNameError(CustomerRegistrationFieldErrors serverErrors) {
    final value = _firstNameController.text;
    if (value.trim().isNotEmpty ||
        _touchedFirstName ||
        _attemptedSubmit ||
        serverErrors.firstName != null) {
      return CustomerRegistrationController.validateName(
        value,
        fieldLabel: 'First name',
      );
    }
    return null;
  }

  String? _lastNameError(CustomerRegistrationFieldErrors serverErrors) {
    final value = _lastNameController.text;
    if (value.trim().isNotEmpty ||
        _touchedLastName ||
        _attemptedSubmit ||
        serverErrors.lastName != null) {
      return CustomerRegistrationController.validateName(
        value,
        fieldLabel: 'Last name',
      );
    }
    return null;
  }

  String? _emailError(CustomerRegistrationFieldErrors serverErrors) {
    if (_touchedEmail || _attemptedSubmit || serverErrors.email != null) {
      return CustomerRegistrationController.validateEmail(
        _emailController.text,
      );
    }
    return null;
  }

  String? _passwordError(CustomerRegistrationFieldErrors serverErrors) {
    if (_passwordController.text.isNotEmpty ||
        _touchedPassword ||
        _attemptedSubmit ||
        serverErrors.password != null) {
      return CustomerRegistrationController.validatePassword(
        _passwordController.text,
      );
    }
    return null;
  }

  String? _confirmPasswordError(CustomerRegistrationFieldErrors serverErrors) {
    if (_confirmPasswordController.text.isNotEmpty ||
        _touchedConfirmPassword ||
        _attemptedSubmit ||
        serverErrors.confirmPassword != null) {
      return CustomerRegistrationController.validateConfirmPassword(
        _passwordController.text,
        _confirmPasswordController.text,
      );
    }
    return null;
  }

  String? _termsError(CustomerRegistrationFieldErrors serverErrors) {
    if (_acceptedTerms) return null;
    if (_touchedTerms || _attemptedSubmit || serverErrors.terms != null) {
      return 'Accept the Terms of Service to continue.';
    }
    return null;
  }

  String? _privacyError(CustomerRegistrationFieldErrors serverErrors) {
    if (_acceptedPrivacy) return null;
    if (_touchedPrivacy || _attemptedSubmit || serverErrors.privacy != null) {
      return 'Accept the Privacy Policy to continue.';
    }
    return null;
  }

  void _focusFirstInvalidField(CustomerRegistrationFieldErrors errors) {
    if (errors.firstName != null) {
      _firstNameFocus.requestFocus();
    } else if (errors.lastName != null) {
      _lastNameFocus.requestFocus();
    } else if (errors.email != null) {
      _emailFocus.requestFocus();
    } else if (errors.password != null) {
      _passwordFocus.requestFocus();
    } else if (errors.confirmPassword != null) {
      _confirmPasswordFocus.requestFocus();
    }
  }

  Future<void> _submit() async {
    if (_isSubmitting || !_policiesReady) return;
    final generation = _policyGeneration;

    FocusScope.of(context).unfocus();
    setState(() {
      _attemptedSubmit = true;
    });

    final result = await _registrationController.submit(
      firstName: _firstNameController.text,
      lastName: _lastNameController.text,
      email: _emailController.text,
      password: _passwordController.text,
      confirmPassword: _confirmPasswordController.text,
      acceptedTerms: _acceptedTerms,
      acceptedPrivacy: _acceptedPrivacy,
      termsPolicyVersion: _termsDocument!['version'] as String,
      privacyPolicyVersion: _privacyDocument!['version'] as String,
    );

    if (!mounted || generation != _policyGeneration) return;
    if (_registrationController.state.policyFailure != null) {
      await _loadPolicies();
      return;
    }
    if (result == null) {
      if (_registrationController.state.errors.hasErrors) {
        _focusFirstInvalidField(_registrationController.state.errors);
      }
      return;
    }

    final onComplete = widget.onRegistrationComplete;

    if (onComplete != null) {
      await onComplete(result);
      return;
    }

    final gateController = CustomerAuthenticationScope.maybeOf(context);

    if (gateController != null) {
      await gateController.refresh();
      if (!mounted) return;
      if (!result.verificationEmailSent) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Your account was created, but the verification email could not be sent. '
              'Use Resend verification on this screen.',
            ),
          ),
        );
      }
      returnToCustomerAuthenticationGate(context);
      return;
    }

    if (!mounted) return;

    Navigator.pushAndRemoveUntil(
      context,
      MaterialPageRoute(
        builder: (_) => EmailVerificationScreen(
          email: result.email,
          managedByAuthenticationGate: gateController != null,
          initialNotice: result.verificationEmailSent
              ? null
              : 'Your account was created, but the verification '
                    'email could not be sent. Use Resend verification '
                    'on this screen.',
        ),
      ),
      (_) => false,
    );
  }

  Future<Map<String, dynamic>?> _googlePolicyDocument(
    FeastaLegalDocument document,
  ) async {
    final activeLoad = _activePolicyLoad;
    if (_loadingPolicies && activeLoad != null) {
      await activeLoad;
    }
    if (!mounted) return null;
    return document == FeastaLegalDocument.termsOfService
        ? _termsDocument
        : _privacyDocument;
  }

  Future<void> _continueWithGoogle(GoogleConsent? consent) async {
    if (_isSubmitting) return;

    FocusScope.of(context).unfocus();

    final result = await _googleController.signInWithGoogle(consent: consent);

    if (!mounted || result == null) return;

    final gateController = CustomerAuthenticationScope.maybeOf(context);

    if (gateController != null) {
      setState(() => _completingGoogleSignIn = true);
      try {
        await gateController.refresh(forceTokenRefresh: false);
      } finally {
        if (mounted) {
          setState(() => _completingGoogleSignIn = false);
        }
      }

      if (!mounted) return;

      //
      // Unwind registration to the gate-owning root.
      //
      returnToCustomerAuthenticationGate(context);
      return;
    }

    //
    // When this screen is used outside the managed authentication gate,
    // return to login rather than leaving a duplicate registration route
    // in the navigation stack.
    //
    if (!mounted) return;

    Navigator.pushReplacement(
      context,
      MaterialPageRoute(
        builder: (_) => LoginScreen(loginGateway: widget.googleLoginGateway),
      ),
    );
  }

  void _openLegalDocument(FeastaLegalDocument document) {
    final snapshot = document == FeastaLegalDocument.termsOfService
        ? _termsDocument
        : _privacyDocument;
    Navigator.push<void>(
      context,
      MaterialPageRoute(
        builder: (_) => LegalDocumentScreen(
          document: document,
          loader: (_) async => snapshot,
        ),
      ),
    );
  }

  void _openLogin() {
    if (_isSubmitting) return;

    Navigator.pushReplacement(
      context,
      MaterialPageRoute(
        builder: (_) => LoginScreen(loginGateway: widget.googleLoginGateway),
      ),
    );
  }

  @override
  void dispose() {
    _registrationController
      ..removeListener(_handleStateChanged)
      ..dispose();

    _googleController
      ..removeListener(_handleStateChanged)
      ..dispose();

    _firstNameController.dispose();
    _lastNameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _confirmPasswordController.dispose();

    _firstNameFocus
      ..removeListener(_handleFirstNameFocus)
      ..dispose();
    _lastNameFocus
      ..removeListener(_handleLastNameFocus)
      ..dispose();
    _emailFocus
      ..removeListener(_handleEmailFocus)
      ..dispose();
    _passwordFocus
      ..removeListener(_handlePasswordFocus)
      ..dispose();
    _confirmPasswordFocus
      ..removeListener(_handleConfirmPasswordFocus)
      ..dispose();

    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_googleController.state.showsSignInLoading || _completingGoogleSignIn) {
      return const Scaffold(
        backgroundColor: AppColors.background,
        body: SafeArea(child: Center(child: AuthenticationLoading())),
      );
    }

    final registrationState = _registrationController.state;
    final googleState = _googleController.state;
    final errors = registrationState.errors;
    final firstNameError = _firstNameError(errors);
    final lastNameError = _lastNameError(errors);
    final emailError = _emailError(errors);
    final passwordError = _passwordError(errors);
    final confirmPasswordError = _confirmPasswordError(errors);
    final termsError = _termsError(errors);
    final privacyError = _privacyError(errors);
    final generalError =
        registrationState.generalError ?? googleState.generalError;
    final notice = googleState.notice;
    final hasConsentError = termsError != null || privacyError != null;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.background,
        elevation: 0,
        scrolledUnderElevation: 0,
        leading: IconButton(
          tooltip: 'Close registration',
          onPressed: _isSubmitting ? null : () => Navigator.maybePop(context),
          icon: const Icon(Icons.close_rounded),
        ),
        title: const Text('Create account'),
      ),
      body: SafeArea(
        child: AutofillGroup(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(
              AppSpacing.screen,
              AppSpacing.sm,
              AppSpacing.screen,
              AppSpacing.xxl,
            ),
            child: Center(
              child: ConstrainedBox(
                constraints: const BoxConstraints(
                  maxWidth: AppBreakpoints.tablet,
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Join FEASTA',
                      style: AppTypography.headline.copyWith(
                        color: AppColors.mainText,
                      ),
                    ),

                    const SizedBox(height: AppSpacing.xs),

                    Text(
                      'Create a customer account to plan and book your event.',
                      style: AppTypography.bodySmall.copyWith(
                        fontSize: 15,
                        color: AppColors.secondaryTextAccessible,
                      ),
                    ),

                    const SizedBox(height: AppSpacing.xl),

                    if (generalError != null) ...[
                      _RegistrationMessage(
                        message: generalError,
                        isError: true,
                      ),
                      const SizedBox(height: AppSpacing.md),
                    ],

                    if (notice != null) ...[
                      _RegistrationMessage(message: notice, isError: false),
                      const SizedBox(height: AppSpacing.md),
                    ],

                    LayoutBuilder(
                      builder: (context, constraints) {
                        final shouldStack =
                            constraints.maxWidth < AppBreakpoints.tablet ||
                            MediaQuery.textScalerOf(context).scale(1) > 1.3;

                        final firstNameField = FeastaTextField(
                          label: 'First name',
                          controller: _firstNameController,
                          focusNode: _firstNameFocus,
                          nextFocusNode: _lastNameFocus,
                          errorText: firstNameError,
                          isRequired: true,
                          enabled: !_isSubmitting,
                          keyboardType: TextInputType.name,
                          textInputAction: TextInputAction.next,
                          autofillHints: const [AutofillHints.givenName],
                          maxLength: 80,
                          onChanged: (_) => setState(() {}),
                        );

                        final lastNameField = FeastaTextField(
                          label: 'Last name',
                          controller: _lastNameController,
                          focusNode: _lastNameFocus,
                          nextFocusNode: _emailFocus,
                          errorText: lastNameError,
                          isRequired: true,
                          enabled: !_isSubmitting,
                          keyboardType: TextInputType.name,
                          textInputAction: TextInputAction.next,
                          autofillHints: const [AutofillHints.familyName],
                          maxLength: 80,
                          onChanged: (_) => setState(() {}),
                        );

                        if (shouldStack) {
                          return Column(
                            children: [
                              firstNameField,
                              const SizedBox(height: AppSpacing.md),
                              lastNameField,
                            ],
                          );
                        }

                        return Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(child: firstNameField),
                            const SizedBox(width: AppSpacing.md),
                            Expanded(child: lastNameField),
                          ],
                        );
                      },
                    ),

                    const SizedBox(height: AppSpacing.md),

                    FeastaTextField(
                      label: 'Email address',
                      controller: _emailController,
                      focusNode: _emailFocus,
                      nextFocusNode: _passwordFocus,
                      errorText: emailError,
                      isRequired: true,
                      enabled: !_isSubmitting,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.email],
                      autocorrect: false,
                      onChanged: (_) => setState(() {}),
                    ),

                    const SizedBox(height: AppSpacing.md),

                    FeastaTextField(
                      label: 'Password',
                      controller: _passwordController,
                      focusNode: _passwordFocus,
                      nextFocusNode: _confirmPasswordFocus,
                      errorText: passwordError,
                      helperText: 'Use at least 6 characters.',
                      isRequired: true,
                      isPassword: true,
                      enabled: !_isSubmitting,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.newPassword],
                      onChanged: (_) => setState(() {}),
                    ),

                    const SizedBox(height: AppSpacing.md),

                    FeastaTextField(
                      label: 'Confirm password',
                      controller: _confirmPasswordController,
                      focusNode: _confirmPasswordFocus,
                      errorText: confirmPasswordError,
                      isRequired: true,
                      isPassword: true,
                      enabled: !_isSubmitting,
                      textInputAction: TextInputAction.done,
                      autofillHints: const [AutofillHints.newPassword],
                      onChanged: (_) => setState(() {}),
                      onSubmitted: (_) => _submit(),
                    ),

                    const SizedBox(height: AppSpacing.lg),

                    if (_loadingPolicies) ...[
                      Padding(
                        padding: const EdgeInsets.only(bottom: AppSpacing.sm),
                        child: Row(
                          children: [
                            const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: AppColors.primary,
                              ),
                            ),
                            const SizedBox(width: AppSpacing.xs),
                            Expanded(
                              child: Text(
                                'Loading Terms and Privacy Policy\u2026',
                                style: AppTypography.bodySmall.copyWith(
                                  color: AppColors.secondaryTextAccessible,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ] else if (!_policiesReady) ...[
                      Container(
                        margin: const EdgeInsets.only(bottom: AppSpacing.sm),
                        padding: const EdgeInsets.fromLTRB(
                          AppSpacing.md,
                          AppSpacing.sm,
                          AppSpacing.sm,
                          AppSpacing.sm,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.errorSubtle,
                          border: Border.all(
                            color: AppColors.error.withValues(alpha: 0.4),
                          ),
                          borderRadius: BorderRadius.circular(AppRadius.medium),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                const Icon(
                                  Icons.error_outline_rounded,
                                  color: AppColors.error,
                                  size: 20,
                                ),
                                const SizedBox(width: AppSpacing.xs),
                                Expanded(
                                  child: Text(
                                    'Current policies could not be verified. Retry policies to continue.',
                                    style: AppTypography.bodySmall.copyWith(
                                      color: AppColors.error,
                                      fontWeight: FontWeight.w500,
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: AppSpacing.xxs),
                            TextButton.icon(
                              onPressed: _isSubmitting ? null : _loadPolicies,
                              icon: const Icon(Icons.refresh_rounded, size: 18),
                              label: const Text('Retry policies'),
                            ),
                          ],
                        ),
                      ),
                    ],

                    Material(
                      color: AppColors.surface,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(AppRadius.large),
                        side: BorderSide(
                          color: hasConsentError
                              ? AppColors.error
                              : AppColors.border,
                        ),
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: Column(
                        children: [
                          _ConsentControl(
                            key: const Key('terms-consent'),
                            value: _acceptedTerms,
                            enabled: !_isSubmitting && _policiesReady,
                            prefixText: 'I accept the ',
                            linkLabel: 'Terms of Service',
                            error: termsError,
                            onChanged: (value) {
                              setState(() {
                                _touchedTerms = true;
                                _acceptedTerms = value;
                              });
                            },
                            onOpen: () => _openLegalDocument(
                              FeastaLegalDocument.termsOfService,
                            ),
                          ),
                          const Divider(
                            height: 1,
                            indent: AppSpacing.md,
                            endIndent: AppSpacing.md,
                            color: AppColors.border,
                          ),
                          _ConsentControl(
                            key: const Key('privacy-consent'),
                            value: _acceptedPrivacy,
                            enabled: !_isSubmitting && _policiesReady,
                            prefixText: 'I accept the ',
                            linkLabel: 'Privacy Policy',
                            error: privacyError,
                            onChanged: (value) {
                              setState(() {
                                _touchedPrivacy = true;
                                _acceptedPrivacy = value;
                              });
                            },
                            onOpen: () => _openLegalDocument(
                              FeastaLegalDocument.privacyPolicy,
                            ),
                          ),
                        ],
                      ),
                    ),

                    if (_policiesReady && !_hasAcceptedPolicies) ...[
                      const SizedBox(height: AppSpacing.xs),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Padding(
                            padding: EdgeInsets.only(top: 1),
                            child: Icon(
                              Icons.info_outline_rounded,
                              size: 16,
                              color: AppColors.secondaryTextAccessible,
                            ),
                          ),
                          const SizedBox(width: AppSpacing.xs),
                          Expanded(
                            child: Text(
                              'Accept both the Terms of Service and Privacy Policy to create an account.',
                              style: AppTypography.caption.copyWith(
                                color: AppColors.secondaryTextAccessible,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ],

                    const SizedBox(height: AppSpacing.xl),

                    FeastaPrimaryButton(
                      key: const Key('create-customer-account'),
                      label: 'Create account',
                      loadingLabel: 'Creating account',
                      isLoading: registrationState.isSubmitting,
                      onPressed: _canSubmit ? _submit : null,
                    ),

                    const SizedBox(height: AppSpacing.xl),

                    Row(
                      children: [
                        const Expanded(child: Divider(color: AppColors.border)),
                        Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: AppSpacing.md,
                          ),
                          child: Text(
                            'or',
                            style: AppTypography.body.copyWith(
                              color: AppColors.secondaryTextAccessible,
                            ),
                          ),
                        ),
                        const Expanded(child: Divider(color: AppColors.border)),
                      ],
                    ),

                    const SizedBox(height: AppSpacing.xl),

                    GoogleConsentButton(
                      key: ValueKey(_policyGeneration),
                      buttonKey: const Key('google-register-button'),
                      loader: _googlePolicyDocument,
                      isLoading:
                          googleState.isGoogleSubmitting &&
                          !googleState.selectingGoogleAccount,
                      onPressed: _isSubmitting ? null : _continueWithGoogle,
                      onRetry: _isSubmitting || _loadingPolicies
                          ? null
                          : _loadPolicies,
                    ),

                    const SizedBox(height: AppSpacing.lg),

                    Wrap(
                      alignment: WrapAlignment.center,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          'Already have an account?',
                          style: AppTypography.body.copyWith(
                            color: AppColors.secondaryTextAccessible,
                          ),
                        ),
                        FeastaTextButton(
                          label: 'Sign in',
                          onPressed: _isSubmitting ? null : _openLogin,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ConsentControl extends StatelessWidget {
  const _ConsentControl({
    required this.value,
    required this.enabled,
    required this.prefixText,
    required this.linkLabel,
    required this.error,
    required this.onChanged,
    required this.onOpen,
    super.key,
  });

  final bool value;
  final bool enabled;
  final String prefixText;
  final String linkLabel;
  final String? error;

  final ValueChanged<bool> onChanged;
  final VoidCallback onOpen;

  @override
  Widget build(BuildContext context) {
    final textColor = enabled
        ? AppColors.mainText
        : AppColors.secondaryTextAccessible;
    final linkColor = enabled
        ? AppColors.accent
        : AppColors.secondaryTextAccessible;

    return Semantics(
      container: true,
      liveRegion: error != null,
      hint: error == null ? null : 'Error: $error',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          CheckboxListTile(
            contentPadding: const EdgeInsets.symmetric(
              horizontal: AppSpacing.md,
              vertical: AppSpacing.xxs,
            ),
            controlAffinity: ListTileControlAffinity.leading,
            value: value,
            onChanged: enabled
                ? (next) {
                    onChanged(next ?? false);
                  }
                : null,
            activeColor: AppColors.primary,
            checkboxShape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(5),
            ),
            title: Text.rich(
              TextSpan(
                style: AppTypography.body.copyWith(
                  fontSize: 15,
                  height: 1.45,
                  color: textColor,
                ),
                children: [
                  TextSpan(text: prefixText),
                  WidgetSpan(
                    alignment: PlaceholderAlignment.baseline,
                    baseline: TextBaseline.alphabetic,
                    child: Semantics(
                      link: true,
                      enabled: enabled,
                      label: linkLabel,
                      child: InkWell(
                        borderRadius: BorderRadius.circular(4),
                        onTap: enabled ? onOpen : null,
                        child: Text(
                          linkLabel,
                          style: AppTypography.body.copyWith(
                            fontSize: 15,
                            height: 1.45,
                            fontWeight: FontWeight.w600,
                            color: linkColor,
                            decoration: TextDecoration.underline,
                            decorationColor: linkColor,
                          ),
                        ),
                      ),
                    ),
                  ),
                  const TextSpan(text: '.'),
                ],
              ),
            ),
          ),
          if (error != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(
                AppSpacing.huge + AppSpacing.xs,
                0,
                AppSpacing.md,
                AppSpacing.sm,
              ),
              child: Text(error!, style: AppTypography.error),
            ),
        ],
      ),
    );
  }
}

class _RegistrationMessage extends StatelessWidget {
  const _RegistrationMessage({required this.message, required this.isError});

  final String message;
  final bool isError;

  @override
  Widget build(BuildContext context) {
    final color = isError ? AppColors.error : AppColors.info;

    final backgroundColor = isError
        ? AppColors.errorSubtle
        : AppColors.infoSubtle;

    return Semantics(
      container: true,
      liveRegion: true,
      label:
          '${isError ? 'Account creation error' : 'Account creation status'}: '
          '$message',
      child: Container(
        key: isError ? const Key('registration-error-summary') : null,
        width: double.infinity,
        padding: const EdgeInsets.all(AppSpacing.md),
        decoration: BoxDecoration(
          color: backgroundColor,
          border: Border.all(color: color),
          borderRadius: BorderRadius.circular(AppRadius.medium),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              isError
                  ? Icons.error_outline_rounded
                  : Icons.info_outline_rounded,
              color: color,
              size: 22,
            ),

            const SizedBox(width: AppSpacing.sm),

            Expanded(
              child: Text(
                message,
                style: AppTypography.body.copyWith(color: color),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
