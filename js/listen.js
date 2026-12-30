// Microphone (or a test signal) -> stretches of speech -> letters.
const RATE = 16000, FRAME = 480;

export class Ears {
  constructor() { this.jobs = new Map(); this.id = 0; this.ready = null; this.onprogress = () => { }; this.lastMs = 0; }
  load() {
    return this.ready ??= new Promise((ok, no) => {
      this.w = new Worker(new URL('./asr-worker.js', import.meta.url), { type: 'module' });
      const fail = e => { this.ready = null; this.w.terminate(); no(e); };
      this.w.onerror = e => fail(new Error(e.message || 'worker'));
      this.w.onmessage = ({ data: m }) => {
        if (m.type === 'progress') this.onprogress(m.value);
        else if (m.type === 'ready') ok();
        else if (m.type === 'error' && m.id === undefined) fail(new Error(m.message));
        else { const j = this.jobs.get(m.id); this.jobs.delete(m.id); this.lastMs = m.ms; m.type === 'error' ? j[1](new Error(m.message)) : j[0](m.chars); }
      };
      this.w.postMessage({ type: 'init' });
    });
  }
  decode(pcm) { return new Promise((ok, no) => { const id = ++this.id; this.jobs.set(id, [ok, no]); this.w.postMessage({ type: 'decode', id, pcm }); }); }
}

const pct = (a, p) => { const s = Float32Array.from(a).sort(); return s[Math.floor(p * (s.length - 1))]; };

// Cuts at pauses; a long stretch without a pause is cut between two words the model has already written.
export class Segmenter {
  constructor(ears, onText, { pause = 0.6, long = 11, live = true } = {}) {
    Object.assign(this, { ears, onText, pause, long, live, buf: [], rest: new Float32Array(0), recent: [], voice: 0.006, silent: 0, speaking: false, pre: [], busy: false, since: 0, gen: 0, queue: Promise.resolve() });
  }
  push(x) {
    const a = new Float32Array(this.rest.length + x.length); a.set(this.rest); a.set(x, this.rest.length);
    let i = 0; for (; i + FRAME <= a.length; i += FRAME) this.frame(a.slice(i, i + FRAME));
    this.rest = a.slice(i); this.tick();
  }
  frame(f) {
    let e = 0; for (const v of f) e += v * v; e = Math.sqrt(e / FRAME + 1e-12); this.level = e;
    this.recent.push(e); if (this.recent.length > 500) this.recent.shift();
    if (this.recent.length > 60 && this.recent.length % 10 === 0 || this.recent.length === 500) { const q = pct(this.recent, 0.1), l = pct(this.recent, 0.7); this.voice = Math.max(q + 0.15 * (l - q), 0.003); }
    const loud = e > this.voice;
    if (!this.speaking) { this.pre.push(f); if (this.pre.length > 6) this.pre.shift(); if (!loud) return; this.speaking = true; this.buf = this.pre; this.pre = []; this.silent = 0; this.since = 0; return; }
    this.buf.push(f); this.since++; this.silent = loud ? 0 : this.silent + 1;
    if (this.silent * FRAME >= this.pause * RATE) this.close();
  }
  pcm(frames) { const p = new Float32Array(frames.length * FRAME); frames.forEach((f, i) => p.set(f, i * FRAME)); return p; }
  close() {
    const b = this.buf, voiced = b.length - this.silent; this.buf = []; this.speaking = false; this.silent = 0; this.gen++;
    if (voiced * FRAME < 0.25 * RATE) return;
    const p = this.pcm(b); this.queue = this.queue.then(async () => this.onText(await this.ears.decode(p), true, p));
  }
  tick() {
    const dur = this.buf.length * FRAME / RATE;
    // live words are a bonus: on a slow phone they come less often, so that listening never takes over the processor
    const gap = dur >= this.long ? 0.5 : Math.max(0.5, this.ears.lastMs / 1000 * 1.5);
    if (!this.speaking || this.busy || this.since * FRAME < gap * RATE || dur < 0.8) return;
    if (!this.live && dur < this.long) return;
    this.busy = true; this.since = 0; const gen = this.gen, n = this.buf.length;
    const p = this.pcm(this.buf);
    this.queue = this.queue.then(async () => {
      if (gen !== this.gen) return; const ch = await this.ears.decode(p); if (gen !== this.gen) return;
      if (dur >= this.long) {
        for (let k = ch.length - 1; k > 0; k--) if (ch[k][0] === ' ' && ch[k + 1] && ch[k + 1][1] < dur - 1.2) {
          const cut = Math.floor((ch[k - 1][1] + ch[k + 1][1]) / 2 * RATE / FRAME); if (cut < 60 || cut >= n) break;
          this.buf = this.buf.slice(cut); await this.onText(ch.slice(0, k), true, p.slice(0, cut * FRAME)); return;
        }
      }
      await this.onText(ch, false, p);
    }).finally(() => { this.busy = false; });
  }
  async flush() { if (this.speaking) this.close(); await this.queue; }
}
export const text = ch => ch.map(c => c[0]).join('').trim();

// A stretch is judged once; if words look wrong, it is heard again in other cuts before anything is reported.
export async function judge(tracker, ears, chars, pcm) {
  const h0 = text(chars), a = tracker.examine(h0), tail = tracker.tail; tracker.tail = pcm.slice(-4 * RATE);
  if (!tracker.suspicious(a)) return tracker.commit([a], h0);
  const pad = new Float32Array(pcm.length + 16000); pad.set(pcm, 8000);
  const all = [a], dur = pcm.length / RATE, enough = h => { all.push(tracker.examine(h)); return tracker.settled(all); };
  if (enough(text(await ears.decode(pad)))) return tracker.commit(all, h0);
  if (dur > 4) for (const size of dur > 8 ? [5, 7] : [dur / 2]) {
    let s = 0, out = [];
    while (s < dur - 0.3) {
      let e = Math.min(dur, s + size);
      if (dur - e < 1.5) e = dur; else e = quiet(pcm, e - 1, e + 1);
      out.push(text(await ears.decode(pcm.slice(Math.floor(s * RATE), Math.floor(e * RATE))))); s = e;
    }
    if (enough(out.join(' '))) return tracker.commit(all, h0);
  }
  if (tail) { // words can be lost where two stretches meet: hear the join as one piece
    const head = pcm.slice(0, 6 * RATE), j = new Float32Array(tail.length + head.length); j.set(tail); j.set(head, tail.length);
    const rest = pcm.length > head.length + 4000 ? ' ' + text(await ears.decode(pcm.slice(Math.floor(quiet(pcm, 5, 6) * RATE)))) : '';
    enough(text(await ears.decode(j)) + rest);
  }
  return tracker.commit(all, h0);
}
function quiet(x, a, b) {
  let m = Infinity, at = a;
  for (let t = a; t < b; t += 0.05) { let e = 0; const i = Math.floor(t * RATE); for (let k = 0; k < 1600; k++) e += (x[i + k] || 0) ** 2; if (e < m) { m = e; at = t + 0.05; } }
  return at;
}

export class Resampler { // any rate -> 16 kHz, windowed sinc
  constructor(rate) { this.r = rate / RATE; this.t = 0; this.h = new Float32Array(0); this.z = Math.ceil(12 * Math.max(1, this.r)); this.h = new Float32Array(this.z); this.t = this.z; }
  push(x) {
    const a = new Float32Array(this.h.length + x.length); a.set(this.h); a.set(x, this.h.length);
    if (this.r === 1) { this.h = new Float32Array(0); return a; }
    const out = [], fc = Math.min(1, 1 / this.r) * 0.95, z = this.z;
    while (this.t + z < a.length) {
      const c = Math.floor(this.t); let s = 0;
      for (let k = c - z + 1; k <= c + z; k++) { const d = k - this.t, u = d * fc * Math.PI; s += (a[k] || 0) * fc * (Math.abs(u) < 1e-6 ? 1 : Math.sin(u) / u) * (0.5 + 0.5 * Math.cos(Math.PI * Math.max(-1, Math.min(1, d / z)))); }
      out.push(s); this.t += this.r;
    }
    const keep = Math.max(0, Math.floor(this.t) - z); this.h = a.slice(keep); this.t -= keep;
    return Float32Array.from(out);
  }
}

const WORKLET = `registerProcessor('tap',class extends AudioWorkletProcessor{constructor(){super();this.b=[];this.n=0}process(i){const c=i[0][0];if(c){this.b.push(c.slice());this.n+=c.length;if(this.n>=2048){const o=new Float32Array(this.n);let k=0;for(const x of this.b){o.set(x,k);k+=x.length}this.port.postMessage(o,[o.buffer]);this.b=[];this.n=0}}return true}})`;

export async function openMic(onPcm) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
  const ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })); await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url);
  const src = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'tap', { numberOfOutputs: 1 }), rs = new Resampler(ctx.sampleRate);
  node.port.onmessage = e => onPcm(rs.push(e.data)); src.connect(node); node.connect(ctx.destination);
  return () => { node.port.onmessage = null; stream.getTracks().forEach(t => t.stop()); ctx.close(); };
}
