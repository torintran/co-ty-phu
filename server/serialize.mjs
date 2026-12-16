// Snapshot of GameState sent to clients (state sync after each step).
export function serializeState(g, meta = {}) {
  const m = typeof meta === 'number' ? { round: meta } : (meta || {});
  return {
    mapId: g.mapId,
    modeId: g.modeId,
    mode: g.modeId,
    players: g.players,
    owner: g.owner,
    houses: g.houses,
    mortgaged: [...g.mortgaged],
    industry: g.industry,
    marketHeat: g.marketHeat,
    newsMult: g.newsMult,
    kline: g.kline,
    newsBoard: g.newsBoard,
    blackMarket: g.blackMarket,
    turn: g.turn,
    turnOrder: Array.isArray(g.turnOrder) ? g.turnOrder : [],
    round: m.round ?? 0,
    activeSeat: m.activeSeat ?? null,
    turnPhase: m.turnPhase ?? null,
    turnTimer: m.turnTimer ?? null,
  };
}
