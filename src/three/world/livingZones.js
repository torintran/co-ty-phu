// World mixin: living districts (residential zones) on the board and their player markers.
import * as THREE from 'three';
import { LIVING_ZONES } from '../../data/tiles.js';
import { tr } from '../../i18n/index.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

export class LivingZonesMixin {
  // ---------- 生活区（棋盘外侧三区） ----------
  _buildLivingDistricts() {
    // 城郊 / 城区 / 核心：分布在棋盘外围三侧
    const layout = [
      { id: 'suburb', x: -17.5, z: 4, color: 0x5a9e4a, emissive: 0x1a4a18 },
      { id: 'urban', x: 0, z: -17.5, color: 0x4a7ab8, emissive: 0x123058 },
      { id: 'core', x: 17.5, z: 4, color: 0xc47a3a, emissive: 0x5a3010 },
    ];
    const metaById = Object.fromEntries(LIVING_ZONES.map(z => [z.id, z]));

    for (const cfg of layout) {
      const meta = metaById[cfg.id] || { name: cfg.id, icon: '🏠', mult: 1, dice: [] };
      const root = new THREE.Group();
      root.position.set(cfg.x, 0, cfg.z);
      root.name = `living-${cfg.id}`;

      // 底座平台
      const base = new THREE.Mesh(
        new THREE.CylinderGeometry(3.6, 3.9, 0.35, 32),
        new THREE.MeshStandardMaterial({
          color: cfg.color,
          roughness: 0.75,
          metalness: 0.15,
          emissive: cfg.emissive,
          emissiveIntensity: 0.25,
        }),
      );
      base.position.y = 0.05;
      base.receiveShadow = true;
      base.castShadow = true;
      root.add(base);

      // 外圈环
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(3.85, 0.12, 10, 48),
        new THREE.MeshStandardMaterial({
          color: 0xf0c75e,
          roughness: 0.4,
          metalness: 0.55,
          emissive: 0xf0c75e,
          emissiveIntensity: 0.15,
        }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.28;
      root.add(ring);

      // 中心建筑小品
      const tower = new THREE.Mesh(
        new THREE.BoxGeometry(1.2, 1.8, 1.2),
        new THREE.MeshStandardMaterial({
          color: cfg.color,
          roughness: 0.5,
          metalness: 0.25,
          emissive: cfg.emissive,
          emissiveIntensity: 0.35,
        }),
      );
      tower.position.y = 1.15;
      tower.castShadow = true;
      root.add(tower);

      // 悬浮标签（紧凑模式）
      const label = document.createElement('div');
      label.className = 'living-zone-label';
      label.style.transform = 'scale(0.86)';
      label.innerHTML = `
        <div class="lz-icon">${meta.icon || '🏠'}</div>
        <div class="lz-name">${meta.name}</div>
        <div class="lz-meta">${tr('common.dice')} ${meta.dice?.join('/') || '?'} · ${tr('common.rent')}×${meta.mult ?? 1}</div>
        <div class="lz-residents" data-zone="${cfg.id}"></div>`;
      const lab = new CSS2DObject(label);
      lab.position.set(0, 2.5, 0);
      root.add(lab);

      // 高亮光柱（激活时）
      const beam = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.45, 6, 12),
        new THREE.MeshBasicMaterial({
          color: cfg.color,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      beam.position.y = 3.2;
      root.add(beam);

      this.scene.add(root);
      this.livingZoneRoots[cfg.id] = {
        root,
        label,
        meta,
        beam,
        color: cfg.color,
        nameEl: label.querySelector('.lz-name'),
        metaEl: label.querySelector('.lz-meta'),
        residentsEl: label.querySelector('.lz-residents'),
      };
    }
  }

  /** Show or hide outer Living Zone islands and their CSS2D labels (e.g. hidden in Party Mode) */
  setLivingZonesVisible(visible) {
    const show = !!visible;
    this._livingZonesVisible = show;
    if (this.livingZoneRoots) {
      for (const zone of Object.values(this.livingZoneRoots)) {
        if (zone.root) zone.root.visible = show;
        if (zone.label) zone.label.style.display = show ? '' : 'none';
      }
    }
    if (this.livingPlayerMarkers) {
      for (const m of Object.values(this.livingPlayerMarkers)) {
        if (m?.element) m.element.style.display = show ? '' : 'none';
      }
    }
  }

  /**
   * 刷新生活区：根据各玩家 homeZone 更新驻点与标签
   * @param {Array<{id:number,name:string,homeZone?:string|null,bankrupt?:boolean}>} players
   * @param {number[]} colors hex colors
   */
  syncLivingZones(players, colors = []) {
    if (!this.livingZoneRoots) return;

    const byZone = { suburb: [], urban: [], core: [] };
    const sigParts = [this._livingZonesVisible ? '1' : '0'];
    for (const p of players || []) {
      if (p.bankrupt || !p.homeZone || !byZone[p.homeZone]) continue;
      byZone[p.homeZone].push(p);
      sigParts.push(`${p.id}:${p.homeZone}:${p.name || ''}`);
    }
    const sig = sigParts.join('|');
    if (this._livingZoneSig === sig) return;
    this._livingZoneSig = sig;

    // 清旧标记
    for (const id of Object.keys(this.livingPlayerMarkers)) {
      const m = this.livingPlayerMarkers[id];
      m.parent?.remove(m);
      if (m.element?.parentNode) m.element.remove();
    }
    this.livingPlayerMarkers = Object.create(null);

    for (const [zid, zone] of Object.entries(this.livingZoneRoots)) {
      const list = byZone[zid] || [];
      if (zone.residentsEl) {
        zone.residentsEl.innerHTML = list.length
          ? list.map((p) => {
            const c = colors[p.id] != null
              ? `#${(colors[p.id] >>> 0).toString(16).padStart(6, '0')}`
              : '#9ab';
            return `<span class="lz-dot" style="background:${c}" title="${p.name}"></span>${p.name}`;
          }).join(' · ')
          : `<span class="lz-empty">${tr('common.noResidents')}</span>`;
      }
      // 有住户时抬高光柱
      if (zone.beam?.material) {
        zone.beam.material.opacity = list.length ? 0.35 : 0;
      }
      zone.root.scale.setScalar(list.length ? 1.06 : 1);

      // 在平台上放玩家小标记
      list.forEach((p, i) => {
        const ang = (i / Math.max(1, list.length)) * Math.PI * 2 - Math.PI / 2;
        const r = 1.6;
        const el = document.createElement('div');
        el.className = 'living-player-pin';
        const hex = colors[p.id] != null
          ? `#${(colors[p.id] >>> 0).toString(16).padStart(6, '0')}`
          : '#f0c75e';
        el.innerHTML = `<span class="lpp-dot" style="background:${hex}"></span><span class="lpp-name">${p.name}</span>`;
        if (!this._livingZonesVisible) el.style.display = 'none';
        const obj = new CSS2DObject(el);
        obj.position.set(Math.cos(ang) * r, 1.35, Math.sin(ang) * r);
        zone.root.add(obj);
        this.livingPlayerMarkers[p.id] = obj;
      });
    }
  }
}
