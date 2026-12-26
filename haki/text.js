// Text preparation shared by the page, the worker and the tests.
(function (root) {
  const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const HUNDREDS = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'];
  const SCALES = [[1e9, 'مليار', 'ملياران', 'مليارات'], [1e6, 'مليون', 'مليونان', 'ملايين'], [1e3, 'ألف', 'ألفان', 'آلاف']];

  function below1000(n) {
    const parts = [];
    if (n >= 100) parts.push(HUNDREDS[Math.floor(n / 100)]);
    const r = n % 100;
    if (r > 0 && r < 20) parts.push(ONES[r]);
    else if (r >= 20) { if (r % 10) parts.push(ONES[r % 10]); parts.push(TENS[Math.floor(r / 10)]); }
    return parts.join(' و');
  }
  function numberToArabic(n) {
    if (n === 0) return 'صفر';
    const parts = [];
    for (const [size, one, two, few] of SCALES) {
      const q = Math.floor(n / size); n %= size;
      if (!q) continue;
      if (q === 1) parts.push(one);
      else if (q === 2) parts.push(two);
      else parts.push(below1000(q) + ' ' + (q <= 10 ? few : one));
    }
    if (n) parts.push(below1000(n));
    return parts.join(' و');
  }
  const digits = s => [...s].map(d => ONES[+d] || 'صفر').join(' ');
  function readNumber(s) {
    const [whole, frac] = s.split('.');
    // Phone numbers and other long or zero-led codes are read digit by digit.
    const head = (whole.length > 1 && whole[0] === '0') || whole.length > 12 ? digits(whole) : numberToArabic(+whole);
    return frac ? head + ' فاصلة ' + (frac[0] === '0' ? digits(frac) : numberToArabic(+frac)) : head;
  }
  const CURRENCY = { '$': 'دولار', '€': 'يورو', '£': 'جنيه' };

  function normalizeArabic(t) {
    t = t.replace(/[٠-٩]/g, d => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, d => d.charCodeAt(0) - 0x6F0);
    t = t.replace(/٪/g, '%').replace(/٫/g, '.').replace(/٬/g, ',').replace(/ـ/g, '');
    t = t.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
    t = t.replace(/([$€£])\s*(\d+(?:\.\d+)?)/g, (_, c, n) => n + ' ' + CURRENCY[c]);
    t = t.replace(/(\d)\s*([$€£])/g, (_, n, c) => n + ' ' + CURRENCY[c]);
    t = t.replace(/(\d)\s*%/g, '$1 بالمئة');
    t = t.replace(/(\d{1,2}):(\d{2})(?!\d)/g, (_, h, m) => +m ? h + ' و' + (+m) + ' دقيقة' : h);
    t = t.replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1، ');
    t = t.replace(/\d+(?:\.\d+)?/g, m => ' ' + readNumber(m) + ' ');
    // Keep a joined "و" attached to the number that follows it: "و36" -> "وستة".
    t = t.replace(/(^|\s)([وفبلك]|ال)\s+(?=\S)/g, '$1$2');
    return t.replace(/\s+([،؛؟.,!?:])/g, '$1');
  }
  function normalize(text, lang) {
    let t = text.normalize('NFC');
    t = t.replace(/\p{Extended_Pictographic}|[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufe0f\u20e3]/gu, '');
    if (lang === 'ar') t = normalizeArabic(t);
    t = t.replace(/[–—‑]/g, '-').replace(/[“”«»]/g, '"').replace(/[‘’´`]/g, "'").replace(/[_\[\]|/\\#*<>{}~^=]/g, ' ');
    t = t.replace(/\s+/g, ' ').replace(/\s+([،؛؟.,!?:;])/g, '$1').trim();
    if (!/[\p{L}\p{N}]/u.test(t)) return '';
    return /[.!?؟;:،؛,"')…]$/.test(t) ? t : t + '.';
  }
  // Split into sentences no longer than `max`, falling back to commas, then to spaces.
  function split(text, max = 180) {
    const out = [];
    text.split(/\n+/).forEach(par => {
      const bits = par.match(/[^.!?؟…]+(?:[.!?؟…]+(?=\s|$)|[.!?؟…]+|$)["'»)]*/g) || [];
      const sentences = [];
      for (const b of bits) { // "3.5" and "example.com" are not sentence ends
        const prev = sentences[sentences.length - 1];
        if (prev !== undefined && !/\s$/.test(prev) && !/^\s/.test(b) && /[.]$/.test(prev)) sentences[sentences.length - 1] = prev + b;
        else sentences.push(b);
      }
      let cur = '';
      const flush = () => { if (cur.trim()) out.push({ text: cur.trim(), pause: 0.22 }); cur = ''; };
      for (const s of sentences) {
        for (const piece of s.length > max ? hardSplit(s, max) : [s]) {
          if ((cur + piece).length > max) flush();
          cur += piece;
          if (cur.trim().length > 60) flush();
        }
      }
      flush();
      if (out.length) out[out.length - 1].pause = 0.5;
    });
    return out;
  }
  function hardSplit(s, max) {
    const out = []; let cur = '';
    for (const part of s.match(/[^،,؛;:]+[،,؛;:]*\s*/g) || [s]) {
      if ((cur + part).length <= max) { cur += part; continue; }
      if (cur) out.push(cur);
      cur = '';
      for (const w of part.match(/\S+\s*/g) || []) {
        if (cur && (cur + w).length > max) { out.push(cur); cur = ''; }
        cur += w;
      }
    }
    if (cur) out.push(cur);
    return out;
  }
  // Word times inside one spoken sentence, shared out by spoken length.
  function wordTimes(text, spoken, start, end, lang) {
    const words = text.split(/\s+/).filter(Boolean);
    const weight = w => { const n = normalize(w, lang).replace(/[^\p{L}\p{N}]/gu, '').length; return n + 1.2 + (/[،,؛;:.!?؟]$/.test(w) ? 2.5 : 0); };
    const ws = words.map(weight), total = ws.reduce((a, b) => a + b, 0) || 1;
    let t = start;
    return words.map((w, i) => { const s = t; t += (end - start) * ws[i] / total; return { w, s, e: t }; });
  }
  const stamp = x => { const ms = Math.round(x * 1000), p = (n, l = 2) => String(n).padStart(l, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  function srt(words) {
    const rows = []; let cur = [];
    const flush = () => { if (cur.length) rows.push(cur); cur = []; };
    words.forEach((w, i) => {
      cur.push(w);
      const next = words[i + 1];
      if (/[.!?؟،,؛]$/.test(w.w) || cur.length >= 5 || cur.map(x => x.w).join(' ').length > 30 || (next && next.s - w.e > 0.15)) flush();
    });
    flush();
    return rows.map((r, i) => `${i + 1}\n${stamp(r[0].s)} --> ${stamp(r[r.length - 1].e)}\n${r.map(x => x.w).join(' ')}\n`).join('\n');
  }
  root.HakiText = { normalize, numberToArabic, split, wordTimes, srt };
})(typeof self !== 'undefined' ? self : globalThis);
if (typeof module !== 'undefined') module.exports = (typeof self !== 'undefined' ? self : globalThis).HakiText;
