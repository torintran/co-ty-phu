// 3D building meshes per level/industry (houses, towers, landmarks).
import * as THREE from 'three';
import { INDUSTRIES } from '../../data/tiles.js';
import { resolveGroup, roofMat, towerMat } from './materials.js';
import { TILE_H } from './layout.js';

/**
 * 按行业/区域生成建筑几何（等级 1~4 普通楼；5 地标，支持 landmarkKind 定制轮廓）
 * @returns {THREE.Group}
 */
export function buildIndustryHouse(industry, level, cx, cz, { groups = INDUSTRIES, landmarkKind = null } = {}) {
  const g = new THREE.Group();
  const grp = resolveGroup(industry, groups);
  const ind = grp?.facadeKey || industry || 'fintech';
  const accent = grp?.hex ?? INDUSTRIES[ind]?.hex ?? 0x888888;
  let _body = null;
  let _roof = null;
  const getBody = () => (_body ||= towerMat(3 + level * 2, 0.5 + level * 0.05, industry || ind, { landmark: level >= 5, groups }));
  const getRoof = () => (_roof ||= roofMat(industry || ind, groups));

  const addBox = (w, h, d, y, mat, ox = 0, oz = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(cx + ox, TILE_H + y, cz + oz);
    m.castShadow = true;
    g.add(m);
    return m;
  };

  if (level >= 5) {
    let _spireMat = null;
    let _goldMat = null;
    const getSpireMat = () => (_spireMat ||= new THREE.MeshStandardMaterial({
      color: accent, emissive: accent, emissiveIntensity: 0.85, metalness: 0.6, roughness: 0.25,
    }));
    const getGoldMat = () => (_goldMat ||= new THREE.MeshStandardMaterial({
      color: 0xf0c75e, emissive: 0xc9962a, emissiveIntensity: 0.45, metalness: 0.72, roughness: 0.22,
    }));

    if (landmarkKind === 'spire') {
      // Landmark 81: clustered tapered glass skyscraper with luminous crown spire
      const body = getBody();
      addBox(0.72, 0.9, 0.72, 0.45, body);
      addBox(0.54, 1.55, 0.54, 0.775, body);
      addBox(0.34, 2.15, 0.34, 1.075, body);
      addBox(0.22, 1.25, 0.22, 0.625, towerMat(8, 0.6, industry || ind, { groups }), 0.3, 0.18);
      addBox(0.22, 1.05, 0.22, 0.525, towerMat(8, 0.6, industry || ind, { groups }), -0.28, -0.18);
      const needle = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.72, 8), getGoldMat());
      needle.position.set(cx, TILE_H + 2.5, cz);
      g.add(needle);
      return g;
    }

    if (landmarkKind === 'bridge') {
      // Golden Bridge / Dragon Bridge: twin stone pillars + arched golden deck + glowing arch
      const pillarMat = new THREE.MeshStandardMaterial({ color: 0xd8c8a8, roughness: 0.72, metalness: 0.12 });
      const goldMat = getGoldMat();
      addBox(0.22, 0.72, 0.28, 0.36, pillarMat, -0.42, 0);
      addBox(0.22, 0.72, 0.28, 0.36, pillarMat, 0.42, 0);
      addBox(1.24, 0.12, 0.36, 0.74, goldMat);
      const arch = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.055, 10, 24, Math.PI), getSpireMat());
      arch.position.set(cx, TILE_H + 0.78, cz);
      g.add(arch);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), goldMat);
      crown.position.set(cx, TILE_H + 1.26, cz);
      g.add(crown);
      return g;
    }

    if (landmarkKind === 'pagoda') {
      // Tiered Vietnamese pagoda: 3 flared roofs + golden finial
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xf4e3c1, roughness: 0.7, metalness: 0.08 });
      const tileRoofMat = new THREE.MeshStandardMaterial({
        color: 0xa82828, emissive: 0x3b0c0c, emissiveIntensity: 0.25, roughness: 0.48, metalness: 0.2,
      });
      const tiers = [
        { w: 0.78, h: 0.36, rw: 0.68, y: 0.18 },
        { w: 0.58, h: 0.32, rw: 0.52, y: 0.64 },
        { w: 0.4, h: 0.28, rw: 0.38, y: 1.06 },
      ];
      for (const tier of tiers) {
        addBox(tier.w, tier.h, tier.w, tier.y, wallMat);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(tier.rw, 0.22, 4), tileRoofMat);
        cap.position.set(cx, TILE_H + tier.y + tier.h / 2 + 0.1, cz);
        cap.rotation.y = Math.PI / 4;
        cap.castShadow = true;
        g.add(cap);
      }
      const finial = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.32, 8), getGoldMat());
      finial.position.set(cx, TILE_H + 1.54, cz);
      g.add(finial);
      return g;
    }

    if (landmarkKind === 'mountain') {
      // Fansipan peak: layered stone mountain + mist cap + summit beacon
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x4b634e, roughness: 0.85, metalness: 0.05 });
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xeaf4ff, roughness: 0.5, metalness: 0.05 });
      const peak = new THREE.Mesh(new THREE.ConeGeometry(0.68, 1.55, 7), rockMat);
      peak.position.set(cx, TILE_H + 0.78, cz);
      peak.castShadow = true;
      g.add(peak);
      const subPeak = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.95, 6), rockMat);
      subPeak.position.set(cx + 0.34, TILE_H + 0.48, cz + 0.22);
      subPeak.castShadow = true;
      g.add(subPeak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.52, 7), snowMat);
      cap.position.set(cx, TILE_H + 1.32, cz);
      g.add(cap);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.38, 6), getGoldMat());
      pole.position.set(cx, TILE_H + 1.72, cz);
      g.add(pole);
      return g;
    }

    if (landmarkKind === 'bay' || landmarkKind === 'resort') {
      // Coastal resort / Ha Long Bay landmark: turquoise lagoon plinth + twin curved towers + glowing crown
      const body = getBody();
      const waterMat = new THREE.MeshStandardMaterial({
        color: 0x16a3b8, emissive: 0x0a4d5c, emissiveIntensity: 0.35, roughness: 0.2, metalness: 0.4,
      });
      const lagoon = new THREE.Mesh(new THREE.CylinderGeometry(0.66, 0.7, 0.12, 20), waterMat);
      lagoon.position.set(cx, TILE_H + 0.06, cz);
      g.add(lagoon);
      const t1 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 1.45, 14), body);
      t1.position.set(cx - 0.18, TILE_H + 0.82, cz - 0.08);
      t1.castShadow = true;
      g.add(t1);
      const t2 = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.24, 1.05, 14), body);
      t2.position.set(cx + 0.24, TILE_H + 0.62, cz + 0.14);
      t2.castShadow = true;
      g.add(t2);
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 8, 20), getGoldMat());
      crown.rotation.x = Math.PI / 2;
      crown.position.set(cx - 0.18, TILE_H + 1.6, cz - 0.08);
      g.add(crown);
      return g;
    }

    if (landmarkKind === 'lantern') {
      // Hoi An heritage pavilion + glowing lantern orb
      addBox(0.7, 0.9, 0.7, 0.45, getBody());
      const eaves = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.35, 4), getRoof());
      eaves.position.set(cx, TILE_H + 1.08, cz);
      eaves.rotation.y = Math.PI / 4;
      g.add(eaves);
      const lantern = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 14, 12),
        new THREE.MeshStandardMaterial({ color: 0xff9f1c, emissive: 0xff6b00, emissiveIntensity: 1.15, roughness: 0.3 })
      );
      lantern.position.set(cx, TILE_H + 1.52, cz);
      g.add(lantern);
      return g;
    }

    // 默认地标：主塔 + 副楼 + 行业特色顶饰
    addBox(0.62, 1.9, 0.62, 0.95, getBody());
    addBox(0.34, 0.95, 0.34, 0.48, towerMat(8, 0.55, industry || ind, { groups }), 0.4, 0.28);
    addBox(0.68, 0.07, 0.68, 1.94, getRoof());
    if (ind === 'energy') {
      // 风机式顶
      const spireMat = getSpireMat();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.55, 8), spireMat);
      pole.position.set(cx, TILE_H + 2.2, cz);
      g.add(pole);
      for (let i = 0; i < 3; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.08), spireMat);
        blade.position.set(cx, TILE_H + 2.42, cz);
        blade.rotation.z = (i / 3) * Math.PI * 2;
        g.add(blade);
      }
    } else if (ind === 'agriculture') {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 12, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        new THREE.MeshStandardMaterial({
          color: 0xa8e6cf, transparent: true, opacity: 0.55, metalness: 0.1, roughness: 0.2,
        }),
      );
      dome.position.set(cx, TILE_H + 1.95, cz);
      g.add(dome);
    } else if (ind === 'ai' || ind === 'semiconductor') {
      const spireMat = getSpireMat();
      const dish = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.18, 0.05, 16),
        spireMat,
      );
      dish.position.set(cx, TILE_H + 2.0, cz);
      g.add(dish);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6), spireMat);
      ant.position.set(cx, TILE_H + 2.25, cz);
      g.add(ant);
    } else if (ind === 'fintech') {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.55, 8), getSpireMat());
      cone.position.set(cx, TILE_H + 2.2, cz);
      g.add(cone);
    } else if (ind === 'culture') {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.18, 0.08),
        new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.1 }),
      );
      sign.position.set(cx, TILE_H + 2.05, cz);
      g.add(sign);
    } else if (ind === 'biotech') {
      const helix = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 8, 16), getSpireMat());
      helix.position.set(cx, TILE_H + 2.1, cz);
      helix.rotation.x = Math.PI / 2;
      g.add(helix);
    } else {
      // ecommerce 等：箱型屋顶 + 灯塔
      const light = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.4, 8), getSpireMat());
      light.position.set(cx, TILE_H + 2.15, cz);
      g.add(light);
    }
    return g;
  }

  // Lv1~4：行业造型差异
  const body = getBody();
  const h = 0.38 + 0.34 * (level - 1);
  switch (ind) {
    case 'agriculture': {
      // 宽基温室仓
      addBox(0.72, h * 0.85, 0.5, (h * 0.85) / 2, body);
      addBox(0.78, 0.05, 0.56, h * 0.85 + 0.03, getRoof());
      // 小烟囱
      const ch = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.06, 0.22, 8),
        new THREE.MeshStandardMaterial({ color: 0x6b4a2a, roughness: 0.8 }),
      );
      ch.position.set(cx + 0.2, TILE_H + h * 0.85 + 0.14, cz);
      g.add(ch);
      break;
    }
    case 'ecommerce': {
      // 扁宽物流仓 + 装卸台
      addBox(0.7, h * 0.75, 0.48, (h * 0.75) / 2, body);
      addBox(0.35, 0.12, 0.28, 0.08, roofMat(ind), 0.42, 0);
      addBox(0.74, 0.05, 0.52, h * 0.75 + 0.03, getRoof());
      break;
    }
    case 'energy': {
      // 高塔 + 侧翼太阳能板
      addBox(0.42, h * 1.15, 0.42, (h * 1.15) / 2, body);
      const panel = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.04, 0.28),
        new THREE.MeshStandardMaterial({
          color: 0x1a3a6a, emissive: 0x0a2040, emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.2,
        }),
      );
      panel.position.set(cx + 0.38, TILE_H + h * 0.55, cz);
      panel.rotation.z = -0.35;
      g.add(panel);
      addBox(0.46, 0.05, 0.46, h * 1.15 + 0.03, getRoof());
      break;
    }
    case 'biotech': {
      // 圆柱实验室 + 方楼
      const cyl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.3, h, 16),
        body,
      );
      cyl.position.set(cx - 0.12, TILE_H + h / 2, cz);
      cyl.castShadow = true;
      g.add(cyl);
      addBox(0.32, h * 0.7, 0.32, (h * 0.7) / 2, towerMat(4 + level, 0.45, ind), 0.28, 0.1);
      break;
    }
    case 'semiconductor': {
      // 扁平洁净厂房
      addBox(0.75, h * 0.65, 0.55, (h * 0.65) / 2, body);
      addBox(0.28, h * 0.95, 0.28, (h * 0.95) / 2, towerMat(5 + level, 0.4, ind), -0.22, -0.15);
      addBox(0.8, 0.05, 0.6, h * 0.65 + 0.03, getRoof());
      break;
    }
    case 'ai': {
      // 倾斜数据中心塔
      const tower = addBox(0.5, h, 0.5, h / 2, body);
      tower.rotation.y = 0.2;
      addBox(0.3, h * 0.55, 0.3, (h * 0.55) / 2, towerMat(4 + level, 0.6, ind), 0.32, 0.2);
      addBox(0.54, 0.06, 0.54, h + 0.03, getRoof());
      break;
    }
    case 'fintech': {
      // 经典摩天细塔
      addBox(0.48, h * 1.1, 0.48, (h * 1.1) / 2, body);
      addBox(0.52, 0.06, 0.52, h * 1.1 + 0.03, getRoof());
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.08, 0.2 + level * 0.04, 6),
        new THREE.MeshStandardMaterial({ color: accent, metalness: 0.7, roughness: 0.25, emissive: accent, emissiveIntensity: 0.3 }),
      );
      tip.position.set(cx, TILE_H + h * 1.1 + 0.16, cz);
      g.add(tip);
      break;
    }
    case 'culture':
    default: {
      // 方塔 + 霓虹顶带
      addBox(0.58, h, 0.58, h / 2, body);
      const neon = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.08, 0.62),
        new THREE.MeshStandardMaterial({
          color: accent, emissive: accent, emissiveIntensity: 0.9, roughness: 0.35, metalness: 0.2,
        }),
      );
      neon.position.set(cx, TILE_H + h + 0.04, cz);
      g.add(neon);
      break;
    }
  }
  return g;
}
