'use strict';

/**
 * TikTok ads window (Creative Center Top Ads / commercial Ad Library).
 * The real site is shown as-is; every ad video gets a "تحميل" button under it
 * that queues the creative's direct media URL in MediaGrab's normal downloads
 * (same channel the Facebook Ad Library uses).
 * No innerHTML anywhere: TikTok pages enforce Trusted Types.
 */

const { ipcRenderer } = require('electron');

(function () {
  const FLAG = 'mgTtAd';
  const done = new Set();

  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h).toString(36); }

  function videoSrc(v) {
    const s = (v.querySelector('source') && v.querySelector('source').src) || v.currentSrc || v.src || '';
    return /^https?:/i.test(s) ? s : '';
  }

  function folder() {
    try { const u = new URL(location.href); return (u.searchParams.get('keyword') || u.searchParams.get('adv_name') || '').trim(); } catch (e) { return ''; }
  }

  function toast(msg, bg) {
    let t = document.getElementById('mg-tt-toast');
    if (!t) { t = document.createElement('div'); t.id = 'mg-tt-toast'; t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483647;color:#fff;padding:10px 16px;border-radius:10px;font:600 14px system-ui,Tahoma;direction:rtl'; document.documentElement.appendChild(t); }
    t.style.background = bg || '#16a34a'; t.textContent = msg; t.style.display = 'block';
    clearTimeout(t._h); t._h = setTimeout(() => { t.style.display = 'none'; }, 2500);
  }

  // Smallest ancestor that is a whole ad card (video + some text, not the whole grid).
  function cardOf(v) {
    let el = v, best = v.parentElement;
    for (let i = 0; i < 8 && el.parentElement; i++) {
      el = el.parentElement;
      const w = el.offsetWidth || 0;
      if (w > 640) break;
      if (w >= 160) best = el;
      if (el.querySelectorAll('video').length > 1) break;
    }
    return best;
  }

  function inject(v) {
    const src = videoSrc(v);
    if (!src) return;
    const id = hash(src.split('?')[0]);
    const card = cardOf(v);
    if (!card || card.querySelector(':scope > .mg-tt-bar[data-id="' + id + '"]')) return;
    card.querySelectorAll(':scope > .mg-tt-bar').forEach((b) => b.remove());
    const bar = document.createElement('div');
    bar.className = 'mg-tt-bar'; bar.setAttribute('data-id', id);
    bar.style.cssText = 'display:flex;gap:6px;padding:8px;width:100%;box-sizing:border-box;direction:rtl;position:relative;z-index:5';
    const dl = document.createElement('button');
    dl.textContent = done.has(id) ? '✓ في الطابور' : '⬇ تحميل';
    dl.style.cssText = 'flex:1;height:36px;border:0;border-radius:8px;background:' + (done.has(id) ? '#16a34a' : '#2257c4') + ';color:#fff;font:700 14px system-ui,Tahoma;cursor:pointer';
    dl.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const cur = videoSrc(v) || src;
      ipcRenderer.send('fb-adlib:download', { folder: folder(), items: [{ id, kind: 'video', downloadUrl: cur, advertiser: 'tiktok-ads', title: 'tiktok_ad_' + id }] });
      done.add(id); dl.textContent = '✓ في الطابور'; dl.style.background = '#16a34a';
      toast('ضفنا الإعلان للطابور');
    }, true);
    bar.appendChild(dl);
    card.appendChild(bar);
  }

  /* Creative Center: each Top Ads card links to /topads/<id>; that page's HTML
   * carries "videoUrl":{"1080p":...,"720p":...}. We read it on click. */
  const AD_HREF = /\/creativecenter\/topads\/(\d+)/;
  const QUALITY = ['1080p', '720p', '540p', '480p', '360p'];

  function parseVideoUrl(html) {
    const m = /"videoUrl":(\{[^}]*\})/.exec(html);
    if (!m) return '';
    let o = {};
    try { o = JSON.parse(m[1]); } catch (e) { return ''; }
    for (const q of QUALITY) if (o[q]) return o[q];
    const k = Object.keys(o)[0];
    return k ? o[k] : '';
  }

  async function downloadAd(id, href, btn) {
    btn.textContent = '...';
    try {
      const html = await (await fetch(href, { credentials: 'include' })).text();
      const url = parseVideoUrl(html);
      if (!url) { btn.textContent = '\u2b07 \u062a\u062d\u0645\u064a\u0644'; toast('\u0645\u0641\u064a\u0634 \u0641\u064a\u062f\u064a\u0648 \u0644\u0644\u0625\u0639\u0644\u0627\u0646 \u062f\u0647', '#b91c1c'); return; }
      ipcRenderer.send('fb-adlib:download', { folder: folder(), items: [{ id, kind: 'video', downloadUrl: url, advertiser: 'tiktok-ads', title: 'tiktok_ad_' + id }] });
      done.add(id); btn.textContent = '\u2713 \u0641\u064a \u0627\u0644\u0637\u0627\u0628\u0648\u0631'; btn.style.background = '#16a34a';
      toast('\u0636\u0641\u0646\u0627 \u0627\u0644\u0625\u0639\u0644\u0627\u0646 \u0644\u0644\u0637\u0627\u0628\u0648\u0631');
    } catch (e) {
      console.warn('[ttads] download failed', e && e.message);
      btn.textContent = '\u2b07 \u062a\u062d\u0645\u064a\u0644'; toast('\u0645\u0642\u062f\u0631\u062a\u0634 \u0623\u062d\u0645\u0651\u0644 \u0627\u0644\u0625\u0639\u0644\u0627\u0646', '#b91c1c');
    }
  }

  function injectCc(a) {
    const m = AD_HREF.exec(a.getAttribute('href') || '');
    if (!m) return;
    const id = m[1];
    const card = a.closest('[class*="cardWrapper"]') || a.parentElement;
    if (!card) return;
    // The card sits in a wide flex row: pin the bar over the card's top edge (no layout change).
    if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
    let bar = card.querySelector(':scope > .mg-tt-bar[data-id="' + id + '"]');
    // Pin to the top-left corner of the card's media block (first tall box in the card).
    const place = (b) => {
      const cr = card.getBoundingClientRect();
      let t = null;
      for (const d of card.querySelectorAll('div')) { const r = d.getBoundingClientRect(); if (r.width > 100 && r.height > 150) { t = r; break; } }
      const r = t || a.getBoundingClientRect();
      b.style.left = (r.left - cr.left + 8) + 'px'; b.style.top = (r.top - cr.top + 8) + 'px';
      b.style.width = Math.min(120, Math.max(80, r.width - 16)) + 'px';
    };
    if (bar) { place(bar); return; }
    card.querySelectorAll(':scope > .mg-tt-bar').forEach((b) => b.remove());
    bar = document.createElement('div');
    bar.className = 'mg-tt-bar'; bar.setAttribute('data-id', id);
    bar.style.cssText = 'display:flex;position:absolute;box-sizing:border-box;direction:rtl;z-index:5';
    place(bar);
    const dl = document.createElement('button');
    dl.textContent = done.has(id) ? '\u2713 \u0641\u064a \u0627\u0644\u0637\u0627\u0628\u0648\u0631' : '\u2b07 \u062a\u062d\u0645\u064a\u0644';
    dl.style.cssText = 'flex:1;height:34px;border:0;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.35);background:' + (done.has(id) ? '#16a34a' : '#2257c4') + ';color:#fff;font:700 14px system-ui,Tahoma;cursor:pointer';
    dl.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); downloadAd(id, a.href, dl); }, true);
    bar.appendChild(dl);
    card.appendChild(bar);
  }

  function tick() {
    try {
      document.querySelectorAll('a[href*="/creativecenter/topads/"]').forEach(injectCc);
      document.querySelectorAll('video').forEach(inject);
    } catch (e) { console.warn('[ttads] tick', e && e.message); }
  }
  setInterval(tick, 1500);
})();
