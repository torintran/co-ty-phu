// GameState mixin: living costs (time cost of operations, housing, living rent).
import { LIVING_RENT_FREE_SEC, LIVING_RENT_MAX, calcLivingRentAmount, livingZoneFromDie } from '../../data/tiles.js';

export class LivingMixin {
  /**
   * 操作时长 → 生活房租（与 calcLivingRentAmount 同一公式，保留别名）
   * @param {number} seconds
   * @param {object|null} [zone]
   */
  calcOpTimeCost(seconds, zone = null) {
    if (!this.mode.enableLivingRent) return 0;
    return calcLivingRentAmount(seconds, zone);
  }

  /** 预估当前操作秒数下的房租（UI 实时提示用） */
  previewLivingRent(seconds, d1Hint = 4) {
    const zone = livingZoneFromDie(d1Hint);
    if (!this.mode.enableLivingRent) return { zone, rent: 0 };
    return { zone, rent: calcLivingRentAmount(seconds, zone) };
  }

  /** 拥有任意可交易地产（房产）→ 豁免生活房租 */
  hasHousing(player) {
    return this.playerProperties(player.id).some(i => this.tiles[i].type === 'property');
  }

  /**
   * 生活区房租：第一颗骰定区域倍率；金额 = f(操作秒数)，有上限；有房产则豁免
   * @param {object} player
   * @param {number} d1 第一颗骰（1~6）
   * @param {number} [opSeconds=0] 本段操作耗时（秒）
   * @returns {{ zone, rent, seconds, billableSec, waived, paid, bankrupt, capped }}
   */
  resolveLivingRent(player, d1, opSeconds = 0) {
    const zone = livingZoneFromDie(d1);
    player.homeZone = zone.id;
    const sec = Math.max(0, Number(opSeconds) || 0);
    if (!this.mode.enableLivingRent) {
      return {
        zone, rent: 0, seconds: sec, billableSec: 0,
        waived: true, paid: 0, bankrupt: false, capped: false,
      };
    }
    const rent = calcLivingRentAmount(sec, zone);
    const billableSec = Math.max(0, Math.ceil(Math.max(0, sec - LIVING_RENT_FREE_SEC) - 1e-9));
    const capped = rent >= LIVING_RENT_MAX && billableSec > 0;

    if (this.hasHousing(player)) {
      return {
        zone, rent, seconds: sec, billableSec,
        waived: true, paid: 0, bankrupt: false, capped,
      };
    }
    if (rent <= 0) {
      return {
        zone, rent: 0, seconds: sec, billableSec: 0,
        waived: false, paid: 0, bankrupt: false, capped: false,
      };
    }
    const r = this.forcePay(player, rent, null);
    return {
      zone, rent, seconds: sec, billableSec,
      waived: false, paid: r.paid, bankrupt: r.bankrupt, capped,
    };
  }
}
