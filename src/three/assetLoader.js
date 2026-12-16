// Lightweight GLB asset loader with caching, auto-normalization, and silent fallback
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const _cache = new Map();
let _loader = null;

function getLoader() {
  if (_loader) return _loader;
  _loader = new GLTFLoader();
  try {
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    _loader.setDRACOLoader(draco);
  } catch {
    /* DRACOLoader optional */
  }
  return _loader;
}

/**
 * Mark geometry, material, and textures in a cached template as shared
 * so disposeGroup() never disposes cached GLB resources.
 */
function markShared(root) {
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true;
    obj.receiveShadow = true;
    if (obj.geometry) {
      obj.geometry.userData = obj.geometry.userData || {};
      obj.geometry.userData.shared = true;
    }
    const mats = Array.isArray(obj.material) ? obj.material : (obj.material ? [obj.material] : []);
    for (const m of mats) {
      m.userData = m.userData || {};
      m.userData.shared = true;
      for (const k of ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
        if (m[k]) {
          m[k].userData = m[k].userData || {};
          m[k].userData.shared = true;
        }
      }
    }
  });
}

/**
 * Normalize a loaded GLTF scene: center X/Z at 0, place bottom at y=0,
 * and uniformly scale to targetHeight.
 */
function normalizeScene(rawScene, targetHeight, fit = 'height') {
  const wrapper = new THREE.Group();
  rawScene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rawScene);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const h = fit === 'max'
    ? Math.max(size.x, size.y, size.z, 1e-4)
    : (size.y > 1e-4 ? size.y : Math.max(size.x, size.z, 1));
  const scale = targetHeight / h;

  rawScene.scale.multiplyScalar(scale);
  rawScene.position.set(
    -center.x * scale,
    -box.min.y * scale,
    -center.z * scale,
  );
  markShared(rawScene);
  wrapper.add(rawScene);
  return wrapper;
}

/**
 * Load a GLB model, auto-normalize its height & pivot, and return a cloned Group.
 * Skinned models are cloned with their skeleton; the clips are on `group.animations`.
 * Returns null silently on 404 or network/parse error so callers can keep procedural fallbacks.
 *
 * @param {string} url
 * @param {{ targetHeight?: number, cache?: boolean, fit?: 'height'|'max' }} [opts]
 *   fit 'max' scales the longest side (not the height) to targetHeight.
 * @returns {Promise<THREE.Group|null>}
 */
export async function loadNormalizedGLB(url, { targetHeight = 1, cache = true, fit = 'height' } = {}) {
  if (!url || typeof window === 'undefined') return null;
  const cacheKey = `${url}::${targetHeight}::${fit}`;

  if (cache && _cache.has(cacheKey)) {
    const template = await _cache.get(cacheKey);
    return template ? cloneSkinned(template) : null;
  }

  const promise = new Promise((resolve) => {
    try {
      getLoader().load(
        url,
        (gltf) => {
          if (!gltf?.scene) {
            resolve(null);
            return;
          }
          const wrapper = normalizeScene(gltf.scene, targetHeight, fit);
          wrapper.animations = gltf.animations || [];
          resolve(wrapper);
        },
        undefined,
        () => resolve(null),
      );
    } catch {
      resolve(null);
    }
  });

  if (cache) _cache.set(cacheKey, promise);
  const template = await promise;
  return template ? cloneSkinned(template) : null;
}

export function clearAssetCache() {
  _cache.clear();
}
