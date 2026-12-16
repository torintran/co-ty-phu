// Snapshot of GameState sent to clients (state sync after each step).
export function serializeState(g, round = 0) {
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
    chanceDeck: g.chanceDeck,
    chestDeck: g.chestDeck,
    turn: g.turn,
    round,
  };
}
