import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
const CART_KEY = 'myraCoCart';
const FULFILMENT_KEY = 'myraCoFulfillmentMethod';
let product = null;
let selectedSize = '';
let selectedColour = '';
let quantity = 1;
let productGalleryImages = [];
let productGalleryIndex = 0;
let activeProductImageUrl = '';
let lightboxPreviousFocus = null;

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

function setSeoMeta(attribute, key, value) {
  let element = document.head.querySelector('meta[' + attribute + '="' + key + '"]');
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attribute, key);
    document.head.appendChild(element);
  }
  element.setAttribute('content', String(value || ''));
}
function setProductSeoMetadata(item) {
  const name = String(item.name || 'Product').trim();
  const category = String(item.category || "Women's collection").trim();
  const detail = String(item.description || '').replace(/\s+/g, ' ').trim();
  const description = (detail || 'Discover ' + name + ' from MYRA & CO. Shop thoughtfully selected women’s clothing and accessories online across Canada.').slice(0, 300);
  const title = name + ' | ' + category + ' | MYRA & CO.';
  const canonical = 'https://myra-co.com/product.html?id=' + encodeURIComponent(item.id);
  const images = [...new Set([
    item.image_url,
    ...(Array.isArray(item.gallery_images) ? item.gallery_images : []),
    ...Object.values(item.colour_images || {})
  ].map(safeImageUrl).filter(Boolean))];
  const image = images[0] || 'https://myra-co.com/assets/myra-winter-hero.webp';

  document.title = title;
  setSeoMeta('name', 'description', description);
  setSeoMeta('name', 'robots', 'index,follow,max-image-preview:large');
  setSeoMeta('property', 'og:locale', 'en_CA');
  setSeoMeta('property', 'og:type', 'website');
  setSeoMeta('property', 'og:site_name', 'MYRA & CO.');
  setSeoMeta('property', 'og:title', title);
  setSeoMeta('property', 'og:description', description);
  setSeoMeta('property', 'og:url', canonical);
  setSeoMeta('property', 'og:image', image);
  setSeoMeta('property', 'og:image:alt', name + ' from MYRA & CO.');
  setSeoMeta('name', 'twitter:card', 'summary_large_image');
  setSeoMeta('name', 'twitter:title', title);
  setSeoMeta('name', 'twitter:description', description);
  setSeoMeta('name', 'twitter:image', image);

  let canonicalLink = document.head.querySelector('link[rel="canonical"]');
  if (!canonicalLink) {
    canonicalLink = document.createElement('link');
    canonicalLink.rel = 'canonical';
    document.head.appendChild(canonicalLink);
  }
  canonicalLink.href = canonical;

  const structuredData = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    description,
    image: images.length ? images : [image],
    category,
    brand: { '@type': 'Brand', name: 'MYRA & CO.' },
    color: String(item.colours || ''),
    offers: {
      '@type': 'Offer',
      url: canonical,
      priceCurrency: 'CAD',
      price: Number(item.price || 0).toFixed(2),
      availability: Number(item.stock || 0) > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
      itemCondition: 'https://schema.org/NewCondition'
    }
  };
  let script = document.getElementById('productStructuredData');
  if (!script) {
    script = document.createElement('script');
    script.id = 'productStructuredData';
    script.type = 'application/ld+json';
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(structuredData);
}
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

function isSizeMarkedOutOfStock(size) {
  const target = String(size || '').trim().toLocaleLowerCase();
  return Boolean(target && Array.isArray(product?.out_of_stock_sizes) &&
    product.out_of_stock_sizes.some(value => String(value || '').trim().toLocaleLowerCase() === target));
}

function getSelectedVariantStock() {
  if (!product || isSizeMarkedOutOfStock(selectedSize)) return 0;
  const map = product.variant_stock;
  if (!map || typeof map !== 'object' || Array.isArray(map) || !Object.keys(map).length) {
    return Number(product.stock || 0);
  }
  const key = String(selectedSize || '').trim().toLowerCase() + '|' + String(selectedColour || '').trim().toLowerCase();
  return Number(map[key] ?? 0);
}

function hasSelectedRequiredOptions() {
  return (!options(product?.sizes).length || Boolean(selectedSize)) &&
    (!options(product?.colours).length || Boolean(selectedColour));
}

function updateRestockFormVisibility() {
  const form = $('restockForm');
  if (!form || !product) return;
  const hasVariantStock = product.variant_stock && typeof product.variant_stock === 'object' &&
    !Array.isArray(product.variant_stock) && Object.keys(product.variant_stock).length > 0;
  const selectedColourUnavailable = Boolean(selectedColour && isColourMarkedOutOfStock(selectedColour));
  const selectedSizeUnavailable = Boolean(selectedSize && isSizeMarkedOutOfStock(selectedSize));
  const shouldShow = selectedSizeUnavailable || (hasVariantStock
    ? hasSelectedRequiredOptions() && getSelectedVariantStock() < 1
    : Number(product.stock || 0) < 1 || selectedColourUnavailable);
  form.hidden = !shouldShow;
  const sizeWrap = $('restockSizeWrap');
  if (sizeWrap) {
    sizeWrap.hidden = hasVariantStock || !options(product.sizes).length;
    if (!hasVariantStock && $('restockSize')) $('restockSize').value = selectedSize || '';
  }
  const variantMessage = $('restockVariantMessage');
  if (variantMessage) {
    const optionLabel = [selectedSize, selectedColour].filter(Boolean).join(' · ');
    variantMessage.hidden = !shouldShow || !optionLabel;
    variantMessage.textContent = optionLabel
      ? 'Notification for: ' + optionLabel
      : 'We’ll notify you when this piece is available again.';
  }
}

function updateSelectedVariantStockDisplay() {
  if (!product) return;
  const hasVariantStock = product.variant_stock && typeof product.variant_stock === 'object' &&
    !Array.isArray(product.variant_stock) && Object.keys(product.variant_stock).length > 0;
  // Keep exact inventory counts private; shoppers only see an out-of-stock notice.
  if (selectedSize && isSizeMarkedOutOfStock(selectedSize)) {
    $('stockMessage').textContent = 'This size is currently out of stock';
  } else if (hasVariantStock && hasSelectedRequiredOptions()) {
    $('stockMessage').textContent = getSelectedVariantStock() > 0
      ? ''
      : 'This size and colour is currently out of stock';
  } else if (!hasVariantStock && selectedColour && isColourMarkedOutOfStock(selectedColour)) {
    $('stockMessage').textContent = 'This colour is currently out of stock';
  } else if (!hasVariantStock) {
    $('stockMessage').textContent = Number(product.stock || 0) > 0
      ? ''
      : 'Currently out of stock';
  } else {
    $('stockMessage').textContent = '';
  }
  updateRestockFormVisibility();
}

function productIsInBag() {
  if (!product) return false;
  return getCart().some(item =>
    Number(item.id) === Number(product.id) &&
    String(item.size || '') === String(selectedSize || '') &&
    String(item.colour || '') === String(selectedColour || '')
  );
}

function updateProductCartButtons() {
  if (!product) return;
  const inBag = productIsInBag();
  const mainButton = $('addProductButton');
  const stickyButton = $('mobileAddProductButton');
  const selectedVariantUnavailable = hasSelectedRequiredOptions() && getSelectedVariantStock() < 1;
  const unavailable = Number(product.stock || 0) < 1 || !hasAvailableSizeOptions() || !hasAvailableColourOptions() || selectedVariantUnavailable;
  if (mainButton) {
    mainButton.textContent = inBag ? 'ADD ANOTHER' : 'ADD TO BAG';
    mainButton.disabled = unavailable;
  }
  if (stickyButton) {
    stickyButton.textContent = inBag ? 'ADD ANOTHER' : 'ADD TO BAG';
    stickyButton.disabled = unavailable;
    stickyButton.setAttribute('aria-label', inBag ? 'Add another of this selected option to your bag' : 'Add this selected option to your bag');
  }
}

function updateBagCount() {
  const cart = getCart();
  const count = cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  if ($('bagCount')) $('bagCount').textContent = String(count);
  updateProductCartButtons();
}
window.addEventListener('storage', event => {
  if (event.key === CART_KEY) updateBagCount();
});
window.addEventListener('myraCartUpdated', updateBagCount);

function setQuantity(next) {
  const max = product && hasSelectedRequiredOptions() ? getSelectedVariantStock() : Number(product?.stock || 1);
  quantity = Math.max(1, Math.min(Math.max(1, max), next));
  $('quantityValue').textContent = String(quantity);
}
function renderOptionButtons(container, values, type) {
  container.innerHTML = values.map((value, index) => {
    const unavailable = type === 'size' && isSizeMarkedOutOfStock(value);
    const disabled = unavailable ? ' aria-disabled="true"' : '';
    const note = unavailable ? '<span class="colour-stock-note">OUT OF STOCK</span>' : '';
    return '<button type="button" class="' + (type === 'size' ? 'option-button' : 'colour-chip') +
      (unavailable ? ' out-of-stock' : (!values.some(v => type === 'size' && isSizeMarkedOutOfStock(v)) && index === 0 ? ' selected' : '')) +
      '" data-option-type="' + type + '" data-option-value="' + escapeHtml(value) + '"' + disabled + '>' +
      escapeHtml(type === 'size' ? String(value).toUpperCase() : value) + note + '</button>';
  }).join('');
  container.querySelectorAll('[data-option-type]').forEach(button => {
    button.addEventListener('click', () => {
      const chosen = button.dataset.optionValue;
      if (type === 'size') {
        selectedSize = chosen;
        $('sizeChosen').textContent = String(chosen).toUpperCase();
        container.querySelectorAll('button').forEach(b => b.classList.toggle('selected', b === button));
      } else {
        selectedColour = chosen;
        $('colourChosen').textContent = chosen;
        container.querySelectorAll('button').forEach(b => b.classList.toggle('selected', b === button));
      }
      updateSelectedVariantStockDisplay();
      updateProductCartButtons();
      if (hasSelectedRequiredOptions()) setQuantity(Math.min(quantity, getSelectedVariantStock() || 1));
    });
  });
}

function isColourMarkedOutOfStock(colour) {
  const target = String(colour || '').trim().toLocaleLowerCase();
  return Boolean(target && Array.isArray(product?.out_of_stock_colours) &&
    product.out_of_stock_colours.some(value => String(value || '').trim().toLocaleLowerCase() === target));
}

function hasAvailableSizeOptions() {
  const sizes = options(product?.sizes);
  return !sizes.length || sizes.some(size => !isSizeMarkedOutOfStock(size));
}

function hasAvailableColourOptions() {
  const colours = options(product?.colours);
  return !colours.length || colours.some(colour => !isColourMarkedOutOfStock(colour));
}

function colourSwatch(value) {
  const key = String(value || '').trim().toLowerCase();
  const known = {
    black:'#171717', white:'#f7f5ef', ivory:'#f3edda', cream:'#f2ead8', beige:'#d8c4a5',
    brown:'#76513a', chocolate:'#4b3529', tan:'#b88a62', camel:'#b58a5a',
    grey:'#929292', gray:'#929292', charcoal:'#454545', navy:'#172b4d', blue:'#4b78b8',
    'light blue':'#a9c8e8', 'sky blue':'#9fc7eb', kyanite:'#a9c8e8', royal:'#3157a5',
    red:'#a82c32', burgundy:'#6b2638', maroon:'#702b3c', pink:'#e7b7c5',
    blush:'#e8c5c6', lavender:'#c7b8dc', purple:'#8061a8', green:'#4c7556',
    olive:'#777b42', sage:'#a5ad91', mint:'#b8d9c6', yellow:'#e8d36c',
    mustard:'#c6a13b', orange:'#d98445', rust:'#a65437', gold:'#c4a04b',
    silver:'#c4c7cb'
  };
  if (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(key)) return key;
  if (known[key]) return known[key];
  const match = Object.keys(known).find(name => key.includes(name));
  return match ? known[match] : '#d8d1c9';
}
function renderColourOptions(container, values) {
  const colourImages = product?.colour_images && typeof product.colour_images === 'object'
    ? product.colour_images
    : {};
  container.innerHTML = values.map(value => {
    const image = safeImageUrl(colourImages[value]);
    const unavailable = isColourMarkedOutOfStock(value);
    const disabledAttrs = unavailable ? ' disabled aria-disabled="true"' : '';
    const statusLabel = unavailable ? '<span class="colour-stock-note">OUT OF STOCK</span>' : '';
    const swatchStyle = image
      ? 'background-image:url(&quot;' + escapeHtml(image) + '&quot;);background-size:cover;background-position:center'
      : 'background-color:' + colourSwatch(value);
    return '<button type="button" class="colour-photo-option' + (unavailable ? ' out-of-stock' : '') +
      '" data-colour-value="' + escapeHtml(value) + '" aria-label="Choose ' + escapeHtml(value) +
      (unavailable ? ' — out of stock' : '') + '" aria-pressed="false" title="' + escapeHtml(value) + '"' + disabledAttrs + '>' +
      '<span class="colour-swatch-dot" aria-hidden="true" style="' + swatchStyle + '"></span>' +
      '<span class="colour-photo-label">' + escapeHtml(value) + statusLabel + '</span></button>';
  }).join('');

  container.querySelectorAll('[data-colour-value]').forEach(button => {
    button.addEventListener('click', () => {
      selectedColour = button.dataset.colourValue || '';
      $('colourChosen').textContent = selectedColour || 'Select a colour';
      updateColourOptionsSelection();

      const image = safeImageUrl(colourImages[selectedColour]);
      const galleryIndex = productGalleryImages.findIndex(photo =>
        photo.colour && photo.colour.toLocaleLowerCase() === selectedColour.toLocaleLowerCase()
      );
      if (galleryIndex >= 0) {
        updateProductGalleryImage(galleryIndex);
      } else if (image) {
        showProductImage(image, (product?.name || 'Product') + ' — ' + selectedColour, -1);
      }
      updateSelectedVariantStockDisplay();
      updateProductCartButtons();
      if (hasSelectedRequiredOptions()) setQuantity(Math.min(quantity, getSelectedVariantStock() || 1));
    });
  });
}

function updateColourOptionsSelection() {
  $('colourOptions')?.querySelectorAll('[data-colour-value]').forEach(button => {
    const chosen = button.dataset.colourValue === selectedColour;
    button.classList.toggle('selected', chosen);
    button.setAttribute('aria-pressed', String(chosen));
  });
}

const mobileColourLayout = window.matchMedia('(max-width: 760px)');

function positionColourSelectorForViewport() {
  const block = $('colourBlock');
  const details = document.querySelector('#productLayout .details');
  const price = $('productPrice');
  if (!block || !details || !price) return;
  // Keep the colour selector in the details flow, directly after the price and rating.
  const rating = $('productRatingSummary');
  if (rating && rating.parentElement === details) rating.insertAdjacentElement('afterend', block);
  else price.insertAdjacentElement('afterend', block);
  block.classList.remove('gallery-colour-selector');
}

mobileColourLayout.addEventListener?.('change', positionColourSelectorForViewport);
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
const productClothingToggle = $('productClothingToggle');
const productClothingSubcategories = $('productClothingSubcategories');
productClothingToggle?.addEventListener('click', () => {
  const expanded = productClothingToggle.getAttribute('aria-expanded') === 'true';
  productClothingToggle.setAttribute('aria-expanded', String(!expanded));
  if (productClothingSubcategories) productClothingSubcategories.hidden = expanded;
  const indicator = productClothingToggle.querySelector('.drawer-category-chevron');
  if (indicator) indicator.textContent = expanded ? '＋' : '−';
});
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

 
function showProductImage(imageUrl, altText, activeThumbnailIndex = -1) {
  if (!imageUrl) return;
  productGalleryIndex = activeThumbnailIndex;
  activeProductImageUrl = imageUrl;
  const mainImage = $('activeProductImage');
  const lightboxImage = $('lightboxImage');
  if (mainImage) {
    mainImage.src = imageUrl;
    mainImage.alt = altText || (product?.name || 'Product');
  }
  if (lightboxImage) {
    lightboxImage.src = imageUrl;
    lightboxImage.alt = altText || (product?.name || 'Product');
    lightboxImage.classList.remove('zoomed');
  }
  $('productGallery')?.querySelectorAll('[data-gallery-index]').forEach(button => {
    button.classList.toggle('active', Number(button.dataset.galleryIndex) === productGalleryIndex);
  });
  const zoom = $('lightboxZoom');
  if (zoom) zoom.textContent = 'ZOOM IN ＋';
}

function updateProductGalleryImage(index) {
  if (!productGalleryImages.length) return;
  productGalleryIndex = (index + productGalleryImages.length) % productGalleryImages.length;
  const photo = productGalleryImages[productGalleryIndex];
  if (!photo?.url) return;

  if (photo.colour) {
    selectedColour = photo.colour;
    if ($('colourChosen')) $('colourChosen').textContent = selectedColour;
    updateColourOptionsSelection();
  }

  showProductImage(
    photo.url,
    (product?.name || 'Product') + (photo.colour ? ' — ' + photo.colour : ' — photo ' + (productGalleryIndex + 1)),
    productGalleryIndex
  );
  updateSelectedVariantStockDisplay();
  updateProductCartButtons();

  const counter = $('lightboxCounter');
  if (counter) counter.textContent = String(productGalleryIndex + 1).padStart(2, '0') + ' / ' + String(productGalleryImages.length).padStart(2, '0');
  const previous = $('lightboxPrev');
  const next = $('lightboxNext');
  if (previous) previous.hidden = productGalleryImages.length < 2;
  if (next) next.hidden = productGalleryImages.length < 2;
}

function stepProductGallery(direction) {
  if (!productGalleryImages.length) return;
  const nextIndex = productGalleryIndex < 0
    ? (direction > 0 ? 0 : productGalleryImages.length - 1)
    : productGalleryIndex + direction;
  updateProductGalleryImage(nextIndex);
}

function openProductLightbox() {
  const viewer = $('productLightbox');
  if (!viewer || !(activeProductImageUrl || product?.image_url || productGalleryImages.length)) return;
  lightboxPreviousFocus = document.activeElement;
  const lightboxImage = $('lightboxImage');
  const imageUrl = activeProductImageUrl || productGalleryImages[productGalleryIndex]?.url || safeImageUrl(product?.image_url);
  if (lightboxImage && imageUrl) {
    lightboxImage.src = imageUrl;
    lightboxImage.alt = (product?.name || 'Product') + (selectedColour ? ' — ' + selectedColour : (productGalleryIndex >= 0 ? ' — photo ' + (productGalleryIndex + 1) : ' — main photo'));
    lightboxImage.classList.remove('zoomed');
  }
  viewer.hidden = false;
  document.body.style.overflow = 'hidden';
  $('lightboxClose')?.focus();
}

function closeProductLightbox() {
  const viewer = $('productLightbox');
  if (!viewer || viewer.hidden) return;
  viewer.hidden = true;
  document.body.style.overflow = '';
  if (lightboxPreviousFocus && typeof lightboxPreviousFocus.focus === 'function') lightboxPreviousFocus.focus();
}

function toggleProductImageZoom() {
  const image = $('lightboxImage');
  const button = $('lightboxZoom');
  if (!image || !button) return;
  const zoomed = image.classList.toggle('zoomed');
  button.textContent = zoomed ? 'RESET ZOOM' : 'ZOOM IN ＋';
}

$('lightboxClose')?.addEventListener('click', closeProductLightbox);
$('lightboxPrev')?.addEventListener('click', () => stepProductGallery(-1));
$('lightboxNext')?.addEventListener('click', () => stepProductGallery(1));
$('lightboxZoom')?.addEventListener('click', toggleProductImageZoom);
$('lightboxImage')?.addEventListener('click', toggleProductImageZoom);
$('productLightbox')?.addEventListener('click', event => {
  if (event.target === $('productLightbox')) closeProductLightbox();
});
document.addEventListener('keydown', event => {
  const viewer = $('productLightbox');
  if (!viewer || viewer.hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeProductLightbox();
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault();
    stepProductGallery(-1);
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    stepProductGallery(1);
  }
});

async function loadProduct() {
  const id = new URLSearchParams(window.location.search).get('id');
  if (!id || !/^\d+$/.test(id)) {
    $('productPageMessage').textContent = 'This product link is not valid.';
    return;
  }
  const { data, error } = await supabase.from('products')
    .select('id,name,description,price,category,sizes,out_of_stock_sizes,colours,colour_images,out_of_stock_colours,variant_stock,stock,image_url,gallery_images,related_product_ids,is_active,material,fit,measurements,model_size,care_instructions,is_best_seller')
    .eq('id', Number(id)).eq('is_active', true).maybeSingle();
  if (error || !data) {
    $('productPageMessage').textContent = 'This product is unavailable. Please return to the collection.';
    return;
  }
  product = data;
  $('productPageMessage').hidden = true;
  $('productLayout').hidden = false;
  $('breadcrumbName').textContent = product.name || 'Product';
  setProductSeoMetadata(product);
  $('productCategory').textContent = product.category || 'Collection';
  $('productName').textContent = product.name || 'Untitled product';
  $('productPrice').textContent = money(product.price);
  const mobilePrice = $('mobileProductPrice');
  if (mobilePrice) mobilePrice.textContent = money(product.price);
  $('productDescription').textContent = product.description || 'Details about this piece from MYRA & CO.';
  const fitItems = [
    ['Fit', product.fit], ['Measurements', product.measurements],
    ['Model is wearing', product.model_size]
  ].filter(([,value]) => String(value || '').trim());
  const fabricItems = [
    ['Material', product.material], ['Care', product.care_instructions]
  ].filter(([,value]) => String(value || '').trim());
  const renderInfoItems = items => items.map(([label,value]) =>
    '<div class="product-attribute"><strong>' + escapeHtml(label) + '</strong><span>' + escapeHtml(value) + '</span></div>'
  ).join('');
  $('productFitContent').innerHTML = renderInfoItems(fitItems);
  $('productFitAccordion').hidden = !fitItems.length;
  $('productFabricContent').innerHTML = renderInfoItems(fabricItems);
  $('productFabricAccordion').hidden = !fabricItems.length;
  $('productDetailsAccordion').open = false;
  $('productFitAccordion').open = false;
  $('productFabricAccordion').open = false;
  const mainPhotoUrl = safeImageUrl(product.image_url);
  const colourImageEntries = options(product.colours).map(colour => ({
    url: safeImageUrl(product.colour_images && typeof product.colour_images === 'object'
      ? product.colour_images[colour]
      : ''),
    colour
  })).filter(photo => photo.url && photo.url !== mainPhotoUrl);
  const extraImageEntries = (Array.isArray(product.gallery_images) ? product.gallery_images : [])
    .map(url => ({ url: safeImageUrl(url), colour: '' }))
    .filter(photo => photo.url && photo.url !== mainPhotoUrl &&
      !colourImageEntries.some(colourPhoto => colourPhoto.url === photo.url));
  // Keep the main product photo in the large viewer only. Show up to three other photos below it.
  // Colour photos take priority so each thumbnail stays linked to its matching colour option.
  productGalleryImages = [...colourImageEntries, ...extraImageEntries].slice(0, 3);
  productGalleryIndex = -1;
  const mainImage = mainPhotoUrl || productGalleryImages[0]?.url || '';
  activeProductImageUrl = mainImage;
  $('productGallery').innerHTML = mainImage
    ? '<div class="gallery-main-wrap"><button id="productImageZoom" class="gallery-image-trigger" type="button" aria-label="Open enlarged product photo"><img id="activeProductImage" class="main-photo" src="' + escapeHtml(mainImage) + '" alt="' + escapeHtml(product.name) + '" decoding="async" fetchpriority="high"><span class="zoom-hint">VIEW LARGER <span aria-hidden="true">⤢</span></span></button></div>' +
      (productGalleryImages.length ? '<div class="gallery-thumbnails">' + productGalleryImages.map((photo,index) =>
        '<button type="button" class="gallery-thumb" data-gallery-index="' + index + '" aria-label="' +
        (photo.colour ? 'Select ' + escapeHtml(photo.colour) + ' colour and view photo' : 'View additional product photo ' + (index + 1)) +
        '"><img src="' + escapeHtml(photo.url) + '" alt="' + escapeHtml(photo.colour || product.name || '') + '" loading="lazy" decoding="async"></button>'
      ).join('') + '</div>' : '')
    : '<div class="placeholder">MYRA &amp; CO.</div>'

  $('productImageZoom')?.addEventListener('click', openProductLightbox);
  $('productGallery').querySelectorAll('[data-gallery-index]').forEach(button => {
    button.addEventListener('click', () => updateProductGalleryImage(Number(button.dataset.galleryIndex)));
  });

  loadProductReviews(product.id);
  loadRelatedProducts(product);
  loadCustomersAlsoBought(product);
  $('stockMessage').textContent = Number(product.stock) > 0
    ? ''
    : 'Currently out of stock';
  const restockForm = $('restockForm');
  if (restockForm) {
    restockForm.hidden = true;
    const restockSizes = options(product.sizes);
    const restockWrap = $('restockSizeWrap');
    if (restockWrap) {
      restockWrap.hidden = !restockSizes.length;
      $('restockSize').innerHTML = '<option value="">Any size</option>' + restockSizes.map(value => '<option value="' + escapeHtml(value) + '">' + escapeHtml(value) + '</option>').join('');
    }
  }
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
    renderColourOptions($('colourOptions'), colours);
    selectedColour = '';
    $('colourChosen').textContent = 'Select a colour';
    updateColourOptionsSelection();
    positionColourSelectorForViewport();
  }
  updateBagCount();
  setFulfilment(currentFulfilment());
  setQuantity(1);
  const noSellableSizes = !hasAvailableSizeOptions();
  const noSellableColours = !hasAvailableColourOptions();
  $('addProductButton').disabled = Number(product.stock) < 1 || noSellableSizes || noSellableColours;
  if (noSellableSizes) $('stockMessage').textContent = 'All sizes are currently out of stock.';
  else if (noSellableColours) $('stockMessage').textContent = 'All colours are currently out of stock.';
  const mobileBar = $('mobileProductBar');
  const mobileAdd = $('mobileAddProductButton');
  if (mobileBar) mobileBar.hidden = false;
  if (mobileAdd) mobileAdd.disabled = Number(product.stock) < 1 || noSellableSizes || noSellableColours;
  updateProductWishlistButton();
  updateSelectedVariantStockDisplay();
}
const WISHLIST_KEY = 'myraCoWishlist';

function getWishlist() {
  try {
    const ids = JSON.parse(localStorage.getItem(WISHLIST_KEY) || '[]');
    return Array.isArray(ids) ? ids.map(Number).filter(Number.isSafeInteger) : [];
  } catch { return []; }
}
function updateProductWishlistButton() {
  const button = $('productWishlist');
  if (!button || !product) return;
  const saved = getWishlist().includes(Number(product.id));
  button.classList.toggle('saved', saved);
  button.setAttribute('aria-pressed', String(saved));
  button.textContent = saved ? '♥' : '♡';
  button.setAttribute('aria-label', saved ? 'Remove from favourites' : 'Save to favourites');
}

function getProductShareUrl() {
  if (!product) return window.location.href;
  const url = new URL('/product.html', window.location.origin);
  url.searchParams.set('id', String(product.id));
  return url.toString();
}

function getProductShareText() {
  const name = String(product?.name || 'this piece').trim();
  const price = money(product?.price);
  return 'Have a look at ' + name + ' (' + price + ') from MYRA & CO.';
}

function setProductShareFeedback(text) {
  const output = $('productShareFeedback');
  if (output) output.textContent = text;
}

function openProductShareWindow(url) {
  const opened = window.open(url, '_blank');
  if (opened) opened.opener = null;
  else setProductShareFeedback('Your browser blocked the share window. Copy the product link instead.');
}

async function copyProductShareLink() {
  const link = getProductShareUrl();
  try {
    if (navigator.clipboard?.writeText && window.isSecureContext) {
      await navigator.clipboard.writeText(link);
    } else {
      throw new Error('Clipboard unavailable');
    }
    setProductShareFeedback('Product link copied. Ready to share!');
  } catch {
    const field = document.createElement('textarea');
    field.value = link;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch {}
    field.remove();
    setProductShareFeedback(copied ? 'Product link copied. Ready to share!' : 'Please copy this product URL from your browser address bar.');
  }
}

function closeProductShareMenu() {
  const menu = $('productShareMenu');
  const toggle = $('productShareToggle');
  if (!menu || !toggle) return;
  menu.hidden = true;
  toggle.setAttribute('aria-expanded', 'false');
}

$('productShareToggle')?.addEventListener('click', event => {
  event.stopPropagation();
  const menu = $('productShareMenu');
  const toggle = $('productShareToggle');
  if (!menu || !toggle) return;
  menu.hidden = !menu.hidden;
  toggle.setAttribute('aria-expanded', String(!menu.hidden));
});

document.addEventListener('click', event => {
  if (!event.target.closest('.product-title-actions')) closeProductShareMenu();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') closeProductShareMenu();
});

$('productShareMenu')?.addEventListener('click', async event => {
  if (!product) return;
  const whatsapp = event.target.closest('[data-share-whatsapp]');
  const facebook = event.target.closest('[data-share-facebook]');
  const email = event.target.closest('[data-share-email]');
  const copy = event.target.closest('[data-share-copy]');
  const native = event.target.closest('[data-share-native]');
  const link = getProductShareUrl();
  const text = getProductShareText();

  if (whatsapp) {
    closeProductShareMenu();
    openProductShareWindow('https://wa.me/?text=' + encodeURIComponent(text + ' ' + link));
  } else if (facebook) {
    closeProductShareMenu();
    openProductShareWindow('https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(link));
  } else if (email) {
    closeProductShareMenu();
    const subject = 'Look at ' + String(product.name || 'this piece') + ' from MYRA & CO.';
    window.location.href = 'mailto:?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(text + '\n\n' + link);
  } else if (copy) {
    await copyProductShareLink();
    closeProductShareMenu();
  } else if (native && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: String(product.name || 'MYRA & CO.'), text, url: link });
      closeProductShareMenu();
      setProductShareFeedback('Thanks for sharing MYRA & CO.!');
    } catch (error) {
      if (error?.name !== 'AbortError') setProductShareFeedback('Sharing was unavailable. You can copy the product link instead.');
    }
  }
});

function initializeProductShare() {
  const button = document.querySelector('[data-share-native]');
  if (button && typeof navigator.share === 'function') button.hidden = false;
}
initializeProductShare();
$('productWishlist')?.addEventListener('click', () => {
  if (!product) return;
  const ids = getWishlist();
  const id = Number(product.id);
  const next = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id];
  try { localStorage.setItem(WISHLIST_KEY, JSON.stringify(next)); } catch {}
  updateProductWishlistButton();
});

function recommendationCardMarkup(item) {
  const image = safeImageUrl(item.image_url);
  return '<a class="related-card" href="product.html?id=' + encodeURIComponent(item.id) + '">' +
    '<div class="related-photo">' + (image ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(item.name) + '" loading="lazy" decoding="async">' : '<div class="placeholder">MYRA &amp; CO.</div>') + '</div>' +
    '<div class="related-info"><small>' + escapeHtml(item.category || 'Collection') + '</small><strong>' + escapeHtml(item.name) + '</strong><span>' + money(item.price) + '</span></div></a>';
}

async function loadRelatedProducts(currentProduct) {
  const section = $('completeTheLook');
  const grid = $('relatedProducts');
  if (!section || !grid) return;
  const currentId = Number(currentProduct.id);
  const selectFields = 'id,name,price,category,image_url,created_at,is_best_seller';
  let related = [];
  const ids = Array.isArray(currentProduct.related_product_ids)
    ? currentProduct.related_product_ids.map(Number).filter(id => Number.isSafeInteger(id) && id !== currentId)
    : [];

  if (ids.length) {
    const { data } = await supabase.from('products')
      .select(selectFields).in('id', ids)
      .eq('is_active', true).gt('stock', 0);
    const byId = new Map((data || []).map(item => [Number(item.id), item]));
    related = ids.map(id => byId.get(id)).filter(Boolean);
  }

  if (related.length < 4 && currentProduct.category) {
    const { data } = await supabase.from('products')
      .select(selectFields).eq('category', currentProduct.category)
      .eq('is_active', true).gt('stock', 0).neq('id', currentId)
      .order('is_best_seller', { ascending: false })
      .order('created_at', { ascending: false }).limit(8);
    const seen = new Set(related.map(item => Number(item.id)));
    related = related.concat((data || []).filter(item => !seen.has(Number(item.id))));
  }

  if (related.length < 4) {
    const { data } = await supabase.from('products')
      .select(selectFields).eq('is_active', true).gt('stock', 0).neq('id', currentId)
      .order('is_best_seller', { ascending: false })
      .order('created_at', { ascending: false }).limit(8);
    const seen = new Set(related.map(item => Number(item.id)));
    related = related.concat((data || []).filter(item => !seen.has(Number(item.id))));
  }

  related = related.slice(0, 4);
  if (!related.length) return;
  grid.innerHTML = related.map(recommendationCardMarkup).join('');
  section.hidden = false;
}

async function loadCustomersAlsoBought(currentProduct) {
  const section = $('customersAlsoBought');
  const grid = $('customersAlsoBoughtProducts');
  if (!section || !grid) return;

  const { data: pairs, error } = await supabase
    .from('product_purchase_pairs')
    .select('also_bought_product_id,purchase_count')
    .eq('product_id', Number(currentProduct.id))
    .order('purchase_count', { ascending: false })
    .limit(4);

  if (error || !pairs?.length) return;
  const ids = pairs.map(pair => Number(pair.also_bought_product_id)).filter(Number.isSafeInteger);
  if (!ids.length) return;

  const { data } = await supabase.from('products')
    .select('id,name,price,category,image_url')
    .in('id', ids).eq('is_active', true).gt('stock', 0);
  const byId = new Map((data || []).map(item => [Number(item.id), item]));
  const boughtTogether = ids.map(id => byId.get(id)).filter(Boolean);
  if (!boughtTogether.length) return;

  grid.innerHTML = boughtTogether.map(recommendationCardMarkup).join('');
  section.hidden = false;
}

async function loadProductReviews(productId) {
  const list = $('reviewList');
  const summary = $('reviewSummary');
  if (!list || !summary) return;
  const { data, error } = await supabase.from('product_reviews')
    .select('reviewer_name,rating,review_title,review_text,photo_url,created_at,is_verified_purchase')
    .eq('product_id', Number(productId)).eq('is_approved', true)
    .order('created_at', { ascending: false }).limit(30);
  if (error) {
    list.innerHTML = '<p class="empty-reviews">Reviews are temporarily unavailable.</p>';
    summary.textContent = 'Customer feedback';
    return;
  }
  const reviews = data || [];
  if (!reviews.length) {
    summary.textContent = 'No reviews yet · Be the first to share your experience.';
    list.innerHTML = '<p class="empty-reviews">There are no published reviews yet. Your feedback can help another customer.</p>';
    return;
  }
  const average = reviews.reduce((sum,item) => sum + Number(item.rating),0) / reviews.length;
  summary.innerHTML = '<span class="rating-stars">' + '★'.repeat(Math.round(average)) + '☆'.repeat(5-Math.round(average)) + '</span> ' + average.toFixed(1) + ' out of 5 · ' + reviews.length + (reviews.length === 1 ? ' review' : ' reviews');
  list.innerHTML = reviews.map(item => {
    const date = new Date(item.created_at).toLocaleDateString();
    return '<article class="review-card"><div class="rating-stars">' + '★'.repeat(Number(item.rating)) + '☆'.repeat(5-Number(item.rating)) + '</div>' +
      (item.review_title ? '<h3>' + escapeHtml(item.review_title) + '</h3>' : '') +
      '<p>' + escapeHtml(item.review_text) + '</p>' +
      (safeImageUrl(item.photo_url) ? '<img class="review-photo" src="' + escapeHtml(safeImageUrl(item.photo_url)) + '" alt="Customer photo shared in review" loading="lazy" decoding="async">' : '') +
      '<div class="review-meta">' + escapeHtml(item.reviewer_name) + ' · ' + escapeHtml(date) + (item.is_verified_purchase ? ' · Verified purchase' : '') + '</div></article>';
  }).join('');
}

$('reviewForm')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!product) return;
  const button = $('submitReview');
  const output = $('reviewMessage');
  button.disabled = true;
  output.textContent = 'Submitting your review…';
  try {
    let photoUrl = '';
    const photo = $('reviewPhoto')?.files?.[0];
    if (photo) {
      if (!$('reviewPhotoConsent')?.checked) throw new Error('Please confirm you have permission to share this photo.');
      if (!['image/jpeg','image/png','image/webp'].includes(photo.type) || photo.size > 4 * 1024 * 1024) {
        throw new Error('Choose a JPG, PNG or WEBP photo smaller than 4 MB.');
      }
      const extension = photo.type === 'image/jpeg' ? 'jpg' : photo.type.split('/')[1];
      const path = 'reviews/' + crypto.randomUUID() + '.' + extension;
      const upload = await supabase.storage.from('review-photos').upload(path, photo, {cacheControl:'86400',upsert:false,contentType:photo.type});
      if (upload.error) throw upload.error;
      photoUrl = supabase.storage.from('review-photos').getPublicUrl(path).data.publicUrl;
    }
    const { data, error } = await supabase.functions.invoke('submit-product-review', {
      body: {
        photoUrl,
        productId: product.id,
        reviewerName: $('reviewerName').value.trim(),
        rating: Number($('reviewRating').value),
        reviewTitle: $('reviewTitle').value.trim(),
        reviewText: $('reviewText').value.trim()
      }
    });
    if (error || !data?.success) {
      let detail = data?.error || error?.message || 'We could not submit your review.';
      if (error?.context && typeof error.context.json === 'function') {
        try { const body = await error.context.json(); detail = body?.error || detail; } catch {}
      }
      throw new Error(detail);
    }
    $('reviewForm').reset();
    output.textContent = data.message || 'Thank you. Your review is awaiting approval.';
  } catch (error) {
    output.textContent = error.message || 'We could not submit your review.';
  } finally {
    button.disabled = false;
  }
});


$('restockForm')?.addEventListener('submit', async event => {
  event.preventDefault();
  if (!product) return;
  const button = $('restockSubmit');
  const output = $('restockMessage');
  button.disabled = true;
  output.textContent = 'Saving your request…';
  try {
    const requestedSize = hasSelectedRequiredOptions() && options(product.sizes).length
      ? selectedSize
      : ($('restockSize')?.value || '');
    const requestedColour = selectedColour || '';
    const {data,error} = await supabase.functions.invoke('restock-request', {
      body:{productId:product.id,email:$('restockEmail').value.trim(),size:requestedSize,colour:requestedColour}
    });
    if (error || !data?.success) {
      let detail=data?.error || error?.message || 'We could not save your request.';
      if(error?.context && typeof error.context.json==='function'){try{const body=await error.context.json();detail=body?.error||detail;}catch{}}
      throw new Error(detail);
    }
    output.textContent=data.message || 'You’re on the list!';
    $('restockForm').reset();
  } catch(error) {
    output.textContent=error.message || 'Please try again.';
  } finally {
    button.disabled=false;
  }
});

$('quantityMinus')?.addEventListener('click', () => setQuantity(quantity - 1));
$('quantityPlus')?.addEventListener('click', () => setQuantity(quantity + 1));
document.querySelectorAll('input[name="fulfillmentMethod"]').forEach(input => {
  input.addEventListener('change', () => {
    setFulfilment(input.value);
    const feedback = $('addFeedback');
    if (feedback) feedback.textContent = input.value === 'pickup'
      ? 'Free pickup in Brampton selected.'
      : 'Canada-wide shipping · $12 under $120, FREE on orders $120+.';
  });
});
$('mobileAddProductButton')?.addEventListener('click', () => {
  if ($('addFeedback')) $('addFeedback').textContent = '';
  $('addProductButton')?.click();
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
  if (selectedColour && isColourMarkedOutOfStock(selectedColour)) {
    $('addFeedback').textContent = selectedColour + ' is currently out of stock. Please choose another colour.';
    return;
  }
  const cart = getCart();
  const chosenSize = selectedSize;
  const chosenColour = selectedColour;
  const key = [product.id, chosenSize, chosenColour].join('|');
  const existing = cart.find(item => [item.id, item.size || '', item.colour || ''].join('|') === key);
  const inCartForProduct = cart.filter(item => Number(item.id) === Number(product.id))
    .reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  if (inCartForProduct + quantity > Number(product.stock || 0)) {
    $('addFeedback').textContent = 'Only ' + Number(product.stock || 0) + ' available in total.';
    return;
  }
  const inCartForVariant = cart.filter(item =>
    Number(item.id) === Number(product.id) &&
    String(item.size || '').trim().toLowerCase() === String(chosenSize || '').trim().toLowerCase() &&
    String(item.colour || '').trim().toLowerCase() === String(chosenColour || '').trim().toLowerCase()
  ).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const variantAvailable = getSelectedVariantStock();
  if (inCartForVariant + quantity > variantAvailable) {
    $('addFeedback').textContent = variantAvailable > 0
      ? 'Only ' + variantAvailable + ' available for this size and colour.'
      : 'This size and colour is currently out of stock.';
    updateProductCartButtons();
    return;
  }
  if (existing) existing.quantity += quantity;
  else cart.push({
    id: Number(product.id),
    name: product.name,
    price: Number(product.price),
    image_url: safeImageUrl(product.colour_images?.[chosenColour]) || product.image_url,
    colour_image_url: safeImageUrl(product.colour_images?.[chosenColour]) || null,
    size: chosenSize,
    colour: chosenColour,
    quantity
  });
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  window.dispatchEvent(new Event('myraCartUpdated'));
  const addedItem = cart.find(item => [item.id, item.size || '', item.colour || ''].join('|') === key);
  window.dispatchEvent(new CustomEvent('myraCartItemAdded', { detail: { item: { ...addedItem } } }));
  updateBagCount();
  $('addFeedback').textContent = 'Added to your bag ✓';
});
loadProduct();


document.querySelectorAll('#productInfoAccordions .product-info-accordion').forEach(accordion => {
  accordion.addEventListener('toggle', () => {
    if (!accordion.open) return;
    document.querySelectorAll('#productInfoAccordions .product-info-accordion').forEach(other => {
      if (other !== accordion) other.open = false;
    });
  });
});
