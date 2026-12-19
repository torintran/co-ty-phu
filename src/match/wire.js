// How engine calls travel over the network (online mode): players become { $p: id } and Maps become
// { $map: [...] }, so the browser can turn them back into its own mirror objects. DOM-free.

/** @param {object} g the game whose players are referenced */
export function encodeArgs(g, args) {
  const players = new Set(g?.players || []);
  const enc = (v, depth = 0) => {
    if (v == null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
    if (players.has(v)) return { $p: v.id };
    if (depth > 6) return null;
    if (v instanceof Map) return { $map: [...v.entries()].map(([k, x]) => [k, enc(x, depth + 1)]) };
    if (v instanceof Set) return [...v].map(x => enc(x, depth + 1));
    if (Array.isArray(v)) return v.map(x => enc(x, depth + 1));
    const out = {};
    for (const k of Object.keys(v)) {
      const x = enc(v[k], depth + 1);
      if (x !== undefined) out[k] = x;
    }
    return out;
  };
  return (args || []).map(a => enc(a));
}

export function decodeArgs(g, args) {
  const dec = (v) => {
    if (v == null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(dec);
    if ('$p' in v && Object.keys(v).length === 1) return g.players[v.$p] || { id: v.$p, name: '?' };
    if ('$map' in v && Object.keys(v).length === 1) return new Map(v.$map.map(([k, x]) => [k, dec(x)]));
    const out = {};
    for (const k of Object.keys(v)) out[k] = dec(v[k]);
    return out;
  };
  return (args || []).map(dec);
}
