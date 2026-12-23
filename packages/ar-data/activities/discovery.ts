/**
 * The one place that asks the server for the activity list.
 *
 * Pages and the AR view each refresh on their own schedule, so two answers
 * can arrive out of order. Every request takes a sequence number; an answer is
 * applied only if no newer one has been applied.
 */
import type { ApiResponse } from "../platform";
import type { ActivityKindRules } from "./kinds";
import { UUID, activityObject, validActivityLocation, type ActivityLocation, type ActivityPlacement, type ActivityPoint } from "./state";

/**
 * Tells the server that this version leaves out kinds it does not know.
 * A kind added later is sent only to clients that say so; older versions fail on an unknown type.
 */
const SKIPS_UNKNOWN_TYPES = "skips_unknown_types=1";

export interface ActivityDiscoveryHost {
  /** The kinds this player can show. */
  activityDefinition(type: unknown): ActivityKindRules | undefined;
  activityDefinitions(): ActivityKindRules[];
  fetchActivities(workspaceId: string | undefined, organizationId: string, flags: readonly string[]): Promise<ApiResponse<unknown>>;
  reportError(source: string, error: unknown, context?: Record<string, unknown>): void;
}

export function createActivityDiscovery({ activityDefinition, activityDefinitions, fetchActivities, reportError }: ActivityDiscoveryHost) {
  let discoverySequence = 0;
  let appliedDiscoverySequence = 0;

  function nextActivityDiscoverySequence(): number {
    return ++discoverySequence;
  }

  function isCurrentActivityDiscovery(sequence: number): boolean {
    return Number.isInteger(sequence) && sequence > 0 && sequence >= appliedDiscoverySequence;
  }

  /** A newer discovery response invalidates both older menus and their pending record streams. */
  function acceptActivityDiscovery(sequence: number): boolean {
    if (!isCurrentActivityDiscovery(sequence)) return false;
    appliedDiscoverySequence = sequence;
    return true;
  }

  /**
   * Reject malformed responses instead of accidentally turning a scoped activity into a map-wide one.
   * A kind this version does not know is left out and reported: the rest of the list still works.
   */
  function parseActivityPlacements(value: unknown, showWorkspace = false): ActivityPlacement[] {
    if (!Array.isArray(value)) throw new Error("活动列表格式错误");
    const placements: ActivityPlacement[] = [];
    const unknown = new Set<string>();
    for (const entry of value) {
      const item = activityObject(entry);
      if (!item || typeof item.id !== "string" || !UUID.test(item.id) || typeof item.activity_id !== "string" || !UUID.test(item.activity_id) ||
        typeof item.workspace_id !== "string" || !UUID.test(item.workspace_id) || typeof item.workspace_name !== "string" ||
        typeof item.type !== "string" || typeof item.name !== "string" || !Array.isArray(item.points)) throw new Error("活动格式错误");
      const definition = activityDefinition(item.type);
      if (!definition) { unknown.add(item.type.slice(0, 40)); continue; }
      const settings = activityObject(item.config);
      if (!settings || (item.location !== null && !validActivityLocation(item.location)) ||
        (item.radius_meters !== null && (typeof item.radius_meters !== "number" || !Number.isFinite(item.radius_meters) || item.radius_meters <= 0)) ||
        (item.radius_meters !== null && item.location === null)) throw new Error("活动范围格式错误");
      const config = definition.parseConfig(settings);
      const points = item.points.map((entry: unknown): ActivityPoint => {
        const raw = activityObject(entry);
        if (!raw || typeof raw.id !== "string" || !UUID.test(raw.id) || typeof raw.point_id !== "string" || !UUID.test(raw.point_id) ||
          typeof raw.name !== "string" || !((raw.latitude === null && raw.longitude === null) || validActivityLocation(raw))) throw new Error("活动点位格式错误");
        const text = (key: string) => typeof raw[key] === "string" ? raw[key] as string : null;
        const point: ActivityPoint = { id: raw.id, point_id: raw.point_id, name: raw.name, description: text("description"), image_url: text("image_url"),
          reward_url: text("reward_url"), latitude: raw.latitude as number | null, longitude: raw.longitude as number | null };
        return definition.parsePoint ? definition.parsePoint(raw, point) : point;
      });
      placements.push({ id: item.id, activity_id: item.activity_id, workspace_id: item.workspace_id, workspace_name: item.workspace_name,
        type: item.type, name: item.name, display_name: showWorkspace ? `${item.name} · ${item.workspace_name}` : item.name, config,
        location: item.location as ActivityLocation | null, radius_meters: item.radius_meters as number | null, points });
    }
    if (unknown.size) reportError("activities.unknownType", new Error(`未知的活动类型：${[...unknown].join("、")}`));
    return placements;
  }

  /**
   * Loads the activities of one map, or of every map of a team when no map is given.
   * Throws when the server refuses or the answer is malformed.
   */
  async function requestActivities(organizationId: string, workspaceId?: string, showWorkspace = !workspaceId): Promise<ActivityPlacement[]> {
    const flags = [SKIPS_UNKNOWN_TYPES, ...activityDefinitions().map(definition => definition.listQuery).filter(Boolean) as string[]];
    const response = await fetchActivities(workspaceId, organizationId, flags);
    // `statusCode` tells a refusal by the server from a network or format error.
    if (response.statusCode !== 200) throw Object.assign(new Error("活动加载失败"), { statusCode: response.statusCode });
    return parseActivityPlacements(response.data, showWorkspace);
  }

  return { nextActivityDiscoverySequence, isCurrentActivityDiscovery, acceptActivityDiscovery, parseActivityPlacements, requestActivities };
}
