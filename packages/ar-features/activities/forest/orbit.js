const { THREE } = require("#host/three");
const { layoutText, splitGraphemes } = require("#host/text");
const { colors, shapes } = require("#host/activities/forest/state");

const FONT = 34;
const TURN = Math.PI * 2;

// One camera-facing plane and one RGBA texture per visible sentence. Text is
// rasterized when a tree changes, never while the user moves the camera.
function makeNote(leaf, columns, createCanvas) {
  const canvas = createCanvas({ type:"2d", width:1, height:1 });
  const ctx = canvas.getContext("2d");
  const sentence = leaf.content.trim().replace(/\s+/g, " ");
  ctx.font = FONT + "px sans-serif";
  const measure = value => ctx.measureText(value).width;
  // Bound text measurements on the AR frame even for legacy long letters.
  const glyphs = splitGraphemes(sentence);
  const lines = layoutText(glyphs.slice(0,64).join(""), measure, FONT * columns).lines;
  const truncated = lines.length > 2 || glyphs.length > 64;
  if (truncated && lines.length >= 2) {
    lines.length = 2;
    lines[1] = splitGraphemes(lines[1]).slice(0,-1).join("") + "…";
  }
  const author = leaf.author;
  const stamp = (shapes[author.shape] || "●") + " " + Array.from(author.code || "").slice(0,8).join("");
  const width = Math.max(...lines.map(measure));
  ctx.font = "26px sans-serif";
  canvas.width = Math.ceil(Math.max(width, measure(stamp))) + 46;
  canvas.height = 64 + lines.length * 44;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0,0,w,h);
  if (ctx.beginPath) {
    const r = 22;
    ctx.beginPath();
    ctx.moveTo(r,0);
    ctx.lineTo(w-r,0); ctx.quadraticCurveTo(w,0,w,r);
    ctx.lineTo(w,h-r); ctx.quadraticCurveTo(w,h,w-r,h);
    ctx.lineTo(r,h); ctx.quadraticCurveTo(0,h,0,h-r);
    ctx.lineTo(0,r); ctx.quadraticCurveTo(0,0,r,0);
    ctx.fillStyle = "rgba(13,37,31,.89)";
    ctx.fill();
    ctx.strokeStyle = "rgba(220,245,218,.34)";
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors[author.color] || colors.jade;
  ctx.font = "26px sans-serif";
  ctx.fillText(stamp, w/2, 31);
  ctx.font = FONT + "px sans-serif";
  ctx.fillStyle = "#f6f7ed";
  lines.forEach((text, i) => ctx.fillText(text, w/2, 74 + 44*i));
  const pixels = ctx.getImageData(0,0,w,h).data;
  const texture = new THREE.DataTexture(new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength),w,h);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = true;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const material = new THREE.MeshBasicMaterial({
    map:texture, transparent:true, depthTest:true, depthWrite:false, alphaTest:.02,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w/FONT, h/FONT), material);
  mesh.name = "forest-note";
  mesh.userData.textLayout = { content:lines.join(""), author:author.code, truncated };
  const hit = mesh.raycast;
  mesh.raycast = function(ray, hits) {
    if (this.visible && this.material.opacity >= .5) hit.call(this,ray,hits);
  };
  return { mesh, w:w/FONT, h:h/FONT, point:new THREE.Vector3() };
}

// Orbits live in the tree's local space. The only camera-dependent transform
// is the facing of the text. The depth buffer handles leaves and branches.
function createOrbit(node, leaves, {
  limit = 6, columns = 10, radius = 1.45, font = .091, lift = 0,
  createCanvas = options => require("#host/device").createOffscreenCanvas(options),
} = {}) {
  const notes = [];
  for (const leaf of leaves) {
    if (notes.length >= limit) break;
    if (!leaf.author || leaf.sealed || leaf.hidden || (leaf.status && leaf.status !== "visible") ||
      typeof leaf.content !== "string" || !leaf.content.trim()) continue;
    const note = makeNote(leaf, columns, createCanvas);
    node.add(note.mesh);
    notes.push(note);
  }
  const size = node.children[0].scale.x;
  const facing = new THREE.Quaternion(), eye = new THREE.Quaternion();
  const origin = new THREE.Vector3(), scale = new THREE.Vector3();
  const sorted = notes.slice();
  function update(camera, now) {
    if (!notes.length) return;
    node.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    node.matrixWorld.decompose(origin, facing, scale);
    origin.applyMatrix4(camera.matrixWorldInverse);
    facing.invert().multiply(camera.getWorldQuaternion(eye));
    const angle = ((now || 0) % 48000) / 48000 * TURN + .48;
    const r = size * radius;
    const glyph = size * font;
    for (let i=0; i<notes.length; i++) {
      const n = notes[i], {mesh, point} = n;
      const a = angle + TURN * i / notes.length;
      mesh.position.set(r*Math.sin(a), size * (i%2 ? 1.72 + lift : .81 - lift), r*Math.cos(a));
      mesh.quaternion.copy(facing);
      mesh.scale.setScalar(glyph);
      point.copy(mesh.position).applyMatrix4(node.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      // Compare projected rectangles in camera space. Only fade the farther
      // note when two cross, never move an anchor to another screen location.
      const z = Math.max(.001, -point.z);
      n.x = point.x/z; n.y = point.y/z;
      n.halfW = .5 * n.w * glyph * scale.x / z;
      n.halfH = .5 * n.h * glyph * scale.y / z;
      n.opacity = .73 + .27 * (point.z-origin.z) / (r*scale.x);
      // Walking through the ring in AR should never cover the entire camera.
      const screenFraction = n.halfW * Math.abs(camera.projectionMatrix.elements[0]);
      if (screenFraction > .72) n.opacity *= Math.max(0, (1-screenFraction)/.28);
    }
    sorted.sort((a,b) => b.point.z-a.point.z);
    for (let i=0; i<sorted.length; i++) {
      const n = sorted[i];
      for (let j=0; j<i; j++) {
        const other = sorted[j];
        if (!other.mesh.visible || other.opacity < .25) continue;
        const gap = Math.max(Math.abs(n.x-other.x)/(n.halfW+other.halfW),
          Math.abs(n.y-other.y)/(n.halfH+other.halfH));
        n.opacity *= Math.min(1, Math.max(0, (gap-.91)*6));
      }
      n.mesh.visible = n.opacity > .07 && -n.point.z > camera.near;
      n.mesh.material.opacity = Math.min(1,n.opacity);
    }
  }
  return { update, count:notes.length };
}

module.exports = { createOrbit };
