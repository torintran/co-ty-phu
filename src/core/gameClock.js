import { L, getLang } from '../i18n/index.js';

export const SPEED_PRESETS = [0, 0.5, 1, 2, 4, 8];
export const SESSION_HOURS_PER_REAL_SEC = 0.08;

const WEEKDAY_VI = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
const WEEKDAY_EN = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export class GameClock {
  constructor(opts = {}) {
    this.dayNumber = opts.dayNumber ?? 0;
    this.sessionHours = opts.sessionHours ?? 9.5;
    this.speed = opts.speed != null ? opts.speed : 1;
    this.yearStart = opts.yearStart || 2026;
    this._lastTick = performance.now();
    this._raf = 0;
    this._listeners = new Set();
    this._running = false;
  }

  get weekdayIndex() {
    return ((this.dayNumber % 7) + 7) % 7;
  }

  get weekdayName() {
    return getLang() === 'en' ? WEEKDAY_EN[this.weekdayIndex] : WEEKDAY_VI[this.weekdayIndex];
  }

  get isWeekend() {
    return this.weekdayIndex >= 5;
  }

  get isMarketOpen() {
    return !this.isWeekend;
  }

  get tPlus() {
    let tradingDays = 0;
    for (let d = 0; d <= this.dayNumber; d++) {
      if (d % 7 < 5) tradingDays++;
    }
    return Math.max(0, tradingDays - 1);
  }

  get dayIndex() {
    return this.dayNumber + 1;
  }

  get hourOfDay() {
    return ((this.sessionHours % 24) + 24) % 24;
  }

  get parts() {
    const totalDays = this.dayNumber;
    const h = this.hourOfDay;
    const hour = Math.floor(h);
    const minute = Math.floor((h - hour) * 60);
    const dayOfYear = totalDays % 360;
    const year = this.yearStart + Math.floor(totalDays / 360);
    const month = Math.floor(dayOfYear / 30) + 1;
    const day = (dayOfYear % 30) + 1;
    return {
      year,
      month,
      day,
      hour,
      minute,
      weekday: this.weekdayName,
      weekdayIndex: this.weekdayIndex,
      dayIndex: this.dayIndex,
      tPlus: this.tPlus,
      marketOpen: this.isMarketOpen,
      isWeekend: this.isWeekend,
    };
  }

  format() {
    const p = this.parts;
    const hh = String(p.hour).padStart(2, '0');
    const mm = String(p.minute).padStart(2, '0');
    const mkt = p.marketOpen ? L('Mở cửa', 'Open') : L('Nghỉ', 'Closed');
    const tLabel = `T+${p.tPlus}`;
    return {
      date: L(`${p.day}/${p.month}/${p.year} (${p.weekday})`, `${p.year}-${p.month}-${p.day} ${p.weekday}`),
      time: `${hh}:${mm}`,
      dayLabel: L(`Ngày ${p.dayIndex}`, `Day ${p.dayIndex}`),
      tPlus: tLabel,
      market: mkt,
      marketOpen: p.marketOpen,
      speedLabel: this.speed === 0 ? L('Tạm dừng', 'Paused') : `${this.speed}×`,
      full: `📅 ${tLabel} · ${p.weekday} · ${mkt} · ${p.day}/${p.month}/${p.year} ${hh}:${mm}`,
      short: `${tLabel} · ${p.weekday} · ${mkt} · ${hh}:${mm}`,
    };
  }

  onRoundComplete() {
    this.dayNumber += 1;
    this.sessionHours = this.isMarketOpen ? 9.5 : 10;
    this._emit();
    return {
      tPlus: this.tPlus,
      dayNumber: this.dayNumber,
      marketOpen: this.isMarketOpen,
      weekday: this.weekdayName,
    };
  }

  onTurnStart() {
    if (this.isMarketOpen) {
      this.sessionHours = Math.min(15, this.sessionHours + 0.45);
    }
    this._emit();
  }

  setSpeed(s) {
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return;
    this.tick();
    this.speed = n;
    this._emit();
  }

  cycleSpeed() {
    const i = SPEED_PRESETS.indexOf(this.speed);
    const next = SPEED_PRESETS[(i + 1) % SPEED_PRESETS.length];
    this.setSpeed(next);
    return this.speed;
  }

  tick(now = performance.now()) {
    const dt = Math.min(0.25, Math.max(0, (now - this._lastTick) / 1000));
    this._lastTick = now;
    if (this.speed > 0 && dt > 0 && this.isMarketOpen) {
      this.sessionHours = Math.min(15, this.sessionHours + dt * this.speed * SESSION_HOURS_PER_REAL_SEC);
      this._emit();
    }
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTick = performance.now();
    const loop = (now) => {
      if (!this._running) return;
      this.tick(now);
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() {
    this._running = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const snap = this.format();
    for (const fn of this._listeners) {
      try { fn(snap, this); } catch { /* */ }
    }
  }

  serialize() {
    return {
      dayNumber: this.dayNumber,
      sessionHours: this.sessionHours,
      speed: this.speed,
      yearStart: this.yearStart,
    };
  }

  static deserialize(data) {
    let dayNumber = data?.dayNumber;
    if (dayNumber == null && data?.tPlus != null) {
      dayNumber = data.tPlus;
    }
    return new GameClock({
      dayNumber: dayNumber ?? 0,
      sessionHours: data?.sessionHours,
      speed: data?.speed ?? 1,
      yearStart: data?.yearStart,
    });
  }
}
