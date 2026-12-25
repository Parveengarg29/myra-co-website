import { supabase } from './supabase-client.js';

const $ = id => document.getElementById(id);

function continueToCheckout() {
  let method = 'shipping';
  try { method = localStorage.getItem('myraCoFulfillmentMethod') === 'pickup' ? 'pickup' : 'shipping'; } catch {}
  if (method === 'shipping') {
    window.location.assign('shipping-address.html');
  } else {
    window.location.assign('cart.html?checkout=resume');
  }
}

async function initializeCheckoutChoice() {
  const guestButton = $('guestCheckoutButton');
  const accountButton = $('accountCheckoutButton');
  const status = $('signedInStatus');
  const { data, error } = await supabase.auth.getSession();

  if (error) console.warn('Could not check existing customer session:', error.message);

  const user = data?.session?.user || null;
  if (user) {
    status.hidden = false;
    status.textContent = 'You’re signed in as ' + (user.email || 'your MYRA & CO. account') + '. Continue with your account or sign out to check out as a guest.';
    $('accountChoiceTitle').textContent = 'Continue with your account';
    $('accountChoiceDescription').textContent = 'Your order will be linked to your account so you can view the purchase and delivery updates under My account & orders.';
    accountButton.textContent = 'Continue with my account';
    accountButton.href = 'cart.html?checkout=resume';
    accountButton.addEventListener('click', event => {
      event.preventDefault();
      continueToCheckout();
    });
    guestButton.textContent = 'Sign out and continue as guest';
  }

  guestButton.addEventListener('click', async () => {
    guestButton.disabled = true;
    guestButton.textContent = 'Please wait…';
    $('checkoutOptionMessage').textContent = '';
    try {
      if (user) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
      }
      continueToCheckout();
    } catch (error) {
      $('checkoutOptionMessage').textContent = error.message || 'We could not switch to guest checkout. Please try again.';
      guestButton.disabled = false;
      guestButton.textContent = user ? 'Sign out and continue as guest' : 'Continue as guest';
    }
  });
}

initializeCheckoutChoice();
