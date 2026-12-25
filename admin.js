import { supabase, ADMIN_USER_ID } from './supabase-client.js';

const $ = (id) => document.getElementById(id);
const loginPanel = $('loginPanel');
const dashboard = $('dashboard');
let currentUser = null;
let productCache = [];
let ordersCache = [];
let productPhotoOptimizationStarted = false;

function setAdminPanel(panelName) {
  document.querySelectorAll('[data-admin-panel]').forEach(panel => {
    panel.classList.toggle('hidden', panel.dataset.adminPanel !== panelName);
  });
  document.querySelectorAll('[data-admin-tab]').forEach(button => {
    button.setAttribute('aria-selected', String(button.dataset.adminTab === panelName));
  });
}
document.querySelectorAll('[data-admin-tab]').forEach(button => {
  button.addEventListener('click', () => setAdminPanel(button.dataset.adminTab));
});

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
  if (allowed) {
    setAdminPanel('overview');
    void loadProducts();
    void loadReviews();
    void loadOrders();
    void loadWelcomeSignups();
    void loadRestockRequests();
  }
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
  message(output, 'Checking Square payment connection…');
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
      '<div class="actions"><button class="button danger" type="button" data-welcome-delete="' + escapeHtml(signup.id) + '">Remove</button></div>' +
      '</article>';
  }).join('');
}

async function loadRestockRequests() {
  const list = $('restockRequestList');
  if (!list || !currentUser || currentUser.id !== ADMIN_USER_ID) return;
  list.innerHTML = '<p class="message">Loading restock requests…</p>';
  try {
    const {data,error} = await supabase.from('restock_requests')
      .select('id,product_id,email,size,status,created_at,notified_at')
      .order('created_at',{ascending:false}).limit(150);
    if (error) throw error;
    if (!data || !data.length) { list.innerHTML = '<p class="message">No restock requests yet.</p>'; return; }
    list.innerHTML = data.map(item => {
      const product = productCache.find(p => Number(p.id) === Number(item.product_id));
      const state = item.status === 'notified' ? 'Email sent' : item.status === 'cancelled' ? 'Cancelled' : 'Waiting';
      return '<article class="product-row"><div class="thumb" style="display:grid;place-items:center">↗</div><div><h3>' + escapeHtml(product?.name || ('Product #' + item.product_id)) + '</h3><p>' + escapeHtml(item.email) + (item.size ? ' · Size ' + escapeHtml(item.size) : '') + '</p><p class="status">' + state + ' · ' + escapeHtml(new Date(item.created_at).toLocaleString()) + '</p></div></article>';
    }).join('');
  } catch (error) {
    list.innerHTML = '<p class="message error">Could not load restock requests: ' + escapeHtml(error?.message || 'Please refresh.') + '</p>';
  }
}

async function loadReviews() {
  const list = $('reviewModerationList');
  if (!list || !currentUser || currentUser.id !== ADMIN_USER_ID) return;
  list.innerHTML = '<p class="message">Loading reviews…</p>';
  try {
    const { data, error } = await supabase.from('product_reviews')
      .select('id,product_id,reviewer_name,rating,review_title,review_text,photo_url,created_at,is_approved,is_verified_purchase')
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    if (!data || !data.length) {
      list.innerHTML = '<p class="message">No customer reviews yet.</p>';
      return;
    }
    list.innerHTML = data.map(review => {
      const product = productCache.find(item => Number(item.id) === Number(review.product_id));
      const status = review.is_approved ? 'Published' : 'Awaiting approval';
      return '<article class="product-row">' +
        '<div class="thumb" style="display:grid;place-items:center;font-size:18px;color:#a47b5c">' + '★'.repeat(Number(review.rating)) + '</div>' +
        '<div><h3>' + escapeHtml(review.review_title || (product?.name || 'Product review')) + '</h3>' +
        '<p>' + escapeHtml(review.review_text) + '</p>' +
        (safeUrl(review.photo_url) ? '<p><a href="' + escapeHtml(safeUrl(review.photo_url)) + '" target="_blank" rel="noopener"><img src="' + escapeHtml(safeUrl(review.photo_url)) + '" alt="Customer review photo" style="max-width:140px;max-height:140px;object-fit:cover"></a></p>' : '') +
        '<p class="status">' + escapeHtml(review.reviewer_name) + ' · ' + escapeHtml(product?.name || ('Product #' + review.product_id)) + ' · ' + status +
        (review.is_verified_purchase ? ' · Verified purchase' : ' · Not purchase-verified') + ' · ' + escapeHtml(new Date(review.created_at).toLocaleString()) + '</p></div>' +
        '<div class="actions">' +
        (review.is_approved
          ? '<button class="button secondary" type="button" data-review-hide="' + review.id + '">Unpublish</button>'
          : '<button class="button" type="button" data-review-approve="' + review.id + '">Approve</button>') +
        '<button class="button danger" type="button" data-review-delete="' + review.id + '">Delete</button>' +
        '</div></article>';
    }).join('');
  } catch (error) {
    list.innerHTML = '<p class="message error">Could not load reviews: ' + escapeHtml(error?.message || 'Please refresh and try again.') + '</p>';
  }
}

let showArchivedOrders = false;

function selectedOrdersForDisplay() {
  const term = String($('orderSearch')?.value || '').trim().toLowerCase();
  const status = String($('orderStatusFilter')?.value || '');
  return ordersCache.filter(order => {
    if (Boolean(order.archived_at) !== showArchivedOrders) return false;
    if (status && (order.fulfillment_status || 'unfulfilled') !== status) return false;
    if (term) {
      const items = Array.isArray(order.items) ? order.items.map(item => item.name || '').join(' ') : '';
      const haystack = [order.id, order.customer_name, order.customer_email, order.customer_phone, items]
        .filter(Boolean).join(' ').toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    return true;
  });
}

function formatOrderAddress(address) {
  if (!address || typeof address !== 'object') return '';
  return [
    address.addressLine1, address.addressLine2,
    [address.city, address.province].filter(Boolean).join(', '),
    address.postalCode, address.country === 'CA' ? 'Canada' : address.country
  ].filter(Boolean).join(', ');
}

function renderOrderList() {
  const list = $('orderList');
  if (!list) return;
  const visible = selectedOrdersForDisplay();
  if (!visible.length) {
    list.innerHTML = showArchivedOrders
      ? '<p class="message">No archived orders match these filters.</p>'
      : '<p class="message">No paid orders match these filters. Unpaid and incomplete checkouts are hidden.</p>';
    return;
  }
  list.innerHTML = visible.map(order => {
    const items = Array.isArray(order.items) ? order.items.map(item => {
      const quantity = Math.max(1, Number(item.quantity) || 1);
      const details = [item.size, item.colour].filter(Boolean).join(' · ');
      return '<li>' + quantity + ' × ' + escapeHtml(item.name || 'Item') +
        (details ? ' <span class="status">(' + escapeHtml(details) + ')</span>' : '') + '</li>';
    }).join('') : '<li>Item details unavailable</li>';
    const currency = String(order.currency || 'CAD').toUpperCase();
    let amount = ((Number(order.total_amount_cents) || 0) / 100).toFixed(2) + ' ' + currency;
    try {
      amount = new Intl.NumberFormat('en-CA', { style: 'currency', currency }).format((Number(order.total_amount_cents) || 0) / 100);
    } catch {}
    const date = order.created_at ? new Date(order.created_at).toLocaleString() : 'Date unavailable';
    const fulfilment = order.fulfillment_method === 'shipping' ? 'Canada shipping' : 'Brampton pickup';
    const contact = [order.customer_name, order.customer_phone, order.customer_email].filter(Boolean).join(' · ');
    const address = formatOrderAddress(order.shipping_address);
    const payment = order.status === 'paid' && order.paid_at ? 'Payment confirmed' : 'Payment not confirmed';
    const archiveAction = order.archived_at
      ? '<button class="button secondary" type="button" data-restore-order="' + escapeHtml(order.id) + '">Restore to orders</button>'
      : '<button class="button danger" type="button" data-archive-order="' + escapeHtml(order.id) + '">Archive order</button>';
    return '<article class="product-row">' +
      '<div class="thumb" style="display:grid;place-items:center;font-size:11px">ORDER</div>' +
      '<div><h3>Order ' + escapeHtml(String(order.id).slice(0, 8).toUpperCase()) + ' · ' + escapeHtml(amount) + '</h3>' +
      '<ul>' + items + '</ul>' +
      '<p class="status">' + escapeHtml(date) + ' · ' + escapeHtml(fulfilment) + '</p>' +
      (contact ? '<p class="status">Customer: ' + escapeHtml(contact) + '</p>' : '') +
      (order.fulfillment_method === 'shipping'
        ? '<p class="status">Ship to: ' + escapeHtml(address || 'Address not saved for this older order') + '</p>'
        : '<p class="status">Pickup near Kennedy Road &amp; Bovaird Drive, Brampton</p>') +
      '<p class="status">Payment: ' + payment + ' · Fulfilment: ' + escapeHtml(order.fulfillment_status || 'unfulfilled') +
      (order.tax_province ? ' · ' + escapeHtml(Number(order.gst_hst_rate) > 5 ? 'HST ' : 'GST ') + escapeHtml(String(order.gst_hst_rate)) + '% (' + escapeHtml(order.tax_province) + ') · Tax ' + escapeHtml(((Number(order.tax_amount_cents) || 0) / 100).toFixed(2)) + ' CAD' : '') +
      (order.promo_code ? ' · Offer: ' + escapeHtml(order.promo_code) : '') + '</p>' +
      '<div class="order-fulfilment-editor">' +
      '<label>Fulfilment status<select data-order-status="' + escapeHtml(order.id) + '">' +
      ['unfulfilled','processing','shipped','ready_for_pickup','completed','cancelled'].map(value => '<option value="' + value + '"' + ((order.fulfillment_status || 'unfulfilled') === value ? ' selected' : '') + '>' + ({unfulfilled:'Not started',processing:'Preparing',shipped:'Shipped',ready_for_pickup:'Ready for pickup',completed:'Completed',cancelled:'Cancelled'}[value]) + '</option>').join('') +
      '</select></label>' +
      '<label>Courier / carrier<input type="text" maxlength="80" data-order-carrier="' + escapeHtml(order.id) + '" value="' + escapeHtml(order.tracking_carrier || '') + '" placeholder="Canada Post, UPS…"></label>' +
      '<label>Tracking number<input type="text" maxlength="120" data-order-tracking-number="' + escapeHtml(order.id) + '" value="' + escapeHtml(order.tracking_number || '') + '" placeholder="Tracking number"></label>' +
      '<label>Tracking link<input type="url" maxlength="500" data-order-tracking-url="' + escapeHtml(order.id) + '" value="' + escapeHtml(order.tracking_url || '') + '" placeholder="https://…"></label>' +
      '<button class="button secondary" type="button" data-save-order-fulfilment="' + escapeHtml(order.id) + '">Save customer update</button>' +
      '<span class="message" data-order-feedback="' + escapeHtml(order.id) + '" role="status" aria-live="polite"></span>' +
      '</div><div class="actions">' + archiveAction + '</div></div></article>';
  }).join('');
}

function renderCustomerDirectory() {
  const list = $('customerList');
  if (!list) return;
  const customers = new Map();
  ordersCache.filter(order => order.customer_email && order.status === 'paid' && order.paid_at).forEach(order => {
    const email = String(order.customer_email).trim().toLowerCase();
    if (!email) return;
    if (!customers.has(email)) customers.set(email, { email, orders: [], name: '', phone: '', address: '' });
    const customer = customers.get(email);
    customer.orders.push(order);
    if (!customer.name && order.customer_name) customer.name = order.customer_name;
    if (!customer.phone && order.customer_phone) customer.phone = order.customer_phone;
    if (!customer.address && order.shipping_address) customer.address = formatOrderAddress(order.shipping_address);
  });
  const rows = [...customers.values()].sort((a,b) => {
    const aDate = Math.max(...a.orders.map(order => new Date(order.paid_at || order.created_at).getTime()));
    const bDate = Math.max(...b.orders.map(order => new Date(order.paid_at || order.created_at).getTime()));
    return bDate - aDate;
  });
  if (!rows.length) {
    list.innerHTML = '<p class="message">Customer records will appear after your first paid order with an email address.</p>';
    return;
  }
  list.innerHTML = rows.map(customer => {
    const total = customer.orders.reduce((sum, order) => sum + Number(order.total_amount_cents || 0), 0);
    const lastOrder = customer.orders.reduce((latest, order) =>
      !latest || new Date(order.paid_at || order.created_at) > new Date(latest.paid_at || latest.created_at) ? order : latest, null);
    return '<article class="product-row"><div class="thumb" style="display:grid;place-items:center;font-size:10px">CLIENT</div>' +
      '<div class="customer-summary"><div><h3>' + escapeHtml(customer.name || 'Customer') + '</h3><p>' + escapeHtml(customer.email) +
      (customer.phone ? ' · ' + escapeHtml(customer.phone) : '') + '</p>' +
      (customer.address ? '<p>Last saved shipping address: ' + escapeHtml(customer.address) + '</p>' : '') +
      '<p class="status">' + customer.orders.length + ' paid order' + (customer.orders.length === 1 ? '' : 's') +
      ' · Last order ' + escapeHtml(new Date(lastOrder.paid_at || lastOrder.created_at).toLocaleDateString()) + '</p></div>' +
      '<strong>' + escapeHtml(new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(total / 100)) + '</strong></div></article>';
  }).join('');
}

function renderDashboardOverview() {
  const orders = ordersCache.filter(order => order.status === 'paid' && order.paid_at);
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const salesToday = orders.filter(order => {
    const paid = new Date(order.paid_at).getTime();
    return paid >= dayStart && paid < tomorrow;
  }).reduce((sum, order) => sum + Number(order.total_amount_cents || 0), 0);
  const salesMonth = orders.filter(order => new Date(order.paid_at).getTime() >= monthStart)
    .reduce((sum, order) => sum + Number(order.total_amount_cents || 0), 0);
  const toFulfil = orders.filter(order => !['completed','cancelled'].includes(order.fulfillment_status || 'unfulfilled')).length;
  const lowStock = productCache.filter(product => product.is_active && Number(product.stock || 0) > 0 && Number(product.stock || 0) <= 2);
  const outOfStock = productCache.filter(product => product.is_active && Number(product.stock || 0) <= 0);
  const setText = (id, value) => { if ($(id)) $(id).textContent = value; };
  const cad = value => new Intl.NumberFormat('en-CA',{style:'currency',currency:'CAD'}).format(value / 100);
  setText('metricSalesToday', cad(salesToday));
  setText('metricSalesMonth', cad(salesMonth));
  setText('metricPaidOrders', String(orders.length));
  setText('metricToFulfil', String(toFulfil));
  setText('metricProducts', String(productCache.length));
  setText('metricLowStock', String(lowStock.length + outOfStock.length));
  const attention = $('overviewAttention');
  if (attention) {
    const pending = orders.filter(order => !['completed','cancelled'].includes(order.fulfillment_status || 'unfulfilled')).slice(0,5);
    const entries = [
      ...pending.map(order => '<li>Order ' + escapeHtml(String(order.id).slice(0,8).toUpperCase()) + ' needs fulfilment — ' + escapeHtml(order.fulfillment_status || 'Not started') + '</li>'),
      ...lowStock.slice(0,5).map(product => '<li>' + escapeHtml(product.name) + ' — only ' + Number(product.stock) + ' left</li>'),
      ...outOfStock.slice(0,5).map(product => '<li>' + escapeHtml(product.name) + ' — out of stock</li>')
    ];
    attention.innerHTML = entries.length ? '<ul>' + entries.join('') + '</ul>' : '<p class="message">Nothing urgent right now. Your paid orders are up to date.</p>';
  }
}

async function loadOrders() {
  const list = $('orderList');
  if (!list || !currentUser || currentUser.id !== ADMIN_USER_ID) return;
  list.innerHTML = '<p class="message">Loading paid orders…</p>';
  try {
    const { data, error } = await supabase.from('orders')
      .select('id,created_at,status,items,total_amount_cents,currency,fulfillment_method,customer_email,customer_name,customer_phone,shipping_address,promo_code,discount_amount_cents,paid_at,tax_province,gst_hst_rate,tax_amount_cents,fulfillment_status,tracking_carrier,tracking_number,tracking_url,archived_at')
      .eq('status', 'paid').not('paid_at', 'is', null)
      .order('created_at', { ascending: false }).limit(1000);
    if (error) throw error;
    ordersCache = data || [];
    renderOrderList();
    renderCustomerDirectory();
    renderDashboardOverview();
  } catch (error) {
    list.innerHTML = '<p class="message error">Could not load paid orders: ' + escapeHtml(error?.message || 'Please refresh and try again.') + '</p>';
  }
}

function exportVisibleOrders() {
  const visible = selectedOrdersForDisplay();
  if (!visible.length) {
    window.alert('There are no visible orders to export.');
    return;
  }
  const cell = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
  const rows = [[
    'Order ID','Created','Paid at','Customer name','Email','Phone','Fulfilment method','Fulfilment status',
    'Shipping address','Items','Total CAD','Tax province','Tax rate','Tax CAD','Tracking carrier','Tracking number','Tracking URL'
  ]];
  visible.forEach(order => {
    const items = Array.isArray(order.items) ? order.items.map(item =>
      [item.quantity || 1, item.name || 'Item', item.size || '', item.colour || ''].filter(Boolean).join(' ')
    ).join('; ') : '';
    rows.push([
      order.id, order.created_at, order.paid_at, order.customer_name, order.customer_email, order.customer_phone,
      order.fulfillment_method, order.fulfillment_status, formatOrderAddress(order.shipping_address), items,
      (Number(order.total_amount_cents || 0) / 100).toFixed(2), order.tax_province, order.gst_hst_rate,
      (Number(order.tax_amount_cents || 0) / 100).toFixed(2), order.tracking_carrier, order.tracking_number, order.tracking_url
    ]);
  });
  const csv = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + csv], { type:'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'myra-co-orders-' + new Date().toISOString().slice(0,10) + '.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function addColourVariantRow(name = '', imageUrl = '', isOutOfStock = false) {
  const container = $('colourVariantList');
  if (!container) return;

  const row = document.createElement('div');
  row.className = 'colour-variant-row';
  row.dataset.existingImage = safeUrl(imageUrl);

  const nameWrap = document.createElement('div');
  nameWrap.className = 'colour-variant-name';
  const nameLabel = document.createElement('label');
  nameLabel.textContent = 'Colour name';
  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.maxLength = 40;
  nameInput.placeholder = 'e.g. Chocolate Brown';
  nameInput.value = name;
  nameInput.dataset.colourName = 'true';
  nameLabel.append(nameInput);
  nameWrap.append(nameLabel);

  const photoWrap = document.createElement('div');
  photoWrap.className = 'colour-variant-photo';
  const photoLabel = document.createElement('label');
  photoLabel.textContent = 'Colour photo';
  const photoInput = document.createElement('input');
  photoInput.type = 'file';
  photoInput.accept = 'image/jpeg,image/png,image/webp,image/avif';
  photoInput.dataset.colourPhoto = 'true';
  const photoHelp = document.createElement('span');
  photoHelp.className = 'message';
  photoHelp.textContent = 'JPG, PNG, WEBP or AVIF · under 8 MB';
  photoLabel.append(photoInput);
  photoWrap.append(photoLabel, photoHelp);

  const stockLabel = document.createElement('label');
  stockLabel.className = 'admin-checkbox colour-stock-toggle';
  const stockCheckbox = document.createElement('input');
  stockCheckbox.type = 'checkbox';
  stockCheckbox.checked = Boolean(isOutOfStock);
  stockCheckbox.dataset.colourOutOfStock = 'true';
  const stockText = document.createElement('span');
  stockText.textContent = 'Mark out of stock';
  stockLabel.append(stockCheckbox, stockText);
  nameWrap.append(stockLabel);

  let preview;
  if (row.dataset.existingImage) {
    preview = document.createElement('img');
    preview.className = 'colour-variant-preview';
    preview.alt = name ? name + ' colour preview' : 'Colour preview';
    preview.src = row.dataset.existingImage;
  } else {
    preview = document.createElement('div');
    preview.className = 'colour-variant-empty';
    preview.textContent = 'No photo yet';
  }

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'colour-variant-remove';
  remove.textContent = '×';
  remove.setAttribute('aria-label', 'Remove this colour option');
  remove.addEventListener('click', () => {
    const previousStock = readVariantStockValues();
    if (row.dataset.previewObjectUrl) URL.revokeObjectURL(row.dataset.previewObjectUrl);
    row.remove();
    renderVariantStockEditor(previousStock);
  });

  photoInput.addEventListener('change', () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    if (row.dataset.previewObjectUrl) URL.revokeObjectURL(row.dataset.previewObjectUrl);
    const objectUrl = URL.createObjectURL(file);
    row.dataset.previewObjectUrl = objectUrl;
    const image = document.createElement('img');
    image.className = 'colour-variant-preview';
    image.alt = (nameInput.value.trim() || 'Colour') + ' selected photo preview';
    image.src = objectUrl;
    preview.replaceWith(image);
    preview = image;
  });

  nameInput.addEventListener('input', () => {
    if (preview instanceof HTMLImageElement && row.dataset.existingImage) {
      preview.alt = (nameInput.value.trim() || 'Colour') + ' colour preview';
    }
  });

  row.append(nameWrap, photoWrap, preview, remove);
  container.append(row);
  return nameInput;
}

function renderColourVariantEditor(coloursValue = '', colourImagesValue = {}, outOfStockValue = []) {
  const container = $('colourVariantList');
  if (!container) return;
  container.querySelectorAll('.colour-variant-row').forEach(row => {
    if (row.dataset.previewObjectUrl) URL.revokeObjectURL(row.dataset.previewObjectUrl);
  });
  container.innerHTML = '';
  const imageMap = colourImagesValue && typeof colourImagesValue === 'object' && !Array.isArray(colourImagesValue)
    ? colourImagesValue
    : {};
  const names = String(coloursValue || '').split(',').map(value => value.trim()).filter(Boolean);
  const allNames = [...new Set([...names, ...Object.keys(imageMap)])];
  const unavailable = new Set((Array.isArray(outOfStockValue) ? outOfStockValue : [])
    .map(value => String(value).trim().toLocaleLowerCase()));
  allNames.forEach(name => addColourVariantRow(name, imageMap[name] || '', unavailable.has(name.toLocaleLowerCase())));
}

async function collectColourVariants() {
  const rows = [...($('colourVariantList')?.querySelectorAll('.colour-variant-row') || [])];
  const names = [];
  const imageMap = {};
  const outOfStockNames = [];
  const seen = new Set();

  for (const row of rows) {
    const name = row.querySelector('[data-colour-name]')?.value.trim() || '';
    const file = row.querySelector('[data-colour-photo]')?.files?.[0] || null;
    if (!name && !file) continue;
    if (!name) throw new Error('Please enter a colour name for each uploaded photo.');
    const normalized = name.toLocaleLowerCase();
    if (seen.has(normalized)) throw new Error('Each colour must have a unique name: "' + name + '" is listed more than once.');
    seen.add(normalized);
    names.push(name);
    if (row.querySelector('[data-colour-out-of-stock]')?.checked) outOfStockNames.push(name);

    const uploadedUrl = file ? await uploadPhoto(file) : null;
    const existingUrl = safeUrl(row.dataset.existingImage || '');
    const optimizedExistingUrl = !file && existingUrl ? await optimizeExistingPhoto(existingUrl) : existingUrl;
    const url = uploadedUrl || optimizedExistingUrl;
    if (url) imageMap[name] = url;
  }

  $('colours').value = names.join(', ');
  return {
    colours: names.join(', ') || null,
    colour_images: imageMap,
    out_of_stock_colours: outOfStockNames
  };
}

$('addColourVariant')?.addEventListener('click', () => {
  const previous = readVariantStockValues();
  const input = addColourVariantRow();
  input?.focus();
  renderVariantStockEditor(previous);
});

function getVariantStockDimensions() {
  const sizes = String($('sizes')?.value || '').split(',').map(value => value.trim()).filter(Boolean);
  const colours = [...($('colourVariantList')?.querySelectorAll('[data-colour-name]') || [])]
    .map(input => input.value.trim()).filter(Boolean);
  if (!sizes.length && !colours.length) return [];
  const sizeValues = sizes.length ? sizes : [''];
  const colourValues = colours.length ? colours : [''];
  return sizeValues.flatMap(size => colourValues.map(colour => ({
    key: String(size).trim().toLocaleLowerCase() + '|' + String(colour).trim().toLocaleLowerCase(),
    label: [size, colour].filter(Boolean).join(' · ') || 'General stock'
  })));
}

function readVariantStockValues() {
  const values = {};
  $('variantStockGrid')?.querySelectorAll('[data-variant-stock-key]').forEach(input => {
    values[input.dataset.variantStockKey] = input.value;
  });
  return values;
}

function renderVariantStockEditor(stockMap = {}) {
  const enabled = Boolean($('manageVariantStock')?.checked);
  const grid = $('variantStockGrid');
  const stockInput = $('stock');
  if (!grid || !stockInput) return;
  grid.classList.toggle('hidden', !enabled);
  stockInput.readOnly = enabled;
  if (!enabled) {
    grid.innerHTML = '';
    return;
  }
  const dimensions = getVariantStockDimensions();
  if (!dimensions.length) {
    grid.innerHTML = '<div class="variant-stock-empty">Add at least one size or colour above to create stock options.</div>';
    return;
  }
  const current = { ...(stockMap || {}) };
  grid.innerHTML = dimensions.map(option => {
    const value = Object.prototype.hasOwnProperty.call(current, option.key) ? current[option.key] : '0';
    return '<div class="variant-stock-cell"><label>' + escapeHtml(option.label) +
      '</label><input type="number" min="0" step="1" required inputmode="numeric" data-variant-stock-key="' +
      escapeHtml(option.key) + '" value="' + escapeHtml(String(value)) + '"></div>';
  }).join('');
  grid.querySelectorAll('[data-variant-stock-key]').forEach(input => {
    input.addEventListener('input', updateVariantStockTotal);
  });
  updateVariantStockTotal();
}

function updateVariantStockTotal() {
  if (!$('manageVariantStock')?.checked) return;
  const inputs = [...($('variantStockGrid')?.querySelectorAll('[data-variant-stock-key]') || [])];
  const total = inputs.reduce((sum, input) => sum + Math.max(0, Number(input.value) || 0), 0);
  $('stock').value = String(total);
}

function collectVariantStock() {
  if (!$('manageVariantStock')?.checked) return { enabled: false, stock: {} };
  const inputs = [...($('variantStockGrid')?.querySelectorAll('[data-variant-stock-key]') || [])];
  if (!inputs.length) throw new Error('Add at least one size or colour before enabling variant inventory.');
  const stock = {};
  for (const input of inputs) {
    if (input.value.trim() === '') throw new Error('Enter a stock quantity for every size and colour.');
    const quantity = Number(input.value);
    if (!Number.isSafeInteger(quantity) || quantity < 0) {
      throw new Error('Stock quantities must be whole numbers of zero or more.');
    }
    stock[input.dataset.variantStockKey] = quantity;
  }
  return { enabled: true, stock };
}

$('manageVariantStock')?.addEventListener('change', () => renderVariantStockEditor(readVariantStockValues()));
$('sizes')?.addEventListener('change', () => renderVariantStockEditor(readVariantStockValues()));
$('colourVariantList')?.addEventListener('change', event => {
  if (event.target.matches('[data-colour-name]')) renderVariantStockEditor(readVariantStockValues());
});

function renderProductList() {
  const target = $('productList');
  if (!target) return;
  const term = String($('productSearch')?.value || '').trim().toLowerCase();
  const visible = productCache.filter(product => {
    const haystack = [product.name, product.category, product.description, product.material]
      .filter(Boolean).join(' ').toLowerCase();
    return !term || haystack.includes(term);
  });
  if (!productCache.length) {
    target.innerHTML = '<p class="message">No products yet. Add your first product above.</p>';
    return;
  }
  if (!visible.length) {
    target.innerHTML = '<p class="message">No products match that search.</p>';
    return;
  }
  target.innerHTML = visible.map(p => {
    const image = safeUrl(p.image_url);
    const stock = Number(p.stock || 0);
    const stockLabel = stock <= 0 ? 'Out of stock' : stock <= 2 ? 'Low stock' : 'In stock';
    return '<article class="product-row">' +
      (image ? '<img class="thumb" src="' + escapeHtml(image) + '" alt="">' : '<div class="thumb"></div>') +
      '<div><h3>' + escapeHtml(p.name) + '</h3><p>' + escapeHtml(p.category || 'Uncategorised') + ' · 
      '<div class="actions"><button class="button secondary" type="button" data-edit="' + p.id + '">Edit</button><button class="button danger" type="button" data-delete="' + p.id + '">Delete</button></div>' +
      '</article>';
  }).join('');
}

async function loadProducts() {
  $('productList').innerHTML = '<p class="message">Loading products…</p>';
  const { data, error } = await supabase.from('products')
    .select('id,name,description,price,category,sizes,colours,colour_images,out_of_stock_colours,variant_stock,stock,image_url,gallery_images,related_product_ids,is_active,created_at,material,fit,measurements,model_size,care_instructions,is_best_seller')
    .order('created_at', { ascending: false });
  if (error) {
    $('productList').textContent = error.message;
    return;
  }
  productCache = data || [];
  if (!productPhotoOptimizationStarted) {
    productPhotoOptimizationStarted = true;
    void optimizeLoadedProductPhotos().catch(error => {
      console.warn('Background product photo optimization did not complete:', error);
      productPhotoOptimizationStarted = false;
    });
  }
  void loadRestockRequests();
  renderProductList();
  renderDashboardOverview();
}

const OPTIMIZED_IMAGE_MAX_EDGE = 1440;
const OPTIMIZED_IMAGE_QUALITY = 0.82;
const optimizedPhotoUrlCache = new Map();
let optimizedExistingPhotoCount = 0;

async function compressProductPhoto(file) {
  let source = null;
  let cleanup = () => {};

  if (typeof createImageBitmap === 'function') {
    try {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
      cleanup = () => source?.close?.();
    } catch (error) {
      console.warn('ImageBitmap decoding unavailable; using image element fallback.', error);
    }
  }

  if (!source) {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('This photo could not be opened. Please try another image.'));
        image.src = objectUrl;
      });
      source = image;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    } catch (error) {
      URL.revokeObjectURL(objectUrl);
      throw error;
    }
  }

  try {
    const originalWidth = source.width || source.naturalWidth;
    const originalHeight = source.height || source.naturalHeight;
    if (!originalWidth || !originalHeight) throw new Error('This photo has invalid dimensions.');

    const scale = Math.min(1, OPTIMIZED_IMAGE_MAX_EDGE / Math.max(originalWidth, originalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(originalWidth * scale));
    canvas.height = Math.max(1, Math.round(originalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo optimization is not supported by this browser.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);

    const optimizedBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not optimize this photo.')), 'image/webp', OPTIMIZED_IMAGE_QUALITY);
    });

    if (optimizedBlob.size >= file.size) return file;
    const baseName = (file.name || 'product-image').replace(/\.[^.]+$/, '');
    return new File([optimizedBlob], baseName + '.webp', {
      type: 'image/webp',
      lastModified: Date.now()
    });
  } finally {
    cleanup();
  }
}

async function uploadPhoto(file) {
  if (!file) return null;
  if (!['image/jpeg','image/png','image/webp','image/avif'].includes(file.type)) throw new Error('Please choose a JPG, PNG, WEBP or AVIF image.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Please choose an image smaller than 8 MB.');

  const optimizedFile = await compressProductPhoto(file);
  const extensionByType = { 'image/webp':'webp', 'image/jpeg':'jpg', 'image/png':'png', 'image/avif':'avif' };
  const extension = extensionByType[optimizedFile.type] || 'img';
  const cleaned = (optimizedFile.name || 'product-image').toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'product-image';
  const path = currentUser.id + '/' + crypto.randomUUID() + '-' + cleaned + '.' + extension;
  const { error } = await supabase.storage.from('product-images').upload(path, optimizedFile, {
    cacheControl: '31536000',
    upsert: false,
    contentType: optimizedFile.type
  });
  if (error) throw error;
  const { data } = supabase.storage.from('product-images').getPublicUrl(path);
  return data.publicUrl;
}

async function optimizeExistingPhoto(url, countForProductSave = true) {
  const originalUrl = safeUrl(url);
  if (!originalUrl || !originalUrl.includes('/storage/v1/object/public/product-images/')) return url;
  if (/\.webp(?:[?#]|$)/i.test(originalUrl)) return originalUrl;
  if (optimizedPhotoUrlCache.has(originalUrl)) return optimizedPhotoUrlCache.get(originalUrl);

  const task = (async () => {
    const response = await fetch(originalUrl, { mode: 'cors', cache: 'force-cache' });
    if (!response.ok) throw new Error('Could not read an existing product photo for optimization.');
    const blob = await response.blob();
    const type = ['image/jpeg','image/png','image/webp','image/avif'].includes(blob.type) ? blob.type : 'image/png';
    const file = new File([blob], 'existing-product-photo.' + (type.split('/')[1] || 'png'), { type });
    const optimizedUrl = await uploadPhoto(file);
    if (countForProductSave && optimizedUrl && optimizedUrl !== originalUrl) optimizedExistingPhotoCount += 1;
    return optimizedUrl || originalUrl;
  })();

  optimizedPhotoUrlCache.set(originalUrl, task);
  try {
    return await task;
  } catch (error) {
    optimizedPhotoUrlCache.delete(originalUrl);
    console.warn('Could not optimize an existing product photo:', error);
    return originalUrl;
  }
}

async function optimizeLoadedProductPhotos() {
  if (!currentUser || currentUser.id !== ADMIN_USER_ID) return;
  let totalOptimized = 0;

  for (const item of productCache.filter(product => product.is_active)) {
    const existingGallery = Array.isArray(item.gallery_images) ? item.gallery_images : [];
    const existingColours = item.colour_images && typeof item.colour_images === 'object'
      ? item.colour_images
      : {};

    const [nextMain, nextGallery, colourEntries] = await Promise.all([
      optimizeExistingPhoto(item.image_url, false),
      Promise.all(existingGallery.map(url => optimizeExistingPhoto(url, false))),
      Promise.all(Object.entries(existingColours).map(async ([name, url]) => [
        name,
        await optimizeExistingPhoto(url, false)
      ]))
    ]);

    const nextColours = Object.fromEntries(colourEntries);
    const changes = {};
    let changedPhotoCount = 0;

    if (nextMain && nextMain !== item.image_url) {
      changes.image_url = nextMain;
      changedPhotoCount += 1;
    }
    if (nextGallery.some((url, index) => url !== existingGallery[index])) {
      changes.gallery_images = nextGallery;
      changedPhotoCount += nextGallery.filter((url, index) => url !== existingGallery[index]).length;
    }
    if (Object.keys(nextColours).some(name => nextColours[name] !== existingColours[name])) {
      changes.colour_images = nextColours;
      changedPhotoCount += Object.keys(nextColours).filter(name => nextColours[name] !== existingColours[name]).length;
    }

    if (!Object.keys(changes).length) continue;

    const { error } = await supabase.from('products').update(changes).eq('id', Number(item.id));
    if (error) {
      console.warn('Could not save optimized photos for product #' + item.id + ':', error.message);
      continue;
    }

    Object.assign(item, changes);
    totalOptimized += changedPhotoCount;

    const rowImage = $('productList')?.querySelector('[data-product-row="' + item.id + '"] img');
    if (rowImage && changes.image_url) rowImage.src = changes.image_url;
  }

  if (totalOptimized) {
    const target = $('productMessage');
    if (target && currentUser?.id === ADMIN_USER_ID) {
      message(target, totalOptimized + ' existing product photo' + (totalOptimized === 1 ? ' has' : 's have') + ' been compressed for faster mobile loading.');
    }
  }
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
    const selectedMainPhoto = $('photo').files[0];
    let uploadedUrl = await uploadPhoto(selectedMainPhoto);
    if (!selectedMainPhoto && existing?.image_url) {
      const optimizedMainUrl = await optimizeExistingPhoto(existing.image_url);
      if (optimizedMainUrl !== existing.image_url) uploadedUrl = optimizedMainUrl;
    }
    const selectedGalleryFiles = Array.from($('galleryPhotos').files || []);
    const existingGallery = Array.isArray(existing?.gallery_images) ? existing.gallery_images : [];
    const optimizedExistingGallery = await Promise.all(existingGallery.map(optimizeExistingPhoto));
    if (existingGallery.length + selectedGalleryFiles.length > 3) {
      const remaining = Math.max(0, 3 - existingGallery.length);
      throw new Error('This product can have up to 3 additional gallery photos (4 total including the main photo). You can add ' + remaining + ' more.');
    }
    const uploadedGallery = await Promise.all(selectedGalleryFiles.map(uploadPhoto));
    const colourVariants = await collectColourVariants();
    const relatedIds = $('pairsWithIds').value.trim()
      ? [...new Set($('pairsWithIds').value.split(',').map(value => Number(value.trim())).filter(value => Number.isSafeInteger(value) && value > 0))]
      : (existing?.related_product_ids || []);
    const product = {
      name: $('name').value.trim(),
      description: $('description').value.trim() || null,
      material: $('material').value.trim() || null,
      fit: $('fit').value.trim() || null,
      measurements: $('measurements').value.trim() || null,
      model_size: $('modelSize').value.trim() || null,
      care_instructions: $('careInstructions').value.trim() || null,
      is_best_seller: $('bestSeller').checked,
      price: Number($('price').value),
      category: $('category').value,
      sizes: $('sizes').value.trim() || null,
      colours: colourVariants.colours,
      colour_images: colourVariants.colour_images,
      out_of_stock_colours: colourVariants.out_of_stock_colours,
      stock: Number($('stock').value),
      image_url: uploadedUrl || existing?.image_url || null,
      gallery_images: [...optimizedExistingGallery, ...uploadedGallery.filter(Boolean)],
      related_product_ids: relatedIds,
      is_active: $('active').value === 'true'
    };
    if (id && relatedIds.includes(Number(id))) throw new Error('A product cannot be paired with itself.');
    if (!product.name || !product.category || !Number.isFinite(product.price) || product.price < 0 || !Number.isInteger(product.stock) || product.stock < 0) {
      throw new Error('Please check the product name, category, price and stock quantity.');
    }
    const result = id
      ? await supabase.from('products').update(product).eq('id', Number(id)).select().single()
      : await supabase.from('products').insert(product).select().single();
    if (result.error) throw result.error;
    resetForm();
    const optimizedCount = optimizedExistingPhotoCount;
    optimizedExistingPhotoCount = 0;
    message($('productMessage'), optimizedCount
      ? 'Product saved. ' + optimizedCount + ' existing photo' + (optimizedCount === 1 ? ' was' : 's were') + ' compressed for faster loading.'
      : 'Product saved successfully.');
    if (existing && Number(existing.stock) < 1 && Number(product.stock) > 0) {
      const notification = await supabase.functions.invoke('restock-alert', { body:{productId:Number(existing.id)} });
      if (notification.error || notification.data?.error) {
        message($('productMessage'), 'Product saved. Restock emails could not be sent automatically; please check the restock function.', true);
      } else {
        const sent = Number(notification.data?.sent || 0);
        if (sent) message($('productMessage'), 'Product saved. Restock email sent to ' + sent + ' customer' + (sent === 1 ? '' : 's') + '.');
      }
    }
    await loadProducts();
    await loadRestockRequests();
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
  $('bestSeller').checked = false;
  $('galleryPhotos').value = '';
  $('pairsWithIds').value = '';
  renderColourVariantEditor('', {});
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
  renderColourVariantEditor(p.colours || '', p.colour_images || {}, p.out_of_stock_colours || []);
  $('description').value = p.description || '';
  $('material').value = p.material || '';
  $('fit').value = p.fit || '';
  $('measurements').value = p.measurements || '';
  $('modelSize').value = p.model_size || '';
  $('careInstructions').value = p.care_instructions || '';
  $('bestSeller').checked = Boolean(p.is_best_seller);
  $('active').value = String(p.is_active !== false);
  $('photo').value = '';
  $('galleryPhotos').value = '';
  $('pairsWithIds').value = (p.related_product_ids || []).join(', ');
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

$('welcomeSignupList')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-welcome-delete]');
  if (!button) return;
  const id = button.dataset.welcomeDelete;
  const row = button.closest('.product-row');
  const contact = row?.querySelector('h3')?.textContent?.trim() || 'this signup';
  if (!confirm('Remove the welcome offer signup for ' + contact + '? Its unused coupon code will stop working. Any linked order history will be kept.')) return;

  button.disabled = true;
  button.textContent = 'Removing…';
  const { error } = await supabase.from('welcome_signups').delete().eq('id', id);
  if (error) {
    button.disabled = false;
    button.textContent = 'Remove';
    return message($('productMessage'), 'Could not remove signup: ' + error.message, true);
  }
  message($('productMessage'), 'Welcome offer signup removed. Linked order history was preserved.');
  await loadWelcomeSignups();
});

$('refreshWelcomeSignups')?.addEventListener('click', loadWelcomeSignups);
$('refreshRestockRequests')?.addEventListener('click', loadRestockRequests);

$('reviewModerationList')?.addEventListener('click', async event => {
  const approve = event.target.closest('[data-review-approve]');
  const hide = event.target.closest('[data-review-hide]');
  const remove = event.target.closest('[data-review-delete]');
  const target = approve || hide || remove;
  if (!target) return;
  const id = target.dataset.reviewApprove || target.dataset.reviewHide || target.dataset.reviewDelete;
  if (remove) {
    if (!confirm('Delete this customer review permanently?')) return;
    const { error } = await supabase.from('product_reviews').delete().eq('id', id);
    if (error) return message($('productMessage'), error.message, true);
  } else {
    const { error } = await supabase.from('product_reviews').update({ is_approved: Boolean(approve) }).eq('id', id);
    if (error) return message($('productMessage'), error.message, true);
  }
  await loadReviews();
});
$('refreshReviews')?.addEventListener('click', loadReviews);
$('orderList')?.addEventListener('click', async event => {
  if (!currentUser || currentUser.id !== ADMIN_USER_ID) return;

  const archiveButton = event.target.closest('[data-archive-order],[data-restore-order]');
  if (archiveButton) {
    const isRestore = archiveButton.hasAttribute('data-restore-order');
    const orderId = isRestore ? archiveButton.dataset.restoreOrder : archiveButton.dataset.archiveOrder;
    const prompt = isRestore
      ? 'Restore this paid order to the active admin order list?'
      : 'Remove this paid order from the active admin list? Its payment record and the customer’s order history will be preserved.';
    if (!confirm(prompt)) return;

    archiveButton.disabled = true;
    archiveButton.textContent = isRestore ? 'Restoring…' : 'Removing…';
    try {
      let changeQuery = supabase.from('orders')
        .update({ archived_at: isRestore ? null : new Date().toISOString() })
        .eq('id', orderId);

      changeQuery = isRestore
        ? changeQuery.not('archived_at', 'is', null)
        : changeQuery.eq('status', 'paid').not('paid_at', 'is', null).is('archived_at', null);

      const { data, error } = await changeQuery.select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('This order was not changed. Refresh and check its payment status.');
      await loadOrders();
    } catch (error) {
      archiveButton.disabled = false;
      archiveButton.textContent = isRestore ? 'Restore to orders' : 'Remove from admin list';
      window.alert(error.message || 'Could not update this order.');
    }
    return;
  }

  const button = event.target.closest('[data-save-order-fulfilment]');
  if (!button) return;
  const orderId = button.dataset.saveOrderFulfilment;
  const status = $('orderList').querySelector('[data-order-status="' + orderId + '"]')?.value || 'unfulfilled';
  const carrier = $('orderList').querySelector('[data-order-carrier="' + orderId + '"]')?.value.trim() || '';
  const trackingNumber = $('orderList').querySelector('[data-order-tracking-number="' + orderId + '"]')?.value.trim() || '';
  const trackingUrl = $('orderList').querySelector('[data-order-tracking-url="' + orderId + '"]')?.value.trim() || '';
  const feedback = $('orderList').querySelector('[data-order-feedback="' + orderId + '"]');
  if (trackingUrl) {
    try {
      const parsed = new URL(trackingUrl);
      if (parsed.protocol !== 'https:') throw new Error('Use a secure https tracking link.');
    } catch (error) {
      if (feedback) feedback.textContent = error.message || 'Enter a valid tracking URL.';
      return;
    }
  }
  button.disabled = true;
  if (feedback) feedback.textContent = 'Saving…';
  const now = new Date().toISOString();
  const update = {
    fulfillment_status: status,
    tracking_carrier: carrier || null,
    tracking_number: trackingNumber || null,
    tracking_url: trackingUrl || null,
    fulfillment_updated_at: now,
    pickup_ready_at: status === 'ready_for_pickup' ? now : null,
    delivered_at: status === 'completed' ? now : null
  };
  try {
    const { error } = await supabase.from('orders').update(update).eq('id', orderId);
    if (error) throw error;
    if (feedback) feedback.textContent = 'Saved. The customer can now see this update in My Account.';
  } catch (error) {
    if (feedback) feedback.textContent = error.message || 'Could not save this update.';
  } finally {
    button.disabled = false;
  }
});
$('showArchivedOrders')?.addEventListener('change', event => {
  showArchivedOrders = event.target.checked;
  loadOrders();
});
$('refreshOrders')?.addEventListener('click', loadOrders);
$('orderSearch')?.addEventListener('input', renderOrderList);
$('orderStatusFilter')?.addEventListener('change', renderOrderList);
$('exportOrders')?.addEventListener('click', exportVisibleOrders);
$('productSearch')?.addEventListener('input', renderProductList);
$('refreshCustomers')?.addEventListener('click', loadOrders);
$('refreshOverview')?.addEventListener('click', async () => {
  await Promise.all([loadProducts(), loadOrders()]);
});
 + Number(p.price || 0).toFixed(2) + ' · Stock: ' + stock + '</p><p class="status">Product ID: #' + p.id + ' · ' + (p.gallery_images?.length || 0) + ' extra photos · ' + (p.is_active ? 'Visible' : 'Hidden') + (p.is_best_seller ? ' · Best seller' : '') + ' · ' + stockLabel + (p.variant_stock && Object.keys(p.variant_stock).length ? ' · Size/colour stock' : '') + '</p></div>' +
      '<div class="actions"><button class="button secondary" type="button" data-edit="' + p.id + '">Edit</button><button class="button danger" type="button" data-delete="' + p.id + '">Delete</button></div>' +
      '</article>';
  }).join('');
}

async function loadProducts() {
  $('productList').innerHTML = '<p class="message">Loading products…</p>';
  const { data, error } = await supabase.from('products')
    .select('id,name,description,price,category,sizes,colours,colour_images,out_of_stock_colours,variant_stock,stock,image_url,gallery_images,related_product_ids,is_active,created_at,material,fit,measurements,model_size,care_instructions,is_best_seller')
    .order('created_at', { ascending: false });
  if (error) {
    $('productList').textContent = error.message;
    return;
  }
  productCache = data || [];
  if (!productPhotoOptimizationStarted) {
    productPhotoOptimizationStarted = true;
    void optimizeLoadedProductPhotos().catch(error => {
      console.warn('Background product photo optimization did not complete:', error);
      productPhotoOptimizationStarted = false;
    });
  }
  void loadRestockRequests();
  renderProductList();
  renderDashboardOverview();
}

const OPTIMIZED_IMAGE_MAX_EDGE = 1440;
const OPTIMIZED_IMAGE_QUALITY = 0.82;
const optimizedPhotoUrlCache = new Map();
let optimizedExistingPhotoCount = 0;

async function compressProductPhoto(file) {
  let source = null;
  let cleanup = () => {};

  if (typeof createImageBitmap === 'function') {
    try {
      source = await createImageBitmap(file, { imageOrientation: 'from-image' });
      cleanup = () => source?.close?.();
    } catch (error) {
      console.warn('ImageBitmap decoding unavailable; using image element fallback.', error);
    }
  }

  if (!source) {
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('This photo could not be opened. Please try another image.'));
        image.src = objectUrl;
      });
      source = image;
      cleanup = () => URL.revokeObjectURL(objectUrl);
    } catch (error) {
      URL.revokeObjectURL(objectUrl);
      throw error;
    }
  }

  try {
    const originalWidth = source.width || source.naturalWidth;
    const originalHeight = source.height || source.naturalHeight;
    if (!originalWidth || !originalHeight) throw new Error('This photo has invalid dimensions.');

    const scale = Math.min(1, OPTIMIZED_IMAGE_MAX_EDGE / Math.max(originalWidth, originalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(originalWidth * scale));
    canvas.height = Math.max(1, Math.round(originalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo optimization is not supported by this browser.');
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);

    const optimizedBlob = await new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not optimize this photo.')), 'image/webp', OPTIMIZED_IMAGE_QUALITY);
    });

    if (optimizedBlob.size >= file.size) return file;
    const baseName = (file.name || 'product-image').replace(/\.[^.]+$/, '');
    return new File([optimizedBlob], baseName + '.webp', {
      type: 'image/webp',
      lastModified: Date.now()
    });
  } finally {
    cleanup();
  }
}

async function uploadPhoto(file) {
  if (!file) return null;
  if (!['image/jpeg','image/png','image/webp','image/avif'].includes(file.type)) throw new Error('Please choose a JPG, PNG, WEBP or AVIF image.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Please choose an image smaller than 8 MB.');

  const optimizedFile = await compressProductPhoto(file);
  const extensionByType = { 'image/webp':'webp', 'image/jpeg':'jpg', 'image/png':'png', 'image/avif':'avif' };
  const extension = extensionByType[optimizedFile.type] || 'img';
  const cleaned = (optimizedFile.name || 'product-image').toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'product-image';
  const path = currentUser.id + '/' + crypto.randomUUID() + '-' + cleaned + '.' + extension;
  const { error } = await supabase.storage.from('product-images').upload(path, optimizedFile, {
    cacheControl: '31536000',
    upsert: false,
    contentType: optimizedFile.type
  });
  if (error) throw error;
  const { data } = supabase.storage.from('product-images').getPublicUrl(path);
  return data.publicUrl;
}

async function optimizeExistingPhoto(url, countForProductSave = true) {
  const originalUrl = safeUrl(url);
  if (!originalUrl || !originalUrl.includes('/storage/v1/object/public/product-images/')) return url;
  if (/\.webp(?:[?#]|$)/i.test(originalUrl)) return originalUrl;
  if (optimizedPhotoUrlCache.has(originalUrl)) return optimizedPhotoUrlCache.get(originalUrl);

  const task = (async () => {
    const response = await fetch(originalUrl, { mode: 'cors', cache: 'force-cache' });
    if (!response.ok) throw new Error('Could not read an existing product photo for optimization.');
    const blob = await response.blob();
    const type = ['image/jpeg','image/png','image/webp','image/avif'].includes(blob.type) ? blob.type : 'image/png';
    const file = new File([blob], 'existing-product-photo.' + (type.split('/')[1] || 'png'), { type });
    const optimizedUrl = await uploadPhoto(file);
    if (countForProductSave && optimizedUrl && optimizedUrl !== originalUrl) optimizedExistingPhotoCount += 1;
    return optimizedUrl || originalUrl;
  })();

  optimizedPhotoUrlCache.set(originalUrl, task);
  try {
    return await task;
  } catch (error) {
    optimizedPhotoUrlCache.delete(originalUrl);
    console.warn('Could not optimize an existing product photo:', error);
    return originalUrl;
  }
}

async function optimizeLoadedProductPhotos() {
  if (!currentUser || currentUser.id !== ADMIN_USER_ID) return;
  let totalOptimized = 0;

  for (const item of productCache.filter(product => product.is_active)) {
    const existingGallery = Array.isArray(item.gallery_images) ? item.gallery_images : [];
    const existingColours = item.colour_images && typeof item.colour_images === 'object'
      ? item.colour_images
      : {};

    const [nextMain, nextGallery, colourEntries] = await Promise.all([
      optimizeExistingPhoto(item.image_url, false),
      Promise.all(existingGallery.map(url => optimizeExistingPhoto(url, false))),
      Promise.all(Object.entries(existingColours).map(async ([name, url]) => [
        name,
        await optimizeExistingPhoto(url, false)
      ]))
    ]);

    const nextColours = Object.fromEntries(colourEntries);
    const changes = {};
    let changedPhotoCount = 0;

    if (nextMain && nextMain !== item.image_url) {
      changes.image_url = nextMain;
      changedPhotoCount += 1;
    }
    if (nextGallery.some((url, index) => url !== existingGallery[index])) {
      changes.gallery_images = nextGallery;
      changedPhotoCount += nextGallery.filter((url, index) => url !== existingGallery[index]).length;
    }
    if (Object.keys(nextColours).some(name => nextColours[name] !== existingColours[name])) {
      changes.colour_images = nextColours;
      changedPhotoCount += Object.keys(nextColours).filter(name => nextColours[name] !== existingColours[name]).length;
    }

    if (!Object.keys(changes).length) continue;

    const { error } = await supabase.from('products').update(changes).eq('id', Number(item.id));
    if (error) {
      console.warn('Could not save optimized photos for product #' + item.id + ':', error.message);
      continue;
    }

    Object.assign(item, changes);
    totalOptimized += changedPhotoCount;

    const rowImage = $('productList')?.querySelector('[data-product-row="' + item.id + '"] img');
    if (rowImage && changes.image_url) rowImage.src = changes.image_url;
  }

  if (totalOptimized) {
    const target = $('productMessage');
    if (target && currentUser?.id === ADMIN_USER_ID) {
      message(target, totalOptimized + ' existing product photo' + (totalOptimized === 1 ? ' has' : 's have') + ' been compressed for faster mobile loading.');
    }
  }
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
    const selectedMainPhoto = $('photo').files[0];
    let uploadedUrl = await uploadPhoto(selectedMainPhoto);
    if (!selectedMainPhoto && existing?.image_url) {
      const optimizedMainUrl = await optimizeExistingPhoto(existing.image_url);
      if (optimizedMainUrl !== existing.image_url) uploadedUrl = optimizedMainUrl;
    }
    const selectedGalleryFiles = Array.from($('galleryPhotos').files || []);
    const existingGallery = Array.isArray(existing?.gallery_images) ? existing.gallery_images : [];
    const optimizedExistingGallery = await Promise.all(existingGallery.map(optimizeExistingPhoto));
    if (existingGallery.length + selectedGalleryFiles.length > 3) {
      const remaining = Math.max(0, 3 - existingGallery.length);
      throw new Error('This product can have up to 3 additional gallery photos (4 total including the main photo). You can add ' + remaining + ' more.');
    }
    const uploadedGallery = await Promise.all(selectedGalleryFiles.map(uploadPhoto));
    const colourVariants = await collectColourVariants();
    const relatedIds = $('pairsWithIds').value.trim()
      ? [...new Set($('pairsWithIds').value.split(',').map(value => Number(value.trim())).filter(value => Number.isSafeInteger(value) && value > 0))]
      : (existing?.related_product_ids || []);
    const product = {
      name: $('name').value.trim(),
      description: $('description').value.trim() || null,
      material: $('material').value.trim() || null,
      fit: $('fit').value.trim() || null,
      measurements: $('measurements').value.trim() || null,
      model_size: $('modelSize').value.trim() || null,
      care_instructions: $('careInstructions').value.trim() || null,
      is_best_seller: $('bestSeller').checked,
      price: Number($('price').value),
      category: $('category').value,
      sizes: $('sizes').value.trim() || null,
      colours: colourVariants.colours,
      colour_images: colourVariants.colour_images,
      out_of_stock_colours: colourVariants.out_of_stock_colours,
      stock: Number($('stock').value),
      image_url: uploadedUrl || existing?.image_url || null,
      gallery_images: [...optimizedExistingGallery, ...uploadedGallery.filter(Boolean)],
      related_product_ids: relatedIds,
      is_active: $('active').value === 'true'
    };
    if (id && relatedIds.includes(Number(id))) throw new Error('A product cannot be paired with itself.');
    if (!product.name || !product.category || !Number.isFinite(product.price) || product.price < 0 || !Number.isInteger(product.stock) || product.stock < 0) {
      throw new Error('Please check the product name, category, price and stock quantity.');
    }
    const result = id
      ? await supabase.from('products').update(product).eq('id', Number(id)).select().single()
      : await supabase.from('products').insert(product).select().single();
    if (result.error) throw result.error;
    resetForm();
    const optimizedCount = optimizedExistingPhotoCount;
    optimizedExistingPhotoCount = 0;
    message($('productMessage'), optimizedCount
      ? 'Product saved. ' + optimizedCount + ' existing photo' + (optimizedCount === 1 ? ' was' : 's were') + ' compressed for faster loading.'
      : 'Product saved successfully.');
    if (existing && Number(existing.stock) < 1 && Number(product.stock) > 0) {
      const notification = await supabase.functions.invoke('restock-alert', { body:{productId:Number(existing.id)} });
      if (notification.error || notification.data?.error) {
        message($('productMessage'), 'Product saved. Restock emails could not be sent automatically; please check the restock function.', true);
      } else {
        const sent = Number(notification.data?.sent || 0);
        if (sent) message($('productMessage'), 'Product saved. Restock email sent to ' + sent + ' customer' + (sent === 1 ? '' : 's') + '.');
      }
    }
    await loadProducts();
    await loadRestockRequests();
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
  $('bestSeller').checked = false;
  $('galleryPhotos').value = '';
  $('pairsWithIds').value = '';
  renderColourVariantEditor('', {});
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
  renderColourVariantEditor(p.colours || '', p.colour_images || {}, p.out_of_stock_colours || []);
  $('description').value = p.description || '';
  $('material').value = p.material || '';
  $('fit').value = p.fit || '';
  $('measurements').value = p.measurements || '';
  $('modelSize').value = p.model_size || '';
  $('careInstructions').value = p.care_instructions || '';
  $('bestSeller').checked = Boolean(p.is_best_seller);
  $('active').value = String(p.is_active !== false);
  $('photo').value = '';
  $('galleryPhotos').value = '';
  $('pairsWithIds').value = (p.related_product_ids || []).join(', ');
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

$('welcomeSignupList')?.addEventListener('click', async event => {
  const button = event.target.closest('[data-welcome-delete]');
  if (!button) return;
  const id = button.dataset.welcomeDelete;
  const row = button.closest('.product-row');
  const contact = row?.querySelector('h3')?.textContent?.trim() || 'this signup';
  if (!confirm('Remove the welcome offer signup for ' + contact + '? Its unused coupon code will stop working. Any linked order history will be kept.')) return;

  button.disabled = true;
  button.textContent = 'Removing…';
  const { error } = await supabase.from('welcome_signups').delete().eq('id', id);
  if (error) {
    button.disabled = false;
    button.textContent = 'Remove';
    return message($('productMessage'), 'Could not remove signup: ' + error.message, true);
  }
  message($('productMessage'), 'Welcome offer signup removed. Linked order history was preserved.');
  await loadWelcomeSignups();
});

$('refreshWelcomeSignups')?.addEventListener('click', loadWelcomeSignups);
$('refreshRestockRequests')?.addEventListener('click', loadRestockRequests);

$('reviewModerationList')?.addEventListener('click', async event => {
  const approve = event.target.closest('[data-review-approve]');
  const hide = event.target.closest('[data-review-hide]');
  const remove = event.target.closest('[data-review-delete]');
  const target = approve || hide || remove;
  if (!target) return;
  const id = target.dataset.reviewApprove || target.dataset.reviewHide || target.dataset.reviewDelete;
  if (remove) {
    if (!confirm('Delete this customer review permanently?')) return;
    const { error } = await supabase.from('product_reviews').delete().eq('id', id);
    if (error) return message($('productMessage'), error.message, true);
  } else {
    const { error } = await supabase.from('product_reviews').update({ is_approved: Boolean(approve) }).eq('id', id);
    if (error) return message($('productMessage'), error.message, true);
  }
  await loadReviews();
});
$('refreshReviews')?.addEventListener('click', loadReviews);
$('orderList')?.addEventListener('click', async event => {
  if (!currentUser || currentUser.id !== ADMIN_USER_ID) return;

  const archiveButton = event.target.closest('[data-archive-order],[data-restore-order]');
  if (archiveButton) {
    const isRestore = archiveButton.hasAttribute('data-restore-order');
    const orderId = isRestore ? archiveButton.dataset.restoreOrder : archiveButton.dataset.archiveOrder;
    const prompt = isRestore
      ? 'Restore this paid order to the active admin order list?'
      : 'Remove this paid order from the active admin list? Its payment record and the customer’s order history will be preserved.';
    if (!confirm(prompt)) return;

    archiveButton.disabled = true;
    archiveButton.textContent = isRestore ? 'Restoring…' : 'Removing…';
    try {
      let changeQuery = supabase.from('orders')
        .update({ archived_at: isRestore ? null : new Date().toISOString() })
        .eq('id', orderId);

      changeQuery = isRestore
        ? changeQuery.not('archived_at', 'is', null)
        : changeQuery.eq('status', 'paid').not('paid_at', 'is', null).is('archived_at', null);

      const { data, error } = await changeQuery.select('id');
      if (error) throw error;
      if (!data?.length) throw new Error('This order was not changed. Refresh and check its payment status.');
      await loadOrders();
    } catch (error) {
      archiveButton.disabled = false;
      archiveButton.textContent = isRestore ? 'Restore to orders' : 'Remove from admin list';
      window.alert(error.message || 'Could not update this order.');
    }
    return;
  }

  const button = event.target.closest('[data-save-order-fulfilment]');
  if (!button) return;
  const orderId = button.dataset.saveOrderFulfilment;
  const status = $('orderList').querySelector('[data-order-status="' + orderId + '"]')?.value || 'unfulfilled';
  const carrier = $('orderList').querySelector('[data-order-carrier="' + orderId + '"]')?.value.trim() || '';
  const trackingNumber = $('orderList').querySelector('[data-order-tracking-number="' + orderId + '"]')?.value.trim() || '';
  const trackingUrl = $('orderList').querySelector('[data-order-tracking-url="' + orderId + '"]')?.value.trim() || '';
  const feedback = $('orderList').querySelector('[data-order-feedback="' + orderId + '"]');
  if (trackingUrl) {
    try {
      const parsed = new URL(trackingUrl);
      if (parsed.protocol !== 'https:') throw new Error('Use a secure https tracking link.');
    } catch (error) {
      if (feedback) feedback.textContent = error.message || 'Enter a valid tracking URL.';
      return;
    }
  }
  button.disabled = true;
  if (feedback) feedback.textContent = 'Saving…';
  const now = new Date().toISOString();
  const update = {
    fulfillment_status: status,
    tracking_carrier: carrier || null,
    tracking_number: trackingNumber || null,
    tracking_url: trackingUrl || null,
    fulfillment_updated_at: now,
    pickup_ready_at: status === 'ready_for_pickup' ? now : null,
    delivered_at: status === 'completed' ? now : null
  };
  try {
    const { error } = await supabase.from('orders').update(update).eq('id', orderId);
    if (error) throw error;
    if (feedback) feedback.textContent = 'Saved. The customer can now see this update in My Account.';
  } catch (error) {
    if (feedback) feedback.textContent = error.message || 'Could not save this update.';
  } finally {
    button.disabled = false;
  }
});
$('showArchivedOrders')?.addEventListener('change', event => {
  showArchivedOrders = event.target.checked;
  loadOrders();
});
$('refreshOrders')?.addEventListener('click', loadOrders);
$('orderSearch')?.addEventListener('input', renderOrderList);
$('orderStatusFilter')?.addEventListener('change', renderOrderList);
$('exportOrders')?.addEventListener('click', exportVisibleOrders);
$('productSearch')?.addEventListener('input', renderProductList);
$('refreshCustomers')?.addEventListener('click', loadOrders);
$('refreshOverview')?.addEventListener('click', async () => {
  await Promise.all([loadProducts(), loadOrders()]);
});
