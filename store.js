import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
const grid = $('productGrid');
const status = $('catalogueStatus');
const CART_KEY = 'myraCoCart';
const FULFILMENT_KEY = 'myraCoFulfillmentMethod';
let selectedCategory = 'all';
let allProducts = [];
let cart = readCart();

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function safeImageUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}

function money(value) {
  return '$' + Number(value || 0).toFixed(2) + ' CAD';
}

function readCart() {
  try {
    const stored = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(stored)
      ? stored.filter(item =>
          item &&
          Number.isSafeInteger(Number(item.id)) &&
          Number.isSafeInteger(Number(item.quantity)) &&
          Number(item.quantity) > 0
        )
      : [];
  } catch {
    return [];
  }
}

function cartKey(item) {
  return [item.id, item.size || '', item.colour || ''].join('|');
}

function getFulfillmentMethod() {
  try {
    return localStorage.getItem(FULFILMENT_KEY) === 'pickup' ? 'pickup' : 'shipping';
  } catch {
    return 'shipping';
  }
}

function setFulfillmentMethod(value) {
  const method = value === 'pickup' ? 'pickup' : 'shipping';
  try {
    localStorage.setItem(FULFILMENT_KEY, method);
  } catch (error) {
    console.warn('Could not save delivery preference:', error);
  }
  document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
    input.checked = input.value === method;
  });
  renderCart();
}

function saveCart() {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
  } catch (error) {
    console.error('Could not save shopping bag:', error);
  }
  renderCart();
}

function renderProducts() {
  if (!grid) return;

  const visible = selectedCategory === 'all'
    ? allProducts
    : allProducts.filter(product =>
        String(product.category || '').toLowerCase().includes(selectedCategory)
      );

  if (!visible.length) {
    grid.innerHTML = '<div class="empty-state"><span class="eyebrow">A new collection is taking shape</span><h3>Our pieces will be here soon.</h3><p>Follow MYRA &amp; CO. on Instagram to see the latest arrivals and announcements.</p><a class="btn" href="https://www.instagram.com/myra.thread.co/" target="_blank" rel="noopener">Follow us on Instagram</a></div>';
    return;
  }

  grid.innerHTML = visible.map(product => {
    const image = safeImageUrl(product.image_url);
    const imageMarkup = image
      ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(product.name || 'MYRA & CO. product') + '" loading="lazy">'
      : '<div class="image-placeholder">MYRA &amp; CO.</div>';
    const price = Number(product.price);
    const detailUrl = 'product.html?id=' + encodeURIComponent(product.id);

    return '<article class="product-card">' +
      '<a class="product-card-link" href="' + detailUrl + '">' +
      '<div class="product-photo">' + imageMarkup + '</div>' +
      '<div class="product-info"><div class="product-category">' + escapeHtml(product.category || 'Collection') + '</div>' +
      '<h3>' + escapeHtml(product.name || 'Untitled product') + '</h3>' +
      (product.description ? '<p class="product-description">' + escapeHtml(product.description) + '</p>' : '') +
      '<div class="product-price">' + (Number.isFinite(price) ? money(price) : 'Price available soon') + '</div></div>' +
      '<span class="view-product">VIEW PRODUCT →</span>' +
      '</a></article>';
  }).join('');
}

function renderCart() {
  const list = $('cartItems');
  const countElement = $('cartCount');
  const subtotalElement = $('cartSubtotal');
  const checkoutButton = $('checkoutButton');

  if (!list || !countElement || !subtotalElement || !checkoutButton) return;

  const count = cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  countElement.textContent = String(count);

  const subtotal = cart.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0),
    0
  );
  const method = getFulfillmentMethod();
  const shipping = method === 'shipping' && cart.length ? 12 : 0;

  subtotalElement.textContent = money(subtotal);

  const shippingLabel = $('cartShippingLabel');
  if (shippingLabel) shippingLabel.textContent = method === 'pickup' ? 'Pickup' : 'Shipping';

  const shippingValue = $('cartShipping');
  if (shippingValue) shippingValue.textContent = method === 'pickup' ? '$0.00 CAD' : money(shipping);

  const grandTotal = $('cartGrandTotal');
  if (grandTotal) grandTotal.textContent = money(subtotal + shipping);

  document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
    input.checked = input.value === method;
  });

  checkoutButton.disabled = cart.length === 0;

  if (!cart.length) {
    list.innerHTML = '<div class="cart-empty">Your bag is empty. Add a piece from the collection above.</div>';
    return;
  }

  list.innerHTML = cart.map(item => {
    const image = safeImageUrl(item.image_url);
    const options = [
      item.size ? 'Size: ' + escapeHtml(item.size) : '',
      item.colour ? 'Colour: ' + escapeHtml(item.colour) : ''
    ].filter(Boolean).join(' · ');

    return '<article class="cart-row">' +
      (image ? '<img class="cart-thumb" src="' + escapeHtml(image) + '" alt="">' : '<div class="cart-thumb"></div>') +
      '<div><h3>' + escapeHtml(item.name) + '</h3>' +
      '<p>' + (options || 'MYRA &amp; CO.') + '</p><p>' + money(item.price) + '</p>' +
      '<div class="qty-controls">' +
      '<button type="button" data-qty-change="-1" data-cart-key="' + escapeHtml(cartKey(item)) + '" aria-label="Decrease quantity">−</button>' +
      '<span>' + Number(item.quantity) + '</span>' +
      '<button type="button" data-qty-change="1" data-cart-key="' + escapeHtml(cartKey(item)) + '" aria-label="Increase quantity">+</button>' +
      '</div></div>' +
      '<button class="remove-item" type="button" data-remove-item="' + escapeHtml(cartKey(item)) + '">Remove</button>' +
      '</article>';
  }).join('');
}

async function loadProducts() {
  if (!grid || !status) return;

  status.textContent = 'Loading the collection…';
  const { data, error } = await supabase
    .from('products')
    .select('id,name,description,price,category,sizes,colours,stock,image_url,is_active,created_at')
    .eq('is_active', true)
    .gt('stock', 0)
    .order('created_at', { ascending: false });

  if (error) {
    status.textContent = 'The collection is temporarily unavailable. Please try again shortly.';
    grid.innerHTML = '';
    console.error('Could not load products:', error.message);
    return;
  }

  allProducts = data || [];
  status.textContent = allProducts.length
    ? 'Thoughtfully selected pieces, available now.'
    : 'We are preparing the first pieces for our online collection.';
  renderProducts();
}

document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
  input.addEventListener('change', () => setFulfillmentMethod(input.value));
});

if ($('cartItems')) {
  $('cartItems').addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-item]');
    if (remove) {
      cart = cart.filter(item => cartKey(item) !== remove.dataset.removeItem);
      saveCart();
      return;
    }

    const quantityButton = event.target.closest('[data-qty-change]');
    if (!quantityButton) return;

    const item = cart.find(entry => cartKey(entry) === quantityButton.dataset.cartKey);
    if (!item) return;

    const delta = Number(quantityButton.dataset.qtyChange);
    const nextQuantity = Math.max(0, Math.min(20, Number(item.quantity) + delta));
    item.quantity = nextQuantity;
    cart = cart.filter(entry => Number(entry.quantity) > 0);
    saveCart();
  });
}

if ($('checkoutButton')) {
  $('checkoutButton').addEventListener('click', async () => {
    if (!cart.length) return;

    const button = $('checkoutButton');
    const message = $('checkoutMessage');
    button.disabled = true;
    button.textContent = 'Preparing secure checkout…';
    if (message) message.textContent = 'Checking stock and creating your Square checkout page.';

    try {
      const { data, error } = await supabase.functions.invoke('square-checkout', {
        body: {
          items: cart.map(item => ({
            id: item.id,
            quantity: item.quantity,
            size: item.size,
            colour: item.colour
          })),
          fulfillmentMethod: getFulfillmentMethod()
        }
      });

      if (error || !data?.checkoutUrl) {
        let detail = data?.error || error?.message || 'We could not start checkout.';
        if (error?.context && typeof error.context.json === 'function') {
          try {
            const body = await error.context.json();
            detail = body?.error || detail;
          } catch {}
        }
        throw new Error(detail);
      }

      if (message) message.textContent = 'Opening Square’s secure checkout…';
      window.location.assign(data.checkoutUrl);
    } catch (error) {
      if (message) message.textContent = error.message || 'Checkout is not available yet. Please try again later.';
      button.disabled = false;
      button.textContent = 'Continue to secure checkout';
    }
  });
}

document.querySelectorAll('[data-category-filter]').forEach(button => {
  button.addEventListener('click', () => {
    selectedCategory = button.dataset.categoryFilter || 'all';
    document.querySelectorAll('[data-category-filter]').forEach(filter => {
      filter.classList.toggle('active', filter === button);
    });
    renderProducts();
  });
});

try {
  if (!localStorage.getItem(FULFILMENT_KEY)) {
    localStorage.setItem(FULFILMENT_KEY, 'shipping');
  }
} catch (error) {
  console.warn('Could not read delivery preference:', error);
}

renderCart();
loadProducts();
