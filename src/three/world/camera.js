// World mixin: camera modes (follow, overview, walk/look) and controls.
import { L } from '../../i18n/index.js';
import { UP } from './layout.js';

export class CameraMixin {
  // ---------- 智能镜头 ----------
  setFollow(playerId) { this.activeToken = playerId ?? -1; }

  /**
   * 设置镜头模式
   * @param {'follow'|'free'|'orbit'} mode
   */
  setCameraMode(mode) {
    if (this._lookMode) this.setLookMode(false);
    const m = mode === 'orbit' || mode === 'free' ? mode : 'follow';
    this.cameraMode = m;
    this.followEnabled = m === 'follow';
    this._manualUntil = 0;
    if (m === 'orbit') {
      // 以当前距离为环绕半径
      const dist = this.camera.position.distanceTo(this.controls.target);
      this._orbitRadius = Math.min(52, Math.max(18, dist || 34));
      const p = this.camera.position;
      this._orbitAngle = Math.atan2(p.x, p.z);
      this.controls.target.set(0, 0.2, 0);
    }
    if (m === 'follow') this.refocus();
    return m;
  }

  /** 循环：跟随 → 自由 → 通天观战 → 跟随 */
  cycleCameraMode() {
    const order = ['follow', 'free', 'orbit'];
    const i = order.indexOf(this.cameraMode);
    return this.setCameraMode(order[(i + 1) % order.length]);
  }

  /** 立即恢复跟随并重新取景 */
  refocus() {
    if (this._lookMode) this.setLookMode(false);
    this.cameraMode = 'follow';
    this.followEnabled = true;
    this._manualUntil = 0;
  }

  /**
   * WASD + 双击鼠标方向控制
   * @param {HTMLCanvasElement} canvas
   */
  _bindWalkLookControls(canvas) {
    const isTyping = () => {
      const t = document.activeElement;
      if (!t) return false;
      const tag = (t.tagName || '').toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
    };

    const setKey = (code, down) => {
      if (code === 'KeyW' || code === 'ArrowUp') this._keys.w = down;
      else if (code === 'KeyS' || code === 'ArrowDown') this._keys.s = down;
      else if (code === 'KeyA' || code === 'ArrowLeft') this._keys.a = down;
      else if (code === 'KeyD' || code === 'ArrowRight') this._keys.d = down;
      else if (code === 'ShiftLeft' || code === 'ShiftRight') this._keys.shift = down;
    };

    addEventListener('keydown', (e) => {
      if (isTyping()) return;
      // 空格掷骰等全局热键不拦截；仅处理 WASD
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        setKey(e.code, true);
        if (e.code.startsWith('Arrow') || e.code === 'KeyW' || e.code === 'KeyA' || e.code === 'KeyS' || e.code === 'KeyD') {
          e.preventDefault();
        }
        // 移动时暂停自动跟随/环绕
        this._manualUntil = performance.now() + 6000;
        if (this.cameraMode === 'follow' || this.cameraMode === 'orbit') {
          // 临时保持模式，但不抢回镜头
        }
      }
      if (e.code === 'Escape' && this._lookMode) {
        this.setLookMode(false);
      }
    });
    addEventListener('keyup', (e) => {
      setKey(e.code, false);
    });
    addEventListener('blur', () => {
      this._keys = { w: false, a: false, s: false, d: false, shift: false };
    });

    // 双击画布：开关鼠标方向控制（Pointer Lock）
    canvas.addEventListener('dblclick', (e) => {
      // 忽略 UI 上的双击
      if (e.target !== canvas) return;
      e.preventDefault();
      this.setLookMode(!this._lookMode);
    });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === canvas;
      if (!locked && this._lookMode) {
        // 用户按 Esc 退出锁定
        this._lookMode = false;
        this.controls.enabled = true;
        this._syncOrbitFromCamera();
      }
    });

    document.addEventListener('mousemove', (e) => {
      if (!this._lookMode || document.pointerLockElement !== canvas) return;
      this._lookYaw -= e.movementX * this._lookSens;
      this._lookPitch -= e.movementY * this._lookSens;
      // 限制俯仰，避免翻转
      const maxP = 1.2; // ~69°
      const minP = -1.35;
      this._lookPitch = Math.max(minP, Math.min(maxP, this._lookPitch));
    });
  }

  /**
   * 进入/退出鼠标方向控制
   * @param {boolean} on
   */
  setLookMode(on) {
    const canvas = this.renderer?.domElement;
    if (!canvas) return;
    if (on) {
      // 从当前朝向初始化 yaw/pitch
      this.camera.getWorldDirection(this._fwd);
      this._lookYaw = Math.atan2(-this._fwd.x, -this._fwd.z);
      this._lookPitch = Math.asin(Math.max(-1, Math.min(1, this._fwd.y)));
      this._lookMode = true;
      this.controls.enabled = false;
      this._manualUntil = performance.now() + 999999;
      // 切到 free，避免跟随抢镜头
      this.cameraMode = 'free';
      this.followEnabled = false;
      try {
        canvas.requestPointerLock?.();
      } catch { /* */ }
      this._flashCamHint(L(
        '🖱️ Điều khiển góc nhìn: Di chuyển chuột xoay · WASD di chuyển · Esc thoát',
        '🖱️ Free-look: Move mouse to turn · WASD to move · Esc to exit',
      ));
    } else {
      this._lookMode = false;
      this.controls.enabled = true;
      this._manualUntil = performance.now() + 4000;
      this._syncOrbitFromCamera();
      if (document.pointerLockElement === canvas) {
        try { document.exitPointerLock?.(); } catch { /* */ }
      }
      this._flashCamHint(L(
        'Đã thoát góc nhìn tự do · Kéo chuột xoay / WASD di chuyển',
        'Exited free-look · Drag to orbit / WASD to pan',
      ));
    }
  }

  /** 轻量提示（不依赖 UI 模块） */
  _flashCamHint(msg) {
    let el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._camHintT);
    this._camHintT = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  /** 根据 yaw/pitch 更新相机朝向，并同步 Orbit target */
  _applyLookOrientation() {
    const cy = Math.cos(this._lookYaw);
    const sy = Math.sin(this._lookYaw);
    const cp = Math.cos(this._lookPitch);
    const sp = Math.sin(this._lookPitch);
    // 前向（Three 默认 -Z 为前）
    this._fwd.set(-sy * cp, sp, -cy * cp).normalize();
    const lookAt = this.camera.position.clone().addScaledVector(this._fwd, 12);
    this.camera.lookAt(lookAt);
    this.controls.target.copy(lookAt);
  }

  /** 退出 look 后让 OrbitControls 与当前相机一致 */
  _syncOrbitFromCamera() {
    this.camera.getWorldDirection(this._fwd);
    this.controls.target.copy(this.camera.position).addScaledVector(this._fwd, 12);
    this.controls.update();
  }

  /**
   * 每帧：WASD 平移（相对镜头水平朝向）
   * @param {number} dt
   */
  _updateWalk(dt) {
    const k = this._keys;
    if (!k || !(k.w || k.a || k.s || k.d)) {
      // look 模式仍要应用鼠标朝向
      if (this._lookMode) this._applyLookOrientation();
      return;
    }

    this._manualUntil = performance.now() + 6000;

    if (this._lookMode) {
      this._applyLookOrientation();
      this.camera.getWorldDirection(this._fwd);
    } else {
      this.camera.getWorldDirection(this._fwd);
    }

    // 水平前进（压平到 XZ）
    this._fwd.y = 0;
    if (this._fwd.lengthSq() < 1e-6) this._fwd.set(0, 0, -1);
    this._fwd.normalize();
    this._right.crossVectors(this._fwd, UP).normalize();

    this._move.set(0, 0, 0);
    if (k.w) this._move.add(this._fwd);
    if (k.s) this._move.sub(this._fwd);
    if (k.d) this._move.add(this._right);
    if (k.a) this._move.sub(this._right);
    if (this._move.lengthSq() < 1e-6) return;
    this._move.normalize();

    const speed = this._moveSpeed * (k.shift ? 2.2 : 1) * dt;
    this.camera.position.addScaledVector(this._move, speed);
    this.controls.target.addScaledVector(this._move, speed);

    // 高度限制，避免钻地/飞太高
    this.camera.position.y = Math.max(2.5, Math.min(55, this.camera.position.y));

    if (this._lookMode) this._applyLookOrientation();
  }
}
