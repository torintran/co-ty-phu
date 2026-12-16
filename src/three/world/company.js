// World mixin: company headquarters and logo textures on the board.
import * as THREE from 'three';
import { TEX, disposeGroup, resolveGroup, stdMat, towerMat } from './materials.js';
import { PLAYER_COLORS, PLAYER_COLORS_CSS } from './layout.js';
import { L } from '../../i18n/index.js';
import { CANVAS_FONT, makeCanvas } from './canvas.js';

export class CompanyMixin {
  // ---------- 公司总部（幕墙贴图 + 行业招牌 + 底座；大人数自动缩小） ----------
  setCompany(playerId, company, playerName) {
    const old = this.hqs[playerId];
    if (old) { this.scene.remove(old); disposeGroup(old); this.hqs[playerId] = null; }
    if (!company) return;
    const crowd = this.playerCount > 12;
    const color = PLAYER_COLORS[playerId % PLAYER_COLORS.length];
    const css = PLAYER_COLORS_CSS[playerId % PLAYER_COLORS.length];
    const ind = resolveGroup(company.industry, this._groups) || { icon: '🏢', name: L('Công ty', 'Company'), hex: color, css };
    const g = new THREE.Group();
    const angle = (playerId / this.playerCount) * Math.PI * 2 + Math.PI / 6;
    const r = crowd ? 6.3 : 4.8;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const h = (1.0 + 0.55 * company.level) * (crowd ? 0.65 : 1);
    const bodyW = crowd ? 0.55 : 0.72;
    const bodyD = crowd ? 0.55 : 0.72;

    // 底座：金属包边贴图
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(bodyW * 1.35, 0.14, bodyD * 1.35),
      stdMat('hq_cladding', {
        color: 0xffffff, roughness: 0.4, metalness: 0.55,
        repeat: 1, offsetX: 0, offsetY: 0,
      })
    );
    if (!TEX.hq_cladding) plinth.material.color.setHex(0x2c3e50);
    plinth.position.set(x, 0.12, z);
    plinth.castShadow = plinth.receiveShadow = true;
    g.add(plinth);

    // 主体：行业立面贴图（与地块建筑同套材质）
    const bodyMat = towerMat(6 + company.level * 2, 0.55, company.industry, {
      landmark: company.level >= 4,
      groups: this._groups,
    });
    // 略染玩家色，但保持贴图可见（用偏白 tint）
    bodyMat.color = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.55);
    const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, h, bodyD), bodyMat);
    body.position.set(x, 0.2 + h / 2, z);
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // 侧面窄条：金属包边
    const rimMat = stdMat('hq_cladding', {
      color: 0xffffff, roughness: 0.35, metalness: 0.6, repeat: 1, offsetX: 0, offsetY: 0,
    });
    if (!TEX.hq_cladding) rimMat.color.setHex(0x3a4a5c);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const isX = dx !== 0;
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(isX ? 0.06 : bodyW * 0.92, h * 0.98, isX ? bodyD * 0.92 : 0.06),
        rimMat
      );
      strip.position.set(x + dx * (bodyW / 2 + 0.02), 0.2 + h / 2, z + dz * (bodyD / 2 + 0.02));
      g.add(strip);
    }

    // 行业色屋顶 + IPO 金顶
    const roofMat = new THREE.MeshStandardMaterial({
      color: company.ipo ? 0xf0c75e : (ind.hex ?? color),
      roughness: 0.35,
      metalness: company.ipo ? 0.7 : 0.25,
      emissive: company.ipo ? 0x886600 : 0x000000,
      emissiveIntensity: company.ipo ? 0.35 : 0,
    });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(bodyW * 1.08, 0.1, bodyD * 1.08), roofMat);
    roof.position.set(x, 0.2 + h + 0.05, z);
    g.add(roof);

    // 正面行业招牌贴图（Canvas：图标 + 行业名 + 玩家色条），朝外可读
    const logoTex = this._makeCompanyLogoTex(playerName, company, ind, css, crowd);
    const logoH = crowd ? 0.28 : 0.38;
    const logoW = crowd ? 0.48 : 0.62;
    const logo = new THREE.Mesh(
      new THREE.PlaneGeometry(logoW, logoH),
      new THREE.MeshBasicMaterial({ map: logoTex, transparent: true, depthWrite: false })
    );
    const out = new THREE.Vector3(x, 0, z);
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
    out.normalize();
    logo.position.set(
      x + out.x * (bodyD / 2 + 0.04),
      0.2 + h * 0.52,
      z + out.z * (bodyD / 2 + 0.04)
    );
    logo.lookAt(logo.position.x + out.x, logo.position.y, logo.position.z + out.z);
    g.add(logo);

    // 灯塔
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(crowd ? 0.1 : 0.14, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 1.25 })
    );
    beacon.position.set(x, 0.2 + h + 0.28, z);
    g.add(beacon);

    // 头顶名牌
    const [nc, nctx] = makeCanvas(256, 72);
    nctx.fillStyle = css;
    nctx.beginPath();
    nctx.roundRect(0, 0, 256, 72, 16);
    nctx.fill();
    nctx.fillStyle = '#fff';
    nctx.font = `700 ${crowd ? 38 : 28}px ${CANVAS_FONT}`;
    nctx.textAlign = 'center';
    nctx.textBaseline = 'middle';
    const tag = company.ipo ? 'IPO·' : '';
    nctx.fillText(crowd ? `${tag}Lv${company.level}` : `${playerName}·${tag}Lv${company.level}`, 128, 38, 240);
    const ntex = new THREE.CanvasTexture(nc);
    ntex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: ntex, transparent: true }));
    sprite.scale.set(crowd ? 1.2 : 2.8, crowd ? 0.34 : 0.72, 1);
    sprite.position.set(x, 0.2 + h + (crowd ? 0.55 : 0.95), z);
    g.add(sprite);

    g.userData.hqMeta = { playerId, company, playerName, css, crowd, logoMesh: logo };
    this.scene.add(g);
    this.hqs[playerId] = g;
  }

  /** 公司正面招牌贴图 */
  _makeCompanyLogoTex(playerName, company, ind, css, crowd) {
    const [c, ctx] = makeCanvas(256, 160);
    // 玻璃底
    ctx.fillStyle = '#1a2a3c';
    ctx.fillRect(0, 0, 256, 160);
    // 玩家色顶条
    ctx.fillStyle = css;
    ctx.fillRect(0, 0, 256, 28);
    // 行业色底条
    ctx.fillStyle = ind.css || css;
    ctx.fillRect(0, 132, 256, 28);
    // 图标
    ctx.font = `${crowd ? 48 : 56}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ind.icon || '🏢', 128, 70);
    // 行业名
    ctx.fillStyle = '#e8f0ff';
    ctx.font = `700 ${crowd ? 18 : 20}px ${CANVAS_FONT}`;
    ctx.fillText(ind.name || L('Công ty', 'Company'), 128, 118, 236);
    // 金边
    ctx.strokeStyle = company.ipo ? '#f0c75e' : 'rgba(180,200,230,0.5)';
    ctx.lineWidth = company.ipo ? 6 : 3;
    ctx.strokeRect(4, 4, 248, 152);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }
}
