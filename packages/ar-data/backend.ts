// The phone talks only to the Web platform's public endpoints
// (server side: docs/miniapp/miniapp-api.md). Content discovery and taking part in
// activities have their own endpoints; only the final AR display is shared with the viewer.
import type { ActivityLocation, ActivitySubmission } from "./activities/state";
import type { ApiResponse, KeyValueStorage, RequestFunction } from "./platform";
import { isVpsPose, parseFocalCandidate, type FocalCandidate } from "./vps";

/** What a host passes in: where the Web platform is and how this platform sends and stores. */
export interface BackendHost {
  /** Origin of the Web platform, without a trailing slash. */
  baseUrl: string;
  request: RequestFunction;
  storage: KeyValueStorage;
  reportError(source: string, error: unknown, context?: Record<string, unknown>): void;
}

const API_PREFIX = "/api/miniapp";

/** 兜底默认值 */
const DEFAULT_CONFIG = {
  organizationId: "41d8feec-b541-46ba-bfb0-30cb63f71170", // 东明
  workspaceId: "388bc7ed-068e-4e20-8e66-53aa1e952b98", // 东明/test
};

const SCAN_CONFIG_STORAGE_KEY = "config:scan:v1";
const SCAN_HISTORY_STORAGE_KEY = "config:scan:history:v1";
/** 历史记录最多保留条数，超出则淘汰最旧 */
const SCAN_HISTORY_MAX = 20;

export interface ScanConfig {
  organizationId?: string;
  workspaceId?: string;
  sceneId?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isSceneConfig(config: ScanConfig): config is ScanConfig & { organizationId: string; sceneId: string } {
  return UUID.test(config.sceneId || "") && UUID.test(config.organizationId || "");
}

/** 一条历史扫码记录 */
export interface ScanHistoryEntry extends ScanConfig {
  organizationId: string;
  /** 展示用名称，由 index 拉取后回填 */
  orgName?: string;
  workspaceName?: string;
  sceneName?: string;
  /** 最近使用时间戳，用于排序 */
  ts: number;
}

/** 场景与地图合集分别去重，即便它们的 UUID 相同。 */
export function scanHistoryKey(config: ScanConfig): string {
  return `${config.organizationId || ""}|${config.sceneId ? `scene:${config.sceneId}` : `map:${config.workspaceId || ""}`}`;
}


export interface OrganizationSummary {
  id: string;
  name: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  organization_id: string;
  config: import("./map-config").MapConfig;
}

export interface SceneSummary {
  id: string;
  name: string;
}

export interface PublicScene {
  id: string;
  organization_id: string;
  name: string | null;
  thumbnail: { kind: "image" | "video"; url: string } | null;
}

/** Public playback endpoints: response ids identify placements, not source assets. */
const RPC_PATHS = {
  get_nearby_assets: "/assets/nearby",
  get_scene_asset: "/assets/scene",
  get_huge_assets: "/assets/huge",
} as const;

export type RpcName = keyof typeof RPC_PATHS;

export interface VpsFrame {
  width: number;
  height: number;
  data: ArrayBuffer;
}

/** Focal lengths and principal point of a camera frame, in pixels. */
export interface CameraIntrinsics {
  fx: number;
  fy: number;
  cx: number;
  cy: number;
}

export function isVector(value: unknown, size: number): value is number[] {
  return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
}

/** The gray picture the locating service reads: one byte per pixel. */
export function frameLuminance(frame: VpsFrame): ArrayBuffer {
  const rgba = new Uint8Array(frame.data);
  if (rgba.length !== frame.width * frame.height * 4) throw new Error("相机画面尺寸异常。");
  const gray = new Uint8Array(frame.width * frame.height);
  for (let i = 0, offset = 0; i < gray.length; i++, offset += 4) {
    gray[i] = (77 * rgba[offset] + 150 * rgba[offset + 1] + 29 * rgba[offset + 2] + 128) >> 8;
  }
  return gray.buffer;
}

export function createBackend(host: BackendHost) {

  /** 读取持久化的上次扫码参数 */
  function loadPersistedScanConfig(): ScanConfig {
    try {
      const saved = host.storage.get(SCAN_CONFIG_STORAGE_KEY);
      if (saved && typeof saved === "object" && typeof saved.organizationId === "string" && saved.organizationId) {
        if (saved.sceneId && !isSceneConfig(saved)) return {};
        // 必须显式包含 workspaceId 键（即便值为 undefined），
        // 否则 spread 合并时 DEFAULT_CONFIG.workspaceId 会静默渗入。
        // 背景：undefined 值会被 JSON 序列化丢弃，Storage 里不存在该 key，
        // 导致 { ...DEFAULT_CONFIG, ...savedObject } 无法覆盖 workspaceId。
        return {
          organizationId: saved.organizationId as string,
          workspaceId: saved.sceneId ? undefined : (saved.workspaceId as string) || undefined,
          sceneId: saved.sceneId || undefined,
        };
      }
      return {};
    } catch (e) {
      console.error("[storage] config read failed", e);
      host.reportError("storage", e, { operation: "config read failed" });
      return {};
    }
  }

  /** 持久化扫码参数 */
  function persistScanConfig(config: ScanConfig) {
    try {
      host.storage.set(SCAN_CONFIG_STORAGE_KEY, config);
    } catch (e) {
      console.error("[storage] config write failed", e);
      host.reportError("storage", e, { operation: "config write failed" });
    }
  }

  /** 读取历史扫码记录，按最近使用时间倒序 */
  function loadScanHistory(): ScanHistoryEntry[] {
    try {
      const saved = host.storage.get(SCAN_HISTORY_STORAGE_KEY);
      if (Array.isArray(saved)) {
        return saved
          .filter((e) => e && typeof e === "object" && typeof e.organizationId === "string" && e.organizationId && (!e.sceneId || isSceneConfig(e)))
          .sort((a, b) => (b.ts || 0) - (a.ts || 0));
      }
      return [];
    } catch (e) {
      console.error("[storage] history read failed", e);
      host.reportError("storage", e, { operation: "history read failed" });
      return [];
    }
  }

  /**
   * 覆写整份历史记录。
   * 用于批量回填/刷新名称等场景（保留各条目原有 ts 与顺序）。
   */
  function saveScanHistory(list: ScanHistoryEntry[]): void {
    try {
      host.storage.set(
        SCAN_HISTORY_STORAGE_KEY,
        list.slice(0, SCAN_HISTORY_MAX),
      );
    } catch (e) {
      console.error("[storage] history save failed", e);
      host.reportError("storage", e, { operation: "history save failed" });
    }
  }

  /**
   * 写入/更新一条历史记录。
   * 同一团队和目标去重（更新名称与时间戳并置顶），超出上限淘汰最旧。
   */
  function recordScanHistory(entry: {
    organizationId?: string;
    workspaceId?: string;
    sceneId?: string;
    orgName?: string;
    workspaceName?: string;
    sceneName?: string;
  }): void {
    if (!entry.organizationId) return;
    if (entry.sceneId && !isSceneConfig(entry)) return;
    try {
      const list = loadScanHistory();
      const key = scanHistoryKey(entry);
      const filtered = list.filter(
        (e) => scanHistoryKey(e) !== key,
      );
      const prev = list.find(
        (e) => scanHistoryKey(e) === key,
      );
      filtered.unshift({
        organizationId: entry.organizationId,
        workspaceId: entry.sceneId ? undefined : entry.workspaceId || undefined,
        sceneId: entry.sceneId || undefined,
        // 名称缺省时沿用旧记录，避免覆盖已有展示名
        orgName: entry.orgName ?? prev?.orgName,
        workspaceName: entry.workspaceName ?? prev?.workspaceName,
        sceneName: entry.sceneName ?? prev?.sceneName,
        ts: Date.now(),
      });
      host.storage.set(
        SCAN_HISTORY_STORAGE_KEY,
        filtered.slice(0, SCAN_HISTORY_MAX),
      );
    } catch (e) {
      console.error("[storage] history write failed", e);
      host.reportError("storage", e, { operation: "history write failed" });
    }
  }

  // 优先级：扫码参数 > storage 上次扫码参数 > 兜底默认值
  // 此处初始化时先合并 storage（模块加载时生效，onLoad 中若有扫码参数会进一步覆盖）
  const CONFIG: ScanConfig = {
    ...DEFAULT_CONFIG,
    ...loadPersistedScanConfig(),
  };

  /** 从页面 query 参数更新 CONFIG；若有扫码参数则持久化到 Storage */
  function setConfig(params: ScanConfig, names?: Pick<ScanHistoryEntry, "sceneName">) {
    const hasScanParams = !!(params.organizationId || params.workspaceId || params.sceneId);
    if (!hasScanParams) return;
    // Scene 必须携带自己的团队，不能从上一个地图入口借用团队 ID。
    if (params.sceneId) {
      if (!isSceneConfig(params)) return;
      CONFIG.organizationId = params.organizationId;
      CONFIG.sceneId = params.sceneId;
      CONFIG.workspaceId = undefined;
    } else {
      CONFIG.sceneId = undefined;
      if (params.organizationId) {
        CONFIG.organizationId = params.organizationId;
        // 新 orgId 未携带 workspaceId 时，清除旧 workspaceId，避免跨组织错配
        if (!params.workspaceId) CONFIG.workspaceId = undefined;
      }
      if (params.workspaceId) CONFIG.workspaceId = params.workspaceId;
    }
    persistScanConfig({ ...CONFIG });
    // 在网络请求和页面跳转前落盘，真机调试无启动参数时也可恢复。
    recordScanHistory({ ...CONFIG, ...names });
  }

  // Keep the existing anonymous recognition ID so visitors on venue Wi-Fi do not
  // share one per-client limit. This is a rate-limit hint, never an identity proof.
  let recognitionClientId = "";
  function recognitionHeaders() {
    if (!recognitionClientId) {
      try { recognitionClientId = host.storage.get("anchorMatchClientId") || ""; } catch (_) {}
      if (!/^[A-Za-z0-9_-]{16,64}$/.test(recognitionClientId)) {
        recognitionClientId = Date.now().toString(36) + Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 8)).join("");
        try { host.storage.set("anchorMatchClientId", recognitionClientId); } catch (_) {}
      }
    }
    return { "X-Client-Id": recognitionClientId };
  }

  /** One request to the public endpoints; they need no credentials. */
  function requestApi<T>(
    path: string,
    method: "GET" | "POST",
    data?: Record<string, any>,
    headers: Record<string, string> = {},
  ): Promise<ApiResponse<T>> {
    return host.request<T>({ url: `${host.baseUrl}${path}`, method, timeout: 20000,
      headers: { "Content-Type": "application/json", ...headers }, data }).response.catch((error: { errMsg?: string; message?: string }) => {
      const message = error?.errMsg || error?.message || "unknown";
      const endpoint = `${host.baseUrl}${path.split("?")[0]}`;
      console.error("[backend] request failed", { method, endpoint, message });
      host.reportError("backend.request", message, { method: method, endpoint });
      // Pages show Error.message to visitors. errMsg keeps the platform's own text.
      throw Object.assign(new Error(/time ?out/i.test(message) ? "网络较慢，没有收到回应，请再试一次。" : "网络连接失败，请检查网络后再试一次。"), { errMsg: message });
    });
  }

  function request<T>(
    path: string,
    method: "GET" | "POST",
    data?: Record<string, any>,
    headers?: Record<string, string>,
  ): Promise<ApiResponse<T>> {
    return requestApi(`${API_PREFIX}${path}`, method, data, headers);
  }

  async function fetchPublicScenes(offset: number, limit: number) {
    const response = await requestApi<{ data: PublicScene[]; page: { hasMore: boolean } }>(
      `/api/templates?type=scene&limit=${limit}&offset=${offset}`,
      "GET",
    );
    const { data, page } = response.data ?? {};
    if (response.statusCode !== 200 || !Array.isArray(data) || typeof page?.hasMore !== "boolean" ||
        data.some((scene) => !scene || !isSceneConfig({ sceneId: scene.id, organizationId: scene.organization_id }))) {
      throw new Error("公共场景目录响应无效");
    }
    return { scenes: data, hasMore: page.hasMore };
  }

  /** 按团队刷新已扫码 Scene 的名称，不加载模型或场景内容。 */
  function fetchScenes(ids: string[], organizationId: string): Promise<ApiResponse<SceneSummary[]>> {
    return request(`/scenes?ids=${encodeURIComponent(ids.join(","))}&organization_id=${encodeURIComponent(organizationId)}`, "GET");
  }

  /** 按 id 批量取组织名称（最多 50 个） */
  function fetchOrganizations(
    ids: string[],
  ): Promise<ApiResponse<OrganizationSummary[]>> {
    return request(`/organizations?ids=${encodeURIComponent(ids.join(","))}`, "GET");
  }

  /** 按 id 批量取未归档地图名称与配置（最多 50 个）；运行时附带团队范围。 */
  function fetchWorkspaces(
    ids: string[],
    organizationId?: string,
  ): Promise<ApiResponse<WorkspaceSummary[]>> {
    return request(`/workspaces?ids=${encodeURIComponent(ids.join(","))}${organizationId ? `&organization_id=${encodeURIComponent(organizationId)}` : ""}`, "GET");
  }

  /** Team-only entries must choose one active map before starting AR. */
  function fetchTeamWorkspaces(organizationId: string): Promise<ApiResponse<WorkspaceSummary[]>> {
    return request(`/workspaces?organization_id=${encodeURIComponent(organizationId)}`, "GET");
  }

  /** Request public map content. Team and collection scopes are checked by the backend. */
  function backendRpc<T = any>(
    fnName: RpcName,
    data: Record<string, any>,
  ): Promise<ApiResponse<T>> {
    return request<T>(RPC_PATHS[fnName], "POST", data);
  }

  /** Direct saved-scene preview. It never changes the selected map collection. */
  function fetchScenePreview(sceneId: string, organizationId: string, supportsVps = false): Promise<ApiResponse<any>> {
    return request("/scenes/preview", "POST", { scene_id: sceneId, organization_id: organizationId, supports_vps: supportsVps });
  }

  /**
   * Activities belong to the selected map deployment, independent of the asset catalog.
   * `flags` are the capability flags of the kinds this version can show.
   * Call this through `activities/discovery`, which also parses and orders the answers.
   */
  function fetchActivities(workspaceId: string | undefined, organizationId: string, flags: readonly string[] = []): Promise<ApiResponse<unknown>> {
    const workspace = workspaceId ? `workspace_id=${encodeURIComponent(workspaceId)}&` : "";
    return request(`/activities?${workspace}organization_id=${encodeURIComponent(organizationId)}${flags.map(flag => `&${flag}`).join("")}`, "GET");
  }

  /** For a feature that owns its endpoint. Keep device IDs and media in the body, out of logs and query strings. */
  function postMiniapp<T = unknown>(path: string, input: Record<string, unknown>): Promise<ApiResponse<T>> {
    return request(path, "POST", input);
  }

  /** The absolute URL of a media file the server issued under one feature's prefix, or "" for any other path. */
  function miniappMediaUrl(prefix: string, path: string): string {
    const base = `${API_PREFIX}${prefix}`;
    return typeof path === "string" && path.startsWith(base) && UUID.test(path.slice(base.length))
      ? host.baseUrl + path : "";
  }

  function fetchActivityProgress(placementId: string, participantId: string): Promise<ApiResponse<{ point_ids?: unknown; error?: string }>> {
    return request(`/activity-progress?placement_id=${encodeURIComponent(placementId)}&participant_id=${encodeURIComponent(participantId)}`, "GET");
  }

  function fetchActivityRecords(placementId: string, location: ActivityLocation, radiusMeters: number): Promise<ApiResponse<unknown>> {
    return request(`/activity-records?placement_id=${encodeURIComponent(placementId)}&user_lat=${location.latitude}&user_lng=${location.longitude}&max_distance_meters=${radiusMeters}`, "GET");
  }

  function submitActivityRecord(input: ActivitySubmission): Promise<ApiResponse<{ id?: string; error?: string }>> {
    return request("/activity-records", "POST", input);
  }

  /** Image matching only exchanges reference metadata and content. Camera images stay on device. */
  function fetchAnchorCandidates(data: Record<string, any>): Promise<ApiResponse<any>> {
    return request("/anchors/candidates", "POST", data, recognitionHeaders());
  }
  function fetchAnchorContent(data: Record<string, any>): Promise<ApiResponse<any>> {
    return request("/anchors/content", "POST", data, recognitionHeaders());
  }

  async function locateSceneVpsFrame(
    sceneId: string, organizationId: string, versionId: string,
    frame: VpsFrame, intrinsics: CameraIntrinsics, onTask: (task: { abort(): void }) => void,
    refresh = false,
    onFocalCandidate?: (candidate: FocalCandidate) => void,
  ) {
    const frameId = "scene-" + Date.now() + "-" + Math.random().toString(36).slice(2, 9);
    const parameters = { scene_id: sceneId, organization_id: organizationId, version_id: versionId,
      frame_id: frameId, width: frame.width, height: frame.height, ...intrinsics,
      ...(refresh ? { refresh: 1 } : {}) };
    const query = Object.entries(parameters).map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
    const pending = host.request<any>({ url: host.baseUrl + API_PREFIX + "/scenes/localize?" + query,
      method: "POST", data: frameLuminance(frame), headers: { "Content-Type": "application/octet-stream", ...recognitionHeaders() },
      timeout: 20000 });
    onTask(pending);
    const response = await pending.response.catch(() => { throw new Error("定位服务连接失败，正在重试…"); });
    if (response.statusCode !== 200) {
      const message = response.statusCode === 409 ? "场景地图已更新，请重新加载场景" :
        response.statusCode === 404 ? "该场景或定位地图已不可用" :
        // The server explains whether this phone is queued, or the map is still loading or outdated.
        [422, 429, 503].includes(response.statusCode) && typeof response.data?.error === "string" ? response.data.error :
        "定位服务暂不可用，正在重试…";
      throw Object.assign(new Error(message), { statusCode: response.statusCode });
    }
    const result = response.data;
    if (result?.frame_id !== frameId || result.version_id !== versionId || typeof result.ok !== "boolean"
      || (result.ok && !isVpsPose(result.map_from_camera))) {
      throw new Error("定位结果与本次相机帧不符，正在重试…");
    }
    if (!result.ok) return null;
    const candidate = parseFocalCandidate(result.focal_candidate);
    if (candidate) onFocalCandidate?.(candidate);
    return result.map_from_camera as number[][];
  }

  return { loadScanHistory, saveScanHistory, recordScanHistory, CONFIG, setConfig, fetchPublicScenes, fetchScenes, fetchOrganizations, fetchWorkspaces, fetchTeamWorkspaces, backendRpc, fetchScenePreview, fetchActivities, postMiniapp, miniappMediaUrl, fetchActivityProgress, fetchActivityRecords, submitActivityRecord, fetchAnchorCandidates, fetchAnchorContent, locateSceneVpsFrame };
}

export type Backend = ReturnType<typeof createBackend>;
