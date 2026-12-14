// طبقة البيانات: نفس الواجهة سواء في وضع التجربة (localStorage) أو Firebase
import { firebaseConfig } from './firebase-config.js';

const FIREBASE_VERSION = '10.12.2';
export const DEMO_PASSWORD = 'admin123';

export const DEFAULT_SETTINGS = {
  storeName: 'متجري',
  currency: 'ر.س',
  deliveryFee: 0,
  announcement: '',
  open: true,
};

export const isDemo = !firebaseConfig;

let backendPromise;
export function getDB() {
  if (!backendPromise) {
    backendPromise = isDemo ? Promise.resolve(createLocal()) : createFirebase(firebaseConfig);
  }
  return backendPromise;
}

// ---------------------------------------------------------------
//  وضع التجربة: localStorage مع مزامنة بين التبويبات
// ---------------------------------------------------------------
function createLocal() {
  const KEY = 'store-demo-v1';
  const AUTH_KEY = 'store-demo-admin';
  const listeners = new Set();
  const authListeners = new Set();

  const load = () => {
    try {
      const s = JSON.parse(localStorage.getItem(KEY));
      if (s && s.products) return s;
    } catch {}
    return seed();
  };
  let state = load();

  const emit = () => listeners.forEach((fn) => fn());
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(state));
    emit();
  };
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) { state = load(); emit(); }
  });

  const watch = (select, cb) => {
    const fn = () => cb(structuredClone(select()));
    listeners.add(fn);
    fn();
    return () => listeners.delete(fn);
  };
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const currentUser = () => (localStorage.getItem(AUTH_KEY) ? { email: 'demo@admin' } : null);

  return {
    watchSettings: (cb) => watch(() => ({ ...DEFAULT_SETTINGS, ...state.settings }), cb),
    saveSettings: async (s) => { state.settings = { ...state.settings, ...s }; save(); },

    watchProducts: (cb) => watch(() => [...state.products].sort((a, b) => b.createdAt - a.createdAt), cb),
    saveProduct: async (p) => {
      if (p.id) {
        const i = state.products.findIndex((x) => x.id === p.id);
        if (i >= 0) state.products[i] = { ...state.products[i], ...p };
      } else {
        state.products.push({ ...p, id: newId(), createdAt: Date.now() });
      }
      save();
    },
    deleteProduct: async (id) => { state.products = state.products.filter((p) => p.id !== id); save(); },

    placeOrder: async (o) => {
      const id = newId();
      state.orders.push({ ...o, id, status: 'new', createdAt: Date.now() });
      save();
      return id;
    },
    watchOrder: (id, cb) => watch(() => state.orders.find((o) => o.id === id) || null, cb),
    watchOrders: (cb) => watch(() => [...state.orders].sort((a, b) => b.createdAt - a.createdAt), cb),
    setOrderStatus: async (id, status) => {
      const o = state.orders.find((x) => x.id === id);
      if (o) { o.status = status; save(); }
    },

    login: async (_email, password) => {
      if (password !== DEMO_PASSWORD) throw new Error('كلمة المرور غير صحيحة');
      localStorage.setItem(AUTH_KEY, '1');
      authListeners.forEach((fn) => fn(currentUser()));
    },
    logout: async () => {
      localStorage.removeItem(AUTH_KEY);
      authListeners.forEach((fn) => fn(null));
    },
    onAuth: (cb) => { authListeners.add(cb); cb(currentUser()); return () => authListeners.delete(cb); },
  };
}

function seed() {
  const now = Date.now();
  const p = (i, name, price, category, description) => ({
    id: 'demo' + i, name, price, category, description, image: '', available: true, createdAt: now - i * 1000,
  });
  return {
    settings: { ...DEFAULT_SETTINGS, announcement: 'أهلاً بك! التوصيل مجاني لفترة محدودة 🎉' },
    products: [
      p(1, 'قهوة عربية', 35, 'مشروبات', 'قهوة عربية بالهيل، 250 غرام.'),
      p(2, 'تمر سكري', 45, 'أطعمة', 'تمر سكري فاخر، علبة 1 كيلو.'),
      p(3, 'عسل سدر', 120, 'أطعمة', 'عسل سدر طبيعي، 500 غرام.'),
      p(4, 'شاي أخضر', 18, 'مشروبات', 'شاي أخضر بالنعناع، 25 كيس.'),
      p(5, 'معمول بالتمر', 30, 'حلويات', 'معمول طازج، 12 قطعة.'),
      p(6, 'كيكة شوكولاتة', 55, 'حلويات', 'كيكة شوكولاتة تكفي 8 أشخاص.'),
    ],
    orders: [],
  };
}

// ---------------------------------------------------------------
//  Firebase: Firestore للبيانات + Authentication لدخول الأدمن
// ---------------------------------------------------------------
async function createFirebase(cfg) {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
  const [{ initializeApp }, fs, au] = await Promise.all([
    import(base + 'firebase-app.js'),
    import(base + 'firebase-firestore.js'),
    import(base + 'firebase-auth.js'),
  ]);
  const app = initializeApp(cfg);
  const db = fs.getFirestore(app);
  const auth = au.getAuth(app);
  const { collection, doc, onSnapshot, query, orderBy, addDoc, setDoc, updateDoc, deleteDoc, serverTimestamp } = fs;

  const toMillis = (v) => (v && v.toMillis ? v.toMillis() : typeof v === 'number' ? v : Date.now());
  const fromDoc = (d) => {
    const data = d.data({ serverTimestamps: 'estimate' });
    return { id: d.id, ...data, createdAt: toMillis(data.createdAt) };
  };
  const onErr = (cb, fallback) => (err) => { console.error(err); cb(fallback); };

  return {
    watchSettings: (cb) =>
      onSnapshot(doc(db, 'meta', 'settings'), (d) => cb({ ...DEFAULT_SETTINGS, ...(d.data() || {}) }),
        onErr(cb, { ...DEFAULT_SETTINGS })),
    saveSettings: (s) => setDoc(doc(db, 'meta', 'settings'), s, { merge: true }),

    watchProducts: (cb) =>
      onSnapshot(query(collection(db, 'products'), orderBy('createdAt', 'desc')),
        (s) => cb(s.docs.map(fromDoc)), onErr(cb, [])),
    saveProduct: async (p) => {
      const { id, ...data } = p;
      delete data.createdAt;
      if (id) await updateDoc(doc(db, 'products', id), data);
      else await addDoc(collection(db, 'products'), { ...data, createdAt: serverTimestamp() });
    },
    deleteProduct: (id) => deleteDoc(doc(db, 'products', id)),

    placeOrder: async (o) =>
      (await addDoc(collection(db, 'orders'), { ...o, status: 'new', createdAt: serverTimestamp() })).id,
    watchOrder: (id, cb) =>
      onSnapshot(doc(db, 'orders', id), (d) => cb(d.exists() ? fromDoc(d) : null), onErr(cb, null)),
    watchOrders: (cb) =>
      onSnapshot(query(collection(db, 'orders'), orderBy('createdAt', 'desc')),
        (s) => cb(s.docs.map(fromDoc)), onErr(cb, [])),
    setOrderStatus: (id, status) => updateDoc(doc(db, 'orders', id), { status }),

    login: async (email, password) => {
      try {
        await au.signInWithEmailAndPassword(auth, email, password);
      } catch {
        throw new Error('البريد أو كلمة المرور غير صحيحة');
      }
    },
    logout: () => au.signOut(auth),
    onAuth: (cb) => au.onAuthStateChanged(auth, cb),
  };
}
