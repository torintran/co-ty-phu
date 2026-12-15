// Three.js 3D 世界：棋盘、棋子、摩天楼、公司总部、骰子、智能镜头、生活区、场景弹幕
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TILES, INDUSTRIES, LIVING_ZONES, JAIL_INDEX, formatMoney } from '../data/tiles.js';
import { setActiveCurrency } from '../data/currency.js';
import { L } from '../i18n/index.js';
import { soundManager } from '../audio.js';
import { handUI, preloadCardTextures } from '../ui/handUI.js';
import { loadNormalizedGLB } from './assetLoader.js';

export { preloadCardTextures };

// ---------- 外部贴图（public/textures）----------
const TEX = Object.create(null);
const TEX_FILES = {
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
const BLD_TEX_KEY = {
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
const TILE_ART = Object.create(null);
const TILE_ART_FILES = {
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

function resolveGroup(colorKey, groups = INDUSTRIES) {
  if (!colorKey) return null;
  return groups?.[colorKey] || INDUSTRIES[colorKey] || null;
}

function tileArtKey(t, groups = INDUSTRIES) {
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
function texClone(key, repeatX = 1, repeatY = 1, offsetX = 0, offsetY = 0) {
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
function stdMat(key, {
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
function towerMat(rows, litRatio = 0.55, industry = null, opts = {}) {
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
function roofMat(industry = null, groups = INDUSTRIES) {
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
function disposeGroup(g) {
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

export const MAX_PLAYERS = 34;

// 34 色：前 8 色高对比度固定（2~8 人好友局辨识度极佳），其余按黄金角 hue 生成
function buildColors() {
  const fixed = [
    [0xef4444, '#ef4444'], // Red
    [0x3b82f6, '#3b82f6'], // Blue
    [0xeab308, '#eab308'], // Gold
    [0x22c55e, '#22c55e'], // Green
    [0xa855f7, '#a855f7'], // Purple
    [0x06b6d4, '#06b6d4'], // Cyan
    [0xf97316, '#f97316'], // Orange
    [0xec4899, '#ec4899'], // Pink
  ];
  const hex = [], css = [];
  for (let i = 0; i < MAX_PLAYERS; i++) {
    if (i < fixed.length) { hex.push(fixed[i][0]); css.push(fixed[i][1]); continue; }
    const hue = (i * 137.508) % 360;
    const c = new THREE.Color(`hsl(${hue.toFixed(1)}, 68%, 55%)`);
    hex.push(c.getHex());
    css.push(`#${c.getHexString()}`);
  }
  return { hex, css };
}
const _colors = buildColors();
export const PLAYER_COLORS = _colors.hex;
export const PLAYER_COLORS_CSS = _colors.css;
const TOKEN_LABELS = [
  ['Xe Máy', 'Motorbike'],
  ['Siêu Xe', 'Sports Car'],
  ['Nón Lá', 'Conical Hat'],
  ['Thuyền Rồng', 'Dragon Boat'],
  ['Tàu Cao Tốc', 'Bullet Train'],
  ['Máy Bay', 'Jet Plane'],
  ['Robot AI', 'AI Robot'],
  ['Cún Cưng', 'Shiba Pup'],
];
export const TOKEN_NAMES = new Proxy(TOKEN_LABELS, {
  get(target, prop) {
    if (typeof prop === 'string' && /^\d+$/.test(prop)) {
      const pair = target[Number(prop)];
      return pair ? L(pair[0], pair[1]) : undefined;
    }
    if (prop === 'map') {
      return (fn) => target.map((pair, i) => fn(L(pair[0], pair[1]), i));
    }
    return Reflect.get(target, prop);
  },
});

const HALF = 10;
const TILE = 2;
const TILE_H = 0.35;
const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

export function tilePosition(i) {
  i = ((i % 40) + 40) % 40;
  if (i <= 10) return new THREE.Vector3(HALF - TILE * i, TILE_H, HALF);
  if (i <= 20) return new THREE.Vector3(-HALF, TILE_H, HALF - TILE * (i - 10));
  if (i <= 30) return new THREE.Vector3(-HALF + TILE * (i - 20), TILE_H, -HALF);
  return new THREE.Vector3(HALF, TILE_H, -HALF + TILE * (i - 30));
}

/** 棋子槽位：≤6 人用 2×3；7~8 人用紧凑 2×4；更多人用动态网格 */
function slotLayout(count) {
  if (count <= 6) return { cols: 2, rows: 3, span: 0.95 };
  if (count <= 8) return { cols: 2, rows: 4, span: 1.05 };
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return { cols, rows, span: 1.62 };
}

function tokenSlot(i, playerId, count = 6) {
  const p = tilePosition(i);
  const { cols, rows, span } = slotLayout(count);
  const col = playerId % cols;
  const row = Math.floor(playerId / cols) % rows;
  p.x += (col - (cols - 1) / 2) * (span / cols) * 2;
  p.z += (row - (rows - 1) / 2) * (span / rows) * 2;
  p.y = TILE_H + 0.02;
  return p;
}

/** 人数对应的棋子缩放（7~8 人 0.86 倍，34 人约 0.5 倍） */
function tokenScale(count) {
  if (count <= 6) return 1;
  if (count <= 8) return 0.86;
  return Math.max(0.45, Math.min(1, 3.4 / slotLayout(count).cols));
}

function tileFrame(i) {
  if (i <= 10)      return { dir: new THREE.Vector3(0, 0, -1), tan: new THREE.Vector3(1, 0, 0) };
  if (i <= 20)      return { dir: new THREE.Vector3(1, 0, 0),  tan: new THREE.Vector3(0, 0, 1) };
  if (i <= 30)      return { dir: new THREE.Vector3(0, 0, 1),  tan: new THREE.Vector3(1, 0, 0) };
  return                   { dir: new THREE.Vector3(-1, 0, 0), tan: new THREE.Vector3(0, 0, 1) };
}

function makeCanvas(w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

const CANVAS_FONT = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif';

function resolveTileIcon(t, idx = -1, groups = INDUSTRIES) {
  const name = t?.name || '';
  if (t.type === 'property') return resolveGroup(t.color, groups)?.icon || '🏢';
  if (t.type === 'railroad') {
    if (/vũ trụ|space/i.test(name)) return '🚀';
    if (idx === 15 || idx === 35 || /sân bay|airport|nội bài|tân sơn nhất|narita|kansai|heathrow|cdg/i.test(name)) return '✈️';
    if (idx === 25 || /cảng|port|hải phòng|rotterdam|haneda/i.test(name)) return '🚢';
    return '🚄';
  }
  if (t.type === 'utility') {
    if (/điện lực|evn|power|grid/i.test(name)) return '⚡';
    return (idx === 12 || /đám mây|cloud|5g/i.test(name)) ? '☁️' : '⚡';
  }
  return ({
    go: '💰', jail: '⚖️', parking: '🏝️', gotojail: '🚨',
    chance: '🌪️', chest: '⚠️', tax: '💸', lottery: '🎰', hospital: '🏥',
  })[t.type] || '⬜';
}

function wrapCanvasText(ctx, text, maxWidth, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const next = `${cur} ${words[i]}`;
    if (ctx.measureText(next).width <= maxWidth) {
      cur = next;
    } else {
      lines.push(cur);
      cur = words[i];
      if (lines.length >= maxLines - 1) {
        if (i < words.length - 1) cur = [cur, ...words.slice(i + 1)].join(' ');
        break;
      }
    }
  }
  lines.push(cur);
  return lines.slice(0, maxLines);
}

/**
 * 地砖顶面贴图（512×512 高清烘焙：艺术底图 + 区域色顶栏 + 底部渐变遮罩 + 清晰越南语/英语名称与价格）
 * @param {object} t
 * @param {number} [idx=-1]
 * @param {object} [groups=INDUSTRIES]
 */
function makeTileTopTexture(t, idx = -1, groups = INDUSTRIES) {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  const key = tileArtKey(t, groups);
  const art = key ? TILE_ART[key] : null;
  const img = art?.image;
  const grp = t?.type === 'property' ? resolveGroup(t.color, groups) : null;
  const icon = resolveTileIcon(t, idx, groups);
  const name = t?.name || '';

  let sub = '';
  if (t?.type === 'property' || t?.type === 'railroad' || t?.type === 'utility') {
    sub = formatMoney(t.price);
  } else if (t?.type === 'tax') {
    sub = formatMoney(t.amount);
  }

  // 1. Base art or clean fallback
  if (img && img.width) {
    ctx.drawImage(img, 0, 0, S, S);
  } else {
    ctx.fillStyle = '#1b2c42';
    ctx.fillRect(0, 0, S, S);
  }

  // 2. Top color header bar (properties) or subtle icon medallion (special tiles)
  if (grp) {
    ctx.fillStyle = grp.css || '#556677';
    ctx.fillRect(10, 10, S - 20, 88);
    // Subtle top sheen
    const sheen = ctx.createLinearGradient(0, 10, 0, 98);
    sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = sheen;
    ctx.fillRect(10, 10, S - 20, 88);
    // Divider line
    ctx.fillStyle = 'rgba(248, 212, 108, 0.75)';
    ctx.fillRect(10, 96, S - 20, 4);
    // Group icon in header
    ctx.font = '52px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, S / 2, 56);
  } else {
    // Dark translucent medallion for special tile icon
    ctx.save();
    ctx.fillStyle = 'rgba(10, 18, 32, 0.72)';
    ctx.strokeStyle = 'rgba(248, 212, 108, 0.7)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(S / 2, 118, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.font = '60px "Segoe UI Emoji", "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(icon, S / 2, 122);
    ctx.restore();
  }

  // 3. Bottom dark gradient scrim for crisp Vietnamese/English readability
  const scrimTop = sub ? 215 : 250;
  const grad = ctx.createLinearGradient(0, scrimTop, 0, S - 8);
  grad.addColorStop(0, 'rgba(8, 16, 28, 0)');
  grad.addColorStop(0.32, 'rgba(8, 16, 28, 0.78)');
  grad.addColorStop(1, 'rgba(8, 16, 28, 0.94)');
  ctx.fillStyle = grad;
  ctx.fillRect(10, scrimTop, S - 20, S - 10 - scrimTop);

  // 4. Tile name (auto-wrapped up to 2 lines, dynamically sized for long names)
  const maxTextW = S - 52;
  let fontSize = name.length > 18 ? 36 : 42;
  ctx.font = `800 ${fontSize}px ${CANVAS_FONT}`;
  let lines = wrapCanvasText(ctx, name, maxTextW, 2);
  if (lines.some((ln) => ctx.measureText(ln).width > maxTextW)) {
    fontSize = 32;
    ctx.font = `800 ${fontSize}px ${CANVAS_FONT}`;
    lines = wrapCanvasText(ctx, name, maxTextW, 2);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(4, 10, 20, 0.85)';
  ctx.lineWidth = 8;
  ctx.fillStyle = '#ffffff';

  const lineH = Math.round(fontSize * 1.18);
  const blockCenterY = sub
    ? (lines.length === 1 ? 378 : 356)
    : (lines.length === 1 ? 416 : 394);
  const startY = blockCenterY - ((lines.length - 1) * lineH) / 2;

  lines.forEach((ln, li) => {
    const y = startY + li * lineH;
    ctx.strokeText(ln, S / 2, y, maxTextW);
    ctx.fillText(ln, S / 2, y, maxTextW);
  });

  // 5. Price / Tax badge at bottom
  if (sub) {
    ctx.font = `800 40px ${CANVAS_FONT}`;
    ctx.strokeStyle = 'rgba(4, 10, 20, 0.9)';
    ctx.lineWidth = 7;
    ctx.fillStyle = '#f8d46c';
    ctx.strokeText(sub, S / 2, 456, maxTextW);
    ctx.fillText(sub, S / 2, 456, maxTextW);
  }

  // 6. Crisp gold outer border
  ctx.strokeStyle = 'rgba(240, 199, 94, 0.55)';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, S - 16, S - 16);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function diceFaceTexture(v) {
  const [c, ctx] = makeCanvas(128, 128);
  ctx.fillStyle = '#fdfdfd';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = (v === 1 || v === 4) ? '#c0392b' : '#222';
  const P = { 1: [[64, 64]], 2: [[36, 36], [92, 92]], 3: [[32, 32], [64, 64], [96, 96]], 4: [[36, 36], [92, 36], [36, 92], [92, 92]], 5: [[32, 32], [96, 32], [64, 64], [32, 96], [96, 96]], 6: [[36, 30], [92, 30], [36, 64], [92, 64], [36, 98], [92, 98]] }[v];
  for (const [x, y] of P) { ctx.beginPath(); ctx.arc(x, y, v === 1 ? 18 : 12, 0, Math.PI * 2); ctx.fill(); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const DICE_FACE_VALUES = [2, 5, 1, 6, 3, 4];
function diceQuaternionFor(v) {
  const q = new THREE.Quaternion();
  switch (v) {
    case 1: q.identity(); break;
    case 6: q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI); break;
    case 2: q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2); break;
    case 5: q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2); break;
    case 3: q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2); break;
    case 4: q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2); break;
  }
  const spin = new THREE.Quaternion().setFromAxisAngle(UP, Math.random() * Math.PI * 2);
  return spin.multiply(q);
}

/** 程序化幕墙（无外部贴图时）；可带行业主色 */
function towerTexture(rows, litRatio = 0.55, industry = null, groups = INDUSTRIES) {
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

/**
 * 按行业/区域生成建筑几何（等级 1~4 普通楼；5 地标，支持 landmarkKind 定制轮廓）
 * @returns {THREE.Group}
 */
function buildIndustryHouse(industry, level, cx, cz, { groups = INDUSTRIES, landmarkKind = null } = {}) {
  const g = new THREE.Group();
  const grp = resolveGroup(industry, groups);
  const ind = grp?.facadeKey || industry || 'fintech';
  const body = towerMat(3 + level * 2, 0.5 + level * 0.05, industry || ind, { landmark: level >= 5, groups });
  const roof = roofMat(industry || ind, groups);
  const accent = grp?.hex ?? INDUSTRIES[ind]?.hex ?? 0x888888;

  const addBox = (w, h, d, y, mat, ox = 0, oz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(cx + ox, TILE_H + y, cz + oz);
    m.castShadow = true;
    g.add(m);
    return m;
  };

  if (level >= 5) {
    const spireMat = new THREE.MeshStandardMaterial({
      color: accent, emissive: accent, emissiveIntensity: 0.85, metalness: 0.6, roughness: 0.25,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf0c75e, emissive: 0xc9962a, emissiveIntensity: 0.45, metalness: 0.72, roughness: 0.22,
    });

    if (landmarkKind === 'spire') {
      // Landmark 81: clustered tapered glass skyscraper with luminous crown spire
      addBox(0.72, 0.9, 0.72, 0.45, body);
      addBox(0.54, 1.55, 0.54, 0.775, body);
      addBox(0.34, 2.15, 0.34, 1.075, body);
      addBox(0.22, 1.25, 0.22, 0.625, towerMat(8, 0.6, industry || ind, { groups }), 0.3, 0.18);
      addBox(0.22, 1.05, 0.22, 0.525, towerMat(8, 0.6, industry || ind, { groups }), -0.28, -0.18);
      const needle = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.72, 8), goldMat);
      needle.position.set(cx, TILE_H + 2.5, cz);
      g.add(needle);
      return g;
    }

    if (landmarkKind === 'bridge') {
      // Golden Bridge / Dragon Bridge: twin stone pillars + arched golden deck + glowing arch
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.72, metalness: 0.12 });
      addBox(0.22, 0.72, 0.28, 0.36, pillarMat, -0.42, 0);
      addBox(0.22, 0.72, 0.28, 0.36, pillarMat, 0.42, 0);
      addBox(1.24, 0.12, 0.36, 0.74, goldMat);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 10, 24, Math.PI), spireMat);
      arch.position.set(cx, TILE_H + 0.78, cz);
      g.add(arch);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), goldMat);
      crown.position.set(cx, TILE_H + 1.26, cz);
      g.add(crown);
      return g;
    }

    if (landmarkKind === 'pagoda') {
      // Tiered Vietnamese pagoda: 3 flared roofs + golden finial
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4e3c1, roughness: 0.7, metalness: 0.08 });
      const tileRoofMat = new THREE.MeshStandardMaterial({
        color: 0xa82828, emissive: 0x3b0c0c, emissiveIntensity: 0.25, roughness: 0.48, metalness: 0.2,
      });
      const tiers = [
        { w: 0.78, h: 0.36, rw: 0.68, y: 0.18 },
        { w: 0.58, h: 0.32, rw: 0.52, y: 0.64 },
        { w: 0.4, h: 0.28, rw: 0.38, y: 1.06 },
      ];
      for (const tier of tiers) {
        addBox(tier.w, tier.h, tier.w, tier.y, wallMat);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(tier.rw, 0.22, 4), tileRoofMat);
        cap.position.set(cx, TILE_H + tier.y + tier.h / 2 + 0.1, cz);
        cap.rotation.y = Math.PI / 4;
        cap.castShadow = true;
        g.add(cap);
      }
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.32, 8), goldMat);
      finial.position.set(cx, TILE_H + 1.54, cz);
      g.add(finial);
      return g;
    }

    if (landmarkKind === 'mountain') {
      // Fansipan peak: layered stone mountain + mist cap + summit beacon
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x4b634e, roughness: 0.85, metalness: 0.05 });
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaf4ff, roughness: 0.5, metalness: 0.05 });
      const peak = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.55, 7), rockMat);
      peak.position.set(cx, TILE_H + 0.78, cz);
      peak.castShadow = true;
      g.add(peak);
      const subPeak = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 6), rockMat);
      subPeak.position.set(cx + 0.34, TILE_H + 0.48, cz + 0.22);
      subPeak.castShadow = true;
      g.add(subPeak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 7), snowMat);
      cap.position.set(cx, TILE_H + 1.32, cz);
      g.add(cap);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 6), goldMat);
      pole.position.set(cx, TILE_H + 1.72, cz);
      g.add(pole);
      return g;
    }

    if (landmarkKind === 'bay' || landmarkKind === 'resort') {
      // Coastal resort / Ha Long Bay landmark: turquoise lagoon plinth + twin curved towers + glowing crown
      const waterMat = new THREE.MeshStandardMaterial({
        color: 0x16a3b8, emissive: 0x0a4d5c, emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.4,
      });
      const lagoon = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.12, 20), waterMat);
      lagoon.position.set(cx, TILE_H + 0.06, cz);
      g.add(lagoon);
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.45, 14), body);
      t1.position.set(cx - 0.18, TILE_H + 0.82, cz - 0.08);
      t1.castShadow = true;
      g.add(t1);
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.05, 14), body);
      t2.position.set(cx + 0.24, TILE_H + 0.62, cz + 0.14);
      t2.castShadow = true;
      g.add(t2);
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 20), goldMat);
      crown.rotation.x = Math.PI / 2;
      crown.position.set(cx - 0.18, TILE_H + 1.6, cz - 0.08);
      g.add(crown);
      return g;
    }

    if (landmarkKind === 'lantern') {
      // Hoi An heritage pavilion + glowing lantern orb
      addBox(0.7, 0.9, 0.7, 0.45, body);
      const eaves = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.35, 4), roof);
      eaves.position.set(cx, TILE_H + 1.08, cz);
      eaves.rotation.y = Math.PI / 4;
      g.add(eaves);
      const lantern = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 14, 12),
        new THREE.MeshStandardMaterial({ color: 0xff9f1c, emissive: 0xff6b00, emissiveIntensity: 1.15, roughness: 0.3 })
      );
      lantern.position.set(cx, TILE_H + 1.52, cz);
      g.add(lantern);
      return g;
    }

    // 默认地标：主塔 + 副楼 + 行业特色顶饰
    addBox(0.62, 1.9, 0.62, 0.95, body);
    addBox(0.34, 0.95, 0.34, 0.48, towerMat(8, 0.55, industry || ind, { groups }), 0.4, 0.28);
    addBox(0.68, 0.07, 0.68, 1.94, roof);
    if (ind === 'energy') {
      // 风机式顶
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.55, 8), spireMat);
      pole.position.set(cx, TILE_H + 2.2, cz);
      g.add(pole);
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.08), spireMat);
        blade.position.set(cx, TILE_H + 2.42, cz);
        blade.rotation.z = (i / 3) * Math.PI * 2;
        g.add(blade);
      }
    } else if (ind === 'agriculture') {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0xa8e6cf, transparent: true, opacity: 0.55, metalness: 0.1, roughness: 0.2,
        }),
      );
      dome.position.set(cx, TILE_H + 1.95, cz);
      g.add(dome);
    } else if (ind === 'ai' || ind === 'semiconductor') {
      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16),
        spireMat,
      );
      dish.position.set(cx, TILE_H + 2.0, cz);
      g.add(dish);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), spireMat);
      ant.position.set(cx, TILE_H + 2.25, cz);
      g.add(ant);
    } else if (ind === 'fintech') {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 8), spireMat);
      cone.position.set(cx, TILE_H + 2.2, cz);
      g.add(cone);
    } else if (ind === 'culture') {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.18, 0.08),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.1 }),
      );
      sign.position.set(cx, TILE_H + 2.05, cz);
      g.add(sign);
    } else if (ind === 'biotech') {
      const helix = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 16), spireMat);
      helix.position.set(cx, TILE_H + 2.1, cz);
      helix.rotation.x = Math.PI / 2;
      g.add(helix);
    } else {
      // ecommerce 等：箱型屋顶 + 灯塔
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.4, 8), spireMat);
      light.position.set(cx, TILE_H + 2.15, cz);
      g.add(light);
    }
    return g;
  }

  // Lv1~4：行业造型差异
  const h = 0.38 + 0.34 * (level - 1);
  switch (ind) {
    case 'agriculture': {
      // 宽基温室仓
      addBox(0.72, h * 0.85, 0.5, (h * 0.85) / 2, body);
      addBox(0.78, 0.05, 0.56, h * 0.85 + 0.03, roof);
      // 小烟囱
      const ch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.06, 0.22, 8),
        new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 }),
      );
      ch.position.set(cx + 0.2, TILE_H + h * 0.85 + 0.14, cz);
      g.add(ch);
      break;
    }
    case 'ecommerce': {
      // 扁宽物流仓 + 装卸台
      addBox(0.7, h * 0.75, 0.48, (h * 0.75) / 2, body);
      addBox(0.35, 0.12, 0.28, 0.08, roofMat(ind), 0.42, 0);
      addBox(0.74, 0.05, 0.52, h * 0.75 + 0.03, roof);
      break;
    }
    case 'energy': {
      // 高塔 + 侧翼太阳能板
      addBox(0.42, h * 1.15, 0.42, (h * 1.15) / 2, body);
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.04, 0.28),
        new THREE.MeshStandardMaterial({
          color: 0x1a3a6a, emissive: 0x0a2040, emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.2,
        }),
      );
      panel.position.set(cx + 0.38, TILE_H + h * 0.55, cz);
      panel.rotation.z = -0.35;
      g.add(panel);
      addBox(0.46, 0.05, 0.46, h * 1.15 + 0.03, roof);
      break;
    }
    case 'biotech': {
      // 圆柱实验室 + 方楼
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.3, h, 16),
        body,
      );
      cyl.position.set(cx - 0.12, TILE_H + h / 2, cz);
      cyl.castShadow = true;
      g.add(cyl);
      addBox(0.32, h * 0.7, 0.32, (h * 0.7) / 2, towerMat(4 + level, 0.45, ind), 0.28, 0.1);
      break;
    }
    case 'semiconductor': {
      // 扁平洁净厂房
      addBox(0.75, h * 0.65, 0.55, (h * 0.65) / 2, body);
      addBox(0.28, h * 0.95, 0.28, (h * 0.95) / 2, towerMat(5 + level, 0.4, ind), -0.22, -0.15);
      addBox(0.8, 0.05, 0.6, h * 0.65 + 0.03, roof);
      break;
    }
    case 'ai': {
      // 倾斜数据中心塔
      const tower = addBox(0.5, h, 0.5, h / 2, body);
      tower.rotation.y = 0.2;
      addBox(0.3, h * 0.55, 0.3, (h * 0.55) / 2, towerMat(4 + level, 0.6, ind), 0.32, 0.2);
      addBox(0.54, 0.06, 0.54, h + 0.03, roof);
      break;
    }
    case 'fintech': {
      // 经典摩天细塔
      addBox(0.48, h * 1.1, 0.48, (h * 1.1) / 2, body);
      addBox(0.52, 0.06, 0.52, h * 1.1 + 0.03, roof);
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.08, 0.2 + level * 0.04, 6),
        new THREE.MeshStandardMaterial({ color: accent, metalness: 0.7, roughness: 0.25, emissive: accent, emissiveIntensity: 0.3 }),
      );
      tip.position.set(cx, TILE_H + h * 1.1 + 0.16, cz);
      g.add(tip);
      break;
    }
    case 'culture':
    default: {
      // 方塔 + 霓虹顶带
      addBox(0.58, h, 0.58, h / 2, body);
      const neon = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.08, 0.62),
        new THREE.MeshStandardMaterial({
          color: accent, emissive: accent, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.2,
        }),
      );
      neon.position.set(cx, TILE_H + h + 0.04, cz);
      g.add(neon);
      break;
    }
  }
  return g;
}

export class World {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    // CSS2D：地砖悬浮名 + 生活区标签 + 场景内 3D 弹幕
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(innerWidth, innerHeight);
    const lr = this.labelRenderer.domElement;
    lr.style.position = 'fixed';
    lr.style.inset = '0';
    lr.style.pointerEvents = 'none';
    lr.style.zIndex = '6';
    document.body.appendChild(lr);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101c2e);
    this.scene.fog = new THREE.Fog(0x101c2e, 50, 100);

    // Lightweight PBR environment reflections without extra lights
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this._envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this._envRT.texture;
      pmrem.dispose();
    } catch { /* fallback if headless/unsupported */ }

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.camera.position.set(0, 24, 30);
    // 手牌挂在 camera 子节点上，必须把 camera 加入场景才会被渲染
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 75 * DEG;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 60;

    // 镜头模式：follow 跟随 / free 自由 / orbit 通天观战（自动环绕）
    this.cameraMode = 'follow';
    this.followEnabled = true;
    this._manualUntil = 0;
    this._orbitAngle = 0.85;
    this._orbitRadius = 34;
    this._orbitElev = 28 * DEG;
    this._orbitSpeed = 0.18; // rad/s
    this.controls.addEventListener('start', () => {
      // 自由/观战下用户拖转后短暂停自动镜头
      if (this._lookMode) return;
      this._manualUntil = performance.now() + (this.cameraMode === 'orbit' ? 2500 : 4000);
    });

    // ---------- WASD 平移 + 双击进入鼠标方向控制（类 FPS） ----------
    this._keys = { w: false, a: false, s: false, d: false, shift: false };
    this._lookMode = false;
    this._lookYaw = 0;
    this._lookPitch = 0;
    this._moveSpeed = 16; // 单位/秒
    this._lookSens = 0.0022;
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._bindWalkLookControls(canvas);

    this.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x1a2b1a, 1.1));
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
    sun.position.set(18, 30, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const S = 20;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 5, far: 70 });
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(70, 48),
      stdMat('ground', { color: 0xffffff, roughness: 1, metalness: 0, repeat: 10, offsetX: 0, offsetY: 0 })
    );
    if (!TEX.ground) ground.material.color.setHex(0x14273a);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.0;
    ground.receiveShadow = true;
    this.scene.add(ground);

    this.animations = new Set();
    this.tokens = [];
    this.houseGroups = new Array(40).fill(null);
    this.ownerPlates = new Array(40).fill(null);
    this.tileStrips = new Array(40).fill(null);
    this.hqs = [];
    this.activeToken = -1;
    this.playerCount = 6;
    this.time = 0;

    // Active MapPack state (defaults to classic TILES / INDUSTRIES for 100% backward compatibility)
    this.activeMap = null;
    this._mapId = 'classic-biz';
    this._tiles = TILES;
    this._groups = INDUSTRIES;
    this._theme = null;

    this.livingZoneRoots = Object.create(null);
    this.livingPlayerMarkers = Object.create(null); // playerId -> CSS2DObject
    this._livingZonesVisible = true;
    this.worldDanmaku = [];

    this._buildBoard();
    this._buildDice();
    this._buildLivingDistricts();

    // Redraw Canvas 2D Vietnamese glyphs cleanly once Google Font finishes loading
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => this.refreshLanguage()).catch(() => {});
    }

    // 手牌改为 CSS 扇形（handUI），不再挂 3D 卡

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** 显示/刷新 CSS 手牌；mode: roll | endTurn | all | hide */
  setHandCards(items, mode = 'endTurn', onUse = null) {
    if (mode === 'hide' || !items) {
      handUI.clear();
      return;
    }
    handUI.setHand(items, {
      mode,
      interactive: typeof onUse === 'function',
      onUse: typeof onUse === 'function' ? onUse : null,
    });
  }

  clearHandCards() {
    handUI.clear();
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.labelRenderer?.setSize(innerWidth, innerHeight);
  }

  // ---------- 生活区（棋盘外侧三区） ----------
  _buildLivingDistricts() {
    // 城郊 / 城区 / 核心：分布在棋盘外围三侧
    const layout = [
      { id: 'suburb', x: -17.5, z: 4, color: 0x5a9e4a, emissive: 0x1a4a18 },
      { id: 'urban', x: 0, z: -17.5, color: 0x4a7ab8, emissive: 0x123058 },
      { id: 'core', x: 17.5, z: 4, color: 0xc47a3a, emissive: 0x5a3010 },
    ];
    const metaById = Object.fromEntries(LIVING_ZONES.map(z => [z.id, z]));

    for (const cfg of layout) {
      const meta = metaById[cfg.id] || { name: cfg.id, icon: '🏠', mult: 1, dice: [] };
      const root = new THREE.Group();
      root.position.set(cfg.x, 0, cfg.z);
      root.name = `living-${cfg.id}`;

      // 底座平台
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(3.6, 3.9, 0.35, 32),
        new THREE.MeshStandardMaterial({
          color: cfg.color,
          roughness: 0.75,
          metalness: 0.15,
          emissive: cfg.emissive,
          emissiveIntensity: 0.25,
        }),
      );
      base.position.y = 0.05;
      base.receiveShadow = true;
      base.castShadow = true;
      root.add(base);

      // 外圈环
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.85, 0.12, 10, 48),
        new THREE.MeshStandardMaterial({
          color: 0xf0c75e,
          roughness: 0.4,
          metalness: 0.55,
          emissive: 0xf0c75e,
          emissiveIntensity: 0.15,
        }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.28;
      root.add(ring);

      // 中心建筑小品
      const tower = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 1.8, 1.2),
        new THREE.MeshStandardMaterial({
          color: cfg.color,
          roughness: 0.5,
          metalness: 0.25,
          emissive: cfg.emissive,
          emissiveIntensity: 0.35,
        }),
      );
      tower.position.y = 1.15;
      tower.castShadow = true;
      root.add(tower);

      // 悬浮标签（紧凑模式）
      const label = document.createElement('div');
      label.className = 'living-zone-label';
      label.style.transform = 'scale(0.86)';
      label.innerHTML = `
        <div class="lz-icon">${meta.icon || '🏠'}</div>
        <div class="lz-name">${meta.name}</div>
        <div class="lz-meta">${L('Xúc xắc', 'Dice')} ${meta.dice?.join('/') || '?'} · ${L('Thuê', 'Rent')}×${meta.mult ?? 1}</div>
        <div class="lz-residents" data-zone="${cfg.id}"></div>`;
      const lab = new CSS2DObject(label);
      lab.position.set(0, 2.5, 0);
      root.add(lab);

      // 高亮光柱（激活时）
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.45, 6, 12),
        new THREE.MeshBasicMaterial({
          color: cfg.color,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      beam.position.y = 3.2;
      root.add(beam);

      this.scene.add(root);
      this.livingZoneRoots[cfg.id] = {
        root,
        label,
        meta,
        beam,
        color: cfg.color,
        nameEl: label.querySelector('.lz-name'),
        metaEl: label.querySelector('.lz-meta'),
        residentsEl: label.querySelector('.lz-residents'),
      };
    }
  }

  /** Show or hide outer Living Zone islands and their CSS2D labels (e.g. hidden in Party Mode) */
  setLivingZonesVisible(visible) {
    const show = !!visible;
    this._livingZonesVisible = show;
    if (this.livingZoneRoots) {
      for (const zone of Object.values(this.livingZoneRoots)) {
        if (zone.root) zone.root.visible = show;
        if (zone.label) zone.label.style.display = show ? '' : 'none';
      }
    }
    if (this.livingPlayerMarkers) {
      for (const m of Object.values(this.livingPlayerMarkers)) {
        if (m?.element) m.element.style.display = show ? '' : 'none';
      }
    }
  }

  /**
   * 刷新生活区：根据各玩家 homeZone 更新驻点与标签
   * @param {Array<{id:number,name:string,homeZone?:string|null,bankrupt?:boolean}>} players
   * @param {number[]} colors hex colors
   */
  syncLivingZones(players, colors = []) {
    if (!this.livingZoneRoots) return;
    // 清旧标记
    for (const id of Object.keys(this.livingPlayerMarkers)) {
      const m = this.livingPlayerMarkers[id];
      m.parent?.remove(m);
      if (m.element?.parentNode) m.element.remove();
    }
    this.livingPlayerMarkers = Object.create(null);

    const byZone = { suburb: [], urban: [], core: [] };
    for (const p of players || []) {
      if (p.bankrupt || !p.homeZone || !byZone[p.homeZone]) continue;
      byZone[p.homeZone].push(p);
    }

    for (const [zid, zone] of Object.entries(this.livingZoneRoots)) {
      const list = byZone[zid] || [];
      if (zone.residentsEl) {
        zone.residentsEl.innerHTML = list.length
          ? list.map((p) => {
            const c = colors[p.id] != null
              ? `#${(colors[p.id] >>> 0).toString(16).padStart(6, '0')}`
              : '#9ab';
            return `<span class="lz-dot" style="background:${c}" title="${p.name}"></span>${p.name}`;
          }).join(' · ')
          : `<span class="lz-empty">${L('Chưa có cư dân', 'No residents')}</span>`;
      }
      // 有住户时抬高光柱
      if (zone.beam?.material) {
        zone.beam.material.opacity = list.length ? 0.35 : 0;
      }
      zone.root.scale.setScalar(list.length ? 1.06 : 1);

      // 在平台上放玩家小标记
      list.forEach((p, i) => {
        const ang = (i / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2;
        const r = 1.6;
        const el = document.createElement('div');
        el.className = 'living-player-pin';
        const hex = colors[p.id] != null
          ? `#${(colors[p.id] >>> 0).toString(16).padStart(6, '0')}`
          : '#f0c75e';
        el.innerHTML = `<span class="lpp-dot" style="background:${hex}"></span><span class="lpp-name">${p.name}</span>`;
        if (!this._livingZonesVisible) el.style.display = 'none';
        const obj = new CSS2DObject(el);
        obj.position.set(Math.cos(ang) * r, 1.35, Math.sin(ang) * r);
        zone.root.add(obj);
        this.livingPlayerMarkers[p.id] = obj;
      });
    }
  }

  /**
   * 场景内 3D 弹幕（操作日志 / 战报）
   * @param {string} html
   * @param {string} [cls]
   */
  spawnWorldDanmaku(html, cls = '') {
    // 去标签取纯文本，保留简短样式 class
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const text = (tmp.textContent || '').trim();
    if (!text) return;

    const el = document.createElement('div');
    el.className = `world-danmaku${cls ? ` ${cls}` : ''}`;
    el.textContent = text;

    const obj = new CSS2DObject(el);
    const y = 3.2 + Math.random() * 5.5;
    const z = -6 + Math.random() * 12;
    const x0 = -16 - Math.random() * 4;
    const x1 = 16 + Math.random() * 4;
    obj.position.set(x0, y, z);
    this.scene.add(obj);

    const dur = 8 + Math.min(5, text.length * 0.08);
    const start = performance.now();
    const entry = { obj, el, start, dur, x0, x1, y, z };
    this.worldDanmaku.push(entry);

    // 过多清理
    while (this.worldDanmaku.length > 28) {
      const old = this.worldDanmaku.shift();
      old.obj.parent?.remove(old.obj);
      old.el.remove();
    }
  }

  _tickWorldDanmaku(now) {
    const remain = [];
    for (const d of this.worldDanmaku) {
      const k = (now - d.start) / (d.dur * 1000);
      if (k >= 1) {
        d.obj.parent?.remove(d.obj);
        d.el.remove();
        continue;
      }
      d.obj.position.x = d.x0 + (d.x1 - d.x0) * k;
      d.obj.position.y = d.y + Math.sin(k * Math.PI) * 0.6;
      // 淡入淡出
      const opacity = k < 0.08 ? k / 0.08 : k > 0.82 ? (1 - k) / 0.18 : 1;
      d.el.style.opacity = String(Math.max(0, Math.min(1, opacity)));
      remain.push(d);
    }
    this.worldDanmaku = remain;
  }

  /** 中央棋盘 Logo 贴图（按当前地图主题与语言生成） */
  _createBoardLogoTexture() {
    const [lc, lctx] = makeCanvas(1024, 1024);
    lctx.translate(512, 512);
    lctx.rotate(-Math.PI / 4);
    lctx.textAlign = 'center';
    lctx.textBaseline = 'middle';
    const title = this._theme?.centerTitle || L('CỜ TỶ PHÚ 3D', 'TYCOON EMPIRE 3D');
    const sub = this._theme?.centerSubtitle || L('Đ Ế   C H Ế   K I N H   D O A N H', 'B U S I N E S S   E M P I R E');
    lctx.fillStyle = 'rgba(130, 210, 255, 0.96)';
    lctx.font = `800 88px ${CANVAS_FONT}`;
    lctx.strokeStyle = 'rgba(10, 30, 60, 0.92)';
    lctx.lineWidth = 14;
    lctx.lineJoin = 'round';
    lctx.strokeText(title, 0, -48, 860);
    lctx.fillText(title, 0, -48, 860);
    lctx.font = `700 36px ${CANVAS_FONT}`;
    lctx.fillStyle = 'rgba(248, 212, 108, 0.94)';
    lctx.fillText(sub, 0, 66, 820);
    const logoTex = new THREE.CanvasTexture(lc);
    logoTex.colorSpace = THREE.SRGBColorSpace;
    logoTex.anisotropy = 4;
    return logoTex;
  }

  _refreshBoardLogo() {
    if (!this._boardLogoMesh?.material) return;
    const oldTex = this._boardLogoMesh.material.map;
    const newTex = this._createBoardLogoTexture();
    this._boardLogoMesh.material.map = newTex;
    this._boardLogoMesh.material.needsUpdate = true;
    if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
  }

  _rebakeAllTileTextures() {
    if (!this.tileTopMeshes) return;
    this._tiles.forEach((t, i) => {
      const top = this.tileTopMeshes[i];
      if (!top?.material) return;
      const oldTex = top.material.map;
      const newTex = makeTileTopTexture(t, i, this._groups);
      top.material.map = newTex;
      top.material.needsUpdate = true;
      if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
    });
  }

  _tileSideTint(t, groups = this._groups) {
    if (t.type === 'property') {
      const grp = resolveGroup(t.color, groups);
      if (grp?.hex != null) return grp.hex;
    }
    if (t.type === 'railroad') return 0x4a4a52;
    if (t.type === 'utility') return 0x6a7480;
    if (t.type === 'go' || t.type === 'gotojail') return 0xa03030;
    if (t.type === 'jail') return 0x2a3a68;
    if (t.type === 'chance') return 0xc06020;
    if (t.type === 'chest') return 0x2a6a98;
    if (t.type === 'tax') return 0x7a2838;
    if (t.type === 'parking') return 0x2a7a78;
    if (t.type === 'lottery') return 0xb8860b;
    if (t.type === 'hospital') return 0x2d8a68;
    return 0xf3ecd9;
  }

  /**
   * 切换模块化地图包（实时更新货币、天空/雾效、中央 Logo、40 格平面高清贴图与色条，释放旧贴图无显存泄漏）
   * @param {object|null} mapPack
   */
  loadMap(mapPack) {
    if (mapPack?.currency) setActiveCurrency(mapPack.currency);
    this.activeMap = mapPack || null;
    this._mapId = mapPack?.id || 'classic-biz';
    this._tiles = mapPack?.tiles || TILES;
    this._groups = mapPack?.groups || INDUSTRIES;
    this._theme = mapPack?.theme || null;

    // 1. Sky & fog theme
    const skyHex = this._theme?.skyHex ?? 0x101c2e;
    const fogHex = this._theme?.fogHex ?? skyHex;
    this.scene.background = new THREE.Color(skyHex);
    if (this.scene.fog) this.scene.fog.color.setHex(fogHex);

    // 2. Center board logo texture
    this._refreshBoardLogo();

    // 3. Refresh all 40 tile meshes, flat baked top textures, and property strips
    this._tiles.forEach((t, i) => {
      const sideTint = this._tileSideTint(t, this._groups);
      const box = this.tileMeshes?.[i];
      if (box) {
        box.userData.baseColor = sideTint;
        if (!this.ownerPlates?.[i]?.visible) {
          box.material.color.setHex(sideTint);
        }
      }

      const top = this.tileTopMeshes?.[i];
      if (top?.material) {
        const oldTex = top.material.map;
        const newTex = makeTileTopTexture(t, i, this._groups);
        top.material.map = newTex;
        top.material.needsUpdate = true;
        if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
      }

      // Ensure owner plate exists for buyable tiles
      if (['property', 'railroad', 'utility'].includes(t.type) && !this.ownerPlates[i]) {
        const pos = tilePosition(i);
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(2.22, 0.14, 2.22),
          new THREE.MeshStandardMaterial({
            color: 0xffffff, roughness: 0.45, metalness: 0.25, emissive: 0x000000, emissiveIntensity: 0,
          })
        );
        plate.position.set(pos.x, 0.04, pos.z);
        plate.visible = false;
        this.scene.add(plate);
        this.ownerPlates[i] = plate;
      }

      // Update or lazily create property accent strip
      let strip = this.tileStrips?.[i];
      if (t.type === 'property') {
        const grp = resolveGroup(t.color, this._groups);
        const hex = grp?.hex ?? 0x888888;
        if (!strip) {
          const pos = tilePosition(i);
          const { dir } = tileFrame(i);
          strip = new THREE.Mesh(
            new THREE.BoxGeometry(dir.x !== 0 ? 0.5 : 1.9, 0.06, dir.x !== 0 ? 1.9 : 0.5),
            new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7 })
          );
          strip.position.set(pos.x + dir.x * 0.68, TILE_H + 0.03, pos.z + dir.z * 0.68);
          this.scene.add(strip);
          this.tileStrips[i] = strip;
        } else {
          strip.material.color.setHex(hex);
          strip.visible = true;
        }
      } else if (strip) {
        strip.visible = false;
      }
    });
  }

  /**
   * 实时刷新 3D 场景内所有双语文本与贴图（不泄漏 GPU 显存）
   */
  refreshLanguage() {
    // 1. Rebake all 40 flat 3D tile top textures with current language/font/currency
    this._rebakeAllTileTextures();

    // 2. 棋盘外侧 3 个生活区标签
    if (this.livingZoneRoots) {
      for (const zone of Object.values(this.livingZoneRoots)) {
        const meta = zone.meta;
        if (zone.nameEl && meta) zone.nameEl.textContent = meta.name;
        if (zone.metaEl && meta) {
          zone.metaEl.textContent = `${L('Xúc xắc', 'Dice')} ${meta.dice?.join('/') || '?'} · ${L('Thuê', 'Rent')}×${meta.mult ?? 1}`;
        }
        const emptyEl = zone.residentsEl?.querySelector?.('.lz-empty');
        if (emptyEl) emptyEl.textContent = L('Chưa có cư dân', 'No residents');
      }
    }

    // 3. 中央棋盘 Logo 贴图（释放旧贴图）
    this._refreshBoardLogo();

    // 4. 活跃公司总部招牌贴图（释放旧贴图）
    if (this.hqs) {
      for (const g of this.hqs) {
        const meta = g?.userData?.hqMeta;
        if (!meta?.logoMesh?.material) continue;
        const color = PLAYER_COLORS[meta.playerId % PLAYER_COLORS.length];
        const ind = resolveGroup(meta.company.industry, this._groups) || { icon: '🏢', name: L('Công ty', 'Company'), hex: color, css: meta.css };
        const oldTex = meta.logoMesh.material.map;
        const newTex = this._makeCompanyLogoTex(meta.playerName, meta.company, ind, meta.css, meta.crowd);
        meta.logoMesh.material.map = newTex;
        meta.logoMesh.material.needsUpdate = true;
        if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
      }
    }

    // 5. 若监管局特效正在播放，同步更新悬浮徽章文本
    if (this._jailFx) {
      this._jailFx.traverse((o) => {
        const txt = o.element?.querySelector?.('.jfx-text');
        if (txt) txt.textContent = L('Đang bị giám sát', 'Under Review');
      });
    }
  }

  // ---------- 棋盘 ----------
  _buildBoard() {
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(26.6, 0.8, 26.6),
      new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.45, metalness: 0.55 })
    );
    rim.position.y = -0.45;
    rim.receiveShadow = true;
    this.scene.add(rim);

    // 棋盘底面：Box 侧面纯色，下沉让顶面在地面以下
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x122438, roughness: 0.95, metalness: 0 });
    const baseBox = new THREE.Mesh(new THREE.BoxGeometry(25.4, 0.5, 25.4), baseMat);
    baseBox.position.y = -0.3;
    baseBox.receiveShadow = true;
    this.scene.add(baseBox);

    // 顶面独立 Plane，避免 BoxGeometry UV 拉伸
    const topGeo = new THREE.PlaneGeometry(25.4, 25.4);
    topGeo.rotateX(-Math.PI / 2);
    const topMat = stdMat('board_felt', { color: 0xffffff, roughness: 0.85, metalness: 0, repeat: 4 });
    const topFace = new THREE.Mesh(topGeo, topMat);
    topFace.position.y = 0.002;
    topFace.receiveShadow = true;
    this.scene.add(topFace);

    // 中央 Logo
    const logoTex = this._createBoardLogoTexture();
    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, opacity: 0.9 })
    );
    logo.rotation.x = -Math.PI / 2;
    logo.position.y = 0.22;
    this.scene.add(logo);
    this._boardLogoMesh = logo;

    this.tileMeshes = [];
    this.tileTopMeshes = [];
    this._tiles.forEach((t, i) => {
      const pos = tilePosition(i);
      const sideTint = this._tileSideTint(t, this._groups);

      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.92, TILE_H, 1.92),
        new THREE.MeshStandardMaterial({ color: sideTint, roughness: 0.82, metalness: 0.08 })
      );
      box.position.set(pos.x, TILE_H / 2, pos.z);
      box.castShadow = box.receiveShadow = true;
      box.userData.tileIndex = i;
      this.scene.add(box);
      this.tileMeshes.push(box);

      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(1.9, 1.9),
        new THREE.MeshBasicMaterial({ map: makeTileTopTexture(t, i, this._groups) })
      );
      const g = new THREE.Group();
      top.rotation.x = -Math.PI / 2;
      g.add(top);
      g.position.set(pos.x, TILE_H + 0.005, pos.z);
      if (i > 10 && i <= 20) g.rotation.y = -Math.PI / 2;
      else if (i > 20 && i <= 30) g.rotation.y = Math.PI;
      else if (i > 30) g.rotation.y = Math.PI / 2;
      this.scene.add(g);
      this.tileTopMeshes.push(top);

      // 默认底座色（未占领）= 行业/类型 tint；占领时改写为玩家色
      box.userData.baseColor = sideTint;

      if (['property', 'railroad', 'utility'].includes(t.type)) {
        // 占领光晕：略大于格子，从底座边缘露出玩家色
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(2.22, 0.14, 2.22),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.45,
            metalness: 0.25,
            emissive: 0x000000,
            emissiveIntensity: 0,
          })
        );
        plate.position.set(pos.x, 0.04, pos.z);
        plate.visible = false;
        this.scene.add(plate);
        this.ownerPlates[i] = plate;

        if (t.type === 'property') {
          const { dir } = tileFrame(i);
          const grp = resolveGroup(t.color, this._groups);
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(dir.x !== 0 ? 0.5 : 1.9, 0.06, dir.x !== 0 ? 1.9 : 0.5),
            new THREE.MeshStandardMaterial({ color: grp?.hex ?? 0x888888, roughness: 0.7 })
          );
          strip.position.set(pos.x + dir.x * 0.68, TILE_H + 0.03, pos.z + dir.z * 0.68);
          this.scene.add(strip);
          this.tileStrips[i] = strip;
        }
      }
    });
  }

  setPlayerCount(n) { this.playerCount = Math.max(2, n); }

  // ---------- 棋子（8 种造型 + 8 高对比度色 + 可选 GLB 替换） ----------
  /** @param {number} playerId @param {number} [tileIndex=0] 初始所在格子（存档续玩用） */
  createToken(playerId, tileIndex = 0) {
    const color = PLAYER_COLORS[playerId % PLAYER_COLORS.length];
    const kind = playerId % 8;
    const bodyKey = ['mat_metal', 'mat_metal', 'mat_wood', 'mat_wood', 'mat_panel', 'mat_metal', 'mat_tech', 'mat_plastic'][kind];
    const mat = stdMat(bodyKey, {
      color,
      roughness: kind === 2 ? 0.78 : kind === 7 ? 0.55 : 0.34,
      metalness: (kind === 0 || kind === 1 || kind === 5 || kind === 6) ? 0.45 : 0.12,
      repeat: 2, offsetX: 0, offsetY: 0,
    });
    const dark = stdMat(kind <= 1 ? 'mat_rubber' : 'mat_metal', {
      color: 0x222222, roughness: 0.82, metalness: kind <= 1 ? 0.08 : 0.42, repeat: 2, offsetX: 0, offsetY: 0,
    });
    const white = stdMat(kind === 4 || kind === 5 ? 'mat_panel' : 'mat_plastic', {
      color: 0xf5f5f5, roughness: 0.42, metalness: 0.15, repeat: 2, offsetX: 0, offsetY: 0,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xf0c75e, emissive: 0x8a6412, emissiveIntensity: 0.25, metalness: 0.65, roughness: 0.28,
    });

    const g = new THREE.Group();
    // Glowing player-colored pedestal ring (persists even when GLB swaps in)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.04, 8, 24),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.3,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    const bodyGroup = new THREE.Group();
    g.add(bodyGroup);
    const add = (m, x = 0, y = 0, z = 0) => { m.position.set(x, y, z); m.castShadow = true; bodyGroup.add(m); return m; };

    switch (kind) {
      case 0: { // Motorbike
        add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.68), mat), 0, 0.28, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.28), dark), 0, 0.42, -0.06);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.06), dark), 0, 0.54, 0.24);
        const wg = new THREE.CylinderGeometry(0.14, 0.14, 0.09, 14);
        add(new THREE.Mesh(wg, dark), 0, 0.14, 0.3).rotation.z = Math.PI / 2;
        add(new THREE.Mesh(wg, dark), 0, 0.14, -0.3).rotation.z = Math.PI / 2;
        add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), gold), 0, 0.44, 0.35);
        break;
      }
      case 1: { // Sports Car
        add(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.92), mat), 0, 0.22, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.17, 0.44), mat), 0, 0.39, -0.04);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.04, 0.12), dark), 0, 0.38, -0.4);
        const wg = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14);
        for (const [x, z] of [[-0.29, 0.28], [0.29, 0.28], [-0.29, -0.28], [0.29, -0.28]]) {
          add(new THREE.Mesh(wg, dark), x, 0.11, z).rotation.z = Math.PI / 2;
        }
        break;
      }
      case 2: { // Conical Hat (Nón Lá)
        const straw = new THREE.MeshStandardMaterial({ color: 0xe6c88a, roughness: 0.75, metalness: 0.05 });
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.16, 18), mat), 0, 0.12, 0);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.46, 24), straw), 0, 0.42, 0);
        add(new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.03, 8, 24), mat), 0, 0.2, 0).rotation.x = Math.PI / 2;
        add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), gold), 0, 0.66, 0);
        break;
      }
      case 3: { // Dragon Boat
        add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.88), mat), 0, 0.14, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.34), white), 0, 0.3, -0.04);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 8), gold), 0, 0.34, 0.46).rotation.x = 0.55;
        add(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.26, 8), gold), 0, 0.32, -0.46).rotation.x = -0.55;
        break;
      }
      case 4: { // Bullet Train
        add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.72), white), 0, 0.24, -0.08);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 0.73), mat), 0, 0.2, -0.08);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.36, 12), white), 0, 0.22, 0.42).rotation.x = Math.PI / 2;
        add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.16), dark), 0, 0.33, 0.24);
        break;
      }
      case 5: { // Jet Plane
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.86, 12), white), 0, 0.36, 0).rotation.x = Math.PI / 2;
        add(new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.04, 0.24), mat), 0, 0.34, 0.02);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.14), mat), 0, 0.38, -0.34);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.18), mat), 0, 0.48, -0.34);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.24, 8), dark), 0, 0.16, 0);
        break;
      }
      case 6: { // AI Robot
        add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.35, 0.3), mat), 0, 0.32, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.26), mat), 0, 0.64, 0);
        const eyeG = new THREE.SphereGeometry(0.045, 8, 8);
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0x00ffff, emissive: 0x00ffff, emissiveIntensity: 1, roughness: 0.2 });
        add(new THREE.Mesh(eyeG, eyeMat), -0.08, 0.66, 0.14);
        add(new THREE.Mesh(eyeG, eyeMat), 0.08, 0.66, 0.14);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 6), dark), 0, 0.84, 0);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), gold), 0, 0.94, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.32), dark), 0, 0.1, 0);
        break;
      }
      case 7:
      default: { // Shiba Pup
        add(new THREE.Mesh(new THREE.SphereGeometry(0.25, 18, 14), mat), 0, 0.28, 0).scale.set(1, 0.85, 1.25);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), mat), 0, 0.49, 0.25);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), white), 0, 0.45, 0.39);
        const earG = new THREE.ConeGeometry(0.07, 0.18, 8);
        add(new THREE.Mesh(earG, mat), -0.1, 0.66, 0.23);
        add(new THREE.Mesh(earG, mat), 0.1, 0.66, 0.23);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 8), mat), 0, 0.44, -0.32).rotation.x = -0.8;
        break;
      }
    }

    const tile = ((tileIndex % 40) + 40) % 40;
    g.position.copy(tokenSlot(tile, playerId, this.playerCount));
    g.scale.setScalar(tokenScale(this.playerCount));
    g.userData.tileIndex = tile;
    this.scene.add(g);
    this.tokens[playerId] = g;

    // Async optional GLB swap (silently keeps procedural silhouette if missing)
    loadNormalizedGLB(`/models/tokens/token_${kind}.glb`, { targetHeight: 0.92 }).then((glb) => {
      if (!glb || this.tokens[playerId] !== g) return;
      g.remove(bodyGroup);
      disposeGroup(bodyGroup);
      glb.position.y = 0.06;
      g.add(glb);
    });

    return g;
  }

  /** 立即把棋子放到指定格（无动画，用于存档同步） */
  placeToken(playerId, tileIndex) {
    const t = this.tokens[playerId];
    if (!t) return;
    const tile = ((tileIndex % 40) + 40) % 40;
    t.position.copy(tokenSlot(tile, playerId, this.playerCount));
    t.userData.tileIndex = tile;
  }

  removeToken(playerId) {
    const t = this.tokens[playerId];
    if (t) { this.scene.remove(t); disposeGroup(t); this.tokens[playerId] = null; }
  }

  // ---------- 骰子 ----------
  _buildDice() {
    const geo = new THREE.BoxGeometry(0.62, 0.62, 0.62);
    const mats = DICE_FACE_VALUES.map(v => new THREE.MeshStandardMaterial({ map: diceFaceTexture(v), roughness: 0.25 }));
    this.dice = [0, 1].map(k => {
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.position.set(k === 0 ? -0.9 : 0.9, 0.55, 0);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.scene.add(m);
      return m;
    });
  }

  /**
   * 仅「跟随」模式下允许特写抢镜；自由 / 通天观战不改用户镜头
   */
  _allowCinematicCam() {
    return this.cameraMode === 'follow' && this.followEnabled;
  }

  /**
   * 掷骰动画 + 特写镜头；d2=0 表示遥控骰子（只摇一颗，镜头更近更久）
   * 支持 animateDice(d1, d2, { duration, holdSec, focusCamera }) 与旧签名 animateDice(d1, d2, duration, holdSec)
   */
  animateDice(d1, d2, durationOrOpts = 1.2, holdSecArg = 1.0) {
    let duration = 1.2;
    let holdSec = 1.0;
    let focusCamera = true;
    if (typeof durationOrOpts === 'object' && durationOrOpts !== null) {
      duration = durationOrOpts.duration ?? 1.2;
      holdSec = durationOrOpts.holdSec ?? 1.0;
      focusCamera = durationOrOpts.focusCamera ?? true;
    } else {
      if (typeof durationOrOpts === 'number') duration = durationOrOpts;
      if (typeof holdSecArg === 'number') holdSec = holdSecArg;
    }

    soundManager.play('dice');
    const single = d2 === 0;
    // 遥控骰子：更慢翻滚 + 更长定格，方便看清点数
    if (single) {
      duration = Math.max(duration, 1.45);
      holdSec = Math.max(holdSec, 1.55);
    }
    const values = single ? [d1] : [d1, d2];
    const active = single ? [this.dice[0]] : this.dice;
    const targets = values.map(v => diceQuaternionFor(v));
    const vels = active.map(() => new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18, (Math.random() - 0.5) * 18));
    const settleFrom = active.map(() => null);
    if (single) this.dice[1].visible = false;
    if (single) active[0].position.x = 0;

    const pullSec = single ? 0.5 : 0.35;
    const totalSec = duration + holdSec + pullSec;

    // 仅跟随模式且允许聚焦时做特写（多人联机其他玩家掷骰传 focusCamera: false 不抢镜）
    const camFx = focusCamera && this._allowCinematicCam();
    const camFrom = this.camera.position.clone();
    const tgtFrom = this.controls.target.clone();
    const diceFocus = new THREE.Vector3(0, 0.55, 0);
    const camClose = single
      ? new THREE.Vector3(0.05, 2.35, 3.6)   // 遥控：紧贴单骰
      : new THREE.Vector3(0.2, 3.2, 5.5);
    const prevFollow = this.followEnabled;
    const prevMode = this.cameraMode;
    if (camFx) {
      this.followEnabled = false;
      this._manualUntil = performance.now() + totalSec * 1000 + 400;
    }

    const start = performance.now();
    return new Promise(resolve => {
      const anim = {
        update: (now) => {
          const t = (now - start) / 1000;
          // 骰子动画进度（仅前 duration 秒）
          const diceK = Math.min(t / duration, 1);
          if (camFx) {
            // 镜头：0~0.25s 推进 → 特写保持到 duration+hold → 最后 pullSec 拉回
            const holdEnd = duration + holdSec;
            let camBlend; // 0=原位, 1=特写
            if (t < 0.25) camBlend = t / 0.25;
            else if (t < holdEnd) camBlend = 1;
            else if (t < totalSec) camBlend = 1 - (t - holdEnd) / pullSec;
            else camBlend = 0;
            const ease = camBlend * camBlend * (3 - 2 * camBlend);
            this.camera.position.lerpVectors(camFrom, camClose, ease);
            this.controls.target.lerpVectors(tgtFrom, diceFocus, ease);
            this.controls.update();
          }

          if (diceK < 1) {
            active.forEach((d, i) => {
              if (diceK < 0.55) {
                const dt = 1 / 60;
                d.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(vels[i].x * dt, vels[i].y * dt, vels[i].z * dt)));
                vels[i].multiplyScalar(0.985);
                d.position.y = 1.6 + Math.abs(Math.sin(t * 9 + i)) * 0.9 * (1 - diceK);
              } else {
                if (!settleFrom[i]) settleFrom[i] = d.quaternion.clone();
                const kk = (diceK - 0.55) / 0.45;
                const e = 1 - Math.pow(1 - kk, 3);
                d.quaternion.slerpQuaternions(settleFrom[i], targets[i], e);
                d.position.y = 0.55 + Math.abs(Math.sin(kk * Math.PI)) * 0.35 * (1 - kk);
              }
            });
          } else {
            active.forEach((d, i) => { d.quaternion.copy(targets[i]); d.position.y = 0.55; });
          }

          if (t >= totalSec) {
            active.forEach((d, i) => { d.quaternion.copy(targets[i]); d.position.y = 0.55; });
            if (single) { this.dice[1].visible = true; this.dice[0].position.x = -0.9; }
            if (camFx) {
              this.camera.position.copy(camFrom);
              this.controls.target.copy(tgtFrom);
              this.controls.update();
              this.followEnabled = prevFollow;
              this.cameraMode = prevMode;
            }
            this.animations.delete(anim);
            resolve();
          }
        }
      };
      this.animations.add(anim);
    });
  }

  // ---------- 移动动画 ----------
  moveToken(playerId, from, steps) {
    const token = this.tokens[playerId];
    if (!token) return Promise.resolve();
    const dir = Math.sign(steps);
    let cur = ((from % 40) + 40) % 40;
    let left = Math.abs(steps);
    const hop = () => new Promise(resolve => {
      const next = ((cur + dir) % 40 + 40) % 40;
      const p0 = token.position.clone();
      const p1 = tokenSlot(next, playerId, this.playerCount);
      const start = performance.now();
      const dur = 220;
      const anim = {
        update: (now) => {
          const k = Math.min((now - start) / dur, 1);
          token.position.lerpVectors(p0, p1, k);
          token.position.y = TILE_H + 0.02 + Math.sin(k * Math.PI) * 0.85;
          if (k >= 1) { this.animations.delete(anim); resolve(); }
        }
      };
      this.animations.add(anim);
    });
    return (async () => {
      while (left-- > 0) {
        await hop();
        soundManager.play('step');
        cur = ((cur + dir) % 40 + 40) % 40;
      }
    })();
  }

  /**
   * @param {number} playerId
   * @param {number} from
   * @param {number} to
   * @param {{ playerName?: string }} [opts]
   */
  teleportToken(playerId, from, to, opts = {}) {
    const token = this.tokens[playerId];
    if (!token) return Promise.resolve();
    const p0 = tokenSlot(from, playerId, this.playerCount);
    const p1 = tokenSlot(to, playerId, this.playerCount);
    const start = performance.now();
    const toJail = ((to % 40) + 40) % 40 === JAIL_INDEX;
    return new Promise(resolve => {
      const anim = {
        update: (now) => {
          const k = Math.min((now - start) / 650, 1);
          token.position.lerpVectors(p0, p1, k);
          // 进监管：弧线更高、带一点自旋
          const lift = toJail ? 4.2 : 3.2;
          token.position.y = TILE_H + 0.02 + Math.sin(k * Math.PI) * lift;
          if (toJail) token.rotation.y += 0.18;
          if (k >= 1) {
            this.animations.delete(anim);
            token.rotation.y = 0;
            if (toJail) {
              this.playJailFx(playerId, 4.0, { ...opts, noticeSec: 3 }).then(resolve);
            } else {
              resolve();
            }
          }
        }
      };
      this.animations.add(anim);
    });
  }

  /** 显示 A4 红头「监管调查通知书」叠层 */
  _showJailNotice(playerName, playerId = 0) {
    let el = document.getElementById('jail-notice-fx');
    if (!el) {
      el = document.createElement('div');
      el.id = 'jail-notice-fx';
      el.className = 'hidden';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `
        <div class="jn-backdrop"></div>
        <div class="jn-stage">
          <div class="jn-paper">
            <img class="jn-bg" alt="" draggable="false" />
            <div class="jn-content">
              <div class="jn-org" data-i18n="jail.org">${L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY')}</div>
              <div class="jn-title" data-i18n="jail.title">${L('THÔNG BÁO ĐIỀU TRA GIÁM SÁT', 'REGULATORY INVESTIGATION NOTICE')}</div>
              <div class="jn-no"></div>
              <div class="jn-to"><span class="jn-name" data-i18n="jail.subject">${L('Đương sự', 'Subject')}</span>:</div>
              <div class="jn-text"></div>
              <div class="jn-sign">
                <div class="jn-agency" data-i18n="jail.org">${L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY')}</div>
                <div class="jn-date"></div>
              </div>
            </div>
            <div class="jn-stamp" data-i18n="jail.stamp">${L('ĐANG TẠM GIỮ', 'UNDER REVIEW')}</div>
          </div>
        </div>`;
      document.body.appendChild(el);
    }
    const name = (playerName || L(`Người chơi ${playerId + 1}`, `Player ${playerId + 1}`)).trim() || L('Đương sự', 'Subject');
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    const caseNo = String(1000 + ((playerId * 37 + y + m * 13 + d) % 9000));
    const orgEl = el.querySelector('.jn-org');
    const titleEl = el.querySelector('.jn-title');
    const agencyEl = el.querySelector('.jn-agency');
    const stampEl = el.querySelector('.jn-stamp');
    const noEl = el.querySelector('.jn-no');
    const nameEl = el.querySelector('.jn-name');
    const textEl = el.querySelector('.jn-text');
    const dateEl = el.querySelector('.jn-date');
    if (orgEl) orgEl.textContent = L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY');
    if (titleEl) titleEl.textContent = L('THÔNG BÁO ĐIỀU TRA GIÁM SÁT', 'REGULATORY INVESTIGATION NOTICE');
    if (agencyEl) agencyEl.textContent = L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY');
    if (stampEl) stampEl.textContent = L('ĐANG TẠM GIỮ', 'UNDER REVIEW');
    if (noEl) noEl.textContent = L(`Số: ${caseNo}/${y}/QĐ-QLTT`, `Case No. REG-${y}-${caseNo}`);
    if (nameEl) nameEl.textContent = name;
    if (textEl) {
      textEl.innerHTML = L(
        `Qua kiểm tra, đương sự có dấu hiệu vi phạm quy định thị trường, đầu cơ thâu tóm và gây rối loạn trật tự cạnh tranh trên bàn cờ Cờ Tỷ Phú. ` +
        `Nay áp dụng biện pháp <strong>điều tra giám sát</strong> và tạm giữ tại <strong>Cục Giám Sát</strong>. ` +
        `Trong thời gian làm việc không được tự ý rời đi. Trân trọng thông báo.`,
        `Following an inquiry, you are suspected of market manipulation, aggressive land hoarding, and disrupting fair competition. ` +
        `You are hereby placed under <strong>regulatory investigation</strong> and held at the <strong>Regulator</strong>. ` +
        `Unauthorized departure is prohibited. Notice served.`
      );
    }
    if (dateEl) {
      dateEl.textContent = L(
        `Ngày ${d} tháng ${m} năm ${y}`,
        `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      );
    }

    const paper = el.querySelector('.jn-paper');
    const img = el.querySelector('.jn-bg');
    // 绿幕抠像红头文件底图（失败则纸色 fallback）
    const applyBg = (url) => {
      if (!img) return;
      if (url) {
        img.src = url;
        img.style.display = '';
        paper?.classList.remove('jn-fallback');
      } else {
        img.removeAttribute('src');
        img.style.display = 'none';
        paper?.classList.add('jn-fallback');
      }
    };
    if (this._jailNoticeBg) {
      applyBg(this._jailNoticeBg);
    } else {
      applyBg(null);
      import('../ui/chromaKey.js').then(async ({ keyGreenUrl, getArtFrames }) => {
        try {
          // 优先用启动时预加载的 frames
          const frames = await getArtFrames().catch(() => null);
          const url = frames?.jailNotice
            || await keyGreenUrl('/textures/hud/jail_notice_gs.jpg', {
              cacheKey: 'jailNotice',
              crop: true,
            });
          this._jailNoticeBg = url;
          // 仍显示中才更新
          if (el.classList.contains('jn-play')) applyBg(url);
        } catch {
          /* keep fallback */
        }
      }).catch(() => {});
    }

    el.classList.remove('hidden', 'jn-out');
    el.classList.add('jn-play');
    el.setAttribute('aria-hidden', 'false');
    // 重启动画：强制 reflow
    if (paper) {
      paper.style.animation = 'none';
      // eslint-disable-next-line no-unused-expressions
      paper.offsetWidth;
      paper.style.animation = '';
    }
    this._jailNoticeEl = el;
  }

  _hideJailNotice() {
    const el = this._jailNoticeEl || document.getElementById('jail-notice-fx');
    if (!el) return;
    el.classList.add('jn-out');
    el.setAttribute('aria-hidden', 'true');
    clearTimeout(this._jailNoticeHideT);
    this._jailNoticeHideT = setTimeout(() => {
      el.classList.remove('jn-play', 'jn-out');
      el.classList.add('hidden');
    }, 420);
  }

  /**
   * 进监管局特效：A4 红头通知书 + 镜头特写 + 红蓝警灯 + 铁笼 + 「约谈中」标 + 场景弹幕
   * @param {number} playerId
   * @param {number} [duration=4]
   * @param {{ playerName?: string, noticeSec?: number }} [opts]
   */
  playJailFx(playerId, duration = 4.0, opts = {}) {
    const token = this.tokens[playerId];
    const jailPos = tilePosition(JAIL_INDEX);
    const playerName = opts.playerName || L(`Người chơi ${playerId + 1}`, `Player ${playerId + 1}`);
    // 红头文件至少完整展示 noticeSec 秒（默认 3s）
    const noticeSec = Math.max(3, Number(opts.noticeSec) || 3);
    duration = Math.max(duration, noticeSec + 0.8);
    soundManager.play('jail');

    // 清理上一轮残留
    this.clearJailFx?.();
    this._showJailNotice(playerName, playerId);

    const fx = new THREE.Group();
    fx.name = 'jailFx';
    fx.position.copy(jailPos);
    fx.position.y = 0;
    this.scene.add(fx);
    this._jailFx = fx;

    // 红蓝警灯（两个点光交替）
    const red = new THREE.PointLight(0xff2244, 0, 14, 2);
    const blue = new THREE.PointLight(0x2288ff, 0, 14, 2);
    red.position.set(-1.2, 2.2, 0.4);
    blue.position.set(1.2, 2.2, -0.4);
    fx.add(red, blue);

    // 地面警示环
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3344,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.45, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    fx.add(ring);

    // 铁笼：竖栏 + 顶环
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x8899aa,
      metalness: 0.85,
      roughness: 0.25,
      emissive: 0x112233,
      emissiveIntensity: 0.2,
    });
    const cage = new THREE.Group();
    const barN = 10;
    const cageR = 0.72;
    for (let i = 0; i < barN; i++) {
      const a = (i / barN) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6), barMat);
      bar.position.set(Math.cos(a) * cageR, 0.9, Math.sin(a) * cageR);
      cage.add(bar);
    }
    const topRing = new THREE.Mesh(new THREE.TorusGeometry(cageR, 0.04, 8, 24), barMat);
    topRing.rotation.x = Math.PI / 2;
    topRing.position.y = 1.65;
    cage.add(topRing);
    const botRing = topRing.clone();
    botRing.position.y = 0.25;
    cage.add(botRing);
    // 从大缩到正常
    cage.scale.setScalar(2.2);
    fx.add(cage);

    // 「约谈中」标签
    const badge = document.createElement('div');
    badge.className = 'jail-fx-badge';
    badge.innerHTML = `<span class="jfx-icon">⚖️</span><span class="jfx-text">${L('Đang bị giám sát', 'Under Review')}</span>`;
    const badgeObj = new CSS2DObject(badge);
    badgeObj.position.set(0, 2.4, 0);
    fx.add(badgeObj);

    // 棋子半透明“铐住”感
    const prevMats = [];
    if (token) {
      token.traverse((o) => {
        if (o.isMesh && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            prevMats.push({ m, t: m.transparent, o: m.opacity, e: m.emissive?.getHex?.(), ei: m.emissiveIntensity });
            m.transparent = true;
            m.opacity = 0.82;
            if (m.emissive) {
              m.emissive.setHex(0x331111);
              m.emissiveIntensity = 0.35;
            }
          }
        }
      });
    }

    // 镜头特写监管局（仅跟随模式）
    const camFx = this._allowCinematicCam();
    const camFrom = this.camera.position.clone();
    const tgtFrom = this.controls.target.clone();
    const camClose = jailPos.clone().add(new THREE.Vector3(2.8, 4.2, 5.5));
    const tgtClose = jailPos.clone().add(new THREE.Vector3(0, 0.6, 0));
    const prevFollow = this.followEnabled;
    const prevMode = this.cameraMode;
    if (camFx) {
      this.followEnabled = false;
      this._manualUntil = performance.now() + duration * 1000 + 500;
    }

    this.spawnWorldDanmaku?.(
      L(`⚖️ ${playerName} bị điều tra giám sát, đưa vào Cục Giám Sát!`, `⚖️ ${playerName} is under regulatory investigation and sent to Custody!`),
      'bad',
    );

    const start = performance.now();
    // 红头文件固定展示 noticeSec 秒后再收起
    const hideNoticeAt = noticeSec;
    let noticeHidden = false;
    return new Promise((resolve) => {
      const anim = {
        update: (now) => {
          const t = (now - start) / 1000;
          const k = Math.min(t / duration, 1);

          // 红头文件展示满 noticeSec 秒后收起
          if (!noticeHidden && t >= hideNoticeAt) {
            noticeHidden = true;
            this._hideJailNotice();
          }

          // 镜头：0~0.3 推进 → 保持 → 末段拉回（自由/观战不抢镜）
          if (camFx) {
            let camBlend;
            if (t < 0.3) camBlend = t / 0.3;
            else if (t < duration - 0.45) camBlend = 1;
            else camBlend = Math.max(0, 1 - (t - (duration - 0.45)) / 0.45);
            const ease = camBlend * camBlend * (3 - 2 * camBlend);
            this.camera.position.lerpVectors(camFrom, camClose, ease);
            this.controls.target.lerpVectors(tgtFrom, tgtClose, ease);
            this.controls.update();
          }

          // 警灯闪烁
          const flash = (Math.sin(t * 14) + 1) * 0.5;
          red.intensity = 4.5 * flash;
          blue.intensity = 4.5 * (1 - flash);
          ringMat.opacity = 0.25 + 0.4 * flash;
          ring.scale.setScalar(1 + 0.08 * Math.sin(t * 10));

          // 铁笼落下
          const ck = Math.min(1, t / 0.55);
          const ce = 1 - Math.pow(1 - ck, 3);
          cage.scale.setScalar(2.2 - 1.2 * ce);
          cage.rotation.y = t * 0.6;

          // 棋子轻颤
          if (token && t < duration - 0.4) {
            token.position.x = slot.x + Math.sin(t * 40) * 0.02;
            token.position.z = slot.z + Math.cos(t * 36) * 0.02;
            token.position.y = slot.y;
          }

          if (k >= 1) {
            this.animations.delete(anim);
            if (token) {
              token.position.copy(slot);
            }
            // 还原材质
            for (const s of prevMats) {
              s.m.transparent = s.t;
              s.m.opacity = s.o;
              if (s.m.emissive && s.e != null) {
                s.m.emissive.setHex(s.e);
                s.m.emissiveIntensity = s.ei ?? 0;
              }
            }
            if (camFx) {
              this.camera.position.copy(camFrom);
              this.controls.target.copy(tgtFrom);
              this.controls.update();
              this.followEnabled = prevFollow;
              this.cameraMode = prevMode;
            }
            this._hideJailNotice();
            // 淡出拆除铁笼
            const fadeStart = performance.now();
            const fade = {
              update: (n2) => {
                const fk = Math.min((n2 - fadeStart) / 500, 1);
                red.intensity *= 0.85;
                blue.intensity *= 0.85;
                ringMat.opacity *= 0.85;
                cage.scale.multiplyScalar(0.9);
                badge.style.opacity = String(1 - fk);
                if (fk >= 1) {
                  this.animations.delete(fade);
                  this.clearJailFx();
                  resolve();
                }
              },
            };
            this.animations.add(fade);
          }
        },
      };
      const slot = tokenSlot(JAIL_INDEX, playerId, this.playerCount);
      this.animations.add(anim);
    });
  }

  clearJailFx() {
    this._hideJailNotice?.();
    if (!this._jailFx) return;
    this._jailFx.traverse((o) => {
      if (o.element?.parentNode) o.element.remove();
    });
    this.scene.remove(this._jailFx);
    disposeGroup(this._jailFx);
    this._jailFx = null;
  }

  // ---------- 产权 / 摩天楼 ----------
  /** 占领地显示为玩家色：底座 tint + 边缘光晕；释放则恢复默认米色 */
  setOwner(tileIdx, colorHex) {
    const plate = this.ownerPlates[tileIdx];
    const box = this.tileMeshes?.[tileIdx];
    if (!plate && !box) return;

    if (colorHex == null) {
      if (plate) {
        plate.visible = false;
        plate.material.emissive.setHex(0x000000);
        plate.material.emissiveIntensity = 0;
      }
      if (box) {
        const base = box.userData.baseColor ?? (TEX.tile_base ? 0xffffff : 0xf3ecd9);
        box.material.color.setHex(base);
        if (box.material.emissive) {
          box.material.emissive.setHex(0x000000);
          box.material.emissiveIntensity = 0;
        }
      }
      return;
    }

    // 底座整体染成玩家色（贴图 × color）
    if (box) {
      box.material.color.setHex(colorHex);
      if (box.material.emissive) {
        box.material.emissive.setHex(colorHex);
        box.material.emissiveIntensity = 0.22;
      }
    }
    // 边缘光晕框
    if (plate) {
      plate.material.color.setHex(colorHex);
      plate.material.emissive.setHex(colorHex);
      plate.material.emissiveIntensity = 0.45;
      plate.visible = true;
    }
  }

  /**
   * 建筑等级 0~5：按地块行业/区域使用对应立面贴图 + 造型；5 = 定制地标（支持 GLB 覆盖）
   * @param {number} tileIdx
   * @param {number} n
   */
  setHouses(tileIdx, n) {
    const old = this.houseGroups[tileIdx];
    if (old) { this.scene.remove(old); disposeGroup(old); this.houseGroups[tileIdx] = null; }
    if (n <= 0) return;
    const t = this._tiles?.[tileIdx] || TILES[tileIdx];
    const pos = tilePosition(tileIdx);
    const { dir } = tileFrame(tileIdx);
    const cx = pos.x + dir.x * 0.32;
    const cz = pos.z + dir.z * 0.32;
    const industry = t.type === 'property' ? t.color : null;
    const level = Math.min(5, Math.max(1, n | 0));
    const g = buildIndustryHouse(industry, level, cx, cz, {
      groups: this._groups,
      landmarkKind: t.landmarkKind || null,
    });
    // 略朝向棋盘外侧，层次更清晰
    g.rotation.y = Math.atan2(dir.x, dir.z) * 0.15;
    this.scene.add(g);
    this.houseGroups[tileIdx] = g;

    // Optional GLB landmark override for map-specific tiles
    if (level >= 5 || t.landmarkKind) {
      const mapId = this._mapId || 'classic-biz';
      const targetHeight = level >= 5 ? 2.2 : 1.15;
      loadNormalizedGLB(`/models/maps/${mapId}/tile_${tileIdx}.glb`, { targetHeight }).then((glb) => {
        if (!glb || this.houseGroups[tileIdx] !== g) return;
        const oldChildren = [...g.children];
        for (const ch of oldChildren) {
          g.remove(ch);
          disposeGroup(ch);
        }
        glb.position.set(cx, TILE_H, cz);
        g.add(glb);
      });
    }
  }

  // ---------- 公司总部（幕墙贴图 + 行业招牌 + 底座；大人数自动缩小） ----------
  setCompany(playerId, company, playerName) {
    const old = this.hqs[playerId];
    if (old) { this.scene.remove(old); disposeGroup(old); this.hqs[playerId] = null; }
    if (!company) return;
    const crowd = this.playerCount > 12;
    const color = PLAYER_COLORS[playerId % PLAYER_COLORS.length];
    const css = PLAYER_COLORS_CSS[playerId % PLAYER_COLORS.length];
    const ind = resolveGroup(company.industry, this._groups) || { icon: '🏢', name: L('Công ty', 'Company'), hex: color, css };
    const g = new THREE.Group();
    const angle = (playerId / this.playerCount) * Math.PI * 2 + Math.PI / 6;
    const r = crowd ? 6.3 : 4.8;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const h = (1.0 + 0.55 * company.level) * (crowd ? 0.65 : 1);
    const bodyW = crowd ? 0.55 : 0.72;
    const bodyD = crowd ? 0.55 : 0.72;

    // 底座：金属包边贴图
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 1.35, 0.14, bodyD * 1.35),
      stdMat('hq_cladding', {
        color: 0xffffff, roughness: 0.4, metalness: 0.55,
        repeat: 1, offsetX: 0, offsetY: 0,
      })
    );
    if (!TEX.hq_cladding) plinth.material.color.setHex(0x2c3e50);
    plinth.position.set(x, 0.12, z);
    plinth.castShadow = plinth.receiveShadow = true;
    g.add(plinth);

    // 主体：行业立面贴图（与地块建筑同套材质）
    const bodyMat = towerMat(6 + company.level * 2, 0.55, company.industry, {
      landmark: company.level >= 4,
      groups: this._groups,
    });
    // 略染玩家色，但保持贴图可见（用偏白 tint）
    bodyMat.color = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55);
    const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, h, bodyD), bodyMat);
    body.position.set(x, 0.2 + h / 2, z);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // 侧面窄条：金属包边
    const rimMat = stdMat('hq_cladding', {
      color: 0xffffff, roughness: 0.35, metalness: 0.6, repeat: 1, offsetX: 0, offsetY: 0,
    });
    if (!TEX.hq_cladding) rimMat.color.setHex(0x3a4a5c);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const isX = dx !== 0;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(isX ? 0.06 : bodyW * 0.92, h * 0.98, isX ? bodyD * 0.92 : 0.06),
        rimMat
      );
      strip.position.set(x + dx * (bodyW / 2 + 0.02), 0.2 + h / 2, z + dz * (bodyD / 2 + 0.02));
      g.add(strip);
    }

    // 行业色屋顶 + IPO 金顶
    const roofMat = new THREE.MeshStandardMaterial({
      color: company.ipo ? 0xf0c75e : (ind.hex ?? color),
      roughness: 0.35,
      metalness: company.ipo ? 0.7 : 0.25,
      emissive: company.ipo ? 0x886600 : 0x000000,
      emissiveIntensity: company.ipo ? 0.35 : 0,
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 1.08, 0.1, bodyD * 1.08), roofMat);
    roof.position.set(x, 0.2 + h + 0.05, z);
    g.add(roof);

    // 正面行业招牌贴图（Canvas：图标 + 行业名 + 玩家色条），朝外可读
    const logoTex = this._makeCompanyLogoTex(playerName, company, ind, css, crowd);
    const logoH = crowd ? 0.28 : 0.38;
    const logoW = crowd ? 0.48 : 0.62;
    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(logoW, logoH),
      new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, depthWrite: false })
    );
    const out = new THREE.Vector3(x, 0, z);
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
    out.normalize();
    logo.position.set(
      x + out.x * (bodyD / 2 + 0.04),
      0.2 + h * 0.52,
      z + out.z * (bodyD / 2 + 0.04)
    );
    logo.lookAt(logo.position.x + out.x, logo.position.y, logo.position.z + out.z);
    g.add(logo);

    // 灯塔
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(crowd ? 0.1 : 0.14, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 1.25 })
    );
    beacon.position.set(x, 0.2 + h + 0.28, z);
    g.add(beacon);

    // 头顶名牌
    const [nc, nctx] = makeCanvas(256, 72);
    nctx.fillStyle = css;
    nctx.beginPath();
    nctx.roundRect(0, 0, 256, 72, 16);
    nctx.fill();
    nctx.fillStyle = '#fff';
    nctx.font = `700 ${crowd ? 38 : 28}px ${CANVAS_FONT}`;
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    const tag = company.ipo ? 'IPO·' : '';
    nctx.fillText(crowd ? `${tag}Lv${company.level}` : `${playerName}·${tag}Lv${company.level}`, 128, 38, 240);
    const ntex = new THREE.CanvasTexture(nc);
    ntex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: ntex, transparent: true }));
    sprite.scale.set(crowd ? 1.2 : 2.8, crowd ? 0.34 : 0.72, 1);
    sprite.position.set(x, 0.2 + h + (crowd ? 0.55 : 0.95), z);
    g.add(sprite);

    g.userData.hqMeta = { playerId, company, playerName, css, crowd, logoMesh: logo };
    this.scene.add(g);
    this.hqs[playerId] = g;
  }

  /** 公司正面招牌贴图 */
  _makeCompanyLogoTex(playerName, company, ind, css, crowd) {
    const [c, ctx] = makeCanvas(256, 160);
    // 玻璃底
    ctx.fillStyle = '#1a2a3c';
    ctx.fillRect(0, 0, 256, 160);
    // 玩家色顶条
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 256, 28);
    // 行业色底条
    ctx.fillStyle = ind.css || css;
    ctx.fillRect(0, 132, 256, 28);
    // 图标
    ctx.font = `${crowd ? 48 : 56}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ind.icon || '🏢', 128, 70);
    // 行业名
    ctx.fillStyle = '#e8f0ff';
    ctx.font = `700 ${crowd ? 18 : 20}px ${CANVAS_FONT}`;
    ctx.fillText(ind.name || L('Công ty', 'Company'), 128, 118, 236);
    // 金边
    ctx.strokeStyle = company.ipo ? '#f0c75e' : 'rgba(180,200,230,0.5)';
    ctx.lineWidth = company.ipo ? 6 : 3;
    ctx.strokeRect(4, 4, 248, 152);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  // ---------- 智能镜头 ----------
  setFollow(playerId) { this.activeToken = playerId ?? -1; }

  /**
   * 设置镜头模式
   * @param {'follow'|'free'|'orbit'} mode
   */
  setCameraMode(mode) {
    if (this._lookMode) this.setLookMode(false);
    const m = mode === 'orbit' || mode === 'free' ? mode : 'follow';
    this.cameraMode = m;
    this.followEnabled = m === 'follow';
    this._manualUntil = 0;
    if (m === 'orbit') {
      // 以当前距离为环绕半径
      const dist = this.camera.position.distanceTo(this.controls.target);
      this._orbitRadius = Math.min(52, Math.max(18, dist || 34));
      const p = this.camera.position;
      this._orbitAngle = Math.atan2(p.x, p.z);
      this.controls.target.set(0, 0.2, 0);
    }
    if (m === 'follow') this.refocus();
    return m;
  }

  /** 循环：跟随 → 自由 → 通天观战 → 跟随 */
  cycleCameraMode() {
    const order = ['follow', 'free', 'orbit'];
    const i = order.indexOf(this.cameraMode);
    return this.setCameraMode(order[(i + 1) % order.length]);
  }

  /** 立即恢复跟随并重新取景 */
  refocus() {
    if (this._lookMode) this.setLookMode(false);
    this.cameraMode = 'follow';
    this.followEnabled = true;
    this._manualUntil = 0;
  }

  /**
   * WASD + 双击鼠标方向控制
   * @param {HTMLCanvasElement} canvas
   */
  _bindWalkLookControls(canvas) {
    const isTyping = () => {
      const t = document.activeElement;
      if (!t) return false;
      const tag = (t.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
    };

    const setKey = (code, down) => {
      if (code === 'KeyW' || code === 'ArrowUp') this._keys.w = down;
      else if (code === 'KeyS' || code === 'ArrowDown') this._keys.s = down;
      else if (code === 'KeyA' || code === 'ArrowLeft') this._keys.a = down;
      else if (code === 'KeyD' || code === 'ArrowRight') this._keys.d = down;
      else if (code === 'ShiftLeft' || code === 'ShiftRight') this._keys.shift = down;
    };

    addEventListener('keydown', (e) => {
      if (isTyping()) return;
      // 空格掷骰等全局热键不拦截；仅处理 WASD
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        setKey(e.code, true);
        if (e.code.startsWith('Arrow') || e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
          e.preventDefault();
        }
        // 移动时暂停自动跟随/环绕
        this._manualUntil = performance.now() + 6000;
        if (this.cameraMode === 'follow' || this.cameraMode === 'orbit') {
          // 临时保持模式，但不抢回镜头
        }
      }
      if (e.code === 'Escape' && this._lookMode) {
        this.setLookMode(false);
      }
    });
    addEventListener('keyup', (e) => {
      setKey(e.code, false);
    });
    addEventListener('blur', () => {
      this._keys = { w: false, a: false, s: false, d: false, shift: false };
    });

    // 双击画布：开关鼠标方向控制（Pointer Lock）
    canvas.addEventListener('dblclick', (e) => {
      // 忽略 UI 上的双击
      if (e.target !== canvas) return;
      e.preventDefault();
      this.setLookMode(!this._lookMode);
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      if (!locked && this._lookMode) {
        // 用户按 Esc 退出锁定
        this._lookMode = false;
        this.controls.enabled = true;
        this._syncOrbitFromCamera();
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this._lookMode || document.pointerLockElement !== canvas) return;
      this._lookYaw -= e.movementX * this._lookSens;
      this._lookPitch -= e.movementY * this._lookSens;
      // 限制俯仰，避免翻转
      const maxP = 1.2; // ~69°
      const minP = -1.35;
      this._lookPitch = Math.max(minP, Math.min(maxP, this._lookPitch));
    });
  }

  /**
   * 进入/退出鼠标方向控制
   * @param {boolean} on
   */
  setLookMode(on) {
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    if (on) {
      // 从当前朝向初始化 yaw/pitch
      this.camera.getWorldDirection(this._fwd);
      this._lookYaw = Math.atan2(-this._fwd.x, -this._fwd.z);
      this._lookPitch = Math.asin(Math.max(-1, Math.min(1, this._fwd.y)));
      this._lookMode = true;
      this.controls.enabled = false;
      this._manualUntil = performance.now() + 999999;
      // 切到 free，避免跟随抢镜头
      this.cameraMode = 'free';
      this.followEnabled = false;
      try {
        canvas.requestPointerLock?.();
      } catch { /* */ }
      this._flashCamHint(L(
        '🖱️ Điều khiển góc nhìn: Di chuyển chuột xoay · WASD di chuyển · Esc thoát',
        '🖱️ Free-look: Move mouse to turn · WASD to move · Esc to exit',
      ));
    } else {
      this._lookMode = false;
      this.controls.enabled = true;
      this._manualUntil = performance.now() + 4000;
      this._syncOrbitFromCamera();
      if (document.pointerLockElement === canvas) {
        try { document.exitPointerLock?.(); } catch { /* */ }
      }
      this._flashCamHint(L(
        'Đã thoát góc nhìn tự do · Kéo chuột xoay / WASD di chuyển',
        'Exited free-look · Drag to orbit / WASD to pan',
      ));
    }
  }

  /** 轻量提示（不依赖 UI 模块） */
  _flashCamHint(msg) {
    let el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._camHintT);
    this._camHintT = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  /** 根据 yaw/pitch 更新相机朝向，并同步 Orbit target */
  _applyLookOrientation() {
    const cy = Math.cos(this._lookYaw);
    const sy = Math.sin(this._lookYaw);
    const cp = Math.cos(this._lookPitch);
    const sp = Math.sin(this._lookPitch);
    // 前向（Three 默认 -Z 为前）
    this._fwd.set(-sy * cp, sp, -cy * cp).normalize();
    const lookAt = this.camera.position.clone().addScaledVector(this._fwd, 12);
    this.camera.lookAt(lookAt);
    this.controls.target.copy(lookAt);
  }

  /** 退出 look 后让 OrbitControls 与当前相机一致 */
  _syncOrbitFromCamera() {
    this.camera.getWorldDirection(this._fwd);
    this.controls.target.copy(this.camera.position).addScaledVector(this._fwd, 12);
    this.controls.update();
  }

  /**
   * 每帧：WASD 平移（相对镜头水平朝向）
   * @param {number} dt
   */
  _updateWalk(dt) {
    const k = this._keys;
    if (!k || !(k.w || k.a || k.s || k.d)) {
      // look 模式仍要应用鼠标朝向
      if (this._lookMode) this._applyLookOrientation();
      return;
    }

    this._manualUntil = performance.now() + 6000;

    if (this._lookMode) {
      this._applyLookOrientation();
      this.camera.getWorldDirection(this._fwd);
    } else {
      this.camera.getWorldDirection(this._fwd);
    }

    // 水平前进（压平到 XZ）
    this._fwd.y = 0;
    if (this._fwd.lengthSq() < 1e-6) this._fwd.set(0, 0, -1);
    this._fwd.normalize();
    this._right.crossVectors(this._fwd, UP).normalize();

    this._move.set(0, 0, 0);
    if (k.w) this._move.add(this._fwd);
    if (k.s) this._move.sub(this._fwd);
    if (k.d) this._move.add(this._right);
    if (k.a) this._move.sub(this._right);
    if (this._move.lengthSq() < 1e-6) return;
    this._move.normalize();

    const speed = this._moveSpeed * (k.shift ? 2.2 : 1) * dt;
    this.camera.position.addScaledVector(this._move, speed);
    this.controls.target.addScaledVector(this._move, speed);

    // 高度限制，避免钻地/飞太高
    this.camera.position.y = Math.max(2.5, Math.min(55, this.camera.position.y));

    if (this._lookMode) this._applyLookOrientation();
  }

  onPick(cb) {
    const ray = new THREE.Raycaster();
    const ptr = new THREE.Vector2();
    let downPos = null;
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', e => { downPos = [e.clientX, e.clientY]; });
    el.addEventListener('pointerup', e => {
      if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 6) return;
      // CSS 手牌在独立层，不会点到 canvas；保留兼容
      if (e.target?.closest?.('#hand-fan, #card-cast-fx')) return;
      ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ptr, this.camera);
      const hits = ray.intersectObjects(this.tileMeshes, false);
      if (hits.length) cb(hits[0].object.userData.tileIndex, e.clientX, e.clientY);
    });
  }

  start() {
    const loop = (now) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.time ? (now - this.time) / 1000 : 0.016);
      this.time = now;
      for (const a of [...this.animations]) a.update(now);

      // 智能镜头
      if (this.cameraMode === 'orbit' && now > this._manualUntil) {
        // 通天观战：绕棋盘中心自动旋转
        this._orbitAngle += dt * this._orbitSpeed;
        const r = this._orbitRadius;
        const elev = this._orbitElev;
        const cosE = Math.cos(elev);
        const sinE = Math.sin(elev);
        const desired = new THREE.Vector3(
          Math.sin(this._orbitAngle) * r * cosE,
          r * sinE + 1.2,
          Math.cos(this._orbitAngle) * r * cosE,
        );
        const k = 1 - Math.exp(-dt * 3.2);
        this.camera.position.lerp(desired, k);
        this.controls.target.lerp(new THREE.Vector3(0, 0.2, 0), 1 - Math.exp(-dt * 4));
      } else if (this.cameraMode === 'follow' && this.followEnabled && now > this._manualUntil) {
        // 跟随：追踪当前棋子，保留用户缩放；用户拖转 4 秒后再接管
        const tk = this.tokens[this.activeToken];
        if (tk) {
          const tp = tk.position;
          const tgt = this.controls.target;
          const dist = Math.min(45, Math.max(14, this.camera.position.distanceTo(tgt)));
          const dir = new THREE.Vector3(tp.x, 0, tp.z);
          if (dir.lengthSq() < 0.3) dir.set(0.7, 0, 0.7);
          dir.normalize().applyAxisAngle(UP, -0.55);
          const elev = 33 * DEG;
          const desired = tp.clone()
            .addScaledVector(dir, dist * Math.cos(elev))
            .add(new THREE.Vector3(0, dist * Math.sin(elev), 0));
          const k = 1 - Math.exp(-dt * 2.0);
          this.camera.position.lerp(desired, k);
          tgt.lerp(tp, 1 - Math.exp(-dt * 4));
        }
      }
      // WASD 平移（任意模式可用；look 模式下同时处理鼠标朝向）
      this._updateWalk?.(dt);

      // free / 默认：OrbitControls（look 模式已禁用）
      if (!this._lookMode) this.controls.update();
      this._tickWorldDanmaku(now);
      this.renderer.render(this.scene, this.camera);
      this.labelRenderer?.render(this.scene, this.camera);
    };
    requestAnimationFrame(loop);
  }
}
