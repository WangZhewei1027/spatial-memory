/** Attaching and detaching recognition-target content and its map markers; pure functions, no network. */
import assert from "node:assert/strict";
import test from "node:test";
import type { PlacementDto } from "../lib/content-model/contracts";
import { anchorChangeRequest } from "../app/manage/components/placements/placement-utils";
import { anchorMarkerId, toViewerItems } from "../app/manage/lib/placement-to-viewer";

const anchorId = "10180000-0000-4000-8000-000000000001";
const placement = (patch: Partial<PlacementDto>) =>
  ({ id: "p", lock_version: 7, status: "active", location: null, anchor_id: anchorId, ...patch }) as PlacementDto;
const location = { longitude: 121.48, latitude: 31.27, altitude: null } as unknown as PlacementDto["location"];

test("detaching the last discovery path of an active placement pauses it", () => {
  const result = anchorChangeRequest(placement({}), null);
  assert.deepEqual(result.request, { expectedLockVersion: 7, anchorId: null, status: "paused" });
  assert.equal(result.pausedOnDetach, true);
});

test("detaching keeps the status when GPS still makes the placement discoverable or it is not active", () => {
  for (const patch of [{ location }, { status: "paused" as const }, { status: "archived" as const }]) {
    const result = anchorChangeRequest(placement(patch), null);
    assert.deepEqual(result.request, { expectedLockVersion: 7, anchorId: null });
    assert.equal(result.pausedOnDetach, false);
  }
});

test("attaching never changes the placement status", () => {
  const result = anchorChangeRequest(placement({ anchor_id: null }), anchorId);
  assert.deepEqual(result.request, { expectedLockVersion: 7, anchorId });
  assert.equal(result.pausedOnDetach, false);
});

test("mounted targets become one read-only marker each at the target's own coordinate (ADR 0003)", () => {
  const located = { id: anchorId, name: "东明招牌", location: { longitude: 121.47, latitude: 31.23 }, archived: false };
  const unlocated = { id: "10180000-0000-4000-8000-000000000002", name: "未定位", location: null, archived: false };
  const content = (id: string, anchor: PlacementDto["anchor"], at: PlacementDto["location"] = location) => ({
    id, workspace_id: "w", status: "active", location: at, anchor_id: anchor?.id ?? null, anchor, name: id,
    target: { kind: "asset", asset_id: `asset-${id}`, asset_name: id, file_type: "image", asset_state: "active", asset_lock_version: 1 },
  }) as unknown as PlacementDto;
  const items = toViewerItems([content("a", located), content("b", located, null), content("c", unlocated)], {}, null);
  const markers = items.filter((item) => item.anchorTargetId);
  assert.deepEqual(markers.map((item) => [item.id, item.file_type, item.metadata]), [[anchorMarkerId(anchorId), "anchor", { longitude: 121.47, latitude: 31.23, height: 0 }]]);
  assert.deepEqual(items.filter((item) => !item.anchorTargetId).map((item) => [item.id, item.anchor_id]), [["a", anchorMarkerId(anchorId)], ["c", null]],
    "located content links to its target's marker; content of an unlocated target has none, and unlocated content stays off the map");
});
