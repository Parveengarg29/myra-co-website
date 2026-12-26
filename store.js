import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
const grid = $('productGrid');
const status = $('catalogueStatus');
const CART_KEY = 'myraCoCart';
const FULFILMENT_KEY = 'myraCoFulfillmentMethod';
const FREE_SHIPPING_MIN_CAD = 120;
const GST_HST_RATES = {
  AB:5, BC:5, MB:5, NB:15, NL:15, NS:14, ON:13,
  PE:15, QC:5, SK:5, NT:5, NU:5, YT:5
};
const PROVINCE_NAMES = {
  AB:'Alberta', BC:'British Columbia', MB:'Manitoba', NB:'New Brunswick',
  NL:'Newfoundland and Labrador', NS:'Nova Scotia', ON:'Ontario',
  PE:'Prince Edward Island', QC:'Quebec', SK:'Saskatchewan',
  NT:'Northwest Territories', NU:'Nunavut', YT:'Yukon'
};
function getShippingAddress() {
  const addressLine1 = String($('shippingAddressLine1')?.value || '').trim();
  const addressLine2 = String($('shippingAddressLine2')?.value || '').trim();
  const city = String($('shippingCity')?.value || '').trim();
  const province = String($('shippingProvince')?.value || '').trim().toUpperCase();
  const postalCode = String($('shippingPostalCode')?.value || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const validPostalCode = /^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/.test(postalCode);
  const complete = addressLine1.length >= 3 &&
    city.length >= 2 &&
    Object.prototype.hasOwnProperty.call(GST_HST_RATES, province) &&
    validPostalCode;
  return { addressLine1, addressLine2, city, province, postalCode, country: 'CA', complete };
}
function getTaxRate(province) {
  return Object.prototype.hasOwnProperty.call(GST_HST_RATES, province) ? GST_HST_RATES[province] : 0;
}
function taxName(rate) { return rate > 5 ? 'HST' : 'GST'; }
const WISHLIST_KEY = 'myraCoWishlist';
const pageParams = new URLSearchParams(window.location.search);
const requestedCategory = pageParams.get('category') || 'all';
let selectedCategory = ['all','new','clothing','co-ord','cardigan','three-piece-suit','jewellery','sale'].includes(requestedCategory) ? requestedCategory : 'all';
let currentSearch = (pageParams.get('search') || '').trim().toLowerCase();
let currentSort = ['newest','price-low','price-high','name'].includes(pageParams.get('sort') || '') ? (pageParams.get('sort') || 'newest') : 'newest';
let allProducts = [];
let cart = readCart();
const drawer = document.getElementById('siteDrawer');
const drawerBackdrop = document.getElementById('drawerBackdrop');
const menuOpen = document.getElementById('menuOpen');
const menuClose = document.getElementById('menuClose');
const menuSearch = document.getElementById('menuSearch');
const searchOpen = document.getElementById('searchOpen');
let previousFocus = null;
let quickAddProduct = null;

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

function getProductVariantStock(product, size, colour) {
  const unavailableSizes = Array.isArray(product?.out_of_stock_sizes) ? product.out_of_stock_sizes : [];
  if (size && unavailableSizes.some(value => String(value || '').trim().toLowerCase() === String(size).trim().toLowerCase())) return 0;
  const map = product?.variant_stock;
  if (!map || typeof map !== 'object' || Array.isArray(map) || !Object.keys(map).length) {
    return Number(product?.stock || 0);
  }
  const key = String(size || '').trim().toLowerCase() + '|' + String(colour || '').trim().toLowerCase();
  return Number(map[key] ?? 0);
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

function readWishlist() {
  try {
    const value = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
    return Array.isArray(value) ? [...new Set(value.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))] : [];
  } catch { return []; }
}

function saveWishlist(ids) {
  const unique = [...new Set(ids.map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  try { localStorage.setItem(WISHLIST_KEY, JSON.stringify(unique)); } catch (error) { console.warn('Wishlist could not be saved:', error); }
  renderWishlist();
  renderProducts();
  window.dispatchEvent(new Event('myraWishlistUpdated'));
}

function toggleWishlist(id) {
  const ids = readWishlist();
  const next = ids.includes(Number(id)) ? ids.filter(value => value !== Number(id)) : [...ids, Number(id)];
  saveWishlist(next);
}

function productCardMarkup(product) {
  const image = safeImageUrl(product.image_url);
  const imageMarkup = image
    ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(product.name || 'MYRA & CO. product') + '" loading="lazy" decoding="async" fetchpriority="low">'
    : '<div class="image-placeholder">MYRA &amp; CO.</div>';
  const isSaved = readWishlist().includes(Number(product.id));
  const listedSizes = String(product.sizes || '').split(',').map(value => value.trim()).filter(Boolean);
  const unavailableSizes = Array.isArray(product.out_of_stock_sizes) ? product.out_of_stock_sizes : [];
  const allSizesUnavailable = listedSizes.length > 0 && listedSizes.every(size =>
    unavailableSizes.some(value => String(value || '').trim().toLowerCase() === size.toLowerCase())
  );
  const soldOut = Number(product.stock || 0) < 1 || allSizesUnavailable;
  const badge = soldOut ? 'SOLD OUT' : (product.is_best_seller ? 'BEST SELLER' : '');
  return '<article class="product-card">' +
    (badge ? '<span class="product-badge">' + badge + '</span>' : '') +
    '<button class="wishlist-card-button' + (isSaved ? ' saved' : '') + '" type="button" data-wishlist-id="' + product.id + '" aria-label="' + (isSaved ? 'Remove from favourites' : 'Save to favourites') + '" aria-pressed="' + isSaved + '">' + (isSaved ? '♥' : '♡') + '</button>' +
    '<a class="product-card-link" href="product.html?id=' + encodeURIComponent(product.id) + '">' +
    '<div class="product-photo">' + imageMarkup + '</div>' +
    '<div class="product-info"><div class="product-category">' + escapeHtml(product.category || 'Collection') + '</div>' +
    '<h3>' + escapeHtml(product.name || 'Untitled product') + '</h3>' +
    (product.description ? '<p class="product-description">' + escapeHtml(product.description) + '</p>' : '') +
    '<div class="product-price">' + money(product.price) + '</div></div><span class="view-product">VIEW DETAILS →</span></a>' +
    '<div class="product-card-actions"><button class="quick-add-card" type="button" data-quick-add="' + product.id + '"' + (soldOut ? ' disabled' : '') + '>' + (soldOut ? 'SOLD OUT' : 'QUICK ADD') + '</button></div></article>';
}

function openQuickAdd(id) {
  const item = allProducts.find(product => Number(product.id) === Number(id));
  if (!item || Number(item.stock) < 1) return;
  quickAddProduct = item;
  $('quickAddName').textContent = item.name || 'Add to your bag';
  $('quickAddPrice').textContent = money(item.price);
  $('quickAddMessage').textContent = '';
  const sizeValues = String(item.sizes || '').split(',').map(value => value.trim()).filter(Boolean);
  const unavailableSizes = Array.isArray(item.out_of_stock_sizes) ? item.out_of_stock_sizes : [];
  const colourValues = String(item.colours || '').split(',').map(value => value.trim()).filter(Boolean);
  $('quickAddOptions').innerHTML =
    (sizeValues.length ? '<div class="quick-add-field"><label for="quickAddSize">SIZE</label><select id="quickAddSize"><option value="">Choose a size</option>' + sizeValues.map(value => {
      const unavailable = unavailableSizes.some(marked => String(marked || '').trim().toLowerCase() === value.toLowerCase());
      return '<option value="' + escapeHtml(value) + '"' + (unavailable ? ' disabled' : '') + '>' + escapeHtml(value) + (unavailable ? ' — OUT OF STOCK' : '') + '</option>';
    }).join('') + '</select></div>' : '') +
    (colourValues.length ? '<div class="quick-add-field"><label for="quickAddColour">COLOUR</label><select id="quickAddColour"><option value="">Choose a colour</option>' + colourValues.map(value => '<option value="' + escapeHtml(value) + '">' + escapeHtml(value) + '</option>').join('') + '</select></div>' : '') +
    (!sizeValues.length && !colourValues.length ? '<p class="cart-help">One tap to add this piece to your bag.</p>' : '');
  $('quickAddBackdrop').hidden = false;
  $('quickAddSubmit').focus();
}

function closeQuickAdd() {
  $('quickAddBackdrop').hidden = true;
  quickAddProduct = null;
}

$('quickAddClose')?.addEventListener('click', closeQuickAdd);
$('quickAddBackdrop')?.addEventListener('click', event => {
  if (event.target === $('quickAddBackdrop')) closeQuickAdd();
});
$('quickAddSubmit')?.addEventListener('click', () => {
  if (!quickAddProduct) return;
  const size = $('quickAddSize')?.value || '';
  const colour = $('quickAddColour')?.value || '';
  if (String(quickAddProduct.sizes || '').split(',').map(v => v.trim()).filter(Boolean).length && !size) {
    $('quickAddMessage').textContent = 'Please choose a size.';
    $('quickAddSize')?.focus();
    return;
  }
  if (size && Array.isArray(quickAddProduct.out_of_stock_sizes) &&
      quickAddProduct.out_of_stock_sizes.some(value => String(value || '').trim().toLowerCase() === size.toLowerCase())) {
    $('quickAddMessage').textContent = 'This size is currently out of stock. Please choose another size.';
    return;
  }
  if (String(quickAddProduct.colours || '').split(',').map(v => v.trim()).filter(Boolean).length && !colour) {
    $('quickAddMessage').textContent = 'Please choose a colour.';
    $('quickAddColour')?.focus();
    return;
  }
  const key = [quickAddProduct.id, size, colour].join('|');
  const existing = cart.find(item => cartKey(item) === key);
  const quantity = cart.filter(item => Number(item.id) === Number(quickAddProduct.id)).reduce((sum,item) => sum + Number(item.quantity || 0),0);
  if (quantity >= Number(quickAddProduct.stock || 0)) {
    $('quickAddMessage').textContent = 'Only ' + Number(quickAddProduct.stock || 0) + ' pieces available in total.';
    return;
  }
  const inCartForVariant = cart.filter(item =>
    Number(item.id) === Number(quickAddProduct.id) &&
    String(item.size || '').trim().toLowerCase() === String(size || '').trim().toLowerCase() &&
    String(item.colour || '').trim().toLowerCase() === String(colour || '').trim().toLowerCase()
  ).reduce((sum,item) => sum + Number(item.quantity || 0),0);
  const variantAvailable = getProductVariantStock(quickAddProduct,size,colour);
  if (inCartForVariant >= variantAvailable) {
    $('quickAddMessage').textContent = variantAvailable > 0
      ? 'Only ' + variantAvailable + ' available for this size and colour.'
      : 'This size and colour is currently out of stock.';
    return;
  }
  if (existing) existing.quantity += 1;
  else cart.push({id:Number(quickAddProduct.id),name:quickAddProduct.name,price:Number(quickAddProduct.price),image_url:quickAddProduct.image_url,size,colour,quantity:1});
  saveCart();
  window.dispatchEvent(new CustomEvent('myraCartItemAdded', { detail: { item: { ...cart.find(item => cartKey(item) === key) } } }));
  $('quickAddMessage').textContent = 'Added to your bag ✓';
  $('quickAddSubmit').textContent = 'ADDED ✓';
  window.setTimeout(() => { closeQuickAdd(); $('quickAddSubmit').textContent = 'ADD TO BAG'; }, 850);
});

function renderWishlist() {
  const section = $('saved');
  const grid = $('savedProductsGrid');
  const count = $('wishlistCount');
  if (!section || !grid) return;
  const ids = readWishlist();
  if (count) count.textContent = String(ids.length);
  const mobileCount = $('mobileSavedCount');
  if (mobileCount) mobileCount.textContent = String(ids.length);
  if (!ids.length) {
    section.hidden = true;
    grid.innerHTML = '';
    return;
  }
  const savedProducts = ids.map(id => allProducts.find(product => Number(product.id) === id)).filter(Boolean);
  section.hidden = false;
  if (!savedProducts.length) {
    grid.innerHTML = '<div class="saved-empty">Your saved pieces will appear here when the collection loads.</div>';
    return;
  }
  grid.innerHTML = savedProducts.map(productCardMarkup).join('');
}

function renderProducts() {
  if (!grid) return;

  let visible = allProducts.filter(product => {
    const categoryText = [product.category, product.name, product.description].join(' ').toLowerCase();
    const isClothing = /clothing|cardigan|sweater|knit|co[\s-]?ord|cord\s*sets?|matching\s*sets?|3\s*pcs?\s*suits?|3[\s-]?piece|three[\s-]?piece|\bsuits?\b/.test(categoryText);
    const isJewellery = /jewel|jewelry/.test(categoryText);
    const isAccessories = /accessor|handbag|tote|sunglasses|scarf|wallet|belt|hair\s*(clip|band|accessory)|clutch/.test(categoryText);
    const categoryMatch = selectedCategory === 'all' || selectedCategory === 'new'
      ? true
      : selectedCategory === 'clothing'
        ? isClothing
        : selectedCategory === 'co-ord'
          ? /cord\s*sets?|co[\s-]?ord|matching\s*sets?/.test(categoryText)
          : selectedCategory === 'cardigan'
            ? /cardigan|sweater|knit/.test(categoryText)
            : selectedCategory === 'three-piece-suit'
              ? /3\s*pcs?\s*suits?|3[\s-]?piece|three[\s-]?piece|\bsuits?\b/.test(categoryText)
              : selectedCategory === 'jewellery'
                ? isJewellery
                : selectedCategory === 'accessories'
                  ? isAccessories
                  : selectedCategory === 'sale'
                    ? /sale|clearance/.test(categoryText)
                    : categoryText.includes(selectedCategory);
    const haystack = [product.name, product.category, product.description, product.colours, product.sizes]
      .join(' ').toLowerCase();
    return categoryMatch && (!currentSearch || haystack.includes(currentSearch));
  });

  visible = [...visible];
  if (selectedCategory === 'new' || currentSort === 'newest') {
    visible.sort((a,b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
  }
  if (currentSort === 'price-low') visible.sort((a,b) => Number(a.price) - Number(b.price));
  if (currentSort === 'price-high') visible.sort((a,b) => Number(b.price) - Number(a.price));
  if (currentSort === 'name') visible.sort((a,b) => String(a.name || '').localeCompare(String(b.name || '')));

  if (!visible.length) {
    grid.innerHTML = '<div class="empty-state"><span class="eyebrow">A new collection is taking shape</span><h3>Our pieces will be here soon.</h3><p>Follow MYRA &amp; CO. on Instagram to see the latest arrivals and announcements.</p><a class="btn" href="https://www.instagram.com/myra.and.co/" target="_blank" rel="noopener">Follow us on Instagram</a></div>';
    return;
  }

  grid.innerHTML = visible.map(productCardMarkup).join('');
  renderStorefrontSections();
}

function renderStorefrontSections() {
  const latest = [...allProducts].sort((a,b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)).slice(0,4);
  const latestGrid = $('newArrivalsGrid');
  if (latestGrid) latestGrid.innerHTML = latest.map(productCardMarkup).join('');
  const bestSellers = allProducts.filter(product => product.is_best_seller && Number(product.stock) > 0).slice(0,4);
  const bestGrid = $('bestSellerGrid');
  const section = $('best-sellers');
  if (bestGrid && section) {
    section.hidden = !bestSellers.length;
    bestGrid.innerHTML = bestSellers.map(productCardMarkup).join('');
  }
}

function renderCart() {
  const list = $('cartItems');
  const countElement = $('cartCount');
  const subtotalElement = $('cartSubtotal');
  const checkoutButton = $('checkoutButton');

  const count = cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  if (countElement) countElement.textContent = String(count);
  const mobileBagCount = $('mobileBagCount');
  if (mobileBagCount) mobileBagCount.textContent = String(count);

  // The cart summary lives on cart.html; other pages only need the bag count.
  if (!list || !subtotalElement || !checkoutButton) return;

  const subtotal = cart.reduce(
    (sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0),
    0
  );
  const method = getFulfillmentMethod();
  const selectedProvince = method === 'pickup' ? 'ON' : '';
  const taxRate = getTaxRate(selectedProvince);
  const shipping = method === 'shipping' && cart.length && subtotal < FREE_SHIPPING_MIN_CAD ? 12 : 0;

  subtotalElement.textContent = money(subtotal);

  let welcomeCode = '';
  try { welcomeCode = localStorage.getItem('myraWelcomeCoupon') || ''; } catch {}
  const welcomeDiscount = welcomeCode && cart.length
    ? Math.round(subtotal * 100 * 0.10) / 100
    : 0;
  const discountRow = $('cartWelcomeDiscountRow');
  const discountValue = $('cartWelcomeDiscount');
  if (discountRow) discountRow.hidden = welcomeDiscount <= 0;
  if (discountValue) discountValue.textContent = '−' + money(welcomeDiscount);

  const shippingLabel = $('cartShippingLabel');
  if (shippingLabel) shippingLabel.textContent = method === 'pickup' ? 'Pickup' : (shipping === 0 && cart.length ? 'Free shipping' : 'Shipping');
  const shippingProgress = $('shippingProgress');
  if (shippingProgress) shippingProgress.textContent = method === 'pickup' || !cart.length ? '' : (subtotal >= FREE_SHIPPING_MIN_CAD ? 'You’ve unlocked complimentary shipping!' : 'Add ' + money(FREE_SHIPPING_MIN_CAD - subtotal) + ' to enjoy complimentary shipping.');

  const shippingValue = $('cartShipping');
  if (shippingValue) shippingValue.textContent = method === 'pickup' ? '$0.00 CAD' : money(shipping);

  const taxRow = $('cartTaxRow');
  const taxLabel = $('cartTaxLabel');
  const taxValue = $('cartTax');
  const taxNote = $('cartTaxNote');
  const taxBaseCents = Math.max(0, Math.round((subtotal + shipping - welcomeDiscount) * 100));
  const taxAmountCents = Math.round(taxBaseCents * taxRate / 100);
  if (taxRow) taxRow.hidden = !cart.length;
  if (taxLabel) taxLabel.textContent = taxRate ? taxName(taxRate) + ' (' + taxRate + '%)' : 'Taxes';
  if (taxValue) taxValue.textContent = taxRate ? money(taxAmountCents / 100) : 'Calculated next step';
  if (taxNote) {
    taxNote.textContent = method === 'pickup'
      ? 'Brampton pickup · Ontario HST 13% added to your order.'
      : 'Enter your delivery address on the next page to calculate applicable GST/HST before payment.';
  }

  const grandTotalLabel = $('cartGrandTotalLabel');
  if (grandTotalLabel) grandTotalLabel.textContent = taxRate ? 'Total including HST' : 'Total before tax';
  const grandTotal = $('cartGrandTotal');
  if (grandTotal) grandTotal.textContent = taxRate
    ? money((subtotal + shipping - welcomeDiscount) + taxAmountCents / 100)
    : money(subtotal + shipping - welcomeDiscount);

  document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
    input.checked = input.value === method;
  });

  checkoutButton.disabled = cart.length === 0;
  checkoutButton.textContent = method === 'shipping' ? 'Continue to shipping address' : 'Continue to secure checkout';
  const fulfillmentHelp = $('fulfillmentHelp');
  if (fulfillmentHelp) {
    fulfillmentHelp.textContent = method === 'shipping'
      ? 'Next: enter your delivery address, review applicable taxes, and continue to secure payment.'
      : 'Free Brampton pickup selected near Kennedy Road & Bovaird Drive. Continue directly to secure Square payment; full collection instructions will be provided after order confirmation.';
  }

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
    .select('id,name,description,price,category,sizes,out_of_stock_sizes,colours,variant_stock,stock,image_url,gallery_images,related_product_ids,is_active,created_at,material,fit,measurements,model_size,care_instructions,is_best_seller')
    .eq('is_active', true)
    .order('created_at', { ascending: false });

  if (error) {
    status.textContent = 'The collection is temporarily unavailable. Please try again shortly.';
    grid.innerHTML = '';
    console.error('Could not load products:', error.message);
    return;
  }

  allProducts = data || [];
  status.textContent = allProducts.length
    ? allProducts.length + ' pieces in the collection' + (currentSearch ? ' · Search: “' + currentSearch + '”' : '')
    : 'We are preparing the first pieces for our online collection.';
  renderProducts();
  renderWishlist();
  renderStorefrontSections();
}

function openDrawer(focusSearch = false) {
  if (!drawer || !drawerBackdrop) return;
  previousFocus = document.activeElement;
  if (menuSearch) menuSearch.value = currentSearch;
  drawerBackdrop.hidden = false;
  requestAnimationFrame(() => drawerBackdrop.classList.add('visible'));
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  menuOpen?.setAttribute('aria-expanded', 'true');
  if (focusSearch) window.setTimeout(() => menuSearch?.focus(), 120);
  else menuClose?.focus();
}

function setDrawerClothingExpanded(expanded) {
  if (clothingToggle) clothingToggle.setAttribute('aria-expanded', String(expanded));
  if (clothingSubcategories) clothingSubcategories.hidden = !expanded;
  const indicator = clothingToggle?.querySelector('.drawer-category-chevron');
  if (indicator) indicator.textContent = expanded ? '−' : '＋';
}

function closeDrawer() {
  if (!drawer || !drawerBackdrop) return;
  setDrawerClothingExpanded(false);
  drawer.classList.remove('open');
  drawerBackdrop.classList.remove('visible');
  drawer.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  menuOpen?.setAttribute('aria-expanded', 'false');
  window.setTimeout(() => { drawerBackdrop.hidden = true; }, 320);
  if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
}

document.addEventListener('click', event => {
  const quick = event.target.closest('[data-quick-add]');
  if (quick) { event.preventDefault(); event.stopPropagation(); openQuickAdd(quick.dataset.quickAdd); return; }
  const heart = event.target.closest('[data-wishlist-id]');
  if (!heart) return;
  event.preventDefault();
  event.stopPropagation();
  toggleWishlist(heart.dataset.wishlistId);
});

window.addEventListener('storage', event => {
  if (event.key === WISHLIST_KEY) {
    renderWishlist();
    renderProducts();
  }
});

const collectionClothingMenu = $('collectionClothingMenu');

// Collapse either Clothing menu on any tap outside that menu.
function closeExpandedMenusOutside(event) {
  const target = event.target;
  if (!target) return;

  if (collectionClothingMenu?.open && !collectionClothingMenu.contains(target)) {
    collectionClothingMenu.open = false;
  }

  if (
    clothingSubcategories &&
    !clothingSubcategories.hidden &&
    !clothingToggle?.contains(target) &&
    !clothingSubcategories.contains(target)
  ) {
    setDrawerClothingExpanded(false);
  }

  if (drawer?.classList.contains('open') && !drawer.contains(target)) {
    closeDrawer();
  }
}

document.addEventListener('pointerdown', closeExpandedMenusOutside, true);
// Fallback for keyboard-generated clicks and browsers without Pointer Events.
document.addEventListener('click', closeExpandedMenusOutside, true);

function syncCollectionFilterState() {
  const clothingSelected = ['clothing', 'co-ord', 'cardigan', 'three-piece-suit'].includes(selectedCategory);
  document.querySelectorAll('[data-category-filter]').forEach(button => {
    button.classList.toggle('active', button.dataset.categoryFilter === selectedCategory || (selectedCategory === 'new' && button.dataset.categoryFilter === 'all'));
  });
  collectionClothingMenu?.querySelector('summary')?.classList.toggle('active', clothingSelected);
  if (['co-ord', 'cardigan', 'three-piece-suit'].includes(selectedCategory)) {
    if (collectionClothingMenu) collectionClothingMenu.open = true;
  } else if (!clothingSelected) {
    if (collectionClothingMenu) collectionClothingMenu.open = false;
  }
}

function chooseCategory(category) {
  selectedCategory = category || 'all';
  syncCollectionFilterState();
  renderProducts();
  closeDrawer();
  document.getElementById('new')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

menuOpen?.addEventListener('click', () => openDrawer(false));
document.querySelector('[data-mobile-open-menu]')?.addEventListener('click', () => openDrawer(false));
document.querySelector('[data-mobile-saved-link]')?.addEventListener('click', event => {
  if (!readWishlist().length) {
    event.preventDefault();
    if (status) status.textContent = 'Save a piece with the heart icon and it will appear here.';
    document.getElementById('new')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
});
menuClose?.addEventListener('click', closeDrawer);
drawerBackdrop?.addEventListener('click', closeDrawer);
searchOpen?.addEventListener('click', () => openDrawer(true));
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && drawer?.classList.contains('open')) closeDrawer();
  if (event.key === 'Tab' && drawer?.classList.contains('open')) {
    const focusable = [...drawer.querySelectorAll('button:not([disabled]),a[href],input,select')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  }
});

const clothingToggle = $('drawerClothingToggle');
const clothingSubcategories = $('drawerClothingSubcategories');
clothingToggle?.addEventListener('click', () => {
  const expanded = clothingToggle.getAttribute('aria-expanded') === 'true';
  setDrawerClothingExpanded(!expanded);
});

drawer?.querySelectorAll('[data-drawer-category]').forEach(button => {
  button.addEventListener('click', () => {
    currentSearch = '';
    if (menuSearch) menuSearch.value = '';
    chooseCategory(button.dataset.drawerCategory);
  });
});
drawer?.querySelectorAll('[data-drawer-link]').forEach(link => {
  link.addEventListener('click', closeDrawer);
});

menuSearch?.addEventListener('input', () => {
  currentSearch = menuSearch.value.trim().toLowerCase();
  selectedCategory = 'all';
  syncCollectionFilterState();
  renderProducts();
  if (status) status.textContent = currentSearch
    ? 'Search results for “' + menuSearch.value.trim() + '”'
    : allProducts.length + ' pieces in the collection';
});
document.getElementById('clearSearch')?.addEventListener('click', () => {
  if (menuSearch) {
    menuSearch.value = '';
    currentSearch = '';
    renderProducts();
    menuSearch.focus();
  }
});
document.getElementById('applySearch')?.addEventListener('click', () => {
  closeDrawer();
  document.getElementById('new')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});
document.getElementById('sortProducts')?.addEventListener('change', event => {
  currentSort = event.target.value || 'newest';
  renderProducts();
});
document.querySelectorAll('[data-category-jump]').forEach(link => {
  link.addEventListener('click', () => {
    currentSearch = '';
    if (menuSearch) menuSearch.value = '';
    chooseCategory(link.dataset.categoryJump);
  });
});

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

['shippingAddressLine1','shippingAddressLine2','shippingCity','shippingProvince','shippingPostalCode'].forEach(id => {
  const field = $(id);
  if (!field) return;
  field.addEventListener('input', () => {
    if (id === 'shippingPostalCode') field.value = field.value.toUpperCase();
    renderCart();
  });
  field.addEventListener('change', renderCart);
});


async function startDirectCartCheckout() {
  if (!cart.length) return;
  const method = getFulfillmentMethod();
  if (method === 'shipping') {
    window.location.assign('shipping-address.html');
    return;
  }

  let contact = null;
  try { contact = JSON.parse(sessionStorage.getItem('myraCheckoutContact') || 'null'); } catch {}
  const contactName = String(contact?.customerName || '').trim();
  const contactEmail = String(contact?.customerEmail || '').trim().toLowerCase();
  const contactPhone = String(contact?.customerPhone || '').trim();
  const phoneDigits = contactPhone.replace(/\D/g, '');
  if (contactName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contactEmail) ||
      phoneDigits.length < 9 || phoneDigits.length > 16) {
    window.location.assign('checkout-options.html?resume=1');
    return;
  }

  const button = $('checkoutButton');
  const message = $('checkoutMessage');
  if (!button) return;
  button.disabled = true;
  button.textContent = 'Preparing secure checkout…';
  if (message) message.textContent = 'Checking stock and creating your Square checkout page.';

  try {
    let welcomeCode = '';
    try { welcomeCode = localStorage.getItem('myraWelcomeCoupon') || ''; } catch {}
    try { sessionStorage.removeItem('myraPendingSquareOrderId'); } catch {}
    const { data, error } = await supabase.functions.invoke('square-checkout', {
      body: {
        items: cart.map(item => ({ id:item.id, quantity:item.quantity, size:item.size, colour:item.colour })),
        fulfillmentMethod: 'pickup',
        customerName: contactName,
        customerEmail: contactEmail,
        customerPhone: contactPhone,
        shippingAddress: null,
        welcomeCode
      }
    });
    if (error || !data?.checkoutUrl) {
      let detail = data?.error || error?.message || 'We could not start checkout.';
      if (error?.context && typeof error.context.json === 'function') {
        try { const body = await error.context.json(); detail = body?.error || detail; } catch {}
      }
      throw new Error(detail);
    }
    try {
      if (data.orderId) sessionStorage.setItem('myraPendingSquareOrderId', String(data.orderId));
    } catch (storageError) {
      console.warn('Could not save the Square order reference in this browser session:', storageError);
    }
    if (message) message.textContent = 'Opening Square’s secure checkout…';
    window.location.assign(data.checkoutUrl);
  } catch (error) {
    if (message) message.textContent = error.message || 'Checkout is not available yet. Please try again later.';
    button.disabled = false;
    button.textContent = 'Continue to secure checkout';
  }
}

if ($('checkoutButton')) {
  $('checkoutButton').addEventListener('click', () => {
    if (!cart.length) return;
    window.location.assign('checkout-options.html');
  });
}

const cartUrlParams = new URLSearchParams(window.location.search);
if (cartUrlParams.get('checkout') === 'resume' && $('checkoutButton')) {
  window.setTimeout(() => {
    window.history.replaceState(null, '', 'cart.html');
    void startDirectCartCheckout();
  }, 250);
}

document.querySelectorAll('[data-category-filter]').forEach(button => {
  button.addEventListener('click', () => {
    currentSearch = '';
    if (menuSearch) menuSearch.value = '';
    selectedCategory = button.dataset.categoryFilter || 'all';
    if (collectionClothingMenu?.contains(button)) {
      collectionClothingMenu.open = false;
    }
    syncCollectionFilterState();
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

if (menuSearch) menuSearch.value = currentSearch;
const sortControl = document.getElementById('sortProducts');
if (sortControl) sortControl.value = currentSort;
syncCollectionFilterState();
window.addEventListener('myraWelcomeUpdated', renderCart);
window.addEventListener('myraWishlistUpdated', renderWishlist);
window.addEventListener('storage', event => {
  if (event.key === CART_KEY || event.key === null) {
    cart = readCart();
    renderCart();
  }
});
renderCart();
renderWishlist();
loadProducts();
