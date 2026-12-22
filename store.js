import { supabase } from './supabase-client.js';

const grid = document.querySelector('#productGrid');
const status = document.querySelector('#catalogueStatus');
const filters = document.querySelectorAll('[data-category-filter]');
let selectedCategory = 'all';
let allProducts = [];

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

function renderProducts() {
  const visible = selectedCategory === 'all'
    ? allProducts
    : allProducts.filter(function (product) {
        return String(product.category || '').toLowerCase().includes(selectedCategory);
      });

  if (!visible.length) {
    grid.innerHTML = '<div class="empty-state"><span class="eyebrow">A new collection is taking shape</span><h3>Our pieces will be here soon.</h3><p>Follow MYRA &amp; CO. on Instagram to see the latest arrivals and announcements.</p><a class="button button-dark" href="https://www.instagram.com/myra.thread.co/" target="_blank" rel="noopener">Follow us on Instagram</a></div>';
    return;
  }

  grid.innerHTML = visible.map(function (product) {
    const image = safeImageUrl(product.image_url);
    const details = [product.sizes ? 'Sizes: ' + escapeHtml(product.sizes) : '', product.colours ? 'Colours: ' + escapeHtml(product.colours) : ''].filter(Boolean).join(' · ');
    const imageMarkup = image
      ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(product.name || 'MYRA & CO. product') + '" loading="lazy">'
      : '<div class="image-placeholder">MYRA &amp; CO.</div>';
    const price = Number(product.price);
    return '<article class="product-card">' +
      '<div class="product-photo">' + imageMarkup + '</div>' +
      '<div class="product-info"><div class="product-category">' + escapeHtml(product.category || 'Collection') + '</div>' +
      '<h3>' + escapeHtml(product.name || 'Untitled product') + '</h3>' +
      (product.description ? '<p class="product-description">' + escapeHtml(product.description) + '</p>' : '') +
      (details ? '<p class="product-options">' + details + '</p>' : '') +
      '<div class="product-price">' + (Number.isFinite(price) ? '$' + price.toFixed(2) + ' CAD' : 'Price available soon') + '</div>' +
      '</div></article>';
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

filters.forEach(function (button) {
  button.addEventListener('click', function () {
    selectedCategory = button.dataset.categoryFilter || 'all';
    filters.forEach(function (item) {
      item.classList.toggle('active', item === button);
    });
    renderProducts();
  });
});

loadProducts();
