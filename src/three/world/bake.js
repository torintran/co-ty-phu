// Merges the parts of a static model into one mesh per material, so a model built from
// 10-30 small meshes costs a few draw calls (and a few shadow-pass draw calls) per frame.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const MAP_KEYS = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap'];

/** Key that is equal for materials that look the same, so their meshes can share one draw call. */
export function materialKey(m) {
  const parts = [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness,
    m.transparent, m.opacity, m.side, m.clearcoat, m.clearcoatRoughness, m.transmission, m.flatShading,
    m.depthWrite, m.vertexColors];
  for (const k of MAP_KEYS) parts.push(m[k]?.uuid ?? '');
  return parts.join('|');
}

/**
 * Bakes `root` (and its children's transforms) into a new Group with one mesh per material.
 * Only plain, static meshes are merged; anything else (skinned or instanced meshes, lights,
 * CSS2D labels, meshes with multi-materials or morph targets) is moved across unchanged.
 * The returned group has an identity transform; root's own transform is baked into the geometry.
 * @param {THREE.Object3D} root
 * @param {{ castShadow?: boolean, receiveShadow?: boolean }} [opts] shadow flags for merged meshes;
 *   by default a merged mesh casts/receives if any of its parts did.
 */
export function bakeStatic(root, opts = {}) {
  root.updateMatrixWorld(true);
  // Bake into root's parent space, so the result can take root's place under the same parent.
  const toParent = root.parent ? new THREE.Matrix4().copy(root.parent.matrixWorld).invert() : new THREE.Matrix4();
  const rel = new THREE.Matrix4();
  const buckets = new Map();
  const keep = [];
  root.traverse((o) => {
    if (o === root) return;
    const mergeable = o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material)
      && o.geometry?.attributes?.position && !o.geometry.morphAttributes?.position && o.visible;
    if (!mergeable) {
      // plain groups are flattened; anything that draws or shows is kept as it is
      if (o.isMesh || o.isCSS2DObject || o.isLight || o.isSprite || o.isPoints || o.isLine) keep.push(o);
      return;
    }
    const key = materialKey(o.material);
    if (!buckets.has(key)) buckets.set(key, { material: o.material, geos: [], cast: false, receive: false });
    const b = buckets.get(key);
    let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    geo.morphAttributes = {};
    geo.clearGroups();
    geo.applyMatrix4(rel.multiplyMatrices(toParent, o.matrixWorld));
    b.geos.push(geo);
    b.cast ||= o.castShadow;
    b.receive ||= o.receiveShadow;
  });

  const baked = new THREE.Group();
  baked.name = root.name;
  Object.assign(baked.userData, root.userData);
  const used = new Set();
  for (const b of buckets.values()) {
    const merged = b.geos.length === 1 ? b.geos[0] : mergeGeometries(b.geos, false);
    if (b.geos.length > 1) b.geos.forEach((g) => g.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, b.material);
    m.castShadow = opts.castShadow ?? b.cast;
    m.receiveShadow = opts.receiveShadow ?? b.receive;
    baked.add(m);
    used.add(b.material);
  }
  // Objects we could not merge keep their world placement relative to root.
  for (const o of keep) {
    rel.multiplyMatrices(toParent, o.matrixWorld);
    o.parent?.remove(o);
    rel.decompose(o.position, o.quaternion, o.scale);
    baked.add(o);
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((mm) => used.add(mm));
  }
  // Free the source parts.
  root.traverse((o) => {
    if (!o.isMesh || keep.includes(o)) return;
    o.geometry?.dispose();
    if (!used.has(o.material)) o.material?.dispose?.();
  });
  return baked;
}
