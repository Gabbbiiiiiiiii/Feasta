const PHONE_PROMPT_DISMISSED_KEY = "feasta:customer-phone-prompt:dismissed";

const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeCustomerPhonePrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isCustomerPhonePromptDismissed(accountKey: string): boolean {
  const normalized = accountKey.trim();
  if (!normalized || typeof window === "undefined") {
    return false;
  }

  try {
    return window.sessionStorage.getItem(PHONE_PROMPT_DISMISSED_KEY) === normalized;
  } catch {
    return false;
  }
}

export function dismissCustomerPhonePrompt(accountKey: string): void {
  const normalized = accountKey.trim();
  if (!normalized || typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.setItem(PHONE_PROMPT_DISMISSED_KEY, normalized);
  } catch {
    // Ignore restricted browser storage environments.
  }

  notifyListeners();
}

export function resetCustomerPhonePromptDismissal(): void {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.removeItem(PHONE_PROMPT_DISMISSED_KEY);
  } catch {
    // Ignore restricted browser storage environments.
  }

  notifyListeners();
}
