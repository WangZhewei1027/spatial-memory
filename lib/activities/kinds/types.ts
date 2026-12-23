/**
 * The rules of one kind of activity that need no database.
 *
 * Generic activity code looks a kind up by its type and never names one.
 * To add a kind, add a file here and list it in `index.ts`; its database rules
 * go in a `.server.ts` file listed in `server.ts`.
 */
import type { ActivityConfig, ActivityPointInput, ActivityType } from "../contracts";

export interface ActivityPointRules {
  /** The kind also works with no point at all. */
  optional?: boolean;
  /** Keys a point may carry on top of the shared ones. */
  fields?: readonly string[];
  /** Refuses a point before its shared fields are read. */
  check?(body: Record<string, unknown>): void;
  /** Reads the kind's own part of a point. */
  parse?(body: Record<string, unknown>): Partial<ActivityPointInput>;
}

export interface ActivityKind {
  type: ActivityType;
  /**
   * Public clients receive this kind only when their request sets this query flag to 1.
   * A client that cannot read the kind does not send it. A kind added from now on uses
   * `skips_unknown_types`: mini program versions that leave out unknown kinds send it,
   * and older ones would fail on the new type.
   */
  clientFlag?: string;
  /** Checks the settings an editor sent. */
  parseConfig(value: unknown): ActivityConfig;
  /** Stored settings with the defaults filled in. */
  effectiveConfig(stored: unknown): ActivityConfig;
  /** The settings are written again on every save, also when the request leaves them out. */
  normaliseOnSave?: boolean;
  /** How the kind uses points. Without it the kind has none and refuses them with `noPoints`. */
  points?: ActivityPointRules;
  noPoints?: string;
}
