// أدوات مشتركة بين التطبيقين

export const STATUSES = {
  new: { label: 'جديد', color: '#2563eb' },
  preparing: { label: 'قيد التجهيز', color: '#d97706' },
  shipping: { label: 'في الطريق', color: '#7c3aed' },
  delivered: { label: 'تم التوصيل', color: '#16a34a' },
  cancelled: { label: 'ملغي', color: '#dc2626' },
};
export const STATUS_FLOW = ['new', 'preparing', 'shipping', 'delivered'];

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function money(n, currency) {
  const v = Number(n) || 0;
  return `${v.toLocaleString('ar', { maximumFractionDigits: 2 })} ${esc(currency)}`;
}

export function formatDate(ms) {
  return new Date(ms).toLocaleString('ar', { dateStyle: 'medium', timeStyle: 'short' });
}

export function statusBadge(status) {
  const s = STATUSES[status] || STATUSES.new;
  return `<span class="badge" style="--c:${s.color}">${s.label}</span>`;
}

// صورة المنتج، أو بطاقة ملوّنة بأول حرف عند عدم وجود صورة
export function productImage(p) {
  if (p.image && /^(data:image\/|https:\/\/)/.test(p.image)) {
    return `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`;
  }
  let h = 0;
  for (const ch of p.name || '') h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `<div class="ph" style="--h:${h}">${esc((p.name || '؟').trim().charAt(0))}</div>`;
}

let toastTimer;
export function toast(msg) {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

export function openSheet(html) {
  closeSheet();
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet" role="dialog"><div class="sheet-handle"></div>${html}</div>`;
  wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-close]')) closeSheet(); });
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  return wrap.querySelector('.sheet');
}
export function closeSheet() {
  $$('.sheet-wrap').forEach((w) => w.remove());
}

// تصغير الصورة قبل حفظها (حتى لا تتجاوز حدود قاعدة البيانات)
export function compressImage(file, max = 640, quality = 0.75) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => reject(new Error('تعذّر قراءة الصورة'));
    img.src = URL.createObjectURL(file);
  });
}

export function registerSW() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}
