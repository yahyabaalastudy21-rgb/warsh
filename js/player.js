// Streams Warsh recitations from mp3quran.net and follows them ayah by ayah.
import { Q, suraEnd } from './quran.js';

export const RECITERS = [
  [301, 'أحمد ديبان · طريق الأزرق', 'ahmad-deeban/r7'], [104, 'محمد الأيراوي · طريق الأزرق', 'muhammad-iraoui/r1'],
  [120, 'محمود خليل الحصري', 'mahmoud-husary/r3'], [80, 'عمر القزابري', 'omar-kazabri/r1'], [16, 'العيون الكوشي', 'laayoun-kouchi/r1'],
  [52, 'عبد الباسط عبد الصمد', 'abdulbasit-abdulsamad/r2'], [14, 'ياسين الجزائري', 'yassen-jazairi/r1'], [178, 'إبراهيم الدوسري', 'ibrahim-dosari/r1']
];
const cache = new Map();
export async function timings(read, s) {
  const k = read + '/' + s; if (cache.has(k)) return cache.get(k);
  const r = await fetch(`https://www.mp3quran.net/api/v3/ayat_timing?surah=${s}&read=${read}`); if (!r.ok) throw new Error('timing');
  const t = (await r.json()).filter(x => x.ayah > 0).map(x => [x.start_time / 1000, x.end_time / 1000]);
  const ok = t.length === suraEnd(s) - Q.suraStart[s] + 1 && t.every((x, i) => x[1] > x[0] && (!i || x[0] >= t[i - 1][0]));
  if (!ok) throw new Error('timing-mismatch'); cache.set(k, t); return t;
}

export class Player {
  constructor(on) { this.on = on; this.a = new Audio(); this.a.preload = 'auto'; this.playing = false; this.run = 0; this.a.onerror = () => { if (this.playing) { this.stop(); on.error(); } }; }
  // from/to are ayah indexes; each ayah is played `each` times, the whole range `loops` times (0 = endless)
  async play({ read, from, to, each = 1, loops = 1, gap = 0, rate = 1 }) {
    this.a.play().catch(() => { }); // unlock inside the tap on iOS
    this.stop(); const run = ++this.run; Object.assign(this, { read, from, to, playing: true, paused: false }); this.a.playbackRate = rate; this.rate = rate; this.on.state(true);
    try {
      for (let l = 0; !loops || l < loops; l++) for (let i = from; i <= to; i++) for (let k = 0; k < each; k++) { this.on.ayah(i); if (!await this.one(read, i, run, k === 0 && each === 1)) return; if (gap) { this.a.pause(); await this.wait(gap * 1000, run); if (run !== this.run) return; } }
      this.stop();
    } catch (e) { if (run === this.run) { this.stop(); this.on.error(e); } }
  }
  async one(read, i, run, flow) {
    const { s, n } = Q.ayat[i], path = RECITERS.find(r => r[0] === read)[2], src = `https://cdn.mp3quran.net/audio/${path}/${String(s).padStart(3, '0')}.mp3`;
    const t = await timings(read, s); if (run !== this.run) return false; const [a, b] = t[n - 1];
    if (this.a.src !== src) { this.a.src = src; await new Promise((ok, no) => { this.a.onloadedmetadata = ok; setTimeout(() => no(new Error('slow')), 20000); }); if (run !== this.run) return false; }
    if (!(flow && !this.a.paused && Math.abs(this.a.currentTime - a) < 1.2)) this.a.currentTime = a;
    this.a.playbackRate = this.rate; if (!this.paused) await this.a.play();
    const end = flow && t[n] ? t[n][0] : b;
    return new Promise(ok => { const id = setInterval(() => { if (run !== this.run) { clearInterval(id); ok(false); } else if (!this.a.seeking && this.a.currentTime >= end - 0.03 || this.a.ended) { clearInterval(id); ok(true); } }, 40); });
  }
  wait(ms, run) { return new Promise(ok => { const t = Date.now(), id = setInterval(() => { if (run !== this.run || !this.paused && Date.now() - t > ms) { clearInterval(id); ok(); } }, 60); }); }
  toggle() { if (!this.playing) return; this.paused = !this.paused; this.paused ? this.a.pause() : this.a.play(); this.on.state(true); }
  stop() { this.run++; this.playing = false; this.a.pause(); this.on.state(false); }
}
