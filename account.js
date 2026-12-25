import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
let currentUser = null;
let recoveryMode = false;

function message(id, value, error = false) {
  const node = $(id);
  if (!node) return;
  node.textContent = value || '';
  node.classList.toggle('error', Boolean(error));
}
function setBusy(button, busy, busyText) {
  if (!button) return;
  if (busy) {
    button.dataset.originalText = button.textContent;
    button.textContent = busyText || 'Please wait…';
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
  }
  button.disabled = Boolean(busy);
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[character]));
}
function safeTrackingUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.href : '';
  } catch { return ''; }
}
function money(cents, currency = 'CAD') {
  try {
    return new Intl.NumberFormat('en-CA', { style:'currency', currency }).format((Number(cents) || 0) / 100);
  } catch {
    return ((Number(cents) || 0) / 100).toFixed(2) + ' ' + currency;
  }
}
function date(value) {
  if (!value) return 'Date unavailable';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? 'Date unavailable' : parsed.toLocaleDateString('en-CA', { year:'numeric', month:'short', day:'numeric' });
}
function paymentLabel(order) {
  if (order.paid_at || order.status === 'paid') return 'Payment confirmed';
  if (order.status === 'cancelled') return 'Cancelled';
  if (order.status === 'failed') return 'Payment unsuccessful';
  return 'Awaiting payment confirmation';
}
function fulfilmentLabel(order) {
  const labels = {
    unfulfilled:'Order received',
    processing:'Preparing your order',
    shipped:'Shipped',
    ready_for_pickup:'Ready for pickup in Brampton',
    completed:'Completed',
    cancelled:'Cancelled'
  };
  return labels[order.fulfillment_status] || 'Order received';
}
function renderOrders(orders) {
  const list = $('orderList');
  if (!list) return;
  if (!orders.length) {
    list.innerHTML = '<div class="empty"><h2>No orders linked yet</h2><p>Orders placed while signed in will appear here. For earlier purchases, use the same verified email address you entered during Square checkout.</p><a class="button" href="index.html">Shop the collection</a></div>';
    return;
  }
  list.innerHTML = orders.map(order => {
    const reference = String(order.id || '').slice(0, 8).toUpperCase();
    const items = Array.isArray(order.items) ? order.items.map(item => {
      const options = [item.size, item.colour].filter(Boolean).join(' · ');
      return '<div>' + Math.max(1, Number(item.quantity) || 1) + ' × ' + escapeHtml(item.name || 'MYRA & CO. item') +
        (options ? ' <span>(' + escapeHtml(options) + ')</span>' : '') + '</div>';
    }).join('') : 'Item details unavailable';
    const fulfillment = fulfilmentLabel(order);
    const trackUrl = safeTrackingUrl(order.tracking_url);
    const trackingDetails = order.tracking_number
      ? '<p class="order-meta">' + escapeHtml(order.tracking_carrier || 'Carrier') + ' · ' + escapeHtml(order.tracking_number) + '</p>'
      : '';
    const trackingLink = trackUrl
      ? '<a class="track" href="' + escapeHtml(trackUrl) + '" target="_blank" rel="noopener noreferrer">Track your delivery ↗</a>'
      : '';
    const pickup = order.fulfillment_method === 'pickup';
    const progressNote = pickup
      ? (order.fulfillment_status === 'ready_for_pickup' ? 'Your order is ready. We’ll confirm the Brampton collection instructions with you.' : 'This order is set for free Brampton pickup.')
      : (order.fulfillment_status === 'shipped' ? 'Your parcel has been marked as shipped.' : 'Shipping updates will appear here after your order is dispatched.');
    return '<article class="order-card">' +
      '<div class="order-header"><h2 class="order-number">Order ' + escapeHtml(reference) + '</h2><span class="pill">' + escapeHtml(paymentLabel(order)) + '</span></div>' +
      '<p class="order-meta">Placed ' + escapeHtml(date(order.created_at)) + ' · ' + escapeHtml(money(order.total_amount_cents, order.currency || 'CAD')) + '</p>' +
      '<div class="order-items">' + items + '</div>' +
      '<div class="progress"><strong>' + escapeHtml(fulfillment) + '</strong><br>' + escapeHtml(progressNote) +
      (order.fulfillment_updated_at ? '<br><small>Updated ' + escapeHtml(date(order.fulfillment_updated_at)) + '</small>' : '') +
      '</div>' + trackingDetails + trackingLink +
      (pickup && order.fulfillment_status === 'ready_for_pickup' ? '<p class="order-meta">Pickup: Brampton, Ontario · Please check your email for collection arrangements.</p>' : '') +
      '</article>';
  }).join('');
}
async function loadOrders(user) {
  const list = $('orderList');
  if (!list) return;
  list.innerHTML = '<div class="empty">Loading your orders…</div>';
  try {
    // Claims older paid orders only when their checkout email matches this
    // account's verified email. The server-side function never trusts browser input.
    const { data: claimData, error: claimError } = await supabase.functions.invoke('claim-customer-orders', { body: {} });
    if (claimError) console.warn('Order claim check:', claimError.message);
    else if (claimData?.error) console.warn('Order claim check:', claimData.error);

    const { data, error } = await supabase.from('orders')
      .select('id,created_at,status,items,total_amount_cents,currency,fulfillment_method,paid_at,fulfillment_status,tracking_carrier,tracking_number,tracking_url,fulfillment_updated_at')
      .eq('customer_id', user.id)
      .order('created_at', { ascending:false })
      .limit(100);
    if (error) throw error;
    renderOrders(data || []);
  } catch (error) {
    list.innerHTML = '<div class="empty"><h2>Orders could not be loaded</h2><p>' + escapeHtml(error.message || 'Please refresh and try again.') + '</p></div>';
  }
}
const CHECKOUT_AUTH_PENDING_KEY = 'myraCheckoutAuthPending';
const CHECKOUT_RESUME_REQUESTED = new URLSearchParams(window.location.search).get('checkout') === '1';
let checkoutResumeStarted = false;

if (CHECKOUT_RESUME_REQUESTED) {
  try { localStorage.setItem(CHECKOUT_AUTH_PENDING_KEY, 'true'); } catch {}
}

function resumeCheckoutAfterAuth(user) {
  if (!user || recoveryMode || checkoutResumeStarted) return;
  let pending = CHECKOUT_RESUME_REQUESTED;
  try { pending = pending || localStorage.getItem(CHECKOUT_AUTH_PENDING_KEY) === 'true'; } catch {}
  if (!pending) return;
  checkoutResumeStarted = true;
  try { localStorage.removeItem(CHECKOUT_AUTH_PENDING_KEY); } catch {}
  message('accountMessage', 'You’re signed in. Returning you to checkout…');
  window.location.replace('checkout-options.html?registered=1');
}

function showSignedIn(user) {
  currentUser = user || null;
  $('authSection').hidden = Boolean(user);
  $('accountSection').hidden = !user;
  if (user) {
    $('accountEmail').textContent = user.email || 'Signed in';
    window.setTimeout(() => loadOrders(user), 0);
    resumeCheckoutAfterAuth(user);
  }
}
$('signInForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('signInButton');
  setBusy(button, true, 'Signing in…');
  message('signInMessage', '');
  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email:$('signInEmail').value.trim(),
      password:$('signInPassword').value
    });
    if (error) throw error;
    if (data.user) showSignedIn(data.user);
  } catch (error) {
    message('signInMessage', error.message || 'Could not sign in. Check your email and password.', true);
  } finally { setBusy(button, false); }
});
$('signUpForm').addEventListener('submit', async event => {
  event.preventDefault();
  const password = $('signUpPassword').value;
  if (password !== $('confirmPassword').value) {
    message('signUpMessage', 'Your passwords do not match.', true);
    return;
  }
  if (password.length < 8) {
    message('signUpMessage', 'Use a password with at least 8 characters.', true);
    return;
  }
  const button = $('signUpButton');
  setBusy(button, true, 'Creating account…');
  message('signUpMessage', '');
  try {
    const { data, error } = await supabase.auth.signUp({
      email:$('signUpEmail').value.trim(),
      password,
      options:{ emailRedirectTo:'https://myra-co.com/account.html' }
    });
    if (error) throw error;
    if (data.session && data.user) {
      showSignedIn(data.user);
      message('accountMessage', 'Your account is ready.');
    } else {
      message('signUpMessage', 'Check your inbox to verify your email. After confirming it, return here and sign in to see your orders.');
    }
    $('signUpForm').reset();
  } catch (error) {
    message('signUpMessage', error.message || 'Could not create your account.', true);
  } finally { setBusy(button, false); }
});
$('forgotPassword').addEventListener('click', () => {
  $('authForms').hidden = true;
  $('resetPanel').hidden = false;
  $('newPasswordPanel').hidden = true;
  $('resetEmail').value = $('signInEmail').value.trim();
});
$('backToSignIn').addEventListener('click', () => {
  $('authForms').hidden = false;
  $('resetPanel').hidden = true;
  $('newPasswordPanel').hidden = true;
});
$('resetForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('resetButton');
  setBusy(button, true, 'Sending…');
  message('resetMessage', '');
  try {
    const { error } = await supabase.auth.resetPasswordForEmail($('resetEmail').value.trim(), {
      redirectTo:'https://myra-co.com/account.html'
    });
    if (error) throw error;
    message('resetMessage', 'If an account exists for that email, a password reset link has been sent.');
  } catch (error) { message('resetMessage', error.message || 'Could not send the reset link.', true); }
  finally { setBusy(button, false); }
});
$('newPasswordForm').addEventListener('submit', async event => {
  event.preventDefault();
  const button = $('newPasswordButton');
  setBusy(button, true, 'Updating…');
  message('newPasswordMessage', '');
  try {
    const { error } = await supabase.auth.updateUser({ password:$('newPassword').value });
    if (error) throw error;
    message('newPasswordMessage', 'Your password has been updated. You can now use it to sign in.');
    $('newPasswordForm').reset();
    recoveryMode = false;
  } catch (error) { message('newPasswordMessage', error.message || 'Could not update your password.', true); }
  finally { setBusy(button, false); }
});
$('signOutButton').addEventListener('click', async () => {
  const { error } = await supabase.auth.signOut();
  if (error) message('accountMessage', error.message, true);
  else showSignedIn(null);
});
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    recoveryMode = true;
    $('authSection').hidden = false;
    $('authForms').hidden = true;
    $('resetPanel').hidden = true;
    $('newPasswordPanel').hidden = false;
    $('accountSection').hidden = true;
    return;
  }
  showSignedIn(session?.user || null);
});
supabase.auth.getSession().then(({ data }) => {
  if (!recoveryMode) showSignedIn(data.session?.user || null);
});
