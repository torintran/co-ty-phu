// Dice face textures and the rotation that shows a given value on top.
import * as THREE from 'three';
import { makeCanvas } from './canvas.js';
import { UP } from './layout.js';

export function diceFaceTexture(v) {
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

export const DICE_FACE_VALUES = [2, 5, 1, 6, 3, 4];

export function diceQuaternionFor(v) {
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
