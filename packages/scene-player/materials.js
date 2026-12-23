/** What a fade must restore: the material's own values before any scene opacity. */
export function materialRecord(material) {
  return { material, opacity: material.opacity, transparent: material.transparent, depthWrite: material.depthWrite };
}

/**
 * Fades belong to one instance. Each material is cloned once for this object;
 * geometry and textures stay shared with the cached model.
 */
export function isolateMaterials(object) {
  const clones = new Map(), records = [];
  const independent = source => {
    let material = clones.get(source);
    if (!material) {
      material = source.clone();
      clones.set(source, material);
      records.push(materialRecord(material));
    }
    return material;
  };
  object.traverse(node => {
    if (node.material) node.material = Array.isArray(node.material) ? node.material.map(independent) : independent(node.material);
  });
  return records;
}

/** A faded surface must not write depth, or it hides what is behind it. */
export function applyOpacity(records, opacity) {
  for (const original of records) {
    const transparent = original.transparent || opacity < 1;
    if (original.material.transparent !== transparent) {
      original.material.transparent = transparent;
      original.material.needsUpdate = true;
    }
    original.material.opacity = original.opacity * opacity;
    original.material.depthWrite = original.depthWrite && opacity === 1;
  }
}
