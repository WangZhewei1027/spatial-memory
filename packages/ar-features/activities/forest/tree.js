const { THREE } = require("#host/three");
const { disposeTree } = require("#host/resources");
const { createTextAsset } = require("#host/text");

const { colors: inks, shapes } = require("#host/activities/forest/state");
const up = new THREE.Vector3(0, 1, 0);
// The planting preview and saved trees share one silhouette.
const height = 1.75, green = 0x71b88e;

function batch(group, geometry, items, name) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), items.length);
  mesh.name = name;
  const matrix = new THREE.Matrix4();
  items.forEach(({ p, q, scale, color }, i) => {
    mesh.setMatrixAt(i, matrix.compose(p, q, scale));
    mesh.setColorAt(i, color);
  });
  group.add(mesh);
}

// Taper each twig from its parent joint to its tip. One draw call per wood batch.
function wood(group, pieces) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const points = geometry.attributes.position;
  for (let i = 0; i < points.count; i++) {
    if (points.getY(i) > 0) points.setXYZ(i, points.getX(i) * .68, .5, points.getZ(i) * .68);
  }
  batch(group, geometry, pieces, "branches");
}

function stick(a, b, width, color) {
  const delta = b.clone().sub(a);
  const scale = new THREE.Vector3(width, delta.length() + width * .28, width);
  return { p: a.clone().lerp(b, .5), q: new THREE.Quaternion().setFromUnitVectors(up, delta.normalize()), scale, color: new THREE.Color(color) };
}

function leafGeometry(shape) {
  const path = new THREE.Shape();
  path.moveTo(0, 0);
  if (shape === "lobed") {
    for (const [x, y] of [[-.47,.4],[-.20,.43],[-.38,.8],[-.13,.69],[0,1],[.13,.69],[.38,.8],[.20,.43],[.47,.4]]) path.lineTo(x, y);
    path.lineTo(0, 0);
  } else if (shape === "point") {
    path.quadraticCurveTo(-.55, .44, 0, 1);
    path.quadraticCurveTo(.55, .44, 0, 0);
  } else {
    path.bezierCurveTo(-.5, .35, -.48, 1, 0, 1);
    path.bezierCurveTo(.48, 1, .5, .35, 0, 0);
  }
  return new THREE.ShapeGeometry(path, 5);
}

// The real tree and the preview share a second phase of growth after flowering.
function createTree(tree, leaves, { withLabel = true } = {}) {
  const group = new THREE.Group(), crown = new THREE.Group();
  group.add(crown);
  const fullness = Math.min(1, leaves.length / 100);
  const dry = tree.wilted, growth = Math.min(1, Math.max(0, tree.growth));
  const pieces = [], glows = [], blades = { oval: [], point: [], lobed: [] };
  const spread = .78 + .17 * fullness;
  const brown = dry ? 0x8c7862 : 0x885e43;
  const phase = [...tree.id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 0) / 997 * Math.PI * 2;
  const center = new THREE.Vector3();
  const base = new THREE.Vector3(0, height * .26, 0);
  const trunk = new THREE.Vector3(.07, height * .94, 0);
  pieces.push(stick(center, base, .145, brown), stick(base, trunk, .083, brown));
  function blade(p, angle, tilt, length, color, shape) {
    const q = new THREE.Quaternion().setFromAxisAngle(up, angle);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt));
    const target = shape === "lobed" || shape === "point" ? shape : "oval";
    blades[target].push({ p, q, scale: new THREE.Vector3(length, length, length), color });
  }
  const branches = 6 + Math.floor(8 * growth + 16 * fullness), tips = [];
  for (let i = 0; i < branches; i++) {
    const t = (i + .5) / branches;
    const a = i * 2.39996 + phase;
    const radius = spread * (.55 + .45 * Math.sin(t * Math.PI));
    const joint = base.clone().lerp(trunk, t);
    const elbow = joint.clone().add(new THREE.Vector3(Math.sin(a) * radius * .51, .25, Math.cos(a) * radius * .51));
    const end = elbow.clone().add(new THREE.Vector3(Math.sin(a + .17) * radius * .47, -.32, Math.cos(a + .17) * radius * .47));
    pieces.push(stick(joint, elbow, .052, brown), stick(elbow, end, .035, 0x9a7456));
    tips.push(end);
    for (let j = 0; j < (dry ? 1 : 5); j++) {
      const tint = new THREE.Color(dry ? 0xb5904b : green).multiplyScalar(.75 + j * .11);
      blade(end, a + j * 1.25, dry ? 2.8 : .52 + .27 * j, .20 + .013 * j, tint, "oval");
    }
    if (!dry) {
      const twig = elbow.clone().add(new THREE.Vector3(Math.sin(a + .86) * .24, .16, Math.cos(a + .86) * .24));
      pieces.push(stick(elbow, twig, .024, brown));
      for (let j = 0; j < 3; j++) {
        blade(twig, a + j * 1.8, j * .58, .18, new THREE.Color(green).multiplyScalar(.7 + j * .23), "point");
      }
      // Stagger the side shoots along each bough so the crown fills from within.
      for (let k = 0; k < 3; k++) {
        const bud = Math.min(1, fullness * 3 - (k + (i * .618 % 1)) * .78);
        if (bud <= 0) break;
        const angle = a + [-1.16, .95, -.4][k];
        const origin = elbow.clone().lerp(end, [.21, .73, .48][k]);
        const shoot = origin.clone().addScaledVector(new THREE.Vector3(
          .29 * Math.sin(angle), .24 + .07 * Math.sin(i * 7 + k), .29 * Math.cos(angle)), bud);
        pieces.push(stick(origin, shoot, .023 * bud, brown));
        for (let j = 0; j < 6; j++) {
          const tint = new THREE.Color([0x529a6e, 0x92c97b, 0x449967][k]).multiplyScalar(.76 + .1 * j);
          blade(shoot, angle + j * 2.4, .37 + j * .27, (.18 + .017 * j) * bud, tint, j % 2 ? "point" : "oval");
        }
      }
    }
    if (!dry && tree.flowering) {
      for (let k = 0; k < 5; k++) blade(end, a, k * Math.PI * .4, .095, new THREE.Color(0xffe4ee), "oval");
    }
  }
  // Visible responses hold their author's stamp, including size, shape and presence.
  leaves.forEach((leaf, i) => {
    const tip = tips[i % tips.length];
    const a = phase + 2.4 * i;
    const offset = new THREE.Vector3(Math.cos(a) * .15, .08 + Math.floor(i / tips.length) * .032, Math.sin(a) * .15);
    const place = tip.clone().add(offset);
    pieces.push(stick(tip, place, .012, brown));
    const color = new THREE.Color(inks[leaf.author.color] || inks.jade);
    if (leaf.author.present) {
      color.lerp(new THREE.Color(0xffffff), .28);
      glows.push({ p: place, q: new THREE.Quaternion().setFromAxisAngle(up, a),
        scale: new THREE.Vector3(.12, .12, .12), color: new THREE.Color(0xfffabe) });
    }
    const tilt = dry ? 2.55 : .4 + (i % 4) * .45;
    blade(place, a, tilt, .16 + leaf.size * .049, color, leaf.author.shape);
  });
  wood(crown, pieces);
  if (glows.length) batch(crown, new THREE.RingGeometry(.83, 1, 14), glows, "presence");
  for (const [shape, items] of Object.entries(blades)) if (items.length) batch(crown, leafGeometry(shape), items, shape);
  const size = .65 + .58 * growth + .22 * fullness;
  crown.scale.setScalar(size);
  const title = [...tree.title];
  const name = title.length > 10 ? title.slice(0, 9).join("") + "…" : tree.title;
  const stamp = shapes[tree.author.shape] + " " + tree.author.code;
  const label = withLabel ? createTextAsset(stamp + "  " + name,
    { background_color: dry ? "#613e29" : "#183d2c", text_size: 1.15,
      text_color: tree.author.present ? "#ffffff" : inks[tree.author.color] }) : null;
  if (label) {
    label.position.y = new THREE.Box3().setFromObject(crown).max.y + .31;
    group.add(label);
  }
  return { node: group, crown, label };
}

function disposeForestNode(node) {
  node.traverse(child => { if (child.isInstancedMesh) child.dispose(); });
  disposeTree(node);
}

module.exports = { createTree, disposeForestNode };
