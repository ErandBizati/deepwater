// What the player set for good: volume, sound on or off, and the starting scene. Kept in this game's own browser profile on this PC, and sent nowhere.
// A cookie rather than localStorage: the exe opens on any free port, and only cookies are shared between ports.
const KEY = 'deepwater', LIMITS = { timeOfDay: [0, 24], wind: [0, 30], cloudCover: [0, 1], storm: [0, 1] }, num = (v, a, b) => typeof v === 'number' && Number.isFinite(v) ? Math.min(b, Math.max(a, v)) : undefined;
/** Picture effects with a plain on/off switch. */
export const LOOKS = ['bounce', 'mirrors', 'softshadows', 'beams', 'blur'];
/** Only known fields with sensible values pass. */
export function clean(p, kinds) {
  const o = {}, s = p?.start || {}; for (const k of LOOKS) if (['on', 'off'].includes(p?.[k])) o[k] = p[k]; if (num(p?.volume, 0, 1) !== undefined) o.volume = num(p.volume, 0, 1); if (typeof p?.muted === 'boolean') o.muted = p.muted; if (['off', 'reduced', 'full'].includes(p?.gore)) o.gore = p.gore;
  const st = {}; if (kinds.includes(s.kind)) st.kind = s.kind; for (const k in LIMITS) { const v = num(s[k], ...LIMITS[k]); if (v !== undefined) st[k] = +v.toFixed(2); } o.start = st; return o;
}
export function loadPrefs(kinds) { try { const m = document.cookie.split('; ').find(c => c.startsWith(KEY + '=')); return clean(m ? JSON.parse(decodeURIComponent(m.slice(KEY.length + 1))) : {}, kinds); } catch { return clean({}, kinds); } }
export function savePrefs(p) { try { document.cookie = `${KEY}=${encodeURIComponent(JSON.stringify(p))}; max-age=31536000; path=/; SameSite=Strict`; } catch { /* then it holds until the game is closed */ } }
