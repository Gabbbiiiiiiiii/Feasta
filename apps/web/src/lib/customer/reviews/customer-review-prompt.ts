export type PendingCustomerReviewPrompt = {
  providerRequestId: string;
  bookingId: string;
  bookingCode: string;
  providerName: string;
  serviceName: string;
  eventType: string;
  eventDate: string | null;
  completedAt: string | null;
};

const STORAGE_KEY_PREFIX = "feasta:customer-review-prompt:handled:";
const MAX_STORED_IDS = 100;

const listeners = new Set<() => void>();
const memoryHandledByAccount = new Map<string, Set<string>>();
const memoryQueuedByAccount = new Map<string, PendingCustomerReviewPrompt[]>();
const snapshotVersionByAccount = new Map<string, number>();

function notifyListeners(accountKey?: string): void {
  if (accountKey) {
    const normalized = accountKey.trim();
    if (normalized) {
      snapshotVersionByAccount.set(
        normalized,
        (snapshotVersionByAccount.get(normalized) ?? 0) + 1,
      );
    }
  }
  listeners.forEach((listener) => listener());
}

export function subscribeCustomerReviewPrompt(
  listener: () => void,
): () => void {
  listeners.add(listener);

  const onStorage = (event: StorageEvent) => {
    if (event.key && event.key.startsWith(STORAGE_KEY_PREFIX)) {
      const accountKey = event.key.slice(STORAGE_KEY_PREFIX.length);
      notifyListeners(accountKey);
    }
  };

  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }

  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function getCustomerReviewPromptVersion(accountKey: string): number {
  if (typeof window === "undefined") {
    return -1;
  }
  const normalized = accountKey.trim();
  if (!normalized) return 0;
  return snapshotVersionByAccount.get(normalized) ?? 0;
}

export function getHandledCustomerReviewRequestIds(
  accountKey: string,
): ReadonlySet<string> {
  const normalized = accountKey.trim();
  if (!normalized || typeof window === "undefined") {
    return new Set<string>();
  }

  const combined = new Set<string>(memoryHandledByAccount.get(normalized));
  try {
    const raw = window.localStorage.getItem(
      `${STORAGE_KEY_PREFIX}${normalized}`,
    );
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string" && item.trim()) {
            combined.add(item.trim());
          }
        }
      }
    }
  } catch {
    // Ignore restricted browser storage environments.
  }

  return combined;
}

export function markCustomerReviewPromptsHandled(
  accountKey: string,
  providerRequestIds: readonly string[],
): void {
  const normalized = accountKey.trim();
  if (!normalized || typeof window === "undefined") {
    return;
  }

  const additions = providerRequestIds
    .map((id) => id.trim())
    .filter((id) => id.length > 0);
  if (additions.length === 0) return;

  const existing = memoryHandledByAccount.get(normalized) ?? new Set<string>();
  additions.forEach((id) => existing.add(id));
  memoryHandledByAccount.set(normalized, existing);

  const queued = memoryQueuedByAccount.get(normalized);
  if (queued && queued.length > 0) {
    const additionSet = new Set(additions);
    memoryQueuedByAccount.set(
      normalized,
      queued.filter((prompt) => !additionSet.has(prompt.providerRequestId)),
    );
  }

  try {
    const storageKey = `${STORAGE_KEY_PREFIX}${normalized}`;
    const raw = window.localStorage.getItem(storageKey);
    const ordered: string[] = [];
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string" && item.trim()) {
            ordered.push(item.trim());
          }
        }
      }
    }
    for (const id of additions) {
      const index = ordered.indexOf(id);
      if (index !== -1) ordered.splice(index, 1);
      ordered.push(id);
    }
    const bounded = ordered.length > MAX_STORED_IDS
      ? ordered.slice(ordered.length - MAX_STORED_IDS)
      : ordered;
    window.localStorage.setItem(storageKey, JSON.stringify(bounded));
  } catch {
    // Ignore restricted browser storage environments.
  }

  notifyListeners(normalized);
}

export function getQueuedCustomerReviewPrompts(
  accountKey: string,
): readonly PendingCustomerReviewPrompt[] {
  const normalized = accountKey.trim();
  if (!normalized || typeof window === "undefined") {
    return [];
  }
  return memoryQueuedByAccount.get(normalized) ?? [];
}

export function enqueueCustomerReviewPrompts(
  accountKey: string,
  prompts: readonly PendingCustomerReviewPrompt[],
): void {
  const normalized = accountKey.trim();
  if (!normalized || typeof window === "undefined" || prompts.length === 0) {
    return;
  }

  const handled = getHandledCustomerReviewRequestIds(normalized);
  const existing = memoryQueuedByAccount.get(normalized) ?? [];
  const byId = new Map<string, PendingCustomerReviewPrompt>();
  for (const item of existing) {
    if (!handled.has(item.providerRequestId)) {
      byId.set(item.providerRequestId, item);
    }
  }
  let added = false;
  for (const prompt of prompts) {
    if (
      prompt.providerRequestId &&
      !handled.has(prompt.providerRequestId) &&
      !byId.has(prompt.providerRequestId)
    ) {
      byId.set(prompt.providerRequestId, prompt);
      added = true;
    }
  }
  if (!added) return;

  memoryQueuedByAccount.set(normalized, [...byId.values()]);
  notifyListeners(normalized);
}

export function resetCustomerReviewPromptStoreForTesting(): void {
  memoryHandledByAccount.clear();
  memoryQueuedByAccount.clear();
  snapshotVersionByAccount.clear();
  if (typeof window !== "undefined") {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(STORAGE_KEY_PREFIX)) {
          toRemove.push(key);
        }
      }
      toRemove.forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Ignore restricted browser storage environments.
    }
  }
  notifyListeners();
}
