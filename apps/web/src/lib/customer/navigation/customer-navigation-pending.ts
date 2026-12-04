type Listener = () => void;

let pending = false;
const listeners = new Set<Listener>();

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

/** Mark an imperative customer navigation (router.push/replace) as in flight. */
export function markCustomerNavigationPending() {
  if (pending) return;
  pending = true;
  notify();
}

/** Clear pending when the destination route has settled. */
export function clearCustomerNavigationPending() {
  if (!pending) return;
  pending = false;
  notify();
}

export function getCustomerNavigationPending() {
  return pending;
}

export function subscribeCustomerNavigationPending(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
