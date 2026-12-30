// Follows a recitation through the text and judges each word. Pure logic: no audio, no DOM.
import { semiDist } from './quran.js';

const HAMZA = new Set(['ء', 'ا']), WEAK = new Set(['ء', 'ا', 'و', 'ي']);
const INF = 1e9, M = 0, D = 1, I = 2;
const NEAR = ['سص', 'تط', 'ضظ', 'ذز', 'ذظ', 'هح', 'قك', 'دض', 'دت', 'سز', 'ثس', 'عا', 'غخ'];
const near = (a, b) => NEAR.some(p => p.includes(a) && p.includes(b));
const subCost = (a, b) => a === b ? 0 : WEAK.has(a) && WEAK.has(b) ? 0.4 : near(a, b) ? 0.7 : 1;
const ISTI = 'اعوذباللهمنالشيطنالرجيم';

export class Tracker {
  constructor(words, start, end, opts = {}) {
    this.words = words; this.start = start; this.end = end; this.pos = start;
    this.back = opts.back ?? 24; this.tol = opts.tol ?? 0.34;
  }

  stripOpening(h) { // the isti'adha is not part of the text
    if (this.pos !== this.start || h.length < 3) return h;
    const n = Math.min(h.length, ISTI.length + 2), [d] = semiDist(h.slice(0, Math.min(n, ISTI.length)), ISTI);
    if (h.length <= ISTI.length && /^.?عوذ/.test(h)) return '';
    if (/^.?عوذ/.test(h) && d <= 6) { const m = h.match(/^.*?رج[ي]?م/); return m && m[0].length < 30 ? h.slice(m[0].length) : h.slice(ISTI.length); }
    return h;
  }

  align(h) {
    const W = this.words, w0 = Math.max(this.start, this.pos - this.back), n = h.length;
    const R = [], O = [], Wi = [], S = []; let past = 0;
    for (let w = w0; w <= this.end && past < n * 1.6 + 90; w++) {
      const l = W[w].l; for (let k = 0; k < l.length; k++) { R.push(l[k]); O.push(W[w].o[k]); Wi.push(w); S.push(k === 0); }
      if (w >= this.pos) past += l.length;
    }
    const m = R.length; if (!m) return null;
    const c = [0, 1, 2].map(() => new Float32Array((n + 1) * (m + 1)).fill(INF)), b = [0, 1, 2].map(() => new Uint8Array((n + 1) * (m + 1)));
    const at = (i, j) => i * (m + 1) + j; let skipped = 0;
    for (let j = 0; j < m; j++) {
      const w = Wi[j];
      if (S[j]) { c[M][j] = w < this.pos ? 0.6 + 0.03 * (this.pos - w) : skipped ? 1.5 + 0.3 * skipped : 0; b[M][j] = 3; }
      if (w >= this.pos && !O[j]) skipped++;
    }
    const best3 = (x, a0, a1, a2) => { const v0 = c[M][x] + a0, v1 = c[D][x] + a1, v2 = c[I][x] + a2; return v0 <= v1 && v0 <= v2 ? [v0, M] : v1 <= v2 ? [v1, D] : [v2, I]; };
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      const x = at(i, j); let r;
      if (i && j) { r = best3(at(i - 1, j - 1), 0, 0, 0); c[M][x] = r[0] + subCost(h[i - 1], R[j - 1]); b[M][x] = r[1]; }
      if (j) { r = O[j - 1] ? best3(x - 1, 0, 0, 0) : best3(x - 1, 1, 0.3, 1); c[D][x] = r[0]; b[D][x] = r[1]; }
      if (i) { r = HAMZA.has(h[i - 1]) ? best3(at(i - 1, j), 0.3, 0.3, 0.3) : best3(at(i - 1, j), 1, 1, 0.5); c[I][x] = r[0]; b[I][x] = r[1]; }
    }
    let bj = 0, bs = M, bv = INF;
    for (let j = 1; j <= m; j++) for (let s = 0; s < 3; s++) { const v = c[s][at(n, j)]; if (v < bv - 1e-4) { bv = v; bj = j; bs = s; } }
    const per = new Map(), get = w => { let p = per.get(w); if (!p) per.set(w, p = { ok: 0, sub: 0, del: 0, ins: 0, heard: '', pre: '' }); return p; };
    let i = n, j = bj, s = bs, matched = 0, last = -1;
    while (true) {
      const prev = b[s][at(i, j)];
      if (s === M && prev === 3) break;
      if (s === M) {
        const p = get(Wi[j - 1]), a = h[i - 1], q = R[j - 1], k = subCost(a, q);
        if (k <= 0.4) { p.ok++; matched++; } else p.sub++;
        p.heard = a + p.heard; if (last < 0) last = Wi[j - 1]; i--; j--;
      } else if (s === D) { const p = get(Wi[j - 1]); if (!O[j - 1]) p.del++; j--; }
      else { // inserted letter: inside a word, or between two words
        const edge = j === 0 || S[j] || j >= m, p = get(Wi[Math.min(j, m - 1)]);
        if (edge) p.pre = h[i - 1] + p.pre; else { if (!HAMZA.has(h[i - 1])) p.ins++; p.heard = h[i - 1] + p.heard; } i--;
      }
      s = prev; if (i < 0 || j < 0) break;
    }
    if (last < 0) return null;
    return { per, first: Wi[Math.min(j, m - 1)], last, ratio: matched / n, cost: bv };
  }

  need(w) { let k = 0; for (const o of this.words[w].o) if (!o) k++; return k; }

  examine(hyp) { // align one hearing, change nothing
    const h = this.stripOpening(hyp.replace(/ /g, ''));
    if (h.length < 2) return { type: 'none' };
    const a = this.align(h);
    if (!a || a.ratio < (h.length < 6 ? 0.75 : 0.6)) return { type: 'unclear', heard: hyp };
    let last = a.last; const lp = a.per.get(last), need = this.need(last);
    if (need && lp.ok < Math.max(1, need * 0.5)) last--;
    if (last < a.first) return { type: 'unclear', heard: hyp };
    return { type: 'ok', per: a.per, first: a.first, last };
  }

  live(hyp) {
    const a = this.examine(hyp); if (a.type !== 'ok') return a;
    const ok = []; for (let w = a.first; w < a.last; w++) { const p = a.per.get(w); if (p && this.judge(w, p) === 'ok') ok.push(w); }
    return { type: 'live', ok, at: a.last };
  }

  row(a, w) {
    const p = w >= a.first && w <= a.last ? a.per.get(w) : null, r = { w, status: p ? this.judge(w, p) : 'missed', heard: p ? p.heard : '' };
    if (p && w > a.first && p.pre.replace(/[اء]/g, '').length >= 3 && !this.isRepeat(p.pre, w)) r.extra = p.pre;
    return r;
  }

  suspicious(a) {
    if (a.type !== 'ok') return a.type === 'unclear';
    for (let w = Math.min(this.pos, a.first); w <= a.last; w++) { if (this.words[w].b) continue; const r = this.row(a, w); if (r.status !== 'ok' || r.extra) return true; }
    return false;
  }

  // True once every word reached so far was heard well at least once: more hearings could not change the verdict.
  settled(all) {
    const good = all.filter(a => a.type === 'ok'); if (!good.length) return false;
    const last = Math.max(...good.map(a => a.last));
    for (let w = Math.min(this.pos, ...good.map(a => a.first)); w <= last; w++) if (!this.words[w].b && !good.some(a => { const r = this.row(a, w); return r.status === 'ok' && !r.extra; })) return false;
    return true;
  }

  // A word is reported only when no hearing of the same sound contains it.
  commit(all, heard = '') {
    const good = all.filter(a => a.type === 'ok'); if (!good.length) return all[0].type === 'none' ? all[0] : { type: 'unclear', heard };
    const reach = good.map(a => a.last).sort((x, y) => x - y), last = good.length > 2 ? reach[reach.length - 2] : reach[reach.length - 1];
    const first = Math.min(...good.map(a => a.first)), results = [];
    for (let w = Math.min(this.pos, first); w <= last; w++) {
      if (this.words[w].b) continue;
      const rows = good.map(a => this.row(a, w)), hit = rows.filter(r => r.status === 'ok');
      const r = hit[0] || rows.find(r => r.status === 'wrong') || rows[0];
      if (r.extra && rows.filter(x => x.extra).length * 2 <= rows.length && rows.length > 1) delete r.extra;
      results.push(r);
    }
    if (last + 1 > this.pos || first < this.pos) this.pos = Math.min(last + 1, this.end + 1);
    return { type: 'final', results, first, last, done: this.pos > this.end };
  }

  feed(hyp, final) { return final ? this.commit([this.examine(hyp)], hyp) : this.live(hyp); }
  judge(w, p) {
    const need = this.need(w); if (!need) return 'ok';
    if (!p.ok && !p.sub) return 'missed';
    const err = p.sub + p.del + 0.7 * p.ins;
    return err / Math.max(need, 2) > this.tol ? (p.ok ? 'wrong' : p.sub * 2 < need ? 'missed' : 'wrong') : 'ok';
  }

  isRepeat(ins, w) { // going back over words just said is not a mistake
    let s = ''; for (let k = Math.max(this.start, w - 14); k < Math.min(this.end, w + 4); k++) s += this.words[k].l;
    return semiDist(ins, s)[0] <= Math.max(1, ins.length * 0.4);
  }
}
