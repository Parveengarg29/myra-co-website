import { supabase } from './supabase-client.js';

(() => {
  if (window.__myraAnalyticsStarted) return;
  window.__myraAnalyticsStarted = true;

  const path = window.location.pathname || '/';
  if (path === '/admin.html' || /bot|crawler|spider|preview|headless/i.test(navigator.userAgent || '')) return;

  function makeId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
      const random = Math.random() * 16 | 0;
      return (char === 'x' ? random : (random & 0x3 | 0x8)).toString(16);
    });
  }

  function getStoredId(storage, key) {
    try {
      let value = storage.getItem(key);
      if (!value || !/^[0-9a-f-]{36}$/i.test(value)) {
        value = makeId();
        storage.setItem(key, value);
      }
      return value;
    } catch {
      return makeId();
    }
  }

  function classifySource(referrerHost, utmSource) {
    const hint = (String(utmSource || '') + ' ' + String(referrerHost || '')).toLowerCase();
    if (/instagram|l\.instagram/.test(hint)) return 'instagram';
    if (/facebook|fb\.com|l\.facebook/.test(hint)) return 'facebook';
    if (/tiktok/.test(hint)) return 'tiktok';
    if (/google|youtube/.test(hint)) return 'google';
    if (/bing/.test(hint)) return 'bing';
    if (/pinterest/.test(hint)) return 'pinterest';
    if (/email|newsletter|mailchimp/.test(hint)) return 'email';
    if (!referrerHost && !utmSource) return 'direct';
    return 'other';
  }

  function getDeviceType() {
    const agent = String(navigator.userAgent || '').toLowerCase();
    if (/ipad|tablet|kindle|silk|playbook/.test(agent)) return 'tablet';
    if (/mobi|iphone|ipod|android.*mobile|windows phone/.test(agent)) return 'mobile';
    if (agent) return 'desktop';
    return 'unknown';
  }

  function trackPageView() {
    const visitorId = getStoredId(window.localStorage, 'myraAnalyticsVisitor');
    const sessionId = getStoredId(window.sessionStorage, 'myraAnalyticsSession');
    let referrerHost = '';

    try {
      if (document.referrer) {
        const referrer = new URL(document.referrer);
        if (referrer.origin !== window.location.origin) {
          referrerHost = referrer.hostname.replace(/^www\./i, '').slice(0, 160);
        }
      }
    } catch {}

    const params = new URLSearchParams(window.location.search);
    const utmSource = (params.get('utm_source') || '').slice(0, 100);
    const productId = path.endsWith('/product.html') ? params.get('id') : '';
    const pagePath = path + (productId && /^\d+$/.test(productId) ? '?id=' + productId : '');
    const heading = document.querySelector('#productName')?.textContent?.trim();
    const pageTitle = String(heading || document.title || path).trim().slice(0, 160) || path;

    void supabase.from('website_analytics_events').insert({
      visitor_id: visitorId,
      session_id: sessionId,
      page_path: pagePath.slice(0, 220),
      page_title: pageTitle,
      traffic_source: classifySource(referrerHost, utmSource),
      referrer_host: referrerHost,
      device_type: getDeviceType()
    }).then(({ error }) => {
      if (error) console.warn('MYRA & CO. visit analytics could not be recorded:', error.message);
    }).catch(error => {
      console.warn('MYRA & CO. visit analytics could not be recorded:', error);
    });
  }

  const startTracking = () => window.setTimeout(trackPageView, 900);
  if (document.readyState === 'complete') startTracking();
  else window.addEventListener('load', startTracking, { once: true });
})();
