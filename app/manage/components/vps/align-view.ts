import {
  AxesHelper, Box3, BufferGeometry, GridHelper, Group, Line, LineBasicMaterial, Matrix4, Object3D, PerspectiveCamera,
  Points, PointsMaterial, Quaternion, Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import type { VpsAdjustment, VpsVec3 } from "@/lib/vps/contracts";
import { createVpsReference, type VpsCloud } from "../../scenes/components/three-editor/vps-cloud";
import { indexDensePoints } from "../../scenes/components/three-editor/vps-cloud-picking";

export type AlignTool = "view" | "move" | "rotate" | "scale" | "measure" | "origin";
export interface AlignMeasure {
  /** Picked ends, in the map's own coordinates so that they follow the map. */
  points: VpsVec3[];
  /** Meters between the two ends as the map is placed now. */
  meters: number | null;
}
export interface AlignEvents {
  /** The map was moved. `settled` is false while a drag is still going on. */
  onPlacement(placement: VpsAdjustment, settled: boolean): void;
  onMeasure(measure: AlignMeasure): void;
  /** A click of the origin tool put this spot at the scene's origin. */
  onOrigin(): void;
}
const GRAY = 0x8a8f98;
const ACCENT = 0xf59e0b;
const SCALE_LIMITS = [1e-4, 1e4] as const;

/**
 * The map as phones see it, in scene meters, with the handles that move it.
 * The geometry keeps the map's own coordinates. The group holds the placement, which is what gets saved.
 * Turning and resizing happen around the scene's origin: content authored near it stays where it is.
 */
export function createAlignView(container: HTMLElement, cloud: VpsCloud, initial: VpsAdjustment, events: AlignEvents) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.className = "block size-full touch-none outline-none";
  container.appendChild(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.05, 4000);
  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.zoomToCursor = true;

  const reference = createVpsReference(cloud);
  const map = new Group();
  map.add(reference.points);
  scene.add(map);
  const bounds = reference.points.geometry.boundingBox ?? new Box3();
  let pick: ReturnType<typeof indexDensePoints> | null = null;

  // One-meter cells, a line for every five, and a 1.7 m post at the origin: things whose size everyone knows.
  const fine = new GridHelper(60, 60, GRAY, GRAY), coarse = new GridHelper(60, 12, GRAY, GRAY);
  for (const [grid, opacity] of [[fine, 0.22], [coarse, 0.5]] as const) {
    grid.material.transparent = true; grid.material.opacity = opacity; grid.material.depthWrite = false;
    scene.add(grid);
  }
  const axes = new AxesHelper(1);
  scene.add(axes);
  const line = (points: Vector3[], color: number) => {
    const object = new Line(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color, depthTest: false, transparent: true }));
    object.renderOrder = 2;
    return object;
  };
  const post = line([new Vector3(0, 0, 0), new Vector3(0, 1.7, 0), new Vector3(-0.15, 1.7, 0), new Vector3(0.15, 1.7, 0)], GRAY);
  scene.add(post);

  const ends = new Points(new BufferGeometry(), new PointsMaterial({ color: ACCENT, size: 10, sizeAttenuation: false, depthTest: false, transparent: true }));
  const span = line([], ACCENT);
  ends.renderOrder = span.renderOrder = 3;
  ends.frustumCulled = span.frustumCulled = false;
  map.add(ends, span);
  let measured: Vector3[] = [];

  const handle = new Object3D();
  scene.add(handle);
  const gizmo = new TransformControls(camera, renderer.domElement);
  gizmo.setSize(0.9);
  gizmo.setSpace("world");
  const gizmoHelper = gizmo.getHelper();
  scene.add(gizmoHelper);
  let tool: AlignTool = "view";
  let frame = 0;
  const render = () => { frame ||= requestAnimationFrame(() => { frame = 0; renderer.render(scene, camera); }); };

  const read = (): VpsAdjustment => ({ position: map.position.toArray(), quaternion: map.quaternion.toArray() as VpsAdjustment["quaternion"], scale: map.scale.x });
  const write = (placement: VpsAdjustment) => {
    map.position.fromArray(placement.position);
    map.quaternion.fromArray(placement.quaternion).normalize();
    map.scale.setScalar(Math.min(Math.max(placement.scale, SCALE_LIMITS[0]), SCALE_LIMITS[1]));
    map.updateMatrixWorld(true);
  };
  const report = () => {
    const meters = measured.length === 2 ? measured[0].distanceTo(measured[1]) * map.scale.x : null;
    events.onMeasure({ points: measured.map((point) => point.toArray()), meters });
  };
  const drawMeasure = () => {
    // A geometry cannot grow once it has been drawn.
    ends.geometry.dispose(); span.geometry.dispose();
    ends.geometry = new BufferGeometry().setFromPoints(measured);
    span.geometry = new BufferGeometry().setFromPoints(measured.length === 2 ? measured : []);
    span.visible = measured.length === 2;
    report();
    render();
  };

  // The handle starts every drag at the origin, unturned. What it did since is what the map does.
  const start = new Matrix4(), startInverse = new Matrix4(), mapStart = new Matrix4(), next = new Matrix4(), unit = new Vector3();
  const resetHandle = () => { handle.position.set(0, 0, 0); handle.quaternion.identity(); handle.scale.set(1, 1, 1); handle.updateMatrixWorld(true); };
  gizmo.addEventListener("dragging-changed", (event) => {
    orbit.enabled = !event.value;
    if (event.value) {
      handle.updateMatrix();
      start.copy(handle.matrix); startInverse.copy(start).invert(); mapStart.copy(map.matrix);
    } else {
      resetHandle();
      events.onPlacement(read(), true);
      report();
      render();
    }
  });
  gizmo.addEventListener("objectChange", () => {
    handle.updateMatrix();
    next.copy(handle.matrix).multiply(startInverse).multiply(mapStart);
    next.decompose(map.position, map.quaternion, unit);
    map.scale.setScalar(Math.min(Math.max(unit.x, SCALE_LIMITS[0]), SCALE_LIMITS[1]));
    map.updateMatrixWorld(true);
    events.onPlacement(read(), false);
    report();
  });
  gizmo.addEventListener("change", render);
  orbit.addEventListener("change", render);

  const raycaster = new Raycaster(), pointer = new Vector2(), inverse = new Matrix4();
  const pickAt = (x: number, y: number) => {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    pointer.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
    raycaster.setFromCamera(pointer, camera);
    // About 6 cm around the pointer's ray, measured in the map's own units.
    pick ??= indexDensePoints(cloud.positions, bounds, 0.06);
    const local = pick(raycaster.ray.applyMatrix4(inverse.copy(map.matrixWorld).invert()));
    return local ? new Vector3().fromArray(local) : null;
  };
  let down: { x: number; y: number } | null = null;
  // Phones know one scale for the whole map. Dragging up or down resizes it evenly around the origin:
  // the same distance on screen is always the same change, however far the view is.
  let resizing: { y: number; scale: number; position: Vector3 } | null = null;
  const onDown = (event: PointerEvent) => {
    down = event.button === 0 ? { x: event.clientX, y: event.clientY } : null;
    if (down && tool === "scale" && event.isPrimary) {
      resizing = { y: event.clientY, scale: map.scale.x, position: map.position.clone() };
      renderer.domElement.setPointerCapture(event.pointerId);
    }
  };
  const onMove = (event: PointerEvent) => {
    if (!resizing) return;
    const size = Math.min(Math.max(resizing.scale * Math.exp((resizing.y - event.clientY) / 240), SCALE_LIMITS[0]), SCALE_LIMITS[1]);
    map.scale.setScalar(size);
    map.position.copy(resizing.position).multiplyScalar(size / resizing.scale);
    map.updateMatrixWorld(true);
    events.onPlacement(read(), false);
    report();
    render();
  };
  const onUp = (event: PointerEvent) => {
    const from = down;
    down = null;
    if (resizing) {
      resizing = null;
      if (renderer.domElement.hasPointerCapture(event.pointerId)) renderer.domElement.releasePointerCapture(event.pointerId);
      events.onPlacement(read(), true);
      return;
    }
    if (!from || (tool !== "measure" && tool !== "origin") || Math.hypot(event.clientX - from.x, event.clientY - from.y) > 4) return;
    const local = pickAt(event.clientX, event.clientY);
    if (!local) return;
    if (tool === "measure") {
      measured = measured.length === 2 ? [local] : [...measured, local];
      drawMeasure();
    } else {
      map.position.sub(local.applyMatrix4(map.matrixWorld));
      map.updateMatrixWorld(true);
      events.onPlacement(read(), true);
      events.onOrigin();
      render();
    }
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointermove", onMove);
  renderer.domElement.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("pointercancel", onUp);

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    render();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);

  const lookAtMap = () => {
    const box = bounds.clone().applyMatrix4(map.matrixWorld);
    const center = box.getCenter(new Vector3()), radius = Math.max(box.getSize(new Vector3()).length() / 2, 1);
    orbit.target.copy(center);
    camera.position.copy(center).add(new Vector3(0.75, 0.85, 0.95).multiplyScalar(radius * 1.25));
    camera.far = Math.max(4000, radius * 40);
    camera.updateProjectionMatrix();
    orbit.update();
    render();
  };
  write(initial);
  resetHandle();
  resize();
  lookAtMap();

  const turnScale = new Quaternion();
  return {
    /** Replace the placement outright: a reload, or going back to what was saved. */
    setPlacement(placement: VpsAdjustment) { write(placement); report(); render(); },
    /** Typed numbers: a new position, or a new angle or size around the scene's origin. */
    moveTo(position: VpsVec3) { map.position.fromArray(position); map.updateMatrixWorld(true); report(); render(); return read(); },
    turnTo(quaternion: VpsAdjustment["quaternion"]) {
      turnScale.fromArray(quaternion).normalize().multiply(map.quaternion.clone().invert());
      map.position.applyQuaternion(turnScale);
      map.quaternion.premultiply(turnScale).normalize();
      map.updateMatrixWorld(true); render();
      return read();
    },
    scaleTo(scale: number) {
      const size = Math.min(Math.max(scale, SCALE_LIMITS[0]), SCALE_LIMITS[1]);
      map.position.multiplyScalar(size / map.scale.x);
      map.scale.setScalar(size);
      map.updateMatrixWorld(true); report(); render();
      return read();
    },
    setTool(value: AlignTool) {
      tool = value;
      const mode = value === "move" ? "translate" : value === "rotate" ? "rotate" : null;
      if (mode) { gizmo.setMode(mode); gizmo.attach(handle); } else gizmo.detach();
      gizmoHelper.visible = !!mode;
      resizing = null;
      orbit.enableRotate = value !== "scale";
      renderer.domElement.style.cursor = value === "measure" || value === "origin" ? "crosshair" : value === "scale" ? "ns-resize" : "";
      render();
    },
    clearMeasure() { measured = []; drawMeasure(); },
    lookAtMap,
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointercancel", onUp);
      gizmo.detach(); gizmo.dispose(); orbit.dispose(); reference.dispose();
      for (const object of [fine, coarse, axes, post, ends, span]) { object.geometry.dispose(); (object.material as LineBasicMaterial | PointsMaterial).dispose(); }
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
export type AlignView = ReturnType<typeof createAlignView>;
