// Small helpers shared by GameState (src/core/state.js) and its rule mixins.
import { COMPANY_TOTAL_SHARES } from '../../data/tiles.js';
export function emptyMap(keys, val = 0) {
  const obj = {};
  for (const k of keys) obj[k] = val;
  return obj;
}

export const PROPERTY_TYPES = ['property', 'railroad', 'utility'];

/** 规范化公司股权结构（兼容旧存档） */
export function normalizeCompany(c, founderId) {
  if (!c) return null;
  if (!c.holders) {
    c.holders = { [founderId]: COMPANY_TOTAL_SHARES };
    c.totalShares = COMPANY_TOTAL_SHARES;
    c.freeFloat = 0;
    c.ipo = !!c.ipo;
    c.pledged = c.pledged || 0;
  }
  c.totalShares = c.totalShares || COMPANY_TOTAL_SHARES;
  c.freeFloat = c.freeFloat || 0;
  c.pledged = c.pledged || 0;
  c.ipo = !!c.ipo;
  return c;
}
