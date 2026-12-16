// Canvas-baked card for each tile top (colour band, icon area, name, price).
import { makeCanvas, CANVAS_FONT } from './canvas.js';
import * as THREE from 'three';
import { INDUSTRIES, formatMoney } from '../../data/tiles.js';
import { resolveGroup } from './materials.js';

export function resolveTileIcon(t, idx = -1, groups = INDUSTRIES) {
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

export function wrapCanvasText(ctx, text, maxWidth, maxLines = 2) {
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

/** Band colour for non-property tiles (properties use their group colour). */
export const TILE_TYPE_HEX = {
  railroad: 0x4a4a52, utility: 0x6a7480, go: 0xa03030, gotojail: 0xa03030, jail: 0x2a3a68,
  chance: 0xc06020, chest: 0x2a6a98, tax: 0x7a2838, parking: 0x2a7a78, lottery: 0xb8860b, hospital: 0x2d8a68,
};

const hexCss = (hex) => `#${(hex >>> 0).toString(16).padStart(6, '0').slice(-6)}`;

/** Dark or white text, whichever reads better on a CSS colour (hex or hsl). */
export function readableInk(css) {
  const c = new THREE.Color();
  try { c.setStyle(css); } catch { return '#ffffff'; }
  const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; // linear
  return lum > 0.32 ? '#13233a' : '#ffffff';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Fits `text` into at most `maxLines` lines, shrinking the font from `size` down to `min`. */
function fitText(ctx, text, maxW, size, min, maxLines, weight = 800) {
  for (let fs = size; fs >= min; fs -= 2) {
    ctx.font = `${weight} ${fs}px ${CANVAS_FONT}`;
    const lines = wrapCanvasText(ctx, text, maxW, maxLines);
    if (lines.every((ln) => ctx.measureText(ln).width <= maxW)) return { fs, lines };
  }
  ctx.font = `${weight} ${min}px ${CANVAS_FONT}`;
  return { fs: min, lines: wrapCanvasText(ctx, text, maxW, maxLines) };
}

/** Vertical layout of the tile card, in texture pixels from the board-centre edge (top). */
export const TILE_LAYOUT = { size: 512, band: 128, iconY: 214, nameY: 352, priceY: 452 };

/**
 * Tile top card (512×512, flat and high-contrast so it stays sharp when small):
 * coloured band at the board-centre edge, icon area (a 3D prop stands there on special tiles),
 * the tile name and a price or tax pill near the outer edge.
 * @param {object} t
 * @param {number} [idx=-1]
 * @param {object} [groups=INDUSTRIES]
 * When the tile is owned, the card gets a thick frame in the owner's colour and the price pill
 * becomes a name ribbon in that colour; a mortgaged tile is greyed and stamped.
 * @param {{ hasProp?: boolean, owner?: { name: string, css: string } | null, mortgaged?: boolean }} [opts]
 */
export function makeTileTopTexture(t, idx = -1, groups = INDUSTRIES, opts = {}) {
  const { size: S, band, iconY, nameY, priceY } = TILE_LAYOUT;
  const [c, ctx] = makeCanvas(S, S);
  const grp = t?.type === 'property' ? resolveGroup(t.color, groups) : null;
  const bandCss = grp?.css || hexCss(TILE_TYPE_HEX[t?.type] ?? 0x556677);
  const name = t?.name || '';
  let price = '';
  if (t?.type === 'property' || t?.type === 'railroad' || t?.type === 'utility') price = formatMoney(t.price);
  else if (t?.type === 'tax') price = `− ${formatMoney(t.amount)}`;

  // paper card
  const paper = ctx.createLinearGradient(0, 0, 0, S);
  paper.addColorStop(0, '#fbf8ef');
  paper.addColorStop(1, '#efe8d6');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, S, S);
  ctx.fillStyle = bandCss; // faint wash of the band colour so groups read at a glance
  ctx.globalAlpha = 0.09;
  ctx.fillRect(0, band, S, S - band);
  ctx.globalAlpha = 1;

  // colour band toward the board centre
  ctx.fillStyle = bandCss;
  ctx.fillRect(0, 0, S, band);
  const sheen = ctx.createLinearGradient(0, 0, 0, band);
  sheen.addColorStop(0, 'rgba(255,255,255,0.18)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.12)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, S, band);
  ctx.fillStyle = 'rgba(20, 30, 48, 0.85)';
  ctx.fillRect(0, band, S, 4);

  // icon area
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (opts.hasProp) {
    const sh = ctx.createRadialGradient(S / 2, iconY + 10, 8, S / 2, iconY + 10, 92);
    sh.addColorStop(0, 'rgba(30, 36, 48, 0.32)');
    sh.addColorStop(1, 'rgba(30, 36, 48, 0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(S / 2, iconY + 10, 96, 60, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillStyle = bandCss;
    ctx.globalAlpha = 0.16;
    ctx.beginPath();
    ctx.arc(S / 2, iconY, 66, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = bandCss;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.font = '78px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
    ctx.fillStyle = '#1b2638';
    ctx.fillText(resolveTileIcon(t, idx, groups), S / 2, iconY + 4);
  }

  // name
  const maxW = S - 56;
  // one big line when it fits, otherwise two smaller lines kept clear of the price pill
  let fs = 0;
  let lines = [name];
  for (let f = 66; f >= 50 && !fs; f -= 2) {
    ctx.font = `800 ${f}px ${CANVAS_FONT}`;
    if (ctx.measureText(name).width <= maxW) fs = f;
  }
  if (!fs) ({ fs, lines } = fitText(ctx, name, maxW, 52, 34, 2));
  ctx.font = `800 ${fs}px ${CANVAS_FONT}`;
  const lineH = Math.round(fs * 1.1);
  const y0 = (lines.length > 1 ? nameY - 14 : nameY) - ((lines.length - 1) * lineH) / 2;
  ctx.fillStyle = '#13233a';
  lines.forEach((ln, i) => ctx.fillText(ln, S / 2, y0 + i * lineH, maxW));

  const owner = opts.owner && opts.owner.css ? opts.owner : null;
  if (owner) {
    // owner ribbon in the player's colour, replacing the price
    const label = `🚩 ${owner.name || ''}`.trim();
    const { fs: ofs } = fitText(ctx, label, S - 110, 46, 28, 1);
    ctx.font = `800 ${ofs}px ${CANVAS_FONT}`;
    const w = Math.min(S - 40, ctx.measureText(label).width + 70);
    roundRect(ctx, (S - w) / 2, priceY - 40, w, 80, 40);
    ctx.fillStyle = owner.css;
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.stroke();
    ctx.fillStyle = readableInk(owner.css);
    ctx.fillText(label, S / 2, priceY + 2, w - 30);
  } else if (price) {
    // price / tax pill
    ctx.font = `800 48px ${CANVAS_FONT}`;
    const w = Math.min(S - 60, ctx.measureText(price).width + 70);
    roundRect(ctx, (S - w) / 2, priceY - 37, w, 74, 37);
    ctx.fillStyle = t.type === 'tax' ? '#8a1f2c' : '#13233a';
    ctx.fill();
    ctx.fillStyle = t.type === 'tax' ? '#ffffff' : '#f8d46c';
    ctx.fillText(price, S / 2, priceY + 2, w - 24);
  }

  if (owner && opts.mortgaged) {
    // grey wash + hatch + stamp: the owner keeps it, but it collects no rent
    ctx.fillStyle = 'rgba(70, 76, 88, 0.42)';
    ctx.fillRect(0, 0, S, S);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 10;
    for (let x = -S; x < S; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, S);
      ctx.lineTo(x + S, 0);
      ctx.stroke();
    }
    ctx.translate(S / 2, nameY - 70);
    ctx.rotate(-0.22);
    const stamp = String(opts.mortgagedLabel || 'MORTGAGED').toUpperCase();
    const { fs: sfs } = fitText(ctx, stamp, S - 120, 56, 30, 1, 900);
    ctx.font = `900 ${sfs}px ${CANVAS_FONT}`;
    const sw = Math.min(S - 70, ctx.measureText(stamp).width + 56);
    roundRect(ctx, -sw / 2, -sfs * 0.85, sw, sfs * 1.7, 14);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#b3261e';
    ctx.stroke();
    ctx.fillStyle = '#b3261e';
    ctx.fillText(stamp, 0, 3, sw - 30);
    ctx.restore();
  }

  if (owner) {
    // thick frame in the owner's colour so ownership reads from across the board
    ctx.strokeStyle = owner.css;
    ctx.lineWidth = 28;
    ctx.strokeRect(14, 14, S - 28, S - 28);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 4;
    ctx.strokeRect(30, 30, S - 60, S - 60);
  } else {
    // thin frame
    ctx.strokeStyle = 'rgba(19, 35, 58, 0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, S - 6, S - 6);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
