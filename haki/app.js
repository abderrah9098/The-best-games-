const $ = id => document.getElementById(id);
const VOICES = [['F1', 'سلمى', 'متوسطة'], ['F2', 'ياسمين', 'رفيعة'], ['F3', 'ليلى', 'متأنية'], ['F4', 'نور', 'سريعة'], ['F5', 'هدى', 'منخفضة'], ['M1', 'آدم', 'رفيع'], ['M4', 'يوسف', 'متوسط'], ['M3', 'سامي', 'سريع'], ['M2', 'كريم', 'عميق'], ['M5', 'عمر', 'عميق جدًا']];
const LANGS = [['ar', 'عربية ودارجة'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['de', 'Deutsch'], ['it', 'Italiano'], ['pt', 'Português'], ['tr', 'Türkçe'], ['nl', 'Nederlands'], ['ru', 'Русский'], ['uk', 'Українська'], ['pl', 'Polski'], ['ro', 'Română'], ['id', 'Bahasa Indonesia'], ['vi', 'Tiếng Việt'], ['hi', 'हिन्दी'], ['ja', '日本語'], ['ko', '한국어']];
const EXAMPLE = 'السلام عليكم، مرحبًا بكم في قناتنا. اليوم سنحكي قصة مباراة لن ينساها أحد: في عام 2022، فازت السعودية على الأرجنتين بعد 36 مباراة بلا هزيمة!';
const mem = { get: (k, d) => { try { return localStorage.getItem('haki.' + k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('haki.' + k, v); } catch { /* private mode */ } } };

/* ---------- form ---------- */
$('voices').innerHTML = VOICES.map(([id, n, d]) => `<label class="voice"><input type="radio" name="voice" value="${id}"><span>${n}<small>${d}</small></span></label>`).join('');
$('lang').innerHTML = LANGS.map(([id, n]) => `<option value="${id}">${n}</option>`).join('');
(document.querySelector(`[name=voice][value="${mem.get('voice', 'M2')}"]`) || document.querySelector('[name=voice]')).checked = true;
$('lang').value = mem.get('lang', 'ar'); if (!$('lang').value) $('lang').value = 'ar';
$('speed').value = mem.get('speed', 1.05); $('text').value = mem.get('text', '');
if (mem.get('ready', '')) $('note').hidden = true;
const showCount = () => { $('count').textContent = `${$('text').value.length} / 5000`; };
const showSpeed = () => { const v = +$('speed').value; $('speedOut').textContent = v < .95 ? 'بطيئة' : v <= 1.1 ? 'عادية' : v <= 1.25 ? 'سريعة' : 'سريعة جدًا'; };
showCount(); showSpeed();
const sample = new Audio(); let sampling;
const stopSample = () => { sample.pause(); sampling && sampling.classList.remove('on'); };
sample.onended = stopSample;
$('voices').addEventListener('change', e => {
  mem.set('voice', e.target.value); stopSample(); audio.pause();
  if (e.target.value.startsWith('c:')) return;
  sampling = e.target.closest('.voice'); sampling.classList.add('on'); sample.src = `samples/${e.target.value}.mp3`; sample.play().catch(stopSample);
});
$('lang').onchange = () => mem.set('lang', $('lang').value);
$('speed').oninput = () => { showSpeed(); mem.set('speed', $('speed').value); };
$('text').oninput = () => { showCount(); mem.set('text', $('text').value); guessLang(); };
$('example').onclick = () => { $('text').value = EXAMPLE; $('lang').value = 'ar'; $('text').oninput(); $('text').focus(); };
// Reading Arabic letters with an English voice (or the reverse) gives nonsense, so follow the script.
function guessLang() {
  const t = $('text').value, ar = (t.match(/[\u0621-\u064A]/g) || []).length, la = (t.match(/[A-Za-z]/g) || []).length;
  if (ar > 8 && ar > la * 2) $('lang').value = 'ar';
  else if (la > 12 && la > ar * 2 && $('lang').value === 'ar') $('lang').value = /[éèêàçùœ]|\b(le|la|les|des|est|une|dans|pour|vous|nous)\b/i.test(t) ? 'fr' : 'en';
}

/* ---------- generate ---------- */
let worker, busy = false, ask;
function engine() {
  if (worker) return worker;
  worker = new Worker('worker.js');
  worker.onmessage = ({ data: m }) => {
    if (!busy) return;
    if (m.type === 'download') progress(m.loaded / m.total, `تحميل محرك الصوت: ${Math.round(m.loaded / 1e6)} من ${Math.round(m.total / 1e6)} ميغا`);
    else if (m.type === 'progress') { if (!ask.voice.startsWith('c:')) { mem.set('ready', 1); $('note').hidden = true; } progress(m.value, m.count > 1 ? `الجملة ${m.index + 1} من ${m.count}` : 'جارٍ التحويل'); }
    else if (m.type === 'done') { finish(); const rec = { ...ask, mp3: m.mp3, words: m.words, bars: m.bars, duration: m.duration, at: Date.now() }; show(rec, true); saveRec(rec); }
    else if (m.type === 'error') { finish(); console.error(m.detail); if (m.code !== 'empty') { worker.terminate(); worker = null; } fail(m.code); }
  };
  worker.onerror = e => { console.error(e.message); finish(); worker = null; fail('engine'); };
  return worker;
}
const ERR = {
  code: 'رمز الدخول لم يعد صالحًا. افتح «انسخ صوتك» وسجّل الدخول من جديد.',
  voice: 'تسجيل صوتك غير واضح أو قصير. أعد التسجيل من «انسخ صوتك».',
  quota: 'انتهت الحصة المجانية لنسخ الصوت اليوم. جرّب غدًا، أو اختر صوتًا آخر.',
  server: 'سيرفر نسخ الصوت لا يجيب الآن. جرّب بعد قليل، أو اختر صوتًا آخر.',
  empty: 'اكتب نصًا فيه كلمات أولًا.',
  network: 'انقطع تحميل محرك الصوت. تأكد من الإنترنت ثم اضغط «حوّل إلى صوت» مرة أخرى.',
  engine: 'لم يستطع جهازك تشغيل محرك الصوت. أغلق التطبيقات الأخرى، أو جرّب متصفح Chrome محدّثًا.'
};
const fail = (c, text) => { $('err').textContent = text || ERR[c] || ERR.engine; $('err').hidden = false; };
function progress(v, label) { const p = Math.round(v * 100); $('fill').style.width = p + '%'; $('fill').parentNode.setAttribute('aria-valuenow', p); if ($('workText').textContent !== label) $('workText').textContent = label; }
function finish() { busy = false; $('go').disabled = false; $('work').hidden = true; lock && lock.release().catch(() => {}); lock = null; }
let lock;
$('form').onsubmit = async e => {
  e.preventDefault(); if (busy) return;
  $('err').hidden = true; stopSample(); audio.pause();
  const text = $('text').value.trim(); if (!text) { fail('empty'); $('text').focus(); return; }
  busy = true; $('go').disabled = true; $('work').hidden = false; progress(0, 'جارٍ التحضير');
  ask = { text, lang: $('lang').value, voice: document.querySelector('[name=voice]:checked').value, speed: +$('speed').value };
  if (ask.voice.startsWith('c:')) speakClone(ask); else engine().postMessage({ type: 'speak', ...ask });
  try { lock = await navigator.wakeLock.request('screen'); if (!busy) finish(); } catch { /* optional */ }
};
$('cancel').onclick = () => { finish(); worker && worker.terminate(); worker = null; };

/* ---------- player ---------- */
const audio = new Audio(); let cur, urls = [], spans = [], raf;
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function show(rec, scroll) {
  urls.forEach(URL.revokeObjectURL); audio.pause(); cur = rec;
  const mp3 = URL.createObjectURL(rec.mp3), srt = URL.createObjectURL(new Blob(['\ufeff' + HakiText.srt(rec.words)], { type: 'application/x-subrip' })); urls = [mp3, srt];
  audio.src = mp3;
  const name = 'haki-' + new Date(rec.at).toISOString().slice(0, 16).replace(/[-:T]/g, '');
  $('mp3').href = mp3; $('mp3').download = name + '.mp3'; $('srt').href = srt; $('srt').download = name + '.srt';
  $('words').replaceChildren(...rec.words.flatMap(w => { const s = document.createElement('span'); s.textContent = w.w; s.onclick = () => { audio.currentTime = w.s; audio.play(); }; return [s, ' ']; }));
  spans = [...$('words').children]; $('result').hidden = false; $('wave').setAttribute('aria-valuemax', Math.round(rec.duration));
  ad(); draw(); if (scroll) $('result').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth', block: 'nearest' });
}
// Inside the Android app links to blobs cannot download, so hand the file to the app.
if (self.HakiApp) for (const id of ['mp3', 'srt']) $(id).onclick = async e => {
  e.preventDefault(); const a = e.currentTarget, blob = await (await fetch(a.href)).blob(), r = new FileReader();
  r.onload = () => HakiApp.save(a.download, id === 'mp3' ? 'audio/mpeg' : 'application/x-subrip', r.result.slice(r.result.indexOf(',') + 1)); r.readAsDataURL(blob);
};
let last = -2;
function draw() {
  if (!cur) return; const c = $('wave'), r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight; if (!w) return;
  if (c.width !== Math.round(w * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  const g = c.getContext('2d'), n = Math.min(cur.bars.length, Math.floor(w / 5)), step = w / n, max = Math.max(...cur.bars, .01), done = audio.currentTime / cur.duration;
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  for (let i = 0; i < n; i++) { const v = cur.bars[Math.floor(i * cur.bars.length / n)] / max, bh = Math.max(3, v * h * .92); g.fillStyle = i / n < done ? '#FFCB2E' : '#8E82F0'; g.beginPath(); g.roundRect(i * step, (h - bh) / 2, step * .6, bh, 2); g.fill(); }
  $('clock').textContent = clock(audio.paused && !audio.currentTime ? cur.duration : audio.currentTime);
  c.setAttribute('aria-valuenow', Math.round(audio.currentTime)); c.setAttribute('aria-valuetext', clock(audio.currentTime));
  const t = audio.currentTime, k = t ? cur.words.findLastIndex(x => x.s <= t) : -1;
  if (k !== last || !spans[0]) { spans.forEach((s, i) => { s.className = i < k ? 'said' : i === k ? 'now' : ''; }); last = k; const s = spans[k]; if (s) { const b = $('words'); if (s.offsetTop - b.offsetTop < b.scrollTop || s.offsetTop - b.offsetTop + s.offsetHeight > b.scrollTop + b.clientHeight) b.scrollTop = s.offsetTop - b.offsetTop - 20; } }
}
const loop = () => { draw(); if (!audio.paused) raf = requestAnimationFrame(loop); };
audio.onplay = () => { stopSample(); $('playIcon').setAttribute('d', 'M6 4h4v16H6zM14 4h4v16h-4z'); $('play').setAttribute('aria-label', 'إيقاف مؤقت'); cancelAnimationFrame(raf); loop(); };
audio.onpause = audio.onended = () => { $('playIcon').setAttribute('d', 'M7 4l14 8-14 8z'); $('play').setAttribute('aria-label', 'تشغيل'); draw(); };
audio.onseeked = draw;
$('play').onclick = () => audio.paused ? audio.play() : audio.pause();
const seek = e => { const b = $('wave').getBoundingClientRect(); audio.currentTime = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width)) * cur.duration; };
$('wave').onpointerdown = e => { $('wave').setPointerCapture(e.pointerId); seek(e); }; $('wave').onpointermove = e => { if (e.buttons) seek(e); };
$('wave').onkeydown = e => { const d = { ArrowRight: 2, ArrowLeft: -2 }[e.key]; if (d) { e.preventDefault(); audio.currentTime = Math.max(0, Math.min(cur.duration, audio.currentTime + d)); } };
addEventListener('resize', draw);

/* ---------- recent recordings, on this device only ---------- */
const db = new Promise((ok, no) => { try { const r = indexedDB.open('haki', 1); r.onupgradeneeded = () => r.result.createObjectStore('rec', { keyPath: 'at' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); } catch (e) { no(e); } });
const tx = async (mode, fn) => { const d = await db; return new Promise((ok, no) => { const r = fn(d.transaction('rec', mode).objectStore('rec')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); };
async function saveRec(rec) { try { await tx('readwrite', s => s.put(rec)); const keys = await tx('readonly', s => s.getAllKeys()); for (const k of keys.slice(0, -10)) await tx('readwrite', s => s.delete(k)); list(); } catch { /* storage unavailable */ } }
async function list() {
  let all = []; try { all = (await tx('readonly', s => s.getAll())).reverse(); } catch { /* storage unavailable */ }
  $('past').hidden = !all.length;
  $('list').replaceChildren(...all.map(r => {
    const li = document.createElement('li'), a = document.createElement('button'), x = document.createElement('button');
    a.className = 'open'; a.dir = 'auto'; a.textContent = `${clock(r.duration)}  ${r.text.slice(0, 80)}`; a.onclick = () => show(r, true);
    x.className = 'del'; x.textContent = 'حذف'; x.setAttribute('aria-label', 'حذف: ' + r.text.slice(0, 30)); x.onclick = async () => { await tx('readwrite', s => s.delete(r.at)); list(); };
    li.append(a, x); return li;
  }));
}
list();

/* ---------- ads: nothing is loaded until config.js is filled in ---------- */
let adDone = false;
function ad() {
  const { adsenseClient: c, adsenseSlot: s } = self.HAKI_CONFIG || {}; if (adDone || !c || !s || self.HakiApp) return; /* AdSense is for websites; apps need AdMob */ adDone = true;
  const el = document.createElement('script'); el.async = true; el.crossOrigin = 'anonymous'; el.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + encodeURIComponent(c); document.head.append(el);
  const ins = document.createElement('ins'); ins.className = 'adsbygoogle'; ins.style.display = 'block'; Object.assign(ins.dataset, { adClient: c, adSlot: s, adFormat: 'auto', fullWidthResponsive: 'true' }); $('ad').append(ins); $('ad').hidden = false; (self.adsbygoogle = self.adsbygoogle || []).push({});
}
if (self.HAKI_CONFIG && HAKI_CONFIG.cloning) { const s = document.createElement('script'); s.src = 'remote.js'; s.onload = () => { const c = document.createElement('script'); c.src = 'clone.js'; document.body.append(c); }; document.body.append(s); }
if ('serviceWorker' in navigator && location.protocol === 'https:' && !self.HakiApp) navigator.serviceWorker.register('sw.js');
