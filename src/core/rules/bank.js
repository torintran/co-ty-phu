// GameState mixin: bank loans, deposits, pledges and interest.
import { normalizeCompany } from './shared.js';
import { BANK_BASE_CREDIT, SHARE_PLEDGE_LOAN, ttc } from '../../data/tiles.js';
import { L } from '../../i18n/index.js';

export class BankMixin {
  /** 信用额度 = 基础额度 + 净资产担保 */
  creditLimit(player) {
    let v = BANK_BASE_CREDIT;
    for (const i of this.playerProperties(player.id)) {
      if (this.isMortgaged(i)) continue; // 已抵押地产不再重复担保
      v += this.mortgageValue(i) + this.houses[i] * (this.tiles[i].houseCost || 0) * 0.4;
    }
    if (player.company) v += 100 * player.company.level;
    return Math.round(v);
  }

  canBorrow(player, amount) {
    return amount > 0 && player.debt + amount <= this.creditLimit(player);
  }

  borrow(player, amount) {
    if (!this.canBorrow(player, amount)) return false;
    player.debt += amount;
    player.money += amount;
    this.recordTransaction(player, amount, L('Vay ngân hàng', 'Bank loan'));
    return true;
  }

  repay(player, amount) {
    const real = Math.min(amount, player.debt, player.money);
    if (real <= 0) return 0;
    player.debt -= real;
    player.money -= real;
    this.recordTransaction(player, -real, L('Trả nợ ngân hàng', 'Loan repayment'));
    return real;
  }

  /** 银行诱导：质押公司股份换贷款 */
  canPledgeShares(player, n = 1) {
    if (!this.mode.enableCompany) return false;
    n = Math.max(1, n | 0);
    if (!player.company) return false;
    normalizeCompany(player.company, player.id);
    const free = (player.company.holders[player.id] || 0) - (player.company.pledged || 0);
    return free >= n;
  }

  pledgeSharesForLoan(player, n = 1) {
    n = Math.max(1, n | 0);
    if (!this.canPledgeShares(player, n)) return null;
    player.company.pledged += n;
    const loan = n * SHARE_PLEDGE_LOAN * Math.max(1, player.company.level);
    player.debt += loan;
    player.money += loan;
    return { n, loan };
  }

  unpledgeShares(player, n = 1) {
    n = Math.max(1, n | 0);
    if (!player.company) return null;
    normalizeCompany(player.company, player.id);
    n = Math.min(n, player.company.pledged || 0);
    if (n <= 0) return null;
    const cost = n * SHARE_PLEDGE_LOAN * Math.max(1, player.company.level);
    if (player.money < cost && player.debt < cost) return null;
    // 优先用现金赎回质押；不足则用还债语义：减少债务并支付
    const pay = Math.min(cost, player.money);
    player.money -= pay;
    if (pay < cost) {
      // 无法足额则拒绝
      player.money += pay;
      return null;
    }
    player.company.pledged -= n;
    // 同步减少等额债务（若有）
    const cut = Math.min(player.debt, cost);
    player.debt -= cut;
    return { n, cost };
  }

  /**
   * 监管智能体审查：高负债、高垄断热度、IPO 后空壳等触发罚款
   * @returns null | { fine, reason }
   */
  regulatorAudit(player, rng = this.rng) {
    if (player.bankrupt || rng() > 0.15) return null; // 15% 触发率
    // IRS cooldown: 被征税后 3 回合内不再查
    if (player._lastAuditTurn != null && this.turn - player._lastAuditTurn < 3) return null;
    player._lastAuditTurn = this.turn;
    let fine = 0;
    let reason = '';
    if (player.debt > ttc(800) && player.money < player.debt * 0.3) {
      fine = ttc(60) + Math.floor(rng() * ttc(80));
      reason = L('Đòn bẩy nợ cao gây cảnh báo tuân thủ', 'High leverage triggered compliance review');
    } else if (player.company?.ipo && this.effectiveCompanyShares(player, player.id) < 40) {
      fine = ttc(40) + Math.floor(rng() * ttc(50));
      reason = L('Quyền kiểm soát sau IPO bất thường, tiến hành thanh tra', 'Abnormal post-IPO control triggered deep audit');
    } else {
      let mono = 0;
      for (const k of this.stockGroups) if (this.hasMonopoly(player.id, k)) mono++;
      if (mono >= 2) {
        fine = ttc(50) + mono * ttc(20);
        reason = L('Độc quyền đa ngành nghi vấn cạnh tranh không lành mạnh', 'Multi-sector monopoly suspected of unfair competition');
      }
    }
    if (!fine) {
      // IRS 财富税：资产越高税越重
      const worth = this.netWorth(player);
      if (worth > ttc(500)) {
        fine = Math.floor(worth * (0.01 + rng() * 0.03));
        reason = L('Thanh tra tài sản: giá trị vượt ngưỡng, áp thuế lũy tiến', 'Wealth audit: net worth above threshold, progressive tax levied');
      } else if (rng() < 0.35) return { fine: 0, reason: L('Kiểm tra đạt chuẩn, kinh doanh tuân thủ quy định', 'Spot check passed — operations compliant') };
      return null;
    }
    return { fine, reason };
  }

  /** 银行智能体：是否建议质押贷款 */
  bankShouldPitchPledge(player) {
    if (!this.mode.enableCompany) return false;
    if (!player.company || player.bankrupt) return false;
    if (player.money >= ttc(400)) return false;
    if (!this.canPledgeShares(player, 5)) return false;
    return player.debt < ttc(600);
  }
}
