import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
let currentUser = null;
let recoveryMode = false;
const WELCOME_PENDING_KEY = 'myraAccountWelcomePending';
let welcomeEmailStarted = false;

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
    // Validate the live Supabase session before attempting to claim or read orders.
    // This prevents an expired/deleted auth session from looking like a genuine empty order history.
    const { data: authData, error: authError } = await supabase.auth.getUser();
    const verifiedUser = authData?.user;
    if (authError || !verifiedUser || verifiedUser.id !== user.id) {
      throw new Error('Your sign-in session could not be verified. Please sign out, sign in again, and refresh your orders.');
    }
    if (!verifiedUser.email_confirmed_at) {
      throw new Error('Please verify your email address before viewing or linking previous orders.');
    }

    // The server links only orders whose checkout email matches this verified account.
    const { data: claimData, error: claimError } = await supabase.functions.invoke('claim-customer-orders', { body: {} });
    if (claimError || claimData?.error || claimData?.success !== true) {
      console.error('MYRA & CO. order linking failed:', claimError || claimData?.error || 'Unexpected response');
      throw new Error('We could not securely connect your previous purchases to this account. Please sign out and sign in again. If the problem continues, contact MYRA & CO. so we can check your account.');
    }

    const { data, error } = await supabase.from('orders')
      .select('id,created_at,status,items,total_amount_cents,currency,fulfillment_method,paid_at,fulfillment_status,tracking_carrier,tracking_number,tracking_url,fulfillment_updated_at')
      .eq('customer_id', verifiedUser.id)
      // Require BOTH the paid status and a recorded payment timestamp.
      .eq('status', 'paid')
      .not('paid_at', 'is', null)
      .order('created_at', { ascending:false })
      .limit(100);
    if (error) throw error;
    renderOrders((data || []).filter(order => order.status === 'paid' && Boolean(order.paid_at)));
  } catch (error) {
    list.innerHTML = '<div class="empty"><h2>We couldn’t verify your orders</h2><p>' + escapeHtml(error.message || 'Please sign in again and retry.') + '</p><button type="button" id="retryOrdersButton" class="secondary">Try again</button></div>';
    $('retryOrdersButton')?.addEventListener('click', () => loadOrders(currentUser || user));
  }
}
const CHECKOUT_AUTH_PENDING_KEY = 'myraCheckoutAuthPending';
const CHECKOUT_RESUME_REQUESTED = new URLSearchParams(window.location.search).get('checkout') === '1';
let checkoutResumeStarted = false;

if (CHECKOUT_RESUME_REQUESTED) {
  try { localStorage.setItem(CHECKOUT_AUTH_PENDING_KEY, 'true'); } catch {}
}

async function sendWelcomeAccountEmail(user) {
  if (!user || !user.email || welcomeEmailStarted) return;
  if (user.app_metadata?.myra_account_welcome_sent_at) {
    try { localStorage.removeItem(WELCOME_PENDING_KEY); } catch {}
    return;
  }
  let pending = user.user_metadata?.myra_welcome_pending === true;
  try { pending = pending || localStorage.getItem(WELCOME_PENDING_KEY) === 'true'; } catch {}
  if (!pending) return;
  welcomeEmailStarted = true;
  try {
    const { data, error } = await supabase.functions.invoke('welcome-account', { body: {} });
    if (error) throw error;
    if (!data?.success) throw new Error(data?.error || 'Welcome email could not be sent.');
    try { localStorage.removeItem(WELCOME_PENDING_KEY); } catch {}
    message('accountMessage', 'Welcome to MYRA & CO.! Your account is ready. We’ve sent a welcome email to ' + user.email + '.');
  } catch (error) {
    console.warn('MYRA & CO. welcome email:', error.message || error);
    message('accountMessage', 'Your account is ready, but the welcome email could not be sent yet.');
    welcomeEmailStarted = false;
  }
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
    window.setTimeout(() => {
      sendWelcomeAccountEmail(user).finally(() => resumeCheckoutAfterAuth(user));
    }, 0);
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
  const fullName = $('signUpName').value.trim();
  const password = $('signUpPassword').value;
  if (fullName.length < 2) {
    message('signUpMessage', 'Please enter your full name.', true);
    return;
  }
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
  try { localStorage.setItem(WELCOME_PENDING_KEY, 'true'); } catch {}
  try {
    const redirectUrl = new URL('account.html' + (CHECKOUT_RESUME_REQUESTED ? '?checkout=1' : ''), window.location.origin).toString();
    const { data, error } = await supabase.auth.signUp({
      email:$('signUpEmail').value.trim(),
      password,
      options:{
        emailRedirectTo: redirectUrl,
        data:{
          full_name: fullName,
          myra_welcome_pending: true
        }
      }
    });
    if (error) throw error;
    if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      try { localStorage.removeItem(WELCOME_PENDING_KEY); } catch {}
      message('signUpMessage', 'An account may already exist with this email. Please sign in instead.', true);
    } else if (data.session && data.user) {
      message('accountMessage', 'Welcome to MYRA & CO.! Your account is ready. Your welcome email is on its way.');
      showSignedIn(data.user);
    } else {
      message('signUpMessage', 'Please check your inbox and confirm your email. Once verified, you’ll be signed in automatically, your welcome email will be sent, and you can continue checkout.');
    }
    $('signUpForm').reset();
  } catch (error) {
    try { localStorage.removeItem(WELCOME_PENDING_KEY); } catch {}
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
