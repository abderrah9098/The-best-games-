// Gives a sentence the tone of the person's own voice, on their device (OpenVoice V2, MIT). Used by worker.js.
const VOICE = new URL('lib/voice/', self.location.href).href;
const HakiVoice = (() => {
  const RATE = 22050, N = 1024, HOP = 256, BINS = N / 2 + 1;
  let convertS, toneS, bases;
  const session = async (name, onBytes) => {
    // In the Android app these files are already on the phone, so only the website keeps a copy.
    const inApp = /androidplatform\.net$/.test(self.location.hostname);
    const bytes = inApp ? await (await fetch(VOICE + name)).arrayBuffer() : await fetchBytes(VOICE + name, onBytes);
    return ort.InferenceSession.create(new Uint8Array(bytes), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  };
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
  const rev = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < 10; b++) r |= (i >> b & 1) << (9 - b); return r; });
  function fft(re, im) {
    for (let i = 0; i < N; i++) if (rev[i] > i) { const t = re[i]; re[i] = re[rev[i]]; re[rev[i]] = t; }
    for (let size = 2; size <= N; size *= 2) for (let h = size / 2, st = N / size, i = 0; i < N; i += size) for (let j = 0; j < h; j++) {
      const a = i + j, b = a + h, c = cos[j * st], s = sin[j * st], x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
      re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
    }
  }
  // Magnitudes, one row per frequency, exactly as the model was trained (reflected edges, no centring).
  function spectrum(x) {
    const P = (N - HOP) / 2, L = x.length, T = Math.floor((L + 2 * P - N) / HOP) + 1, out = new Float32Array(BINS * T), re = new Float64Array(N), im = new Float64Array(N);
    for (let t = 0; t < T; t++) {
      im.fill(0);
      for (let i = 0; i < N; i++) { let k = t * HOP + i - P; if (k < 0) k = -k; else if (k >= L) k = 2 * L - 2 - k; re[i] = x[k] * win[i]; }
      fft(re, im);
      for (let f = 0; f < BINS; f++) out[f * T + t] = Math.sqrt(re[f] * re[f] + im[f] * im[f] + 1e-6);
    }
    return [new ort.Tensor('float32', out, [1, BINS, T]), T];
  }
  // 44.1 kHz to 22.05 kHz with a windowed-sinc low-pass.
  const H = 32, taps = Float32Array.from({ length: 2 * H + 1 }, (_, i) => { const k = i - H, s = k ? Math.sin(Math.PI * k * .48) / (Math.PI * k) : .48; return s * (.42 + .5 * Math.cos(Math.PI * k / H) + .08 * Math.cos(2 * Math.PI * k / H)); });
  function halve(x) {
    const y = new Float32Array(x.length >> 1);
    for (let i = 0; i < y.length; i++) { let s = 0; for (let k = -H; k <= H; k++) s += (x[2 * i + k] || 0) * taps[k + H]; y[i] = s; }
    return y;
  }
  // The Android app can run the converter natively, much faster. The page passes messages along; see Native.java for the format.
  let nextId = 1; const waiting = {};
  const askApp = payload => new Promise(ok => { const id = nextId++; waiting[id] = ok; post('native', { id, payload }); });
  function pack(feed) {
    const names = Object.keys(feed), pad = n => (n + 3) & ~3, buf = new ArrayBuffer(names.reduce((a, n) => a + 8 + pad(n.length) + 4 * feed[n].dims.length + 4 * feed[n].data.length, 4)), dv = new DataView(buf); let o = 0;
    const int = v => { dv.setInt32(o, v, true); o += 4; }; int(names.length);
    for (const n of names) { int(n.length); for (let i = 0; i < n.length; i++) dv.setUint8(o + i, n.charCodeAt(i)); o += pad(n.length); int(feed[n].dims.length); feed[n].dims.forEach(int); new Float32Array(buf, o, feed[n].data.length).set(feed[n].data); o += 4 * feed[n].data.length; }
    const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(s);
  }
  return {
    RATE,
    answer(id, result) { const ok = waiting[id]; delete waiting[id]; ok && ok(result ? new Float32Array(Uint8Array.from(atob(result), c => c.charCodeAt(0)).buffer) : null); },
    async load(onBytes, native) { this.native = native; if (!bases) bases = await (await fetch(VOICE + 'bases.json')).json(); if (!native) convertS = convertS || await session('convert.onnx', onBytes); },
    // 256 numbers that describe a voice; the recording itself is not needed afterwards.
    async tone(pcm) { toneS = toneS || await session('tone.onnx'); return Array.from((await toneS.run({ spec: spectrum(pcm)[0] })).tone.data); },
    async convert(wav44, base, tone) {
      const [spec, T] = spectrum(halve(wav44)), noise = new Float32Array(192 * T);
      for (let i = 0; i < noise.length; i++) noise[i] = .1 * Math.sqrt(-2 * Math.log(Math.max(1e-7, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
      const v = a => new ort.Tensor('float32', Float32Array.from(a), [1, 256, 1]);
      const feed = { spec, noise: new ort.Tensor('float32', noise, [1, 192, T]), src: v(bases[base]), tgt: v(tone) };
      if (this.native) { const out = await askApp(pack(feed)); if (out) return out; await this.load(null, false); }
      return Float32Array.from((await convertS.run(feed)).wav.data);
    }
  };
})();
