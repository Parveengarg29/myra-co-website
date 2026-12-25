import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);
const CONTACT_KEY = 'myraCheckoutContact';
let currentUser = null;
let contactMode = 'guest';

function currentFulfilmentMethod() {
  try { return localStorage.getItem('myraCoFulfillmentMethod') === 'pickup' ? 'pickup' : 'shipping'; }
  catch { return 'shipping'; }
}

function continueToCheckout() {
  if (currentFulfilmentMethod() === 'shipping') {
    window.location.assign('shipping-address.html');
  } else {
    window.location.assign('cart.html?checkout=resume');
  }
}

function showContactForm(mode, user = null) {
  contactMode = mode;
  try { sessionStorage.removeItem(CONTACT_KEY); } catch {}
  $('checkoutChoices').hidden = true;
  $('checkoutContactForm').hidden = false;
  $('checkoutContactMessage').textContent = '';
  $('contactFormHeading').textContent = mode === 'account' ? 'Your account contact details' : 'Your contact details';
  $('contactFormDescription').textContent = mode === 'account'
    ? 'Your account email is prefilled. Enter your full name and contact number. These details are required before we open any payment option, including Apple Pay, Google Pay or card checkout.'
    : 'Please enter your full name, email address and contact number. All three are required before we open any payment option, including Apple Pay, Google Pay or card checkout.';
  $('checkoutContactName').value = mode === 'account' ? String(user?.user_metadata?.full_name || '') : '';
  $('checkoutContactEmail').value = mode === 'account' ? String(user?.email || '') : '';
  $('checkoutContactEmail').readOnly = mode === 'account';
  $('checkoutContactPhone').value = '';
  $('continueWithContact').textContent = currentFulfilmentMethod() === 'shipping'
    ? 'Continue to shipping'
    : 'Continue to secure payment';
  window.setTimeout(() => (mode === 'account' ? $('checkoutContactName') : $('checkoutContactName')).focus(), 50);
}

function validateContact(name, email, phone) {
  if (name.length < 2) return 'Please enter your full name.';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'Please enter a valid email address.';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 16) return 'Please enter a valid contact number, including the country code if needed.';
  return '';
}

async function initializeCheckoutChoice() {
  const guestButton = $('guestCheckoutButton');
  const accountButton = $('accountCheckoutButton');
  const status = $('signedInStatus');
  const params = new URLSearchParams(window.location.search);
  const { data, error } = await supabase.auth.getSession();
  if (error) console.warn('Could not check existing customer session:', error.message);
  currentUser = data?.session?.user || null;

  if (currentUser) {
    status.hidden = false;
    status.textContent = 'You’re signed in as ' + (currentUser.email || 'your MYRA & CO. account') + '. Continue with your account or sign out to check out as a guest.';
    $('accountChoiceTitle').textContent = 'Continue with your account';
    $('accountChoiceDescription').textContent = 'Your order will be linked to your account so you can view purchase history and delivery updates.';
    accountButton.textContent = 'Continue with my account';
    accountButton.href = '#contact';
    guestButton.textContent = 'Sign out and continue as guest';
    accountButton.addEventListener('click', event => {
      event.preventDefault();
      if (currentUser) showContactForm('account', currentUser);
      else window.location.assign('account.html?checkout=1');
    });
  } else {
    accountButton.href = 'account.html?checkout=1';
  }

  guestButton.addEventListener('click', async () => {
    guestButton.disabled = true;
    guestButton.textContent = 'Please wait…';
    $('checkoutOptionMessage').textContent = '';
    try {
      if (currentUser) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        currentUser = null;
        $('accountChoiceTitle').textContent = 'Register or sign in';
        $('accountChoiceDescription').textContent = 'Create a MYRA & CO. account to view your orders, keep your purchase history together and check delivery updates next time.';
        accountButton.textContent = 'Create account / Sign in';
        accountButton.href = 'account.html?checkout=1';
      }
      showContactForm('guest');
    } catch (error) {
      $('checkoutOptionMessage').textContent = error.message || 'We could not switch to guest checkout. Please try again.';
    } finally {
      guestButton.disabled = false;
      guestButton.textContent = currentUser ? 'Sign out and continue as guest' : 'Continue as guest';
    }
  });

  $('backToCheckoutChoices').addEventListener('click', () => {
    $('checkoutContactForm').hidden = true;
    $('checkoutChoices').hidden = false;
  });

  $('checkoutContactForm').addEventListener('submit', event => {
    event.preventDefault();
    const name = $('checkoutContactName').value.trim();
    const email = $('checkoutContactEmail').value.trim().toLowerCase();
    const phone = $('checkoutContactPhone').value.trim();
    const validationMessage = validateContact(name, email, phone);
    if (validationMessage) {
      $('checkoutContactMessage').textContent = validationMessage;
      return;
    }
    if (contactMode === 'account' && !currentUser) {
      $('checkoutContactMessage').textContent = 'Please sign in again to continue with your account.';
      return;
    }
    const details = {
      customerName: name,
      customerEmail: contactMode === 'account' ? String(currentUser.email || email).trim().toLowerCase() : email,
      customerPhone: phone,
      customerType: contactMode
    };
    try {
      sessionStorage.setItem(CONTACT_KEY, JSON.stringify(details));
    } catch {
      $('checkoutContactMessage').textContent = 'Your browser could not save your contact details. Please enable session storage and try again.';
      return;
    }
    $('continueWithContact').disabled = true;
    $('continueWithContact').textContent = 'Continuing…';
    continueToCheckout();
  });

  if (params.get('registered') === '1' && currentUser) {
    $('checkoutOptionMessage').textContent = 'Welcome to MYRA & CO.! Your account is ready. Please add your contact number to continue.';
    showContactForm('account', currentUser);
  } else if (params.get('registered') === '1' && !currentUser) {
    $('checkoutOptionMessage').textContent = 'Please sign in to your MYRA & CO. account to continue.';
  }
}

initializeCheckoutChoice();
