const { THREE } = require("#host/three");

const DEGREE = Math.PI / 180;
const CONFIRM_WITHIN_MS = 8000;

function pose(matrix) {
  const position = new THREE.Vector3(), quaternion = new THREE.Quaternion();
  matrix.decompose(position, quaternion, new THREE.Vector3());
  return { position, quaternion: quaternion.normalize() };
}

function sameView(a, b) {
  if (b.at <= a.at || b.at - a.at > 15000 || a.width !== b.width || a.height !== b.height) return false;
  const x = a.intrinsics, y = b.intrinsics;
  return Math.abs(x.fx / y.fx - 1) <= 0.03 && Math.abs(x.fy / y.fy - 1) <= 0.03
    && Math.abs(x.cx - y.cx) <= 0.01 * a.width && Math.abs(x.cy - y.cy) <= 0.01 * a.height;
}

// A focal fit from one picture can explain away a pose error. Require a
// second fit with the same sign and similar magnitude on the same viewport.
function agrees(a, b) {
  return a && b && (a.scale - 1) * (b.scale - 1) > 0 && Math.abs(a.scale - b.scale) <= 0.012 && sameView(a, b);
}

// Transform the same scene point through both alignments. A tiny yaw change
// can move a distant map origin by metres even when the phone hasn't moved.
function project(pose, point) {
  return point.clone().applyQuaternion(pose.quaternion).add(pose.position);
}

function segment(from, to, point) {
  const start = project(from, point), end = project(to, point);
  const rotation = from.quaternion.clone(), endRotation = to.quaternion.clone();
  const angle = rotation.angleTo(endRotation);
  const distance = start.distanceTo(end);
  const offset = new THREE.Vector3();
  return {
    distance, angle,
    apply(root, t) {
      if (t >= 1) {
        root.position.copy(to.position);
        root.quaternion.copy(endRotation);
        return;
      }
      // Linear travel at the camera pivot, shortest-arc rotation. Neither the
      // camera nor the authored scale/animation of any child is interpolated.
      root.quaternion.slerpQuaternions(rotation, endRotation, t);
      root.position.lerpVectors(start, end, t).sub(offset.copy(point).applyQuaternion(root.quaternion));
    },
  };
}

class VpsCorrection {
  constructor() {
    this.reset();
  }

  reset() {
    this.pending = this.motion = null;
    this.recent = [];
  }

  miss() {
    this.pending = null;
    this.recent = [];
  }

  // Compare world-from-scene transforms, never two camera positions taken
  // while the viewer is walking. Keep the full user-authored calibration.
  accept(root, matrix, capture, now, candidate) {
    const { at, width, height, intrinsics } = capture;
    const fit = candidate && { at, width, height, intrinsics, scale: candidate.scale, ...pose(candidate.matrix) };
    const last = this.recent[1];
    if (fit) fit.confirmed = this.recent.some(prior => agrees(prior, fit));
    this.recent = [last, fit];
    const previous = this.pending;
    this.pending = null;
    // A single view of a flat wall may lack a fit. Give SLAM one probe
    // before reverting to the original lens, avoiding alternating offsets.
    if (root?.visible && last?.confirmed && !fit?.confirmed && sameView(last, capture)) return "steady";
    const raw = pose(matrix);
    const target = fit?.confirmed ? fit : raw;
    const point = new THREE.Vector3().fromArray(capture.worldFromCamera, 12)
      .sub(target.position).applyQuaternion(target.quaternion.clone().invert());
    const delta = root?.visible && segment(root, target, point);
    if (delta && delta.distance < 0.015 && delta.angle < 0.35 * DEGREE) {
      this.motion = null;
      return "steady";
    }

    // Require two fresh, consistent photographs on acquisition, recovery or
    // a substantial correction. A single false fix leaves the scene alone.
    if (!delta || delta.distance > 0.15 || delta.angle > 3 * DEGREE) {
      // If this shot confirms the lens correction, apply it to both shots
      // before comparing them, including during the initial acquisition.
      const prior = previous && (agrees(previous.fit, fit) ? previous.fit : previous.raw);
      // Each reply already passed its own freshness check. Compare shutter
      // times so two individually valid, slow responses can still pair.
      const pair = prior && at > previous.at && at - previous.at <= CONFIRM_WITHIN_MS && segment(prior, target, point);
      if (!pair || pair.distance > 0.10 || pair.angle > 2 * DEGREE) {
        if (previous && delta) return "rejected"; // At most one extra refresh per scheduled probe.
        this.pending = { raw, fit, at };
        return "confirm";
      }
      pair.apply(target, 0.5);
    }
    if (!root) {
      matrix.compose(target.position, target.quaternion, new THREE.Vector3(1, 1, 1));
    } else {
      const move = segment(root, target, point);
      // Longer corrections get more time, but speed stays constant within a move.
      const duration = Math.min(1600, Math.max(800, 2000 * move.distance, 60 * move.angle / DEGREE));
      this.motion = { root, move, duration, start: now };
    }
    return "accepted";
  }

  tick(now) {
    if (!this.motion) return;
    const { root, move, start, duration } = this.motion;
    const t = Math.max(0, (now - start) / duration);
    move.apply(root, t);
    if (t >= 1) this.motion = null;
  }
}

module.exports = { VpsCorrection };
