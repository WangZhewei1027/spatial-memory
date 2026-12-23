import type { ApiResponse } from "../platform";

export interface ForestApiHost {
  postMiniapp<T = unknown>(path: string, input: Record<string, unknown>): Promise<ApiResponse<T>>;
  miniappMediaUrl(prefix: string, path: string): string;
}

/** This kind's own endpoint and media address. */
export function createForestApi({ postMiniapp, miniappMediaUrl }: ForestApiHost) {
  return {
    /** Keep the anonymous device ID and any attached media out of logs and query strings. */
    submitForestAction(input: Record<string, unknown>) {
      return postMiniapp("/forest", input);
    },
    forestMediaUrl(path: string): string {
      return miniappMediaUrl("/forest/media/", path);
    },
  };
}
