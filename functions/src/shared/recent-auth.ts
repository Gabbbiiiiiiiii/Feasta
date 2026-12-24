import {HttpsError} from "firebase-functions/v2/https";

const recentAuthenticationSeconds = 5 * 60;
const maxFutureClockSkewSeconds = 60;

export function requireRecentAuthentication(
  authTime: unknown,
  nowSeconds = Math.floor(Date.now() / 1000),
): void {
  if (typeof authTime !== "number" || !Number.isFinite(authTime)) {
    throw new HttpsError(
      "unauthenticated",
      "Recent authentication is required.",
    );
  }
  const age = nowSeconds - authTime;
  if (age < -maxFutureClockSkewSeconds || age > recentAuthenticationSeconds) {
    throw new HttpsError(
      "unauthenticated",
      "Recent authentication is required.",
    );
  }
}
