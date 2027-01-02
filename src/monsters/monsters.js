// Sea monsters: the tool, and what joins their simulation (sim.js) to pictures, water and sound. DESIGN3.md section S.
import { Monsters, KINDS } from './sim.js';
import { MonsterView } from './view.js';
import { MonsterFx } from './fx.js';
import { Voice } from './voice.js';
import { metres } from './beast.js';
const NAMES = { kraken: 'kraken', megalodon: 'giant shark', serpent: 'sea serpent', crab: 'giant crab', leviathan: 'leviathan', ghost: 'ghost ship' };
export const TOOLS = [{ id: 'monster', name: 'Sea monster', group: 'disasters', icon: '<path d="M12 3a5 5 0 0 0-5 5v4c0 3-1 5-4 5M17 8v4c0 3 1 5 4 5M12 3a5 5 0 0 1 5 5M10 13c0 4-1 7-4 8M14 13c0 4 1 7 4 8M9.5 8.5v.01M14.5 8.5v.01"/>', power: { label: 'Size and rage', min: 1, max: 10, def: 5, unit: '', show: (v, kind) => { const k = NAMES[kind] ? kind : 'kraken', [m, of] = metres(k, v); return `${+(+v).toFixed(1)} · ${m} m ${of}`; } }, hint: 'Click a ship and it is hunted; click the sea and the nearest ship is. Kraken, crab and sea serpent also come for a quay, a bridge, a beach or a street you click. The last steps of the slider are colossal: at 10 the kraken can lift a liner and the crab walks through the town. It goes when it is beaten, when its prey is dead, or when you send it away.',
  kinds: [['kraken', 'Kraken', 'Ten arms round the hull, then down'], ['megalodon', 'Giant shark', 'Circles, rams, tears pieces out, leaps'], ['serpent', 'Sea serpent', 'Strikes from above and winds itself round the ship'], ['crab', 'Giant crab', 'Climbs aboard and cuts her up'], ['leviathan', 'Leviathan', 'A light in the deep, then a mouth from below'], ['ghost', 'Ghost ship', 'The Palewake: cold shot and a crew of bones'], ['stop', 'Send away', 'Every monster lets go and dives']] }];
export { early } from './view.js';
export async function create(G) {
  const view = await new MonsterView(G.renderer).load(), fx = new MonsterFx(G), S = new Monsters(G, fx), voice = new Voice(), rigs = []; if (view.missing.length) console.warn('monsters: no model for ' + view.missing.join(', '));
  S.listeners.push((m, why) => { const n = NAMES[m.kind]; if (why === 'killed') G.hud?.toast?.(`The ${n} is dead`); else if (why === 'driven off' || /too many/.test(why)) G.hud?.toast?.(`The ${n} has had enough and flees`); else if (why === 'swallowed') G.hud?.toast?.(`The ${n} swallowed it whole`); else if (why !== 'called off') G.hud?.toast?.(`The ${n} sinks back into the deep`); });
  const press = c => { const h = c.hit, k = c.kind; if (k === 'stop') { S.stop(); return; } const p = h?.point || h?.pos; const V = h?.vessel || null, dry = !V && p && (S.floor(p[0], p[2]) > -1 || h.kind === 'building' || h.kind === 'prop2' || h.kind === 'vehicle'), m = S.spawn(k || 'kraken', { x: p?.[0], z: p?.[2], level: c.power ?? 5, target: V, shore: dry && /^(kraken|crab|serpent)$/.test(k || 'kraken') }); if (m) { const [n, of] = metres(m.kind, m.power); G.hud?.toast?.(`Something is coming up: a ${NAMES[m.kind]}, ${n} m ${of}`); } };
  return Object.assign(S, {
    metres,
    view, fx, voice, group: view.group, fxGroup: fx.group, tools: { monster: { press, hold() {}, release() {} } },
    update(dt, camera) { if (G.tools?.id === 'monster') view.soon(); rigs.length = 0; for (const m of S.list) { const pale = m.alive ? 0 : Math.min(.45, m.deadT * .02); for (const r of m.rigs) { r.pale = pale; rigs.push(r); } } for (const p of S.pieces) { p.view.pale = Math.min(.4, p.age * .02); rigs.push(p.view); } view.gore = G.settings?.gore !== 'off'; if (rigs.length || view.live.size) view.update(rigs, Math.min(1, Math.max(0, G.world.alpha ?? 1)), camera); fx.update(dt); },
    sound(A, dt) { voice.update(S, A, dt); },
    clear: () => { Monsters.prototype.clear.call(S); view.clear(); voice.clear(); },
  });
}
void KINDS;
