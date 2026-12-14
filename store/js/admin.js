import { getDB, isDemo, DEFAULT_SETTINGS } from './db.js';
import {
  $, $$, esc, money, formatDate, statusBadge, productImage, toast, openSheet, closeSheet,
  compressImage, registerSW, STATUSES,
} from './ui.js';

const state = {
  settings: { ...DEFAULT_SETTINGS },
  products: [],
  orders: [],
  statusFilter: 'active',
  productSearch: '',
  view: 'orders',
};

let db;
let unsubs = [];
let knownNewIds = null;

init();

async function init() {
  registerSW();
  db = await getDB();

  $('#demoNote').classList.toggle('hidden', !isDemo);
  $('#emailField').classList.toggle('hidden', isDemo);
  $('#emailField input').required = !isDemo;
  $('#modeNote').textContent = isDemo
    ? 'وضع التجربة: البيانات محفوظة في هذا المتصفح فقط. اربط Firebase لمشاركتها مع كل الأجهزة.'
    : 'متصل بقاعدة البيانات على الإنترنت ✓';

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    $('#loginError').textContent = '';
    try { await db.login(f.email, f.password); }
    catch (err) { $('#loginError').textContent = err.message; }
  });
  $('#logoutBtn').addEventListener('click', () => db.logout());
  $$('.bottom-nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
  $('#addProductBtn').addEventListener('click', () => openProductForm());
  $('#productSearch').addEventListener('input', (e) => { state.productSearch = e.target.value.trim(); renderProducts(); });
  $('#settingsForm').addEventListener('submit', saveSettings);

  db.onAuth((user) => (user ? start() : stop()));
}

function start() {
  $('#loginScreen').classList.add('hidden');
  $('#app').classList.remove('hidden');
  if (unsubs.length) return;
  unsubs = [
    db.watchSettings((s) => { state.settings = s; fillSettings(); renderOrders(); renderProducts(); }),
    db.watchProducts((list) => { state.products = list; renderProducts(); }),
    db.watchOrders((list) => { state.orders = list; checkNewOrders(); renderOrders(); }),
  ];
}
function stop() {
  unsubs.forEach((u) => u && u());
  unsubs = [];
  knownNewIds = null;
  $('#app').classList.add('hidden');
  $('#loginScreen').classList.remove('hidden');
}

function show(view) {
  state.view = view;
  $$('.bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  ['orders', 'products', 'settings'].forEach((v) => $('#view-' + v).classList.toggle('hidden', v !== view));
  window.scrollTo(0, 0);
}

// ------------------------------------------------ orders
function checkNewOrders() {
  const ids = new Set(state.orders.filter((o) => o.status === 'new').map((o) => o.id));
  if (knownNewIds && [...ids].some((id) => !knownNewIds.has(id))) {
    toast('🔔 وصل طلب جديد!');
    beep();
  }
  knownNewIds = ids;
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.18].forEach((t) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, ctx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.15);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + t);
      o.stop(ctx.currentTime + t + 0.15);
    });
  } catch {}
}

const shortId = (id) => '#' + id.slice(-6).toUpperCase();

function renderOrders() {
  const cur = state.settings.currency;
  const startOfDay = new Date().setHours(0, 0, 0, 0);
  const today = state.orders.filter((o) => o.createdAt >= startOfDay && o.status !== 'cancelled');
  const newCount = state.orders.filter((o) => o.status === 'new').length;
  $('#statNew').textContent = newCount;
  $('#statToday').textContent = today.length;
  $('#statSales').innerHTML = money(today.reduce((s, o) => s + (Number(o.total) || 0), 0), cur);
  $('#newBadge').textContent = newCount;
  $('#newBadge').classList.toggle('hidden', !newCount);

  const filters = { active: 'الحالية', all: 'الكل', ...Object.fromEntries(Object.entries(STATUSES).map(([k, v]) => [k, v.label])) };
  $('#statusChips').innerHTML = Object.entries(filters).map(([k, label]) => {
    const n = filterOrders(k).length;
    return `<button class="chip ${k === state.statusFilter ? 'active' : ''}" data-f="${k}">${label} (${n})</button>`;
  }).join('');
  $$('#statusChips .chip').forEach((b) => b.addEventListener('click', () => { state.statusFilter = b.dataset.f; renderOrders(); }));

  const list = filterOrders(state.statusFilter);
  if (!list.length) {
    $('#ordersList').innerHTML = '<div class="empty"><div class="big">📭</div>لا توجد طلبات هنا</div>';
    return;
  }
  $('#ordersList').innerHTML = list.map((o) => {
    const phone = String(o.customer?.phone || '').replace(/[^0-9+]/g, '');
    const wa = phone.replace(/^\+/, '').replace(/^00/, '');
    return `
    <div class="card order">
      <div class="head"><span class="id">${shortId(o.id)}</span>${statusBadge(o.status)}</div>
      <div class="muted small">${formatDate(o.createdAt)}</div>
      <div style="margin-top:8px">
        <b>${esc(o.customer?.name)}</b> • <span dir="ltr">${esc(o.customer?.phone)}</span><br>
        <span class="muted">📍 ${esc(o.customer?.address)}</span>
        ${o.note ? `<br><span class="muted">📝 ${esc(o.note)}</span>` : ''}
      </div>
      <ul>${(o.items || []).map((i) => `<li>${esc(i.name)} × ${Number(i.qty)} — ${money(i.price * i.qty, o.currency || cur)}</li>`).join('')}</ul>
      <div class="muted small">التوصيل: ${money(o.delivery, o.currency || cur)}</div>
      <b>الإجمالي: ${money(o.total, o.currency || cur)}</b>
      <div class="actions">
        <select class="btn ghost sm" data-status="${esc(o.id)}" aria-label="حالة الطلب">
          ${Object.entries(STATUSES).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v.label}</option>`).join('')}
        </select>
        ${phone ? `<a class="btn soft sm" href="tel:${esc(phone)}">📞 اتصال</a>
        <a class="btn soft sm" href="https://wa.me/${esc(wa)}" target="_blank" rel="noopener">💬 واتساب</a>` : ''}
      </div>
    </div>`;
  }).join('');

  $$('#ordersList [data-status]').forEach((s) => s.addEventListener('change', async () => {
    try {
      await db.setOrderStatus(s.dataset.status, s.value);
      toast('تم تحديث حالة الطلب ✓');
    } catch { toast('تعذّر التحديث'); }
  }));
}

function filterOrders(f) {
  if (f === 'all') return state.orders;
  if (f === 'active') return state.orders.filter((o) => ['new', 'preparing', 'shipping'].includes(o.status));
  return state.orders.filter((o) => o.status === f);
}

// ------------------------------------------------ products
function renderProducts() {
  const q = state.productSearch.toLowerCase();
  const list = state.products.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q));
  $('#productCount').textContent = `(${state.products.length})`;
  if (!list.length) {
    $('#productsList').innerHTML = `<div class="empty"><div class="big">🏷️</div>${
      state.products.length ? 'لا توجد نتائج' : 'لا توجد منتجات. أضف أول منتج!'}</div>`;
    return;
  }
  $('#productsList').innerHTML = list.map((p) => `
    <div class="card item" data-id="${esc(p.id)}" style="cursor:pointer">
      <div class="thumb">${productImage(p)}</div>
      <div class="info">
        <div class="name">${esc(p.name)}</div>
        <div class="muted small">${esc(p.category || 'بدون تصنيف')}</div>
        <b style="color:var(--primary)">${money(p.price, state.settings.currency)}</b>
      </div>
      ${p.available === false ? '<span class="badge" style="--c:#dc2626">غير متوفر</span>' : '<span class="badge" style="--c:#16a34a">متوفر</span>'}
    </div>`).join('');
  $$('#productsList .item').forEach((el) => el.addEventListener('click', () =>
    openProductForm(state.products.find((p) => p.id === el.dataset.id))));
}

function openProductForm(p = null) {
  const cats = [...new Set(state.products.map((x) => x.category).filter(Boolean))];
  let image = p?.image || '';
  const sheet = openSheet(`
    <h2>${p ? 'تعديل المنتج' : 'منتج جديد'}</h2>
    <form id="productForm">
      <div class="img-preview" id="imgPreview"></div>
      <div class="row" style="margin-bottom:14px">
        <label class="btn soft sm">📷 اختيار صورة<input type="file" accept="image/*" id="imgInput" hidden></label>
        <button type="button" class="btn ghost sm" id="imgRemove">إزالة الصورة</button>
      </div>
      <label class="field"><span>اسم المنتج</span><input name="name" required maxlength="80" value="${esc(p?.name)}"></label>
      <div class="row">
        <label class="field"><span>السعر</span><input name="price" type="number" min="0" step="0.01" required value="${esc(p?.price)}"></label>
        <label class="field"><span>التصنيف</span><input name="category" list="catList" maxlength="40" value="${esc(p?.category)}"></label>
      </div>
      <datalist id="catList">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <label class="field"><span>الوصف</span><textarea name="description" maxlength="500">${esc(p?.description)}</textarea></label>
      <label class="switch"><span>متوفر للبيع</span><input type="checkbox" name="available" ${p?.available === false ? '' : 'checked'}></label>
      <button class="btn block" type="submit">${p ? 'حفظ التعديلات' : 'إضافة المنتج'}</button>
      ${p ? '<button type="button" class="btn danger block" id="deleteBtn" style="margin-top:10px">حذف المنتج</button>' : ''}
    </form>`);

  const form = sheet.querySelector('#productForm');
  const preview = () => {
    sheet.querySelector('#imgPreview').innerHTML = productImage({ name: form.name.value || '؟', image });
  };
  preview();
  form.name.addEventListener('input', () => { if (!image) preview(); });
  sheet.querySelector('#imgInput').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { image = await compressImage(file); preview(); }
    catch (err) { toast(err.message); }
  });
  sheet.querySelector('#imgRemove').addEventListener('click', () => { image = ''; preview(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    const f = new FormData(form);
    const data = {
      name: f.get('name').trim(),
      price: Math.max(0, Number(f.get('price')) || 0),
      category: f.get('category').trim(),
      description: f.get('description').trim(),
      available: form.available.checked,
      image,
    };
    if (p) data.id = p.id;
    try {
      await db.saveProduct(data);
      closeSheet();
      toast(p ? 'تم حفظ التعديلات ✓' : 'تمت إضافة المنتج ✓');
    } catch (err) {
      console.error(err);
      toast('تعذّر الحفظ');
      btn.disabled = false;
    }
  });

  sheet.querySelector('#deleteBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    if (!btn.dataset.armed) { // ضغطة أولى للتنبيه، والثانية للحذف
      btn.dataset.armed = '1';
      btn.textContent = 'اضغط مرة أخرى لتأكيد الحذف';
      return;
    }
    try { await db.deleteProduct(p.id); closeSheet(); toast('تم حذف المنتج'); }
    catch { toast('تعذّر الحذف'); }
  });
}

// ------------------------------------------------ settings
function fillSettings() {
  const form = $('#settingsForm');
  if (form.contains(document.activeElement)) return; // لا تكتب فوق ما يكتبه الأدمن
  const s = state.settings;
  form.storeName.value = s.storeName;
  form.currency.value = s.currency;
  form.deliveryFee.value = s.deliveryFee;
  form.announcement.value = s.announcement || '';
  form.open.checked = s.open !== false;
}

async function saveSettings(e) {
  e.preventDefault();
  const form = e.target;
  try {
    await db.saveSettings({
      storeName: form.storeName.value.trim(),
      currency: form.currency.value.trim(),
      deliveryFee: Math.max(0, Number(form.deliveryFee.value) || 0),
      announcement: form.announcement.value.trim(),
      open: form.open.checked,
    });
    form.querySelector('button[type=submit]').blur();
    toast('تم حفظ الإعدادات ✓');
  } catch { toast('تعذّر الحفظ'); }
}
