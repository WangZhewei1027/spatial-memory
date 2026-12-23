import { clone } from 'three/addons/utils/SkeletonUtils.js';

/**
 * Frees what the caller owns below `root`. A clone of a cached model
 * (`userData.sharedModel`) owns only its skeletons; the cache releases the
 * shared geometry, materials and textures with `{ shared: true }`.
 */
export function disposeTree(root, { shared = false } = {}) {
  const geometries = new Set(), materials = new Set(), textures = new Set();
  function visit(node) {
    if (!shared && node.userData?.sharedModel) {
      node.traverse(child => child.skeleton?.dispose());
      return;
    }
    if (shared) node.skeleton?.dispose();
    if (node.geometry) geometries.add(node.geometry);
    for (const material of [].concat(node.material || [])) {
      materials.add(material);
      for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
      for (const uniform of Object.values(material.uniforms || {})) if (uniform?.value?.isTexture) textures.add(uniform.value);
    }
    for (const child of node.children || []) visit(child);
  }
  if (root) visit(root);
  for (const texture of textures) {
    texture.dispose();
    // Decoded bitmaps of a cached model hold memory until closed.
    const image = shared ? texture.source?.data : null;
    if (image && typeof image.close === 'function') image.close();
  }
  materials.forEach(material => material.dispose());
  geometries.forEach(geometry => geometry.dispose());
}

/**
 * Reference-counted model templates, including loads still in flight.
 * `capacity` is how many templates the cache holds before it evicts unused
 * ones: 0 frees a model as soon as nothing uses it (an editor viewport), a
 * few keep models a phone is likely to show again. Models in use always stay.
 */
export class ModelCache {
  constructor({ load, capacity = 0, closedMessage = 'Model cache is closed' }) {
    this.load = load;
    this.capacity = capacity;
    this.closedMessage = closedMessage;
    this.items = new Map();
    this.closed = false;
  }

  /** `ready` resolves with the shared template; clone it before use. */
  acquire(url) {
    if (this.closed) throw new Error(this.closedMessage);
    let entry = this.items.get(url);
    if (!entry) {
      const created = entry = { refs: 0, usedAt: Date.now(), gltf: null, promise: null };
      created.promise = Promise.resolve().then(() => this.load(url)).then(gltf => {
        created.gltf = gltf;
        if (this.closed) {
          disposeTree(gltf.scene, { shared: true });
          throw new Error(this.closedMessage);
        }
        // Everyone may have let go while the file was still loading.
        this.trim();
        return gltf;
      }, error => {
        if (this.items.get(url) === created) this.items.delete(url);
        throw error;
      });
      this.items.set(url, created);
    }
    entry.refs++;
    entry.usedAt = Date.now();
    const current = entry;
    let released = false;
    return {
      ready: current.promise,
      release: () => {
        if (released) return;
        released = true;
        current.refs--;
        this.trim();
      },
    };
  }

  /**
   * A clone for one caller, with its skeletons. Geometry, materials and textures
   * stay shared with the cache; release the clone with `disposeTree` and `release()`.
   */
  async instance(url) {
    // A host may give `acquire` its own shape; this always uses the cache's.
    const handle = ModelCache.prototype.acquire.call(this, url);
    try {
      const gltf = await handle.ready;
      // The cache may close between the load and this caller's turn.
      if (this.closed) throw new Error(this.closedMessage);
      const object = clone(gltf.scene);
      object.userData.sharedModel = true;
      return { object, animations: gltf.animations, release: handle.release };
    } catch (error) {
      handle.release();
      throw error;
    }
  }

  /** Oldest unused templates go first; entries in use are never touched. */
  trim() {
    const idle = [...this.items].filter(([, item]) => item.refs === 0 && item.gltf).sort((a, b) => a[1].usedAt - b[1].usedAt);
    for (const [url, item] of idle) {
      if (this.items.size <= this.capacity) break;
      this.items.delete(url);
      disposeTree(item.gltf.scene, { shared: true });
    }
  }

  dispose() {
    this.closed = true;
    for (const item of this.items.values()) if (item.gltf) disposeTree(item.gltf.scene, { shared: true });
    this.items.clear();
  }
}
