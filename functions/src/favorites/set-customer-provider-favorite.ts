import {
  HttpsError,
  onCall,
  type CallableRequest,
} from "firebase-functions/v2/https";

import {requireAuth} from "../shared/auth.js";
import {requireRole} from "../shared/authorization.js";
import {
  isApprovedProviderForOperations,
  isProviderOwnerAccountActive,
  parseProviderServiceType,
  USER_ROLES,
} from "../shared/constants.js";
import {db} from "../shared/firestore.js";
import {appCheckCallableOptions} from "../shared/function-options.js";
import {enforceCallableRateLimit} from "../shared/rate-limit.js";
import {serverTimestamp} from "../shared/timestamps.js";
import {
  requireBoolean,
  requireObject,
  requireString,
} from "../shared/validation.js";

const PUBLIC_PROVIDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;
const ALLOWED_FIELDS = new Set(["providerId", "favorite"]);

export interface SetCustomerProviderFavoriteResult {
  favorited: boolean;
  favoriteCount: number;
}

export function favoriteDocumentId(
  customerId: string,
  providerId: string,
): string {
  const normalizedCustomerId = safeDocumentId(customerId);
  if (!normalizedCustomerId || !PUBLIC_PROVIDER_ID_PATTERN.test(providerId)) {
    throw new HttpsError(
      "invalid-argument",
      "A valid favorite relationship is required.",
    );
  }
  return `${normalizedCustomerId}_${providerId}`;
}

export function isPubliclyFavoritableProvider(
  providerId: string,
  provider: Readonly<Record<string, unknown>>,
  owner: Readonly<Record<string, unknown>>,
): boolean {
  if (!PUBLIC_PROVIDER_ID_PATTERN.test(providerId)) {
    return false;
  }
  const businessName =
    typeof provider.businessName === "string" ? provider.businessName.trim() : "";
  return provider.publiclyVisible === true &&
    isApprovedProviderForOperations(provider) &&
    businessName.length > 0 &&
    businessName.length <= 160 &&
    parseProviderServiceType(provider.providerServiceType) !== null &&
    isProviderOwnerAccountActive(providerId, owner);
}

export async function handleSetCustomerProviderFavorite(
  request: CallableRequest<unknown>,
): Promise<SetCustomerProviderFavoriteResult> {
  const user = requireAuth(request);
  await enforceCallableRateLimit(request, {
    scope: "setCustomerProviderFavorite",
    limit: 60,
    windowSeconds: 60,
  });
  await requireRole(user.uid, [USER_ROLES.customer]);

  const input = requireObject(request.data);
  for (const field of Object.keys(input)) {
    if (!ALLOWED_FIELDS.has(field)) {
      throw new HttpsError(
        "invalid-argument",
        `Unexpected field "${field}".`,
      );
    }
  }

  const providerId = requireString(input.providerId, "providerId", {
    minLength: 1,
    maxLength: 128,
  });
  if (!PUBLIC_PROVIDER_ID_PATTERN.test(providerId)) {
    throw new HttpsError(
      "invalid-argument",
      "A valid provider favorite is required.",
    );
  }
  const favorite = requireBoolean(input.favorite, "favorite");

  const providerReference = db.collection("providers").doc(providerId);
  const favoriteReference = db
    .collection("favorites")
    .doc(favoriteDocumentId(user.uid, providerId));

  return db.runTransaction(async (transaction) => {
    const [providerSnapshot, favoriteSnapshot] = await Promise.all([
      transaction.get(providerReference),
      transaction.get(favoriteReference),
    ]);
    const providerData = providerSnapshot.exists
      ? (providerSnapshot.data() ?? null)
      : null;
    const ownerId = safeDocumentId(providerData?.ownerId);
    const ownerSnapshot = ownerId
      ? await transaction.get(db.collection("users").doc(ownerId))
      : null;

    if (favorite) {
      const isPublic = Boolean(
        providerSnapshot.exists &&
        providerData &&
        ownerSnapshot?.exists &&
        isPubliclyFavoritableProvider(
          providerId,
          providerData,
          ownerSnapshot.data() ?? {},
        ),
      );
      if (!isPublic || !providerData) {
        throw new HttpsError(
          "failed-precondition",
          "This provider is not available for public discovery.",
        );
      }

      if (favoriteSnapshot.exists) {
        const existing = favoriteSnapshot.data();
        if (
          existing?.customerId !== user.uid ||
          existing?.providerId !== providerId
        ) {
          throw new HttpsError(
            "failed-precondition",
            "The favorite relationship is invalid.",
          );
        }
        return {
          favorited: true,
          favoriteCount: safeFavoriteCount(providerData.favoriteCount),
        };
      }

      const nextCount = safeFavoriteCount(providerData.favoriteCount) + 1;
      transaction.create(favoriteReference, {
        customerId: user.uid,
        providerId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      transaction.update(providerReference, {
        favoriteCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      return {
        favorited: true,
        favoriteCount: nextCount,
      };
    }

    if (!favoriteSnapshot.exists) {
      return {
        favorited: false,
        favoriteCount: safeFavoriteCount(providerData?.favoriteCount),
      };
    }

    const existing = favoriteSnapshot.data();
    if (
      existing?.customerId !== user.uid ||
      existing?.providerId !== providerId
    ) {
      throw new HttpsError(
        "failed-precondition",
        "The favorite relationship is invalid.",
      );
    }

    transaction.delete(favoriteReference);
    let nextCount = safeFavoriteCount(providerData?.favoriteCount);
    if (providerSnapshot.exists && providerData) {
      nextCount = Math.max(0, nextCount - 1);
      transaction.update(providerReference, {
        favoriteCount: nextCount,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      favorited: false,
      favoriteCount: nextCount,
    };
  });
}

export const setCustomerProviderFavorite = onCall(
  appCheckCallableOptions,
  handleSetCustomerProviderFavorite,
);

function safeDocumentId(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim();
  return normalized.length > 0 &&
    normalized.length <= 128 &&
    !normalized.includes("/")
    ? normalized
    : null;
}

function safeFavoriteCount(value: unknown): number {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0
    ? value
    : 0;
}
