import { NextResponse } from "next/server";
import { allowRequest } from "@/lib/miniapp/rate-limit";
import { clientIp } from "@/lib/miniapp/request";
import { db } from "@/lib/db";
import { getSessionUser } from "@/lib/auth/server";
import { APP_RELEASE } from "@/lib/errors/describe";
import { parseClientErrorReport } from "@/lib/errors/ingest";
import { symbolicateClientStack } from "@/lib/errors/source-maps.server";

/**
 * Client error sink. Captures uncaught errors / rejections / fetch failures
 * from the browser (including on logged-out pages), whitelists + truncates
 * fields, and writes scope='client' rows to error_log. Logs `user_id` when a
 * session exists, null otherwise. Always returns 200-ish so the reporter never
 * cascades into another error.
 *
 * Minified stacks from this build are mapped back to source positions into
 * `context.stack_original`; stacks from an older release stay as reported.
 *
 * Public pages report too, so there is no sign-in check; the size cap and the
 * per-address and total limits keep it from filling the table.
 */
const MAX_BODY_BYTES = 64_000;
const MINUTE = 60_000;
export async function POST(request: Request) {
  try {
    if (!allowRequest(`errors:${clientIp(request)}`, 30, MINUTE) || !allowRequest("errors:all", 300, MINUTE)) return NextResponse.json({ ok: false }, { status: 429 });
    if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 });
    const user = await getSessionUser();
    let body: unknown = {};
    try { body = JSON.parse(text); } catch { /* An unreadable report still counts as one. */ }
    const record = parseClientErrorReport(body, APP_RELEASE);

    const { stack } = record.context;
    if (typeof stack === "string" && record.context.release === APP_RELEASE) {
      const original = await symbolicateClientStack(stack).catch(() => null);
      if (original) record.context.stack_original = original;
    }

    await db
      .insertInto("error_log")
      .values({
        user_id: user?.id ?? null,
        scope: "client",
        method: record.method,
        path: record.path,
        status: record.status,
        message: record.message,
        context: JSON.stringify(record.context),
      })
      .execute();

    return NextResponse.json({ ok: true });
  } catch {
    // never let the error sink itself error out loudly
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
