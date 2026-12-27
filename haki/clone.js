// "Your voice" feature. Everything happens on this device: the recording is turned into 256 numbers
// that describe the tone of the voice, and only those are kept.
const LEAST = 7, MOST = 30; // seconds
// Read aloud and live, so the recording itself carries the person's consent.
const PASSAGE = 'هاد الصوت ديالي، وأنا موافق على النسخ ديالو فتطبيق حكي. اليوم الجو زوين، وكنقرا هاد النص بصوتي الطبيعي وبلا زربة. خرجت فالصباح للسوق، وشريت الخبز والزيتون، ورجعت للدار فرحان.';

document.body.insertAdjacentHTML('beforeend', `<dialog id="clone" aria-labelledby="cloneTitle">
  <div class="head"><h2 id="cloneTitle">انسخ صوتك</h2><button type="button" class="link" id="cloneClose">إغلاق</button></div>
  <form id="cloneForm">
    <ul class="mine" id="mine"></ul>
    <p>اقرأ هذا النص كما هو، بصوتك الطبيعي وفي مكان هادئ:</p>
    <p class="script">${PASSAGE}</p>
    <button type="button" class="rec" id="rec">ابدأ التسجيل</button>
    <audio id="heard" controls hidden></audio>
    <label class="field">اسم الصوت<input id="cloneName" maxlength="20" value="صوتي" required></label>
    <label class="agree"><input type="checkbox" id="agree" required><span>هذا صوتي أنا، وأوافق على نسخ نبرته.</span></label>
    <button class="go" id="cloneGo" disabled>احفظ صوتي</button>
    <p class="note">يبقى كل شيء على جهازك. النتيجة صوت قريب من نبرتك، وليست نسخة مطابقة.</p>
  </form>
  <p class="err" id="cloneErr" role="alert" hidden></p>
</dialog>`);

const clones = () => { try { return JSON.parse(mem.get('clones', '[]')); } catch { return []; } };
const oops = t => { $('cloneErr').textContent = t || ''; $('cloneErr').hidden = !t; if (t) $('cloneErr').scrollIntoView({ block: 'nearest' }); };

function paint() {
  document.querySelectorAll('.voice.own').forEach(e => e.remove());
  for (const c of clones()) {
    const l = document.createElement('label'), i = document.createElement('input'), s = document.createElement('span'), d = document.createElement('small');
    l.className = 'voice own'; i.type = 'radio'; i.name = 'voice'; i.value = 'c:' + c.id; i.checked = mem.get('voice', '') === i.value;
    s.textContent = c.name; d.textContent = 'منسوخ'; s.append(d); l.append(i, s); $('voices').append(l);
  }
  if (!document.querySelector('[name=voice]:checked')) document.querySelector('[name=voice]').checked = true;
  $('mine').replaceChildren(...clones().map(c => {
    const li = document.createElement('li'), b = document.createElement('button');
    b.type = 'button'; b.className = 'link'; b.textContent = 'حذف'; b.setAttribute('aria-label', 'حذف: ' + c.name);
    b.onclick = () => { if (!confirm(`حذف «${c.name}» نهائيًا؟`)) return; mem.set('clones', JSON.stringify(clones().filter(x => x.id !== c.id))); if (mem.get('voice', '') === 'c:' + c.id) mem.set('voice', 'M2'); paint(); };
    // The base voice sets the way of speaking; some suit a given person better than others.
    const l = document.createElement('label'), s = document.createElement('select'); l.textContent = 'طريقة الكلام'; s.innerHTML = VOICES.map(([id, n, d]) => `<option value="${id}">${n}، ${d}</option>`).join('');
    s.value = c.base; s.onchange = () => mem.set('clones', JSON.stringify(clones().map(x => x.id === c.id ? { ...x, base: s.value } : x))); l.append(s);
    li.append(c.name, l, b); return li;
  }));
}

/* ---------- recording ---------- */
let recorder, take = null, tick, heardUrl;
function setTake(blob) {
  take = blob; URL.revokeObjectURL(heardUrl); $('heard').hidden = !blob; $('cloneGo').disabled = !blob;
  if (blob) $('heard').src = heardUrl = URL.createObjectURL(blob);
}
const stopRec = () => { if (recorder && recorder.state !== 'inactive') recorder.stop(); };
$('rec').onclick = async () => {
  if (recorder && recorder.state === 'recording') return stopRec();
  oops(); $('heard').pause(); audio.pause(); stopSample();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } }); }
  catch (e) { console.error(e.name); return oops('لم نتمكن من استعمال الميكروفون. اسمح به للتطبيق من إعدادات الهاتف ثم جرّب.'); }
  if (!$('clone').open) return stream.getTracks().forEach(t => t.stop());
  setTake(null);
  const type = ['audio/webm;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t)), parts = [], t0 = Date.now();
  recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 96000 });
  recorder.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  recorder.onstop = () => {
    clearInterval(tick); stream.getTracks().forEach(t => t.stop()); $('rec').classList.remove('on'); $('rec').textContent = 'أعد التسجيل';
    if (!$('clone').open) return;
    if ((Date.now() - t0) / 1000 < LEAST) return oops('التسجيل قصير. اقرأ النص كاملًا ثم أوقف التسجيل.');
    setTake(new Blob(parts, { type: recorder.mimeType.split(';')[0] }));
  };
  recorder.start(); $('rec').classList.add('on');
  const show = () => { const s = (Date.now() - t0) / 1000; $('rec').textContent = `إيقاف التسجيل  ${clock(s)}`; if (s >= MOST) stopRec(); }; show(); tick = setInterval(show, 200);
};

/* ---------- making the voice ---------- */
$('cloneOpen').hidden = false;
$('cloneOpen').onclick = () => { oops(); paint(); $('clone').showModal(); };
$('cloneClose').onclick = () => $('clone').close();
$('clone').onclose = () => { stopRec(); $('heard').pause(); };
// Decodes the recording, trims silence and evens out the level. Null when it cannot be used.
async function clean(blob) {
  const ctx = new OfflineAudioContext(1, 1, 22050), x = (await ctx.decodeAudioData(await blob.arrayBuffer())).getChannelData(0);
  let peak = 0; for (const v of x) peak = Math.max(peak, Math.abs(v));
  let a = 0, b = x.length - 1; while (a < b && Math.abs(x[a]) < peak * .05) a++; while (b > a && Math.abs(x[b]) < peak * .05) b--;
  const y = x.slice(a, b + 1); let e = 0; for (const v of y) e += v * v;
  const rms = Math.sqrt(e / Math.max(1, y.length)); if (y.length < 5 * 22050 || rms < .004) return null;
  for (let i = 0; i < y.length; i++) y[i] = Math.max(-1, Math.min(1, y[i] * .1 / rms));
  return y;
}
const toneOf = pcm => new Promise((ok, no) => {
  const w = new Worker('worker.js'); w.onerror = e => { w.terminate(); no(new Error(e.message)); };
  w.onmessage = ({ data: m }) => { w.terminate(); m.type === 'tone' ? ok(m.tone) : no(new Error(m.detail)); };
  w.postMessage({ type: 'enroll', pcm }, [pcm.buffer]);
});
$('cloneForm').onsubmit = async e => {
  e.preventDefault(); if (!take || !$('agree').checked) return; oops();
  const go = $('cloneGo'), id = Date.now().toString(36), name = $('cloneName').value.trim() || 'صوتي'; go.disabled = true; go.textContent = 'لحظة…';
  try {
    const pcm = await clean(take); if (!pcm) { setTake(null); return oops('الصوت غير واضح أو قصير. اقترب من الهاتف وأعد التسجيل.'); }
    const tone = (await toneOf(pcm)).map(v => +v.toFixed(4));
    mem.set('clones', JSON.stringify([...clones(), { id, name, tone, base: 'M5' }]));
    if (!clones().some(c => c.id === id)) return oops('لا توجد مساحة كافية على الجهاز.');
    mem.set('voice', 'c:' + id); setTake(null); $('agree').checked = false; $('rec').textContent = 'ابدأ التسجيل'; paint(); $('clone').close(); $('text').focus();
  } catch (err) { console.error(err.message); oops('لم نتمكن من تحليل الصوت. أغلق التطبيقات الأخرى ثم جرّب.'); }
  finally { go.textContent = 'احفظ صوتي'; go.disabled = !take; }
};
// Used by app.js when the person's own voice is selected.
const cloneOf = v => { const c = clones().find(x => 'c:' + x.id === v); return { voice: c.base, tone: c.tone }; };
// Voices saved by the earlier server test cannot be used here.
if (clones().some(c => !c.tone)) mem.set('clones', JSON.stringify(clones().filter(c => c.tone)));
paint();
