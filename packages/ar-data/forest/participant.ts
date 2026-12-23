import { UUID } from "../activities/state";
import type { KeyValueStorage } from "../platform";

const FOREST_PARTICIPANT_KEY = "forest:participant:v1";

export interface ForestParticipantHost {
  storage: KeyValueStorage;
  /** Cryptographically random bytes; rejects when the platform cannot supply them. */
  randomBytes(length: number): Promise<Uint8Array>;
}

// Forest ownership must never reuse the identifier sent in check-in query strings.
// Resolve concurrent AR and page requests to a single persisted, random UUID.
export function createForestParticipant({ storage, randomBytes }: ForestParticipantHost) {
  let forestParticipant: Promise<string> | undefined;

  async function loadForestParticipant(): Promise<string> {
    try {
      const saved = storage.get(FOREST_PARTICIPANT_KEY);
      if (typeof saved === "string" && UUID.test(saved)) return saved;
    } catch (_) { throw new Error("无法读取林路印记，请稍后重试。"); }
    const bytes = await randomBytes(16).then(
      value => value?.byteLength === 16 ? new Uint8Array(value) : null, () => null);
    if (!bytes) throw new Error("无法生成林路印记，请更新微信后重试。");
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const id = Array.from(bytes, (byte, i) =>
      ([4, 6, 8, 10].includes(i) ? "-" : "") + byte.toString(16).padStart(2, "0")).join("");
    try { storage.set(FOREST_PARTICIPANT_KEY, id); }
    catch (_) { throw new Error("无法保存林路印记，请检查设备存储空间后重试。"); }
    return id;
  }

  return function forestParticipantId(): Promise<string> {
    return forestParticipant ??= loadForestParticipant().catch(error => {
      forestParticipant = undefined;
      throw error;
    });
  };
}
