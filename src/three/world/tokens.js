// World mixin: player tokens (procedural pieces + optional GLB), placement and movement animation.
import * as THREE from 'three';
import { PLAYER_COLORS, TILE_H, tokenScale, tokenSlot } from './layout.js';
import { disposeGroup, stdMat } from './materials.js';
import { loadNormalizedGLB } from '../assetLoader.js';
import { soundManager } from '../../audio.js';
import { JAIL_INDEX } from '../../data/tiles.js';

export class TokensMixin {
  // ---------- 棋子（8 种造型 + 8 高对比度色 + 可选 GLB 替换） ----------
  /** @param {number} playerId @param {number} [tileIndex=0] 初始所在格子（存档续玩用） */
  createToken(playerId, tileIndex = 0) {
    const color = PLAYER_COLORS[playerId % PLAYER_COLORS.length];
    const kind = playerId % 8;
    const bodyKey = ['mat_metal', 'mat_metal', 'mat_wood', 'mat_wood', 'mat_panel', 'mat_metal', 'mat_tech', 'mat_plastic'][kind];
    const mat = stdMat(bodyKey, {
      color,
      roughness: kind === 2 ? 0.78 : kind === 7 ? 0.55 : 0.34,
      metalness: (kind === 0 || kind === 1 || kind === 5 || kind === 6) ? 0.45 : 0.12,
      repeat: 2, offsetX: 0, offsetY: 0,
    });
    const dark = stdMat(kind <= 1 ? 'mat_rubber' : 'mat_metal', {
      color: 0x222222, roughness: 0.82, metalness: kind <= 1 ? 0.08 : 0.42, repeat: 2, offsetX: 0, offsetY: 0,
    });
    const white = stdMat(kind === 4 || kind === 5 ? 'mat_panel' : 'mat_plastic', {
      color: 0xf5f5f5, roughness: 0.42, metalness: 0.15, repeat: 2, offsetX: 0, offsetY: 0,
    });
    const gold = new THREE.MeshStandardMaterial({
      color: 0xf0c75e, emissive: 0x8a6412, emissiveIntensity: 0.25, metalness: 0.65, roughness: 0.28,
    });

    const g = new THREE.Group();
    // Glowing player-colored pedestal ring (persists even when GLB swaps in)
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.36, 0.04, 8, 24),
      new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.3,
      }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    g.add(ring);

    const bodyGroup = new THREE.Group();
    g.add(bodyGroup);
    const add = (m, x = 0, y = 0, z = 0) => { m.position.set(x, y, z); m.castShadow = true; bodyGroup.add(m); return m; };

    switch (kind) {
      case 0: { // Motorbike
        add(new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.68), mat), 0, 0.28, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.28), dark), 0, 0.42, -0.06);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.06), dark), 0, 0.54, 0.24);
        const wg = new THREE.CylinderGeometry(0.14, 0.14, 0.09, 14);
        add(new THREE.Mesh(wg, dark), 0, 0.14, 0.3).rotation.z = Math.PI / 2;
        add(new THREE.Mesh(wg, dark), 0, 0.14, -0.3).rotation.z = Math.PI / 2;
        add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), gold), 0, 0.44, 0.35);
        break;
      }
      case 1: { // Sports Car
        add(new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.18, 0.92), mat), 0, 0.22, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.17, 0.44), mat), 0, 0.39, -0.04);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.04, 0.12), dark), 0, 0.38, -0.4);
        const wg = new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14);
        for (const [x, z] of [[-0.29, 0.28], [0.29, 0.28], [-0.29, -0.28], [0.29, -0.28]]) {
          add(new THREE.Mesh(wg, dark), x, 0.11, z).rotation.z = Math.PI / 2;
        }
        break;
      }
      case 2: { // Conical Hat (Nón Lá)
        const straw = new THREE.MeshStandardMaterial({ color: 0xe6c88a, roughness: 0.75, metalness: 0.05 });
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 0.16, 18), mat), 0, 0.12, 0);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.48, 0.46, 24), straw), 0, 0.42, 0);
        add(new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.03, 8, 24), mat), 0, 0.2, 0).rotation.x = Math.PI / 2;
        add(new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 10), gold), 0, 0.66, 0);
        break;
      }
      case 3: { // Dragon Boat
        add(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.88), mat), 0, 0.14, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.2, 0.34), white), 0, 0.3, -0.04);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.32, 8), gold), 0, 0.34, 0.46).rotation.x = 0.55;
        add(new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.26, 8), gold), 0, 0.32, -0.46).rotation.x = -0.55;
        break;
      }
      case 4: { // Bullet Train
        add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.72), white), 0, 0.24, -0.08);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.08, 0.73), mat), 0, 0.2, -0.08);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.36, 12), white), 0, 0.22, 0.42).rotation.x = Math.PI / 2;
        add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.16), dark), 0, 0.33, 0.24);
        break;
      }
      case 5: { // Jet Plane
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.86, 12), white), 0, 0.36, 0).rotation.x = Math.PI / 2;
        add(new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.04, 0.24), mat), 0, 0.34, 0.02);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 0.14), mat), 0, 0.38, -0.34);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.18), mat), 0, 0.48, -0.34);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.24, 8), dark), 0, 0.16, 0);
        break;
      }
      case 6: { // AI Robot
        add(new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.35, 0.3), mat), 0, 0.32, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.26), mat), 0, 0.64, 0);
        const eyeG = new THREE.SphereGeometry(0.045, 8, 8);
        const eyeMat = new THREE.MeshStandardMaterial({ color: 0x00ffff, emissive: 0x00ffff, emissiveIntensity: 1, roughness: 0.2 });
        add(new THREE.Mesh(eyeG, eyeMat), -0.08, 0.66, 0.14);
        add(new THREE.Mesh(eyeG, eyeMat), 0.08, 0.66, 0.14);
        add(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.18, 6), dark), 0, 0.84, 0);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 8), gold), 0, 0.94, 0);
        add(new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.08, 0.32), dark), 0, 0.1, 0);
        break;
      }
      case 7:
      default: { // Shiba Pup
        add(new THREE.Mesh(new THREE.SphereGeometry(0.25, 18, 14), mat), 0, 0.28, 0).scale.set(1, 0.85, 1.25);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), mat), 0, 0.49, 0.25);
        add(new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), white), 0, 0.45, 0.39);
        const earG = new THREE.ConeGeometry(0.07, 0.18, 8);
        add(new THREE.Mesh(earG, mat), -0.1, 0.66, 0.23);
        add(new THREE.Mesh(earG, mat), 0.1, 0.66, 0.23);
        add(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 8), mat), 0, 0.44, -0.32).rotation.x = -0.8;
        break;
      }
    }

    const tile = ((tileIndex % 40) + 40) % 40;
    g.position.copy(tokenSlot(tile, playerId, this.playerCount));
    g.scale.setScalar(tokenScale(this.playerCount));
    g.userData.tileIndex = tile;
    this.scene.add(g);
    this.tokens[playerId] = g;

    // Async optional GLB swap (silently keeps procedural silhouette if missing)
    loadNormalizedGLB(`/models/tokens/token_${kind}.glb`, { targetHeight: 0.92 }).then((glb) => {
      if (!glb || this.tokens[playerId] !== g) return;
      g.remove(bodyGroup);
      disposeGroup(bodyGroup);
      glb.position.y = 0.06;
      g.add(glb);
    });

    return g;
  }

  /** 立即把棋子放到指定格（无动画，用于存档同步） */
  placeToken(playerId, tileIndex) {
    const t = this.tokens[playerId];
    if (!t) return;
    const tile = ((tileIndex % 40) + 40) % 40;
    t.position.copy(tokenSlot(tile, playerId, this.playerCount));
    t.userData.tileIndex = tile;
  }

  removeToken(playerId) {
    const t = this.tokens[playerId];
    if (t) { this.scene.remove(t); disposeGroup(t); this.tokens[playerId] = null; }
  }

  // ---------- 移动动画 ----------
  moveToken(playerId, from, steps) {
    const token = this.tokens[playerId];
    if (!token) return Promise.resolve();
    const dir = Math.sign(steps);
    let cur = ((from % 40) + 40) % 40;
    let left = Math.abs(steps);
    const hop = () => new Promise(resolve => {
      const next = ((cur + dir) % 40 + 40) % 40;
      const p0 = token.position.clone();
      const p1 = tokenSlot(next, playerId, this.playerCount);
      const start = performance.now();
      const dur = 220;
      const anim = {
        update: (now) => {
          const k = Math.min((now - start) / dur, 1);
          token.position.lerpVectors(p0, p1, k);
          token.position.y = TILE_H + 0.02 + Math.sin(k * Math.PI) * 0.85;
          if (k >= 1) { this.animations.delete(anim); resolve(); }
        }
      };
      this.animations.add(anim);
    });
    return (async () => {
      while (left-- > 0) {
        await hop();
        soundManager.play('step');
        cur = ((cur + dir) % 40 + 40) % 40;
      }
    })();
  }

  /**
   * @param {number} playerId
   * @param {number} from
   * @param {number} to
   * @param {{ playerName?: string }} [opts]
   */
  teleportToken(playerId, from, to, opts = {}) {
    const token = this.tokens[playerId];
    if (!token) return Promise.resolve();
    const p0 = tokenSlot(from, playerId, this.playerCount);
    const p1 = tokenSlot(to, playerId, this.playerCount);
    const start = performance.now();
    const toJail = ((to % 40) + 40) % 40 === JAIL_INDEX;
    return new Promise(resolve => {
      const anim = {
        update: (now) => {
          const k = Math.min((now - start) / 650, 1);
          token.position.lerpVectors(p0, p1, k);
          // 进监管：弧线更高、带一点自旋
          const lift = toJail ? 4.2 : 3.2;
          token.position.y = TILE_H + 0.02 + Math.sin(k * Math.PI) * lift;
          if (toJail) token.rotation.y += 0.18;
          if (k >= 1) {
            this.animations.delete(anim);
            token.rotation.y = 0;
            if (toJail) {
              this.playJailFx(playerId, 4.0, { ...opts, noticeSec: 3 }).then(resolve);
            } else {
              resolve();
            }
          }
        }
      };
      this.animations.add(anim);
    });
  }
}
