// AI end-of-turn actions on the server (build, mortgage, stock, company ops) for AI seats.
import { STAMINA_BANK, STAMINA_COMPANY, STAMINA_INVEST, STAMINA_STOCK } from './config.mjs';
import { formatMoney, ttc } from '../src/core/state.js';
import { L } from '../src/i18n/index.js';

// ---------- AI 回合末简单策略（建房/借贷/还贷/公司/拆迁卡） ----------
export function aiEndTurnOps(room, p) {
  const g = room.game;
  if (p.bankrupt) return;
  const tiles = g.tiles;
  const groups = g.groups;
  const useStamina = g.mode?.enableStamina !== false;
  const hasStamina = (cost) => !useStamina || (p.stamina || 0) >= cost;
  const spendStamina = (cost) => { if (useStamina) p.stamina = Math.max(0, (p.stamina || 0) - cost); };
  // 银行
  if (hasStamina(STAMINA_BANK) && p.money < ttc(160) && g.creditLimit(p) - p.debt >= ttc(300)) {
    spendStamina(STAMINA_BANK);
    g.borrow(p, ttc(300));
    room.log(L(`${p.name} vay ngân hàng ${formatMoney(ttc(300))}`, `${p.name} borrowed ${formatMoney(ttc(300))} from the bank`), 'card');
  }
  if (hasStamina(STAMINA_BANK) && p.debt > 0 && p.money > ttc(800)) {
    spendStamina(STAMINA_BANK);
    const r = g.repay(p, p.debt);
    if (r > 0) room.log(L(`${p.name} trả nợ ngân hàng ${formatMoney(r)}`, `${p.name} repaid ${formatMoney(r)} in loans`));
  }
  // 建楼
  const target = p.money > ttc(1400) ? 5 : p.money > ttc(800) ? 3 : 2;
  for (let k = 0; k < 20; k++) {
    const sets = g.buildableSets(p.id);
    if (!sets.length) break;
    const c = sets.flatMap(s => s.tiles)
      .filter(i => g.houses[i] < target)
      .sort((a, b) => g.houses[a] - g.houses[b] || tiles[a].houseCost - tiles[b].houseCost);
    if (!c.length || !g.canBuild(p, c[0]) || p.money - tiles[c[0]].houseCost < ttc(150)) break;
    g.buyHouse(p, c[0]);
    room.log(L(
      `${p.name} dùng Giấy phép Xây dựng, nâng cấp công trình tại ${tiles[c[0]].name}`,
      `${p.name} used a Build Permit to upgrade ${tiles[c[0]].name}`,
    ), 'good');
  }
  // 公司（需公司卡）
  if (g.mode?.enableCompany && hasStamina(STAMINA_COMPANY)) {
    if (g.canFoundCompany(p) && p.money > ttc(900)) {
      const keys = g.stockGroups;
      const fav = room.brain.personaOf(p).favIndustry?.find(k => keys.includes(k));
      const ind = fav || keys[Math.floor(g.rng() * keys.length)];
      if (g.foundCompany(p, ind)) {
        spendStamina(STAMINA_COMPANY);
        room.log(L(
          `${p.name} dùng Giấy phép Công ty, thành lập công ty ${groups[ind].icon}${groups[ind].name}!`,
          `${p.name} used a Company Charter to found a ${groups[ind].icon}${groups[ind].name} company!`,
        ), 'good');
      }
    } else if (g.canUpgradeCompany(p) && p.money > ttc(900) && g.rng() < 0.6) {
      if (g.upgradeCompany(p)) {
        spendStamina(STAMINA_COMPANY);
        room.log(L(
          `${p.name} dùng Giấy phép Công ty, nâng cấp công ty lên Lv${p.company.level}`,
          `${p.name} used a Company Charter to upgrade company to Lv${p.company.level}`,
        ), 'good');
      }
    }
  }
  // IPO / 入股
  if (g.mode?.enableCompany && hasStamina(STAMINA_COMPANY) && g.canIPO(p) && p.money < ttc(900) && g.rng() < 0.5) {
    const r = g.doIPO(p);
    if (r) {
      spendStamina(STAMINA_COMPANY);
      room.log(L(`${p.name} IPO công ty, huy động ${formatMoney(r.raised)}`, `${p.name} took their company public (IPO), raising ${formatMoney(r.raised)}`), 'good');
    }
  }
  if (g.mode?.enableCompany && hasStamina(STAMINA_INVEST) && p.money > ttc(500)) {
    for (const f of g.players) {
      if (f.id === p.id || f.bankrupt || !f.company) continue;
      if (g.canInvestCompany(p, f, 1, true) || g.canInvestCompany(p, f, 1, false)) {
        const r = g.investCompany(p, f, 1, g.canInvestCompany(p, f, 1, true));
        if (r) {
          spendStamina(STAMINA_INVEST);
          room.log(L(`${p.name} góp vốn 1 lô vào công ty của ${f.name} (${formatMoney(r.cost)})`, `${p.name} invested 1 share in ${f.name}'s company (${formatMoney(r.cost)})`), 'good'); break;
        }
      }
    }
  }
  // 股市
  if (g.mode?.enableStocks) {
    let stockOps = 0;
    if (p.money < ttc(200)) {
      const held = g.stockIndustries().filter(k => (p.stocks?.[k] || 0) > 0)
        .sort((a, b) => g.sellStockPrice(b) - g.sellStockPrice(a));
      for (const k of held) {
        if (stockOps >= 2 || p.money >= ttc(280)) break;
        if (!hasStamina(STAMINA_STOCK)) break;
        spendStamina(STAMINA_STOCK);
        const r = g.sellStock(p, k, 1);
        if (r) {
          room.log(L(`${p.name} bán 1 lô cổ phiếu ${groups[k].icon}${groups[k].name} (+${formatMoney(r.gain)})`, `${p.name} sold 1 ${groups[k].icon}${groups[k].name} stock (+${formatMoney(r.gain)})`), 'card');
          stockOps++;
        }
      }
    }
    if (p.money > ttc(600) && stockOps < 3) {
      const cands = g.stockIndustries()
        .filter(k => g.canBuyStock(p, k, 1))
        .sort((a, b) => ((g.industry[b] ?? 1) - (g.industry[a] ?? 1)));
      for (const k of cands) {
        if (stockOps >= 3 || p.money < ttc(450)) break;
        if (p.money - g.stockPrice(k) < ttc(250)) continue;
        if (!hasStamina(STAMINA_STOCK)) break;
        spendStamina(STAMINA_STOCK);
        const r = g.buyStock(p, k, 1);
        if (r) {
          room.log(L(`${p.name} mua 1 lô cổ phiếu ${groups[k].icon}${groups[k].name} (${formatMoney(r.cost)})`, `${p.name} bought 1 ${groups[k].icon}${groups[k].name} stock (${formatMoney(r.cost)})`), 'good');
          stockOps++;
        }
      }
    }
  }
  // 拆迁卡
  if ((p.items.demolish || 0) > 0 && g.rng() < 0.5) {
    let best = -1, bestRent = 0;
    for (const other of g.players) {
      if (other.id === p.id || other.bankrupt) continue;
      for (const i of g.playerProperties(other.id)) {
        if (g.houses[i] > 0) {
          const r = g.calcRent(i);
          if (r > bestRent) { bestRent = r; best = i; }
        }
      }
    }
    if (best >= 0 && bestRent > ttc(100)) {
      g.useItem(p, 'demolish');
      g.houses[best]--;
      const owner = g.players[g.owner[best]];
      room.log(L(
        `${p.name} dùng 💥Thẻ Phá dỡ, hạ 1 cấp công trình tại ${tiles[best].name} của ${owner.name}!`,
        `${p.name} played 💥Demolish on ${owner.name}'s ${tiles[best].name}!`,
      ), 'bad');
    }
  }
  room.update();
}
