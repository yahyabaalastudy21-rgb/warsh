// Speech -> Arabic letters, entirely on the device. Front end matches kaldi/sherpa-onnx fbank.
import * as ort from '../vendor/ort.wasm.bundle.min.mjs';

const N = 512, WIN = 400, HOP = 160, MEL = 80;
let session, tokens, win, filters, cosT, sinT, rev;

function initFbank() {
  win = new Float64Array(WIN);
  for (let i = 0; i < WIN; i++) win[i] = Math.pow(0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WIN - 1)), 0.85);
  const mel = f => 1127 * Math.log(1 + f / 700), lo = mel(20), hi = mel(8000 - 400), d = (hi - lo) / (MEL + 1);
  filters = [];
  for (let b = 0; b < MEL; b++) {
    const l = lo + b * d, c = l + d, r = c + d, w = []; let first = -1;
    for (let k = 0; k < N / 2; k++) {
      const m = mel(k * 16000 / N);
      if (m > l && m < r) { if (first < 0) first = k; w.push(m <= c ? (m - l) / (c - l) : (r - m) / (r - c)); }
    }
    filters.push([Math.max(first, 0), w]);
  }
  cosT = new Float64Array(N / 2); sinT = new Float64Array(N / 2); rev = new Uint16Array(N);
  for (let i = 0; i < N / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / N); sinT[i] = -Math.sin(2 * Math.PI * i / N); }
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < 9; b++) if (i >> b & 1) r |= 1 << (8 - b); rev[i] = r; }
}

function fbank(x) {
  const T = Math.floor((x.length + HOP / 2) / HOP), out = new Float32Array(T * MEL);
  const fr = new Float64Array(WIN), re = new Float64Array(N), im = new Float64Array(N), n = x.length;
  for (let t = 0; t < T; t++) {
    const s = t * HOP + HOP / 2 - WIN / 2; let mean = 0;
    for (let i = 0; i < WIN; i++) { let k = s + i; if (k < 0) k = -k - 1; if (k >= n) k = 2 * n - 1 - k; fr[i] = x[Math.max(0, k)] || 0; mean += fr[i]; }
    mean /= WIN; for (let i = 0; i < WIN; i++) fr[i] -= mean;
    for (let i = WIN - 1; i > 0; i--) fr[i] -= 0.97 * fr[i - 1]; fr[0] -= 0.97 * fr[0];
    im.fill(0); for (let i = 0; i < N; i++) { const k = rev[i]; re[i] = k < WIN ? fr[k] * win[k] : 0; }
    for (let size = 2; size <= N; size <<= 1) {
      const h = size >> 1, st = N / size;
      for (let a = 0; a < N; a += size) for (let k = 0; k < h; k++) {
        const c = cosT[k * st], sn = sinT[k * st], p = a + k, q = p + h;
        const tr = re[q] * c - im[q] * sn, ti = re[q] * sn + im[q] * c;
        re[q] = re[p] - tr; im[q] = im[p] - ti; re[p] += tr; im[p] += ti;
      }
    }
    for (let b = 0; b < MEL; b++) {
      const [f, w] = filters[b]; let e = 0;
      for (let k = 0; k < w.length; k++) { const q = f + k; e += w[k] * (re[q] * re[q] + im[q] * im[q]); }
      out[t * MEL + b] = Math.log(Math.max(e, 1.1920929e-7));
    }
  }
  return [out, T];
}

async function init() {
  initFbank();
  const base = new URL('../model/', import.meta.url), info = await (await fetch(new URL('files-3.json', base))).json();
  const total = info.model.gz + info.wasm.gz; let got = 0;
  // Parts are kept in a cache of their own, which app updates never clear. The CDN serves the same public repository
  // much faster than GitHub Pages; every part must match its fingerprint, otherwise the app's own site is used.
  const store = await caches.open('speech-1').catch(() => null);
  const good = async (b, sum) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('') === sum;
  const part = async ([p, size, sum]) => {
    const own = new URL(p, base).href, old = await caches.match(own).catch(() => null);
    if (old) { const b = await old.arrayBuffer(); if (await good(b, sum)) { got += size; postMessage({ type: 'progress', value: got / total }); await store?.put(own, new Response(b)).catch(() => { }); return b; } }
    // One route can crawl while the others are fast: a slow download goes on from the next place, keeping what has arrived
    // (the last two can continue a file in the middle; the first cannot).
    const from = [info.cdn + p, info.cdn.replace('//cdn.', '//fastly.') + p, own], b = new Uint8Array(size); let mine = 0;
    const drop = () => { got -= mine; mine = 0; };
    for (let k = 0, errors = 0; ; k++) {
      const stop = new AbortController(), start = mine, t0 = performance.now(); let seen = t0, slow = false;
      const watch = setInterval(() => {
        const now = performance.now(), sec = (now - t0) / 1000, left = (size - mine) / Math.max(1, (mine - start) / sec);
        if (now - seen > 15000 || k < 6 && sec > 5 && left > 8) { slow = true; stop.abort(); }
      }, 1000);
      try {
        const r = await fetch(from[k ? 2 - k % 2 : 0], { signal: stop.signal, headers: mine ? { Range: `bytes=${mine}-` } : {} }); if (!r.ok) throw new Error('model ' + r.status);
        if (mine && r.status !== 206) drop();
        const rd = r.body.getReader();
        for (;;) { const { done, value } = await rd.read(); if (done) break; seen = performance.now(); b.set(value, mine); mine += value.length; got += value.length; postMessage({ type: 'progress', value: Math.min(1, got / total) }); }
        if (mine !== size || !await good(b, sum)) { drop(); throw new Error('model damaged'); }
        await store?.put(own, new Response(b)).catch(() => { }); return b;
      } catch (e) { if (!slow) { if (++errors === 6) throw e; await new Promise(r => setTimeout(r, 700 * errors)); } else if (k > 30) throw e; } finally { clearInterval(watch); }
    }
  };
  const join = async ({ bytes, parts }) => {
    const rd = new Blob(await Promise.all(parts.map(part))).stream().pipeThrough(new DecompressionStream('gzip')).getReader(), buf = new Uint8Array(bytes); let at = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; buf.set(value, at); at += value.length; }
    if (at !== bytes) throw new Error('model incomplete');
    return buf;
  };
  const [wasm, buf] = await Promise.all([join(info.wasm), join(info.model)]);
  tokens = (await (await fetch(new URL('tokens.txt', base))).text()).trim().split('\n').map(l => l.trim().split(' ')[0]);
  ort.env.wasm.wasmBinary = wasm.buffer;
  ort.env.wasm.numThreads = 1;
  session = await ort.InferenceSession.create(buf, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  postMessage({ type: 'ready' });
}

async function decode(id, pcm) {
  const t0 = performance.now(), [f, T] = fbank(pcm); let chars = [];
  if (T >= 9) {
    const r = await session.run({
      x: new ort.Tensor('float32', f, [1, T, MEL]),
      x_lens: new ort.Tensor('int64', BigInt64Array.from([BigInt(T)]), [1])
    });
    const lp = r.log_probs, [, F, V] = lp.dims, d = lp.data; let prev = 0;
    for (let t = 0; t < F; t++) {
      let b = 0, m = -Infinity; for (let v = 0; v < V; v++) if (d[t * V + v] > m) { m = d[t * V + v]; b = v; }
      if (b && b !== prev) chars.push([tokens[b] === '▁' ? ' ' : tokens[b], t * 0.04, Math.exp(m)]);
      prev = b;
    }
  }
  // The model sometimes "completes" an ayah from memory: letters packed faster than anyone can speak.
  const L = chars.map((c, i) => i).filter(i => chars[i][0] !== ' '), drop = new Set();
  for (let k = 0; k + 8 < L.length; k++) if (chars[L[k + 8]][1] - chars[L[k]][1] < 0.46) for (let q = k + 1; q <= k + 8; q++) drop.add(L[q]);
  if (drop.size) chars = chars.filter((c, i) => !drop.has(i));
  postMessage({ type: 'result', id, chars, ms: performance.now() - t0 });
}

let chain = Promise.resolve();
onmessage = e => {
  const m = e.data;
  chain = chain.then(() => m.type === 'init' ? init() : decode(m.id, m.pcm)).catch(err => postMessage({ type: 'error', id: m.id, message: String(err && err.message || err) }));
};
