// Voice cloning, private test. The sample stays on this phone and goes to Haki's own server
// (haki-server/) with each sentence; the server keeps nothing.
const LEAST = 5, MOST = 14; // seconds
// The server needs the exact words of the sample, so the reader must say this and nothing else. It also records their consent.
const PASSAGE = 'هاد الصوت ديالي، وأنا موافق على النسخ ديالو فتطبيق حكي. اليوم الجو زوين، وكنقرا هاد النص بصوتي الطبيعي وبلا زربة.';
const SERVER = () => (HAKI_CONFIG.cloneServer || mem.get('server', '')).replace(/\/+$/, '');

document.body.insertAdjacentHTML('beforeend', `<dialog id="clone" aria-labelledby="cloneTitle">
  <div class="head"><h2 id="cloneTitle">انسخ صوتك</h2><button type="button" class="link" id="cloneClose">إغلاق</button></div>
  <form id="codeForm">
    <p>هذه الميزة في مرحلة التجربة، وتحتاج رمز دخول.</p>
    <label class="field" id="serverField">عنوان السيرفر<input id="server" type="url" dir="ltr" placeholder="https://" autocomplete="off"></label>
    <label class="field">رمز الدخول<input id="code" type="password" dir="ltr" autocomplete="off" required></label>
    <p><button class="go" id="codeGo">دخول</button></p>
  </form>
  <form id="cloneForm">
    <ul class="mine" id="mine"></ul>
    <p>اقرأ هذا النص كما هو، بصوتك الطبيعي وفي مكان هادئ:</p>
    <p class="script">${PASSAGE}</p>
    <button type="button" class="rec" id="rec">ابدأ التسجيل</button>
    <audio id="heard" controls hidden></audio>
    <label class="field">اسم الصوت<input id="cloneName" maxlength="20" value="صوتي" required></label>
    <label class="agree"><input type="checkbox" id="agree" required><span>هذا صوتي أنا. وأوافق على إرسال التسجيل إلى سيرفر حكي عند كل تحويل، دون أن يُخزَّن هناك.</span></label>
    <button class="go" id="cloneGo" disabled>احفظ صوتي</button>
    <p class="under"><button type="button" class="link" id="codeForget">تسجيل الخروج</button></p>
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
    li.append(c.name, b); return li;
  }));
  const has = !!mem.get('code', '') && !!SERVER(); $('codeForm').hidden = has; $('cloneForm').hidden = !has; $('serverField').hidden = !!HAKI_CONFIG.cloneServer;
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

/* ---------- access code and saving ---------- */
$('cloneOpen').hidden = false;
$('cloneOpen').onclick = () => { oops(); paint(); $('clone').showModal(); };
$('cloneClose').onclick = () => $('clone').close();
$('clone').onclose = () => { stopRec(); $('heard').pause(); };
$('codeForm').onsubmit = async e => {
  e.preventDefault(); oops(); const code = $('code').value.trim(), url = (HAKI_CONFIG.cloneServer || $('server').value.trim()).replace(/\/+$/, '');
  if (!/^https:\/\/|^http:\/\/localhost/.test(url)) return oops('عنوان السيرفر يجب أن يبدأ بـ https://');
  if (!/^[\x21-\x7e]+$/.test(code)) return oops('رمز الدخول فيه حروف غير صالحة.');
  $('codeGo').disabled = true;
  try {
    const r = await fetch(url + '/check', { method: 'POST', headers: { authorization: 'Bearer ' + code } });
    if (r.status === 401) oops('رمز الدخول غير صحيح.'); else if (!r.ok) oops('السيرفر لا يعمل الآن. جرّب بعد قليل.');
    else { mem.set('server', url); mem.set('code', code); $('code').value = ''; paint(); }
  } catch { oops('تعذّر الاتصال بالسيرفر. تأكد من العنوان والإنترنت.'); }
  $('codeGo').disabled = false;
};
$('codeForget').onclick = () => { mem.set('code', ''); oops(); paint(); };
$('cloneForm').onsubmit = e => {
  e.preventDefault(); if (!take || !$('agree').checked) return; oops();
  const r = new FileReader(), id = Date.now().toString(36), name = $('cloneName').value.trim() || 'صوتي';
  r.onload = () => {
    mem.set('clones', JSON.stringify([...clones(), { id, name, said: PASSAGE, voice: r.result }]));
    if (!clones().some(c => c.id === id)) return oops('لا توجد مساحة كافية. احذف صوتًا قديمًا ثم جرّب.');
    mem.set('voice', 'c:' + id); $('lang').value = 'ar'; mem.set('lang', 'ar');
    setTake(null); $('agree').checked = false; $('rec').textContent = 'ابدأ التسجيل'; paint(); $('clone').close(); $('text').focus();
  };
  r.readAsDataURL(take);
};

/* Called by app.js when a cloned voice is selected. */
async function speakClone(req) {
  const c = clones().find(x => 'c:' + x.id === req.voice);
  if (req.lang !== 'ar') { finish(); return fail('', 'صوتك المنسوخ يتكلم الدارجة والعربية فقط حاليًا.'); }
  if (!c || !mem.get('code', '') || !SERVER()) { finish(); return $('cloneOpen').click(); }
  engine().postMessage({ type: 'clone', text: req.text, lang: 'ar', speed: Math.min(1.5, Math.max(.7, req.speed / 1.05)), server: SERVER(), code: mem.get('code', ''), voice: await (await fetch(c.voice)).blob(), said: c.said });
}
paint();
