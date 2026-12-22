import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
const CART_KEY = 'myraCoCart';
const FULFILMENT_KEY = 'myraCoFulfillmentMethod';
let product = null;
let selectedSize = '';
let selectedColour = '';
let quantity = 1;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function safeImageUrl(value) {
  try { const url = new URL(value); return ['https:','http:'].includes(url.protocol) ? url.href : ''; }
  catch { return ''; }
}
function options(value) {
  return String(value || '').split(',').map(x => x.trim()).filter(Boolean);
}
function money(value) { return '$' + Number(value || 0).toFixed(2) + ' CAD'; }
function currentFulfilment() {
  return localStorage.getItem(FULFILMENT_KEY) === 'pickup' ? 'pickup' : 'shipping';
}
function setFulfilment(value) {
  const method = value === 'pickup' ? 'pickup' : 'shipping';
  try {
    localStorage.setItem(FULFILMENT_KEY, method);
  } catch (error) {
    console.warn('Could not save delivery preference:', error);
  }
  document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
    input.checked = input.value === method;
  });
}
function getCart() {
  try {
    const value = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(value) ? value : [];
  } catch { return []; }
}
function setQuantity(next) {
  quantity = Math.max(1, Math.min(Number(product?.stock || 1), next));
  $('quantityValue').textContent = String(quantity);
}
function renderOptionButtons(container, values, type) {
  container.innerHTML = values.map((value, index) =>
    '<button type="button" class="' + (type === 'size' ? 'option-button' : 'colour-chip') +
    (index === 0 ? ' selected' : '') + '" data-option-type="' + type +
    '" data-option-value="' + escapeHtml(value) + '">' + escapeHtml(value) + '</button>'
  ).join('');
  container.querySelectorAll('[data-option-type]').forEach(button => {
    button.addEventListener('click', () => {
      const chosen = button.dataset.optionValue;
      if (type === 'size') {
        selectedSize = chosen;
        $('sizeChosen').textContent = chosen;
        container.querySelectorAll('button').forEach(b => b.classList.toggle('selected', b === button));
      } else {
        selectedColour = chosen;
        $('colourChosen').textContent = chosen;
        container.querySelectorAll('button').forEach(b => b.classList.toggle('selected', b === button));
      }
    });
  });
}
const productDrawer = $('productDrawer');
const productDrawerBackdrop = $('productDrawerBackdrop');
const productMenuOpen = $('productMenuOpen');
const productMenuClose = $('productMenuClose');
const productMenuSearch = $('productMenuSearch');
let productPreviousFocus = null;

function openProductDrawer(focusSearch = false) {
  if (!productDrawer || !productDrawerBackdrop) return;
  productPreviousFocus = document.activeElement;
  productDrawerBackdrop.hidden = false;
  requestAnimationFrame(() => productDrawerBackdrop.classList.add('visible'));
  productDrawer.classList.add('open');
  productDrawer.setAttribute('aria-hidden','false');
  document.body.style.overflow = 'hidden';
  productMenuOpen?.setAttribute('aria-expanded','true');
  if (focusSearch) window.setTimeout(() => productMenuSearch?.focus(), 120);
  else productMenuClose?.focus();
}
function closeProductDrawer() {
  if (!productDrawer || !productDrawerBackdrop) return;
  productDrawer.classList.remove('open');
  productDrawerBackdrop.classList.remove('visible');
  productDrawer.setAttribute('aria-hidden','true');
  document.body.style.overflow = '';
  productMenuOpen?.setAttribute('aria-expanded','false');
  window.setTimeout(() => { productDrawerBackdrop.hidden = true; },320);
  if (productPreviousFocus && typeof productPreviousFocus.focus === 'function') productPreviousFocus.focus();
}
productMenuOpen?.addEventListener('click', () => openProductDrawer(false));
productMenuClose?.addEventListener('click', closeProductDrawer);
productDrawerBackdrop?.addEventListener('click', closeProductDrawer);
$('productSearchOpen')?.addEventListener('click', () => openProductDrawer(true));
$('productClearSearch')?.addEventListener('click', () => {
  if (productMenuSearch) { productMenuSearch.value = ''; productMenuSearch.focus(); }
});
productDrawer?.querySelectorAll('a[href^="index.html"]').forEach(link => {
  link.addEventListener('click', closeProductDrawer);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && productDrawer?.classList.contains('open')) closeProductDrawer();
  if (event.key === 'Tab' && productDrawer?.classList.contains('open')) {
    const items=[...productDrawer.querySelectorAll('button:not([disabled]),a[href],input')];
    if (!items.length) return;
    const first=items[0], last=items[items.length-1];
    if (event.shiftKey && document.activeElement===first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement===last) { event.preventDefault(); first.focus(); }
  }
});

async function loadProduct() {
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id || !/^\d+$/.test(id)) {
    $('productPageMessage').textContent = 'This product link is not valid.';
    return;
  }
  const { data, error } = await supabase.from('products')
    .select('id,name,description,price,category,sizes,colours,stock,image_url,is_active')
    .eq('id', Number(id)).eq('is_active', true).maybeSingle();
  if (error || !data) {
    $('productPageMessage').textContent = 'This product is unavailable. Please return to the collection.';
    return;
  }
  product = data;
  $('productPageMessage').hidden = true;
  $('productLayout').hidden = false;
  $('breadcrumbName').textContent = product.name || 'Product';
  document.title = (product.name || 'Product') + ' · MYRA & CO.';
  $('productCategory').textContent = product.category || 'Collection';
  $('productName').textContent = product.name || 'Untitled product';
  $('productPrice').textContent = money(product.price);
  $('productDescription').textContent = product.description || '';
  const image = safeImageUrl(product.image_url);
  $('productGallery').innerHTML = image
    ? '<img class="main-photo" src="' + escapeHtml(image) + '" alt="' + escapeHtml(product.name) + '">'
    : '<div class="placeholder">MYRA &amp; CO.</div>';
  $('stockMessage').textContent = Number(product.stock) > 0
    ? Number(product.stock) + ' available'
    : 'Currently out of stock';
  const sizes = options(product.sizes);
  const colours = options(product.colours);
  if (sizes.length) {
    $('sizeBlock').hidden = false;
    selectedSize = '';
    renderOptionButtons($('sizeOptions'), sizes, 'size');
    $('sizeOptions').querySelectorAll('button').forEach(button => button.classList.remove('selected'));
    $('sizeChosen').textContent = 'Select a size';
  }
  if (colours.length) {
    $('colourBlock').hidden = false;
    selectedColour = '';
    renderOptionButtons($('colourOptions'), colours, 'colour');
    $('colourOptions').querySelectorAll('button').forEach(button => button.classList.remove('selected'));
    $('colourChosen').textContent = 'Select a colour';
  }
  $('bagCount').textContent = String(getCart().reduce((sum, item) => sum + Number(item.quantity || 0), 0));
  setFulfilment(currentFulfilment());
  setQuantity(1);
  $('addProductButton').disabled = Number(product.stock) < 1;
}
$('quantityMinus')?.addEventListener('click', () => setQuantity(quantity - 1));
$('quantityPlus')?.addEventListener('click', () => setQuantity(quantity + 1));
document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
  input.addEventListener('change', () => {
    setFulfilment(input.value);
    const feedback = $('addFeedback');
    if (feedback) feedback.textContent = input.value === 'pickup'
      ? 'Free pickup in Brampton selected.'
      : 'Canada-wide shipping selected · $12.00 CAD.';
  });
});
$('addProductButton')?.addEventListener('click', () => {
  if (!product) return;
  if (options(product.sizes).length && !selectedSize) {
    $('addFeedback').textContent = 'Please select a size.';
    $('sizeBlock').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  if (options(product.colours).length && !selectedColour) {
    $('addFeedback').textContent = 'Please select a colour.';
    $('colourBlock').scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const cart = getCart();
  const key = [product.id, selectedSize, selectedColour].join('|');
  const existing = cart.find(item => [item.id, item.size || '', item.colour || ''].join('|') === key);
  const inCartForProduct = cart.filter(item => Number(item.id) === Number(product.id))
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  if (inCartForProduct + quantity > Number(product.stock || 0)) {
    $('addFeedback').textContent = 'Only ' + Number(product.stock || 0) + ' available in stock.';
    return;
  }
  if (existing) existing.quantity += quantity;
  else cart.push({
    id: Number(product.id),
    name: product.name,
    price: Number(product.price),
    image_url: product.image_url,
    size: selectedSize,
    colour: selectedColour,
    quantity
  });
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  $('bagCount').textContent = String(cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0));
  $('addFeedback').textContent = 'Added to your bag ✓';
  $('addProductButton').textContent = 'ADDED TO BAG ✓';
  window.setTimeout(() => { $('addProductButton').textContent = 'ADD TO BAG'; }, 1600);
});
loadProduct();
