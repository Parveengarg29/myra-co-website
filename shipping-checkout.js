import { supabase } from './supabase-client.js';

const CART_KEY = 'myraCoCart';
const WELCOME_KEY = 'myraWelcomeCoupon';
const FULFILMENT_KEY = 'myraCoFulfillmentMethod';
const SHIPPING_ADDRESS_KEY = 'myraCoShippingAddress';
const FREE_SHIPPING_MIN_CAD = 120;
const GST_HST_RATES = {
  AB:5, BC:5, MB:5, NB:15, NL:15, NS:14, ON:13,
  PE:15, QC:5, SK:5, NT:5, NU:5, YT:5
};

const $ = id => document.getElementById(id);
const money = value => '$' + Number(value || 0).toFixed(2) + ' CAD';
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);
const cart = readCart();

function readCart() {
  try {
    const stored = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(stored) ? stored.filter(item =>
      item &&
      Number.isSafeInteger(Number(item.id)) &&
      Number.isSafeInteger(Number(item.quantity)) &&
      Number(item.quantity) > 0
    ) : [];
  } catch {
    return [];
  }
}

function getSubtotal() {
  return cart.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0);
}

function getWelcomeDiscount(subtotal) {
  let welcomeCode = '';
  try { welcomeCode = localStorage.getItem(WELCOME_KEY) || ''; } catch {}
  return welcomeCode && cart.length ? Math.round(subtotal * 100 * 0.10) / 100 : 0;
}

function getAddress() {
  const customerName = String($('shippingCustomerName')?.value || '').trim();
  const customerPhone = String($('shippingCustomerPhone')?.value || '').trim();
  const addressLine1 = String($('shippingAddressLine1')?.value || '').trim();
  const addressLine2 = String($('shippingAddressLine2')?.value || '').trim();
  const city = String($('shippingCity')?.value || '').trim();
  const province = String($('shippingProvince')?.value || '').trim().toUpperCase();
  const postalCode = String($('shippingPostalCode')?.value || '').trim().toUpperCase().replace(/\s+/g, ' ');
  const complete = customerName.length >= 2 &&
    addressLine1.length >= 3 &&
    city.length >= 2 &&
    Object.prototype.hasOwnProperty.call(GST_HST_RATES, province) &&
    /^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/.test(postalCode);
  return { customerName, customerPhone, addressLine1, addressLine2, city, province, postalCode, country:'CA', complete };
}

function saveAddress() {
  const address = getAddress();
  try {
    sessionStorage.setItem(SHIPPING_ADDRESS_KEY, JSON.stringify({
      customerName: address.customerName,
      customerPhone: address.customerPhone,
      addressLine1: address.addressLine1,
      addressLine2: address.addressLine2,
      city: address.city,
      province: address.province,
      postalCode: address.postalCode
    }));
  } catch (error) {
    console.warn('Could not save delivery address on this device:', error);
  }
  renderSummary();
}

function restoreAddress() {
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(SHIPPING_ADDRESS_KEY) || 'null'); } catch {}
  if (!saved || typeof saved !== 'object') return;
  $('shippingCustomerName').value = saved.customerName || '';
  $('shippingCustomerPhone').value = saved.customerPhone || '';
  $('shippingAddressLine1').value = saved.addressLine1 || '';
  $('shippingAddressLine2').value = saved.addressLine2 || '';
  $('shippingCity').value = saved.city || '';
  $('shippingProvince').value = saved.province || '';
  $('shippingPostalCode').value = saved.postalCode || '';
}

function renderSummary() {
  const subtotal = getSubtotal();
  const discount = getWelcomeDiscount(subtotal);
  const shipping = cart.length && subtotal < FREE_SHIPPING_MIN_CAD ? 12 : 0;
  const address = getAddress();
  const taxRate = address.complete ? GST_HST_RATES[address.province] : 0;
  const taxBase = Math.max(0, Math.round((subtotal + shipping - discount) * 100));
  const tax = Math.round(taxBase * taxRate / 100);

  $('shippingSubtotal').textContent = money(subtotal);
  $('shippingDiscountRow').hidden = discount <= 0;
  $('shippingDiscount').textContent = '−' + money(discount);
  $('shippingFeeLabel').textContent = shipping === 0 && cart.length ? 'Free shipping' : 'Shipping';
  $('shippingFee').textContent = money(shipping);
  $('shippingProgress').textContent = !cart.length ? '' : (subtotal >= FREE_SHIPPING_MIN_CAD
    ? 'You unlocked free Canada-wide shipping!'
    : 'Add ' + money(FREE_SHIPPING_MIN_CAD - subtotal) + ' to unlock free Canada-wide shipping.');
  $('shippingTaxLabel').textContent = taxRate ? (taxRate > 5 ? 'HST' : 'GST') + ' (' + taxRate + '%)' : 'GST/HST';
  $('shippingTax').textContent = address.complete ? money(tax / 100) : 'Enter address';
  $('shippingTotalLabel').textContent = address.complete ? 'Total including GST/HST' : 'Total before tax';
  $('shippingTotal').textContent = address.complete
    ? money((subtotal + shipping - discount) + tax / 100)
    : money(subtotal + shipping - discount);
}

function renderItems() {
  const container = $('shippingOrderItems');
  if (!cart.length) {
    container.innerHTML = '<p class="help">Your bag is empty. Return to the collection to add an item.</p>';
    $('shippingCheckoutButton').disabled = true;
    $('shippingCheckoutMessage').textContent = 'Your bag is empty. Please add an item before checkout.';
    return;
  }

  container.innerHTML = cart.map(item => {
    const imageUrl = String(item.image_url || '');
    const image = /^https?:\/\//i.test(imageUrl) ? '<img src="' + escapeHtml(imageUrl) + '" alt="">' : '<div class="summary-placeholder"></div>';
    const details = [item.size ? 'Size: ' + escapeHtml(item.size) : '', item.colour ? 'Colour: ' + escapeHtml(item.colour) : ''].filter(Boolean).join(' · ');
    return '<div class="summary-item">' + image +
      '<div><strong>' + escapeHtml(item.name || 'MYRA & CO. item') + '</strong><small>' + (details || 'MYRA & CO.') + ' · Qty ' + Number(item.quantity) + '</small></div>' +
      '<span class="price">' + money(Number(item.price || 0) * Number(item.quantity || 0)) + '</span></div>';
  }).join('');
}

function setCheckoutStatus(message) {
  $('shippingCheckoutMessage').textContent = message;
}

async function startSquareCheckout(event) {
  event.preventDefault();
  if (!cart.length) return;

  const address = getAddress();
  if (!address.complete) {
    setCheckoutStatus('Please enter your full name and complete Canadian delivery address, including a valid postal code.');
    const missingId = ['shippingCustomerName','shippingAddressLine1','shippingCity','shippingProvince','shippingPostalCode']
      .find(id => !$(id).value.trim());
    $(missingId || 'shippingPostalCode').focus();
    return;
  }

  saveAddress();
  const button = $('shippingCheckoutButton');
  button.disabled = true;
  button.textContent = 'Preparing secure checkout…';
  setCheckoutStatus('Checking stock and creating your Square checkout page.');

  try {
    let welcomeCode = '';
    try { welcomeCode = localStorage.getItem(WELCOME_KEY) || ''; } catch {}
    const { data, error } = await supabase.functions.invoke('square-checkout', {
      body: {
        items: cart.map(item => ({
          id: item.id,
          quantity: item.quantity,
          size: item.size,
          colour: item.colour
        })),
        fulfillmentMethod: 'shipping',
        customerName: address.customerName,
        customerPhone: address.customerPhone,
        shippingAddress: {
          addressLine1: address.addressLine1,
          addressLine2: address.addressLine2,
          city: address.city,
          province: address.province,
          postalCode: address.postalCode,
          country: 'CA'
        },
        welcomeCode
      }
    });

    if (error || !data?.checkoutUrl) {
      let detail = data?.error || error?.message || 'We could not start checkout.';
      if (error?.context && typeof error.context.json === 'function') {
        try {
          const responseBody = await error.context.json();
          detail = responseBody?.error || detail;
        } catch {}
      }
      throw new Error(detail);
    }

    setCheckoutStatus('Opening Square’s secure checkout…');
    window.location.assign(data.checkoutUrl);
  } catch (error) {
    setCheckoutStatus(error.message || 'Checkout is not available yet. Please try again later.');
    button.disabled = false;
    button.textContent = 'Continue to secure checkout';
  }
}

try {
  localStorage.setItem(FULFILMENT_KEY, 'shipping');
} catch (error) {
  console.warn('Could not save delivery preference:', error);
}

restoreAddress();
renderItems();
renderSummary();

['shippingCustomerName','shippingCustomerPhone','shippingAddressLine1','shippingAddressLine2','shippingCity','shippingProvince','shippingPostalCode'].forEach(id => {
  const field = $(id);
  field.addEventListener('input', () => {
    if (id === 'shippingPostalCode') field.value = field.value.toUpperCase();
    saveAddress();
  });
  field.addEventListener('change', saveAddress);
});

$('shippingAddressForm').addEventListener('submit', startSquareCheckout);
