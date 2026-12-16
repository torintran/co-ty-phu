// GameState mixin: founding companies, IPO, shares, dividends, HQ.
import { normalizeCompany } from './shared.js';
import { COMPANY_FOUND_COST, COMPANY_IPO_FLOAT, COMPANY_IPO_MIN_LEVEL, COMPANY_MAX_LEVEL, COMPANY_MAX_SELL_PCT, COMPANY_TOTAL_SHARES, companyBaseRevenue, companyUpgradeCost, ttc } from '../../data/tiles.js';
import { L } from '../../i18n/index.js';

export class CompanyMixin {
  // ---------- 公司（含股权 / IPO / 质押） ----------
  /** 创办/升级公司均需消耗 1 张公司卡 */
  canFoundCompany(player) {
    if (!this.mode.enableCompany) return false;
    return !player.company
      && player.money >= COMPANY_FOUND_COST
      && (player.items?.charter || 0) >= 1;
  }

  foundCompany(player, industry) {
    if (!this.canFoundCompany(player)) return false;
    player.money -= COMPANY_FOUND_COST;
    this.recordTransaction(player, -COMPANY_FOUND_COST, L(`Thành lập công ty ${this.groups[industry]?.name || industry}`, `Founded ${this.groups[industry]?.name || industry} company`));
    player.items.charter = (player.items.charter || 0) - 1;
    player.company = {
      industry,
      level: 1,
      ipo: false,
      totalShares: COMPANY_TOTAL_SHARES,
      freeFloat: 0,
      pledged: 0,
      holders: { [player.id]: COMPANY_TOTAL_SHARES },
    };
    return true;
  }

  canUpgradeCompany(player) {
    if (!this.mode.enableCompany) return false;
    return player.company
      && player.company.level < COMPANY_MAX_LEVEL
      && player.money >= companyUpgradeCost(player.company.level)
      && (player.items?.charter || 0) >= 1;
  }

  upgradeCompany(player) {
    if (!this.canUpgradeCompany(player)) return false;
    player.money -= companyUpgradeCost(player.company.level);
    this.recordTransaction(player, -companyUpgradeCost(player.company.level), L(`Nâng cấp công ty lên Lv${player.company.level + 1}`, `Upgraded company to Lv${player.company.level + 1}`));
    player.items.charter = (player.items.charter || 0) - 1;
    player.company.level++;
    return true;
  }

  companySharePrice(ownerPlayer) {
    const c = ownerPlayer?.company;
    if (!c) return 0;
    normalizeCompany(c, ownerPlayer.id);
    const base = this.companyValue(ownerPlayer) / COMPANY_TOTAL_SHARES;
    const news = this.newsMult?.[c.industry] ?? 1;
    return Math.max(1, Math.round(base * this.industryMult(c.industry) * news));
  }

  companyValue(player) {
    if (!player.company) return 0;
    // 与升级成本同量级：注册费 + 累计升级投入
    return COMPANY_FOUND_COST + ttc(250) * (player.company.level - 1);
  }

  /** 有效持股（质押股不参与分红） */
  effectiveCompanyShares(ownerPlayer, holderId) {
    const c = ownerPlayer?.company;
    if (!c) return 0;
    normalizeCompany(c, ownerPlayer.id);
    let n = c.holders[holderId] || 0;
    if (holderId === ownerPlayer.id) n = Math.max(0, n - (c.pledged || 0));
    return n;
  }

  /** 公司总利润池（分给全体有效持股） */
  companyProfitPool(ownerPlayer) {
    if (!ownerPlayer.company) return 0;
    return Math.round(
      companyBaseRevenue(ownerPlayer.company.level) * this.industryMult(ownerPlayer.company.industry)
    );
  }

  /** 创始人应得营收（按有效持股占比） */
  companyRevenue(player) {
    if (!this.mode.enableCompany || !player.company) return 0;
    normalizeCompany(player.company, player.id);
    const pool = this.companyProfitPool(player);
    const eff = this.effectiveCompanyShares(player, player.id);
    return Math.round(pool * eff / COMPANY_TOTAL_SHARES);
  }

  /** 投资人从该公司分到的股息 */
  companyInvestorDividend(investor, founder) {
    if (!this.mode.enableCompany || !founder.company || investor.id === founder.id) return 0;
    normalizeCompany(founder.company, founder.id);
    const pool = this.companyProfitPool(founder);
    const eff = this.effectiveCompanyShares(founder, investor.id);
    return Math.round(pool * eff / COMPANY_TOTAL_SHARES);
  }

  canIPO(player) {
    if (!this.mode.enableCompany) return false;
    if (!player.company || player.company.ipo) return false;
    if (player.company.level < COMPANY_IPO_MIN_LEVEL) return false;
    normalizeCompany(player.company, player.id);
    return (player.company.holders[player.id] || 0) - (player.company.pledged || 0) >= COMPANY_IPO_FLOAT;
  }

  /** IPO：抛出公众股，创始人套现 */
  doIPO(player) {
    if (!this.canIPO(player)) return null;
    const c = player.company;
    normalizeCompany(c, player.id);
    const price = this.companySharePrice(player);
    const n = COMPANY_IPO_FLOAT;
    c.holders[player.id] -= n;
    c.freeFloat += n;
    c.ipo = true;
    const raised = price * n;
    player.money += raised;
    return { n, price, raised };
  }

  /** 可卖出的创始人股份（未质押、且保留底线） */
  founderSellableShares(founder) {
    if (!founder.company) return 0;
    const c = founder.company;
    normalizeCompany(c, founder.id);
    const held = c.holders[founder.id] || 0;
    const free = held - (c.pledged || 0);
    const minKeep = Math.ceil(COMPANY_TOTAL_SHARES * (1 - COMPANY_MAX_SELL_PCT));
    return Math.max(0, Math.min(free, held - minKeep));
  }

  /**
   * 入股：从创始人处买入（公允价即时成交，无需对方点同意）
   * 或从 IPO 公众池买入
   */
  canInvestCompany(investor, founder, n = 1, fromFloat = false) {
    if (!this.mode.enableCompany) return false;
    n = Math.max(1, n | 0);
    if (!founder?.company || investor.bankrupt || founder.bankrupt) return false;
    if (investor.id === founder.id) return false;
    normalizeCompany(founder.company, founder.id);
    const price = this.companySharePrice(founder) * n;
    if (investor.money < price) return false;
    if (fromFloat) return founder.company.ipo && founder.company.freeFloat >= n;
    return this.founderSellableShares(founder) >= n;
  }

  investCompany(investor, founder, n = 1, fromFloat = false) {
    n = Math.max(1, n | 0);
    if (!this.canInvestCompany(investor, founder, n, fromFloat)) return null;
    const c = founder.company;
    normalizeCompany(c, founder.id);
    const unit = this.companySharePrice(founder);
    const cost = unit * n;
    investor.money -= cost;
    if (fromFloat) {
      c.freeFloat -= n;
    } else {
      c.holders[founder.id] -= n;
      founder.money += cost;
    }
    c.holders[investor.id] = (c.holders[investor.id] || 0) + n;
    return { n, unit, cost, fromFloat };
  }
}
