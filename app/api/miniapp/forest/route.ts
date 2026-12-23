import { forestCommand } from "@/lib/activities/forest.server";
import { activityFailure } from "@/lib/activities/http.server";
import { allowRequest } from "@/lib/miniapp/rate-limit";
import { clientIp, json, MiniappError } from "@/lib/miniapp/request";
import { requireRecord } from "@/lib/content-model/input";

// Allow a 500-character message even when JSON escapes every character.
async function readCommand(request: Request) {
  const limit = 8192;
  const reader = request.body?.getReader();
  if (!reader) throw new MiniappError("请求不能为空");
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new MiniappError("请求过大", 413);
    }
    chunks.push(value);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new MiniappError("请求需要有效的 JSON"); }
  return requireRecord(body, "forest");
}

export async function POST(request: Request) {
  try {
    const ip = clientIp(request);
    // Phones at one event often share a single public address.
    if (!allowRequest("forest:ip:" + ip, 600, 60000)) return json({ error: "请求频繁，请稍后再试" }, 429);
    const body = await readCommand(request);
    if (body.action !== "view" && !allowRequest("forest:write:" + ip, 90, 60000)) return json({ error: "提交频繁，请稍后再试" }, 429);
    return json({ data: await forestCommand(body) });
  } catch (error) { return activityFailure(error, request); }
}
