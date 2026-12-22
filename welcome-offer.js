import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
const CODE_KEY = 'myraWelcomeCoupon';
const SEEN_KEY = 'myraWelcomeSeen';
const DELIVERY_KEY = 'myraWelcomeDeliveryMessage';
const backdrop = $('welcomeBackdrop');
const modal = $('welcomeModal');
const formView = $('welcomeFormView');
const successView = $('welcomeSuccessView');
const tab = $('welcomeTab');
let previousFocus = null;

function getSavedCode() {
  try { return localStorage.getItem(CODE_KEY) || ''; } catch { return ''; }
}
function openWelcome() {
  if (!backdrop || !modal) return;
  previousFocus = document.activeElement;
  backdrop.hidden = false;
  requestAnimationFrame(() => backdrop.classList.add('is-open'));
  document.body.style.overflow = 'hidden';
  const code = getSavedCode();
  if (code) showSuccess(code);
  else {
    formView.hidden = false;
    successView.hidden = true;
    $('welcomeContact')?.focus();
  }
}
function closeWelcome() {
  if (!backdrop) return;
  backdrop.classList.remove('is-open');
  document.body.style.overflow = '';
  window.setTimeout(() => { backdrop.hidden = true; }, 250);
  try { localStorage.setItem(SEEN_KEY, 'true'); } catch {}
  tab.hidden = Boolean(getSavedCode());
  if (previousFocus?.focus) previousFocus.focus();
}
function getSavedDeliveryMessage() {
  try { return localStorage.getItem(DELIVERY_KEY) || ''; } catch { return ''; }
}
function showSuccess(code, deliveryMessage) {
  formView.hidden = true;
  successView.hidden = false;
  $('welcomeCode').textContent = code;
  const status = $('welcomeDeliveryMessage');
  if (status) status.textContent = deliveryMessage || getSavedDeliveryMessage() || 'Your unique welcome code is ready below.';
  tab.hidden = true;
}
$('welcomeClose')?.addEventListener('click', closeWelcome);
$('welcomeDone')?.addEventListener('click', closeWelcome);
tab?.addEventListener('click', openWelcome);
backdrop?.addEventListener('click', event => {
  if (event.target === backdrop) closeWelcome();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && backdrop && !backdrop.hidden) closeWelcome();
});

$('welcomeCopyCode')?.addEventListener('click', async () => {
  const code = $('welcomeCode')?.textContent || '';
  try {
    await navigator.clipboard.writeText(code);
    $('welcomeCopyMessage').textContent = 'Code copied.';
  } catch {
    $('welcomeCopyMessage').textContent = 'Select and copy the code above.';
  }
});

$('welcomeSignupForm')?.addEventListener('submit', async event => {
  event.preventDefault();
  const contact = $('welcomeContact').value.trim();
  const marketingConsent = Boolean($('welcomeMarketingConsent')?.checked);
  const submit = $('welcomeSubmit');
  const errorBox = $('welcomeError');
  submit.disabled = true;
  submit.textContent = 'REGISTERING…';
  errorBox.textContent = '';

  try {
    const { data, error } = await supabase.functions.invoke('welcome-signup', {
      body: { contact, marketingConsent }
    });
    if (error || !data?.success || !data?.promoCode) {
      let detail = data?.error || error?.message || 'We could not complete your signup.';
      if (error?.context && typeof error.context.json === 'function') {
        try { const body = await error.context.json(); detail = body?.error || detail; } catch {}
      }
      throw new Error(detail);
    }
    try {
      localStorage.setItem(CODE_KEY, data.promoCode);
      localStorage.setItem(SEEN_KEY, 'true');
      const deliveryMessage = data.message || (contact.includes('@') ? 'Your code is ready below.' : 'Your code is ready below. Text-message delivery is not set up yet.');
      localStorage.setItem(DELIVERY_KEY, deliveryMessage);
    } catch {}
    showSuccess(data.promoCode, data.message);
    window.dispatchEvent(new Event('myraWelcomeUpdated'));
  } catch (err) {
    errorBox.textContent = err.message || 'Please try again.';
  } finally {
    submit.disabled = false;
    submit.textContent = 'UNLOCK MY 10% DISCOUNT';
  }
});

const saved = getSavedCode();
if (saved) {
  tab.hidden = true;
} else {
  tab.hidden = false;
  try {
    if (!localStorage.getItem(SEEN_KEY)) {
      localStorage.setItem(SEEN_KEY, 'true');
      window.setTimeout(openWelcome, 1100);
    }
  } catch {
    window.setTimeout(openWelcome, 1100);
  }
}
