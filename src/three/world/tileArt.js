// Canvas-baked texture for each tile top (header, icon, name, price).
import { makeCanvas, CANVAS_FONT } from './canvas.js';
import * as THREE from 'three';
import { INDUSTRIES, formatMoney } from '../../data/tiles.js';
import { TILE_ART, resolveGroup, tileArtKey } from './materials.js';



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

/**
 * 地砖顶面贴图（512×512 高清烘焙：艺术底图 + 区域色顶栏 + 底部渐变遮罩 + 清晰越南语/英语名称与价格）
 * @param {object} t
 * @param {number} [idx=-1]
 * @param {object} [groups=INDUSTRIES]
 */
export function makeTileTopTexture(t, idx = -1, groups = INDUSTRIES) {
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
