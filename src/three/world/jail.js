// World mixin: jail notice and jail visual effects.
import * as THREE from 'three';
import { L } from '../../i18n/index.js';
import { tilePosition, tokenSlot } from './layout.js';
import { JAIL_INDEX } from '../../data/tiles.js';
import { soundManager } from '../../audio.js';
import { CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { disposeGroup } from './materials.js';

export class JailMixin {
  /** 显示 A4 红头「监管调查通知书」叠层 */
  _showJailNotice(playerName, playerId = 0) {
    let el = document.getElementById('jail-notice-fx');
    if (!el) {
      el = document.createElement('div');
      el.id = 'jail-notice-fx';
      el.className = 'hidden';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `
        <div class="jn-backdrop"></div>
        <div class="jn-stage">
          <div class="jn-paper">
            <img class="jn-bg" alt="" draggable="false" />
            <div class="jn-content">
              <div class="jn-org" data-i18n="jail.org">${L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY')}</div>
              <div class="jn-title" data-i18n="jail.title">${L('THÔNG BÁO ĐIỀU TRA GIÁM SÁT', 'REGULATORY INVESTIGATION NOTICE')}</div>
              <div class="jn-no"></div>
              <div class="jn-to"><span class="jn-name" data-i18n="jail.subject">${L('Đương sự', 'Subject')}</span>:</div>
              <div class="jn-text"></div>
              <div class="jn-sign">
                <div class="jn-agency" data-i18n="jail.org">${L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY')}</div>
                <div class="jn-date"></div>
              </div>
            </div>
            <div class="jn-stamp" data-i18n="jail.stamp">${L('ĐANG TẠM GIỮ', 'UNDER REVIEW')}</div>
          </div>
        </div>`;
      document.body.appendChild(el);
    }
    const name = (playerName || L(`Người chơi ${playerId + 1}`, `Player ${playerId + 1}`)).trim() || L('Đương sự', 'Subject');
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth() + 1;
    const d = now.getDate();
    const caseNo = String(1000 + ((playerId * 37 + y + m * 13 + d) % 9000));
    const orgEl = el.querySelector('.jn-org');
    const titleEl = el.querySelector('.jn-title');
    const agencyEl = el.querySelector('.jn-agency');
    const stampEl = el.querySelector('.jn-stamp');
    const noEl = el.querySelector('.jn-no');
    const nameEl = el.querySelector('.jn-name');
    const textEl = el.querySelector('.jn-text');
    const dateEl = el.querySelector('.jn-date');
    if (orgEl) orgEl.textContent = L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY');
    if (titleEl) titleEl.textContent = L('THÔNG BÁO ĐIỀU TRA GIÁM SÁT', 'REGULATORY INVESTIGATION NOTICE');
    if (agencyEl) agencyEl.textContent = L('CỤC QUẢN LÝ THỊ TRƯỜNG CỜ TỶ PHÚ', 'TYCOON MARKET REGULATORY AUTHORITY');
    if (stampEl) stampEl.textContent = L('ĐANG TẠM GIỮ', 'UNDER REVIEW');
    if (noEl) noEl.textContent = L(`Số: ${caseNo}/${y}/QĐ-QLTT`, `Case No. REG-${y}-${caseNo}`);
    if (nameEl) nameEl.textContent = name;
    if (textEl) {
      textEl.innerHTML = L(
        `Qua kiểm tra, đương sự có dấu hiệu vi phạm quy định thị trường, đầu cơ thâu tóm và gây rối loạn trật tự cạnh tranh trên bàn cờ Cờ Tỷ Phú. ` +
        `Nay áp dụng biện pháp <strong>điều tra giám sát</strong> và tạm giữ tại <strong>Cục Giám Sát</strong>. ` +
        `Trong thời gian làm việc không được tự ý rời đi. Trân trọng thông báo.`,
        `Following an inquiry, you are suspected of market manipulation, aggressive land hoarding, and disrupting fair competition. ` +
        `You are hereby placed under <strong>regulatory investigation</strong> and held at the <strong>Regulator</strong>. ` +
        `Unauthorized departure is prohibited. Notice served.`
      );
    }
    if (dateEl) {
      dateEl.textContent = L(
        `Ngày ${d} tháng ${m} năm ${y}`,
        `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
      );
    }

    const paper = el.querySelector('.jn-paper');
    const img = el.querySelector('.jn-bg');
    // 绿幕抠像红头文件底图（失败则纸色 fallback）
    const applyBg = (url) => {
      if (!img) return;
      if (url) {
        img.src = url;
        img.style.display = '';
        paper?.classList.remove('jn-fallback');
      } else {
        img.removeAttribute('src');
        img.style.display = 'none';
        paper?.classList.add('jn-fallback');
      }
    };
    if (this._jailNoticeBg) {
      applyBg(this._jailNoticeBg);
    } else {
      applyBg(null);
      import('../../ui/chromaKey.js').then(async ({ keyGreenUrl, getArtFrames }) => {
        try {
          // 优先用启动时预加载的 frames
          const frames = await getArtFrames().catch(() => null);
          const url = frames?.jailNotice
            || await keyGreenUrl('/textures/hud/jail_notice_gs.jpg', {
              cacheKey: 'jailNotice',
              crop: true,
            });
          this._jailNoticeBg = url;
          // 仍显示中才更新
          if (el.classList.contains('jn-play')) applyBg(url);
        } catch {
          /* keep fallback */
        }
      }).catch(() => {});
    }

    el.classList.remove('hidden', 'jn-out');
    el.classList.add('jn-play');
    el.setAttribute('aria-hidden', 'false');
    // 重启动画：强制 reflow
    if (paper) {
      paper.style.animation = 'none';
      // eslint-disable-next-line no-unused-expressions
      paper.offsetWidth;
      paper.style.animation = '';
    }
    this._jailNoticeEl = el;
  }

  _hideJailNotice() {
    const el = this._jailNoticeEl || document.getElementById('jail-notice-fx');
    if (!el) return;
    el.classList.add('jn-out');
    el.setAttribute('aria-hidden', 'true');
    clearTimeout(this._jailNoticeHideT);
    this._jailNoticeHideT = setTimeout(() => {
      el.classList.remove('jn-play', 'jn-out');
      el.classList.add('hidden');
    }, 420);
  }

  /**
   * 进监管局特效：A4 红头通知书 + 镜头特写 + 红蓝警灯 + 铁笼 + 「约谈中」标 + 场景弹幕
   * @param {number} playerId
   * @param {number} [duration=4]
   * @param {{ playerName?: string, noticeSec?: number }} [opts]
   */
  playJailFx(playerId, duration = 4.0, opts = {}) {
    const token = this.tokens[playerId];
    const jailPos = tilePosition(JAIL_INDEX);
    const playerName = opts.playerName || L(`Người chơi ${playerId + 1}`, `Player ${playerId + 1}`);
    // 红头文件至少完整展示 noticeSec 秒（默认 3s）
    const noticeSec = Math.max(3, Number(opts.noticeSec) || 3);
    duration = Math.max(duration, noticeSec + 0.8);
    soundManager.play('jail');

    // 清理上一轮残留
    this.clearJailFx?.();
    this._showJailNotice(playerName, playerId);

    const fx = new THREE.Group();
    fx.name = 'jailFx';
    fx.position.copy(jailPos);
    fx.position.y = 0;
    this.scene.add(fx);
    this._jailFx = fx;

    // 红蓝警灯（两个点光交替）
    const red = new THREE.PointLight(0xff2244, 0, 14, 2);
    const blue = new THREE.PointLight(0x2288ff, 0, 14, 2);
    red.position.set(-1.2, 2.2, 0.4);
    blue.position.set(1.2, 2.2, -0.4);
    fx.add(red, blue);

    // 地面警示环
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff3344,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.45, 48), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    fx.add(ring);

    // 铁笼：竖栏 + 顶环
    const barMat = new THREE.MeshStandardMaterial({
      color: 0x8899aa,
      metalness: 0.85,
      roughness: 0.25,
      emissive: 0x112233,
      emissiveIntensity: 0.2,
    });
    const cage = new THREE.Group();
    const barN = 10;
    const cageR = 0.72;
    for (let i = 0; i < barN; i++) {
      const a = (i / barN) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6), barMat);
      bar.position.set(Math.cos(a) * cageR, 0.9, Math.sin(a) * cageR);
      cage.add(bar);
    }
    const topRing = new THREE.Mesh(new THREE.TorusGeometry(cageR, 0.04, 8, 24), barMat);
    topRing.rotation.x = Math.PI / 2;
    topRing.position.y = 1.65;
    cage.add(topRing);
    const botRing = topRing.clone();
    botRing.position.y = 0.25;
    cage.add(botRing);
    // 从大缩到正常
    cage.scale.setScalar(2.2);
    fx.add(cage);

    // 「约谈中」标签
    const badge = document.createElement('div');
    badge.className = 'jail-fx-badge';
    badge.innerHTML = `<span class="jfx-icon">⚖️</span><span class="jfx-text">${L('Đang bị giám sát', 'Under Review')}</span>`;
    const badgeObj = new CSS2DObject(badge);
    badgeObj.position.set(0, 2.4, 0);
    fx.add(badgeObj);

    // 棋子半透明“铐住”感
    const prevMats = [];
    if (token) {
      token.traverse((o) => {
        if (o.isMesh && o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            prevMats.push({ m, t: m.transparent, o: m.opacity, e: m.emissive?.getHex?.(), ei: m.emissiveIntensity });
            m.transparent = true;
            m.opacity = 0.82;
            if (m.emissive) {
              m.emissive.setHex(0x331111);
              m.emissiveIntensity = 0.35;
            }
          }
        }
      });
    }

    // 镜头特写监管局（仅跟随模式）
    const camFx = this._allowCinematicCam();
    const camFrom = this.camera.position.clone();
    const tgtFrom = this.controls.target.clone();
    const camClose = jailPos.clone().add(new THREE.Vector3(2.8, 4.2, 5.5));
    const tgtClose = jailPos.clone().add(new THREE.Vector3(0, 0.6, 0));
    const prevFollow = this.followEnabled;
    const prevMode = this.cameraMode;
    if (camFx) {
      this.followEnabled = false;
      this._manualUntil = performance.now() + duration * 1000 + 500;
    }

    this.spawnWorldDanmaku?.(
      L(`⚖️ ${playerName} bị điều tra giám sát, đưa vào Cục Giám Sát!`, `⚖️ ${playerName} is under regulatory investigation and sent to Custody!`),
      'bad',
    );

    const start = performance.now();
    // 红头文件固定展示 noticeSec 秒后再收起
    const hideNoticeAt = noticeSec;
    let noticeHidden = false;
    return new Promise((resolve) => {
      const anim = {
        update: (now) => {
          const t = (now - start) / 1000;
          const k = Math.min(t / duration, 1);

          // 红头文件展示满 noticeSec 秒后收起
          if (!noticeHidden && t >= hideNoticeAt) {
            noticeHidden = true;
            this._hideJailNotice();
          }

          // 镜头：0~0.3 推进 → 保持 → 末段拉回（自由/观战不抢镜）
          if (camFx) {
            let camBlend;
            if (t < 0.3) camBlend = t / 0.3;
            else if (t < duration - 0.45) camBlend = 1;
            else camBlend = Math.max(0, 1 - (t - (duration - 0.45)) / 0.45);
            const ease = camBlend * camBlend * (3 - 2 * camBlend);
            this.camera.position.lerpVectors(camFrom, camClose, ease);
            this.controls.target.lerpVectors(tgtFrom, tgtClose, ease);
            this.controls.update();
          }

          // 警灯闪烁
          const flash = (Math.sin(t * 14) + 1) * 0.5;
          red.intensity = 4.5 * flash;
          blue.intensity = 4.5 * (1 - flash);
          ringMat.opacity = 0.25 + 0.4 * flash;
          ring.scale.setScalar(1 + 0.08 * Math.sin(t * 10));

          // 铁笼落下
          const ck = Math.min(1, t / 0.55);
          const ce = 1 - Math.pow(1 - ck, 3);
          cage.scale.setScalar(2.2 - 1.2 * ce);
          cage.rotation.y = t * 0.6;

          // 棋子轻颤
          if (token && t < duration - 0.4) {
            token.position.x = slot.x + Math.sin(t * 40) * 0.02;
            token.position.z = slot.z + Math.cos(t * 36) * 0.02;
            token.position.y = slot.y;
          }

          if (k >= 1) {
            this.animations.delete(anim);
            if (token) {
              token.position.copy(slot);
            }
            // 还原材质
            for (const s of prevMats) {
              s.m.transparent = s.t;
              s.m.opacity = s.o;
              if (s.m.emissive && s.e != null) {
                s.m.emissive.setHex(s.e);
                s.m.emissiveIntensity = s.ei ?? 0;
              }
            }
            if (camFx) {
              this.camera.position.copy(camFrom);
              this.controls.target.copy(tgtFrom);
              this.controls.update();
              this.followEnabled = prevFollow;
              this.cameraMode = prevMode;
            }
            this._hideJailNotice();
            // 淡出拆除铁笼
            const fadeStart = performance.now();
            const fade = {
              update: (n2) => {
                const fk = Math.min((n2 - fadeStart) / 500, 1);
                red.intensity *= 0.85;
                blue.intensity *= 0.85;
                ringMat.opacity *= 0.85;
                cage.scale.multiplyScalar(0.9);
                badge.style.opacity = String(1 - fk);
                if (fk >= 1) {
                  this.animations.delete(fade);
                  this.clearJailFx();
                  resolve();
                }
              },
            };
            this.animations.add(fade);
          }
        },
      };
      const slot = tokenSlot(JAIL_INDEX, playerId, this.playerCount);
      this.animations.add(anim);
    });
  }

  clearJailFx() {
    this._hideJailNotice?.();
    if (!this._jailFx) return;
    this._jailFx.traverse((o) => {
      if (o.element?.parentNode) o.element.remove();
    });
    this.scene.remove(this._jailFx);
    disposeGroup(this._jailFx);
    this._jailFx = null;
  }
}
