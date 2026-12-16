// World mixin: player tokens (procedural pieces + optional GLB), placement and movement animation.
import * as THREE from 'three';
import { PLAYER_COLORS, TILE_H, tokenScale, tokenSlot } from './layout.js';
import { disposeGroup } from './materials.js';
import { TOKEN_GLB, PEDESTAL_TOP, buildPedestal, buildTokenPiece } from './tokenModels.js';
import { loadNormalizedGLB } from '../assetLoader.js';
import { soundManager } from '../../audio.js';
import { JAIL_INDEX } from '../../data/tiles.js';

export class TokensMixin {
  // ---------- Tokens: pedestal + realistic piece, optional licensed GLB (see tokenModels.js) ----------
  /** @param {number} playerId @param {number} [tileIndex=0] starting tile (used when resuming a save) @param {number|null} [tokenKind=null] 0..7 character kind */
  createToken(playerId, tileIndex = 0, tokenKind = null) {
    const color = PLAYER_COLORS[playerId % PLAYER_COLORS.length];
    const kind = Number.isInteger(tokenKind) ? ((tokenKind % 8) + 8) % 8 : (playerId % 8);

    const g = new THREE.Group();
    g.add(buildPedestal(color));
    const holder = new THREE.Group(); // rotates to face the direction of travel
    holder.position.y = PEDESTAL_TOP;
    g.add(holder);
    let piece = buildTokenPiece(kind, color);
    holder.add(piece);

    const tile = ((tileIndex % 40) + 40) % 40;
    g.position.copy(tokenSlot(tile, playerId, this.playerCount));
    g.scale.setScalar(tokenScale(this.playerCount));
    g.userData.tileIndex = tile;
    g.userData.holder = holder;
    holder.rotation.y = this._tokenHeading(tile, playerId);
    this.scene.add(g);
    this.tokens[playerId] = g;

    // Async licensed GLB swap (silently keeps the procedural piece if missing)
    const spec = TOKEN_GLB[kind];
    if (spec) {
      loadNormalizedGLB(spec.url, { targetHeight: spec.size, fit: spec.fit }).then((glb) => {
        if (!glb || this.tokens[playerId] !== g) return;
        holder.remove(piece);
        disposeGroup(piece);
        piece = glb;
        glb.rotation.y = spec.yaw || 0;
        glb.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true;
          // Screen-space transmission costs an extra pass per frame; a tinted glass look is enough here.
          const m = o.material;
          if (m && m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = 0.45; }
        });
        holder.add(glb);
        this._attachTokenAnimation(g, glb, spec);
      });
    }
    return g;
  }

  /** Plays idle / move clips of an animated GLB token and keeps its mixer ticking. */
  _attachTokenAnimation(g, glb, spec) {
    if (!glb.animations?.length || !spec.idle) return;
    const mixer = new THREE.AnimationMixer(glb);
    const clip = (name) => THREE.AnimationClip.findByName(glb.animations, name);
    const idle = clip(spec.idle) ? mixer.clipAction(clip(spec.idle)) : null;
    const move = spec.move && clip(spec.move) ? mixer.clipAction(clip(spec.move)) : null;
    idle?.play();
    let last = performance.now();
    const tick = {
      update: (now) => {
        if (this.tokens.indexOf(g) < 0) { this.animations.delete(tick); mixer.stopAllAction(); return; }
        mixer.update(Math.min(0.1, (now - last) / 1000));
        last = now;
      },
    };
    this.animations.add(tick);
    g.userData.anim = { mixer, idle, move };
  }

  /** Cross-fades an animated token between its idle and move clips. */
  _setTokenMoving(g, moving) {
    const a = g?.userData.anim;
    if (!a || !a.move || !a.idle || a.moving === moving) return;
    a.moving = moving;
    const [from, to] = moving ? [a.idle, a.move] : [a.move, a.idle];
    to.reset().play();
    from.crossFadeTo(to, 0.25, false);
  }

  /** Heading (yaw) that faces from this tile toward the next one. */
  _tokenHeading(tile, playerId) {
    const a = tokenSlot(tile, playerId, this.playerCount);
    const b = tokenSlot((tile + 1) % 40, playerId, this.playerCount);
    return Math.atan2(b.x - a.x, b.z - a.z);
  }

  /** 立即把棋子放到指定格（无动画，用于存档同步） */
  placeToken(playerId, tileIndex) {
    const t = this.tokens[playerId];
    if (!t) return;
    const tile = ((tileIndex % 40) + 40) % 40;
    t.position.copy(tokenSlot(tile, playerId, this.playerCount));
    t.userData.tileIndex = tile;
    if (t.userData.holder) t.userData.holder.rotation.y = this._tokenHeading(tile, playerId);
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
      const holder = token.userData.holder;
      const yaw0 = holder ? holder.rotation.y : 0;
      let dYaw = Math.atan2(p1.x - p0.x, p1.z - p0.z) - yaw0;
      dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw)); // shortest turn
      const anim = {
        update: (now) => {
          const k = Math.min((now - start) / dur, 1);
          token.position.lerpVectors(p0, p1, k);
          if (holder) holder.rotation.y = yaw0 + dYaw * Math.min(1, k * 2.5);
          token.position.y = TILE_H + 0.02 + Math.sin(k * Math.PI) * 0.85;
          if (k >= 1) { this.animations.delete(anim); resolve(); }
        }
      };
      this.animations.add(anim);
    });
    return (async () => {
      this._setTokenMoving(token, true);
      while (left-- > 0) {
        await hop();
        soundManager.play('step');
        cur = ((cur + dir) % 40 + 40) % 40;
      }
      this._setTokenMoving(token, false);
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
