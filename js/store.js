// Everything the app remembers stays on this device.
const KEY = 'warsh.v1';
const blank = () => ({ page: 1, theme: 'auto', size: 1, reciter: 301, strict: 0.34, marks: [], days: {}, mistakes: [], mem: {}, goals: [], tests: [] });
export const S = Object.assign(blank(), read());
function read() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
export function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch { return false; } }

export const day = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const plus = (n, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + n); return day(d); };

export function log({ sec = 0, words = 0, bad = 0 }) {
  const d = S.days[day()] ??= { sec: 0, words: 0, bad: 0 }; d.sec += sec; d.words += words; d.bad += bad; save();
}
export function streak() { let n = 0, i = S.days[day()] ? 0 : -1; while (S.days[plus(i)]) { n++; i--; } return n; }

// Spaced review of memorized pages: a clean recitation pushes the next review further away.
export function memorize(p) { S.mem[p] ??= { every: 1, due: plus(1), last: day(), rate: 1 }; save(); }
export function forget(p) { delete S.mem[p]; save(); }
export function reviewed(p, rate) {
  const m = S.mem[p]; if (!m) return;
  m.every = rate >= 0.98 ? Math.min(60, Math.max(2, Math.round(m.every * 2.2))) : rate >= 0.93 ? Math.min(30, Math.max(1, Math.round(m.every * 1.3))) : 1;
  m.rate = rate; m.last = day(); m.due = plus(m.every); save();
}
export const duePages = () => Object.entries(S.mem).filter(([, m]) => m.due <= day()).sort((a, b) => a[1].due < b[1].due ? -1 : a[1].due > b[1].due ? 1 : a[1].rate - b[1].rate).map(([p]) => +p);

export function exportData() { return JSON.stringify({ app: 'warsh', at: day(), data: S }); }
export function importData(txt) { // keep only well-formed values
  const d = JSON.parse(txt); if (d?.app !== 'warsh' || typeof d.data !== 'object' || !d.data) throw new Error('format');
  const x = d.data, n = v => Number.isFinite(+v) ? +v : 0, date = v => /^\d{4}-\d\d-\d\d$/.test(v) ? v : day(), page = v => Math.min(604, Math.max(1, Math.round(n(v)))), arr = v => Array.isArray(v) ? v : [], obj = v => v && typeof v === 'object' ? Object.entries(v) : [];
  Object.assign(S, blank(), {
    page: page(x.page), size: Math.min(1.5, Math.max(0.7, n(x.size) || 1)), reciter: n(x.reciter) || 301, theme: ['auto', 'light', 'dark'].includes(x.theme) ? x.theme : 'auto', strict: n(x.strict) || 0.34,
    marks: arr(x.marks).map(n), days: Object.fromEntries(obj(x.days).filter(([k]) => /^\d{4}-\d\d-\d\d$/.test(k)).map(([k, v]) => [k, { sec: n(v.sec), words: n(v.words), bad: n(v.bad) }])),
    mistakes: arr(x.mistakes).map(m => ({ w: n(m.w), type: ['wrong', 'missed', 'extra', 'hint'].includes(m.type) ? m.type : 'wrong', heard: String(m.heard || '').slice(0, 80), at: date(m.at) })),
    mem: Object.fromEntries(obj(x.mem).map(([k, m]) => [page(k), { every: n(m.every) || 1, due: date(m.due), last: date(m.last), rate: n(m.rate) }])),
    goals: arr(x.goals).map(g => ({ id: n(g.id), kind: ['hifz', 'muraja', 'tilawa'].includes(g.kind) ? g.kind : 'tilawa', from: page(g.from), to: page(g.to), per: Math.max(0.5, n(g.per)), start: date(g.start), done: Object.fromEntries(obj(g.done).map(([k, v]) => [page(k), date(v)])) })),
    tests: arr(x.tests).map(t => ({ at: date(t.at), ok: n(t.ok), of: n(t.of) }))
  }); save();
}
