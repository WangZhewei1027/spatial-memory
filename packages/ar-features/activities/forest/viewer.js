const { THREE } = require("#host/three");
const { createTree, disposeForestNode } = require("./tree");
const { createOrbit } = require("./orbit");

// The tree detail canvas and the standalone demo share the same perspective,
// lighting, manual turntable, and orbit. The AR cameras supply their own pose.
function createViewer({ createCanvas, reducedMotion = false } = {}) {
  const scene = new THREE.Scene(), world = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(32, 1, .1, 40);
  const sun = new THREE.DirectionalLight(0xffedd2, 2.25);
  sun.position.set(4,6,3.5);
  scene.add(world, sun, new THREE.AmbientLight(0xfffaf2, 2));
  scene.background = new THREE.Color(0x10251f);
  const distance = 7.8, home = -.28;
  camera.position.set(0, Math.sin(.21)*distance, Math.cos(.21)*distance);
  camera.lookAt(0,0,0);
  world.rotation.y = home;
  let width = 0, height = 0, layout, current, node, orbit;
  let target = 0, startSize = 0, time = 0, last, transition = 0;

  function release() {
    if (node) {
      world.remove(node);
      disposeForestNode(node);
    }
    node = orbit = null;
  }

  function build(animate) {
    if (!layout || !current) return;
    const { tree, leaves } = current;
    const previous = node && target * node.scale.x;
    release();
    const model = createTree(tree, leaves, { withLabel:false });
    node = model.node;
    const crown = model.crown;
    const wood = crown.getObjectByName("branches");
    wood.material.dispose();
    wood.material = new THREE.MeshStandardMaterial({ roughness:1, side:THREE.DoubleSide });
    for (const part of crown.children) {
      if (part.geometry.type !== "ShapeGeometry") continue;
      // Tint from stem to tip without changing the author's stamp color.
      const pos = part.geometry.attributes.position;
      const shades = part.geometry.attributes.normal.clone();
      for (let i = 0; i < pos.count; i++) {
        const v = pos.getY(i);
        shades.setXYZ(i, .32 + .94*v, .43 + .75*v, .46 + .56*v);
      }
      part.geometry.setAttribute("color", shades);
      part.material.vertexColors = true;
    }
    target = crown.scale.x;
    startSize = animate && previous && !reducedMotion ? previous : target;
    transition = 0;
    const {ppm, radius, fontPx, lift, limit, columns} = layout;
    orbit = createOrbit(node, leaves, {
      createCanvas, columns, limit, radius:radius * (.68/target + .32/1.45),
      font:fontPx/ppm/target, lift:lift/target,
    });
    world.add(node);
  }

  function resize(w, h) {
    if (!(w>0 && h>0) || (width === w && height === h)) return;
    width = w; height = h;
    const compact = w < 610;
    const columns = compact ? 8 : 12;
    const fontPx = compact ? Math.max(10, Math.min(13, w/30)) : Math.min(17, Math.max(13, w/87));
    // Budget both edges for a full sentence viewed at the tangent of its orbit.
    const available = Math.max(w*.5, w - fontPx*(columns+1.5)*1.2 - 20);
    const ppm = Math.min(h/4.03, available/(compact && h>w ? 3.36 : 3.84));
    // On short windows the nearest two-line note also needs room below the trunk.
    const heightLimit = Math.max(1.8, (.47*h - 2.24*fontPx - .4*ppm) / (.21*ppm + .47*h/distance));
    const radius = Math.min(2.86, heightLimit, available/(2.24*ppm));
    const lift = Math.min(1.05, Math.max(0, (h/ppm - 4.2)*.22));
    const limit = compact ? 4 : w < 960 ? 6 : 8;
    layout = {ppm, radius, fontPx, lift, limit, columns};
    camera.aspect = w/h;
    camera.fov = Math.atan(h/(2*distance*ppm))*360/Math.PI;
    camera.updateProjectionMatrix();
    build(false);
  }

  function show(tree, leaves) {
    const same = current?.tree.id === tree.id;
    // Start a newly added note at the front without resetting a manual turn.
    if (same && leaves.length > current.leaves.length) {
      time = (home - world.rotation.y) * 48000 / (2*Math.PI);
    }
    current = { tree, leaves:leaves.slice(0,100) };
    build(same);
  }

  function update(now) {
    if (!node) return false;
    const dt = last == null ? 0 : Math.max(0, Math.min(100, now - last));
    last = now;
    if (!reducedMotion) time += dt;
    transition = Math.min(1, transition + dt / 290);
    const size = target + (startSize-target) * (1-transition) ** 3;
    node.scale.setScalar(size/target);
    world.position.y = -1.09*size;
    orbit.update(camera,time);
    return !reducedMotion && (orbit.count > 0 || (transition < 1 && startSize !== target));
  }
  function rotate(delta) { world.rotation.y += delta; }
  function reset() { world.rotation.y = home; last = undefined; time = 0; }
  function dispose() { release(); current = null; }
  return { scene, camera, show, resize, rotate, reset, update, dispose };
}

module.exports = { createViewer };
