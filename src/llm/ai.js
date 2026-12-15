import { ttc, formatMoney } from '../data/currency.js';
// AI Persona Brain: DeepSeek-driven decisions/negotiation/chat with local heuristic fallback
import { TILES, INDUSTRIES, INDUSTRY_STATES } from '../data/tiles.js';
import { L, getLang } from '../i18n/index.js';

export const PERSONAS = [
  {
    id: 'shenyi',
    get name() { return L('Minh Trí', 'Alex'); },
    get style() {
      return L(
        'Giám đốc quản trị rủi ro sắc sảo, thận trọng, đặt dòng tiền lên hàng đầu, nói năng ngắn gọn chuyên nghiệp, ghét chi tiêu bốc đồng',
        'Sharp, conservative risk director who prioritizes cash flow, speaks concisely and professionally, and dislikes impulsive spending',
      );
    },
    buyReserve: 250,
    risk: 0.4,
  },
  {
    id: 'ahao',
    get name() { return L('Hùng Mạnh', 'Marcus'); },
    get style() {
      return L(
        'Nhà đầu tư táo bạo thích mạo hiểm, sẵn sàng dùng đòn bẩy, câu cửa miệng "liều ăn nhiều"',
        'Aggressive high-roller investor who loves leverage; catchphrase "no risk, no reward"',
      );
    },
    buyReserve: 60,
    risk: 0.9,
  },
  {
    id: 'linda',
    get name() { return L('Linh Đan', 'Linda'); },
    get style() {
      return L(
        'Nữ doanh nhân công nghệ, tin tưởng tuyệt đối vào AI và bán dẫn, hay chêm từ tiếng Anh, thích all-in ngành tiên phong',
        'Tech prodigy bullish on AI and semiconductors who loves going all-in on cutting-edge industries',
      );
    },
    buyReserve: 150,
    risk: 0.7,
    favIndustry: ['ai', 'semiconductor'],
  },
  {
    id: 'laozhou',
    get name() { return L('Ông Ba', 'Old Zhou'); },
    get style() {
      return L(
        'Lão làng khởi nghiệp từ thực nghiệp, tính toán kỹ lưỡng thích mặc cả, hay nói "người trẻ à, làm ăn phải có lý"',
        'Seasoned industrial veteran who bargains shrewdly and often says "kid, business is all about fairness"',
      );
    },
    buyReserve: 180,
    risk: 0.55,
  },
  {
    id: 'xiaomeng',
    get name() { return L('Tiểu Mi', 'Mia'); },
    get style() {
      return L(
        'Tân binh khởi nghiệp cực kỳ may mắn, nói chuyện dễ thương hay dùng biểu cảm, quyết định tùy hứng',
        'Lucky startup rookie who speaks playfully with cute expressions and makes spontaneous choices',
      );
    },
    buyReserve: 100,
    risk: 0.65,
  },
];

const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

// ---------- Local fallback banter ----------
const BANTER_VI = {
  buy: ['Mảnh đất này tôi nhắm lâu rồi!', 'Chốt đơn! Giữ tiền mặt cũng mất giá thôi.', 'Vị trí đẹp không chờ đợi ai.', 'Đầu tư một khoản nhỏ, đặt nền móng tương lai.'],
  skip: ['Đắt quá, bỏ qua.', 'Giá này định coi tôi là gà mờ à?', 'Dòng tiền quan trọng hơn, nhịn một nhịp.'],
  rent: ['Ái chà… nhát này đau ví thật.', 'Tiền thuê còn cao hơn lợi nhuận của tôi!', 'Lần sau tôi nhất định đi vòng qua chỗ bạn.'],
  jail: ['Tôi yêu cầu gặp luật sư của mình!', 'Hiểu lầm, tất cả chỉ là hiểu lầm thôi!', 'Trong này có bắt được sóng Wi-Fi không nhỉ…'],
  bankrupt: ['Không thể nào! Đế chế kinh doanh của tôi…', 'Hẹn gặp lại giang hồ, tôi sẽ trở lại!'],
  win: ['Đa tạ đã nhường, thương trường vốn khốc liệt mà.', 'Lần sau nhớ gọi tôi một tiếng Chủ tịch nhé.'],
  doubles: ['Đang vào cầu rồi, cản không nổi đâu!', 'Đôi nữa kìa! Hôm nay thần may mắn đứng về phía tôi.'],
  chatGeneric: ['Ván này tôi nhất định thắng.', 'Để tôi xem lại báo cáo tài chính đã.', 'Làm ăn mà, cứ có giá là bàn được.', 'Đố bạn lượt sau tôi sẽ mua ô nào?'],
};

const BANTER_EN = {
  buy: ['I have had my eye on this lot for a while!', 'Deal! Sitting on cash just loses value.', 'Prime locations wait for no one.', 'A smart stake for the future.'],
  skip: ['Too pricey, pass.', 'Do I look like an easy mark at that price?', 'Cash flow comes first — holding back.'],
  rent: ['Ouch… that one really stings.', 'That rent costs more than my profit!', 'Next time I am steering clear of your block.'],
  jail: ['I demand to see my lawyer!', 'It is all a misunderstanding!', 'Does this place even have Wi-Fi…'],
  bankrupt: ['Impossible! My business empire…', 'Until next time — I will be back!'],
  win: ['Good game — business is ruthless.', 'Remember to call me Chairman next time.'],
  doubles: ['On a hot streak, nobody can stop me!', 'Doubles! Luck is on my side today.'],
  chatGeneric: ['This match is mine to win.', 'Let me check the balance sheet first.', 'It is just business — everything is negotiable.', 'Guess which property I am buying next?'],
};

function getBanter(kind) {
  const dict = getLang() === 'en' ? BANTER_EN : BANTER_VI;
  return dict[kind] || dict.chatGeneric;
}

function langReplyRule() {
  return getLang() === 'en'
    ? 'You MUST reply in natural English.'
    : 'Bạn BẮT BUỘC phải trả lời bằng tiếng Việt tự nhiên.';
}

export class AIBrain {
  /**
   * @param {DeepSeekClient} client
   * @param {GameState} game
   */
  constructor(client, game) {
    this.client = client;
    this.g = game;
    this._banterBusy = false;
  }

  personaOf(player) {
    return PERSONAS.find(p => p.id === player.persona) || PERSONAS[player.id % PERSONAS.length];
  }

  _tiles() { return this.g.tiles || TILES; }
  _groups() { return this.g.groups || INDUSTRIES; }
  _mode() {
    return this.g.mode || { enableStocks: true, enableCompany: true };
  }

  // ---------- 上下文 ----------
  _playerCtx(p) {
    const groups = this._groups();
    const tiles = this._tiles();
    const stocks = {};
    const shorts = {};
    for (const k of Object.keys(groups)) {
      if (k === 'railroad' || k === 'utility') continue;
      const long = p.stocks?.[k] || 0;
      const sh = p.shorts?.[k] || 0;
      if (long) stocks[groups[k].name] = long;
      if (sh) shorts[groups[k].name] = sh;
    }
    return {
      name: p.name,
      cash: p.money,
      debt: p.debt,
      netWorth: this.g.netWorth?.(p) ?? p.money,
      position: tiles[p.position]?.name,
      properties: this.g.playerProperties(p.id).length,
      items: Object.fromEntries(Object.entries(p.items || {}).filter(([, n]) => n > 0)),
      company: p.company ? `${(groups[p.company.industry]?.name || p.company.industry)} Lv${p.company.level}${p.company.ipo ? ' IPO' : ''}` : L('Chưa có', 'None'),
      longStocks: stocks,
      shortStocks: shorts,
      industryCycles: Object.fromEntries(
        Object.entries(this.g.industry)
          .filter(([k]) => !['railroad', 'utility'].includes(k) && groups[k])
          .map(([k, v]) => [groups[k].name, INDUSTRY_STATES[v].name]),
      ),
    };
  }

  _tileCtx(i) {
    const groups = this._groups();
    const t = this._tiles()[i];
    const ctx = { name: t.name, type: t.type, price: t.price };
    if (t.type === 'property') {
      ctx.industry = groups[t.color]?.name || t.color;
      ctx.industryState = INDUSTRY_STATES[this.g.industry[t.color] ?? 1].name;
      ctx.baseRent = t.rents[0];
      ctx.landmarkRent = t.rents[5];
      ctx.currentRent = this.g.calcRent(i);
    }
    return ctx;
  }

  /**
   * Call DeepSeek for JSON decision; fall back on error.
   * Uses response_format=json_object + non-thinking mode for speed & stability.
   */
  async _json(system, user, fallback, maxTokens = 200) {
    if (!this.client?.enabled) return fallback;
    const sys = `${system}\n${langReplyRule()} Output ONLY a single valid JSON object with no markdown and no explanation.`;
    const text = await this.client.chat(
      [
        { role: 'system', content: sys },
        { role: 'user', content: typeof user === 'string' ? user : JSON.stringify(user, null, 0) },
      ],
      {
        maxTokens,
        temperature: 0.4,
        timeout: 22000,
        jsonMode: true,
        thinking: 'disabled', // 决策要快，不走思维链
      },
    );
    if (!text) return fallback;
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return fallback;
    try { return { ...fallback, ...JSON.parse(m[0]) }; } catch { return fallback; }
  }

  // ---------- 购地决策 ----------
  async decideBuy(player, tileIdx) {
    const t = this._tiles()[tileIdx];
    const persona = this.personaOf(player);
    const completes = t.type === 'property' &&
      this.g.groupTiles(t.color).every(i => i === tileIdx || this.g.owner[i] === player.id);
    const fav = persona.favIndustry?.includes(t.color);

    // 本地估值（兜底 & 校验）
    const reserve = completes ? 0 : persona.buyReserve - (fav ? 60 : 0);
    const localBuy = player.money - t.price >= reserve;

    if (!this.client.enabled) {
      return { buy: localBuy, say: pick(getBanter(localBuy ? 'buy' : 'skip')) };
    }
    const r = await this._json(
      `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}. Decide whether to buy this property. Output JSON only: {"buy":true|false,"say":"one short in-character line under 12 words"}`,
      { yourStatus: this._playerCtx(player), tile: this._tileCtx(tileIdx), cashAfterBuy: player.money - t.price, completesMonopoly: completes },
      { buy: localBuy, say: pick(getBanter(localBuy ? 'buy' : 'skip')) }
    );
    // Cash safety floor
    if (player.money - t.price < 30 && !completes) r.buy = false;
    const buy = r.buy === true || r.buy === 'true';
    return { buy, say: String(r.say || '').slice(0, 80) };
  }

  // ---------- 交易谈判 ----------
  /**
   * AI 作为卖方或被求购方评估报价
   * @returns {Promise<{decision:'accept'|'reject'|'counter', counterPrice:number, say:string}>}
   */
  async evaluateTrade(buyer, seller, tileIdx, price) {
    const t = this._tiles()[tileIdx];
    const persona = this.personaOf(seller);
    // 本地公允估值
    let fair = t.price;
    if (t.type === 'property') {
      const inMyMonopoly = this.g.hasMonopoly(seller.id, t.color);
      const breaksSet = this.g.groupTiles(t.color).filter(i => this.g.owner[i] === seller.id).length >= 2;
      if (inMyMonopoly) fair *= 2.4;
      else if (breaksSet) fair *= 1.6;
      fair *= INDUSTRY_STATES[this.g.industry[t.color]].mult > 1 ? 1.3 : 1;
      // 对方能完成垄断则抬价
      const completesForBuyer = this.g.groupTiles(t.color).every(i => i === tileIdx || this.g.owner[i] === buyer.id);
      if (completesForBuyer) fair *= 1.5;
    }
    fair = Math.round(fair);
    const local = price >= fair
      ? { decision: 'accept', counterPrice: price, say: L('Chốt giao dịch!', 'Deal!') }
      : price >= fair * 0.65
        ? { decision: 'counter', counterPrice: Math.round(fair * 1.05), say: L(`Từng này tiền sao? Phải ${formatMoney(Math.round(fair * 1.05))} mới đủ.`, `That little? ${formatMoney(Math.round(fair * 1.05))} or no deal.`) }
        : { decision: 'reject', counterPrice: 0, say: L('Trả giá như đùa vậy?', 'Are you kidding with that offer?') };

    if (!this.client.enabled) return { ...local, fair };
    const r = await this._json(
      `You are playing "${seller.name}" in a Monopoly business war game. Persona: ${persona.style}. Someone wants to buy your property; evaluate their offer. Output JSON only: {"decision":"accept"|"reject"|"counter","counterPrice":number(0 if accept/reject),"say":"one short in-character line under 15 words"}`,
      { yourStatus: this._playerCtx(seller), buyer: buyer.name, property: this._tileCtx(tileIdx), fairEstimate: fair, offerPrice: price },
      local, 140
    );
    if (!['accept', 'reject', 'counter'].includes(r.decision)) r.decision = local.decision;
    r.counterPrice = Math.max(0, Math.round(Number(r.counterPrice) || 0));
    if (r.decision === 'counter' && r.counterPrice <= price) r.decision = 'accept';
    r.say = String(r.say || '').slice(0, 90);
    r.fair = fair;
    return r;
  }

  /** AI as buyer evaluating seller's asking price */
  async evaluatePurchase(buyer, seller, tileIdx, price) {
    const t = this._tiles()[tileIdx];
    let value = t.price * 0.95;
    if (t.type === 'property') {
      const completes = this.g.groupTiles(t.color).every(i => i === tileIdx || this.g.owner[i] === buyer.id);
      if (completes) value *= 1.9;
    }
    value = Math.round(value);
    const local = price <= value
      ? { decision: 'accept', counterPrice: price, say: L('Giá hợp lý đấy, mua luôn!', 'Fair price — I will take it!') }
      : price <= value * 1.35
        ? { decision: 'counter', counterPrice: Math.max(1, Math.round(value)), say: L('Bớt chút đi, làm quen giao lưu nào.', 'Lower it a bit and we have a deal.') }
        : { decision: 'reject', counterPrice: 0, say: L('Hét giá trên trời à!', 'That asking price is outrageous.') };
    if (!this.client.enabled) return { ...local, fair: value };
    const persona = this.personaOf(buyer);
    const r = await this._json(
      `You are playing "${buyer.name}" in a Monopoly business war game. Persona: ${persona.style}. Someone is offering to sell you a property; evaluate it. Output JSON only: {"decision":"accept"|"reject"|"counter","counterPrice":number,"say":"one short in-character line under 15 words"}`,
      { yourStatus: this._playerCtx(buyer), seller: seller.name, property: this._tileCtx(tileIdx), fairEstimate: value, askPrice: price },
      local, 140
    );
    if (!['accept', 'reject', 'counter'].includes(r.decision)) r.decision = local.decision;
    r.counterPrice = Math.max(0, Math.round(Number(r.counterPrice) || 0));
    if (r.decision === 'counter' && (r.counterPrice >= price || r.counterPrice <= 0)) r.decision = 'reject';
    r.say = String(r.say || '').slice(0, 90);
    r.fair = value;
    return r;
  }

  // ---------- Banter / Chat ----------
  async banter(player, kind) {
    if (!this.client.enabled) return pick(getBanter(kind));
    if (this._banterBusy) return pick(getBanter(kind));
    this._banterBusy = true;
    try {
      const persona = this.personaOf(player);
      const events = {
        buy: 'just bought a property',
        skip: 'just passed on buying a property',
        rent: 'just paid a hefty rent',
        jail: 'just got detained by the Market Regulator',
        bankrupt: 'just went bankrupt',
        win: 'is about to win the entire game',
        doubles: 'just rolled doubles',
      };
      const text = await this.client.chat([
        { role: 'system', content: `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}. Say one short in-character comment (under 15 words, witty or playful) reacting to the event. ${langReplyRule()} Output ONLY the line itself.` },
        { role: 'user', content: `Event: ${events[kind] || 'it is your turn'}. Your cash: ${formatMoney(player.money)}, debt: ${formatMoney(player.debt)}.` },
      ], { maxTokens: 70, temperature: 0.95, thinking: 'disabled' });
      this._banterBusy = false;
      return (text || pick(getBanter(kind))).replace(/["\n]/g, '').slice(0, 90);
    } catch {
      this._banterBusy = false;
      return pick(getBanter(kind));
    }
  }

  /** Free-form chat reply */
  async chatReply(player, fromName, message) {
    if (!this.client.enabled) return pick(getBanter('chatGeneric'));
    const persona = this.personaOf(player);
    const text = await this.client.chat([
      { role: 'system', content: `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}. Player "${fromName}" spoke to you in game chat. Reply in 1-2 short sentences (under 25 words, in-character, can talk business or banter). ${langReplyRule()} Output ONLY your reply.` },
      { role: 'user', content: `Your status: cash ${formatMoney(player.money)}, debt ${formatMoney(player.debt)}, properties ${this.g.playerProperties(player.id).length}. ${fromName} says: ${message}` },
    ], { maxTokens: 90, temperature: 0.9, thinking: 'disabled' });
    return (text || pick(getBanter('chatGeneric'))).replace(/\n/g, ' ').slice(0, 120);
  }

  /** Roll phase: remote / boost / normal */
  async decideRoll(player, landingScores = {}) {
    const local = { type: 'roll', boost: false, total: 0 };
    const hasRemote = (player.items?.remote || 0) > 0;
    const hasBoost = (player.items?.boost || 0) > 0;
    if (hasRemote) {
      let best = 0, bestS = -1e9;
      for (let k = 1; k <= 6; k++) {
        const s = landingScores[k] ?? 0;
        if (s > bestS) { bestS = s; best = k; }
      }
      if (bestS > 1.5) Object.assign(local, { type: 'remote', total: best });
    }
    if (local.type === 'roll' && hasBoost && this.g.rng() < 0.3) local.boost = true;

    if (!this.client.enabled) return local;
    const persona = this.personaOf(player);
    const r = await this._json(
      `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}. Decide how to roll. Output JSON only: {"type":"roll"|"remote","total":1-6(only if remote),"boost":true|false(only if roll and hasBoost)}`,
      {
        yourStatus: this._playerCtx(player),
        hasLoadedDice: hasRemote,
        hasTurboBoost: hasBoost,
        landingScores,
      },
      local,
      100,
    );
    if (r.type === 'remote' && hasRemote) {
      const t = Math.max(1, Math.min(6, Number(r.total) || local.total || 4));
      return { type: 'remote', total: t, boost: false };
    }
    return {
      type: 'roll',
      boost: !!(hasBoost && (r.boost === true || r.boost === 'true')),
      total: 0,
    };
  }

  /** Escape from Regulatory Custody */
  async decideJail(player, { canPay, hasCard }) {
    let local = 'roll';
    if (hasCard) local = 'card';
    else if (canPay && player.money >= 300) local = 'pay';
    if (!this.client.enabled) return local;
    const persona = this.personaOf(player);
    const r = await this._json(
      `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}. Choose how to leave Regulatory Custody. Output JSON only: {"choice":"card"|"pay"|"roll"}`,
      {
        yourStatus: this._playerCtx(player),
        hasBailCard: hasCard,
        canPayFine: canPay,
        attempt: player.jailTurns + 1,
      },
      { choice: local },
      80,
    );
    const c = r.choice;
    if (c === 'card' && hasCard) return 'card';
    if (c === 'pay' && canPay) return 'pay';
    return 'roll';
  }

  /** Whether to use Rent Shield */
  async decideItemUse(player, item, ctx) {
    const local = (ctx?.rent || 0) >= 80;
    if (!this.client.enabled) return local;
    const persona = this.personaOf(player);
    const r = await this._json(
      `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}. Decide whether to use a Rent Shield card. Output JSON only: {"use":true|false}`,
      {
        yourStatus: this._playerCtx(player),
        rentDue: ctx?.rent,
        rentShieldCardsLeft: player.items?.rentFree || 0,
      },
      { use: local },
      60,
    );
    return r.use === true || r.use === 'true';
  }

  /**
   * End-of-turn management plan (DeepSeek)
   * @returns {Promise<{actions: object[], say: string}>}
   */
  async planTurnEnd(player) {
    const g = this.g;
    const localActions = this._localTurnEndPlan(player);
    if (!this.client.enabled) return { actions: localActions, say: '' };

    const persona = this.personaOf(player);
    const tiles = this._tiles();
    const groups = this._groups();
    const mode = this._mode();
    const buildable = [];
    for (const set of g.buildableSets(player.id)) {
      for (const i of set.tiles) {
        if (g.canBuild(player, i)) {
          buildable.push({ tileIdx: i, name: tiles[i].name, cost: tiles[i].houseCost, lv: g.houses[i] });
        }
      }
    }
    const stockOps = [];
    if (mode.enableStocks) {
      for (const k of g.stockIndustries()) {
        const long = player.stocks?.[k] || 0;
        const sh = player.shorts?.[k] || 0;
        stockOps.push({
          ind: k,
          name: groups[k]?.name || k,
          price: g.stockPrice(k),
          long,
          short: sh,
          canBuy: g.canBuyStock(player, k, 1),
          canSell: long > 0,
          canOpenShort: (g.maxOpenShort?.(player, k) || 0) > 0,
          canCover: (g.maxCoverShort?.(player, k) || 0) > 0,
        });
      }
    }
    const opponents = g.players.filter((o) => o.id !== player.id && !o.bankrupt).map((o) => ({
      id: o.id, name: o.name, money: o.money, net: g.netWorth(o),
    }));
    const cards = Object.entries(player.items || {}).filter(([, n]) => n > 0).map(([k, n]) => ({ item: k, n }));

    const r = await this._json(
      `You are playing "${player.name}" in a Monopoly business war game. Persona: ${persona.style}.
Plan up to 6 end-of-turn business actions in order. Allowed ops:
borrow(amount), repay(amount), build(tileIdx), foundCompany(ind), upgradeCompany, ipo,
buyStock(ind,n), sellStock(ind,n), openShort(ind,n), coverShort(ind,n),
invest(founderId,n,fromFloat), paidDraw,
playCard(item, optional targetId/tileIdx/myTile/theirTile/mode/ind),
none.
openShort sells short; coverShort buys back to close. Cannot hold both long and short in the same industry.
Output JSON only: {"actions":[...],"say":"one short line under 12 words"}`,
      {
        yourStatus: this._playerCtx(player),
        buildable: buildable.slice(0, 12),
        stocks: stockOps,
        opponents,
        cards,
        canFoundCompany: g.canFoundCompany(player),
        canUpgradeCompany: g.canUpgradeCompany(player),
        canIPO: g.canIPO(player),
        creditRemaining: Math.max(0, (g.creditLimit?.(player) || 0) - player.debt),
        canPaidDraw: g.canPaidDraw?.(player),
      },
      { actions: localActions, say: '' },
      480,
    );

    let actions = Array.isArray(r.actions) ? r.actions : localActions;
    actions = actions.filter((a) => a && a.op && a.op !== 'none').slice(0, 6);
    if (!actions.length) actions = localActions;
    return { actions, say: String(r.say || '').slice(0, 80) };
  }

  /** 本地启发式回合末计划（类人行为：会负债、不秒还、偶尔冲动） */
  _localTurnEndPlan(player) {
    const g = this.g;
    const rng = g.rng;
    const tiles = this._tiles();
    const groups = this._groups();
    const mode = this._mode();
    const actions = [];

    // 积极举债：现金不够就借
    if (player.money < ttc(400) && (g.creditLimit?.(player) || 0) - player.debt >= ttc(200)) {
      const amt = rng() < 0.5 ? ttc(200) : ttc(500);
      actions.push({ op: 'borrow', amount: amt });
    }
    // 只在大赚或欠太多时还钱（人类不秒还）
    if (player.debt > 0) {
      if (player.money > ttc(3000) || player.debt > ttc(2000)) {
        actions.push({ op: 'repay', amount: player.debt });
      } else if (player.money > ttc(1500) && rng() < 0.3) {
        actions.push({ op: 'repay', amount: Math.min(player.debt, ttc(500)) });
      }
    }
    // 建楼
    for (const set of g.buildableSets(player.id)) {
      const t = set.tiles.filter((i) => g.canBuild(player, i)).sort((a, b) => g.houses[a] - g.houses[b])[0];
      if (t != null && player.money - tiles[t].houseCost >= ttc(200)) {
        actions.push({ op: 'build', tileIdx: t });
        break;
      }
    }
    // 创办/升级公司（不秒创，留钱）
    if (mode.enableCompany) {
      if (g.canFoundCompany(player) && player.money > ttc(800) && rng() < 0.6) {
        const keys = Object.keys(groups).filter((k) => k !== 'railroad' && k !== 'utility');
        const fav = this.personaOf(player).favIndustry?.find((k) => keys.includes(k));
        actions.push({ op: 'foundCompany', ind: fav || keys[0] });
      } else if (g.canUpgradeCompany(player) && player.money > ttc(800) && rng() < 0.5) {
        actions.push({ op: 'upgradeCompany' });
      }
    }
    // 买股票（不那么积极）
    if (mode.enableStocks) {
      if (player.money > ttc(500) && rng() < 0.5) {
        const k = g.stockIndustries().find((ind) => g.canBuyStock(player, ind, 1));
        if (k) actions.push({ op: 'buyStock', ind: k, n: 1 });
      }
      // 缺钱卖股或做空
      if (player.money < ttc(200)) {
        const k = g.stockIndustries().find((ind) => (player.stocks?.[ind] || 0) > 0);
        if (k) actions.push({ op: 'sellStock', ind: k, n: 1 });
        else {
          const sk = g.stockIndustries().find((ind) => (g.maxOpenShort?.(player, ind) || 0) > 0);
          if (sk && rng() < 0.3) actions.push({ op: 'openShort', ind: sk, n: 1 });
        }
      }
      // 空头盈利平仓：现价明显低于“应回补”时
      for (const k of g.stockIndustries()) {
        if ((player.shorts?.[k] || 0) > 0 && (g.maxCoverShort?.(player, k) || 0) > 0 && g.rng() < 0.4) {
          actions.push({ op: 'coverShort', ind: k, n: 1 });
          break;
        }
      }
    }
    // 启发式出牌
    const items = player.items || {};
    const ops = g.players.filter(o => o.id !== player.id && !o.bankrupt);
    if (items.subsidy > 0 && rng() < 0.9) actions.push({ op: 'playCard', item: 'subsidy' });
    if (items.debtCut > 0 && player.debt > ttc(100) && rng() < 0.8) actions.push({ op: 'playCard', item: 'debtCut' });
    if (items.bail > 0 && player.inJail && rng() < 0.95) actions.push({ op: 'playCard', item: 'bail' });
    if (items.hedge > 0 && rng() < 0.6) actions.push({ op: 'playCard', item: 'hedge' });
    if (items.rush > 0 && rng() < 0.7) actions.push({ op: 'playCard', item: 'rush' });
    if (items.doubleGo > 0 && rng() < 0.7) actions.push({ op: 'playCard', item: 'doubleGo' });
    if (items.rob > 0 && ops.length && rng() < 0.5) {
      const richest = ops.sort((a, b) => b.money - a.money)[0];
      if (richest) actions.push({ op: 'playCard', item: 'rob', targetId: richest.id });
    }
    if (items.hibernate > 0 && ops.length && rng() < 0.4) {
      const lead = ops.sort((a, b) => g.netWorth(b) - g.netWorth(a))[0];
      if (lead) actions.push({ op: 'playCard', item: 'hibernate', targetId: lead.id });
    }
    if (items.demolish > 0 && rng() < 0.5) {
      let best = -1, bestRent = 0;
      for (const o of ops) {
        for (const i of g.playerProperties(o.id)) {
          if (g.houses[i] > 0 && g.calcRent(i) > bestRent) { bestRent = g.calcRent(i); best = i; }
        }
      }
      if (best >= 0) actions.push({ op: 'playCard', item: 'demolish', tileIdx: best });
    }
    if (items.freeze > 0 && ops.length && rng() < 0.35) {
      const lead = ops.sort((a, b) => g.netWorth(b) - g.netWorth(a))[0];
      if (lead) actions.push({ op: 'playCard', item: 'freeze', targetId: lead.id });
    }
    if (items.equalizeDebt > 0 && player.debt > ttc(300) && rng() < 0.4) actions.push({ op: 'playCard', item: 'equalizeDebt' });
    if (items.equalize > 0 && player.money < g.alivePlayers().reduce((s, p) => s + p.money, 0) / g.alivePlayers().length && rng() < 0.3) actions.push({ op: 'playCard', item: 'equalize' });
    return actions.slice(0, 5);
  }
}
