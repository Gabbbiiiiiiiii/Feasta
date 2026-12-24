import {createHash} from "node:crypto";

export const PUSH_DEVICE_PLATFORMS = [
  "android",
  "ios",
  "web",
] as const;

export type PushDevicePlatform =
  (typeof PUSH_DEVICE_PLATFORMS)[number];

export const MAX_PUSH_DEVICES_PER_USER = 10;

const PUSH_TOKEN_PATTERN = /^\S{20,4096}$/u;

const PERMANENT_INVALID_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

export function pushDeviceDocumentId(token: string): string {
  return createHash("sha256")
    .update(token.trim())
    .digest("hex");
}

export function parsePushDeviceToken(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim();
  if (!PUSH_TOKEN_PATTERN.test(normalized)) {
    return null;
  }
  return normalized;
}

export function parsePushDevicePlatform(
  value: unknown,
): PushDevicePlatform | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return PUSH_DEVICE_PLATFORMS.includes(
    normalized as PushDevicePlatform,
  ) ?
    (normalized as PushDevicePlatform) :
    null;
}

export type RecipientPushEligibility =
  | {eligible: true}
  | {
    eligible: false;
    reason: "user_missing" | "user_inactive" | "opted_out";
  };

export function evaluateRecipientPushEligibility(
  user: Readonly<Record<string, unknown>> | null | undefined,
): RecipientPushEligibility {
  if (!user) {
    return {eligible: false, reason: "user_missing"};
  }

  const active =
    user.accountStatus === "active" &&
    user.isActive !== false &&
    user.isBlocked !== true;

  if (!active) {
    return {eligible: false, reason: "user_inactive"};
  }

  if (user.pushNotificationsEnabled === false) {
    return {eligible: false, reason: "opted_out"};
  }

  return {eligible: true};
}

export interface PersonalPushPayload {
  title: string;
  body: string;
  data: Record<string, string>;
}

export function buildPersonalPushPayload(
  notificationId: string,
  notification: Readonly<Record<string, unknown>>,
): PersonalPushPayload | null {
  const userId = asTrimmedString(notification.userId);
  if (!userId) {
    return null;
  }

  const title = clampText(
    asTrimmedString(notification.title) || "FEASTA update",
    160,
  );
  const body = clampText(
    asTrimmedString(notification.message),
    400,
  );

  const data: Record<string, string> = {
    notificationId: clampText(notificationId.trim(), 200),
    type: clampText(
      asTrimmedString(notification.type) || "system",
      80,
    ),
  };

  const relatedCollection = asTrimmedString(notification.relatedCollection);
  if (relatedCollection) {
    data.relatedCollection = clampText(relatedCollection, 120);
  }

  const relatedId = asTrimmedString(notification.relatedId);
  if (relatedId) {
    data.relatedId = clampText(relatedId, 200);
  }

  return {title, body, data};
}

export function isPermanentInvalidPushTokenError(code: unknown): boolean {
  return typeof code === "string" &&
    PERMANENT_INVALID_TOKEN_CODES.has(code);
}

export function selectOverflowDeviceIds(
  devices: ReadonlyArray<{id: string; updatedAtMillis: number}>,
  keepId: string,
  maxDevices: number = MAX_PUSH_DEVICES_PER_USER,
): string[] {
  const others = devices
    .filter((device) => device.id !== keepId)
    .sort((left, right) => right.updatedAtMillis - left.updatedAtMillis);

  const allowedOthers = Math.max(0, maxDevices - 1);
  if (others.length <= allowedOthers) {
    return [];
  }

  return others.slice(allowedOthers).map((device) => device.id);
}

export function resolvePushDeliveryUpdate(input: {
  attemptedCount: number;
  successCount: number;
}): {
  deliveryStatus: "sent" | "failed";
  pushDeliveryOutcome: "sent" | "partial" | "failed";
} {
  if (input.successCount > 0) {
    return {
      deliveryStatus: "sent",
      pushDeliveryOutcome:
        input.successCount >= input.attemptedCount ? "sent" : "partial",
    };
  }

  return {
    deliveryStatus: "failed",
    pushDeliveryOutcome: "failed",
  };
}

function asTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function clampText(value: string, maxLength: number): string {
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}
