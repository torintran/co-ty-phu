// Small DOM/game helpers shared by UI mixins.
import { INDUSTRIES, TILES } from '../data/tiles.js';

export const $ = (s) => document.querySelector(s);

export const ownable = (t) => ['property', 'railroad', 'utility'].includes(t.type);

export const gameTiles = (game) => game?.tiles || TILES;

export const gameGroups = (game) => game?.groups || INDUSTRIES;

export function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
