// Error reports go to the Web platform's public /api/errors (table error_log, scope=client).
// Reporting is best effort: it never throws, never retries, and its own failure is not reported.
const ERROR_PATH = "/api/errors";
const MAX_MESSAGE = 1000;
const MAX_STACK = 4000;
/** One message is reported once per window: several `catch` blocks report the same network failure. */
const DEDUPE_WINDOW_MS = 60_000;
/** A limit per launch, so a bad network or a loop of errors cannot fill the log table. */
const MAX_REPORTS_PER_LAUNCH = 50;

type Context = Record<string, unknown>;

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  const value = error as { message?: unknown; errMsg?: unknown } | null | undefined;
  // The platform's own text comes first: one failure caught in several places
  // must keep one message, and visitors may have been shown a friendlier one.
  if (value && typeof value.errMsg === "string" && value.errMsg) return value.errMsg;
  if (value && typeof value.message === "string" && value.message) return value.message;
  try {
    return JSON.stringify(error) ?? String(error);
  } catch (_) {
    return String(error);
  }
}

/** Text for the page: our own messages are Chinese, anything else is a platform or code error. */
export function visitorMessage(error: unknown, fallback: string): string {
  const message = typeof error === "string" ? error : (error as { message?: unknown } | null | undefined)?.message;
  return typeof message === "string" && /[\u4e00-\u9fff]/.test(message) ? message : fallback;
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

export interface ErrorReportHost {
  /** Names the player in the log: reports are stored as `<client>:<source>`. */
  client: string;
  /** Origin of the Web platform, or null when reports cannot be sent from here. */
  baseUrl(): string | null;
  /** Sends one report. It must not throw and must ignore a failure. */
  post(url: string, body: Record<string, unknown>): void;
  /** Version and device, added to every report. `version` or `envVersion` names the release. */
  environment(): Context;
  /** The page the visitor is on, starting with a slash. */
  route(): string;
  /** The platform's own log, if it has one. */
  log?(text: string, context: Context): void;
}

/**
 * Returns `reportError(source, error, context)`. `source` says where it happened
 * (such as "app.onError" or "scene.soundtrack"); `context` holds the few fields
 * needed to investigate, never pictures, request bodies or personal data.
 */
export function createErrorReporter(host: ErrorReportHost) {
  const recent = new Map<string, number>();
  let sentCount = 0;
  return function reportError(source: string, error: unknown, context: Context = {}): void {
    try {
      const message = truncate(errorMessage(error) || "未知错误", MAX_MESSAGE);
      const rawStack = (error as { stack?: unknown } | null | undefined)?.stack;
      const stack = typeof rawStack === "string" ? truncate(rawStack, MAX_STACK) : undefined;
      try { host.log?.(`[${source}] ${message}`, context); } catch (_) {}

      const now = Date.now();
      if ((recent.get(message) ?? -Infinity) > now - DEDUPE_WINDOW_MS) return;
      recent.set(message, now);
      if (recent.size > 100) {
        for (const [key, at] of recent) if (at <= now - DEDUPE_WINDOW_MS) recent.delete(key);
      }
      if (sentCount >= MAX_REPORTS_PER_LAUNCH) return;
      const base = host.baseUrl();
      if (!base) return;
      sentCount++;

      const env = host.environment();
      host.post(`${base}${ERROR_PATH}`, {
        method: `${host.client}:${source}`,
        path: host.route(),
        status: 0,
        message,
        release: `${host.client}@${env.version || env.envVersion || "unknown"}`,
        context: { ...context, ...(stack ? { stack } : {}), ...env },
      });
    } catch (_) {
      // A report must never affect the caller.
    }
  };
}

export type ReportError = ReturnType<typeof createErrorReporter>;
