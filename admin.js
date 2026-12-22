import { supabase, ADMIN_USER_ID } from './supabase-client.js';

const $ = (id) => document.getElementById(id);
const loginPanel = $('loginPanel');
const dashboard = $('dashboard');
let currentUser = null;
let productCache = [];

function message(target, text, isError = false) {
  target.textContent = text;
  target.classList.toggle('error', isError);
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function safeUrl(value) {
  try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) ? u.href : ''; }
  catch { return ''; }
}
function setSignedIn(user) {
  currentUser = user;
  const allowed = Boolean(user && user.id === ADMIN_USER_ID && user.email === 'myra.thread@gmail.com');
  loginPanel.classList.toggle('hidden', allowed);
  dashboard.classList.toggle('hidden', !allowed);
  if (user && !allowed) {
    supabase.auth.signOut();
    message($('loginMessage'), 'This account is not authorised for store administration.', true);
  }
  if (allowed) { loadProducts(); loadWelcomeSignups(); }
}
supabase.auth.getSession().then(({ data }) => setSignedIn(data.session?.user || null));
supabase.auth.onAuthStateChange((_event, session) => setSignedIn(session?.user || null));

$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter;
  button.disabled = true;
  message($('loginMessage'), 'Signing in…');
  const { data, error } = await supabase.auth.signInWithPassword({
    email: $('email').value.trim(),
    password: $('password').value
  });
  button.disabled = false;
  if (error) return message($('loginMessage'), error.message, true);
  if (!data.user || data.user.id !== ADMIN_USER_ID) {
    await supabase.auth.signOut();
    return message($('loginMessage'), 'This account is not authorised for store administration.', true);
  }
  $('password').value = '';
  message($('loginMessage'), '');
});
$('signOut').addEventListener('click', async () => {
  await supabase.auth.signOut();
  message($('loginMessage'), 'You have been signed out.');
});

$('testSquare')?.addEventListener('click', async () => {
  const button = $('testSquare');
  const output = $('squareMessage');
  button.disabled = true;
  message(output, 'Checking Square Sandbox connection…');
  try {
    const { data, error } = await supabase.functions.invoke('square-health-check', { body: {} });
    if (error) {
      let detail = error.message || 'Connection check failed.';
      if (error.context && typeof error.context.json === 'function') {
        try {
          const body = await error.context.json();
          detail = body?.error || detail;
        } catch {}
      }
      throw new Error(detail);
    }
    if (!data?.connected) {
      throw new Error(data?.error || 'Square connection could not be verified.');
    }
    message(output, 'Connected successfully to Square ' + data.environment + ' · ' + data.locationName + ' · ' + data.currency + '.');
  } catch (error) {
    message(output, error.message || 'Unable to verify Square connection.', true);
  } finally {
    button.disabled = false;
  }
});

$('auditSquareCheckout')?.addEventListener('click', async () => {
  const button = $('auditSquareCheckout');
  const output = $('checkoutAuditMessage');
  button.disabled = true;
  message(output, 'Checking the latest pickup and shipping payment links in Square Sandbox…');
  try {
    const { data, error } = await supabase.functions.invoke('square-checkout-audit', { body: {} });
    if (error) {
      let detail = error.message || 'Checkout audit failed.';
      if (error.context && typeof error.context.json === 'function') {
        try {
          const body = await error.context.json();
          detail = body?.error || detail;
        } catch {}
      }
      throw new Error(detail);
    }
    if (!data || !Array.isArray(data.checks)) throw new Error('The audit returned an unexpected response.');
    const lines = data.checks.map(item =>
      (item.ok ? '✓ ' : '✕ ') + (item.method === 'pickup' ? 'Brampton pickup' : 'Canada shipping') + ': ' + (item.message || 'No details returned.')
    );
    message(output, lines.join('  |  '), data.checks.some(item => !item.ok));
  } catch (error) {
    message(output, error.message || 'Unable to audit Square checkout.', true);
  } finally {
    button.disabled = false;
  }
});

async function loadWelcomeSignups() {
  const list = $('welcomeSignupList');
  if (!list || !currentUser || currentUser.id !== ADMIN_USER_ID) return;
  list.innerHTML = '<p class="message">Loading signups…</p>';
  const { data, error } = await supabase.from('welcome_signups')
    .select('id,email,phone,promo_code,marketing_consent,created_at,redeemed_at')
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) {
    list.innerHTML = '<p class="message error">Could not load signups: ' + escapeHtml(error.message) + '</p>';
    return;
  }
  if (!data || !data.length) {
    list.innerHTML = '<p class="message">No welcome offer signups yet.</p>';
    return;
  }
  list.innerHTML = data.map(signup => {
    const contact = signup.email || signup.phone || 'Unknown contact';
    const date = new Date(signup.created_at).toLocaleString();
    return '<article class="product-row">' +
      '<div class="thumb" style="display:grid;place-items:center;font-size:10px">10% OFF</div>' +
      '<div><h3>' + escapeHtml(contact) + '</h3>' +
      '<p>Code: ' + escapeHtml(signup.promo_code) + '</p>' +
      '<p class="status">' + (signup.marketing_consent ? 'Marketing consent given' : 'Offer only · No marketing consent') +
      ' · ' + (signup.redeemed_at ? 'Redeemed' : 'Not redeemed') + ' · ' + escapeHtml(date) + '</p></div>' +
      '</article>';
  }).join('');
}

async function loadProducts() {
  $('productList').innerHTML = '<p class="message">Loading products…</p>';
  const { data, error } = await supabase.from('products')
    .select('id,name,description,price,category,sizes,colours,stock,image_url,is_active,created_at')
    .order('created_at', { ascending: false });
  if (error) {
    $('productList').textContent = error.message;
    return;
  }
  productCache = data || [];
  if (!productCache.length) {
    $('productList').innerHTML = '<p class="message">No products yet. Add your first product above.</p>';
    return;
  }
  $('productList').innerHTML = productCache.map(p => {
    const image = safeUrl(p.image_url);
    return '<article class="product-row">' +
      (image ? '<img class="thumb" src="' + escapeHtml(image) + '" alt="">' : '<div class="thumb"></div>') +
      '<div><h3>' + escapeHtml(p.name) + '</h3><p>' + escapeHtml(p.category || 'Uncategorised') + ' · $' + Number(p.price || 0).toFixed(2) + ' · Stock: ' + Number(p.stock || 0) + '</p><p class="status">' + (p.is_active ? 'Visible' : 'Hidden') + '</p></div>' +
      '<div class="actions"><button class="button secondary" type="button" data-edit="' + p.id + '">Edit</button><button class="button danger" type="button" data-delete="' + p.id + '">Delete</button></div>' +
      '</article>';
  }).join('');
}

async function uploadPhoto(file) {
  if (!file) return null;
  if (!['image/jpeg','image/png','image/webp','image/avif'].includes(file.type)) throw new Error('Please choose a JPG, PNG, WEBP or AVIF image.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Please choose an image smaller than 8 MB.');
  const cleaned = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'product-image';
  const path = currentUser.id + '/' + Date.now() + '-' + cleaned;
  const { error } = await supabase.storage.from('product-images').upload(path, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type
  });
  if (error) throw error;
  const { data } = supabase.storage.from('product-images').getPublicUrl(path);
  return data.publicUrl;
}

$('productForm').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!currentUser || currentUser.id !== ADMIN_USER_ID) return;
  const button = $('saveProduct');
  button.disabled = true;
  message($('productMessage'), 'Saving product…');
  try {
    const id = $('productId').value;
    const existing = id ? productCache.find(p => String(p.id) === id) : null;
    const uploadedUrl = await uploadPhoto($('photo').files[0]);
    const product = {
      name: $('name').value.trim(),
      description: $('description').value.trim() || null,
      price: Number($('price').value),
      category: $('category').value,
      sizes: $('sizes').value.trim() || null,
      colours: $('colours').value.trim() || null,
      stock: Number($('stock').value),
      image_url: uploadedUrl || existing?.image_url || null,
      is_active: $('active').value === 'true'
    };
    if (!product.name || !product.category || !Number.isFinite(product.price) || product.price < 0 || !Number.isInteger(product.stock) || product.stock < 0) {
      throw new Error('Please check the product name, category, price and stock quantity.');
    }
    const result = id
      ? await supabase.from('products').update(product).eq('id', Number(id)).select().single()
      : await supabase.from('products').insert(product).select().single();
    if (result.error) throw result.error;
    resetForm();
    message($('productMessage'), 'Product saved successfully.');
    await loadProducts();
  } catch (error) {
    message($('productMessage'), error.message || 'Unable to save this product.', true);
  } finally {
    button.disabled = false;
  }
});

function resetForm() {
  $('productForm').reset();
  $('productId').value = '';
  $('stock').value = '0';
  $('active').value = 'true';
  $('formTitle').textContent = 'Add a product';
  $('saveProduct').textContent = 'Save product';
  $('cancelEdit').classList.add('hidden');
}
function beginEdit(id) {
  const p = productCache.find(item => String(item.id) === String(id));
  if (!p) return;
  $('productId').value = p.id;
  $('name').value = p.name || '';
  $('price').value = p.price ?? '';
  $('category').value = p.category || '';
  $('stock').value = p.stock ?? 0;
  $('sizes').value = p.sizes || '';
  $('colours').value = p.colours || '';
  $('description').value = p.description || '';
  $('active').value = String(p.is_active !== false);
  $('photo').value = '';
  $('formTitle').textContent = 'Edit product';
  $('saveProduct').textContent = 'Update product';
  $('cancelEdit').classList.remove('hidden');
  window.scrollTo({top: 0, behavior: 'smooth'});
}
async function deleteProduct(id) {
  const p = productCache.find(item => String(item.id) === String(id));
  if (!p || !confirm('Delete "' + p.name + '" from your catalogue?')) return;
  const { error } = await supabase.from('products').delete().eq('id', Number(id));
  if (error) return message($('productMessage'), error.message, true);
  message($('productMessage'), 'Product deleted.');
  await loadProducts();
}
$('productList').addEventListener('click', (event) => {
  const edit = event.target.closest('[data-edit]');
  const del = event.target.closest('[data-delete]');
  if (edit) beginEdit(edit.dataset.edit);
  if (del) deleteProduct(del.dataset.delete);
});
$('cancelEdit').addEventListener('click', resetForm);
$('refreshProducts').addEventListener('click', loadProducts);

$('refreshWelcomeSignups')?.addEventListener('click', loadWelcomeSignups);
