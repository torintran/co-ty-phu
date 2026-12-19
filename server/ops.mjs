// In-turn player actions sent by a browser (`{ t: 'op', id, action }`). They run through the match adapter,
// i.e. the same checks and the same performAction() as the offline game (src/core/actions.js).
import { tr } from '../src/i18n/index.js';

export function handleOp(room, seat, msg) {
  const g = room.game;
  const p = g?.players?.[seat];
  const reply = (r) => room.sendSeat(seat, { t: 'opResult', id: msg.id ?? null, ok: !!r?.ok, error: r?.ok ? undefined : (r?.error || '') });
  if (!g || !p || p.bankrupt || !room.match) return reply({ ok: false, error: tr('match.notYourTurn') });
  // Older clients sent the action's fields at the top level.
  const action = (msg.action && typeof msg.action === 'object') ? msg.action : { ...msg, t: undefined };
  room._enqueueOp(seat, async () => {
    const r = await room.match.act(p, action);
    reply(r);
  });
}
