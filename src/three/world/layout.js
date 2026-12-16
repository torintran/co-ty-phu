// Board geometry constants (tile size, positions, token slots) and player colours/token names.
import * as THREE from 'three';
import { tr } from '../../i18n/index.js';

export const MAX_PLAYERS = 34;

// 34 色：前 8 色高对比度固定（2~8 人好友局辨识度极佳），其余按黄金角 hue 生成
export function buildColors() {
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

export const _colors = buildColors();

export const PLAYER_COLORS = _colors.hex;

export const PLAYER_COLORS_CSS = _colors.css;

/**
 * Owner details for World.setOwner from a game state (offline Game or online mirror).
 * @param {{ owner: number[], players: { name: string }[], mortgaged?: Set<number> }} game
 * @param {number} tileIdx
 * @returns {{ color: number, css: string, name: string, mortgaged: boolean } | null}
 */
export function ownerInfo(game, tileIdx) {
  const o = game?.owner?.[tileIdx];
  if (o == null || o < 0) return null;
  return {
    color: PLAYER_COLORS[o],
    css: PLAYER_COLORS_CSS[o],
    name: game.players?.[o]?.name || '',
    mortgaged: !!game.mortgaged?.has?.(tileIdx),
  };
}

/** Locale keys of the 8 token kinds (index = player id % 8). Names live in src/i18n/locales/*.js. */
export const TOKEN_LABELS = [
  'token.motorbike',
  'token.sportsCar',
  'token.conicalHat',
  'token.dragonBoat',
  'token.bulletTrain',
  'token.jetPlane',
  'token.aiRobot',
  'token.shibaPup',
];

/** Translated token names: TOKEN_NAMES[i] and TOKEN_NAMES.map(fn) follow the current language. */
export const TOKEN_NAMES = new Proxy(TOKEN_LABELS, {
  get(target, prop) {
    if (typeof prop === 'string' && /^\d+$/.test(prop)) {
      const key = target[Number(prop)];
      return key ? tr(key) : undefined;
    }
    if (prop === 'map') {
      return (fn) => target.map((key, i) => fn(tr(key), i));
    }
    return Reflect.get(target, prop);
  },
});

export const HALF = 10;

export const TILE = 2;

export const TILE_H = 0.35;

export const DEG = Math.PI / 180;

export const UP = new THREE.Vector3(0, 1, 0);

export function tilePosition(i) {
  i = ((i % 40) + 40) % 40;
  if (i <= 10) return new THREE.Vector3(HALF - TILE * i, TILE_H, HALF);
  if (i <= 20) return new THREE.Vector3(-HALF, TILE_H, HALF - TILE * (i - 10));
  if (i <= 30) return new THREE.Vector3(-HALF + TILE * (i - 20), TILE_H, -HALF);
  return new THREE.Vector3(HALF, TILE_H, -HALF + TILE * (i - 30));
}

/** 棋子槽位：≤6 人用 2×3；7~8 人用紧凑 2×4；更多人用动态网格 */
export function slotLayout(count) {
  if (count <= 6) return { cols: 2, rows: 3, span: 0.95 };
  if (count <= 8) return { cols: 2, rows: 4, span: 1.05 };
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  return { cols, rows, span: 1.62 };
}

export function tokenSlot(i, playerId, count = 6) {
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
export function tokenScale(count) {
  if (count <= 6) return 1;
  if (count <= 8) return 0.86;
  return Math.max(0.45, Math.min(1, 3.4 / slotLayout(count).cols));
}

export function tileFrame(i) {
  if (i <= 10)      return { dir: new THREE.Vector3(0, 0, -1), tan: new THREE.Vector3(1, 0, 0) };
  if (i <= 20)      return { dir: new THREE.Vector3(1, 0, 0),  tan: new THREE.Vector3(0, 0, 1) };
  if (i <= 30)      return { dir: new THREE.Vector3(0, 0, 1),  tan: new THREE.Vector3(1, 0, 0) };
  return                   { dir: new THREE.Vector3(-1, 0, 0), tan: new THREE.Vector3(0, 0, 1) };
}
