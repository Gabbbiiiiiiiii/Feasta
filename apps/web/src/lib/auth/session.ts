import "server-only";

import type {
  DecodedIdToken,
} from "firebase-admin/auth";
import {
  cache,
} from "react";

import {
  PROVIDER_AGREEMENT_VERSION,
  PROVIDER_OPERATING_DAYS,
  isServiceCategoryCode,
  parseProviderServiceType,
  verificationDocumentsSatisfyPolicy,
  type ProviderOperatingDay,
  type ServiceCategoryCode,
  type UserRole,
} from "@feasta/shared-types";
import {cookies} from "next/headers";
import {redirect} from "next/navigation";
import type {NextResponse} from "next/server";
import {FieldValue} from "firebase-admin/firestore";

import {
  accountHomePath,
  providerAccessDestination,
  resolveTrustedAccountContext,
  safeReturnPathForAccount,
  type AccountContextFailureReason,
  type ServerAccountContext,
} from "@/lib/auth/account-policy";
import {
  ensureDocumentCatalog,
  getAdminBusinessDocumentTypes,
} from "@/lib/documents/document-catalog-service";
import {resolveVerificationDocumentPolicy} from "@/lib/documents/verification-document-policy";
import {adminAuth, adminDb} from "@/lib/firebase/admin";
import {logWebSecurityEvent} from "@/lib/security/logging";
import {
  isRecentAuthTime,
  isRoleAllowed,
  isSafeRelativeReturnTo,
  sessionCookiePolicy,
  verifyRevocationAwareSession,
} from "@/lib/security/policy";
import {CSRF_COOKIE_NAME} from "@/lib/security/request";
import type {ProviderOnboardingDraft} from "@/lib/provider/onboarding";
import {parseProviderAgreementSnapshot} from "@/lib/provider/provider-agreement-record";
import {PhoneIdentityError, requireServerPhoneIdentityOwnership} from "@/lib/auth/phone-identity-server";

export const SESSION_COOKIE_NAME = "feasta_session";
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 5;

export type {UserRole} from "@feasta/shared-types";
export type SessionUser = ServerAccountContext;

type VerifiedFirebaseAuthState = {
  disabled: false;
  email: string | null;
  emailVerified: boolean;
};

function verifiedAuthStateFromToken(
  decoded: DecodedIdToken,
): VerifiedFirebaseAuthState {
  return {
    disabled: false,

    email:
      typeof decoded.email === "string"
        ? decoded.email
        : null,

    emailVerified:
      decoded.email_verified === true,
  };
}

export const sessionCookieOptions = sessionCookiePolicy(
  process.env.NODE_ENV === "production",
  SESSION_MAX_AGE_SECONDS,
);

export class AccountAccessError extends Error {
  constructor(public readonly reason: AccountContextFailureReason) {
    super("The account cannot access this resource.");
    this.name = "AccountAccessError";
  }
}

/** Unknown/configuration/backend failures must deny access without deleting credentials. */
export function isInvalidSessionError(error: unknown): boolean {
  if (error instanceof AccountAccessError) return true;
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = error.code;
  if ([
    "auth/session-cookie-expired", "auth/session-cookie-revoked",
    "auth/id-token-expired", "auth/id-token-revoked", "auth/invalid-id-token",
    "auth/user-disabled", "auth/user-not-found",
  ].includes(String(code))) return true;
  // Admin SDK also uses argument-error for public-key fetch failures. Only
  // recognized session-token validation messages establish an invalid cookie.
  return code === "auth/argument-error" && error instanceof Error &&
    /^(Decoding Firebase session cookie failed\.|Firebase session cookie has (?:no |incorrect |an empty |a "sub"|invalid signature|"kid" claim))/u.test(error.message);
}

export async function createSession(idToken: string): Promise<{
  cookie: string;
  account: SessionUser;
}> {
  const decoded = await adminAuth.verifyIdToken(idToken, true);
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!isRecentAuthTime(decoded.auth_time, nowSeconds)) {
    throw new Error("Recent sign-in is required.");
  }

  const account =
  await loadTrustedAccountContext(
    decoded.uid,
    verifiedAuthStateFromToken(decoded),
  );
  const cookie = await adminAuth.createSessionCookie(idToken, {
    expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
  });
  return {cookie, account};
}

/** Compatibility alias retained for existing Phase 3/4 consumers. */
export async function createVerifiedSession(idToken: string): Promise<{
  cookie: string;
  user: SessionUser;
}> {
  const {cookie, account} = await createSession(idToken);
  return {cookie, user: account};
}

export async function recordSuccessfulWebLogin(
  uid: string,
): Promise<void> {
  const normalizedUid = uid.trim();

  if (
    normalizedUid.length === 0 ||
    normalizedUid.length > 128
  ) {
    throw new Error(
      "A valid account identifier is required.",
    );
  }

  await adminDb
    .collection("users")
    .doc(normalizedUid)
    .update({
      lastLoginAt:
        FieldValue.serverTimestamp(),
    });
}

export async function verifySessionCookie(
  sessionCookie: string,
  options: {
    checkRevoked?: boolean;
  } = {},
): Promise<SessionUser> {
  const checkRevoked =
    options.checkRevoked ?? true;

  const decoded =
    await verifyRevocationAwareSession(
      sessionCookie,

      (value, shouldCheckRevocation) =>
        adminAuth.verifySessionCookie(
          value,
          shouldCheckRevocation,
        ),

      checkRevoked,
    );

  return loadTrustedAccountContext(
    decoded.uid,

    checkRevoked
      ? verifiedAuthStateFromToken(
          decoded,
        )
      : undefined,
  );
}

export async function getOptionalAccountContext(
  options: {checkRevoked?: boolean} = {},
): Promise<SessionUser | null> {
  const cookieStore = await cookies();
  const value = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!value) return null;

  try {
    return await verifySessionCookie(value, options);
  } catch (error) {
    if (!isInvalidSessionError(error)) throw error;
    logWebSecurityEvent({
      action: "session_access_denied",
      outcome: "denied",
      reasonCode: "invalid_expired_or_revoked_session",
    });
    return null;
  }
}

const getDefaultAccountContext =
  cache(
    async (): Promise<
      SessionUser | null
    > =>
      getOptionalAccountContext({
        checkRevoked: true,
      }),
  );

export const getSessionUser = getOptionalAccountContext;

export async function requireAuthenticatedAccount(options: {
  checkRevoked?: boolean;
  returnTo?: string;
  loginPath?: "/login" | "/provider-login" | "/admin-login";
} = {}): Promise<SessionUser> {
  const cookieStore = await cookies();
  const hadCookie = cookieStore.has(SESSION_COOKIE_NAME);
  const account =
  options.checkRevoked === false
    ? await getOptionalAccountContext(
        options,
      )
    : await getDefaultAccountContext();
  if (account) return account;

  const requested = isSafeRelativeReturnTo(options.returnTo)
    ? options.returnTo
    : "/login";
  if (hadCookie) {
    redirect(`/api/auth/session/invalid?returnTo=${encodeURIComponent(requested)}`);
  }
  const loginPath = options.loginPath ?? "/login";
  redirect(requested === loginPath
    ? loginPath
    : `${loginPath}?next=${encodeURIComponent(requested)}`);
}

export const requireSessionUser = requireAuthenticatedAccount;

export async function requireRole(
  allowedRoles: readonly UserRole[],
  options: {
    returnTo?: string;
    loginPath?: "/login" | "/provider-login" | "/admin-login";
  } = {},
): Promise<SessionUser> {
  const account = await requireAuthenticatedAccount(options);
  if (!isRoleAllowed(account.role, allowedRoles)) {
    logWebSecurityEvent({
      action: "role_access_denied",
      outcome: "denied",
      actorUid: account.uid,
      targetId: allowedRoles.join(","),
      reasonCode: "role_not_allowed",
    });
    redirect("/unauthorized");
  }
  return account;
}

export function requireActiveAccount(account: SessionUser): SessionUser {
  if (
    account.accountStatus !== "active" ||
    account.isActive !== true ||
    account.isBlocked !== false
  ) {
    throw new AccountAccessError("inactive_account");
  }
  return account;
}

export async function requireCustomer(options: {returnTo?: string} = {}): Promise<SessionUser> {
  return requireRole(["customer"], options);
}

export async function requireProvider(): Promise<SessionUser> {
  return requireRole(["provider"], {
    returnTo: "/provider",
    loginPath: "/provider-login",
  });
}

/**
 * Identity-level provider access trusts the server-resolved provider role and
 * requires the authoritative phone-verification field. Email verification is
 * deliberately not required here; callers must not use this guard for
 * onboarding, catalog, verification submission, or provider operations.
 */
export function requireProviderIdentityAccess(
  account: SessionUser,
): SessionUser {
  if (!account.isPhoneVerified) {
    redirect(
      account.emailVerified
        ? "/provider-verify-phone"
        : "/provider-verify-email",
    );
  }
  return account;
}

export async function requireOnboardingReadyProvider(): Promise<SessionUser> {
  return requireVerifiedProviderIdentity(
    await requireProvider(),
  );
}

/**
 * Allows an onboarding-ready linked provider to manage private draft catalog
 * records regardless of provider-review status. Publication and live
 * operations remain guarded by requireApprovedProvider and backend
 * authorization.
 */
export async function requireProviderCatalogAccess(): Promise<SessionUser> {
  const account = await requireOnboardingReadyProvider();
  if (!account.provider || account.provider.id !== account.providerId) {
    redirect("/provider/onboarding");
  }
  return account;
}

export async function requireApprovedProvider(): Promise<SessionUser> {
  const account = await requireOnboardingReadyProvider();
  if (
    account.provider?.verificationStatus !== "approved" ||
    account.provider.isActive !== true ||
    account.provider.isSuspended === true ||
    account.provider.isDeleted === true
  ) {
    redirect(providerAccessDestination(account));
  }
  return account;
}

export async function requireAdmin(): Promise<SessionUser> {
  return requireRole(["admin"], {
    returnTo: "/admin",
    loginPath: "/admin-login",
  });
}

export function requireVerifiedEmail(
  account: SessionUser,
  verificationPath = "/verify-email",
): SessionUser {
  if (!account.emailVerified) redirect(verificationPath);
  return account;
}

export function requireVerifiedProviderIdentity(
  account: SessionUser,
): SessionUser {
  requireVerifiedEmail(account, "/provider-verify-email");
  if (!account.isPhoneVerified) redirect("/provider-verify-phone");
  return account;
}

export async function loadOwnedProviderVerification(
  account: SessionUser,
): Promise<{
  id: string;
  status: string;
  remarks: string | null;
  rejectionReason: string | null;
  resubmissionReason: string | null;
  suspensionReason: string | null;
  editable: boolean;
  requiredDocumentsReady: boolean;
  policy: {
    requiredAll: readonly string[];
    requiredOneOf: readonly (readonly string[])[];
  };
  documentCatalog: Array<{
    code: string;
    name: string;
  }>;
  consent: {
    termsPolicyVersion: string;
    privacyPolicyVersion: string;
    termsAccepted: boolean;
    privacyAccepted: boolean;
  };
  documents: Array<{
    id: string;
    documentType: string;
    status: string;
    displayName: string;
    isRequired: boolean;
    requirement: string;
    fileSize: number | null;
  }>;
  history: Array<{
    id: string;
    eventType: string;
    fromStatus: string | null;
    toStatus: string | null;
    remarks: string | null;
    documentType: string | null;
    auditLogId: string | null;
    createdAt: string;
  }>;
} | null> {
  if (account.role !== "provider" || !account.providerId) return null;
  const snapshot = await adminDb.collection("providerVerifications")
    .where("providerId", "==", account.providerId)
    .limit(2)
    .get();
  const verification = snapshot.docs.find(
    (document) => document.data().ownerId === account.uid,
  );
  if (!verification) return null;
  const data = verification.data();
  const [documents, providerSnapshot, historySnapshot] = await Promise.all([
    verification.ref.collection("documents").get(),
    adminDb.collection("providers").doc(account.providerId).get(),
    verification.ref.collection("history")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get(),
  ]);
  const provider = providerSnapshot.data() ?? {};
  const providerServiceType =
    parseProviderServiceType(provider.providerServiceType) ?? "both";
  const serviceCategories = Array.isArray(provider.serviceCategories)
    ? provider.serviceCategories.filter(
        (value): value is string => typeof value === "string",
      )
    : [];
  const businessRegistrationType =
    provider.businessRegistrationType === "individual" ||
    provider.businessRegistrationType === "registered_business"
      ? provider.businessRegistrationType
      : data.businessRegistrationType === "individual" ||
          data.businessRegistrationType === "registered_business"
        ? data.businessRegistrationType
        : undefined;
  await ensureDocumentCatalog();
  const businessDocuments = await getAdminBusinessDocumentTypes();
  const policy = resolveVerificationDocumentPolicy(businessDocuments, {
    providerServiceType,
    serviceCategories,
    businessRegistrationType,
  });
  const documentCatalog = businessDocuments
    .filter((documentType) => documentType.status === "active")
    .map((documentType) => ({
      code: documentType.code,
      name: documentType.name,
    }));
  const safeText = (value: unknown) => typeof value === "string"
    ? value.slice(0, 2000)
    : null;
  const safeDocuments = documents.docs.map((document) => ({
    id: document.id,
    documentType: typeof document.data().documentType === "string"
      ? document.data().documentType
      : document.id,
    status: typeof document.data().status === "string"
      ? document.data().status
      : "unknown",
    displayName: typeof document.data().displayName === "string"
      ? document.data().displayName.slice(0, 120)
      : document.id,
    isRequired: document.data().isRequired === true,
    requirement: typeof document.data().requirement === "string"
      ? document.data().requirement
      : document.data().isRequired === true ? "required" : "optional",
    fileSize: typeof document.data().fileSize === "number"
      ? document.data().fileSize
      : null,
  }));
  const readyTypes = new Set(safeDocuments.flatMap((document) =>
    ["pending", "verified"].includes(document.status)
      ? [document.documentType]
      : []
  ));
  return {
    id: verification.id,
    status: typeof data.status === "string" ? data.status : "unknown",
    remarks: safeText(data.remarks),
    rejectionReason: safeText(data.rejectionReason),
    resubmissionReason: safeText(data.resubmissionReason),
    suspensionReason: safeText(data.suspensionReason),
    editable: ["draft", "resubmission_required"].includes(String(data.status)),
    requiredDocumentsReady:
      verificationDocumentsSatisfyPolicy(readyTypes, policy),
    policy,
    documentCatalog,
    consent: {
      termsPolicyVersion: safeText(data.termsPolicyVersion) ?? "unversioned",
      privacyPolicyVersion:
        safeText(data.privacyPolicyVersion) ?? "unversioned",
      termsAccepted: data.termsAcceptedAt != null,
      privacyAccepted: data.privacyAcceptedAt != null,
    },
    documents: safeDocuments,
    history: historySnapshot.docs.map((entry) => {
      const history = entry.data();
      const createdAt = history.createdAt &&
        typeof history.createdAt.toDate === "function"
        ? history.createdAt.toDate() as Date
        : null;
      return {
        id: entry.id,
        eventType: safeText(history.eventType) ?? "verification_updated",
        fromStatus: safeText(history.fromStatus),
        toStatus: safeText(history.toStatus),
        remarks: safeText(history.remarks),
        documentType: safeText(history.documentType),
        auditLogId: safeText(history.auditLogId),
        createdAt: createdAt
          ? new Intl.DateTimeFormat("en-PH", {
              dateStyle: "medium",
              timeStyle: "short",
            }).format(createdAt)
          : "Not available",
      };
    }),
  };
}

export async function loadProviderOnboardingDraft(
  account: SessionUser,
): Promise<ProviderOnboardingDraft> {
  if (account.role !== "provider" || account.providerId) {
    throw new AccountAccessError("invalid_provider_link");
  }
  const [userSnapshot, draftSnapshot] = await Promise.all([
    adminDb.collection("users").doc(account.uid).get(),
    adminDb.collection("providerOnboardingDrafts").doc(account.uid).get(),
  ]);
  const user = userSnapshot.data() ?? {};
  const draft = draftSnapshot.data() ?? {};
  const text = (value: unknown, fallback = "") =>
    typeof value === "string" ? value.slice(0, 2000) : fallback;
  const stringList = (value: unknown) =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string")
        .slice(0, 50)
      : [];
  const enumList = <T extends string>(
    value: unknown,
    allowed: readonly T[],
  ): T[] => stringList(value).filter(
    (item): item is T => allowed.includes(item as T),
  );
  const integer = (value: unknown, fallback: number) =>
    typeof value === "number" && Number.isInteger(value)
      ? value
      : fallback;
  const coordinates = draft.locationCoordinates as {
    latitude?: unknown;
    longitude?: unknown;
  } | null | undefined;
  const safeCoordinates = coordinates &&
    typeof coordinates === "object" &&
    typeof coordinates.latitude === "number" &&
    typeof coordinates.longitude === "number"
    ? {
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
      }
    : null;
  return {
    ownerFirstName: text(draft.ownerFirstName, text(user.firstName)),
    ownerLastName: text(draft.ownerLastName, text(user.lastName)),
    ownerPhone: text(draft.ownerPhone, text(user.phoneNumber)),
    ownerEmail: account.email ?? text(user.email),
    businessName: text(draft.businessName),

    businessRegistrationType:
      draft.businessRegistrationType ===
        "individual" ||
      draft.businessRegistrationType ===
        "registered_business"
        ? draft.businessRegistrationType
        : undefined,

    businessEmail: text(
      draft.businessEmail,
      account.email ?? "",
    ),
    businessPhone: text(draft.businessPhone),
    description: text(draft.description),
    providerServiceType: ["catering", "addon", "both"].includes(
      String(draft.providerServiceType),
    )
      ? draft.providerServiceType as "catering" | "addon" | "both"
      : undefined,
    providerCategory: isServiceCategoryCode(draft.providerCategory)
      ? draft.providerCategory
      : "",
    serviceCategories: stringList(
      draft.serviceCategories,
    ).filter(
      (category): category is ServiceCategoryCode =>
        isServiceCategoryCode(category),
    ),
    address: text(draft.address),
    city: text(draft.city, "Ormoc City"),
    province: text(draft.province, "Leyte"),
    locationCoordinates: safeCoordinates,
    serviceAreas: stringList(draft.serviceAreas),
    maxServiceDistanceKm:
      typeof draft.maxServiceDistanceKm === "number" &&
      Number.isFinite(draft.maxServiceDistanceKm)
        ? draft.maxServiceDistanceKm
        : null,
    eventTypesSupported: canonicalEventTypeList(
      draft.eventTypesSupported,
    ),
    minGuestsPerEvent: integer(draft.minGuestsPerEvent, 1),
    maxGuestsPerEvent: integer(draft.maxGuestsPerEvent, 0),
    acceptsMultipleEventsPerDay:
      draft.acceptsMultipleEventsPerDay === true,
    maxEventsPerDay: integer(draft.maxEventsPerDay, 1),
    availableStaffCount: integer(draft.availableStaffCount, 0),
    availableEquipmentCount: integer(draft.availableEquipmentCount, 0),

    operatingDays: enumList(
      draft.operatingDays,
      PROVIDER_OPERATING_DAYS,
    ) as ProviderOperatingDay[],
    bookingLeadTimeDays:
      typeof draft.bookingLeadTimeDays === "number" &&
      Number.isInteger(draft.bookingLeadTimeDays)
        ? draft.bookingLeadTimeDays
        : undefined,
    unavailableDates: stringList(draft.unavailableDates),
    logoUrl: text(draft.logoUrl) || null,
    logoPublicId: text(draft.logoPublicId) || null,
    coverImageUrl: text(draft.coverImageUrl) || null,
    coverPublicId: text(draft.coverPublicId) || null,
    providerAgreementAccepted:
      draft.providerAgreementAccepted === true &&
      draft.providerAgreementAcceptedAt != null,
    providerAgreementVersion: text(
      draft.providerAgreementVersion,
      PROVIDER_AGREEMENT_VERSION,
    ),
    providerAgreementSnapshot: parseProviderAgreementSnapshot(
      draft.providerAgreementSnapshot,
    ),
    completedSteps: Array.isArray(draft.completedSteps)
      ? draft.completedSteps.filter(
          (step): step is number =>
            typeof step === "number" &&
            Number.isInteger(step) &&
            step >= 1 &&
            step <= 6,
        )
      : [],
  };
}

export async function loadProviderOnboardingReview(
  account: SessionUser,
): Promise<ProviderOnboardingDraft> {
  if (
    account.role !== "provider" ||
    !account.providerId
  ) {
    throw new AccountAccessError(
      "invalid_provider_link",
    );
  }

  const [
    userSnapshot,
    providerSnapshot,
    verificationSnapshot,
  ] = await Promise.all([
    adminDb
      .collection("users")
      .doc(account.uid)
      .get(),

    adminDb
      .collection("providers")
      .doc(account.providerId)
      .get(),

    adminDb
      .collection("providerVerifications")
      .where(
        "providerId",
        "==",
        account.providerId,
      )
      .limit(2)
      .get(),
  ]);

  const user =
    userSnapshot.data() ?? {};

  const provider =
    providerSnapshot.data() ?? {};

  if (
    !providerSnapshot.exists ||
    provider.ownerId !== account.uid
  ) {
    throw new AccountAccessError(
      "invalid_provider_link",
    );
  }

  const liveVerificationStatus =
    typeof provider.verificationStatus === "string"
      ? provider.verificationStatus
      : "";

  if (
    ![
      "draft",
      "resubmission_required",
    ].includes(liveVerificationStatus)
  ) {
    throw new AccountAccessError(
      "invalid_provider_link",
    );
  }

  const verification =
    verificationSnapshot.docs.find(
      (document) =>
        document.data().ownerId ===
        account.uid,
    )?.data() ?? {};

  const text = (
    value: unknown,
    fallback = "",
  ) =>
    typeof value === "string"
      ? value.slice(0, 2000)
      : fallback;

  const stringList = (
    value: unknown,
  ): string[] =>
    Array.isArray(value)
      ? value
          .filter(
            (item): item is string =>
              typeof item === "string",
          )
          .slice(0, 50)
      : [];

  const enumList = <T extends string>(
    value: unknown,
    allowed: readonly T[],
  ): T[] =>
    stringList(value).filter(
      (item): item is T =>
        allowed.includes(item as T),
    );

  const integer = (
    value: unknown,
    fallback: number,
  ) =>
    typeof value === "number" &&
    Number.isInteger(value)
      ? value
      : fallback;

  const coordinates =
    provider.locationCoordinates as {
      latitude?: unknown;
      longitude?: unknown;
    } | null | undefined;

  const safeCoordinates =
    coordinates &&
    typeof coordinates === "object" &&
    typeof coordinates.latitude ===
      "number" &&
    typeof coordinates.longitude ===
      "number"
      ? {
          latitude:
            coordinates.latitude,
          longitude:
            coordinates.longitude,
        }
      : null;

  return {
    ownerFirstName: text(
      provider.ownerFirstName,
      text(user.firstName),
    ),

    ownerLastName: text(
      provider.ownerLastName,
      text(user.lastName),
    ),

    ownerPhone: text(
      provider.ownerPhone,
      text(user.phoneNumber),
    ),

    ownerEmail:
      account.email ??
      text(user.email),

    businessName:
      text(provider.businessName),

    businessRegistrationType:
      provider.businessRegistrationType ===
        "individual" ||
      provider.businessRegistrationType ===
        "registered_business"
        ? provider.businessRegistrationType
        : verification.businessRegistrationType ===
              "individual" ||
            verification.businessRegistrationType ===
              "registered_business"
          ? verification.businessRegistrationType
          : undefined,

    businessEmail:
      text(
        provider.businessEmail,
        account.email ?? "",
      ),

    businessPhone:
      text(provider.businessPhone),

    description:
      text(provider.description),

    providerServiceType:
      provider.providerServiceType ===
        "catering" ||
      provider.providerServiceType ===
        "addon" ||
      provider.providerServiceType ===
        "both"
        ? provider.providerServiceType
        : undefined,

    providerCategory:
      isServiceCategoryCode(
        provider.providerCategory,
      )
        ? provider.providerCategory
        : "",

    serviceCategories:
      stringList(
        provider.serviceCategories,
      ).filter(
        (
          category,
        ): category is ServiceCategoryCode =>
          isServiceCategoryCode(
            category,
          ),
      ),

    address:
      text(provider.address),

    city:
      text(
        provider.city,
        "Ormoc City",
      ),

    province:
      text(
        provider.province,
        "Leyte",
      ),

    locationCoordinates:
      safeCoordinates,

    serviceAreas:
      stringList(
        provider.serviceAreas,
      ),

    maxServiceDistanceKm:
      typeof provider.maxServiceDistanceKm ===
          "number" &&
        Number.isFinite(
          provider.maxServiceDistanceKm,
        )
        ? provider.maxServiceDistanceKm
        : null,

    eventTypesSupported:
      canonicalEventTypeList(
        provider.eventTypesSupported,
      ),

    minGuestsPerEvent:
      integer(
        provider.minGuestsPerEvent,
        1,
      ),

    maxGuestsPerEvent:
      integer(
        provider.maxGuestsPerEvent,
        0,
      ),

    acceptsMultipleEventsPerDay:
      provider.acceptsMultipleEventsPerDay ===
      true,

    maxEventsPerDay:
      integer(
        provider.maxEventsPerDay,
        1,
      ),

    availableStaffCount:
      integer(
        provider.availableStaffCount,
        0,
      ),

    availableEquipmentCount:
      integer(
        provider.availableEquipmentCount,
        0,
      ),



    operatingDays:
      enumList(
        provider.operatingDays,
        PROVIDER_OPERATING_DAYS,
      ) as ProviderOperatingDay[],

    bookingLeadTimeDays:
      typeof provider.bookingLeadTimeDays === "number" &&
      Number.isInteger(provider.bookingLeadTimeDays)
        ? provider.bookingLeadTimeDays
        : undefined,

    unavailableDates:
      stringList(
        provider.unavailableDates,
      ),

    logoUrl:
      text(provider.logoUrl) || null,

    logoPublicId:
      text(provider.logoPublicId) || null,

    coverImageUrl:
      text(provider.coverImageUrl) || null,

    coverPublicId:
      text(provider.coverPublicId) ||
      null,

    providerAgreementAccepted:
      verification
        .providerAgreementAcceptedAt !=
      null,

    providerAgreementVersion:
      text(
        verification
          .providerAgreementVersion,
        PROVIDER_AGREEMENT_VERSION,
      ),

    providerAgreementSnapshot:
      parseProviderAgreementSnapshot(
        verification.providerAgreementSnapshot,
      ),

    completedSteps: [
      1,
      2,
      3,
      4,
      5,
      6,
    ],
  };
}

export function safeAccountReturnPath(
  value: unknown,
  account: SessionUser,
): string {
  return safeReturnPathForAccount(value, account);
}

export function destroySession(
  response: NextResponse,
  options: {clearCsrf?: boolean} = {},
): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    ...sessionCookieOptions,
    maxAge: 0,
  });
  if (options.clearCsrf !== false) {
    response.cookies.set(CSRF_COOKIE_NAME, "", {
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
      sameSite: "strict",
      path: "/",
      maxAge: 0,
    });
  }
}

export async function loadTrustedAccountContext(
  uid: string,
  verifiedAuthState?:
    VerifiedFirebaseAuthState,
): Promise<SessionUser> {
  const [
    authUser,
    userSnapshot,
  ] = await Promise.all([
    adminAuth.getUser(uid),

    adminDb
      .collection("users")
      .doc(uid)
      .get(),
  ]);

  const resolvedAuthState = verifiedAuthState ? {
    ...verifiedAuthState,
    disabled: authUser.disabled,
  } : {
    disabled: authUser.disabled,
    email: authUser.email ?? null,
    emailVerified: authUser.emailVerified,
  };

  if (!resolvedAuthState) {
    throw new AccountAccessError(
      "missing_user_profile",
    );
  }

  const userProfile =
    userSnapshot.exists
      ? userSnapshot.data() ?? null
      : null;

  const providerId =
    userProfile?.role === "provider" &&
    typeof userProfile.providerId ===
      "string" &&
    userProfile.providerId.trim().length > 0
      ? userProfile.providerId.trim()
      : null;

  const providerSnapshot = providerId
    ? await adminDb
        .collection("providers")
        .doc(providerId)
        .get()
    : null;

  const providerProfile =
    providerSnapshot?.exists
      ? {
          id: providerSnapshot.id,
          ...providerSnapshot.data(),
        }
      : null;

  const customerSnapshot =
    userProfile?.role === "customer"
      ? await adminDb
          .collection("customers")
          .doc(uid)
          .get()
      : null;

  if (userProfile?.isPhoneVerified === true) {
    try {
      const phoneNumber = await requireServerPhoneIdentityOwnership(
        authUser,
        typeof userProfile.phoneNumber === "string" ?
          userProfile.phoneNumber :
          undefined,
      );
      if (
        userProfile.role === "customer" &&
        customerSnapshot?.data()?.phoneNumber !== phoneNumber
      ) {
        throw new PhoneIdentityError("The customer phone projection is inconsistent.");
      }
      if (
        userProfile.role === "provider" &&
        providerProfile &&
        providerSnapshot?.data()?.ownerPhone !== phoneNumber
      ) {
        throw new PhoneIdentityError("The provider phone projection is inconsistent.");
      }
    } catch (error) {
      if (!(error instanceof PhoneIdentityError) && !isInvalidSessionError(error)) throw error;
      logWebSecurityEvent({
        action: "account_access_denied",
        outcome: "denied",
        actorUid: uid,
        targetId: uid,
        reasonCode: "invalid_phone_identity",
      });
      throw new AccountAccessError("invalid_phone_identity");
    }
  }

  const resolution =
    resolveTrustedAccountContext({
      uid,

      auth: {
        disabled:
          resolvedAuthState.disabled,

        email:
          resolvedAuthState.email,

        emailVerified:
          resolvedAuthState
            .emailVerified,
      },

      userProfile,

      customerProfileExists:
        customerSnapshot?.exists ===
        true,

      providerProfile,
    });

  if (!resolution.ok) {
    logWebSecurityEvent({
      action:
        "account_access_denied",

      outcome: "denied",
      actorUid: uid,
      targetId: uid,
      reasonCode: resolution.reason,
    });

    throw new AccountAccessError(
      resolution.reason,
    );
  }

  const trustedEmail =
    resolvedAuthState.email;

  const trustedEmailVerified =
    resolvedAuthState.emailVerified;

  if (
    userProfile?.email !==
      trustedEmail ||
    userProfile?.isEmailVerified !==
      trustedEmailVerified
  ) {
    await synchronizeTrustedAuthFields({
      uid,
      role: resolution.account.role,
      email: trustedEmail,

      emailVerified:
        trustedEmailVerified,
    });
  }

  return {
    ...resolution.account,
    email: trustedEmail,

    emailVerified:
      trustedEmailVerified,
  };
}

export function homeForAccount(account: SessionUser): string {
  return accountHomePath(account.role);
}

function canonicalEventTypeList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const results: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const candidate = item.trim();
    if (/^[a-z][a-z0-9_]{1,63}$/u.test(candidate) && !results.includes(candidate)) {
      results.push(candidate);
    }
    if (results.length >= 50) break;
  }
  return results;
}

async function synchronizeTrustedAuthFields(input: {
  uid: string;
  role: UserRole;
  email: string | null;
  emailVerified: boolean;
}): Promise<void> {
  const userReference = adminDb.collection("users").doc(input.uid);
  const customerReference = adminDb.collection("customers").doc(input.uid);
  await adminDb.runTransaction(async (transaction) => {
    const userSnapshot = await transaction.get(userReference);
    if (!userSnapshot.exists || userSnapshot.data()?.role !== input.role) {
      throw new AccountAccessError("missing_user_profile");
    }
    const customerSnapshot = input.role === "customer"
      ? await transaction.get(customerReference)
      : null;
    const emailChanged = userSnapshot.data()?.email !== input.email;
    const timestamp = FieldValue.serverTimestamp();
    transaction.update(userReference, {
      email: input.email,
      isEmailVerified: input.emailVerified,
      updatedAt: timestamp,
    });
    if (customerSnapshot?.exists) {
      transaction.update(customerReference, {
        email: input.email,
        updatedAt: timestamp,
      });
    }
    if (emailChanged) {
      transaction.create(adminDb.collection("adminLogs").doc(), {
        actorId: input.uid,
        actorRole: input.role,
        action: "account_email_synchronized",
        targetCollection: "users",
        targetId: input.uid,
        source: "web_session",
        createdAt: timestamp,
      });
      transaction.create(adminDb.collection("notifications").doc(), {
        userId: input.uid,
        title: "Email address updated",
        message: "Your verified account email was updated.",
        type: "account",
        relatedId: input.uid,
        relatedCollection: "users",
        isRead: false,
        readAt: null,
        createdAt: timestamp,
      });
    }
  });
}
