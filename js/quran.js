// Warsh text (KFGQPC data) as a flat list of words, plus the letter form the speech model writes.
export const Q = { names: [], ayat: [], words: [], suraStart: [], pageStart: [], juzPage: [], pages: 604 };

const MAP = { 'ا': 'ا', 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ؤ': 'و', 'ئ': 'ي', 'ى': 'ي', 'ے': 'ي', 'ة': 'ه' };
const LETTER = /[ء-غف-ي]/;

// -> [letters, optional flags]. Optional letters may be absent from what is heard without being a mistake.
export function letters(t) {
  let s = ''; const o = [];
  const add = (c, opt) => { s += c; o.push(opt ? 1 : 0); };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (c === 'ـ') continue;
    if (c === 'ٰ') add('ا', 1);
    else if (c === 'ۥ') add('و', 1);
    else if (c === 'ۦ') add('ي', 1);
    else if (c === 'ء' || c === 'ٔ' || c === 'ٕ') add('ء', 1);
    else if (MAP[c]) add(MAP[c], c === 'ا' && t[i + 1] === 'ْ');
    else if (LETTER.test(c)) add(c, 0);
  }
  return [s, o];
}

export async function loadQuran() {
  const d = await (await fetch(new URL('../data/quran.json', import.meta.url))).json();
  build(d); return Q;
}

function build(d) {
  Q.names = d.names;
  const bas = d.ayat.find(a => a[0] === 27 && a[1] === 30)[4].split(/\s+/).slice(-4); // the basmala, from the text itself
  Q.basmala = bas.join(' ');
  const push = (t, ay, pg, b) => { const [l, o] = letters(t); Q.words.push({ t, ay, pg, b, l, o: b ? o.map(() => 1) : o }); };
  d.ayat.forEach(([s, n, p, juz, text, split], i) => {
    if (n === 1) { Q.suraStart[s] = i; }
    const first = Q.words.length;
    if (n === 1 && s !== 9) bas.forEach(t => push(t, i, p, true));
    const w0 = Q.words.length, toks = []; let pre = '';
    for (const t of text.split(/\s+/)) { if (!t) continue; if (!letters(t)[0]) { if (toks.length) toks[toks.length - 1] += ' ' + t; else pre += t + ' '; } else { toks.push(pre + t); pre = ''; } }
    toks.forEach((t, k) => push(t, i, split && k >= split ? p + 1 : p, false));
    Q.ayat.push({ s, n, p, juz, first, w0, w1: Q.words.length - 1 });
    if (!Q.juzPage[juz]) Q.juzPage[juz] = p;
  });
  Q.words.forEach((w, i) => { if (Q.pageStart[w.pg] === undefined) Q.pageStart[w.pg] = i; });
  Q.pageStart[605] = Q.words.length;
}

export const ayahOf = w => Q.ayat[Q.words[w].ay];
export const ref = a => `${Q.names[a.s - 1]} ${ar(a.n)}`;
export const ar = n => String(n).replace(/\d/g, c => '٠١٢٣٤٥٦٧٨٩'[c]);
export const suraEnd = s => (Q.suraStart[s + 1] ?? Q.ayat.length) - 1;
export const pageWords = p => [Q.pageStart[p], Q.pageStart[p + 1] - 1];

// ---- finding a place from letters (voice search, text search) ----
const skel = s => s.replace(/[اء]/g, '');
let G, P, IDX;
function index() {
  if (IDX) return; let g = []; P = []; IDX = new Map();
  Q.words.forEach((w, i) => { if (!w.b) for (let k = 0; k < w.l.length; k++) if (!w.o[k] && w.l[k] !== 'ا' && w.l[k] !== 'ء') { g.push(w.l[k]); P.push(i); } });
  G = g.join('');
  for (let i = 0; i + 4 <= G.length; i++) { const k = G.substr(i, 4); const a = IDX.get(k); if (a) a.push(i); else IDX.set(k, [i]); }
}
function semiDist(q, s) { // best edit distance of q against any stretch of s -> [distance, start in s]
  let p = Array.from({ length: s.length + 1 }, () => 0), ps = p.map((_, j) => j);
  for (let i = 1; i <= q.length; i++) {
    const c = [i], cs = [0];
    for (let j = 1; j <= s.length; j++) {
      const a = p[j - 1] + (q[i - 1] === s[j - 1] ? 0 : 1), b = p[j] + 1, d = c[j - 1] + 1;
      if (a <= b && a <= d) { c[j] = a; cs[j] = ps[j - 1]; } else if (b <= d) { c[j] = b; cs[j] = ps[j]; } else { c[j] = d; cs[j] = cs[j - 1]; }
    }
    p = c; ps = cs;
  }
  let m = 0; for (let j = 1; j <= s.length; j++) if (p[j] < p[m]) m = j;
  return [p[m], ps[m]];
}
export function find(text, limit = 8, minScore = 0.7) {
  index(); const q = skel(letters(text)[0]); if (q.length < 3) return [];
  const starts = [];
  if (q.length < 8) { let i = -1; while ((i = G.indexOf(q, i + 1)) >= 0 && starts.length < 300) starts.push([i, 1]); }
  else {
    const votes = new Map();
    for (let i = 0; i + 4 <= q.length; i++) for (const p of IDX.get(q.substr(i, 4)) || []) { const b = Math.floor((p - i) / 8); votes.set(b, (votes.get(b) || 0) + 1); }
    const top = [...votes].map(([b, v]) => [b, v + (votes.get(b + 1) || 0)]).sort((a, b) => b[1] - a[1]).slice(0, 40);
    for (const [b] of top) { const s = Math.max(0, b * 8 - 8), [d, k] = semiDist(q, G.substr(s, q.length + 32)); starts.push([s + k, 1 - d / q.length]); }
  }
  const seen = new Set(), out = [];
  for (const [i, score] of starts.sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    if (score < minScore) continue; const w = P[Math.min(i, P.length - 1)], ay = Q.words[w].ay;
    if (seen.has(ay)) continue; seen.add(ay); out.push({ w, ay, score }); if (out.length >= limit) break;
  }
  return out;
}
export { semiDist };
