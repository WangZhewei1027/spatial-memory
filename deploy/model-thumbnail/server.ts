import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { ContentError } from "@/lib/content-model/errors";
import { generateModelThumbnail } from "@/lib/upload/model-thumbnail.server";

const MAX_INPUT_BYTES = 5 * 1024 * 1024;

async function readBody(request: IncomingMessage): Promise<Buffer | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_INPUT_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** Model bytes in, PNG out. It holds no database or storage credentials. */
export function createThumbnailServer(token: string, render = generateModelThumbnail) {
  if (token.length < 32) throw new Error("MODEL_THUMBNAIL_TOKEN must have at least 32 characters");
  const expected = Buffer.from(`Bearer ${token}`);
  const authorized = (request: IncomingMessage) => {
    const received = Buffer.from(request.headers.authorization ?? "");
    return received.length === expected.length && timingSafeEqual(received, expected);
  };
  const reply = (response: ServerResponse, status: number, body: Buffer | string = "") =>
    response.writeHead(status, {
      "Content-Type": status === 200 && body ? "image/png" : "text/plain", "Cache-Control": "no-store",
      // The rest of a refused upload is not read.
      ...(status >= 400 ? { Connection: "close" } : {}),
    }).end(body);

  return createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") return reply(response, 200);
    if (request.method !== "POST" || request.url !== "/render") return reply(response, 404);
    if (!authorized(request)) return reply(response, 401);
    try {
      const model = await readBody(request);
      if (!model) return reply(response, 413);
      reply(response, 200, await render(model));
    } catch (error) {
      // The caller tells a model that cannot be drawn (422) from a renderer that is unavailable.
      const status = !(error instanceof ContentError) ? 500 : error.status >= 429 ? error.status : 422;
      // Without a log service the caller is the only one who can record the reason.
      const reason = error instanceof Error ? error.cause ?? error : error;
      reply(response, status, String(reason).slice(0, 300));
    }
  });
}
