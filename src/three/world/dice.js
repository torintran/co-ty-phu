// World mixin: 3D dice meshes and roll animation.
import * as THREE from 'three';
import { DICE_FACE_VALUES, diceFaceTexture, diceQuaternionFor } from './diceFaces.js';
import { soundManager } from '../../audio.js';

export class DiceMixin {
  // ---------- 骰子 ----------
  _buildDice() {
    const geo = new THREE.BoxGeometry(0.62, 0.62, 0.62);
    const mats = DICE_FACE_VALUES.map(v => new THREE.MeshStandardMaterial({ map: diceFaceTexture(v), roughness: 0.25 }));
    this.dice = [0, 1].map(k => {
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.position.set(k === 0 ? -0.9 : 0.9, 0.55, 0);
      m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.scene.add(m);
      return m;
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
    return new Promise(resolve => {
      const anim = {
        update: (now) => {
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
                const dt = 1 / 60;
                d.quaternion.premultiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(vels[i].x * dt, vels[i].y * dt, vels[i].z * dt)));
                vels[i].multiplyScalar(0.985);
                d.position.y = 1.6 + Math.abs(Math.sin(t * 9 + i)) * 0.9 * (1 - diceK);
              } else {
                if (!settleFrom[i]) settleFrom[i] = d.quaternion.clone();
                const kk = (diceK - 0.55) / 0.45;
                const e = 1 - Math.pow(1 - kk, 3);
                d.quaternion.slerpQuaternions(settleFrom[i], targets[i], e);
                d.position.y = 0.55 + Math.abs(Math.sin(kk * Math.PI)) * 0.35 * (1 - kk);
              }
            });
          } else {
            active.forEach((d, i) => { d.quaternion.copy(targets[i]); d.position.y = 0.55; });
          }

          if (t >= totalSec) {
            active.forEach((d, i) => { d.quaternion.copy(targets[i]); d.position.y = 0.55; });
            if (single) { this.dice[1].visible = true; this.dice[0].position.x = -0.9; }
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
