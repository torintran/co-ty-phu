// Shared 2D-canvas helpers for baked textures (tile tops, labels, logos).
export function makeCanvas(w = 256, h = 256) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

export const CANVAS_FONT = '"Be Vietnam Pro", "Segoe UI", system-ui, sans-serif';
