'use strict';

/**
 * TikTok ads window (Creative Center Top Ads / commercial Ad Library).
 * The real site is shown as-is; every ad video gets a "تحميل" button under it
 * that queues the creative's direct media URL in MediaGrab's normal downloads
 * (same channel the Facebook Ad Library uses).
 * No innerHTML anywhere: TikTok pages enforce Trusted Types.
 */

const { ipcRenderer, webFrame } = require('electron');
const bar = require('./embed/bar.js');
const { svgIcon } = require('./preload-icons.js');
const initSave = require('./embed/save-ui.js');

(function () {
  const save = initSave({ platform: 'tiktokads', folder: () => folder() });
  const done = new Set();

  function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h).toString(36); }

  function videoSrc(v) {
    const s = (v.querySelector('source') && v.querySelector('source').src) || v.currentSrc || v.src || '';
    return /^https?:/i.test(s) ? s : '';
  }

  function urlFolder() {
    try { const u = new URL(location.href); return (u.searchParams.get('keyword') || u.searchParams.get('adv_name') || '').trim(); } catch (e) { return ''; }
  }
  let chosen = null, baseDir = '';
  function folder() { return (chosen !== null ? chosen : urlFolder()).trim(); }

  // One slim message under our toolbar (never over it or the page's own header), one at a time, newer replaces older.
  function toast(msg, bg) {
    const bad = bg === '#b91c1c';
    let t = document.getElementById('mg-msg');
    if (!t) { t = document.createElement('div'); t.id = 'mg-msg'; t.setAttribute('data-toast-host', ''); t.setAttribute('role', 'status'); (document.body || document.documentElement).appendChild(t); }
    const tb = document.getElementById('mg-toolbar');
    const top = (tb ? Math.round(tb.getBoundingClientRect().bottom) : 0) + 6;
    t.style.cssText = 'position:fixed;top:' + top + 'px;left:50%;transform:translateX(-50%);z-index:2147483646;max-width:min(420px,calc(100vw - 24px));background:#fff;color:#17161a;'
      + 'padding:5px 14px;border-radius:999px;font:600 13px/1.5 \'Segoe UI\',system-ui,Tahoma,sans-serif;box-shadow:0 6px 20px -6px rgba(0,0,0,.28);direction:rtl;pointer-events:none;'
      + 'border:1px solid #d6d2c9;border-inline-start:3px solid ' + (bad ? '#bf352e' : '#087269') + ';display:block;';
    t.textContent = msg;
    clearTimeout(t._h); t._h = setTimeout(() => { t.style.display = 'none'; }, 2400);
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
  function pin(id, find, onClick, readSave) {
    let e = bars.get(id);
    if (!e) {
      const el = document.createElement('div');
      el.className = 'mg-tt-bar'; el.setAttribute('data-id', id);
      el.style.cssText = 'position:absolute;display:none;box-sizing:border-box;direction:rtl;pointer-events:auto;';
      const dl = document.createElement('button');
      styleDl(dl, done.has(id));
      dl.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); onClick(dl); }, true);
      el.appendChild(dl);
      if (readSave) { const s = save.tile('video:' + id, readSave); s.style.cssText = 'position:static;flex:none;margin-inline-start:6px;'; el.appendChild(s); }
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
    const uz = unzoom();
    for (const [id, e] of bars) {
      if (e.dl.style.zoom !== uz) for (const c of e.el.children) c.style.zoom = uz;
      if (!e.anchor || !e.anchor.isConnected) { try { e.anchor = e.find(); } catch (x) { e.anchor = null; } }
      const r = e.anchor && e.anchor.getBoundingClientRect();
      const top = barH();
      if (!r || r.width < 60 || r.height < 60 || r.top + 8 < top || r.top > innerHeight || r.right < 0 || r.left > innerWidth) { e.el.style.display = 'none'; continue; }
      e.el.style.display = 'flex';
      e.el.style.left = Math.round(r.left + 8) + 'px';
      e.el.style.top = Math.round(r.top + 8) + 'px';
      e.el.style.width = Math.min(120, Math.max(80, r.width - 16)) + (e.el.children.length > 1 ? 36 : 0) + 'px';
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
    dl.replaceChildren(svgIcon(isDone ? 'check' : 'download', 15), document.createTextNode(isDone ? 'اتنزّل' : 'نزّل'));
    dl.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;gap:0;flex:1;height:30px;padding:0 12px;border-radius:999px;font:700 13px \'Segoe UI\',system-ui,Tahoma;cursor:pointer;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.2);border:0;'
      + (isDone ? 'background:#f0eee9;color:#47444d' : 'background:#087269;color:#fff');
  }

  async function downloadAd(id, href, btn) {
    btn.replaceChildren(document.createTextNode('…'));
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
    }, (dl) => downloadAd(id, a.href, dl), () => {
      const bg = [...card.querySelectorAll('*')].map((e) => /^url\("(https:[^"]+)/.exec(getComputedStyle(e).backgroundImage)).find(Boolean);
      const img = card.querySelector('img');
      const about = (card.innerText || '').split('\n').map((t) => t.trim()).filter(Boolean).slice(0, 2).filter((t) => !/^\d/.test(t)).join(' · ');
      return { type: 'video', key: id, url: a.href.split(/[?#]/)[0], name: about, author: '', thumbs: [(bg && bg[1]) || '', (img && (img.currentSrc || img.src)) || ''] };
    });
  }

  // ── The same toolbar as every other site window ──────────────────────────
  function barH() { const t = document.getElementById('mg-toolbar'); return t ? Math.round(t.getBoundingClientRect().height) : 0; }
  // The window renders the site at 70% so its grid fits; our toolbar and pills stay full size.
  function unzoom() { let z = 1; try { z = webFrame.getZoomFactor() || 1; } catch (e) { /* no webFrame */ } return z === 1 ? '' : String(1 / z); }
  let armed = 0;
  function pending() { return [...bars.entries()].filter(([id, e]) => !done.has(id) && e.el.style.display !== 'none'); }
  function refreshMain() {
    const n = pending().length;
    if (!n) return bar.setMain(bars.size ? 'كل الظاهر نزل' : 'نزّل الظاهر', false);
    if (armed && Date.now() - armed < 4000 && n >= 10) return bar.setMain('متأكد؟ دوس تاني (' + n + ')', true);
    armed = 0;
    bar.setMain('نزّل الظاهر (' + n + ')', true, 'كل إعلان ظاهر على الشاشة ومانزلش قبل كده');
  }
  async function runMain() {
    const list = pending();
    if (!list.length) return;
    if (list.length >= 10 && !(armed && Date.now() - armed < 4000)) { armed = Date.now(); refreshMain(); setTimeout(refreshMain, 4100); return; }
    armed = 0;
    for (const [, e] of list) { e.dl.click(); await new Promise((r) => setTimeout(r, 350)); }
    refreshMain();
  }
  function injectToolbar() {
    if (document.getElementById('mg-toolbar') || !document.body) return;
    bar.injectStyle();
    const el = bar.build({
      folder: urlFolder(),
      onFolder: (n) => { chosen = n; bar.setPath([baseDir, n].filter(Boolean).join('\\')); },
      onOpenFolder: () => ipcRenderer.invoke('embed:openFolder', folder()),
      main: runMain,
      menu: [
        { icon: 'stop', label: 'وقّف التحميلات', onClick: async () => {
          try { const r = await ipcRenderer.invoke('embed:stopAll'); toast('وقفنا ' + ((r && r.cancelled) || 0) + ' تحميل'); } catch (e) { console.error('[ttads] stopAll', e && e.message); }
        } },
      ],
      onBack: () => { try { history.back(); } catch (e) { /* no history */ } },
      onClose: () => ipcRenderer.invoke('embed:close').catch(() => {}),
    });
    document.body.appendChild(el);
    save.startFolder();
    const theme = () => ipcRenderer.invoke('embed:theme').then((t) => bar.setDark(t === 'dark')).catch(() => {});
    theme(); setInterval(theme, 4000);
    ipcRenderer.invoke('embed:baseDir').then((b) => { baseDir = b || ''; bar.setPath([baseDir, folder()].filter(Boolean).join('\\')); }).catch(() => {});
  }
  // The site's fixed/sticky header slides under our bar instead of behind it.
  function pushPageDown() {
    const h = barH();
    if (!h || !document.body) return;
    if (document.body.style.paddingTop !== h + 'px') document.body.style.paddingTop = h + 'px';
    for (const el of document.querySelectorAll('header,div,nav')) {
      if (el.id === 'mg-toolbar' || el.closest('#mg-toolbar')) continue;
      const cs = getComputedStyle(el);
      if ((cs.position !== 'fixed' && cs.position !== 'sticky') || el.offsetHeight < 30) continue;
      if (el.dataset.mgTop == null) {
        const t = parseFloat(cs.top);
        if (!(t >= 0 && t < h)) continue;
        el.dataset.mgTop = String(t);
      }
      const want = (parseFloat(el.dataset.mgTop) + h) + 'px';
      if (el.style.top !== want) el.style.top = want;
    }
  }

  function tick() {
    try {
      injectToolbar();
      const t = document.getElementById('mg-toolbar'); const uz = unzoom();
      if (t && t.style.zoom !== uz) t.style.zoom = uz;
      pushPageDown();
      gen++;
      const cc = document.querySelectorAll('a[href*="/creativecenter/topads/"]');
      cc.forEach(injectCc);
      // On Creative Center the card links already cover every ad; its preview <video>s would duplicate them.
      if (!cc.length) document.querySelectorAll('video').forEach(inject);
      sweep(); reposition(); // position first, so the count below sees every visible pill
      refreshMain();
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
