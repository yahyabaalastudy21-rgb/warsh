import { Q, loadQuran, ayahOf, ref, ar, suraEnd, pageWords, find } from './quran.js';
import { Tracker } from './tracker.js';
import { Ears, Segmenter, judge, openMic, text } from './listen.js';
import { Player, RECITERS } from './player.js';
import { S, save, day, plus, log, streak, memorize, forget, reviewed, duePages, exportData, importData } from './store.js';

const $ = s => document.querySelector(s), view = $('#view'), bar = $('#bar'), nav = $('#nav'), sheet = $('#sheet');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const I = {
  book: '<path d="M12 6c-2-1.6-5-2-9-2v14c4 0 7 .4 9 2 2-1.6 5-2 9-2V4c-4 0-7 .4-9 2zm0 0v14"/>', plan: '<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M8 3v4M16 3v4M4 10h16m-12 5 2.5 2.5L16 13"/>',
  test: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.6 2.6 0 1 1 3.6 2.4c-.8.4-1.1.9-1.1 1.8M12 17h.01"/>', stats: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', eyeoff: '<path d="M4 4l16 16M9.9 5.2A10 10 0 0 1 12 5c6.400 0 10 7 10 7a17 17 0 0 1-3.300 4M6.500 6.700A17 17 0 0 0 2 12s3.600 7 10 7a10 10 0 0 0 4.500-1.100"/>',
  play: '<path d="M7 4v16l13-8z"/>', pause: '<path d="M8 5v14M16 5v14"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>', gear: '<circle cx="12" cy="12" r="3.200"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
  mark: '<path d="M6 3h12v18l-6-4.500L6 21z"/>', close: '<path d="M5 5l14 14M19 5 5 19"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m16.500 16.500 4.500 4.500"/>', next: '<path d="m14 5-7 7 7 7"/>', prev: '<path d="m10 5 7 7-7 7"/>'
};
const ic = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${I[k]}</svg>`;
const ears = new Ears(); let tab = 'mushaf', hide = false, ses = null, playAy = -1, lastPlay = { each: 1, loops: 1, gap: 0, rate: 1 };
const peek = new Set();

// ---------- small helpers ----------
let toastT; function toast(msg, act, fn) { const t = $('#toast'); t.innerHTML = `<div><span>${esc(msg)}</span>${act ? `<button>${esc(act)}</button>` : ''}</div>`; if (act) t.querySelector('button').onclick = () => { t.innerHTML = ''; fn(); }; clearTimeout(toastT); toastT = setTimeout(() => t.innerHTML = '', act ? 7000 : 3500); }
let back; function open(title, html, after) {
  back = document.activeElement; sheet.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h2>${esc(title)}</h2><button class="icon" data-x aria-label="إغلاق">${ic('close')}</button></header><div class="body">${html}</div></div>`; sheet.hidden = false;
  sheet.querySelector('[data-x]').onclick = close; const b = sheet.querySelector('.body'); after?.(b); sheet.querySelector('[data-x]').focus(); return b;
}
let onClose; function close() { sheet.hidden = true; sheet.innerHTML = ''; const f = onClose; onClose = null; f?.(); back?.focus?.(); }
sheet.onclick = e => { if (e.target === sheet) close(); };
addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) close(); if (tab === 'mushaf' && sheet.hidden && !/INPUT|SELECT/.test(e.target.tagName)) { if (e.key === 'ArrowLeft') turn(1); if (e.key === 'ArrowRight') turn(-1); } });
const suraOpts = sel => Q.names.map((n, i) => `<option value="${i + 1}" ${i + 1 === sel ? 'selected' : ''}>${ar(i + 1)}. ${esc(n)}</option>`).join('');
const suraPage = s => Q.words[Q.ayat[Q.suraStart[s]].first].pg;
const pageSura = p => Q.names[ayahOf(Q.pageStart[p]).s - 1], juzOf = p => { let j = 1; for (let k = 1; k <= 30; k++) if (Q.juzPage[k] <= p) j = k; return j; };
const mins = s => ar(Math.round(s / 60));

// ---------- mushaf ----------
function wordHtml(i) {
  const w = Q.words[i]; let c = 'w'; const st = ses?.marks.get(i);
  if (st) c += ' ' + st.status + (st.extra ? ' extra' : '') + (st.fixed ? ' fixed' : ''); else if (ses?.shown.has(i)) c += ses.liveSet.has(i) ? ' live' : '';
  if (isHid(i)) c += ' hid'; if (ses && ses.tr.pos === i) c += ' next'; if (w.ay === playAy) c += ' play';
  return `<span class="${c}" data-w="${i}">${w.t}</span>`;
}
const isHid = i => { if (Q.words[i].b || peek.has(i)) return false; if (ses) return ses.hide && i >= ses.from && i <= ses.to && !ses.shown.has(i) && !ses.marks.has(i); return hide; };
function pageHtml(p) {
  const [a, b] = pageWords(p); let h = '', i = a;
  while (i <= b) {
    const w = Q.words[i], y = Q.ayat[w.ay];
    if (i === y.first && y.n === 1) h += `<div class="sura"><span>${esc(Q.names[y.s - 1])}</span></div>`;
    if (w.b) { h += `<div class="bas">${[0, 1, 2, 3].map(k => wordHtml(i + k)).join(' ')}</div>`; i += 4; continue; }
    h += wordHtml(i); h += i === y.w1 ? `\u00A0<span class="n" data-a="${w.ay}" role="button" aria-label="خيارات الآية ${ar(y.n)}">${ar(y.n)}</span> ` : ' '; i++;
  }
  return h;
}
function mushaf(keep) {
  const p = S.page, y = view.scrollTop;
  view.innerHTML = `<div class="top"><button class="where" id="idx" aria-label="الفهرس والبحث"><b>${esc(pageSura(p))}</b><small>صفحة ${ar(p)} · جزء ${ar(juzOf(p))}</small></button>
  <button class="icon" id="find" aria-label="بحث">${ic('search')}</button><button class="icon" id="mk" aria-pressed="${S.marks.includes(p)}" aria-label="علامة على الصفحة">${ic('mark')}</button><button class="icon" id="set" aria-label="الإعدادات">${ic('gear')}</button></div>
  ${offerInstall() ? `<div class="inst"><span>ضع «ورش» بين تطبيقات هاتفك، ويعمل دون إنترنت.</span><button class="btn" id="ins">ثبّت التطبيق</button><button class="icon" id="noins" aria-label="إخفاء">${ic('close')}</button></div>` : ''}
  <article class="page" lang="ar" style="--size:${S.size}">${pageHtml(p)}</article>
  <div class="turn"><button class="icon" id="pv" aria-label="الصفحة السابقة" ${p === 1 ? 'disabled' : ''}>${ic('prev')}</button><span>${ar(p)}</span><button class="icon" id="nx" aria-label="الصفحة التالية" ${p === 604 ? 'disabled' : ''}>${ic('next')}</button></div>`;
  if ($('#ins')) { $('#ins').onclick = install; $('#noins').onclick = () => { S.noInstall = 1; save(); mushaf(true); toast('تجد التثبيت في الإعدادات متى أردت'); }; }
  $('#idx').onclick = () => indexSheet(); $('#find').onclick = searchSheet; $('#set').onclick = settings; $('#pv').onclick = () => turn(-1); $('#nx').onclick = () => turn(1);
  $('#mk').onclick = () => { const k = S.marks.indexOf(p); k < 0 ? S.marks.push(p) : S.marks.splice(k, 1); save(); toast(k < 0 ? 'وُضعت علامة على الصفحة' : 'أزيلت العلامة'); mushaf(true); };
  view.scrollTop = keep ? y : 0;
}
function go(p, w) { S.page = Math.min(604, Math.max(1, p)); save(); tab = 'mushaf'; render(); if (w !== undefined) show(w); }
function turn(d) { const p = S.page + d; if (p < 1 || p > 604) return; S.page = p; save(); mushaf(); }
function show(w) { const e = view.querySelector(`[data-w="${w}"]`); if (e) { const r = e.getBoundingClientRect(), v = view.getBoundingClientRect(); if (r.top < v.top + 70 || r.bottom > v.bottom - 60) e.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); } }
function paint(list) { for (const i of list) { const e = view.querySelector(`[data-w="${i}"]`); if (e) e.outerHTML = wordHtml(i); } }
view.addEventListener('click', e => {
  if (tab !== 'mushaf') return; const n = e.target.closest('[data-a]'), t = e.target.closest('[data-w]');
  if (n) return ayahSheet(+n.dataset.a); if (!t) return; const i = +t.dataset.w;
  if (isHid(i)) { if (ses) { ses.marks.set(i, { w: i, status: 'hint', heard: '' }); } else peek.add(i); return paint([i]); }
  const m = ses?.marks.get(i); if (m && m.status !== 'hint') return wrongSheet(m); if (!ses && !Q.words[i].b) ayahSheet(Q.words[i].ay);
});
let tx, ty; view.addEventListener('touchstart', e => { tx = e.touches[0].clientX; ty = e.touches[0].clientY; }, { passive: true });
view.addEventListener('touchend', e => { if (tab !== 'mushaf') return; const x = e.changedTouches[0].clientX - tx, y = e.changedTouches[0].clientY - ty; if (Math.abs(x) > 70 && Math.abs(x) > 2.5 * Math.abs(y)) turn(x > 0 ? 1 : -1); }, { passive: true });

function ayahSheet(a) {
  const y = Q.ayat[a], ws = Q.words.slice(y.w0, y.w1 + 1).map(w => w.t).join(' ');
  open(ref(y), `<p class="q">${ws}</p><div class="btns"><button class="btn" data-r>${'اتلُ من هنا'}</button><button class="btn2" data-p>استمع من هنا</button><button class="btn2" data-l>كرّر هذه الآية</button></div>`, b => {
    b.querySelector('[data-r]').onclick = () => { close(); start({ from: y.n === 1 ? y.first : y.w0 }); };
    b.querySelector('[data-p]').onclick = () => { close(); play(a, suraEnd(y.s), { each: 1, loops: 1 }); };
    b.querySelector('[data-l]').onclick = () => { close(); play(a, a, { each: 1, loops: 0, gap: 1 }); };
  });
}
function wrongSheet(m) {
  const w = Q.words[m.w], kind = m.status === 'missed' ? 'كلمة لم تُسمع' : m.extra && m.status === 'ok' ? 'زيادة قبل الكلمة' : 'كلمة مختلفة';
  open(kind, `<p class="soft">${esc(ref(ayahOf(m.w)))}</p><p>في المصحف</p><p class="q">${w.t}</p>${m.heard && m.status === 'wrong' ? `<p>سمعت الحروف: <b class="badt">${esc(m.heard)}</b></p>` : ''}${m.extra ? `<p>سمعت زيادة: <b class="badt">${esc(m.extra)}</b></p>` : ''}<div class="btns"><button class="btn2" data-f>ليس خطأ</button></div>`, b => b.querySelector('[data-f]').onclick = () => { m.status = 'ok'; delete m.extra; m.dismissed = true; close(); paint([m.w]); });
}
function indexSheet(which = 'sura') {
  const b = open('الفهرس', `<div class="seg">${[['sura', 'السور'], ['juz', 'الأجزاء'], ['marks', 'العلامات']].map(([k, n]) => `<button data-k="${k}" aria-pressed="${k === which}">${n}</button>`).join('')}</div><label class="field"><span>انتقل إلى صفحة</span><input type="number" inputmode="numeric" min="1" max="604" placeholder="${S.page}"></label><div class="list"></div>`);
  const list = which === 'sura' ? Q.names.map((n, i) => [ar(i + 1), n, `صفحة ${ar(suraPage(i + 1))} · ${ar(suraEnd(i + 1) - Q.suraStart[i + 1] + 1)} آية`, suraPage(i + 1)]) : which === 'juz' ? Q.juzPage.slice(1).map((p, i) => [ar(i + 1), `الجزء ${ar(i + 1)}`, `صفحة ${ar(p)} · ${pageSura(p)}`, p]) : [...S.marks].sort((a, b) => a - b).map(p => ['', pageSura(p), `صفحة ${ar(p)}`, p]);
  b.querySelector('.list').innerHTML = list.map(l => `<button class="row" data-p="${l[3]}"><span class="num">${l[0]}</span><span class="g">${esc(l[1])}<small>${esc(l[2])}</small></span></button>`).join('') || '<p class="soft">اضغط رمز العلامة أعلى الصفحة لتجدها هنا.</p>';
  b.onclick = e => { const k = e.target.closest('[data-k]'), p = e.target.closest('[data-p]'); if (k) indexSheet(k.dataset.k); if (p) { close(); go(+p.dataset.p); } };
  b.querySelector('input').onchange = e => { const p = +e.target.value; if (p >= 1 && p <= 604) { close(); go(Math.round(p)); } };
}
function results(el, r) {
  el.innerHTML = r.map(x => { const y = Q.ayat[x.ay]; return `<button class="row" data-i="${y.w0}"><span class="g"><span class="q">${Q.words.slice(Math.max(y.w0, x.w - 1), Math.min(y.w1, x.w + 8) + 1).map(w => w.t).join(' ')}</span><small>${esc(ref(y))} · صفحة ${ar(Q.words[y.w0].pg)}</small></span></button>`; }).join('');
  el.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { const w = +b.dataset.i; close(); go(Q.words[w].pg, w); } };
}
function searchSheet() {
  let stop; const b = open('بحث', `<div class="search"><input type="search" placeholder="كلمات من آية" aria-label="كلمات من آية"><button class="btn2 icon" data-v aria-label="بحث بالصوت">${ic('mic')}</button></div><p class="soft" data-s>اكتب بعض الكلمات، أو اضغط الميكروفون واتلُ جزءًا من آية.</p><div class="list"></div>`), msg = b.querySelector('[data-s]'), list = b.querySelector('.list'), inp = b.querySelector('input');
  onClose = () => stop?.(); let t; inp.oninput = () => { clearTimeout(t); t = setTimeout(() => { const r = find(inp.value, 30, 0.72); results(list, r); msg.textContent = inp.value.trim().length < 3 ? 'اكتب ثلاثة أحرف على الأقل.' : r.length ? `${ar(r.length)} نتيجة` : 'لم أجد هذه الكلمات.'; }, 200); };
  b.querySelector('[data-v]').onclick = async () => {
    if (stop) return stop(); if (!await ready()) return; let buf = [], n = 0, busy = false, shut, over = false;
    try { shut = await openMic(async x => { buf.push(x); n += x.length; if (busy || n < 24000 || over) return; busy = true; const p = new Float32Array(n); let k = 0; for (const c of buf) { p.set(c, k); k += c.length; } const h = text(await ears.decode(p)), r = find(h, 6, 0.65); if (over) return; if (r.length) results(list, r); msg.textContent = h ? `سمعت: ${h}` : 'أستمع…'; busy = false; if (r[0]?.score > 0.85 && h.replace(/ /g, '').length > 14 || k > 16000 * 12) stop?.(); }); } catch (e) { return micError(e); }
    msg.textContent = 'أستمع… اتلُ جزءًا من آية.'; stop = () => { over = true; shut(); stop = null; if (sheet.contains(msg)) msg.textContent = list.children.length ? 'اختر الآية.' : 'لم أتعرف على الآية. اقترب من الميكروفون وأعد المحاولة.'; };
  };
}

// ---------- recitation ----------
const micError = e => toast(e?.name === 'NotAllowedError' ? 'اسمح للتطبيق باستخدام الميكروفون من إعدادات المتصفح.' : e?.name === 'NotFoundError' ? 'لا يوجد ميكروفون متصل بهذا الجهاز.' : 'تعذر تشغيل الميكروفون. أغلق التطبيقات التي تستعمله ثم أعد المحاولة.');
async function ready() {
  if (!navigator.mediaDevices?.getUserMedia) { toast('الميكروفون يحتاج إلى فتح التطبيق من رابط آمن (https).'); return false; }
  const t = Date.now(); if (prep !== null) { toast('التجهيز جارٍ. يمكنك القراءة إلى أن يكتمل.'); return false; }
  if (!await prepare()) { toast('لم يكتمل التحميل. تحقق من الاتصال ثم اضغط مرة أخرى، وسيُستعمل ما حُمّل من قبل.'); return false; }
  if (Date.now() - t > 4000) { toast('اكتمل التجهيز. اضغط «اتلُ» وابدأ.'); return false; } // phones open the microphone only right after a tap
  return true;
}
let prep = null; // share of the speech files already here, while they are being fetched
const prepText = () => prep < 1 ? `التجهيز ${ar(Math.round(prep * 100))}٪` : 'لحظة…';
async function prepare() {
  prep = 0; ears.onprogress = v => { prep = v; const e = bar.querySelector('[data-prep]'); if (e) { e.querySelector('b').textContent = prepText(); e.querySelector('i').style.width = v * 100 + '%'; } }; tools();
  try { const sw = navigator.serviceWorker; if (sw && !sw.controller) await Promise.race([new Promise(r => sw.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 3000))]); await ears.load(); return true; }
  catch (e) { console.error(e); return false; } finally { prep = null; if (!ses) tools(); }
}

// ---------- installing on the phone ----------
let askInstall = null; const ua = navigator.userAgent, IOS = /iPhone|iPad|iPod/.test(ua) || navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
const INAPP = /FBAN|FBAV|Instagram|; wv\)|musical_ly|TikTok|Snapchat|Line\//.test(ua), installed = () => navigator.standalone || matchMedia('(display-mode:standalone)').matches;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); askInstall = e; if (tab === 'mushaf' && Q.words.length && !ses) mushaf(true); });
addEventListener('appinstalled', () => { askInstall = null; toast('ثُبّت التطبيق. ستجد أيقونة «ورش» بين تطبيقاتك.'); if (tab === 'mushaf') mushaf(true); });
const offerInstall = () => !ses && !installed() && !S.noInstall && (askInstall || IOS || /Android/.test(ua));
async function install() {
  if (askInstall) { const p = askInstall; askInstall = null; p.prompt(); await p.userChoice; return mushaf(true); }
  const link = location.origin + location.pathname, li = a => `<ol class="steps">${a.map(x => `<li>${x}</li>`).join('')}</ol>`;
  const body = INAPP ? `<p>هذا متصفح داخل تطبيق آخر، ولا يمكن التثبيت منه. افتح الرابط في ${IOS ? 'Safari' : 'Chrome'}:</p>${IOS ? '' : `<a class="btn wide" href="intent://${location.host}${location.pathname}#Intent;scheme=https;package=com.android.chrome;end">افتح في Chrome</a>`}`
    : IOS ? li([/CriOS|FxiOS|EdgiOS/.test(ua) ? 'افتح الرابط في Safari.' : 'اضغط زر المشاركة في شريط Safari: مربع يخرج منه سهم إلى أعلى.', 'انزل في القائمة واختر «إضافة إلى الشاشة الرئيسية».', 'اضغط «إضافة». ستظهر أيقونة «ورش» بين تطبيقاتك.'])
      : li(['افتح هذا الرابط في Chrome.', 'اضغط النقاط الثلاث ⋮ في أعلى الشاشة.', 'اختر «إضافة إلى الشاشة الرئيسية» ثم «تثبيت».']);
  open('تثبيت التطبيق', `${body}<div class="btns"><button class="btn2" data-c>انسخ الرابط</button></div>`, b => b.querySelector('[data-c]').onclick = async () => { try { await navigator.clipboard.writeText(link); toast('نُسخ الرابط'); } catch { prompt('الرابط', link); } });
}
async function start({ from, to, hidden = hide, test, source }) {
  if (ses) return; player.stop(); from ??= Q.pageStart[S.page]; to ??= Q.words.length - 1;
  if (!source && !await ready()) return;
  if (source) await ears.load();
  const s = ses = { from, to, hide: hidden, test, shown: new Set(), liveSet: new Set(), marks: new Map(), judged: new Map(), history: new Set(), t0: Date.now(), msg: 'أستمع…', tr: new Tracker(Q.words, from, to, { tol: S.strict }) }; peek.clear();
  s.seg = new Segmenter(ears, async (ch, final, pcm) => { if (ses !== s && !s.ending) return; final ? applyFinal(s, await judge(s.tr, ears, ch, pcm), ch) : applyLive(s, s.tr.live(text(ch))); });
  try { s.shut = await (source || openMic)(x => { if (ses === s) { s.seg.push(x); const m = bar.querySelector('.meter i'); if (m) m.style.height = Math.min(100, (s.seg.level || 0) * 600) + '%'; } }); } catch (e) { ses = null; render(); return micError(e); }
  try { s.lock = await navigator.wakeLock?.request('screen'); } catch { }
  go(Q.words[from].pg, from);
}
function follow(s, w) { const i = Math.min(w, s.to); if (Q.words[i].pg !== S.page && tab === 'mushaf') { S.page = Q.words[i].pg; save(); mushaf(); } else show(i); }
function applyLive(s, r) {
  if (r.type !== 'live') return; const ch = [s.tr.pos, ...s.liveSet]; for (const w of r.ok) if (!s.shown.has(w)) { s.shown.add(w); s.liveSet.add(w); ch.push(w); }
  paint(ch); follow(s, r.at); s.msg = 'أستمع…'; sesMsg();
}
function applyFinal(s, r, ch) {
  const old = s.pos ?? s.from;
  if (r.type === 'final') {
    const touched = [old, r.last + 1, ...s.liveSet]; s.liveSet.clear();
    for (const x of r.results) {
      const m = s.marks.get(x.w); touched.push(x.w); s.shown.add(x.w); s.judged.set(x.w, 1);
      if (x.status !== 'ok' || x.extra) { if (!m?.dismissed) s.marks.set(x.w, x); s.history.add(x.w); }
      else if (m && m.status !== 'hint') { m.fixed = true; m.status = 'ok'; delete m.extra; }
    }
    s.pos = s.tr.pos; paint(touched); follow(s, s.tr.pos); const bad = r.results.filter(x => x.status !== 'ok' || x.extra).length;
    s.msg = bad ? (bad === 1 ? 'موضع يحتاج مراجعة' : `${ar(bad)} مواضع تحتاج مراجعة`) : 'أحسنت، تابع'; if (bad) navigator.vibrate?.(120);
    if (r.done && !s.ending) finish();
  } else if (r.type === 'unclear') {
    const h = text(ch); s.msg = 'لم أتبيّن المقطع، أعده';
    if (h.replace(/ /g, '').length >= 14) { const f = find(h, 1, 0.78)[0]; if (f && f.w >= s.from && f.w <= s.to && Math.abs(f.w - s.tr.pos) > 10) { const y = Q.ayat[f.ay]; s.msg = `هذا من ${ref(y)}`; toast(`يبدو أنك انتقلت إلى ${ref(y)}`, 'تابع من هناك', () => { if (ses !== s) return; s.tr.pos = y.w1 + 1 <= s.to ? y.w1 + 1 : y.w0; s.pos = s.tr.pos; follow(s, s.pos); mushaf(true); }); } }
  }
  sesMsg();
}
function sesMsg() { const m = bar.querySelector('.msg'); if (m && ses) m.innerHTML = `${esc(ses.msg)}<small>${ar(ses.judged.size)} كلمة · ${ar([...ses.marks.values()].filter(isBad).length)} للمراجعة</small>`; }
const isBad = m => m.status === 'wrong' || m.status === 'missed' || m.status === 'hint' || !!m.extra;
async function finish() {
  const s = ses; if (!s || s.ending) return; s.ending = true; s.shut?.(); s.lock?.release?.().catch(() => { }); s.msg = 'أراجع آخر ما تلوته…'; sesMsg(); await s.seg.flush().catch(console.error);
  const all = [...s.marks.values()], bad = all.filter(isBad), n = s.judged.size, sec = Math.round((Date.now() - s.t0) / 1000); ses = null; last = s; render();
  if (!n && !bad.length) return toast('لم أسمع تلاوة من هذا الموضع. تأكد من الصفحة ومن الميكروفون.');
  summary(s, bad, n, sec);
}
let last;
// missed words that follow each other in one ayah make one line
function group(l) { const o = []; for (const m of l.sort((x, y) => x.w - y.w)) { const g = o[o.length - 1]; if (g && g[0].status === 'missed' && m.status === 'missed' && m.w === g[1] + 1 && Q.words[m.w].ay === Q.words[g[1]].ay) g[1] = m.w; else o.push([m, m.w]); } return o; }
function summary(s, bad, n, sec) {
  const pages = new Map(); for (const w of s.judged.keys()) { const p = Q.words[w].pg; pages.set(p, (pages.get(p) || 0) + 1); }
  const full = [...pages].filter(([p, c]) => { const [a, b] = pageWords(p); let k = 0; for (let i = a; i <= b; i++) if (!Q.words[i].b) k++; return c >= k * 0.8; }).map(([p]) => p), rateOf = p => 1 - bad.filter(m => Q.words[m.w].pg === p && isBad(m)).length / pages.get(p);
  const draw = b => {
    const cur = bad.filter(isBad), pct = Math.max(0, Math.round(100 * (1 - cur.length / Math.max(1, n)))), add = full.filter(p => !S.mem[p] && s.hide && rateOf(p) >= 0.95);
    b.innerHTML = `<div class="facts"><div><b>${ar(pct)}٪</b><span>إتقان</span></div><div><b>${ar(n)}</b><span>كلمة</span></div><div><b>${ar(cur.length)}</b><span>للمراجعة</span></div></div>
    ${cur.length ? `<h3>مواضع المراجعة</h3><div>${group(cur).map(([m, z]) => `<div class="row"><span class="g"><span class="q">${Q.words.slice(m.w, z + 1).map(w => w.t).join(' ')}</span><small>${esc(ref(ayahOf(m.w)))} · ${m.status === 'missed' ? 'لم تُسمع' : m.status === 'hint' ? 'كشفتها أثناء التلاوة' : m.extra ? 'زيادة: ' + esc(m.extra) : 'سمعت: ' + esc(m.heard)}</small></span><button class="btn2" data-no="${m.w}" data-z="${z}">ليس خطأ</button></div>`).join('')}</div><p class="soft">التنبيه آلي وقد يخطئ، ولا يفحص الحركات ولا أحكام التجويد.</p>` : '<p>لم أجد أخطاء في الكلمات. الحركات والأحكام تُضبط على شيخ.</p>'}
    <div class="btns">${add.length ? `<button class="btn" data-m>أضف ${add.length === 1 ? 'الصفحة' : ar(add.length) + ' صفحات'} إلى المحفوظ</button>` : ''}<button class="${add.length ? 'btn2' : 'btn'}" data-again>${s.test ? 'السؤال التالي' : 'أعد التلاوة'}</button></div>`;
    b.querySelectorAll('[data-no]').forEach(e => e.onclick = () => { for (const m of bad) if (m.w >= +e.dataset.no && m.w <= +e.dataset.z) { m.status = 'ok'; delete m.extra; } draw(b); });
    const m = b.querySelector('[data-m]'); if (m) m.onclick = () => { add.forEach(memorize); toast('أضيفت إلى المحفوظ، وموعد مراجعتها غدًا'); draw(b); };
    b.querySelector('[data-again]').onclick = () => { close(); s.test ? ask() : start({ from: s.from, to: s.to, hidden: s.hide }); };
  };
  onClose = () => { // recorded once the false alarms have been removed
    const cur = bad.filter(isBad); for (const m of cur) S.mistakes.push({ w: m.w, type: m.status === 'ok' ? 'extra' : m.status, heard: m.extra || m.heard || '', at: day() }); S.mistakes = S.mistakes.slice(-3000);
    full.forEach(p => { if (s.hide) reviewed(p, rateOf(p)); S.goals.forEach(g => { if (p >= g.from && p <= g.to) g.done[p] ??= day(); }); }); if (s.test) S.tests.push({ at: day(), ok: n - Math.min(n, cur.length), of: n }); log({ sec, words: n, bad: cur.length }); if (!ses) render();
  };
  open(s.test ? 'نتيجة السؤال' : 'نتيجة التلاوة', '', draw);
}

// ---------- listening ----------
const player = new Player({
  state: () => { if (!player.playing) { const o = playAy; playAy = -1; repaintAyah(o); } if (tab === 'mushaf') tools(); },
  ayah: a => { const o = playAy; playAy = a; const w = Q.ayat[a].w0; if (tab === 'mushaf' && Q.words[w].pg !== S.page) { S.page = Q.words[w].pg; save(); mushaf(); } else { repaintAyah(o); repaintAyah(a); show(w); } if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: ref(Q.ayat[a]), artist: RECITERS.find(r => r[0] === S.reciter)[1] }); tools(); },
  error: e => toast(e?.message?.startsWith('timing') ? 'لا يتوفر توقيت هذه السورة لهذا القارئ. اختر قارئًا آخر.' : 'تعذر تشغيل التلاوة. تحقق من الاتصال أو اختر قارئًا آخر.')
});
function repaintAyah(a) { if (a >= 0 && tab === 'mushaf') { const y = Q.ayat[a], l = []; for (let i = y.w0; i <= y.w1; i++) l.push(i); paint(l); } }
function play(from, to, o = {}) { if (ses) return; Object.assign(lastPlay, o); player.play({ read: S.reciter, from, to, ...lastPlay }); }
function playSheet() {
  const [a, b] = pageWords(S.page), A = Q.words[a].ay, B = Q.words[b].ay, y = Q.ayat[A], opt = (v, c, f) => v.map(x => `<option value="${x}" ${x === c ? 'selected' : ''}>${f(x)}</option>`).join('');
  const range = (s, sel) => { let h = ''; for (let i = Q.suraStart[s]; i <= suraEnd(s); i++) h += `<option value="${i}" ${i === sel ? 'selected' : ''}>${ar(Q.ayat[i].n)}</option>`; return h; };
  open('الاستماع والتكرار', `<label class="field"><span>القارئ</span><select id="r">${RECITERS.map(r => `<option value="${r[0]}" ${r[0] === S.reciter ? 'selected' : ''}>${r[1]}</option>`).join('')}</select></label>
  <label class="field"><span>السورة</span><select id="s">${suraOpts(y.s)}</select></label><label class="field"><span>من الآية</span><select id="f">${range(y.s, A)}</select></label><label class="field"><span>إلى الآية</span><select id="t">${range(y.s, Q.ayat[B].s === y.s ? B : suraEnd(y.s))}</select></label>
  <label class="field"><span>تكرار كل آية</span><select id="e">${opt([1, 2, 3, 5, 7, 10, 20], lastPlay.each, x => ar(x))}</select></label><label class="field"><span>تكرار المقطع كله</span><select id="l">${opt([1, 2, 3, 5, 10, 0], lastPlay.loops, x => x ? ar(x) : 'دون توقف')}</select></label>
  <label class="field"><span>سكتة بعد كل آية</span><select id="g">${opt([0, 2, 5, 10], lastPlay.gap, x => x ? ar(x) + ' ثوانٍ' : 'بلا')}</select></label><label class="field"><span>السرعة</span><select id="v">${opt([0.75, 1, 1.25, 1.5], lastPlay.rate, x => ar(x).replace('.', '٫'))}</select></label><button class="btn wide">استمع</button>`, b => {
    const v = i => +b.querySelector('#' + i).value; b.querySelector('#s').onchange = () => { const s = v('s'); b.querySelector('#f').innerHTML = range(s, Q.suraStart[s]); b.querySelector('#t').innerHTML = range(s, suraEnd(s)); };
    b.querySelector('.btn').onclick = () => { S.reciter = v('r'); save(); const f = v('f'), t = Math.max(f, v('t')), o = { each: v('e'), loops: v('l'), gap: v('g'), rate: v('v') }; close(); play(f, t, o); };
  });
}

// ---------- bottom tools ----------
function tools() {
  if (tab !== 'mushaf') { bar.innerHTML = ''; return; }
  if (ses) { bar.innerHTML = `<div class="live-row"><div class="meter" aria-hidden="true"><i></i></div><div class="msg" aria-live="polite"></div><button class="mic on">${ic('stop')} أنهِ</button></div>`; bar.querySelector('.mic').onclick = finish; return sesMsg(); }
  if (player.playing) { bar.innerHTML = `<div class="live-row"><button class="btn2 icon" data-t aria-label="${player.paused ? 'متابعة' : 'إيقاف مؤقت'}">${ic(player.paused ? 'play' : 'pause')}</button><div class="msg">${playAy >= 0 ? esc(ref(Q.ayat[playAy])) : 'جارٍ التحميل…'}<small>${RECITERS.find(r => r[0] === player.read)?.[1] || ''}</small></div><button class="btn2 icon" data-s aria-label="إيقاف">${ic('stop')}</button></div>`; bar.querySelector('[data-t]').onclick = () => player.toggle(); bar.querySelector('[data-s]').onclick = () => player.stop(); return; }
  bar.innerHTML = `${prep === null ? '' : `<div class="prep" data-prep role="status"><b>${prepText()}</b><small>مرة واحدة فقط، نحو ${ar(33)} ميغابايت. أبقِ التطبيق مفتوحًا.</small><div class="track"><i style="width:${prep * 100}%"></i></div></div>`}<div class="tools"><button class="side" id="hd" aria-pressed="${hide}">${ic(hide ? 'eyeoff' : 'eye')}${hide ? 'مخفي' : 'إخفاء'}</button><button class="mic" id="mc">${ic('mic')} اتلُ</button><button class="side" id="pl">${ic('play')}استماع</button></div>`;
  $('#hd').onclick = () => { hide = !hide; peek.clear(); mushaf(true); tools(); if (hide) toast('اضغط كلمة لكشفها، أو اتلُ لتظهر الكلمات'); }; $('#mc').onclick = () => start({}); $('#pl').onclick = playSheet;
}

// ---------- plan ----------
const KIND = { hifz: 'حفظ جديد', muraja: 'مراجعة', tilawa: 'تلاوة' };
function todayPages(g) { const t = day(), did = Object.entries(g.done).filter(([, d]) => d === t).map(([p]) => +p), rest = []; for (let p = g.from; p <= g.to; p++) if (!g.done[p]) rest.push(p); const need = Math.max(1, Math.round(g.per)); return { did, todo: rest.slice(0, Math.max(0, need - did.length)), rest: rest.length }; }
function plan() {
  const due = duePages();
  view.innerHTML = `<div class="wrap"><h1>خطة اليوم</h1>
  <section><h2>مراجعة المحفوظ</h2>${due.length ? due.slice(0, 20).map(p => `<button class="row" data-h="${p}"><span class="num">${ar(p)}</span><span class="g">${esc(pageSura(p))}<small>آخر إتقان ${ar(Math.round(S.mem[p].rate * 100))}٪</small></span><span class="soft">اتلُ غيبًا</span></button>`).join('') : `<p class="soft">${Object.keys(S.mem).length ? 'لا مراجعة مستحقة اليوم.' : 'حدّد ما تحفظه من «تقدمي» لتبدأ جدولة المراجعة.'}</p>`}</section>
  ${S.goals.map(g => { const t = todayPages(g), n = g.to - g.from + 1, d = n - t.rest; return `<section><h2>${KIND[g.kind]}: ${ar(g.from)}–${ar(g.to)}</h2><p class="soft">${ar(d)} من ${ar(n)} صفحة${t.rest ? ` · تنتهي بعد ${ar(Math.ceil(t.rest / Math.max(1, Math.round(g.per))))} يوم` : ' · اكتمل الهدف'}</p><div class="track"><i style="width:${100 * d / n}%"></i></div>${t.todo.map(p => `<div class="row"><button class="g btn2" data-o="${p}">${esc(pageSura(p))} · صفحة ${ar(p)}</button><button class="btn" data-d="${g.id}:${p}">تمّت</button></div>`).join('') || (t.rest ? '<p>أتممت ورد اليوم.</p>' : '')}<button class="danger" data-del="${g.id}">حذف الهدف</button></section>`; }).join('')}
  <div class="btns"><button class="btn" data-new>هدف جديد</button></div></div>`;
  view.querySelector('.wrap').onclick = e => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.h) { hide = true; peek.clear(); go(+d.h); } if (d.o) go(+d.o); if ('new' in d) goalSheet();
    if (d.d) { const [id, p] = d.d.split(':').map(Number), g = S.goals.find(x => x.id === id); g.done[p] = day(); if (g.kind === 'hifz') memorize(p); if (g.kind === 'muraja' && S.mem[p]) reviewed(p, S.mem[p].rate); save(); plan(); }
    if (d.del) { const g = S.goals.find(x => x.id === +d.del); S.goals = S.goals.filter(x => x !== g); save(); plan(); toast('حُذف الهدف', 'تراجع', () => { S.goals.push(g); save(); if (tab === 'plan') plan(); }); }
  };
}
function goalSheet() {
  open('هدف جديد', `<label class="field"><span>النوع</span><select id="k">${Object.entries(KIND).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label><label class="field"><span>من سورة</span><select id="a">${suraOpts(ayahOf(Q.pageStart[S.page]).s)}</select></label><label class="field"><span>إلى نهاية سورة</span><select id="b">${suraOpts(ayahOf(Q.pageStart[S.page]).s)}</select></label><label class="field"><span>صفحات كل يوم</span><input id="n" type="number" inputmode="numeric" min="1" max="100" value="1"></label><p class="soft" data-s></p><button class="btn wide">أنشئ الهدف</button>`, b => {
    const g = () => { const v = i => b.querySelector('#' + i).value, x = +v('a'), y = Math.max(x, +v('b')), from = suraPage(x), to = Q.words[Q.ayat[suraEnd(y)].w1].pg, per = Math.min(100, Math.max(1, Math.round(+v('n')) || 1)); return { id: Date.now(), kind: v('k'), from, to, per, start: day(), done: {} }; };
    const upd = () => { const x = g(), n = x.to - x.from + 1, d = Math.ceil(n / x.per); b.querySelector('[data-s]').textContent = `${ar(n)} صفحة، تنتهي في ${new Date(plus(d - 1) + 'T12:00').toLocaleDateString('ar-MA', { day: 'numeric', month: 'long', year: 'numeric' })}`; }; b.oninput = upd; upd();
    b.querySelector('.btn').onclick = () => { S.goals.push(g()); save(); close(); tab = 'plan'; render(); };
  });
}

// ---------- test ----------
let scope = { k: 'mem', v: 30, n: 3 };
function testTab() {
  view.innerHTML = `<div class="wrap"><h1>اختبر حفظك</h1><p class="soft">تظهر لك آية من موضع عشوائي، فتكمل ما بعدها غيبًا.</p><label class="field"><span>من أين؟</span><select id="k"><option value="mem">من محفوظي</option><option value="sura">سورة</option><option value="juz">جزء</option></select></label><label class="field" id="vf"><span id="vl"></span><select id="v"></select></label><label class="field"><span>عدد الآيات المطلوبة</span><select id="n">${[1, 2, 3, 5, 10].map(x => `<option ${x === scope.n ? 'selected' : ''} value="${x}">${ar(x)}</option>`).join('')}</select></label><button class="btn wide" id="go">ابدأ الاختبار</button>
  ${S.tests.length ? `<section><h2>آخر الاختبارات</h2>${S.tests.slice(-6).reverse().map(t => `<div class="row"><span class="g">${ar(t.at.split('-').reverse().join('/'))}</span><b>${ar(Math.round(100 * t.ok / Math.max(1, t.of)))}٪</b></div>`).join('')}</section>` : ''}</div>`;
  const k = $('#k'), v = $('#v'); k.value = scope.k;
  const fill = () => { $('#vf').hidden = k.value === 'mem'; $('#vl').textContent = k.value === 'juz' ? 'الجزء' : 'السورة'; v.innerHTML = k.value === 'juz' ? Array.from({ length: 30 }, (_, i) => `<option value="${i + 1}">${ar(i + 1)}</option>`).join('') : suraOpts(); if (k.value === scope.k) v.value = scope.v; }; k.onchange = fill; fill();
  $('#go').onclick = () => { scope = { k: k.value, v: +v.value, n: +$('#n').value }; ask(); };
}
function ask() {
  const ok = Q.ayat.map((y, i) => i).filter(i => { const y = Q.ayat[i]; if (i >= suraEnd(y.s)) return false; return scope.k === 'mem' ? S.mem[Q.words[y.w0].pg] && S.mem[Q.words[Q.ayat[i + 1].w1].pg] : scope.k === 'juz' ? y.juz === scope.v : y.s === scope.v; });
  if (!ok.length) return toast(scope.k === 'mem' ? 'لا توجد صفحات محفوظة بعد. حدّدها من «تقدمي»، أو اختبر نفسك في سورة.' : 'اختر سورة أطول.');
  const i = ok[Math.floor(Math.random() * ok.length)], y = Q.ayat[i], end = Math.min(suraEnd(y.s), i + scope.n);
  open('أكمل بعد هذه الآية', `<p class="q">${Q.words.slice(y.w0, y.w1 + 1).map(w => w.t).join(' ')}</p><p class="soft">أكمل ${ar(end - i)} ${end - i > 2 && end - i < 11 ? 'آيات' : 'آية'}</p><div class="btns"><button class="btn" data-r>${ic('mic').replace('<svg', '<svg style="display:inline-block;vertical-align:middle"')} أكمل التلاوة</button><button class="btn2" data-n>سؤال آخر</button></div>`, b => { b.querySelector('[data-r]').onclick = () => { close(); start({ from: Q.ayat[i + 1].w0, to: Q.ayat[end].w1, hidden: true, test: true }); }; b.querySelector('[data-n]').onclick = () => { close(); ask(); }; });
}

// ---------- progress ----------
function progress() {
  const mem = Object.keys(S.mem).length, d7 = Array.from({ length: 7 }, (_, i) => S.days[plus(-i)]).filter(Boolean), sec = d7.reduce((a, d) => a + d.sec, 0), off = (new Date().getDay() + 1) % 7; let heat = '';
  for (let i = 7 * 17 + off; i >= 0; i--) { const k = plus(-i), d = S.days[k], m = d ? d.sec / 60 : 0; heat += `<i class="${d ? m >= 20 ? 'l3' : m >= 7 ? 'l2' : 'l1' : ''}" title="${k}"></i>`; }
  const cnt = new Map(); for (const m of S.mistakes) cnt.set(m.w, (cnt.get(m.w) || 0) + 1); const weak = [...cnt].sort((a, b) => b[1] - a[1]).slice(0, 12);
  const su = Q.names.map((n, i) => { const s = i + 1, a = suraPage(s), b = Q.words[Q.ayat[suraEnd(s)].w1].pg, ps = []; for (let p = a; p <= b; p++) if (S.mem[p]) ps.push(S.mem[p].rate); return { n, a, k: ps.length, of: b - a + 1, r: ps.reduce((x, y) => x + y, 0) / (ps.length || 1) }; }).filter(x => x.k);
  view.innerHTML = `<div class="wrap"><h1>تقدمي</h1><div class="facts"><div><b>${ar(streak())}</b><span>أيام متتالية</span></div><div><b>${mins(sec)}</b><span>دقيقة هذا الأسبوع</span></div><div><b>${ar(mem)}</b><span>صفحة محفوظة</span></div></div>
  <div class="heat" role="img" aria-label="أيام التلاوة في آخر أربعة أشهر">${heat}</div>
  <section><h2>كلمات تتكرر فيها الأخطاء</h2>${weak.map(([w, c]) => `<button class="row" data-w0="${w}"><span class="g"><span class="q">${Q.words[w].t}</span><small>${esc(ref(ayahOf(w)))}</small></span><span class="badt">${ar(c)}</span></button>`).join('') || '<p class="soft">تظهر هنا بعد أول تلاوة تسمعها منك.</p>'}</section>
  ${su.length ? `<section><h2>قوة الحفظ في السور</h2>${su.sort((a, b) => a.r - b.r).slice(0, 30).map(x => `<div class="row"><span class="g">${esc(x.n)}<small>${ar(x.k)} من ${ar(x.of)} صفحة</small><div class="track"><i style="width:${Math.round(x.r * 100)}%"></i></div></span><b>${ar(Math.round(x.r * 100))}٪</b></div>`).join('')}</section>` : ''}
  <section><h2>صفحات محفوظي</h2><p class="soft">اضغط الصفحة التي تحفظها. اللون الذهبي يعني أن مراجعتها حلّت.</p><div class="btns"><label class="field" style="flex:1"><select id="ms" aria-label="سورة">${suraOpts()}</select></label><button class="btn2" id="ma">أحفظ هذه السورة</button></div><div class="map" style="margin-top:12px">${Array.from({ length: 604 }, (_, i) => { const p = i + 1, m = S.mem[p]; return `<button data-p="${p}" aria-pressed="${!!m}" class="${m ? m.due <= day() ? 'd' : 'm' : ''}">${ar(p)}</button>`; }).join('')}</div></section></div>`;
  view.querySelector('.map').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; const p = +b.dataset.p; S.mem[p] ? forget(p) : memorize(p); b.className = S.mem[p] ? 'm' : ''; b.setAttribute('aria-pressed', !!S.mem[p]); };
  $('#ma').onclick = () => { const s = +$('#ms').value, b = Q.words[Q.ayat[suraEnd(s)].w1].pg; for (let p = suraPage(s); p <= b; p++) memorize(p); const y = view.scrollTop; progress(); view.scrollTop = y; toast(`أضيفت ${Q.names[s - 1]} إلى المحفوظ`); };
  view.querySelectorAll('[data-w0]').forEach(b => b.onclick = () => { const w = +b.dataset.w0; hide = false; go(Q.words[w].pg, w); });
}

// ---------- settings ----------
function settings() {
  const o = (l, c) => l.map(([v, n]) => `<option value="${v}" ${v == c ? 'selected' : ''}>${n}</option>`).join('');
  open('الإعدادات', `<label class="field"><span>حجم الخط</span><input id="z" type="range" min="0.8" max="1.4" step="0.05" value="${S.size}"></label><label class="field"><span>المظهر</span><select id="th">${o([['auto', 'حسب الجهاز'], ['light', 'فاتح'], ['dark', 'داكن']], S.theme)}</select></label><label class="field"><span>دقة التنبيه على الأخطاء</span><select id="st">${o([[0.26, 'دقيق'], [0.34, 'متوسط'], [0.5, 'متساهل']], S.strict)}</select></label><label class="field"><span>القارئ</span><select id="rc">${o(RECITERS, S.reciter)}</select></label>
  <div class="btns"><button class="btn2" id="ex">احفظ نسخة من بياناتي</button><button class="btn2" id="im">استرجع نسخة</button></div><input type="file" id="fi" accept=".json,application/json" hidden>
  <section><h2>التثبيت على الهاتف</h2>${installed() ? '<p>التطبيق مثبت على هذا الجهاز.</p>' : '<button class="btn2" id="in2">ثبّت التطبيق</button>'}</section>
  <section><h2>عن التطبيق</h2><p>النص برواية ورش عن نافع بالعدّ المدني، من بيانات منسوبة إلى مجمع الملك فهد لطباعة المصحف الشريف. التلاوات تُبث من mp3quran.net. التعرف على التلاوة يعمل على جهازك بنموذج quran-asr-small، ولا يُرسل صوتك إلى أي مكان.</p><p class="soft">التنبيه يخص الكلمات فقط. الحركات وأحكام طريق الأزرق تُؤخذ من شيخ متقن.</p></section>`, b => {
    const f = i => b.querySelector('#' + i); if (f('in2')) f('in2').onclick = () => { close(); install(); }; f('z').oninput = e => { S.size = +e.target.value; save(); $('.page')?.style.setProperty('--size', S.size); }; f('th').onchange = e => { S.theme = e.target.value; save(); theme(); }; f('st').onchange = e => { S.strict = +e.target.value; save(); }; f('rc').onchange = e => { S.reciter = +e.target.value; save(); };
    f('ex').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportData()], { type: 'application/json' })); a.download = `warsh-${day()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }; f('im').onclick = () => f('fi').click();
    f('fi').onchange = async e => { try { const t = await e.target.files[0].text(); if (!confirm('ستحل النسخة محل بياناتك الحالية في هذا الجهاز. هل تتابع؟')) return; importData(t); close(); theme(); render(); toast('استُرجعت بياناتك'); } catch { toast('هذا الملف ليس نسخة من بيانات التطبيق.'); } };
  });
}
const dark = matchMedia('(prefers-color-scheme:dark)'); function theme() { document.documentElement.dataset.theme = S.theme === 'auto' ? dark.matches ? 'dark' : 'light' : S.theme; } dark.onchange = theme;

const TABS = { mushaf: ['book', 'المصحف', mushaf], plan: ['plan', 'خطتي', plan], test: ['test', 'اختبار', testTab], progress: ['stats', 'تقدمي', progress] };
function render() {
  nav.innerHTML = Object.entries(TABS).map(([k, [i, n]]) => `<button data-t="${k}" ${k === tab ? 'aria-current="page"' : ''}>${ic(i)}${n}</button>`).join(''); nav.hidden = !!ses; view.scrollTop = 0; TABS[tab][2](); tools();
}
nav.onclick = e => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; if (tab !== 'mushaf') player.stop(); render(); } };

theme();
try { await loadQuran(); await Promise.race([document.fonts.load('24px Warsh', 'ورش'), new Promise(r => setTimeout(r, 4000))]); render(); } catch (e) { console.error(e); view.innerHTML = '<p class="boot">تعذر فتح المصحف. تحقق من الاتصال ثم أعد تحميل الصفحة.</p>'; }
if (location.hostname === 'localhost') window.APP = { start, finish, find, ears, Q, S, player, play, get ses() { return ses; }, get last() { return last; } };
if ('serviceWorker' in navigator && (location.hostname !== 'localhost' || location.search.includes('sw'))) navigator.serviceWorker.register('sw.js').catch(console.error);
navigator.storage?.persist?.();
// on Wi-Fi the speech files come by themselves, so that the first recitation starts at once
{ const c = navigator.connection; if (c && !c.saveData && (c.type === 'wifi' || c.type === 'ethernet')) setTimeout(() => { if (prep === null && !ears.ready) prepare(); }, 2500); }
