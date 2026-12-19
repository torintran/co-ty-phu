// Snapshot of the GameState sent to clients after each step (GameState.netSnapshot + turn metadata).
export function serializeState(g, meta = {}) {
  const m = typeof meta === 'number' ? { round: meta } : (meta || {});
  const snap = g.netSnapshot({ includeKline: !!m.includeKline });
  snap.mode = g.modeId;
  snap.round = m.round ?? 0;
  snap.activeSeat = m.activeSeat ?? null;
  snap.turnPhase = m.turnPhase ?? null;
  snap.turnTimer = m.turnTimer ?? null;
  return snap;
}
