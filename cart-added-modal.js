const CART_KEY = 'myraCoCart';
const money = value => 'CA$' + Number(value || 0).toFixed(2);
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let lastFocus = null;

function getCart() {
  try { const value = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function closeAddedBag() {
  const backdrop = document.getElementById('myraAddedBackdrop');
  if (backdrop) backdrop.hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus?.();
}
function openAddedBag(item) {
  const backdrop = document.getElementById('myraAddedBackdrop');
  if (!backdrop || !item) return;
  const cart = getCart();
  const count = cart.reduce((sum, row) => sum + Number(row.quantity || 0), 0);
  const subtotal = cart.reduce((sum, row) => sum + Number(row.price || 0) * Number(row.quantity || 0), 0);
  const image = /^https?:\/\//i.test(String(item.image_url || '')) ? item.image_url : '';
  document.getElementById('myraAddedImage').innerHTML = image
    ? '<img src="' + escapeHtml(image) + '" alt="' + escapeHtml(item.name || 'Added product') + '">'
    : '<div class="myra-added-placeholder">MYRA &amp; CO.</div>';
  document.getElementById('myraAddedName').textContent = item.name || 'Your selected piece';
  document.getElementById('myraAddedVariant').textContent = [item.colour ? 'Colour: ' + item.colour : '', item.size ? 'Size: ' + item.size : '', 'Qty: ' + Number(item.quantity || 1)].filter(Boolean).join(' · ');
  document.getElementById('myraAddedPrice').textContent = money(Number(item.price || 0) * Number(item.quantity || 1));
  document.getElementById('myraAddedCount').textContent = count + (count === 1 ? ' item in bag' : ' items in bag');
  document.getElementById('myraAddedSubtotal').textContent = 'Subtotal ' + money(subtotal);
  lastFocus = document.activeElement;
  backdrop.hidden = false;
  document.body.style.overflow = 'hidden';
  document.getElementById('myraAddedClose').focus();
}
function installAddedBag() {
  if (document.getElementById('myraAddedBackdrop')) return;
  const style = document.createElement('style');
  style.textContent = `
  .myra-added-backdrop{position:fixed;inset:0;z-index:9999;background:rgba(24,20,17,.48);display:flex;justify-content:center;align-items:flex-start;padding:18px;overflow-y:auto}
  .myra-added-backdrop[hidden]{display:none}
  .myra-added-panel{position:relative;width:min(650px,100%);max-height:calc(100vh - 36px);overflow:auto;background:#fffdf9;color:#33271f;box-shadow:0 20px 65px rgba(0,0,0,.22);padding:26px 28px 30px}
  .myra-added-head{display:flex;align-items:center;justify-content:center;position:relative;border-bottom:1px solid #e7ded4;padding:8px 38px 22px;font:26px Georgia,serif;text-align:center}
  .myra-added-close{position:absolute;right:0;top:0;border:0;background:transparent;color:#33271f;font-size:31px;line-height:1;cursor:pointer;padding:0 5px}
  .myra-added-success{font-size:10px;letter-spacing:1.8px;color:#806c5d;text-align:center;margin:20px 0 15px}
  .myra-added-product{display:grid;grid-template-columns:145px minmax(0,1fr);gap:18px;align-items:center;padding:8px 0 20px}
  .myra-added-image{width:145px;height:165px;background:#f0ece7;display:grid;place-items:center;overflow:hidden}
  .myra-added-image img{width:100%;height:100%;object-fit:cover}
  .myra-added-placeholder{font:16px Georgia,serif;letter-spacing:2px;color:#806c5d}
  .myra-added-name{font:20px Georgia,serif;line-height:1.35;margin:0 0 10px}
  .myra-added-variant{font-size:13px;line-height:1.8;color:#806c5d}
  .myra-added-price{font-size:16px;color:#4b3529;margin-top:10px}
  .myra-added-summary{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:14px 0 18px;font-size:13px}
  .myra-added-view{display:block;width:100%;padding:16px 18px;background:#4b3529;color:white;text-align:center;text-decoration:none;font-size:11px;letter-spacing:1.7px}
  .myra-added-continue{display:block;margin:15px auto 0;border:0;background:transparent;color:#4b3529;text-decoration:underline;text-underline-offset:4px;font-size:11px;cursor:pointer}
  @media(max-width:520px){.myra-added-backdrop{padding:0;align-items:stretch}.myra-added-panel{width:100%;max-height:100dvh;padding:22px 18px 28px}.myra-added-head{font-size:23px;padding-bottom:18px}.myra-added-product{grid-template-columns:112px minmax(0,1fr);gap:13px}.myra-added-image{width:112px;height:136px}.myra-added-name{font-size:17px}.myra-added-variant{font-size:12px}}
  `;
  document.head.appendChild(style);
  const backdrop = document.createElement('div');
  backdrop.id = 'myraAddedBackdrop';
  backdrop.className = 'myra-added-backdrop';
  backdrop.hidden = true;
  backdrop.innerHTML = `
    <section class="myra-added-panel" role="dialog" aria-modal="true" aria-labelledby="myraAddedTitle">
      <header class="myra-added-head"><span id="myraAddedTitle">Added to bag</span><button id="myraAddedClose" class="myra-added-close" type="button" aria-label="Close">×</button></header>
      <p class="myra-added-success">YOUR PIECE IS IN YOUR BAG</p>
      <div class="myra-added-product">
        <div id="myraAddedImage" class="myra-added-image"></div>
        <div><h2 id="myraAddedName" class="myra-added-name"></h2><div id="myraAddedVariant" class="myra-added-variant"></div><div id="myraAddedPrice" class="myra-added-price"></div></div>
      </div>
      <div class="myra-added-summary"><span id="myraAddedCount"></span><strong id="myraAddedSubtotal"></strong></div>
      <a class="myra-added-view" href="cart.html">VIEW BAG &amp; CHECKOUT</a>
      <button id="myraAddedContinue" class="myra-added-continue" type="button">Continue shopping</button>
    </section>`;
  document.body.appendChild(backdrop);
  document.getElementById('myraAddedClose').addEventListener('click', closeAddedBag);
  document.getElementById('myraAddedContinue').addEventListener('click', closeAddedBag);
  backdrop.addEventListener('click', event => { if (event.target === backdrop) closeAddedBag(); });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !backdrop.hidden) closeAddedBag();
  });
}
installAddedBag();
window.addEventListener('myraCartItemAdded', event => openAddedBag(event.detail?.item));
