import { publicActivities } from "@/lib/activities/runtime.server";
import { activityFailure } from "@/lib/activities/http.server";
import { json, optionalUuid } from "@/lib/miniapp/request";
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    // A client names the kinds it can read with query flags set to 1; the kinds decide which flags matter.
    const flags = [...params].filter(([, value]) => value === "1").map(([name]) => name);
    return json(await publicActivities({ workspaceId: optionalUuid(params.get("workspace_id"), "workspace_id"), organizationId: optionalUuid(params.get("organization_id"), "organization_id") }, flags));
  } catch (error) { return activityFailure(error, request); }
}
