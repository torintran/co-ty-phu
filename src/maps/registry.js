// Modular Map Pack Registry & Game Mode Lookup
import { GAME_MODES, validateMapPack, liveText } from './schema.js';
import { VIETNAM_MAP } from './vietnam.js';
import { CLASSIC_BIZ_MAP } from './classic-biz.js';
import { JAPAN_MAP } from './world/japan.js';
import { EUROPE_MAP } from './world/europe.js';

export const DEFAULT_MAP_ID = 'vietnam';
export const DEFAULT_MODE_ID = 'tycoon';

const MAP_REGISTRY = new Map();

/**
 * Register a MapPack into the global registry (validates 40 tiles & group references).
 * @param {object} mapPack
 */
export function registerMap(mapPack) {
  validateMapPack(mapPack);
  liveText(mapPack);
  mapPack.tiles.forEach(liveText);
  Object.values(mapPack.groups || {}).forEach(liveText);
  MAP_REGISTRY.set(mapPack.id, mapPack);
  return mapPack;
}

/**
 * Get a MapPack by id, falling back to DEFAULT_MAP_ID ('vietnam').
 * @param {string} [id]
 */
export function getMap(id) {
  if (id && MAP_REGISTRY.has(id)) return MAP_REGISTRY.get(id);
  return MAP_REGISTRY.get(DEFAULT_MAP_ID);
}

/**
 * Return all registered MapPacks in registration order.
 */
export function listMaps() {
  return Array.from(MAP_REGISTRY.values());
}

/**
 * Get a GameMode by id ('party' | 'tycoon'), falling back to 'tycoon'.
 * @param {string} [id]
 */
export function getGameMode(id) {
  if (id && GAME_MODES[id]) return GAME_MODES[id];
  return GAME_MODES[DEFAULT_MODE_ID];
}

// Register built-in maps in display order
registerMap(VIETNAM_MAP);
registerMap(CLASSIC_BIZ_MAP);
registerMap(JAPAN_MAP);
registerMap(EUROPE_MAP);

export { GAME_MODES };
