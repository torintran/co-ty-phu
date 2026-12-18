// World mixin: builds the 40 board tiles, tile textures, ownership plates and houses.
import * as THREE from 'three';
import { makeTileTopTexture, TILE_LAYOUT, TILE_TYPE_HEX } from './tileArt.js';
import { buildTileProp } from './tileProps.js';
import { CANVAS_FONT, makeCanvas } from './canvas.js';
import { tr } from '../../i18n/index.js';
import { TEX, disposeGroup, resolveGroup, stdMat } from './materials.js';
import { TILE_H, tileFrame, tilePosition } from './layout.js';
import { TILES } from '../../data/tiles.js';
import { buildIndustryHouse } from './buildings.js';
import { bakeStatic } from './bake.js';
import { loadNormalizedGLB } from '../assetLoader.js';

export class BoardMixin {
  /** 中央棋盘 Logo 贴图（按当前地图主题与语言生成） */
  _createBoardLogoTexture() {
    const [lc, lctx] = makeCanvas(1024, 1024);
    lctx.translate(512, 512);
    lctx.rotate(-Math.PI / 4);
    lctx.textAlign = 'center';
    lctx.textBaseline = 'middle';
    const title = this._theme?.centerTitle || tr('world.board.tycoonEmpire3d');
    const sub = this._theme?.centerSubtitle || tr('world.board.bUSIN');
    lctx.fillStyle = 'rgba(130, 210, 255, 0.96)';
    lctx.font = `800 88px ${CANVAS_FONT}`;
    lctx.strokeStyle = 'rgba(10, 30, 60, 0.92)';
    lctx.lineWidth = 14;
    lctx.lineJoin = 'round';
    lctx.strokeText(title, 0, -48, 860);
    lctx.fillText(title, 0, -48, 860);
    lctx.font = `700 36px ${CANVAS_FONT}`;
    lctx.fillStyle = 'rgba(248, 212, 108, 0.94)';
    lctx.fillText(sub, 0, 66, 820);
    const logoTex = new THREE.CanvasTexture(lc);
    logoTex.colorSpace = THREE.SRGBColorSpace;
    logoTex.anisotropy = 4;
    return logoTex;
  }

  _refreshBoardLogo() {
    if (!this._boardLogoMesh?.material) return;
    const oldTex = this._boardLogoMesh.material.map;
    const newTex = this._createBoardLogoTexture();
    this._boardLogoMesh.material.map = newTex;
    this._boardLogoMesh.material.needsUpdate = true;
    if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
  }

  _rebakeAllTileTextures() {
    if (!this.tileTopMeshes) return;
    this._tiles.forEach((t, i) => {
      const top = this.tileTopMeshes[i];
      if (!top?.material) return;
      const oldTex = top.material.map;
      const newTex = this._tileTopTexture(i, t);
      top.material.map = newTex;
      top.material.needsUpdate = true;
      if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
    });
  }

  /** Bakes tile i's card face, including its owner ribbon / mortgage stamp when owned. */
  _tileTopTexture(i, t = this._tiles?.[i] || TILES[i]) {
    const info = this._tileOwnerInfo?.[i] || null;
    return makeTileTopTexture(t, i, this._groups, {
      hasProp: !!this.tileProps?.[i],
      owner: info ? { name: info.name, css: info.css } : null,
      mortgaged: !!info?.mortgaged,
      mortgagedLabel: tr('common.mortgaged'),
    });
  }

  /** Puts a tile prop in the card's icon area (centre measured from the board-centre edge, local -Z). */
  _placeTileProp(i, prop, tileGroup) {
    if (prop) {
      prop.scale.setScalar(1.35);
      prop.position.z = -(0.5 - TILE_LAYOUT.iconY / TILE_LAYOUT.size) * 1.9;
      tileGroup.add(prop);
    }
    this.tileProps[i] = prop;
  }

  /** Rebuilds a tile's prop after a map switch (tile types can differ between maps). */
  _replaceTileProp(i, t, tileGroup) {
    if (!this.tileProps || !tileGroup) return;
    const old = this.tileProps[i];
    if (old) { tileGroup.remove(old); disposeGroup(old); }
    this._placeTileProp(i, buildTileProp(t, i, this._groups), tileGroup);
  }

  _tileSideTint(t, groups = this._groups) {
    if (t.type === 'property') {
      const grp = resolveGroup(t.color, groups);
      if (grp?.hex != null) return grp.hex;
    }
    return TILE_TYPE_HEX[t.type] ?? 0xf3ecd9;
  }

  // ---------- 棋盘 ----------
  _buildBoard() {
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(26.6, 0.8, 26.6),
      new THREE.MeshStandardMaterial({ color: 0x2c3e50, roughness: 0.45, metalness: 0.55 })
    );
    rim.position.y = -0.45;
    rim.receiveShadow = true;
    this.scene.add(rim);

    // 棋盘底面：Box 侧面纯色，下沉让顶面在地面以下
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x122438, roughness: 0.95, metalness: 0 });
    const baseBox = new THREE.Mesh(new THREE.BoxGeometry(25.4, 0.5, 25.4), baseMat);
    baseBox.position.y = -0.3;
    baseBox.receiveShadow = true;
    this.scene.add(baseBox);

    // 顶面独立 Plane，避免 BoxGeometry UV 拉伸
    const topGeo = new THREE.PlaneGeometry(25.4, 25.4);
    topGeo.rotateX(-Math.PI / 2);
    const topMat = stdMat('board_felt', { color: 0xffffff, roughness: 0.85, metalness: 0, repeat: 4 });
    const topFace = new THREE.Mesh(topGeo, topMat);
    topFace.position.y = 0.002;
    topFace.receiveShadow = true;
    this.scene.add(topFace);

    // 中央 Logo
    const logoTex = this._createBoardLogoTexture();
    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(12, 12),
      new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, opacity: 0.9 })
    );
    logo.rotation.x = -Math.PI / 2;
    logo.position.y = 0.22;
    this.scene.add(logo);
    this._boardLogoMesh = logo;

    this.tileMeshes = [];
    this.tileTopMeshes = [];
    this.tileProps = [];
    this._tiles.forEach((t, i) => {
      const pos = tilePosition(i);
      const sideTint = this._tileSideTint(t, this._groups);

      const box = new THREE.Mesh(
        new THREE.BoxGeometry(1.92, TILE_H, 1.92),
        new THREE.MeshStandardMaterial({ color: sideTint, roughness: 0.82, metalness: 0.08 })
      );
      box.position.set(pos.x, TILE_H / 2, pos.z);
      box.castShadow = box.receiveShadow = true;
      box.userData.tileIndex = i;
      this.scene.add(box);
      this.tileMeshes.push(box);

      // Special tiles get a small 3D prop in the card's icon area (see tileProps.js)
      const prop = buildTileProp(t, i, this._groups);
      const top = new THREE.Mesh(
        new THREE.PlaneGeometry(1.9, 1.9),
        new THREE.MeshBasicMaterial({ map: makeTileTopTexture(t, i, this._groups, { hasProp: !!prop }) }) // owner details added by setOwner
      );
      const g = new THREE.Group();
      top.rotation.x = -Math.PI / 2;
      g.add(top);
      this._placeTileProp(i, prop, g);
      g.position.set(pos.x, TILE_H + 0.005, pos.z);
      if (i > 10 && i <= 20) g.rotation.y = -Math.PI / 2;
      else if (i > 20 && i <= 30) g.rotation.y = Math.PI;
      else if (i > 30) g.rotation.y = Math.PI / 2;
      this.scene.add(g);
      this.tileTopMeshes.push(top);

      // 默认底座色（未占领）= 行业/类型 tint；占领时改写为玩家色
      box.userData.baseColor = sideTint;

      if (['property', 'railroad', 'utility'].includes(t.type)) {
        // 占领光晕：略大于格子，从底座边缘露出玩家色
        const plate = new THREE.Mesh(
          new THREE.BoxGeometry(2.22, 0.14, 2.22),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            roughness: 0.45,
            metalness: 0.25,
            emissive: 0x000000,
            emissiveIntensity: 0,
          })
        );
        plate.position.set(pos.x, 0.04, pos.z);
        plate.visible = false;
        this.scene.add(plate);
        this.ownerPlates[i] = plate;

        if (t.type === 'property') {
          const { dir } = tileFrame(i);
          const grp = resolveGroup(t.color, this._groups);
          const strip = new THREE.Mesh(
            new THREE.BoxGeometry(dir.x !== 0 ? 0.5 : 1.9, 0.06, dir.x !== 0 ? 1.9 : 0.5),
            new THREE.MeshStandardMaterial({ color: grp?.hex ?? 0x888888, roughness: 0.7 })
          );
          strip.position.set(pos.x + dir.x * 0.68, TILE_H + 0.03, pos.z + dir.z * 0.68);
          this.scene.add(strip);
          this.tileStrips[i] = strip;
        }
      }
    });
  }

  // ---------- 产权 / 摩天楼 ----------
  /**
   * Shows who owns a tile: the base and an edge glow in the player's colour, a flag on the tile
   * corner, and the card face rebaked with a thick frame and the owner's name; a mortgaged tile is
   * greyed and stamped, and its flag droops. Pass null to clear.
   * Unchanged calls are skipped, so callers may call it on every state sync.
   * @param {number} tileIdx
   * @param {number | { color: number, css?: string, name?: string, mortgaged?: boolean } | null} owner
   *   a player colour (old form) or the owner's details
   */
  setOwner(tileIdx, owner) {
    const info = owner == null ? null
      : typeof owner === 'number' ? { color: owner, css: `#${owner.toString(16).padStart(6, '0')}`, name: '', mortgaged: false }
        : { color: owner.color, css: owner.css || `#${(owner.color >>> 0).toString(16).padStart(6, '0')}`, name: owner.name || '', mortgaged: !!owner.mortgaged };
    if (!this._tileOwnerInfo) this._tileOwnerInfo = new Array(40).fill(null);
    if (!this._ownerSig) this._ownerSig = new Array(40).fill(''); // tiles start unowned
    const sig = info ? `${info.color}|${info.name}|${info.mortgaged ? 1 : 0}` : '';
    if (this._ownerSig[tileIdx] === sig) return;
    this._ownerSig[tileIdx] = sig;
    this._tileOwnerInfo[tileIdx] = info;

    const plate = this.ownerPlates[tileIdx];
    const box = this.tileMeshes?.[tileIdx];
    this._setOwnerFlag(tileIdx, info);
    const top = this.tileTopMeshes?.[tileIdx];
    if (top?.material) {
      const oldTex = top.material.map;
      top.material.map = this._tileTopTexture(tileIdx);
      top.material.needsUpdate = true;
      if (oldTex && !oldTex.userData?.shared) oldTex.dispose();
    }
    if (!plate && !box) return;

    if (!info) {
      if (plate) {
        plate.visible = false;
        plate.material.emissive.setHex(0x000000);
        plate.material.emissiveIntensity = 0;
      }
      if (box) {
        const base = box.userData.baseColor ?? (TEX.tile_base ? 0xffffff : 0xf3ecd9);
        box.material.color.setHex(base);
        if (box.material.emissive) {
          box.material.emissive.setHex(0x000000);
          box.material.emissiveIntensity = 0;
        }
      }
      return;
    }

    const glow = info.mortgaged ? 0.12 : 1;
    // 底座整体染成玩家色（贴图 × color）
    if (box) {
      box.material.color.setHex(info.color);
      if (box.material.emissive) {
        box.material.emissive.setHex(info.color);
        box.material.emissiveIntensity = 0.22 * glow;
      }
    }
    // 边缘光晕框
    if (plate) {
      plate.material.color.setHex(info.mortgaged ? 0x6b7280 : info.color);
      plate.material.emissive.setHex(info.color);
      plate.material.emissiveIntensity = 0.45 * glow;
      plate.visible = true;
    }
  }

  /** Small flag on the tile's inner corner in the owner's colour (droops and greys when mortgaged). */
  _setOwnerFlag(tileIdx, info) {
    if (!this.ownerFlags) this.ownerFlags = new Array(40).fill(null);
    const old = this.ownerFlags[tileIdx];
    if (old) { this.scene.remove(old); disposeGroup(old); this.ownerFlags[tileIdx] = null; }
    if (!info) return;
    const pos = tilePosition(tileIdx);
    const { dir, tan } = tileFrame(tileIdx);
    const g = new THREE.Group();
    const poleH = 0.62;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.026, poleH, 8),
      new THREE.MeshStandardMaterial({ color: 0xe8e8ee, roughness: 0.35, metalness: 0.7 })
    );
    pole.position.y = poleH / 2;
    pole.castShadow = true;
    g.add(pole);
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xf8d46c, roughness: 0.3, metalness: 0.8 })
    );
    knob.position.y = poleH + 0.02;
    g.add(knob);
    const cloth = new THREE.Shape();
    cloth.moveTo(0, 0);
    cloth.lineTo(0.36, -0.09);
    cloth.lineTo(0, -0.2);
    cloth.closePath();
    const flag = new THREE.Mesh(
      new THREE.ShapeGeometry(cloth),
      new THREE.MeshStandardMaterial({
        color: info.mortgaged ? 0x8a8f99 : info.color,
        emissive: info.color,
        emissiveIntensity: info.mortgaged ? 0.05 : 0.35,
        roughness: 0.6,
        side: THREE.DoubleSide,
      })
    );
    // a mortgaged flag hangs at half-mast
    flag.position.y = info.mortgaged ? poleH * 0.55 : poleH - 0.01;
    flag.castShadow = true;
    g.add(flag);
    // inner corner (board-centre side), clear of the token slots and the building
    g.position.set(pos.x + dir.x * 0.8 + tan.x * 0.8, TILE_H, pos.z + dir.z * 0.8 + tan.z * 0.8);
    // pennant points along the row, away from the corner
    g.rotation.y = Math.atan2(tan.z, -tan.x);
    g.userData.ownerFlag = true;
    this.scene.add(g);
    this.ownerFlags[tileIdx] = g;
  }

  /**
   * 建筑等级 0~5：按地块行业/区域使用对应立面贴图 + 造型；5 = 定制地标（支持 GLB 覆盖）
   * @param {number} tileIdx
   * @param {number} n
   */
  setHouses(tileIdx, n) {
    // skip unchanged levels so a full state sync doesn't rebuild every building
    if (!this._houseSig) this._houseSig = new Array(40).fill(0);
    const lvl = Math.max(0, n | 0);
    if (this._houseSig[tileIdx] === lvl && (lvl === 0 || this.houseGroups[tileIdx])) return;
    this._houseSig[tileIdx] = lvl;
    const old = this.houseGroups[tileIdx];
    if (old) { this.scene.remove(old); disposeGroup(old); this.houseGroups[tileIdx] = null; }
    if (n <= 0) return;
    const t = this._tiles?.[tileIdx] || TILES[tileIdx];
    const pos = tilePosition(tileIdx);
    const { dir } = tileFrame(tileIdx);
    const cx = pos.x + dir.x * 0.32;
    const cz = pos.z + dir.z * 0.32;
    const industry = t.type === 'property' ? t.color : null;
    const level = Math.min(5, Math.max(1, n | 0));
    // a building is static: one mesh per material instead of one per box
    const g = bakeStatic(buildIndustryHouse(industry, level, cx, cz, {
      groups: this._groups,
      landmarkKind: t.landmarkKind || null,
    }));
    // 略朝向棋盘外侧，层次更清晰
    g.rotation.y = Math.atan2(dir.x, dir.z) * 0.15;
    this.scene.add(g);
    this.houseGroups[tileIdx] = g;

    // Optional GLB landmark override for map-specific tiles (only fetch when explicitly configured)
    const glbUrl = t.landmarkGlb || this.activeMap?.landmarkGlbs?.[tileIdx] || null;
    if (glbUrl && (level >= 5 || t.landmarkKind)) {
      const targetHeight = level >= 5 ? 2.2 : 1.15;
      loadNormalizedGLB(glbUrl, { targetHeight }).then((glb) => {
        if (!glb || this.houseGroups[tileIdx] !== g) return;
        const oldChildren = [...g.children];
        for (const ch of oldChildren) {
          g.remove(ch);
          disposeGroup(ch);
        }
        glb.position.set(cx, TILE_H, cz);
        g.add(glb);
      });
    }
  }
}
