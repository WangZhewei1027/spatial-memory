import type { ApiResponse, KeyValueStorage } from "../platform";
import { forestNews, parseSnapshot } from "./state";

const KEY = "forest:visits:v1";
const LIMIT = 5;

export interface ForestVisitsHost {
  storage: KeyValueStorage;
  submitForestAction(input: Record<string, unknown>): Promise<ApiResponse<unknown>>;
  forestParticipantId(): Promise<string>;
}

export function createForestVisits({ storage, submitForestAction, forestParticipantId }: ForestVisitsHost) {
  function visits(): string[] {
    const saved = storage.get(KEY);
    return Array.isArray(saved) ? saved.filter(id => typeof id === "string").slice(0, LIMIT) : [];
  }

  /** Keep the forests this phone took part in, most recent first. */
  function rememberForest(activity: { id: string } | null) {
    if (activity) storage.set(KEY, [activity.id, ...visits().filter(id => id !== activity.id)].slice(0, LIMIT));
  }

  /** New replies and invitations across those forests. Paused or unreachable ones count as none. */
  async function countForestNews(): Promise<number> {
    const ids = visits();
    if (!ids.length) return 0;
    const participant_id = await forestParticipantId();
    const counts = await Promise.all(ids.map(async placement_id => {
      try {
        const response = await submitForestAction({ action: "view", placement_id, participant_id });
        return response.statusCode === 200 ? forestNews(parseSnapshot((response.data as { data?: unknown })?.data)) : 0;
      } catch { return 0; }
    }));
    return counts.reduce((sum, n) => sum + n, 0);
  }

  return { rememberForest, countForestNews };
}
