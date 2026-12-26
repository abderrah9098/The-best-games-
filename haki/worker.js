// Runs the speech model on the visitor's own device. Text leaves it only for a cloned voice, which Haki's own server speaks.
importScripts('text.js', 'lib/lame.js');
const ORT = new URL('lib/ort/', self.location.href).href;
const HF = 'https://huggingface.co/';
const OFFICIAL = HF + 'Supertone/supertonic-3/resolve/main/';
const SMALL_A = HF + 'soniqo/Supertonic-3-ONNX-INT8/resolve/11f5965fd0bc7dfb191a16d83772fc658a3c03d8/onnx/';
const SMALL_B = HF + 'csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/';
// name, compact file, size, official full-size file used only if the compact one disappears.
// Do not take the vocoder or the vector estimator from SMALL_A: its vocoder produces noise and its estimator is ~3x slower.
const FILES = [
  ['duration', SMALL_A + 'duration_predictor.onnx', 1281963, OFFICIAL + 'onnx/duration_predictor.onnx'],
  ['encoder', SMALL_A + 'text_encoder.onnx', 9805085, OFFICIAL + 'onnx/text_encoder.onnx'],
  ['estimator', SMALL_B + 'vector_estimator.int8.onnx', 78400833, OFFICIAL + 'onnx/vector_estimator.onnx'],
  ['vocoder', SMALL_B + 'vocoder.int8.onnx', 25991073, OFFICIAL + 'onnx/vocoder.onnx']
];
const TOTAL = FILES.reduce((a, f) => a + f[2], 0);
const CACHE = 'haki-model-v1';
let sessions = null, cfg, indexer, styles = {}, job = 0;
const post = (type, data, transfer) => self.postMessage({ type, ...data }, transfer || []);

async function store() { try { return await caches.open(CACHE); } catch { return null; } }
async function fetchBytes(url, onBytes) {
  const cache = await store();
  const hit = cache && await cache.match(url);
  if (hit) { const b = await hit.arrayBuffer(); onBytes && onBytes(b.byteLength); return b; }
  const r = await fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const reader = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); n += value.length; onBytes && onBytes(n); }
  const blob = new Blob(parts);
  if (cache) { try { await cache.put(url, new Response(blob)); } catch { /* no room: works, but downloads again next time */ } }
  return blob.arrayBuffer();
}
const fetchJson = async url => JSON.parse(new TextDecoder().decode(await fetchBytes(url)));

async function load() {
  if (sessions) return;
  if (!self.ort) importScripts(ORT + 'ort.wasm.min.js');
  ort.env.wasm.wasmPaths = ORT;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  [cfg, indexer] = await Promise.all([fetchJson(OFFICIAL + 'onnx/tts.json'), fetchJson(OFFICIAL + 'onnx/unicode_indexer.json')]);
  const made = {}; let done = 0;
  for (const [name, url, size, backup] of FILES) {
    const tick = n => post('download', { loaded: done + Math.min(n, size), total: TOTAL });
    let bytes;
    try { bytes = await fetchBytes(url, tick); } catch (e) {
      if (!/HTTP 4/.test(e.message)) throw e;
      bytes = await fetchBytes(backup, tick);
    }
    done += size; tick(0);
    made[name] = await ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  }
  sessions = made;
}
async function style(voice) {
  if (styles[voice]) return styles[voice];
  const j = await fetchJson(OFFICIAL + `voice_styles/${voice}.json`);
  const t = s => new ort.Tensor('float32', Float32Array.from(s.data.flat(Infinity)), s.dims);
  return styles[voice] = { ttl: t(j.style_ttl), dp: t(j.style_dp) };
}
const f32 = (a, dims) => new ort.Tensor('float32', a, dims);

async function speak(text, lang, st, speed, steps, onStep) {
  const s = `<${lang}>${text.normalize('NFKD')}</${lang}>`, ids = [];
  for (let i = 0; i < s.length; i++) { const id = indexer[s.charCodeAt(i)]; if (id !== undefined && id >= 0) ids.push(BigInt(id)); }
  const idsT = new ort.Tensor('int64', BigInt64Array.from(ids), [1, ids.length]);
  const mask = f32(new Float32Array(ids.length).fill(1), [1, 1, ids.length]);
  const d = (await sessions.duration.run({ text_ids: idsT, style_dp: st.dp, text_mask: mask })).duration.data[0] / speed;
  const emb = (await sessions.encoder.run({ text_ids: idsT, style_ttl: st.ttl, text_mask: mask })).text_emb;
  const rate = cfg.ae.sample_rate, block = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
  const len = Math.floor(d * rate), L = Math.max(1, Math.floor((len + block - 1) / block)), dim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  let z = new Float32Array(dim * L);
  for (let i = 0; i < z.length; i++) z[i] = Math.sqrt(-2 * Math.log(Math.max(1e-4, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
  const lm = f32(new Float32Array(L).fill(1), [1, 1, L]), total = f32(Float32Array.of(steps), [1]);
  for (let i = 0; i < steps; i++) {
    z = (await sessions.estimator.run({ noisy_latent: f32(z, [1, dim, L]), text_emb: emb, style_ttl: st.ttl, latent_mask: lm, text_mask: mask, current_step: f32(Float32Array.of(i), [1]), total_step: total })).denoised_latent.data;
    onStep((i + 1) / steps);
  }
  const out = await sessions.vocoder.run({ latent: f32(z, [1, dim, L]) });
  return Float32Array.from(Object.values(out)[0].data.subarray(0, len));
}
// First and last audible samples, so captions start with the voice and not with the silence around it.
function voiced(w) {
  let peak = 0; for (const v of w) peak = Math.max(peak, Math.abs(v));
  const gate = peak * 0.06; let a = 0, b = w.length - 1;
  while (a < b && Math.abs(w[a]) < gate) a++;
  while (b > a && Math.abs(w[b]) < gate) b--;
  return [a, b];
}
function toMp3(pcm, rate) {
  const enc = new lamejs.Mp3Encoder(1, rate, 128), i16 = new Int16Array(pcm.length), parts = [];
  for (let i = 0; i < pcm.length; i++) i16[i] = Math.max(-1, Math.min(1, pcm[i])) * 32767;
  for (let i = 0; i < i16.length; i += 1152) { const b = enc.encodeBuffer(i16.subarray(i, i + 1152)); if (b.length) parts.push(new Uint8Array(b)); }
  const e = enc.flush(); if (e.length) parts.push(new Uint8Array(e));
  return new Blob(parts, { type: 'audio/mpeg' });
}
// One sentence in a cloned voice, from haki-server/.
async function speakRemote(text, m) {
  const f = new FormData(); f.append('voice', m.voice, 'voice'); f.append('voice_text', m.said); f.append('text', text); f.append('speed', m.speed);
  const r = await fetch(m.server + '/speak', { method: 'POST', body: f, headers: { authorization: 'Bearer ' + m.code } });
  if (!r.ok) throw Object.assign(new Error('server ' + r.status), { code: { 401: 'code', 422: 'voice' }[r.status] || 'server' });
  return Float32Array.from(new Int16Array(await r.arrayBuffer()), v => v / 32768);
}
self.onmessage = async ({ data: m }) => {
  if (m.type === 'cancel') { job++; return; }
  const cloned = m.type === 'clone';
  if (m.type !== 'speak' && !cloned) return;
  const mine = ++job, stale = () => mine !== job;
  try {
    if (!cloned) await load(); if (stale()) return post('cancelled');
    const st = cloned ? null : await style(m.voice), rate = cloned ? 24000 : cfg.ae.sample_rate;
    const todo = HakiText.split(m.text, cloned ? 110 : 180).map(p => ({ ...p, spoken: HakiText.normalize(p.text, m.lang) })).filter(p => p.spoken);
    if (!todo.length) return post('error', { code: 'empty' });
    const pieces = [], words = []; let at = 0;
    for (let i = 0; i < todo.length; i++) {
      if (cloned) post('progress', { value: (i + .15) / todo.length, index: i, count: todo.length });
      const wav = cloned ? await speakRemote(todo[i].spoken, m) : await speak(todo[i].spoken, m.lang, st, m.speed, 8, p => post('progress', { value: (i + p) / todo.length, index: i, count: todo.length }));
      if (stale()) return post('cancelled');
      const dur = wav.length / rate;
      const [a, b] = voiced(wav);
      words.push(...HakiText.wordTimes(todo[i].text, todo[i].spoken, at + a / rate, at + b / rate, m.lang));
      const gap = i < todo.length - 1 ? Math.round(todo[i].pause * rate) : 0;
      pieces.push(wav, new Float32Array(gap)); at += dur + gap / rate;
    }
    const pcm = new Float32Array(pieces.reduce((a, p) => a + p.length, 0)); let o = 0, peak = 1e-4;
    for (const p of pieces) { pcm.set(p, o); o += p.length; }
    for (const v of pcm) if (Math.abs(v) > peak) peak = Math.abs(v);
    const gain = 0.89 / peak; for (let i = 0; i < pcm.length; i++) pcm[i] *= gain;
    const N = 160, bars = Array.from({ length: N }, (_, b) => { let mx = 0; for (let i = Math.floor(b * pcm.length / N); i < (b + 1) * pcm.length / N; i += 8) mx = Math.max(mx, Math.abs(pcm[i])); return mx; });
    post('done', { mp3: toMp3(pcm, rate), words, bars, duration: pcm.length / rate });
  } catch (e) { sessions = sessions || null; post('error', { code: e.code || (cloned ? 'server' : /fetch|network|HTTP|load/i.test(e.message) ? 'network' : 'engine'), detail: String(e.message || e) }); }
};
