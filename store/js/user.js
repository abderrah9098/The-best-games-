import { getDB, isDemo, DEFAULT_SETTINGS } from './db.js';
import {
  $, $$, esc, money, formatDate, statusBadge, productImage, toast, openSheet, closeSheet,
  registerSW, STATUSES, STATUS_FLOW,
} from './ui.js';

const CART_KEY = 'store-cart';
const ORDERS_KEY = 'store-my-orders';
const CUSTOMER_KEY = 'store-customer';

const state = {
  settings: { ...DEFAULT_SETTINGS },
  products: [],
  cart: JSON.parse(localStorage.getItem(CART_KEY) || '{}'),
  myOrderIds: JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]'),
  orders: {},
  category: 'all',
  search: '',
  view: 'shop',
};

let db;
const orderWatchers = {};

init();

async function init() {
  registerSW();
  db = await getDB();
  $('#demoAdminLink').classList.toggle('hidden', !isDemo);
  db.watchSettings((s) => { state.settings = s; renderHeader(); renderShop(); renderCart(); });
  db.watchProducts((list) => { state.products = list; renderShop(); renderCart(); });
  state.myOrderIds.forEach(watchMyOrder);

  $('#search').addEventListener('input', (e) => { state.search = e.target.value.trim(); renderShop(); });
  $$('.bottom-nav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.view)));
  $('#cartTopBtn').addEventListener('click', () => show('cart'));
  renderCartBadge();
}

function show(view) {
  state.view = view;
  $$('.bottom-nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  ['shop', 'cart', 'orders'].forEach((v) => $('#view-' + v).classList.toggle('hidden', v !== view));
  if (view === 'cart') renderCart();
  if (view === 'orders') renderOrders();
  window.scrollTo(0, 0);
}

// ------------------------------------------------ header
function renderHeader() {
  const s = state.settings;
  $('#storeName').textContent = s.storeName;
  document.title = s.storeName;
  $('#announce').textContent = s.announcement || '';
  $('#announce').classList.toggle('hidden', !s.announcement);
  $('#closedBanner').classList.toggle('hidden', s.open !== false);
}

// ------------------------------------------------ shop
function renderShop() {
  const cats = [...new Set(state.products.map((p) => p.category).filter(Boolean))];
  if (state.category !== 'all' && !cats.includes(state.category)) state.category = 'all';
  $('#chips').innerHTML = ['all', ...cats].map((c) =>
    `<button class="chip ${c === state.category ? 'active' : ''}" data-cat="${esc(c)}">${c === 'all' ? 'الكل' : esc(c)}</button>`).join('');
  $$('#chips .chip').forEach((b) => b.addEventListener('click', () => { state.category = b.dataset.cat; renderShop(); }));

  const q = state.search.toLowerCase();
  const list = state.products.filter((p) =>
    (state.category === 'all' || p.category === state.category) &&
    (!q || p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q)));

  if (!list.length) {
    $('#grid').innerHTML = `<div class="empty" style="grid-column:1/-1"><div class="big">🔍</div>${
      state.products.length ? 'لا توجد منتجات مطابقة' : 'لا توجد منتجات بعد'}</div>`;
    return;
  }
  $('#grid').innerHTML = list.map((p) => `
    <article class="card product" data-id="${esc(p.id)}">
      <div class="thumb">${productImage(p)}${p.available === false ? '<div class="soldout">غير متوفر</div>' : ''}</div>
      <div class="body">
        <div class="name">${esc(p.name)}</div>
        <div class="foot">
          <span class="price">${money(p.price, state.settings.currency)}</span>
          ${p.available === false ? '' : `<button class="add-btn" data-add="${esc(p.id)}" aria-label="أضف للسلة">+</button>`}
        </div>
      </div>
    </article>`).join('');

  $$('#grid .product').forEach((el) => el.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    if (add) { addToCart(add.dataset.add); return; }
    openProduct(el.dataset.id);
  }));
}

function openProduct(id) {
  const p = state.products.find((x) => x.id === id);
  if (!p) return;
  const sheet = openSheet(`
    <div class="detail-img">${productImage(p)}</div>
    <h2>${esc(p.name)}</h2>
    ${p.category ? `<span class="chip">${esc(p.category)}</span>` : ''}
    <p class="muted">${esc(p.description || '')}</p>
    <div class="row" style="align-items:center;margin-top:16px">
      <b style="font-size:22px;color:var(--primary)">${money(p.price, state.settings.currency)}</b>
      ${p.available === false
        ? '<button class="btn block" disabled>غير متوفر</button>'
        : '<button class="btn block" id="sheetAdd">أضف إلى السلة 🛒</button>'}
    </div>`);
  sheet.querySelector('#sheetAdd')?.addEventListener('click', () => { addToCart(p.id); closeSheet(); });
}

// ------------------------------------------------ cart
function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(state.cart));
  renderCartBadge();
}
function addToCart(id) {
  state.cart[id] = (state.cart[id] || 0) + 1;
  saveCart();
  toast('تمت الإضافة إلى السلة ✓');
}
function changeQty(id, delta) {
  state.cart[id] = (state.cart[id] || 0) + delta;
  if (state.cart[id] <= 0) delete state.cart[id];
  saveCart();
  renderCart();
}
function cartLines() {
  return Object.entries(state.cart)
    .map(([id, qty]) => ({ product: state.products.find((p) => p.id === id), qty }))
    .filter((l) => l.product && l.product.available !== false);
}
function cartTotals() {
  const lines = cartLines();
  const subtotal = lines.reduce((s, l) => s + Number(l.product.price) * l.qty, 0);
  const delivery = lines.length ? Number(state.settings.deliveryFee) || 0 : 0;
  return { lines, subtotal, delivery, total: subtotal + delivery };
}
function renderCartBadge() {
  const n = Object.values(state.cart).reduce((a, b) => a + b, 0);
  $('#cartBadge').textContent = n;
  $('#cartBadge').classList.toggle('hidden', !n);
}

function renderCart() {
  if (state.view !== 'cart') return;
  const cur = state.settings.currency;
  const { lines, subtotal, delivery, total } = cartTotals();
  if (!lines.length) {
    $('#cartList').innerHTML = `<div class="empty"><div class="big">🛒</div>السلة فارغة<br><br>
      <button class="btn soft" id="goShop">تصفح المنتجات</button></div>`;
    $('#cartSummary').innerHTML = '';
    $('#goShop').addEventListener('click', () => show('shop'));
    return;
  }
  $('#cartList').innerHTML = lines.map(({ product: p, qty }) => `
    <div class="card item">
      <div class="thumb">${productImage(p)}</div>
      <div class="info">
        <div class="name">${esc(p.name)}</div>
        <div class="muted small">${money(p.price, cur)}</div>
      </div>
      <div class="qty">
        <button data-qty="${esc(p.id)}" data-d="1">+</button>
        <span>${qty}</span>
        <button data-qty="${esc(p.id)}" data-d="-1">−</button>
      </div>
    </div>`).join('');
  $$('#cartList [data-qty]').forEach((b) => b.addEventListener('click', () => changeQty(b.dataset.qty, +b.dataset.d)));

  const closed = state.settings.open === false;
  $('#cartSummary').innerHTML = `
    <div class="card summary" style="margin-top:12px">
      <div class="line"><span>المجموع</span><span>${money(subtotal, cur)}</span></div>
      <div class="line"><span>التوصيل</span><span>${delivery ? money(delivery, cur) : 'مجاني'}</span></div>
      <div class="line total"><span>الإجمالي</span><span>${money(total, cur)}</span></div>
    </div>
    <button class="btn block" id="checkoutBtn" style="margin-top:12px" ${closed ? 'disabled' : ''}>
      ${closed ? 'المتجر مغلق حالياً' : 'إتمام الطلب'}</button>`;
  $('#checkoutBtn').addEventListener('click', openCheckout);
}

function openCheckout() {
  const c = JSON.parse(localStorage.getItem(CUSTOMER_KEY) || '{}');
  const { total } = cartTotals();
  const sheet = openSheet(`
    <h2>بيانات التوصيل</h2>
    <form id="checkoutForm">
      <label class="field"><span>الاسم</span><input name="name" required maxlength="80" value="${esc(c.name)}"></label>
      <label class="field"><span>رقم الجوال</span><input name="phone" type="tel" required maxlength="20" pattern="[0-9+ ]{7,20}" dir="ltr" value="${esc(c.phone)}"></label>
      <label class="field"><span>العنوان</span><textarea name="address" required maxlength="300">${esc(c.address)}</textarea></label>
      <label class="field"><span>ملاحظات (اختياري)</span><input name="note" maxlength="300"></label>
      <p class="muted small">💵 الدفع عند الاستلام</p>
      <button class="btn block" type="submit">تأكيد الطلب • ${money(total, state.settings.currency)}</button>
    </form>`);

  sheet.querySelector('#checkoutForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    const f = Object.fromEntries(new FormData(e.target));
    const customer = { name: f.name.trim(), phone: f.phone.trim(), address: f.address.trim() };
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(customer));
    const t = cartTotals();
    try {
      const id = await db.placeOrder({
        customer,
        note: (f.note || '').trim(),
        items: t.lines.map(({ product: p, qty }) => ({ id: p.id, name: p.name, price: Number(p.price), qty })),
        subtotal: t.subtotal,
        delivery: t.delivery,
        total: t.total,
        currency: state.settings.currency,
      });
      state.myOrderIds.unshift(id);
      localStorage.setItem(ORDERS_KEY, JSON.stringify(state.myOrderIds));
      watchMyOrder(id);
      state.cart = {};
      saveCart();
      closeSheet();
      toast('تم إرسال طلبك بنجاح 🎉');
      show('orders');
    } catch (err) {
      console.error(err);
      toast('تعذّر إرسال الطلب، حاول مرة أخرى');
      btn.disabled = false;
    }
  });
}

// ------------------------------------------------ my orders
function watchMyOrder(id) {
  if (orderWatchers[id]) return;
  orderWatchers[id] = db.watchOrder(id, (o) => {
    const prev = state.orders[id];
    state.orders[id] = o;
    if (prev && o && prev.status !== o.status) toast(`طلبك ${shortId(id)}: ${STATUSES[o.status]?.label}`);
    renderOrders();
  });
}
const shortId = (id) => '#' + id.slice(-6).toUpperCase();

function renderOrders() {
  if (state.view !== 'orders') return;
  const orders = state.myOrderIds.map((id) => state.orders[id]).filter(Boolean);
  if (!orders.length) {
    $('#ordersList').innerHTML = '<div class="empty"><div class="big">📦</div>لا توجد طلبات بعد</div>';
    return;
  }
  $('#ordersList').innerHTML = orders.map((o) => {
    const step = STATUS_FLOW.indexOf(o.status);
    return `
    <div class="card order">
      <div class="head"><span class="id">${shortId(o.id)}</span>${statusBadge(o.status)}</div>
      <div class="muted small">${formatDate(o.createdAt)}</div>
      ${o.status === 'cancelled' ? '' : `
        <div class="progress">${STATUS_FLOW.map((_, i) => `<div class="${i <= step ? 'done' : ''}"></div>`).join('')}</div>
        <div class="progress-labels">${STATUS_FLOW.map((s) => `<span>${STATUSES[s].label}</span>`).join('')}</div>`}
      <ul>${(o.items || []).map((i) => `<li>${esc(i.name)} × ${i.qty}</li>`).join('')}</ul>
      <b>الإجمالي: ${money(o.total, o.currency || state.settings.currency)}</b>
    </div>`;
  }).join('');
}
