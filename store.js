import { supabase } from './supabase-client.js';

const grid = document.querySelector('#productGrid');
const status = document.querySelector('#catalogueStatus');
const filters = document.querySelectorAll('[data-category-filter]');
const CART_KEY = 'myraCoCart';
const FULFILMENT_KEY = 'myraCoFulfillmentMethod';
function getFulfillmentMethod() {
  return localStorage.getItem(FULFILMENT_KEY) === 'pickup' ? 'pickup' : 'shipping';
}
function setFulfillmentMethod(value) {
  const method = value === 'pickup' ? 'pickup' : 'shipping';
  localStorage.setItem(FULFILMENT_KEY, method);
  document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
    input.checked = input.value === method;
  });
  renderCart();
}
let selectedCategory = 'all';
let allProducts = [];
let cart = readCart();

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, function (char) {
    return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char];
  });
}
function safeImageUrl(value) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
}
function splitOptions(value) {
  return String(value || '').split(',').map(v => v.trim()).filter(Boolean);
}
function money(value) {
  return '$' + Number(value || 0).toFixed(2) + ' CAD';
}
function readCart() {
  try {
    const stored = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter(x => x && Number.isSafeInteger(Number(x.id)) && Number.isSafeInteger(Number(x.quantity)) && x.quantity > 0) : [];
  } catch {
    return [];
  }
}
function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  renderCart();
}
function cartKey(item) {
  return [item.id, item.size || '', item.colour || ''].join('|');
}

function renderProducts() {
  const visible = selectedCategory === 'all'
    ? allProducts
    : allProducts.filter(function (product) {
        return String(product.category || '').toLowerCase().includes(selectedCategory);
      });

  if (!visible.length) {
    grid.innerHTML = '<div class="empty-state"><span class="eyebrow">A new collection is taking shape</span><h3>Our pieces will be here soon.</h3><p>Follow MYRA &amp; CO. on Instagram to see the latest arrivals and announcements.</p><a class="btn" href="https://www.instagram.com/myra.thread.co/" target="_blank" rel="noopener">Follow us on Instagram</a></div>';
    return;
  }

  grid.innerHTML = visible.map(function (product) {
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
  }).join('');.forEach(function (button) {
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      addProductToCart(button);
    });
  });
}

function renderCart() {
  const list = document.querySelector('#cartItems');
  const count = cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  document.querySelector('#cartCount').textContent = String(count);
  const subtotal = cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0);
  const method = getFulfillmentMethod();
  const shipping = method === 'shipping' && cart.length ? 12 : 0;
  document.querySelector('#cartSubtotal').textContent = money(subtotal);
  const shippingLabel = document.querySelector('#cartShippingLabel');
  if (shippingLabel) shippingLabel.textContent = method === 'pickup' ? 'Pickup' : 'Shipping';
  const shippingValue = document.querySelector('#cartShipping');
  if (shippingValue) shippingValue.textContent = method === 'pickup' ? '$0.00 CAD' : money(shipping);
  const grandTotal = document.querySelector('#cartGrandTotal');
  if (grandTotal) grandTotal.textContent = money(subtotal + shipping);
  document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
    input.checked = input.value === method;
  });
  document.querySelector('#checkoutButton').disabled = cart.length === 0;

  if (!cart.length) {
    list.innerHTML = '<div class="cart-empty">Your bag is empty. Add a piece from the collection above.</div>';
    return;
  }
  list.innerHTML = cart.map(function (item) {
    const image = safeImageUrl(item.image_url);
    const options = [item.size ? 'Size: ' + escapeHtml(item.size) : '', item.colour ? 'Colour: ' + escapeHtml(item.colour) : ''].filter(Boolean).join(' · ');
    return '<article class="cart-row">' +
      (image ? '<img class="cart-thumb" src="' + escapeHtml(image) + '" alt="">' : '<div class="cart-thumb"></div>') +
      '<div><h3>' + escapeHtml(item.name) + '</h3>' +
      '<p>' + (options || 'MYRA &amp; CO.') + '</p><p>' + money(item.price) + '</p>' +
      '<div class="qty-controls"><button type="button" data-qty-change="-1" data-cart-key="' + escapeHtml(cartKey(item)) + '" aria-label="Decrease quantity">−</button><span>' + item.quantity + '</span><button type="button" data-qty-change="1" data-cart-key="' + escapeHtml(cartKey(item)) + '" aria-label="Increase quantity">+</button></div></div>' +
      '<button class="remove-item" type="button" data-remove-item="' + escapeHtml(cartKey(item)) + '">Remove</button></article>';
  }).join('');
}

async function loadProducts() {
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

document.querySelector('#cartItems').addEventListener('click', function (event) {
  const remove = event.target.closest('[data-remove-item]');
  if (remove) {
    cart = cart.filter(item => cartKey(item) !== remove.dataset.removeItem);
    return saveCart();
  }
  const quantityButton = event.target.closest('[data-qty-change]');
  if (!quantityButton) return;
  const item = cart.find(x => cartKey(x) === quantityButton.dataset.cartKey);
  if (!item) return;
  const delta = Number(quantityButton.dataset.qtyChange);
  item.quantity = Math.max(0, Math.min(20, item.quantity + delta));
  cart = cart.filter(x => x.quantity > 0);
  saveCart();
});

document.querySelector('#checkoutButton').addEventListener('click', async function () {
  if (!cart.length) return;
  const button = this;
  const message = document.querySelector('#checkoutMessage');
  button.disabled = true;
  button.textContent = 'Preparing secure checkout…';
  message.textContent = 'Checking stock and creating your Square checkout page.';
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
    message.textContent = 'Opening Square’s secure checkout…';
    window.location.assign(data.checkoutUrl);
  } catch (error) {
    message.textContent = error.message || 'Checkout is not available yet. Please try again later.';
    button.disabled = false;
    button.textContent = 'Continue to secure checkout';
  }
});

filters.forEach(function (button) {
  button.addEventListener('click', function () {
    selectedCategory = button.dataset.categoryFilter || 'all';
    filters.forEach(function (item) {
      item.classList.toggle('active', item === button);
    });
    renderProducts();
  });
});

if (!localStorage.getItem(FULFILMENT_KEY)) localStorage.setItem(FULFILMENT_KEY, 'shipping');
renderCart();
loadProducts();
