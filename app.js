import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {
  getFirestore,
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  orderBy,
  runTransaction,
  serverTimestamp,
  getDocs
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js';
import {
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';

// 1) WHATSAPP DE LA TIENDA (Honduras +504)
const WHATSAPP_PHONE = '50492076176';

// 2) ENVÍO POR MÉTODO DE PAGO (L)
const SHIPPING_CONTRA_ENTREGA = 50;
const SHIPPING_TRANSFERENCIA = 0;

// 3) SOLO ESTOS DOS CORREOS TIENEN ACCESO AL PANEL ADMIN
const ALLOWED_ADMINS = [
  'angxlyanxz@gmail.com',
  'genesisduarte727@gmail.com'
];

// 4) ACCESO OCULTO AL PANEL ADMIN
const ADMIN_HASH = '#xmaison-staff';

// 5) CONFIGURACIÓN DE FIREBASE (X.MAISON BOUTIQUE)
const firebaseConfig = {
  apiKey: 'AIzaSyDySXsP-DxTDWxbIjb1xRdu-nN-9oMi8Q8',
  authDomain: 'x-maison-beutique.firebaseapp.com',
  projectId: 'x-maison-beutique',
  storageBucket: 'x-maison-beutique.firebasestorage.app',
  messagingSenderId: '1037630111843',
  appId: '1:1037630111843:web:87961c36b2aa56f078f856'
};

const isConfigured =
  firebaseConfig.apiKey && !firebaseConfig.apiKey.includes('TU_API_KEY');

const banner = document.getElementById('config-banner');
if (!isConfigured) banner.classList.remove('hidden');

const DEFAULT_IMG =
  'https://images.unsplash.com/photo-1523381210434-271e8be1f52b?auto=format&fit=crop&w=800&q=80';

let db = null;
let auth = null;
let isAdmin = false;
let adminRevealed = false;
let unsubOrders = null;

let productsCache = [];
let ordersCache = [];
let currentCategory = 'Todas';
let searchTerm = '';
let cart = JSON.parse(localStorage.getItem('xmaison_cart') || '[]');
let uploadedImageDataUrl = '';

function isAllowedAdminEmail(email) {
  return ALLOWED_ADMINS.includes(String(email || '').trim().toLowerCase());
}

function sanitizeImageUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) return DEFAULT_IMG;
  if (raw.startsWith('data:image/')) return raw;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.href
      : DEFAULT_IMG;
  } catch {
    return DEFAULT_IMG;
  }
}

function showToast(text) {
  const toast = document.getElementById('toast');
  toast.textContent = text;
  toast.classList.remove('hidden');
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => toast.classList.add('hidden'), 2600);
}

function saveCart() {
  localStorage.setItem('xmaison_cart', JSON.stringify(cart));
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (m) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[m]);
}

function getShippingCost(methodPago = document.getElementById('metodo_pago')?.value) {
  if (cart.length === 0) return 0;
  return methodPago === 'Transferencia' ? SHIPPING_TRANSFERENCIA : SHIPPING_CONTRA_ENTREGA;
}

function updateShippingBanner() {
  const methodPago = document.getElementById('metodo_pago')?.value;
  const infoEl = document.getElementById('envio-info');
  if (!infoEl) return;

  if (methodPago === 'Transferencia') {
    infoEl.className = 'shipping-info free';
    infoEl.textContent = 'Envío GRATIS pagando por transferencia bancaria';
  } else {
    infoEl.className = 'shipping-info delivery';
    infoEl.textContent = 'Envío: L 50.00 en pago contra entrega';
  }
}

function switchView(viewName) {
  if ((viewName === 'inventario' || viewName === 'pedidos') && !isAdmin) {
    openLoginModal();
    return;
  }
  document.querySelectorAll('#main-tabs button').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === viewName);
  });
  document.querySelectorAll('.view').forEach((v) => {
    v.classList.toggle('active', v.id === `view-${viewName}`);
  });
  if (viewName === 'inventario') renderInventory();
  if (viewName === 'pedidos') renderOrders();
}

document.getElementById('main-tabs').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-view]');
  if (btn) switchView(btn.dataset.view);
});

document.getElementById('cart-toggle').addEventListener('click', () => {
  switchView('tienda');
  document.getElementById('cart-panel').scrollIntoView({ behavior: 'smooth' });
});

// Modal Admin + acceso oculto
const loginModal = document.getElementById('login-modal');
function openLoginModal() {
  document.getElementById('login-msg').textContent = '';
  loginModal.classList.remove('hidden');
}
function closeLoginModal() {
  loginModal.classList.add('hidden');
}

function revealAdminLogin() {
  adminRevealed = true;
  syncAdminUI();
  openLoginModal();
}

function checkAdminHash() {
  if (window.location.hash === ADMIN_HASH) {
    revealAdminLogin();
  }
}

let brandClicks = 0;
let brandClickTimer = null;

const brandTrigger = document.querySelector('.brand');
brandTrigger?.addEventListener('click', () => {
  brandClicks += 1;
  clearTimeout(brandClickTimer);
  brandClickTimer = setTimeout(() => {
    brandClicks = 0;
  }, 1500);

  if (brandClicks >= 5) {
    brandClicks = 0;
    revealAdminLogin();
  }
});

brandTrigger?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    brandTrigger.click();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    revealAdminLogin();
  }
});

window.addEventListener('hashchange', checkAdminHash);

document.getElementById('admin-login-btn').addEventListener('click', openLoginModal);
document.getElementById('close-login-modal').addEventListener('click', closeLoginModal);
loginModal.addEventListener('click', (e) => {
  if (e.target === loginModal) closeLoginModal();
});

document.getElementById('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!auth) return showToast('Configura Firebase primero');

  const emailInput = document.getElementById('admin_email').value.trim().toLowerCase();
  const passwordInput = document.getElementById('admin_password').value;
  const msg = document.getElementById('login-msg');

  if (!isAllowedAdminEmail(emailInput)) {
    msg.style.color = '#c53030';
    msg.textContent = 'Este correo no está autorizado como administrador.';
    return;
  }

  msg.style.color = '#7a626b';
  msg.textContent = 'Verificando...';

  try {
    await signInWithEmailAndPassword(auth, emailInput, passwordInput);
    e.target.reset();
    closeLoginModal();
    showToast('Bienvenida al panel admin 🎀');
    switchView('inventario');
  } catch {
    msg.style.color = '#c53030';
    msg.textContent = 'Correo o contraseña incorrectos.';
  }
});

document.getElementById('admin-logout-btn').addEventListener('click', async () => {
  if (!auth) return;
  adminRevealed = false;
  await signOut(auth);
  showToast('Sesión cerrada');
});

function syncAdminUI() {
  document.querySelectorAll('.admin-only').forEach((el) => {
    el.classList.toggle('hidden', !isAdmin);
  });

  const loginBtn = document.getElementById('admin-login-btn');
  const shouldShowLogin = !isAdmin && (adminRevealed || window.location.hash === ADMIN_HASH);
  loginBtn.classList.toggle('hidden', !shouldShowLogin);

  document.getElementById('admin-logout-btn').classList.toggle('hidden', !isAdmin);

  const activeView = document.querySelector('.view.active')?.id;
  if (!isAdmin && (activeView === 'view-inventario' || activeView === 'view-pedidos')) {
    switchView('tienda');
  }
}

// Filtros y búsqueda
document.getElementById('category-filters').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cat]');
  if (!btn) return;
  document.querySelectorAll('#category-filters button').forEach((b) => b.classList.remove('active'));
  btn.classList.add('active');
  currentCategory = btn.dataset.cat;
  renderProducts();
});

document.getElementById('search-input').addEventListener('input', (e) => {
  searchTerm = e.target.value.trim().toLowerCase();
  renderProducts();
});

function renderProducts() {
  const grid = document.getElementById('catalog-grid');
  const filtered = productsCache.filter((p) => {
    const matchCat = currentCategory === 'Todas' || p.categoria === currentCategory;
    const matchSearch =
      !searchTerm ||
      (p.nombre || '').toLowerCase().includes(searchTerm) ||
      (p.talla || '').toLowerCase().includes(searchTerm);
    return matchCat && matchSearch;
  });

  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state">
      ${productsCache.length === 0
        ? 'Aún no hay prendas publicadas.'
        : 'No se encontraron prendas con ese filtro.'}
    </div>`;
    return;
  }

  grid.innerHTML = filtered.map((p, idx) => {
    const stock = Number(p.stock || 0);
    const stockClass = stock <= 0 ? 'stock-out' : stock <= 3 ? 'stock-low' : 'stock-ok';
    const stockText = stock <= 0 ? 'Agotado' : `Stock: ${stock}`;
    return `
      <article class="card" style="animation-delay:${Math.min(idx * 45, 270)}ms">
        <img src="${escapeHtml(sanitizeImageUrl(p.imagen_url))}" alt="${escapeHtml(p.nombre)}" loading="lazy" />
        <div class="card-body">
          <div class="meta">${escapeHtml(p.categoria)} · Talla ${escapeHtml(p.talla)} · <span class="${stockClass}">${stockText}</span></div>
          <h3>${escapeHtml(p.nombre)}</h3>
          <div class="price">L ${Number(p.precio || 0).toFixed(2)}</div>
          <button class="btn-primary add-btn" data-id="${escapeHtml(p.id)}" ${stock <= 0 ? 'disabled' : ''}>
            ${stock <= 0 ? 'Sin stock' : 'Agregar al carrito'}
          </button>
        </div>
      </article>
    `;
  }).join('');

  grid.querySelectorAll('.add-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const prod = productsCache.find((x) => x.id === btn.dataset.id);
      if (!prod) return;
      const existing = cart.find((i) => i.id === prod.id);
      if (existing) {
        if (existing.cantidad >= Number(prod.stock)) return showToast('Sin más stock disponible');
        existing.cantidad += 1;
      } else {
        cart.push({
          id: prod.id,
          nombre: prod.nombre,
          talla: prod.talla,
          precio: Number(prod.precio),
          cantidad: 1
        });
      }
      saveCart();
      renderCart();
      showToast(`${prod.nombre} agregado`);
    });
  });
}

function renderInventory() {
  if (!isAdmin) return;
  const body = document.getElementById('inventory-body');
  if (productsCache.length === 0) {
    body.innerHTML = '<tr><td colspan="6" class="meta">Sin productos registrados.</td></tr>';
    return;
  }

  body.innerHTML = productsCache.map((p) => `
    <tr>
      <td><strong>${escapeHtml(p.nombre)}</strong></td>
      <td>${escapeHtml(p.categoria)}</td>
      <td>${escapeHtml(p.talla)}</td>
      <td>L ${Number(p.precio || 0).toFixed(2)}</td>
      <td><input class="stock-input" type="number" min="0" value="${Number(p.stock || 0)}" data-stock-id="${escapeHtml(p.id)}" /></td>
      <td><button class="btn-danger del-btn" data-id="${escapeHtml(p.id)}">Eliminar</button></td>
    </tr>
  `).join('');

  body.querySelectorAll('.stock-input').forEach((inp) => {
    inp.addEventListener('change', async (e) => {
      if (!isAdmin) return openLoginModal();
      const newStock = Math.max(0, Number(e.target.value || 0));
      try {
        await updateDoc(doc(db, 'productos', e.target.dataset.stockId), { stock: newStock });
        showToast('Stock actualizado');
      } catch (err) {
        showToast(err.message || 'Error al actualizar stock');
      }
    });
  });

  body.querySelectorAll('.del-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!isAdmin) return openLoginModal();
      if (!confirm('¿Eliminar esta prenda?')) return;
      try {
        await deleteDoc(doc(db, 'productos', btn.dataset.id));
        cart = cart.filter((i) => i.id !== btn.dataset.id);
        saveCart();
        renderCart();
        showToast('Prenda eliminada');
      } catch (err) {
        showToast(err.message || 'Error al eliminar prenda');
      }
    });
  });
}

function renderCart() {
  const container = document.getElementById('cart-items');
  const methodPago = document.getElementById('metodo_pago')?.value || 'Contra entrega';
  const totalQty = cart.reduce((acc, i) => acc + i.cantidad, 0);
  const subtotal = cart.reduce((acc, i) => acc + i.precio * i.cantidad, 0);
  const shipping = getShippingCost(methodPago);
  const total = subtotal + shipping;

  updateShippingBanner();

  document.getElementById('cart-count').textContent = totalQty;
  document.getElementById('cart-subtotal').textContent = subtotal.toFixed(2);
  document.getElementById('cart-shipping').textContent =
    cart.length === 0 ? 'L 0.00' : shipping === 0 ? 'GRATIS' : `L ${shipping.toFixed(2)}`;
  document.getElementById('cart-total').textContent = total.toFixed(2);

  if (cart.length === 0) {
    container.innerHTML = '<p class="meta">Tu carrito está vacío.</p>';
    return;
  }

  container.innerHTML = cart.map((i) => `
    <div class="cart-item">
      <div>
        <strong>${escapeHtml(i.nombre)}</strong><br />
        <span class="meta">Talla ${escapeHtml(i.talla || '-')} · L ${Number(i.precio).toFixed(2)}</span>
      </div>
      <div class="qty-controls">
        <button class="qty-btn" type="button" data-act="dec" data-id="${escapeHtml(i.id)}">-</button>
        <span>${i.cantidad}</span>
        <button class="qty-btn" type="button" data-act="inc" data-id="${escapeHtml(i.id)}">+</button>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.qty-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = cart.find((x) => x.id === btn.dataset.id);
      if (!item) return;
      const prod = productsCache.find((p) => p.id === item.id);
      if (btn.dataset.act === 'inc') {
        if (prod && item.cantidad >= Number(prod.stock)) return showToast('Sin más stock disponible');
        item.cantidad += 1;
      } else {
        item.cantidad -= 1;
        if (item.cantidad <= 0) cart = cart.filter((x) => x.id !== item.id);
      }
      saveCart();
      renderCart();
    });
  });
}

document.getElementById('metodo_pago').addEventListener('change', () => {
  renderCart();
});

document.getElementById('clear-cart').addEventListener('click', () => {
  cart = [];
  saveCart();
  renderCart();
});

function renderOrders() {
  if (!isAdmin) return;
  const body = document.getElementById('orders-body');
  const pending = ordersCache.filter((o) => o.estado === 'Pendiente').length;
  document.getElementById('pending-count').textContent = pending;

  if (ordersCache.length === 0) {
    body.innerHTML = '<tr><td colspan="7" class="meta">Aún no hay pedidos.</td></tr>';
    return;
  }

  body.innerHTML = ordersCache.map((o) => {
    const resumen = (o.items || []).map((it) => `${it.cantidad}x ${escapeHtml(it.nombre)}`).join(', ');
    const envioLabel = Number(o.envio || 0) === 0 ? 'Envío GRATIS' : `Envío L ${Number(o.envio).toFixed(2)}`;
    return `
      <tr>
        <td><strong>${escapeHtml(o.cliente_nombre)}</strong></td>
        <td>${escapeHtml(o.cliente_telefono)}</td>
        <td>${escapeHtml(o.direccion)}</td>
        <td class="meta">${resumen}</td>
        <td>${escapeHtml(o.metodo_pago)}<br /><span class="meta">${envioLabel}</span></td>
        <td><strong>L ${Number(o.total || 0).toFixed(2)}</strong></td>
        <td>
          <select data-order-id="${escapeHtml(o.id)}" class="order-status">
            ${['Pendiente', 'Confirmado', 'Enviado', 'Cancelado'].map((st) =>
              `<option value="${st}" ${o.estado === st ? 'selected' : ''}>${st}</option>`
            ).join('')}
          </select>
        </td>
      </tr>
    `;
  }).join('');

  body.querySelectorAll('.order-status').forEach((sel) => {
    sel.addEventListener('change', async (e) => {
      if (!isAdmin) return openLoginModal();
      try {
        await updateDoc(doc(db, 'pedidos', e.target.dataset.orderId), { estado: e.target.value });
        showToast('Estado actualizado');
      } catch (err) {
        showToast(err.message || 'Error al actualizar estado');
      }
    });
  });
}

if (isConfigured) {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  auth = getAuth(app);

  onSnapshot(
    query(collection(db, 'productos'), orderBy('nombre')),
    (snap) => {
      productsCache = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      renderProducts();
      renderInventory();
    },
    () => showToast('No se pudo cargar el catálogo')
  );

  onAuthStateChanged(auth, async (user) => {
    const authorized = Boolean(user && isAllowedAdminEmail(user.email));

    if (user && !authorized) {
      await signOut(auth);
      isAdmin = false;
      syncAdminUI();
      showToast('Cuenta no autorizada');
      return;
    }

    isAdmin = authorized;
    syncAdminUI();

    if (unsubOrders) {
      unsubOrders();
      unsubOrders = null;
    }

    if (isAdmin) {
      renderInventory();
      unsubOrders = onSnapshot(
        query(collection(db, 'pedidos'), orderBy('creado_en', 'desc')),
        (snap) => {
          ordersCache = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          renderOrders();
        },
        () => showToast('No se pudieron cargar los pedidos')
      );
    } else {
      ordersCache = [];
      document.getElementById('pending-count').textContent = '0';
    }
  });
} else {
  renderProducts();
}

// Subida de foto desde archivos (comprimida para Firestore Spark)
const imgFileInput = document.getElementById('p_imagen_file');
const imgPreviewWrap = document.getElementById('p_imagen_preview_wrap');
const imgPreview = document.getElementById('p_imagen_preview');
const imgClearBtn = document.getElementById('p_imagen_clear');

function compressImageToDataUrl(file, maxWidth = 800, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Archivo de imagen no válido.'));
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

imgFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    uploadedImageDataUrl = await compressImageToDataUrl(file);
    imgPreview.src = uploadedImageDataUrl;
    imgPreviewWrap.classList.remove('hidden');
  } catch (err) {
    uploadedImageDataUrl = '';
    showToast(err.message);
  }
});

imgClearBtn?.addEventListener('click', () => {
  uploadedImageDataUrl = '';
  imgFileInput.value = '';
  imgPreview.src = '';
  imgPreviewWrap.classList.add('hidden');
});

// Inventario Admin
document.getElementById('add-product-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!isAdmin || !db) return openLoginModal();

  const msg = document.getElementById('product-msg');
  try {
    await addDoc(collection(db, 'productos'), {
      nombre: document.getElementById('p_nombre').value.trim(),
      categoria: document.getElementById('p_categoria').value,
      talla: document.getElementById('p_talla').value.trim(),
      precio: Number(document.getElementById('p_precio').value),
      stock: Number(document.getElementById('p_stock').value),
      imagen_url: sanitizeImageUrl(
        uploadedImageDataUrl || document.getElementById('p_imagen').value
      )
    });
    e.target.reset();
    uploadedImageDataUrl = '';
    imgPreview.src = '';
    imgPreviewWrap.classList.add('hidden');
    msg.style.color = '#2f855a';
    msg.textContent = 'Prenda guardada en Firestore.';
  } catch (err) {
    msg.style.color = '#c53030';
    msg.textContent = err.message;
  }
});

document.getElementById('seed-btn').addEventListener('click', async () => {
  if (!isAdmin || !db) return openLoginModal();
  const existing = await getDocs(collection(db, 'productos'));
  if (!existing.empty) return showToast('Ya tienes productos cargados');

  const samples = [
    { nombre: 'Camiseta Coquette Algodón', categoria: 'Camisetas', talla: 'M', precio: 480, stock: 25, imagen_url: 'https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=800&q=80' },
    { nombre: 'Jean Recto Lavado Medio', categoria: 'Pantalones', talla: '32', precio: 950, stock: 15, imagen_url: 'https://images.unsplash.com/photo-1542272604-787c3835535d?auto=format&fit=crop&w=800&q=80' },
    { nombre: 'Chaqueta Bomber Urbana', categoria: 'Chaquetas', talla: 'L', precio: 1390, stock: 10, imagen_url: 'https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=800&q=80' },
    { nombre: 'Gorra Estructurada Clásica', categoria: 'Accesorios', talla: 'Única', precio: 350, stock: 30, imagen_url: 'https://images.unsplash.com/photo-1588850561407-ed78c282e89b?auto=format&fit=crop&w=800&q=80' }
  ];
  await Promise.all(samples.map((s) => addDoc(collection(db, 'productos'), s)));
  showToast('4 prendas cargadas');
});

// Checkout + WhatsApp garantizado
document.getElementById('checkout-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!db) return showToast('Configura Firebase primero');

  const msg = document.getElementById('checkout-msg');
  const btn = document.getElementById('checkout-btn');
  const fallbackBox = document.getElementById('wsp-fallback');
  const fallbackLink = document.getElementById('wsp-fallback-link');

  if (cart.length === 0) {
    msg.style.color = '#c53030';
    msg.textContent = 'Agrega al menos una prenda.';
    return;
  }

  const cliente = document.getElementById('cliente_nombre').value.trim();
  const telefono = document.getElementById('cliente_telefono').value.trim();
  const direccion = document.getElementById('direccion').value.trim();
  const metodoPago = document.getElementById('metodo_pago').value;

  if (!cliente || !telefono || !direccion) {
    msg.style.color = '#c53030';
    msg.textContent = 'Completa nombre, teléfono y dirección.';
    return;
  }

  const cartSnapshot = cart.map((i) => ({ ...i }));
  const shippingCost = metodoPago === 'Transferencia' ? SHIPPING_TRANSFERENCIA : SHIPPING_CONTRA_ENTREGA;

  // Abrir ventana en el mismo instante del clic para evitar bloqueo de pop-ups
  const wspWindow = window.open('', '_blank');

  btn.disabled = true;
  msg.style.color = '#7a626b';
  msg.textContent = 'Registrando pedido...';
  fallbackBox?.classList.add('hidden');

  try {
    const { orderId, subtotal, envio, total } = await runTransaction(db, async (tx) => {
      let sum = 0;
      const refs = cartSnapshot.map((item) => ({ item, ref: doc(db, 'productos', item.id) }));
      const snaps = await Promise.all(refs.map((r) => tx.get(r.ref)));

      snaps.forEach((snap, idx) => {
        if (!snap.exists()) throw new Error('Una prenda ya no existe.');
        const stockActual = Number(snap.data().stock || 0);
        const precioActual = Number(snap.data().precio || 0);
        const cant = refs[idx].item.cantidad;
        if (stockActual < cant) throw new Error(`Stock insuficiente para ${snap.data().nombre}.`);
        sum += precioActual * cant;
      });

      snaps.forEach((snap, idx) => {
        const stockActual = Number(snap.data().stock || 0);
        tx.update(refs[idx].ref, { stock: stockActual - refs[idx].item.cantidad });
      });

      const finalTotal = sum + shippingCost;
      const pedidoRef = doc(collection(db, 'pedidos'));
      tx.set(pedidoRef, {
        cliente_nombre: cliente,
        cliente_telefono: telefono,
        direccion,
        metodo_pago: metodoPago,
        items: cartSnapshot,
        subtotal: sum,
        envio: shippingCost,
        total: finalTotal,
        estado: 'Pendiente',
        creado_en: serverTimestamp()
      });

      return { orderId: pedidoRef.id, subtotal: sum, envio: shippingCost, total: finalTotal };
    });

    const itemsText = cartSnapshot
      .map((i) => `• ${i.cantidad}x ${i.nombre} (Talla ${i.talla || '-'}) - L ${(i.precio * i.cantidad).toFixed(2)}`)
      .join('\n');

    const envioText = envio === 0 ? 'GRATIS' : `L ${envio.toFixed(2)}`;

    const wspMessage = [
      '🎀 *Nuevo Pedido - X.MAISON BOUTIQUE*',
      `Pedido: #${orderId.slice(0, 6)}`,
      `Cliente: ${cliente}`,
      `Tel: ${telefono}`,
      `Dirección: ${direccion}`,
      `Pago: ${metodoPago}`,
      '',
      '*Prendas:*',
      itemsText,
      '',
      `Subtotal: L ${subtotal.toFixed(2)}`,
      `Envío: ${envioText}`,
      `*Total: L ${total.toFixed(2)}*`
    ].join('\n');

    const wspUrl = `https://wa.me/${WHATSAPP_PHONE}?text=${encodeURIComponent(wspMessage)}`;

    if (fallbackLink && fallbackBox) {
      fallbackLink.href = wspUrl;
      fallbackBox.classList.remove('hidden');
    }

    if (wspWindow && !wspWindow.closed) {
      try {
        wspWindow.opener = null;
        wspWindow.location.replace(wspUrl);
      } catch {
        window.location.href = wspUrl;
      }
    } else {
      window.location.href = wspUrl;
    }

    msg.style.color = '#2f855a';
    msg.textContent = `Pedido #${orderId.slice(0, 6)} listo. Si no abrió WhatsApp, usa el botón verde de arriba.`;
    cart = [];
    saveCart();
    renderCart();
    e.target.reset();
    updateShippingBanner();
  } catch (err) {
    if (wspWindow && !wspWindow.closed) {
      try { wspWindow.close(); } catch {}
    }
    msg.style.color = '#c53030';
    msg.textContent = err.message || 'No se pudo procesar el pedido.';
  } finally {
    btn.disabled = false;
  }
});

renderCart();
checkAdminHash();