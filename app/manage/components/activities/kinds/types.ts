/**
 * What the activity editor needs to know about one kind of activity.
 *
 * The editor, the detail page, the card and the create dialog look a kind up by its
 * type and never name one. To add a kind, add a file here and list it in `index.ts`.
 */
import type { ComponentType } from "react";
import type { LucideIcon } from "lucide-react";
import type { ActivityConfig, ActivityDto, ActivityLocation, ActivityPointDto, ActivityPointInput, ActivityType } from "@/lib/activities/contracts";
import type { ImageChoice } from "../ActivityImagePicker";

export type Translate = (key: string, values?: Record<string, string | number>) => string;
export interface LocationDraft { longitude: string; latitude: string }

/** A point while it is edited: the shared fields, and one kind's own part in `extra`. */
export interface PointDraft<Extra = unknown> {
  key: string;
  id?: string;
  name: string;
  description: string;
  state: "active" | "archived";
  location: LocationDraft;
  image: ImageChoice | null;
  reward: ImageChoice | null;
  extra: Extra;
}

/** The kind's settings form. `Draft` is whatever the form edits. */
export interface ActivityRulesEditor<Draft> {
  draft(config: ActivityConfig): Draft;
  Fields: ComponentType<{ draft: Draft; disabled: boolean; onChange(draft: Draft): void }>;
  /** The settings to save. Throws an Error whose message the editor shows. */
  input(draft: Draft, saved: ActivityConfig, t: Translate): ActivityConfig;
}

/** How the kind edits its points. `Extra` is the kind's own part of a point. */
export interface ActivityPointsEditor<Extra> {
  /**
   * Translation prefix for the wording of points: points, addPoint, noPoints, pointName,
   * unnamedPoint, pointNameRequired, archivePoint and removePoint. A kind that also has a
   * participation area adds setCenter, backToSites and pickHint.
   */
  labels: string;
  /** Translation keys of the sidebar tab and of its accessible name. */
  tab: string;
  details: string;
  draft(point?: ActivityPointDto): Extra;
  Fields: ComponentType<{ form: string; organizationId: string; point: PointDraft<Extra>; disabled: boolean; onChange(patch: Partial<PointDraft<Extra>>): void }>;
  /** The kind's own part of a point to save. Throws when the point cannot be saved as it is. */
  input?(point: PointDraft<Extra>, location: ActivityLocation | null, t: Translate): Partial<ActivityPointInput>;
  /** Checks the points against each other and the participation area; `reveal` shows the point at fault. */
  validate?(points: ActivityPointInput[], center: ActivityLocation | null, radius: number, t: Translate, reveal: (index: number) => void): void;
  /** The name of the point's map marker; the plain label by default. */
  markerName?(point: PointDraft<Extra>, label: string, t: Translate): string;
  /** Translation key of the line under a located point in the list. */
  status?(point: PointDraft<Extra>): string;
}

export interface ActivityKindEditor {
  type: ActivityType;
  icon: LucideIcon;
  /** The editor can limit participation to a circle on the map. */
  area: boolean;
  // Each kind chooses its own draft types; the editor only passes them back to the kind.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rules: ActivityRulesEditor<any>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  points?: ActivityPointsEditor<any>;
  /** The list of what visitors did, with moderation. */
  Records: ComponentType<{ activity: ActivityDto }>;
}
