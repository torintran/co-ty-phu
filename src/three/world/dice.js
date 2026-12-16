// World mixin: luxury 3D rounded lacquer dice (ivory + royal crimson with 3D metallic pips) and roll animation.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { diceQuaternionFor } from './diceFaces.js';
import { soundManager } from '../../audio.js';

const DIE_SIZE = 0.76;
const DIE_HALF = DIE_SIZE / 2;
const _spinQuat = new THREE.Quaternion();
const _spinEuler = new THREE.Euler();

// 2D pip coordinates in [-1, 1] per face value (1..6)
const PIP_LAYOUT = {
  1: [[0, 0]],
  2: [[-0.5, -0.5], [0.5, 0.5]],
  3: [[-0.54, -0.54], [0, 0], [0.54, 0.54]],
  4: [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]],
  5: [[-0.52, -0.52], [0.52, -0.52], [0, 0], [-0.52, 0.52], [0.52, 0.52]],
  6: [[-0.5, -0.58], [0.5, -0.58], [-0.5, 0], [0.5, 0], [-0.5, 0.58], [0.5, 0.58]],
};

// Matches DICE_FACE_VALUES = [2, 5, 1, 6, 3, 4] and diceQuaternionFor(v)
const FACE_BASIS = [
  { val: 2, n: [1, 0, 0],  u: [0, 0, -1], v: [0, 1, 0] },
  { val: 5, n: [-1, 0, 0], u: [0, 0, 1],  v: [0, 1, 0] },
  { val: 1, n: [0, 1, 0],  u: [1, 0, 0],  v: [0, 0, -1] },
  { val: 6, n: [0, -1, 0], u: [1, 0, 0],  v: [0, 0, 1] },
  { val: 3, n: [0, 0, 1],  u: [1, 0, 0],  v: [0, 1, 0] },
  { val: 4, n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
];

function buildLuxuryDie({ bodyColor, pipColor, accentPipColor, rimColor }) {
  const group = new THREE.Group();

  // Smoothly beveled lacquer die body
  const bodyGeo = new RoundedBoxGeometry(DIE_SIZE, DIE_SIZE, DIE_SIZE, 5, 0.11);
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: bodyColor,
    roughness: 0.16,
    metalness: 0.05,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
  });
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Subtle recessed ring + gleaming metallic dome for each 3D pip
  const pipGeo = new THREE.SphereGeometry(0.064, 16, 12);
  const pipGeoBig = new THREE.SphereGeometry(0.095, 18, 14);
  const ringGeo = new THREE.RingGeometry(0.058, 0.076, 18);
  const ringGeoBig = new THREE.RingGeometry(0.088, 0.112, 20);

  const pipMat = new THREE.MeshStandardMaterial({
    color: pipColor,
    roughness: 0.2,
    metalness: 0.85,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentPipColor,
    roughness: 0.22,
    metalness: 0.45,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: rimColor,
    roughness: 0.55,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });

  const spread = DIE_SIZE * 0.42;
  const upAxis = new THREE.Vector3(0, 0, 1);

  for (const face of FACE_BASIS) {
    const n = new THREE.Vector3(...face.n);
    const u = new THREE.Vector3(...face.u);
    const v = new THREE.Vector3(...face.v);
    const faceQuat = new THREE.Quaternion().setFromUnitVectors(upAxis, n);
    const isOne = face.val === 1;
    const isAccent = face.val === 1 || face.val === 4;

    for (const [px, py] of PIP_LAYOUT[face.val]) {
      const pos = new THREE.Vector3()
        .addScaledVector(n, DIE_HALF - 0.022)
        .addScaledVector(u, px * spread)
        .addScaledVector(v, py * spread);

      const pip = new THREE.Mesh(isOne ? pipGeoBig : pipGeo, isAccent ? accentMat : pipMat);
      pip.position.copy(pos);
      // Slightly flatten along the face normal so pips sit cleanly inlaid
      pip.quaternion.copy(faceQuat);
      pip.scale.set(1, 1, 0.55);
      group.add(pip);

      const ring = new THREE.Mesh(isOne ? ringGeoBig : ringGeo, rimMat);
      ring.position.copy(pos).addScaledVector(n, 0.024);
      ring.quaternion.copy(faceQuat);
      group.add(ring);
    }
  }
  return group;
}

export class DiceMixin {
  // ---------- 骰子 ----------
  _buildDice() {
    // Pair matching the menu diorama: 1 Ivory Pearl die + 1 Royal Crimson lacquer die with gold pips
    const themes = [
      { bodyColor: 0xf4eee0, pipColor: 0xd4a017, accentPipColor: 0xc82333, rimColor: 0x9e8a64 },
      { bodyColor: 0x9e1c24, pipColor: 0xf4c95d, accentPipColor: 0xffe28a, rimColor: 0x5c0e14 },
    ];
    this.dice = themes.map((theme, k) => {
      const die = buildLuxuryDie(theme);
      die.position.set(k === 0 ? -0.95 : 0.95, 0.62, 0);
      die.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.scene.add(die);
      return die;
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
    let lastNow = start;
    return new Promise(resolve => {
      const anim = {
        update: (now) => {
          const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
          lastNow = now;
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
                _spinEuler.set(vels[i].x * dt, vels[i].y * dt, vels[i].z * dt);
                _spinQuat.setFromEuler(_spinEuler);
                d.quaternion.premultiply(_spinQuat);
                vels[i].multiplyScalar(Math.pow(0.985, dt * 60));
                d.position.y = 1.6 + Math.abs(Math.sin(t * 9 + i)) * 0.9 * (1 - diceK);
              } else {
                if (!settleFrom[i]) settleFrom[i] = d.quaternion.clone();
                const kk = (diceK - 0.55) / 0.45;
                const e = 1 - Math.pow(1 - kk, 3);
                d.quaternion.slerpQuaternions(settleFrom[i], targets[i], e);
                d.position.y = 0.62 + Math.abs(Math.sin(kk * Math.PI)) * 0.35 * (1 - kk);
              }
            });
          } else {
            active.forEach((d, i) => { d.quaternion.copy(targets[i]); d.position.y = 0.62; });
          }

          if (t >= totalSec) {
            active.forEach((d, i) => { d.quaternion.copy(targets[i]); d.position.y = 0.62; });
            if (single) { this.dice[1].visible = true; this.dice[0].position.x = -0.95; }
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
}
