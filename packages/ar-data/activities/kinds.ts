/**
 * What every player needs to know about one kind of activity before it shows anything:
 * how to ask for it and how to read the server's answer. Each player adds its own
 * panels and pages to these rules (the mini program in `miniprogram/activities`).
 * The decision is recorded in docs/adr/0005-activity-kinds.md.
 */
import type { ActivityPoint } from "./state";

export interface ActivityKindRules {
  /** The server's name for this kind. */
  type: string;
  /** Position among the AR page's panels, lists and diagnostics. */
  order: number;
  /** Short name for diagnostics. */
  label: string;
  /**
   * A flag sent with the list request. The server includes a kind that older
   * app versions cannot parse only for clients that send its flag.
   */
  listQuery?: string;
  /** Checks and returns this kind's settings; throws on a malformed response. */
  parseConfig(config: Record<string, unknown>): Record<string, any>;
  /** Checks one point and adds this kind's own fields to it. */
  parsePoint?(raw: Record<string, unknown>, point: ActivityPoint): ActivityPoint;
}

/** A table of kinds, looked up by type. A player registers the kinds it can show. */
export function createKindTable<Kind extends ActivityKindRules>() {
  const kinds = new Map<string, Kind>();
  return {
    register(kind: Kind): void {
      if (!kind.type || kinds.has(kind.type)) throw new Error(`Duplicate activity kind: ${kind.type}`);
      kinds.set(kind.type, kind);
    },
    find(type: unknown): Kind | undefined {
      return typeof type === "string" ? kinds.get(type) : undefined;
    },
    /** In display order. */
    all(): Kind[] {
      return [...kinds.values()].sort((a, b) => a.order - b.order);
    },
  };
}
