// Reusable 8-character token selector used in Start Screen, Online Lobby, and Settings -> Profile.
import { TOKEN_NAMES } from '../three/world.js';
import { tr } from '../i18n/index.js';

export const TOKEN_ICONS = ['🛵', '🏎️', '👒', '🐉', '🚄', '✈️', '🤖', '🐕'];
export const TOKEN_COUNT = TOKEN_ICONS.length;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export function tokenInfo(idx) {
  const i = ((Number(idx) || 0) % TOKEN_COUNT + TOKEN_COUNT) % TOKEN_COUNT;
  return { idx: i, icon: TOKEN_ICONS[i], name: TOKEN_NAMES[i] || '' };
}

/**
 * Render an 8-item token grid HTML.
 * @param {{ selected: number, takenBy?: Record<number, string>, compact?: boolean }} opts
 */
export function renderTokenGridHtml({ selected = 0, takenBy = {}, compact = false } = {}) {
  const items = [];
  for (let i = 0; i < TOKEN_COUNT; i++) {
    const holder = takenBy[i];
    const isSelected = i === selected;
    const isTaken = holder != null && !isSelected;
    const cls = ['tk-opt', isSelected ? 'active' : '', isTaken ? 'taken' : ''].filter(Boolean).join(' ');
    const title = isTaken
      ? tr('token.takenBy', { name: holder })
      : TOKEN_NAMES[i];
    items.push(`
      <button type="button" class="${cls}" data-token="${i}" ${isTaken ? 'disabled' : ''} title="${esc(title)}">
        <span class="tk-icon">${TOKEN_ICONS[i]}</span>
        <span class="tk-name">${esc(TOKEN_NAMES[i])}</span>
        ${isTaken ? `<span class="tk-holder">${esc(holder)}</span>` : ''}
      </button>`);
  }
  return `<div class="tk-grid${compact ? ' tk-compact' : ''}">${items.join('')}</div>`;
}

/** Bind click events on a rendered token grid. */
export function bindTokenGrid(root, onPick) {
  if (!root) return;
  root.querySelectorAll('.tk-opt:not(:disabled)').forEach((btn) => {
    btn.onclick = () => onPick?.(Number(btn.dataset.token));
  });
}
