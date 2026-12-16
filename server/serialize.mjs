// Snapshot of GameState sent to clients (state sync after each step).
const MAX_NET_LEDGER = 20;

function leanPlayer(p) {
  if (!p || !Array.isArray(p.ledger) || p.ledger.length <= MAX_NET_LEDGER) return p;
  return { ...p, ledger: p.ledger.slice(-MAX_NET_LEDGER) };
}

export function serializeState(g, meta = {}) {
  const m = typeof meta === 'number' ? { round: meta } : (meta || {});
  const snap = {
    mapId: g.mapId,
    modeId: g.modeId,
    mode: g.modeId,
    players: Array.isArray(g.players) ? g.players.map(leanPlayer) : [],
    owner: g.owner,
    houses: g.houses,
    mortgaged: [...g.mortgaged],
    industry: g.industry,
    marketHeat: g.marketHeat,
    newsMult: g.newsMult,
    newsBoard: g.newsBoard,
    blackMarket: g.blackMarket,
    turn: g.turn,
    turnOrder: Array.isArray(g.turnOrder) ? g.turnOrder : [],
    round: m.round ?? 0,
    activeSeat: m.activeSeat ?? null,
    turnPhase: m.turnPhase ?? null,
    turnTimer: m.turnTimer ?? null,
  };
  if (m.includeKline) {
    snap.kline = g.kline;
  }
  return snap;
}
