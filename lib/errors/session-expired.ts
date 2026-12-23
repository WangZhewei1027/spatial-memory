const SESSION_EXPIRED = "session-expired";

/** Request helpers announce a 401; SessionExpiredNotice explains it once. */
export function announceSessionExpired() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_EXPIRED));
}

export function onSessionExpired(listener: () => void) {
  window.addEventListener(SESSION_EXPIRED, listener);
  return () => window.removeEventListener(SESSION_EXPIRED, listener);
}
