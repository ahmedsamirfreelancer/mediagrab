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
    if (!t) { t = document.createElement('div'); t.id = 'mg-tt-toast'; t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483647;color:#f6f5f1;padding:11px 16px;border-radius:12px;font:600 13px/1.4 \'Segoe UI\',system-ui,Tahoma;direction:rtl;box-shadow:0 18px 40px -12px rgba(0,0,0,.5)'; document.documentElement.appendChild(t); }
    t.style.background = '#17161a'; t.style.borderInlineStart = '3px solid ' + (bg === '#b91c1c' ? '#f08a82' : '#35c3b4'); t.textContent = msg; t.style.display = 'block';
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

  /* ── overlay layer ────────────────────────────────────────────────────────
   * TikTok lays its cards out in a flex/grid row, so ANY element we put inside
   * the page can become a grid item and shrink the card next to it. Nothing is
   * injected into the page's layout: all buttons live in ONE fixed layer on the
   * document root and are pinned (by getBoundingClientRect) over each card's media. */
  const bars = new Map(); // id -> { el, dl, find, anchor, seen }
  let layer = null, gen = 0, raf = 0;

  function ensureLayer() {
    if (layer && layer.isConnected) return layer;
    layer = document.createElement('div');
    layer.id = 'mg-tt-layer';
    layer.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:visible;z-index:1;pointer-events:none;';
    document.documentElement.appendChild(layer);
    return layer;
  }

  // find(): returns the element whose box the button hugs; onClick(dl) does the download.
  function pin(id, find, onClick) {
    let e = bars.get(id);
    if (!e) {
      const el = document.createElement('div');
      el.className = 'mg-tt-bar'; el.setAttribute('data-id', id);
      el.style.cssText = 'position:absolute;display:none;box-sizing:border-box;direction:rtl;pointer-events:auto;';
      const dl = document.createElement('button');
      styleDl(dl, done.has(id));
      dl.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onClick(dl); }, true);
      el.appendChild(dl);
      ensureLayer().appendChild(el);
      e = { el, dl, find, anchor: null, seen: gen };
      bars.set(id, e);
    }
    e.find = find; e.seen = gen;
  }

  // TikTok's own pop-ups (promo / sign-up masks) must cover our buttons, not the other way round.
  function modalOpen() {
    for (const e of document.querySelectorAll('[class*="mask"],[class*="modal"],[role="dialog"]')) {
      const cs = getComputedStyle(e);
      if (cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = e.getBoundingClientRect();
      if (r.width > innerWidth * 0.5 && r.height > innerHeight * 0.5) return true;
    }
    return false;
  }

  function reposition() {
    raf = 0;
    if (layer) layer.style.display = modalOpen() ? 'none' : '';
    for (const [id, e] of bars) {
      if (!e.anchor || !e.anchor.isConnected) { try { e.anchor = e.find(); } catch (x) { e.anchor = null; } }
      const r = e.anchor && e.anchor.getBoundingClientRect();
      if (!r || r.width < 60 || r.height < 60 || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) { e.el.style.display = 'none'; continue; }
      e.el.style.display = 'flex';
      e.el.style.left = Math.round(r.left + 8) + 'px';
      e.el.style.top = Math.round(r.top + 8) + 'px';
      e.el.style.width = Math.min(120, Math.max(80, r.width - 16)) + 'px';
    }
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(reposition); }
  addEventListener('scroll', schedule, true);
  addEventListener('resize', schedule);
  setInterval(schedule, 300);

  function sweep() {
    for (const [id, e] of bars) if (e.seen !== gen) { e.el.remove(); bars.delete(id); }
  }

  // Generic pages (commercial Ad Library): one button per playing ad video.
  function inject(v) {
    const src = videoSrc(v);
    if (!src) return;
    const id = hash(src.split('?')[0]);
    pin(id, () => v, (dl) => {
      const cur = videoSrc(v) || src;
      ipcRenderer.send('fb-adlib:download', { folder: folder(), items: [{ id, kind: 'video', downloadUrl: cur, advertiser: 'tiktok-ads', title: 'tiktok_ad_' + id }] });
      done.add(id); styleDl(dl, true);
      toast('ضفنا الإعلان للطابور');
    });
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

  // Same calm pill as the Facebook library strip: teal, neutral once queued.
  function styleDl(dl, isDone) {
    dl.textContent = isDone ? '✓ اتنزّل' : '⬇ نزّل';
    dl.style.cssText = 'flex:1;height:30px;border-radius:999px;font:700 13px \'Segoe UI\',system-ui,Tahoma;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.2);border:0;'
      + (isDone ? 'background:#f0eee9;color:#47444d' : 'background:#0a7d74;color:#fff');
  }

  async function downloadAd(id, href, btn) {
    btn.textContent = '...';
    try {
      const html = await (await fetch(href, { credentials: 'include' })).text();
      const url = parseVideoUrl(html);
      if (!url) { styleDl(btn, false); toast('\u0645\u0641\u064a\u0634 \u0641\u064a\u062f\u064a\u0648 \u0644\u0644\u0625\u0639\u0644\u0627\u0646 \u062f\u0647', '#b91c1c'); return; }
      ipcRenderer.send('fb-adlib:download', { folder: folder(), items: [{ id, kind: 'video', downloadUrl: url, advertiser: 'tiktok-ads', title: 'tiktok_ad_' + id }] });
      done.add(id); styleDl(btn, true);
      toast('\u0636\u0641\u0646\u0627 \u0627\u0644\u0625\u0639\u0644\u0627\u0646 \u0644\u0644\u0637\u0627\u0628\u0648\u0631');
    } catch (e) {
      console.warn('[ttads] download failed', e && e.message);
      styleDl(btn, false); toast('\u0645\u0642\u062f\u0631\u062a\u0634 \u0623\u062d\u0645\u0651\u0644 \u0627\u0644\u0625\u0639\u0644\u0627\u0646', '#b91c1c');
    }
  }

  // Creative Center: pin over the card's tall media box (first big box inside the card).
  function injectCc(a) {
    const m = AD_HREF.exec(a.getAttribute('href') || '');
    if (!m) return;
    const id = m[1];
    const card = a.closest('[class*="cardWrapper"]') || a.parentElement;
    if (!card) return;
    pin(id, () => {
      for (const d of card.querySelectorAll('div')) { const r = d.getBoundingClientRect(); if (r.width > 100 && r.height > 150) return d; }
      return a;
    }, (dl) => downloadAd(id, a.href, dl));
  }

  function tick() {
    try {
      gen++;
      const cc = document.querySelectorAll('a[href*="/creativecenter/topads/"]');
      cc.forEach(injectCc);
      // On Creative Center the card links already cover every ad; its preview <video>s would duplicate them.
      if (!cc.length) document.querySelectorAll('video').forEach(inject);
      sweep(); schedule();
    } catch (e) { console.warn('[ttads] tick', e && e.message); }
  }
  setInterval(tick, 1500);

  // ── Filters chosen in MediaGrab's own tab ──────────────────────────────────
  // The Creative Center keeps only period/region in its URL, so the other filters
  // (objective · likes · sort · language) are applied by clicking the site's own
  // controls by their visible label. Passed in the URL hash: #mg=objective:Conversions|like:...
  function readFilters() {
    try {
      const m = /[#&]mg=([^&]*)/.exec(location.hash);
      if (m) sessionStorage.setItem('mgTtFilters', decodeURIComponent(m[1]));
      const raw = sessionStorage.getItem('mgTtFilters') || '';
      const out = {};
      raw.split('|').forEach((p) => { const i = p.indexOf(':'); if (i > 0) out[p.slice(0, i)] = p.slice(i + 1); });
      return out;
    } catch (e) { return {}; }
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function fire(el) {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2, button: 0 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new (t.indexOf('pointer') === 0 ? PointerEvent : MouseEvent)(t, o)));
  }
  function byText(t) {
    const all = Array.from(document.querySelectorAll('body *')).filter((e) => e.offsetHeight > 0 && e.innerText && e.innerText.trim() === t);
    all.sort((a, b) => a.getBoundingClientRect().y - b.getBoundingClientRect().y);
    return all[0] || null;
  }
  async function pick(label, option) {
    const t = byText(label); if (!t) return false;
    fire(t); await sleep(900);
    const o = byText(option); if (!o) { console.warn('[ttads] filter option missing:', option); fire(document.body); return false; }
    fire(o); await sleep(900);
    const away = byText('Top Ads Dashboard') || document.body;
    fire(away); await sleep(1200);
    return true;
  }
  async function applyFilters() {
    if (!/\/inspiration\/topads\//.test(location.pathname)) return;
    const f = readFilters();
    if (!Object.keys(f).length || sessionStorage.getItem('mgTtApplied') === location.search + JSON.stringify(f)) return;
    for (let i = 0; i < 50 && !byText('Objective') && !byText('Likes'); i++) await sleep(800);
    await sleep(1200);
    document.querySelectorAll('[class*=close]').forEach((e) => { try { e.click(); } catch (x) { /* popup already gone */ } });
    await sleep(500);
    if (f.objective) await pick('Objective', f.objective);
    if (f.like) await pick('Likes', f.like);
    if (f.lang) await pick('Ad Language', f.lang);
    if (f.sort && f.sort !== 'For You') { const s = byText(f.sort); if (s) fire(s); }
    sessionStorage.setItem('mgTtApplied', location.search + JSON.stringify(f));
  }
  // ── Keep the filters the user picked ───────────────────────────────────────
  // The Creative Center sometimes re-renders its filter bar by itself (a data refresh,
  // a login/session check, a resize) and drops every selection back to the placeholder.
  // We remember what was chosen (also across windows) and put it back when the reset
  // did not come from a click/keystroke of the user.
  const SEL_LABELS = ['Region', 'Industry', 'Objective', 'Ad Language', 'Ad Format', 'Likes'];
  const slots = {};
  let lastUser = 0, busy = false;
  ['pointerdown', 'keydown', 'wheel', 'scroll'].forEach((t) => addEventListener(t, (e) => { if (e.isTrusted) lastUser = Date.now(); }, true));
  function loadSel() { try { return JSON.parse(localStorage.getItem('mgTtSel') || '{}'); } catch (e) { return {}; } }
  function saveSel(o) { try { localStorage.setItem('mgTtSel', JSON.stringify(o)); } catch (e) { /* storage full */ } }
  function leafAt(x, y) {
    let e = document.elementFromPoint(x, y);
    while (e && e.children.length && e.children.length < 3 && !(e.innerText || '').trim()) e = e.children[0];
    return e;
  }
  function readSlot(label) {
    // the slot is remembered in PAGE coordinates (scrolling must not move it) and
    // re-anchored every time the placeholder itself is visible.
    const t = byText(label);
    if (t) {
      const r = t.getBoundingClientRect();
      if (r.width < 20 || r.height > 80 || r.top + scrollY > 900) return null; // the filter bar sits near the top, not in a card
      slots[label] = { x: r.x + 6, y: r.y + scrollY + r.height / 2, tries: (slots[label] && slots[label].tries) || 0 };
      return { label, value: '' };
    }
    const s = slots[label]; if (!s) return null;
    const vy = s.y - scrollY;
    if (vy < 70 || vy > innerHeight - 20) return null; // scrolled away: unknown
    const e = leafAt(s.x, vy);
    if (!e || e.getBoundingClientRect().height > 80) return null;
    const txt = (e.innerText || '').trim().split(String.fromCharCode(10))[0];
    if (!txt || txt.length > 30) return null; // a popup/overlay is covering it: unknown
    return { label, value: txt };
  }
  async function watchFilters() {
    if (!/\/inspiration\/topads\//.test(location.pathname) || busy || performance.now() < 15000) return; // first 15s: restoreSaved/applyFilters own the bar
    const sel = loadSel();
    let changed = false;
    for (const L of SEL_LABELS) {
      const st = readSlot(L); if (!st) continue;
      if (st.value) { if (sel[L] !== st.value) { sel[L] = st.value; changed = true; } continue; }
      if (!sel[L]) continue;
      if (Date.now() - lastUser < 4000) { delete sel[L]; changed = true; continue; } // the user cleared it on purpose
      // reset we did not cause ⇒ put it back (max 3 tries per filter)
      slots[L].tries = (slots[L].tries || 0) + 1;
      if (slots[L].tries > 3) { delete sel[L]; changed = true; continue; }
      busy = true;
      console.warn('[ttads] filter reset by the page, restoring', L, sel[L]);
      try {
        document.querySelectorAll('[class*=close]').forEach((e) => { try { e.click(); } catch (x) { /* popup already gone */ } });
        await sleep(500); await pick(L, sel[L]);
      } catch (e) { /* page changed under us */ }
      await sleep(1500); busy = false;
    }
    if (changed) saveSel(sel);
  }
  setInterval(() => { watchFilters().catch(() => { busy = false; }); }, 1000);

  // Open with the last filters used when the tab did not ask for specific ones.
  async function restoreSaved() {
    if (!/\/inspiration\/topads\//.test(location.pathname) || /[#&]mg=/.test(location.hash)) return;
    const sel = loadSel(); if (!Object.keys(sel).length) return;
    for (let i = 0; i < 50 && !byText('Objective') && !byText('Likes'); i++) await sleep(800);
    await sleep(2500);
    busy = true;
    try {
      document.querySelectorAll('[class*=close]').forEach((e) => { try { e.click(); } catch (x) { /* popup already gone */ } });
      await sleep(500);
      for (const L of SEL_LABELS) if (sel[L] && byText(L)) await pick(L, sel[L]);
    } finally { busy = false; }
  }

  applyFilters().then(restoreSaved).catch((e) => { busy = false; console.warn('[ttads] filters', e && e.message); });
})();
