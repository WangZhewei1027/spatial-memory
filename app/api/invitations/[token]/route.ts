import { failure, handleActorRoute, ok } from "@/lib/content-model/http.server";
import { acceptInvitation, previewInvitation } from "@/lib/teams.server";

type Context = { params: Promise<{ token: string }> };
/** The token grants access, so it stays out of the error log. */
const PATH = "/api/invitations/[token]";

/** Public: the invitation page shows it before signing in. */
export async function GET(request: Request, { params }: Context) {
  const { token } = await params;
  try {
    return ok(await previewInvitation(token));
  } catch (error) {
    return failure(error, { method: request.method, path: PATH });
  }
}

export async function POST(request: Request, { params }: Context) {
  const { token } = await params;
  return handleActorRoute(request, PATH, (actor) => acceptInvitation(actor, token));
}
