// GameState mixin: buying, building, mortgaging and rent of properties.
import { MAX_HOUSES, RAILROAD_RENTS, STAMINA_BUILD, ttc } from '../../data/tiles.js';
import { tr } from '../../i18n/index.js';
import { PROPERTY_TYPES } from './shared.js';

export class PropertyMixin {
  // ---------- 地产 ----------
  groupTiles(color) {
    const idx = [];
    this.tiles.forEach((t, i) => { if (t.type === 'property' && t.color === color) idx.push(i); });
    return idx;
  }

  hasMonopoly(playerId, color) {
    return this.groupTiles(color).every(i => this.owner[i] === playerId);
  }

  countOwned(playerId, type) {
    let n = 0;
    this.tiles.forEach((t, i) => { if (t.type === type && this.owner[i] === playerId) n++; });
    return n;
  }

  isMortgaged(i) { return this.mortgaged.has(i); }

  calcRent(tileIdx, diceSum = 7) {
    const t = this.tiles[tileIdx];
    const ownerId = this.owner[tileIdx];
    if (ownerId < 0 || this.isMortgaged(tileIdx)) return 0;
    if (t.type === 'railroad') {
      const n = this.countOwned(ownerId, 'railroad');
      return RAILROAD_RENTS[Math.max(0, n - 1)];
    }
    if (t.type === 'utility') {
      const n = this.countOwned(ownerId, 'utility');
      return diceSum * (n >= 2 ? ttc(10) : ttc(4));
    }
    if (t.type === 'property') {
      const h = this.houses[tileIdx];
      let r = h > 0 ? t.rents[h] : (this.hasMonopoly(ownerId, t.color) ? t.rents[0] * 2 : t.rents[0]);
      // 景气 ×（购产热度 + 业主本人持股）抬租
      return Math.max(1, Math.round(r * this.industryMult(t.color) * this.industryRentBoost(t.color, ownerId)));
    }
    return 0;
  }

  buyProperty(player, tileIdx, customPrice = null) {
    const t = this.tiles[tileIdx];
    const cost = customPrice != null ? Math.max(0, Math.round(customPrice)) : t.price;
    player.money -= cost;
    this.recordTransaction(player, -cost, tr('rules.property.bought', { tName: t.name }));
    this.owner[tileIdx] = player.id;
    if (t.type === 'property' && this.stockGroups.includes(t.color)) this.onPropertyAcquired(t.color);
  }

  /** 任何自有且未抵押地产可建楼；每次升级需消耗 1 张建设卡 + 建楼费（抢工卡免消耗） */
  canBuild(player, tileIdx) {
    const t = this.tiles[tileIdx];
    if (t.type !== 'property') return false;
    if (this.owner[tileIdx] !== player.id) return false;
    if (this.isMortgaged(tileIdx)) return false;
    if (this.houses[tileIdx] >= MAX_HOUSES) return false;
    if ((player.noBuildTurns || 0) > 0) return false;
    if (!player.rushBuild && (player.items?.permit || 0) < 1) return false;
    if (this.mode.enableStamina && (player.stamina || 0) < STAMINA_BUILD) return false;
    return player.money >= t.houseCost;
  }

  buyHouse(player, tileIdx) {
    if (!this.canBuild(player, tileIdx)) return false;
    const t = this.tiles[tileIdx];
    player.money -= t.houseCost;
    if (this.mode.enableStamina) {
      player.stamina = Math.max(0, (player.stamina || 0) - STAMINA_BUILD);
    }
    this.recordTransaction(player, -t.houseCost, tr('rules.property.builtOn', { tName: t.name }));
    if (player.rushBuild) {
      player.rushBuild = false;
    } else {
      player.items.permit = (player.items.permit || 0) - 1;
    }
    this.houses[tileIdx]++;
    return true;
  }

  canSellHouse(player, tileIdx) {
    return this.tiles[tileIdx].type === 'property'
      && this.owner[tileIdx] === player.id
      && this.houses[tileIdx] > 0;
  }

  sellHouse(player, tileIdx) {
    this.houses[tileIdx]--;
    const t = this.tiles[tileIdx];
    const val = Math.floor(t.houseCost / 2);
    player.money += val;
    this.recordTransaction(player, val, tr('rules.property.soldBuildingOn', { tName: t.name }));
  }

  playerProperties(playerId) {
    const out = [];
    this.tiles.forEach((t, i) => {
      if (PROPERTY_TYPES.includes(t.type) && this.owner[i] === playerId) out.push(i);
    });
    return out;
  }

  /** 玩家自有地产按行业分组（建设面板用） */
  buildableSets(playerId) {
    const map = new Map();
    for (const i of this.playerProperties(playerId)) {
      const t = this.tiles[i];
      if (t.type !== 'property') continue;
      if (!map.has(t.color)) map.set(t.color, []);
      map.get(t.color).push(i);
    }
    return [...map.entries()].map(([color, tiles]) => ({ color, tiles }));
  }

  // ---------- 银行：贷款 / 抵押 ----------
  mortgageValue(i) { return Math.floor(this.tiles[i].price / 2); }

  unmortgageCost(i) { return Math.ceil(this.tiles[i].price / 2 * 1.1); }

  canMortgage(player, i) {
    return PROPERTY_TYPES.includes(this.tiles[i].type)
      && this.owner[i] === player.id && !this.isMortgaged(i) && this.houses[i] === 0;
  }

  mortgage(player, i) {
    this.mortgaged.add(i);
    player.money += this.mortgageValue(i);
  }

  canUnmortgage(player, i) {
    return this.isMortgaged(i) && this.owner[i] === player.id && player.money >= this.unmortgageCost(i);
  }

  unmortgage(player, i) {
    player.money -= this.unmortgageCost(i);
    this.mortgaged.delete(i);
  }
}
