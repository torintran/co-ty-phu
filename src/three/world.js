// Three.js 3D world: entry point and core of the World class.
// The World class is split by feature into src/three/world/*.js (see docs/MODULES.md);
// each file exports a mixin class whose methods are copied onto World below.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TILES, INDUSTRIES } from '../data/tiles.js';
import { setActiveCurrency } from '../data/currency.js';
import { tr } from '../i18n/index.js';
import { handUI, preloadCardTextures } from '../ui/handUI.js';
import { applyMixins } from '../util/mixin.js';
import { TEX, stdMat, resolveGroup, clampTextureAnisotropy } from './world/materials.js';
import { PLAYER_COLORS, TILE_H, DEG, UP, tilePosition, tileFrame } from './world/layout.js';
import { BoardMixin } from './world/board.js';
import { TokensMixin } from './world/tokens.js';
import { DiceMixin } from './world/dice.js';
import { JailMixin } from './world/jail.js';
import { CompanyMixin } from './world/company.js';
import { CameraMixin } from './world/camera.js';
import { LivingZonesMixin } from './world/livingZones.js';
import { DanmakuMixin } from './world/danmaku.js';

// Public API of this module (other files import these from here).
export { preloadCardTextures };
export { preloadTextures } from './world/materials.js';
export { MAX_PLAYERS, PLAYER_COLORS, PLAYER_COLORS_CSS, TOKEN_NAMES, tilePosition, ownerInfo } from './world/layout.js';

export class World {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    clampTextureAnisotropy(this.renderer.capabilities.getMaxAnisotropy());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoftShadowMap is deprecated in three r182 and falls back to this
    // The sun and its shadow camera never move, so the shadow map only has to be redrawn when a
    // shadow caster moves, appears or disappears (see _updateShadowMap), not on every frame.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this._shadowSig = NaN;
    this._shadowAt = 0;
    // Adaptive resolution: drop the pixel ratio when frames are slow, restore it when they recover
    this._prMax = Math.min(devicePixelRatio || 1, 2);
    this._prCur = this._prMax;
    this._prWin = { t0: 0, frames: 0, slowest: 0, good: 0 };
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    // CSS2D：地砖悬浮名 + 生活区标签 + 场景内 3D 弹幕
    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(innerWidth, innerHeight);
    const lr = this.labelRenderer.domElement;
    lr.style.position = 'fixed';
    lr.style.inset = '0';
    lr.style.pointerEvents = 'none';
    lr.style.zIndex = '6';
    document.body.appendChild(lr);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x101c2e);
    this.scene.fog = new THREE.Fog(0x101c2e, 50, 100);

    // Lightweight PBR environment reflections without extra lights
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this._envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this._envRT.texture;
      pmrem.dispose();
    } catch { /* fallback if headless/unsupported */ }

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    this.camera.position.set(0, 24, 30);
    // 手牌挂在 camera 子节点上，必须把 camera 加入场景才会被渲染
    this.scene.add(this.camera);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = 75 * DEG;
    this.controls.minDistance = 5;
    this.controls.maxDistance = 60;

    // 镜头模式：follow 跟随 / free 自由 / orbit 通天观战（自动环绕）
    this.cameraMode = 'follow';
    this.followEnabled = true;
    this._manualUntil = 0;
    this._orbitAngle = 0.85;
    this._orbitRadius = 34;
    this._orbitElev = 28 * DEG;
    this._orbitSpeed = 0.18; // rad/s
    this.controls.addEventListener('start', () => {
      // 自由/观战下用户拖转后短暂停自动镜头
      if (this._lookMode) return;
      this._manualUntil = performance.now() + (this.cameraMode === 'orbit' ? 2500 : 4000);
    });

    // ---------- WASD 平移 + 双击进入鼠标方向控制（类 FPS） ----------
    this._keys = { w: false, a: false, s: false, d: false, shift: false };
    this._lookMode = false;
    this._lookYaw = 0;
    this._lookPitch = 0;
    this._moveSpeed = 16; // 单位/秒
    this._lookSens = 0.0022;
    this._fwd = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._move = new THREE.Vector3();
    this._tmpDesired = new THREE.Vector3();
    this._tmpOrigin = new THREE.Vector3(0, 0.2, 0);
    this._tmpDir = new THREE.Vector3();
    this._bindWalkLookControls(canvas);

    this.scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x1a2b1a, 1.1));
    const sun = new THREE.DirectionalLight(0xfff2dd, 2.2);
    sun.position.set(18, 30, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const S = 20;
    Object.assign(sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 5, far: 70 });
    this.scene.add(sun);
    this._sun = sun;
    this._frameListeners = new Set();

    this._groundTex = this._makeTabletopTexture(0x101c2e);
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(75, 64),
      new THREE.MeshStandardMaterial({
        map: this._groundTex,
        color: 0xffffff,
        roughness: 0.92,
        metalness: 0.04,
      }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.0;
    ground.receiveShadow = true;
    this.scene.add(ground);
    this._ground = ground;

    this.animations = new Set();
    this.tokens = [];
    this.houseGroups = new Array(40).fill(null);
    this.ownerPlates = new Array(40).fill(null);
    this.tileStrips = new Array(40).fill(null);
    this.hqs = [];
    this.activeToken = -1;
    this.playerCount = 6;
    this.time = 0;

    // Active MapPack state (defaults to classic TILES / INDUSTRIES for 100% backward compatibility)
    this.activeMap = null;
    this._mapId = 'classic-biz';
    this._tiles = TILES;
    this._groups = INDUSTRIES;
    this._theme = null;

    this.livingZoneRoots = Object.create(null);
    this.livingPlayerMarkers = Object.create(null); // playerId -> CSS2DObject
    this._livingZonesVisible = true;
    this.worldDanmaku = [];

    this._buildBoard();
    this._buildDice();
    this._buildLivingDistricts();

    // Redraw Canvas 2D Vietnamese glyphs cleanly once Google Font finishes loading
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => this.refreshLanguage()).catch(() => {});
    }

    // 手牌改为 CSS 扇形（handUI），不再挂 3D 卡

    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /**
   * Show/refresh the CSS hand. mode: roll | endTurn | all | hide.
   * extra: { blockReason(item) -> text|null, active: [items] } (see handUI.setHand).
   */
  setHandCards(items, mode = 'endTurn', onUse = null, extra = {}) {
    if (mode === 'hide' || !items) {
      handUI.clear();
      return;
    }
    handUI.setHand(items, {
      mode,
      interactive: typeof onUse === 'function',
      onUse: typeof onUse === 'function' ? onUse : null,
      ...extra,
    });
  }

  clearHandCards() {
    handUI.clear();
  }

  resize() {
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.labelRenderer?.setSize(innerWidth, innerHeight);
  }

  /**
   * 切换模块化地图包（实时更新货币、天空/雾效、中央 Logo、40 格平面高清贴图与色条，释放旧贴图无显存泄漏）
   * @param {object|null} mapPack
   */
  loadMap(mapPack) {
    if (mapPack?.currency) setActiveCurrency(mapPack.currency);
    this.activeMap = mapPack || null;
    this._mapId = mapPack?.id || 'classic-biz';
    this._tiles = mapPack?.tiles || TILES;
    this._groups = mapPack?.groups || INDUSTRIES;
    this._theme = mapPack?.theme || null;

    // 1. Sky, fog & smooth radial tabletop backdrop
    const skyHex = this._theme?.skyHex ?? 0x101c2e;
    const fogHex = this._theme?.fogHex ?? skyHex;
    this.scene.background = new THREE.Color(skyHex);
    if (this.scene.fog) this.scene.fog.color.setHex(fogHex);
    if (this._ground?.material) {
      this._groundTex?.dispose?.();
      this._groundTex = this._makeTabletopTexture(skyHex);
      this._ground.material.map = this._groundTex;
      this._ground.material.needsUpdate = true;
    }

    // 2. Center board logo texture
    this._refreshBoardLogo();

    // 3. Refresh all 40 tile meshes, flat baked top textures, and property strips
    this._tiles.forEach((t, i) => {
      const sideTint = this._tileSideTint(t, this._groups);
      const box = this.tileMeshes?.[i];
      if (box) {
        box.userData.baseColor = sideTint;
        if (!this.ownerPlates?.[i]?.visible) {
          box.material.color.setHex(sideTint);
        }
      }

      const top = this.tileTopMeshes?.[i];
      if (top) this._replaceTileProp(i, t, top.parent);
      if (top?.material) {
        const oldTex = top.material.map;
        const newTex = this._tileTopTexture(i, t);
        top.material.map = newTex;
        top.material.needsUpdate = true;
        if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
      }

      // Ensure owner plate exists for buyable tiles
      if (['property', 'railroad', 'utility'].includes(t.type) && !this.ownerPlates[i]) {
        const pos = tilePosition(i);
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(2.22, 0.14, 2.22),
          new THREE.MeshStandardMaterial({
            color: 0xffffff, roughness: 0.45, metalness: 0.25, emissive: 0x000000, emissiveIntensity: 0,
          })
        );
        plate.position.set(pos.x, 0.04, pos.z);
        plate.visible = false;
        this.scene.add(plate);
        this.ownerPlates[i] = plate;
      }

      // Update or lazily create property accent strip
      let strip = this.tileStrips?.[i];
      if (t.type === 'property') {
        const grp = resolveGroup(t.color, this._groups);
        const hex = grp?.hex ?? 0x888888;
        if (!strip) {
          const pos = tilePosition(i);
          const { dir } = tileFrame(i);
          strip = new THREE.Mesh(
            new THREE.BoxGeometry(dir.x !== 0 ? 0.5 : 1.9, 0.06, dir.x !== 0 ? 1.9 : 0.5),
            new THREE.MeshStandardMaterial({ color: hex, roughness: 0.7 })
          );
          strip.position.set(pos.x + dir.x * 0.68, TILE_H + 0.03, pos.z + dir.z * 0.68);
          this.scene.add(strip);
          this.tileStrips[i] = strip;
        } else {
          strip.material.color.setHex(hex);
          strip.visible = true;
        }
      } else if (strip) {
        strip.visible = false;
      }
    });
  }

  /**
   * 实时刷新 3D 场景内所有双语文本与贴图（不泄漏 GPU 显存）
   */
  refreshLanguage() {
    // 1. Rebake all 40 flat 3D tile top textures with current language/font/currency
    this._rebakeAllTileTextures();

    // 2. 棋盘外侧 3 个生活区标签
    if (this.livingZoneRoots) {
      for (const zone of Object.values(this.livingZoneRoots)) {
        const meta = zone.meta;
        if (zone.nameEl && meta) zone.nameEl.textContent = meta.name;
        if (zone.metaEl && meta) {
          zone.metaEl.textContent = `${tr('common.dice')} ${meta.dice?.join('/') || '?'} · ${tr('common.rent')}×${meta.mult ?? 1}`;
        }
        const emptyEl = zone.residentsEl?.querySelector?.('.lz-empty');
        if (emptyEl) emptyEl.textContent = tr('common.noResidents');
      }
    }

    // 3. 中央棋盘 Logo 贴图（释放旧贴图）
    this._refreshBoardLogo();

    // 4. 活跃公司总部招牌贴图（释放旧贴图）
    if (this.hqs) {
      for (const g of this.hqs) {
        const meta = g?.userData?.hqMeta;
        if (!meta?.logoMesh?.material) continue;
        const color = PLAYER_COLORS[meta.playerId % PLAYER_COLORS.length];
        const ind = resolveGroup(meta.company.industry, this._groups) || { icon: '🏢', name: tr('common.company'), hex: color, css: meta.css };
        const oldTex = meta.logoMesh.material.map;
        const newTex = this._makeCompanyLogoTex(meta.playerName, meta.company, ind, meta.css, meta.crowd);
        meta.logoMesh.material.map = newTex;
        meta.logoMesh.material.needsUpdate = true;
        if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
      }
    }

    // 5. 若监管局特效正在播放，同步更新悬浮徽章文本
    if (this._jailFx) {
      this._jailFx.traverse((o) => {
        const txt = o.element?.querySelector?.('.jfx-text');
        if (txt) txt.textContent = tr('common.underReview');
      });
    }
  }

  setPlayerCount(n) { this.playerCount = Math.max(2, n); }

  onPick(cb) {
    const el = this.renderer.domElement;
    if (this._pickDown) el.removeEventListener('pointerdown', this._pickDown);
    if (this._pickUp) el.removeEventListener('pointerup', this._pickUp);
    const ray = new THREE.Raycaster();
    const ptr = new THREE.Vector2();
    let downPos = null;
    this._pickDown = (e) => { downPos = [e.clientX, e.clientY]; };
    this._pickUp = (e) => {
      if (!downPos || Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]) > 6) return;
      // CSS 手牌在独立层，不会点到 canvas；保留兼容
      if (e.target?.closest?.('#hand-fan, #card-cast-fx')) return;
      ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ptr, this.camera);
      const hits = ray.intersectObjects(this.tileMeshes, false);
      if (hits.length) {
        const tileIdx = hits[0].object.userData.tileIndex;
        if (this._tilePickInterceptor) {
          if (this._tilePickInterceptor.validSet.has(tileIdx)) {
            this._tilePickInterceptor.onPick(tileIdx);
          }
          return;
        }
        cb(tileIdx, e.clientX, e.clientY);
      }
    };
    el.addEventListener('pointerdown', this._pickDown);
    el.addEventListener('pointerup', this._pickUp);
  }

  /** Highlight eligible tiles on the 3D board with pulsing glowing pads & floating beacons */
  setPickHighlights(tileIndices = [], colorHex = 0xffd26a) {
    this.clearPickHighlights();
    if (!tileIndices?.length) return;
    const group = new THREE.Group();
    const padGeo = new THREE.PlaneGeometry(1.88, 1.88);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringGeo = new THREE.RingGeometry(0.84, 1.04, 4);
    ringGeo.rotateX(-Math.PI / 2);
    ringGeo.rotateY(Math.PI / 4);
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coneGeo = new THREE.ConeGeometry(0.32, 0.56, 4);
    coneGeo.rotateX(Math.PI); // point downwards toward the tile
    const coneMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
    });

    const beacons = [];
    for (const idx of tileIndices) {
      const pos = tilePosition(idx);
      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.set(pos.x, TILE_H + 0.04, pos.z);
      group.add(pad);

      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.set(pos.x, TILE_H + 0.06, pos.z);
      group.add(ring);

      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(pos.x, TILE_H + 1.85, pos.z);
      cone.userData.baseY = TILE_H + 1.85;
      group.add(cone);
      beacons.push(cone);
    }

    this.scene.add(group);
    this._pickHighlight = {
      group,
      beacons,
      padMat,
      ringMat,
      geometries: [padGeo, ringGeo, coneGeo],
      materials: [padMat, ringMat, coneMat],
    };
  }

  clearPickHighlights() {
    if (!this._pickHighlight) return;
    const h = this._pickHighlight;
    this.scene.remove(h.group);
    for (const g of h.geometries) g.dispose();
    for (const m of h.materials) m.dispose();
    this._pickHighlight = null;
  }

  _updatePickHighlights(now) {
    const h = this._pickHighlight;
    if (!h) return;
    const t = now * 0.005;
    const pulse = 0.5 + 0.5 * Math.sin(t);
    h.padMat.opacity = 0.22 + pulse * 0.26;
    h.ringMat.opacity = 0.68 + pulse * 0.32;
    const bob = Math.sin(t * 1.15) * 0.24;
    for (const c of h.beacons) {
      c.position.y = c.userData.baseY + bob;
      c.rotation.y = t * 0.45;
    }
  }

  startTilePick(tileIndices, { color = 0xffd26a, onPick } = {}) {
    this.stopTilePick();
    const validSet = new Set(tileIndices);
    this._tilePickInterceptor = { validSet, onPick };
    this.setPickHighlights(tileIndices, color);
    // Pause auto-follow while picking so player can freely orbit/zoom the whole board
    this._manualUntil = performance.now() + 60_000;

    const el = this.renderer.domElement;
    const ray = new THREE.Raycaster();
    const ptr = new THREE.Vector2();
    this._pickHoverMove = (e) => {
      if (!this._tilePickInterceptor) return;
      ptr.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ptr, this.camera);
      const hits = ray.intersectObjects(this.tileMeshes, false);
      const hit = hits.length && validSet.has(hits[0].object.userData.tileIndex);
      el.style.cursor = hit ? 'pointer' : '';
    };
    el.addEventListener('pointermove', this._pickHoverMove);
  }

  stopTilePick() {
    this._tilePickInterceptor = null;
    this.clearPickHighlights();
    const el = this.renderer?.domElement;
    if (el) {
      if (this._pickHoverMove) {
        el.removeEventListener('pointermove', this._pickHoverMove);
        this._pickHoverMove = null;
      }
      el.style.cursor = '';
    }
  }

  /** Smooth dark tabletop texture with soft center radial glow & vignette (replaces debug grid). */
  _makeTabletopTexture(baseHex = 0x101c2e) {
    const size = 1024;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const base = new THREE.Color(baseHex);
    const center = base.clone().multiplyScalar(0.55).offsetHSL(0, 0.05, 0.05);
    const mid = base.clone().multiplyScalar(0.32);
    const edge = base.clone().multiplyScalar(0.16);

    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.03, size / 2, size / 2, size * 0.48);
    g.addColorStop(0.0, `#${center.getHexString()}`);
    g.addColorStop(0.34, `#${mid.getHexString()}`);
    g.addColorStop(0.72, `#${edge.getHexString()}`);
    g.addColorStop(1.0, '#050912');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Adjust renderer pixel ratio and shadow casting (used by Settings -> Graphics). */
  setGraphics({ pixelRatio = 2, shadows = true, shadowMapSize = 2048 } = {}) {
    this._prMax = Math.min(devicePixelRatio || 1, pixelRatio);
    this._prCur = this._prMax;
    this._prWin = { t0: 0, frames: 0, slowest: 0, good: 0 };
    this.renderer.setPixelRatio(this._prCur);
    const shad = !!shadows;
    if (this._sun && this._sun.shadow.mapSize.x !== shadowMapSize) {
      this._sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      this._sun.shadow.map?.dispose();
      this._sun.shadow.map = null;
    }
    this.markShadowsDirty();
    if (this.renderer.shadowMap.enabled !== shad) {
      this.renderer.shadowMap.enabled = shad;
      if (this._sun) this._sun.castShadow = shad;
      this.scene.traverse((o) => {
        if (o.isMesh && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) m.needsUpdate = true;
        }
      });
    }
    this.resize();
  }

  /** Forces the shadow map to be redrawn on the next frame. */
  markShadowsDirty() {
    this._shadowSig = NaN;
    if (this.renderer) this.renderer.shadowMap.needsUpdate = true;
  }

  /**
   * Redraws the shadow map only when a visible shadow caster changed transform, appeared or
   * disappeared. Skinned (animated GLB) casters refresh it at most 20 times a second.
   */
  _updateShadowMap(now) {
    const sm = this.renderer.shadowMap;
    if (!sm.enabled) return;
    this.scene.updateMatrixWorld();
    let sig = 0;
    let count = 0;
    let animated = false;
    this.scene.traverseVisible((o) => {
      if (!o.castShadow || !(o.isMesh || o.isPoints || o.isLine)) return;
      count++;
      const e = o.matrixWorld.elements;
      const w = (count % 13) + 1;
      sig += w * (e[0] + 2 * e[1] + 3 * e[2] + 5 * e[5] + 7 * e[6] + 11 * e[10] + 13 * e[12] + 17 * e[13] + 19 * e[14]);
      if (o.isSkinnedMesh || o.morphTargetInfluences) animated = true;
    });
    sig += count * 1e6;
    if (sig !== this._shadowSig || (animated && now - this._shadowAt >= 50)) {
      this._shadowSig = sig;
      this._shadowAt = now;
      sm.needsUpdate = true;
    }
  }

  /**
   * Adaptive resolution. Every 2 s: if the average frame rate was under 45 fps, lower the pixel
   * ratio by 0.25 (not below 1); after three windows at 57+ fps raise it again, up to the
   * Graphics setting's value. Windows with a long hitch (loading, tab switch) are ignored.
   */
  _adaptResolution(now, dtMs) {
    const w = this._prWin;
    if (!w.t0) { w.t0 = now; w.frames = 0; w.slowest = 0; return; }
    w.frames++;
    if (dtMs > w.slowest) w.slowest = dtMs;
    const span = now - w.t0;
    if (span < 2000) return;
    const fps = (w.frames * 1000) / span;
    const hitch = w.slowest > 250;
    w.t0 = now; w.frames = 0; w.slowest = 0;
    if (hitch) return;
    let next = this._prCur;
    if (fps < 45 && this._prCur > 1) { next = Math.max(1, this._prCur - 0.25); w.good = 0; }
    else if (fps >= 57 && this._prCur < this._prMax) {
      w.good++;
      if (w.good >= 3) { next = Math.min(this._prMax, this._prCur + 0.25); w.good = 0; }
    } else w.good = 0;
    if (next !== this._prCur) {
      this._prCur = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(innerWidth, innerHeight, false);
    }
  }

  /** Current render pixel ratio and the Graphics setting's maximum (for the FPS overlay). */
  get renderScale() {
    return { current: this._prCur, max: this._prMax };
  }

  /** Subscribe to each rendered frame; returns an unsubscribe function. */
  onFrame(fn) {
    this._frameListeners.add(fn);
    return () => this._frameListeners.delete(fn);
  }

  start() {
    if (this._started) return;
    this._started = true;
    this._rafId = 0;

    const loop = (now) => {
      if (document.hidden) {
        this._rafId = 0;
        return;
      }
      this._rafId = requestAnimationFrame(loop);
      const rawMs = this.time ? now - this.time : 16.7;
      const dt = Math.min(0.05, rawMs / 1000);
      this.time = now;
      for (const fn of this._frameListeners) fn(now, dt);
      for (const a of [...this.animations]) a.update(now);

      // 智能镜头
      if (this.cameraMode === 'orbit' && now > this._manualUntil) {
        // 通天观战：绕棋盘中心自动旋转
        this._orbitAngle += dt * this._orbitSpeed;
        const r = this._orbitRadius;
        const elev = this._orbitElev;
        const cosE = Math.cos(elev);
        const sinE = Math.sin(elev);
        this._tmpDesired.set(
          Math.sin(this._orbitAngle) * r * cosE,
          r * sinE + 1.2,
          Math.cos(this._orbitAngle) * r * cosE,
        );
        const k = 1 - Math.exp(-dt * 3.2);
        this.camera.position.lerp(this._tmpDesired, k);
        this.controls.target.lerp(this._tmpOrigin, 1 - Math.exp(-dt * 4));
      } else if (this.cameraMode === 'follow' && this.followEnabled && now > this._manualUntil) {
        // 跟随：追踪当前棋子，保留用户缩放；用户拖转 4 秒后再接管
        const tk = this.tokens[this.activeToken];
        if (tk) {
          const tp = tk.position;
          const tgt = this.controls.target;
          const dist = Math.min(45, Math.max(14, this.camera.position.distanceTo(tgt)));
          const dir = this._tmpDir.set(tp.x, 0, tp.z);
          if (dir.lengthSq() < 0.3) dir.set(0.7, 0, 0.7);
          dir.normalize().applyAxisAngle(UP, -0.55);
          const elev = 33 * DEG;
          this._tmpDesired.copy(tp)
            .addScaledVector(dir, dist * Math.cos(elev));
          this._tmpDesired.y += dist * Math.sin(elev);
          const k = 1 - Math.exp(-dt * 2.0);
          this.camera.position.lerp(this._tmpDesired, k);
          tgt.lerp(tp, 1 - Math.exp(-dt * 4));
        }
      }
      // WASD 平移（任意模式可用；look 模式下同时处理鼠标朝向）
      this._updateWalk?.(dt);

      // free / 默认：OrbitControls（look 模式已禁用）
      if (!this._lookMode) this.controls.update();
      this._updatePickHighlights(now);
      this._tickWorldDanmaku(now);
      this._updateShadowMap(now);
      this._adaptResolution(now, rawMs);
      this.renderer.render(this.scene, this.camera);
      this.labelRenderer?.render(this.scene, this.camera);
    };

    const onVisibility = () => {
      if (document.hidden) {
        if (this._rafId) {
          cancelAnimationFrame(this._rafId);
          this._rafId = 0;
        }
      } else if (!this._rafId) {
        this.time = 0;
        this._prWin.t0 = 0;
        this._rafId = requestAnimationFrame(loop);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) this._rafId = requestAnimationFrame(loop);
  }
}

applyMixins(World, BoardMixin, TokensMixin, DiceMixin, JailMixin, CompanyMixin, CameraMixin, LivingZonesMixin, DanmakuMixin);
