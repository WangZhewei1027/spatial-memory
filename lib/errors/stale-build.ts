// A page opened before a release asks for script files that no longer exist.

const RELOAD_KEY = "stale-build-reload";
const RETRY_AFTER_MS = 60_000;

export function isStaleBuildError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === "ChunkLoadError"
    || /Loading (CSS )?chunk .+ failed|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(error.message);
}

/** Reload once to pick up the new release. False when the reload did not help or cannot be remembered. */
export function reloadForNewBuild(error: unknown, now = Date.now()): boolean {
  if (!isStaleBuildError(error)) return false;
  try {
    if (now - Number(sessionStorage.getItem(RELOAD_KEY) ?? 0) < RETRY_AFTER_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
}
