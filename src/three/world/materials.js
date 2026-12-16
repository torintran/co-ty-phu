// Shared textures and materials (PBR textures, tile art preload, material helpers, disposal).
import * as THREE from 'three';
import { INDUSTRIES } from '../../data/tiles.js';
import { makeCanvas } from './canvas.js';

// ---------- 外部贴图（public/textures）----------
export const TEX = Object.create(null);

export const TEX_FILES = {
  ground: 'ground.png',
  board_felt: 'board_felt.png',
  board_rim: 'board_rim.png',
  tile_base: 'tile_base.png',
  tower_glass: 'tower_glass.png',
  hq_cladding: 'hq_cladding.png',
  mat_plastic: 'mat_plastic.png',
  mat_metal: 'mat_metal.png',
  mat_felt: 'mat_felt.png',
  mat_wood: 'mat_wood.png',
  mat_panel: 'mat_panel.png',
  mat_rubber: 'mat_rubber.png',
  mat_tech: 'mat_tech.png',
  // 行业建筑立面（与地块行业对应）
  bld_agriculture: 'buildings/facade_agriculture.jpg',
  bld_ecommerce: 'buildings/facade_ecommerce.jpg',
  bld_culture: 'buildings/facade_culture.jpg',
  bld_energy: 'buildings/facade_energy.jpg',
  bld_biotech: 'buildings/facade_biotech.jpg',
  bld_semiconductor: 'buildings/facade_semiconductor.jpg',
  bld_ai: 'buildings/facade_ai.jpg',
  bld_fintech: 'buildings/facade_fintech.jpg',
  bld_landmark: 'buildings/facade_landmark.jpg',
  bld_roof: 'buildings/facade_roof.jpg',
};

/** 行业 → 建筑贴图键 */
export const BLD_TEX_KEY = {
  agriculture: 'bld_agriculture',
  ecommerce: 'bld_ecommerce',
  culture: 'bld_culture',
  energy: 'bld_energy',
  biotech: 'bld_biotech',
  semiconductor: 'bld_semiconductor',
  ai: 'bld_ai',
  fintech: 'bld_fintech',
};

/** 预加载全部 PBR 贴图；失败时对应键保持 undefined，材质回退纯色 */
export function preloadTextures() {
  const loader = new THREE.TextureLoader();
  const maxAniso = 8;
  return Promise.all([
    ...Object.entries(TEX_FILES).map(([key, file]) =>
      new Promise((resolve) => {
        loader.load(
          `/textures/${file}`,
          (tex) => {
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.anisotropy = maxAniso;
            tex.userData.shared = true;
            TEX[key] = tex;
            resolve();
          },
          undefined,
          () => { console.warn(`[textures] missing ${file}`); resolve(); }
        );
      }),
    ),
    preloadTileArt(),
  ]);
}

// ---------- 地砖艺术面（行业/特殊格）----------
export const TILE_ART = Object.create(null);

export const TILE_ART_FILES = {
  agriculture: 'tiles/ind_agriculture.jpg',
  ecommerce: 'tiles/ind_ecommerce.jpg',
  culture: 'tiles/ind_culture.jpg',
  energy: 'tiles/ind_energy.jpg',
  biotech: 'tiles/ind_biotech.jpg',
  semiconductor: 'tiles/ind_semiconductor.jpg',
  ai: 'tiles/ind_ai.jpg',
  fintech: 'tiles/ind_fintech.jpg',
  railroad: 'tiles/special_railroad.jpg',
  utility: 'tiles/special_utility.jpg',
  go: 'tiles/special_go.jpg',
  jail: 'tiles/special_jail.jpg',
  parking: 'tiles/special_parking.jpg',
  gotojail: 'tiles/special_gotojail.jpg',
  chance: 'tiles/special_chance.jpg',
  chest: 'tiles/special_chest.jpg',
  tax: 'tiles/special_tax.jpg',
};

/** 预加载地砖艺术贴图 */
export function preloadTileArt() {
  const loader = new THREE.TextureLoader();
  return Promise.all(Object.entries(TILE_ART_FILES).map(([key, file]) =>
    new Promise((resolve) => {
      loader.load(
        `/textures/${file}`,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
          tex.anisotropy = 8;
          tex.userData.shared = true;
          TILE_ART[key] = tex;
          resolve();
        },
        undefined,
        () => { console.warn(`[tile-art] missing ${file}`); resolve(); },
      );
    }),
  ));
}

export function resolveGroup(colorKey, groups = INDUSTRIES) {
  if (!colorKey) return null;
  return groups?.[colorKey] || INDUSTRIES[colorKey] || null;
}

export function tileArtKey(t, groups = INDUSTRIES) {
  if (!t) return null;
  if (t.type === 'property') {
    const grp = resolveGroup(t.color, groups);
    const key = grp?.facadeKey || t.color;
    return TILE_ART_FILES[key] ? key : null;
  }
  if (t.type === 'railroad') return 'railroad';
  if (t.type === 'utility') return 'utility';
  return TILE_ART_FILES[t.type] ? t.type : null;
}

/** 克隆一份可独立 UV 的贴图（可安全 dispose；共享底图不会被释放） */
export function texClone(key, repeatX = 1, repeatY = 1, offsetX = 0, offsetY = 0) {
  const src = TEX[key];
  if (!src) return null;
  const t = src.clone();
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = src.anisotropy;
  t.repeat.set(repeatX, repeatY);
  t.offset.set(offsetX, offsetY);
  t.needsUpdate = true;
  t.userData.shared = false;
  return t;
}

/** 标准带贴图材质；map 可 tint（map × color）。无贴图时退回纯色 */
export function stdMat(key, {
  color = 0xffffff,
  roughness = 0.55,
  metalness = 0.1,
  repeat = 1,
  repeatY = null,
  offsetX = null,
  offsetY = null,
  emissive = 0x000000,
  emissiveIntensity = 0,
  useAsEmissiveMap = false,
} = {}) {
  const ox = offsetX == null ? Math.random() * 0.35 : offsetX;
  const oy = offsetY == null ? Math.random() * 0.35 : offsetY;
  const map = texClone(key, repeat, repeatY ?? repeat, ox, oy);
  return new THREE.MeshStandardMaterial({
    map: map || undefined,
    color: map ? color : color,
    roughness,
    metalness,
    emissive,
    emissiveMap: useAsEmissiveMap && map ? map : undefined,
    emissiveIntensity,
  });
}

/**
 * 建筑立面材质：优先行业 facade 贴图，否则通用幕墙 / 程序化窗
 * @param {number} rows 纵向重复
 * @param {number} [litRatio=0.55]
 * @param {string|null} [industry] 行业键
 * @param {{ landmark?: boolean }} [opts]
 */
export function towerMat(rows, litRatio = 0.55, industry = null, opts = {}) {
  const grp = resolveGroup(industry, opts.groups);
  const facadeKey = grp?.facadeKey || industry;
  const indKey = facadeKey && BLD_TEX_KEY[facadeKey];
  const prefer = opts.landmark
    ? (TEX.bld_landmark ? 'bld_landmark' : indKey)
    : indKey;
  const tryKeys = [prefer, 'tower_glass', 'hq_cladding'].filter(Boolean);
  let map = null;
  let usedKey = null;
  for (const k of tryKeys) {
    map = texClone(k, 1, Math.max(0.55, rows / 8), Math.random() * 0.2, Math.random() * 0.15);
    if (map) { usedKey = k; break; }
  }
  const accent = grp?.hex ?? 0xffc766;
  if (map) {
    return new THREE.MeshStandardMaterial({
      map,
      color: 0xffffff,
      emissive: accent,
      emissiveMap: map,
      emissiveIntensity: usedKey?.startsWith('bld_') ? 0.22 + litRatio * 0.12 : 0.5 + litRatio * 0.15,
      roughness: usedKey?.startsWith('bld_') ? 0.42 : 0.3,
      metalness: usedKey?.startsWith('bld_') ? 0.28 : 0.4,
    });
  }
  const tex = towerTexture(rows, litRatio, industry, opts.groups);
  return new THREE.MeshStandardMaterial({
    map: tex,
    emissive: accent,
    emissiveMap: tex,
    emissiveIntensity: 0.45,
    roughness: 0.35,
    metalness: 0.3,
  });
}

/** 屋顶材质 */
export function roofMat(industry = null, groups = INDUSTRIES) {
  const map = texClone('bld_roof', 1, 1, 0, 0) || texClone('mat_panel', 2, 2, 0, 0);
  const col = resolveGroup(industry, groups)?.hex ?? 0x555555;
  return new THREE.MeshStandardMaterial({
    map: map || undefined,
    color: map ? 0xffffff : col,
    roughness: 0.7,
    metalness: 0.25,
    emissive: col,
    emissiveIntensity: 0.08,
  });
}

/** 释放 Group 内全部几何体/材质/贴图，防止 GPU 显存泄漏（共享资源不释放） */
export function disposeGroup(g) {
  if (!g) return;
  g.traverse(o => {
    if (o.geometry && !o.geometry.userData?.shared) o.geometry.dispose();
    if (o.material) {
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.userData?.shared) continue;
        if (m.map && !m.map.userData?.shared) m.map.dispose();
        if (m.emissiveMap && m.emissiveMap !== m.map && !m.emissiveMap.userData?.shared) m.emissiveMap.dispose();
        m.dispose();
      }
    }
  });
}

/** 程序化幕墙（无外部贴图时）；可带行业主色 */
export function towerTexture(rows, litRatio = 0.55, industry = null, groups = INDUSTRIES) {
  const [c, ctx] = makeCanvas(64, 32 * rows);
  const hex = resolveGroup(industry, groups)?.hex ?? 0x223549;
  const r0 = (hex >> 16) & 255;
  const g0 = (hex >> 8) & 255;
  const b0 = hex & 255;
  ctx.fillStyle = `rgb(${Math.floor(r0 * 0.22)},${Math.floor(g0 * 0.25)},${Math.floor(b0 * 0.32 + 40)})`;
  ctx.fillRect(0, 0, c.width, c.height);
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < 4; col++) {
      const lit = Math.random() < litRatio;
      ctx.fillStyle = lit
        ? `rgb(${Math.min(255, r0 + 80)},${Math.min(255, g0 + 90)},${Math.min(255, b0 + 40)})`
        : `rgb(${Math.floor(r0 * 0.35)},${Math.floor(g0 * 0.4)},${Math.floor(b0 * 0.45 + 30)})`;
      ctx.fillRect(6 + col * 14, 6 + r * 32, 9, 14);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
