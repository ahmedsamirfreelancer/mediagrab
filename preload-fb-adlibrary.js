/**
 * Preload injected into the embedded Facebook AD LIBRARY window
 * (facebook.com/ads/library). This is the "spy tool" surface: a clean MediaGrab
 * toolbar + per-ad-card actions (download the creative, copy the ad text, copy
 * the landing-page link, open all ads from the same advertiser).
 *
 * Unlike preload-facebook-embed.js (which keys off video URL shapes in the
 * normal video search), the Ad Library has its own card layout. Facebook's DOM
 * classes are obfuscated, so we anchor on the STABLE "Library ID" label that
 * every ad card carries, then walk up to the card container and pull the
 * creative (<video>/<img>), the ad copy, and the landing link out of it.
 *
 * The window runs with a DESKTOP user-agent (set in main.js) so we get the grid
 * layout, not the mobile single-column one.
 *
 * Downloads are forwarded to the main window's normal queue via the dedicated
 * 'fb-adlib:download' channel; bookkeeping (downloaded marks, folder, stop)
 * reuses the existing 'embed:*' handlers since the platform is still FB.
 */
const { ipcRenderer, webFrame } = require('electron');
const { setLabel, svgIcon } = require('./preload-icons.js');
const bar = require('./embed/bar.js');
const initSave = require('./embed/save-ui.js');
const { accountOf } = require('./embed/saved-links.js');

(function () {
  const CARD_FLAG = 'mgAdCard';        // dataset flag marking a processed card
  const LIB_RE = /(?:Library ID|معرّف المكتبة|معرف المكتبة)\s*:?\s*(\d{5,})/i;

  let defaultFolder = '';
  let baseDir = '';
  let downloadedSet = new Set();
  const save = initSave({ platform: 'adlibrary', folder: currentFolder });

  /* ── small helpers ─────────────────────────────────────────────────────── */

  function currentFolder() {
    const el = document.getElementById('mg-folder');
    return ((el && el.value) || defaultFolder || '').trim();
  }

  function btnStyle(bg) {
    return 'background:' + bg + ';color:#fff;border:none;border-radius:8px;padding:7px 13px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;';
  }

  function chip(bg) {
    const ink = bg === '#f4f3ef' ? '#1c1b19' : '#fff';
    return 'display:flex;align-items:center;justify-content:center;gap:4px;min-width:0;min-height:32px;background:' + bg + ';color:' + ink
      + ';border:none;border-radius:6px;padding:4px 6px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;overflow:hidden;';
  }

  function copyText(text) {
    if (!text) return false;
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch { return false; }
  }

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

  // Decode a Facebook l.php redirect (l.facebook.com/l.php?u=ENCODED) to the
  // real landing URL. Pass-through for already-direct links.
  function realLink(href) {
    if (!href) return '';
    try {
      if (/l\.facebook\.com\/l\.php/i.test(href)) {
        const u = new URL(href).searchParams.get('u');
        if (u) return decodeURIComponent(u);
      }
    } catch {}
    return href;
  }

  /* ── card discovery ────────────────────────────────────────────────────── */

  // Find the smallest sensible ancestor of `node` that looks like a full ad
  // card: it contains the Library-ID text AND a creative (img/video), and isn't
  // so wide that it's actually the whole grid row.
  function cardFromLabel(node) {
    let el = node;
    let best = null;
    for (let i = 0; i < 14 && el && el.parentElement; i++) {
      el = el.parentElement;
      const w = el.offsetWidth || 0;
      if (w > 720) break; // climbed past the column into the row/grid
      const hasMedia = el.querySelector('video, img');
      if (hasMedia && w >= 180 && w <= 700) {
        best = el;
        // The full card also carries the CTA / landing link below the creative —
        // prefer the ancestor that includes it so the landing button works.
        if (el.querySelector('a[href*="l.php"], a[href*="l.facebook.com"]')) return el;
      }
    }
    return best;
  }

  // Walk text nodes to find "Library ID: <n>" occurrences and resolve each to a
  // card element keyed by its library id.
  function findCards() {
    const out = [];
    const seen = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null);
    let n;
    while ((n = walker.nextNode())) {
      const m = (n.nodeValue || '').match(LIB_RE);
      if (!m) continue;
      const id = m[1];
      if (seen.has(id)) continue;
      const card = cardFromLabel(n.parentElement || n);
      if (!card) continue;
      seen.add(id);
      out.push({ id, card });
    }
    return out;
  }

  /* ── creative + text extraction from a card ────────────────────────────── */

  function pickVideoSrc(card) {
    const v = card.querySelector('video');
    if (!v) return '';
    const src = (v.querySelector('source') && v.querySelector('source').src) || v.src || v.currentSrc || '';
    return /^https?:/i.test(src) ? src : ''; // skip blob:/MSE — can't fetch those directly
  }

  function pickImageSrc(card) {
    let best = '', bestArea = 0;
    for (const img of card.querySelectorAll('img')) {
      const w = img.naturalWidth || img.clientWidth || 0;
      const h = img.naturalHeight || img.clientHeight || 0;
      const area = w * h;
      // Skip avatars / tiny icons / platform glyphs.
      if (w < 120 || h < 120) continue;
      const src = img.currentSrc || img.src || '';
      if (!/^https?:/i.test(src)) continue;
      if (area > bestArea) { bestArea = area; best = src; }
    }
    return best;
  }

  // Best-effort: the longest meaningful text block in the card = the ad copy.
  function pickAdText(card) {
    let best = '';
    const SKIP = /Library ID|معرّف المكتبة|Started running|بدأ عرض|Platforms|Sponsored|تمويل|See ad details|See summary|multiple versions|use this creative|Active|Inactive/i;
    for (const el of card.querySelectorAll('div, span')) {
      if (el.children.length > 2) continue;            // leaf-ish only
      const t = (el.innerText || '').trim();
      if (!t || t.length < 25) continue;
      if (SKIP.test(t)) continue;
      if (t.length > best.length) best = t;
    }
    return best;
  }

  // The advertiser's page name (used to re-search the library for that page).
  function pickAdvertiser(card) {
    for (const a of card.querySelectorAll('a[href]')) {
      const href = a.getAttribute('href') || '';
      if (/l\.facebook\.com/i.test(href)) continue;
      if (!/facebook\.com|^\//.test(href)) continue;
      if (a.querySelector('img')) continue;            // avatar link
      const t = (a.innerText || '').trim();
      if (t && t.length >= 2 && t.length <= 60) return { name: t, href };
    }
    return null;
  }

  function pickLanding(card) {
    // 1) Facebook redirect link (l.php?u=…) → decode to the real URL.
    const redir = card.querySelector('a[href*="l.facebook.com/l.php"], a[href*="/l.php?"]');
    if (redir) { const r = realLink(redir.href); if (r) return r; }
    // 2) Any anchor that leaves Facebook (the CTA / displayed domain link).
    for (const x of card.querySelectorAll('a[href^="http"]')) {
      try {
        const h = new URL(x.href).hostname;
        if (!/facebook\.com|fbcdn\.net|instagram\.com/i.test(h)) return x.href;
      } catch {}
    }
    return '';
  }

  // The ad's own page in the Library (lets the user open the exact ad).
  function adPermalink(id) {
    return 'https://www.facebook.com/ads/library/?id=' + id;
  }

  function openExternal(url) {
    if (url) ipcRenderer.invoke('fb-adlib:openExternal', url).catch(() => {});
  }

  function readCard(card, id) {
    const video = pickVideoSrc(card);
    const image = video ? '' : pickImageSrc(card);
    return {
      id,
      kind: video ? 'video' : 'image',
      media: video || image || '',
      text: pickAdText(card),
      landing: pickLanding(card),
      advertiser: pickAdvertiser(card),
    };
  }


  /* ── full-quality media from the page's own data ──────────────────────────
   * The DOM only holds the preview (600px image / SD video). The page's JSON
   * (inline scripts + the GraphQL responses it loads while scrolling) carries
   * video_hd_url / original_image_url per ad_archive_id. A main-world hook
   * parses both and mirrors the result into a hidden node we can read here. */
  const MEDIA_HOOK = '(' + function () {
    if (window.__mgHooked) return; window.__mgHooked = true;
    const store = {};
    let node = null;
    const dec = (v) => { try { return JSON.parse('"' + v + '"'); } catch (e) { return v; } };
    function ingest(text) {
      if (!text || text.indexOf('ad_archive_id') < 0) return;
      const ids = [...text.matchAll(/"ad_archive_id":"(\d+)"/g)];
      let changed = false;
      ids.forEach((m, i) => {
        const chunk = text.slice(m.index, i + 1 < ids.length ? ids[i + 1].index : text.length);
        const vids = [], imgs = [];
        for (const k of chunk.matchAll(/"(video_hd_url|video_sd_url|original_image_url|resized_image_url)":(null|"((?:[^"\\]|\\.)*)")/g)) {
          const key = k[1], val = k[3] ? dec(k[3]) : null;
          if (key === 'video_hd_url') vids.push({ hd: val });
          else if (key === 'video_sd_url') { const l = vids[vids.length - 1]; if (l && l.sd === undefined) l.sd = val; else vids.push({ sd: val }); }
          else if (key === 'original_image_url') imgs.push({ o: val });
          else { const l = imgs[imgs.length - 1]; if (l && l.r === undefined) l.r = val; else imgs.push({ r: val }); }
        }
        const sd = /"start_date":(\d+)/.exec(chunk);
        const media = [];
        vids.forEach((v) => { const u = v.hd || v.sd; if (u) media.push({ kind: 'video', url: u, hd: !!v.hd }); });
        if (!media.length) imgs.forEach((v) => { const u = v.o || v.r; if (u) media.push({ kind: 'image', url: u, hd: !!v.o }); });
        if (media.length && !store[m[1]]) { store[m[1]] = { media, start: sd ? Number(sd[1]) : 0 }; changed = true; }
      });
      if (changed) {
        if (!node) { node = document.createElement('div'); node.id = 'mg-media-store'; node.hidden = true; (document.documentElement).appendChild(node); }
        node.textContent = JSON.stringify(store);
      }
    }
    const scanScripts = () => document.querySelectorAll('script:not([data-mg])').forEach((sc) => { sc.setAttribute('data-mg', '1'); ingest(sc.textContent); });
    const of = window.fetch;
    window.fetch = function () { const p = of.apply(this, arguments); p.then((r) => { try { r.clone().text().then(ingest).catch(() => {}); } catch (e) {} }).catch(() => {}); return p; };
    const oo = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () { this.addEventListener('load', () => { try { ingest(this.responseText); } catch (e) {} }); return oo.apply(this, arguments); };
    scanScripts(); setInterval(scanScripts, 1500);
    document.addEventListener('DOMContentLoaded', scanScripts);
  }.toString() + ')();';

  function installMediaHook() {
    try { webFrame.executeJavaScript(MEDIA_HOOK); } catch (e) { console.warn('[adlib] media hook failed', e && e.message); }
  }

  function hdMedia(id) {
    try {
      const n = document.getElementById('mg-media-store');
      const all = n ? JSON.parse(n.textContent || '{}') : {};
      return all[id] || null;
    } catch (e) { return null; }
  }

  function dateStamp(sec) {
    if (!sec) return '';
    const d = new Date(sec * 1000);
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }

  /* ── downloading ───────────────────────────────────────────────────────── */

  function sendDownload(items) {
    const out = [];
    for (const it of items) {
      if (!it) continue;
      const adv = (it.advertiser && it.advertiser.name) || '';
      const hd = hdMedia(it.id);
      const seenU = new Set();
      const hdList = hd ? hd.media.filter((m) => !seenU.has(m.url) && seenU.add(m.url)) : [];
      const list = hdList.length ? hdList : (it.media ? [{ kind: it.kind, url: it.media, hd: false }] : []);
      const stamp = hd ? dateStamp(hd.start) : '';
      list.forEach((m, i) => {
        out.push({
          id: it.id,
          kind: m.kind,
          downloadUrl: m.url,
          // The advertiser name → server saves each creative in a folder by page.
          advertiser: adv,
          title: [adv.replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 30), stamp, it.id].filter(Boolean).join('_') + (list.length > 1 ? '_' + (i + 1) : ''),
        });
      });
    }
    if (!out.length) { toast('مفيش إبداع قابل للتحميل هنا', '#b91c1c'); return 0; }
    ipcRenderer.send('fb-adlib:download', { folder: currentFolder(), items: out });
    return out.length;
  }

  // Calm, small download pill: brand blue, or soft green once downloaded.
  function styleDl(dl, done) {
    dl.replaceChildren(svgIcon(done ? 'check' : 'download', 15), document.createTextNode(done ? 'اتنزّل' : 'نزّل'));
    dl.style.cssText = 'display:inline-flex;align-items:center;gap:0;height:30px;padding:0 12px;border-radius:999px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;flex:none;border:0;'
      + (done ? 'background:#f0eee9;color:#47444d;' : 'background:#087269;color:#fff;');
  }

  function markDone(id) {
    downloadedSet.add(String(id));
    const dl = document.querySelector('.mg-card-dl[data-adid="' + id + '"]');
    if (dl) styleDl(dl, true);
    const cb = document.querySelector('.mg-card-sel[data-adid="' + id + '"]');
    if (cb) cb.checked = false;
  }

  /* ── per-card overlay injection ────────────────────────────────────────── */

  function injectCardOverlay(id, card) {
    // One bar per ad id, inside THIS card. Facebook re-renders cards and our
    // card-resolution can pick a different ancestor between ticks, so the flag
    // on the element is not enough: dedupe by ad id and drop stale/stray bars.
    const mine = card.querySelector('.mg-card-bar[data-adid="' + id + '"]');
    const all = document.querySelectorAll('.mg-card-bar[data-adid="' + id + '"]');
    if (mine && all.length === 1) return;
    all.forEach((b) => b.remove());
    card.dataset[CARD_FLAG] = '1';
    const bar = document.createElement('div');
    bar.className = 'mg-card-bar';
    bar.setAttribute('data-adid', id);
    // One thin tool strip at the END of the card, in its own flow: same width and
    // edges as the card, never floats over Facebook's page and never pushes a menu.
    bar.style.cssText = 'display:flex;align-items:center;gap:2px;width:100%;max-width:100%;height:42px;box-sizing:border-box;margin-top:auto;padding:0 10px;border-top:1px solid #e4e6eb;background:#fff;direction:rtl;';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'mg-card-sel';
    cb.setAttribute('data-adid', id);
    cb.style.cssText = 'width:18px;height:18px;margin:0 0 0 8px;cursor:pointer;accent-color:#087269;display:none;';
    cb.addEventListener('click', (e) => e.stopPropagation(), true);
    cb.addEventListener('change', updateSelCount);

    const data = () => readCard(card, id);

    const dl = document.createElement('button');
    dl.className = 'mg-card-dl';
    dl.setAttribute('data-adid', id);
    styleDl(dl, downloadedSet.has(String(id)));
    dl.dataset.mgtip = 'نزّل الإعلان نفسه (صورة أو فيديو)';
    dl.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const n = sendDownload([data()]);
      if (n) markDone(id);
    }, true);

    // Icon-only action: tooltip on hover, turns into a green check for a moment on click.
    const iconBtn = (icon, title, onClick) => {
      const b = document.createElement('button');
      b.className = 'mg-ic';
      b.dataset.mgtip = title;
      b.setAttribute('aria-label', title);
      b.appendChild(svgIcon(icon, 17));
      b.addEventListener('click', (e) => {
        e.preventDefault(); e.stopPropagation();
        if (onClick() === false) return;
        b.replaceChildren(svgIcon('check', 17));
        b.classList.add('mg-ok');
        setTimeout(() => { b.replaceChildren(svgIcon(icon, 17)); b.classList.remove('mg-ok'); }, 1300);
      }, true);
      return b;
    };
    const noLanding = () => { toast('الإعلان ده مفيهوش رابط موقع', '#b91c1c'); return false; };

    bar.appendChild(cb);
    bar.appendChild(dl);
    const spacer = document.createElement('span');
    spacer.style.cssText = 'flex:1 1 auto;';
    bar.appendChild(spacer);
    const sv = save.tile('video:' + id, () => {
      const d = data(), v = card.querySelector('video');
      return { type: 'video', key: id, url: adPermalink(id), name: d.text, author: (d.advertiser && d.advertiser.name) || '', thumbs: [(v && v.poster) || '', pickImageSrc(card)] };
    });
    sv.classList.add('mg-ic');
    bar.appendChild(sv);
    bar.appendChild(iconBtn('clipboard', 'انسخ نص الإعلان', () => {
      if (copyText(data().text)) { toast('اتنسخ نص الإعلان'); return true; }
      toast('مفيش نص', '#b91c1c'); return false;
    }));
    bar.appendChild(iconBtn('link', 'انسخ رابط صفحة الهبوط', () => {
      const d = data();
      if (d.landing && copyText(d.landing)) { toast('اتنسخ رابط اللاند'); return true; }
      return noLanding();
    }));
    bar.appendChild(iconBtn('files', 'كل إعلانات نفس الصفحة (في نافذة جديدة)', () => {
      const adv = data().advertiser;
      if (!adv || !adv.name) { toast('معرفتش اسم الصفحة', '#b91c1c'); return false; }
      openSamePageAds(adv.name); return true;
    }));
    bar.appendChild(iconBtn('globe', 'افتح موقع الهبوط في كروم', () => {
      const d = data();
      if (!d.landing) return noLanding();
      openExternal(d.landing); return true;
    }));
    bar.appendChild(iconBtn('search', 'افتح الإعلان نفسه في كروم (التفاصيل)', () => {
      openExternal(adPermalink(id)); return true;
    }));
    // Inside the white card itself (its only child box) so the strip shares its edges,
    // radius and shadow; fall back to the resolved card element.
    const kids = Array.from(card.children).filter((c) => !c.classList.contains('mg-card-bar'));
    const host = (kids.length === 1 && Math.abs(kids[0].offsetWidth - card.offsetWidth) < 4) ? kids[0] : card;
    bar.style.borderRadius = '0 0 6px 6px';
    host.appendChild(bar);
  }

  // Re-search the Ad Library for a specific advertiser by name, keeping the
  // current country / language filters from the URL.
  function openSamePageAds(name) {
    try {
      const cur = new URL(location.href);
      cur.searchParams.set('q', name);
      cur.searchParams.set('search_type', 'keyword_unordered');
      // Separate window: the current search + scroll position stay untouched.
      ipcRenderer.invoke('embed:open', 'adlibrary', { url: cur.toString() });
      toast('فتحنا إعلانات الصفحة في نافذة جديدة');
    } catch (e) { console.error('[MediaGrab] openSamePageAds', e && e.message); }
  }

  /* ── toolbar ───────────────────────────────────────────────────────────── */

  function allCardData() {
    return findCards().map(({ id, card }) => readCard(card, id));
  }

  // One button: «نزّل الظاهر (n)», or «نزّل المتعلّم (n)» while selecting.
  // A big batch asks on the button itself (press again within 4s).
  let armed = 0;
  function mainState() {
    if (document.documentElement.classList.contains('mg-selecting')) {
      const k = document.querySelectorAll('.mg-card-sel:checked').length;
      return k ? { label: '⬇ نزّل المتعلّم (' + k + ')', run: downloadSelected } : { label: '⬇ علّم على الإعلانات', none: true };
    }
    const n = document.querySelectorAll('.mg-card-dl[data-adid]').length;
    if (!n) return { label: '⬇ نزّل', none: true, title: 'مفيش إعلانات ظاهرة لسه' };
    return { label: '⬇ نزّل الظاهر (' + n + ')', run: downloadAllVisible, big: n >= 10, n };
  }
  function updateSelCount() {
    const a = mainState();
    if (armed && Date.now() - armed < 4000 && a.big) return bar.setMain('✓ متأكد؟ دوس تاني (' + a.n + ')', true);
    armed = 0;
    bar.setMain(a.label, !a.none, a.title || '');
  }
  function runMain() {
    const a = mainState();
    if (a.none) return;
    if (a.big && !(armed && Date.now() - armed < 4000)) { armed = Date.now(); updateSelCount(); setTimeout(updateSelCount, 4100); return; }
    armed = 0;
    a.run();
    updateSelCount();
  }

  function downloadAllVisible() {
    const data = allCardData();
    if (!data.length) { toast('مفيش إعلانات ظاهرة', '#b91c1c'); return; }
    const n = sendDownload(data);
    data.forEach((d) => markDone(d.id));
    if (n) toast('بننزّل ' + n + ' إعلان');
  }

  function downloadSelected() {
    const checked = Array.prototype.slice.call(document.querySelectorAll('.mg-card-sel:checked'));
    if (!checked.length) { toast('علّم على إعلانات الأول (✓)', '#b91c1c'); return; }
    const cards = findCards();
    const byId = {}; cards.forEach((c) => { byId[c.id] = c.card; });
    const items = [];
    checked.forEach((cb) => {
      const id = cb.getAttribute('data-adid');
      if (byId[id]) items.push(readCard(byId[id], id));
    });
    const n = sendDownload(items);
    items.forEach((d) => markDone(d.id));
    updateSelCount();
    if (n) toast('بننزّل ' + n + ' إعلان');
  }

  async function refreshDownloadedMarks() {
    try {
      const ids = await ipcRenderer.invoke('embed:downloadedIds');
      if (Array.isArray(ids)) downloadedSet = new Set(ids.map(String));
    } catch {}
    for (const dl of document.querySelectorAll('.mg-card-dl[data-adid]')) {
      if (downloadedSet.has(dl.getAttribute('data-adid'))) styleDl(dl, true);
    }
  }

  async function resetMarks() {
    try { await ipcRenderer.invoke('embed:clearDownloaded'); } catch {}
    downloadedSet = new Set();
    for (const dl of document.querySelectorAll('.mg-card-dl[data-adid]')) styleDl(dl, false);
  }

  // Force a stable font on our own toolbar + buttons so Facebook's page CSS
  // can't squeeze/stretch the text (the "crumpled font" the user saw).
  function injectStyle() {
    if (document.getElementById('mg-adlib-style')) return;
    const s = document.createElement('style');
    s.id = 'mg-adlib-style';
    s.textContent =
      '#mg-toolbar, #mg-toolbar *, .mg-card-bar, .mg-card-bar * {' +
        "font-family:'Segoe UI',Tahoma,Arial,sans-serif !important;" +
        'letter-spacing:normal !important;font-stretch:normal !important;' +
        'line-height:1.4 !important;box-sizing:border-box !important;' +
      '}' +
      '#mg-toolbar button{flex:0 0 auto !important;}' +
      '.mg-card-bar .mg-ic{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:0;border-radius:6px;background:transparent;color:#65676b;cursor:pointer;padding:0;}' +
      '.mg-card-bar .mg-ic svg{margin:0 !important;vertical-align:0 !important;}' +
      '.mg-card-bar .mg-ic:hover{background:#f0f2f5;color:#1c1e21;}' +
      '.mg-card-bar .mg-ic.mg-ok{color:#087269;background:#e2f2ef;}' +
      '.mg-card-bar .mg-save-btn.mg-ic{position:static;box-shadow:none;}.mg-card-bar .mg-save-btn.mg-saved{color:#087269;background:#e2f2ef;}' +
      '.mg-card-bar .mg-card-dl svg{margin:0 0 0 6px !important;vertical-align:0 !important;}';
    (document.head || document.documentElement).appendChild(s);
  }

  function injectToolbar() {
    if (document.getElementById('mg-toolbar') || !document.body) return;
    bar.injectStyle();
    const el = bar.build({
      folder: defaultFolder,
      folderNote: 'وكل إعلان بيتحفظ جوّه فولدر باسم صفحته.',
      onFolder: (n) => bar.setPath([baseDir, n].filter(Boolean).join('\\')),
      onOpenFolder: () => ipcRenderer.invoke('embed:openFolder', currentFolder()),
      main: runMain,
      onSelect: (on) => {
        document.documentElement.classList.toggle('mg-selecting', on);
        for (const cb of document.querySelectorAll('.mg-card-sel')) { cb.style.display = on ? 'block' : 'none'; if (!on) cb.checked = false; }
        updateSelCount();
      },
      save: save.button(),
      menu: [
        { icon: 'reset', label: 'شيل علامات «اتنزّل»', onClick: resetMarks },
        { icon: 'stop', label: 'وقّف التحميلات', onClick: async () => {
          try { const r = await ipcRenderer.invoke('embed:stopAll'); toast('وقفنا ' + ((r && r.cancelled) || 0) + ' تحميل'); } catch (e) { console.error('[MediaGrab] stopAll', e && e.message); }
        } },
      ],
      onBack: () => { try { history.back(); } catch {} },
      onClose: () => ipcRenderer.invoke('embed:close').catch(() => {}),
    });
    (document.body || document.documentElement).appendChild(el);
    save.startFolder();
    const theme = () => ipcRenderer.invoke('embed:theme').then((t) => bar.setDark(t === 'dark')).catch(() => {});
    theme();
    setInterval(theme, 4000);
    ipcRenderer.invoke('embed:baseDir').then((b) => { baseDir = b || ''; bar.setPath(baseDir); }).catch(() => {});
    pushPageDown();
    setTimeout(pushPageDown, 400);
    window.addEventListener('resize', pushPageDown);
  }

  function pushPageDown() {
    try {
      const bar = document.getElementById('mg-toolbar');
      if (!bar || !document.body) return;
      const h = bar.offsetHeight + 12;
      document.body.style.paddingTop = h + 'px';
      // Facebook's sticky header rows stack under our bar, one below the other.
      let y = bar.offsetHeight;
      for (const el of document.querySelectorAll('div')) {
        if (el.offsetHeight < 30 || getComputedStyle(el).position !== 'sticky') continue;
        if (el.style.top !== y + 'px') el.style.top = y + 'px';
        y += el.offsetHeight;
      }
    } catch {}
  }

  // One advertiser's page: every ad on it is theirs, so the first one gives the name and the picture.
  function pageOf(adv) {
    const first = findCards()[0], who = first && pickAdvertiser(first.card);
    const pic = first && [...first.card.querySelectorAll('img')].find((i) => i.clientWidth >= 24 && i.clientWidth <= 60 && Math.abs(i.clientWidth - i.clientHeight) < 3);
    return Object.assign({ type: 'account', name: (who && who.name) || '', thumbs: [(pic && pic.src) || ''] }, adv);
  }

  /* ── tick loop ─────────────────────────────────────────────────────────── */

  // Clicking an ad's CTA / destination link (Order Now, Shop now, the displayed
  // domain…) opens it in the user's default browser (Chrome) instead of
  // navigating away inside the embedded window.
  let clickHooked = false;
  function installClickInterceptor() {
    if (clickHooked || !document.body) return;
    clickHooked = true;
    document.addEventListener('click', (e) => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      const href = a.getAttribute('href') || '';
      let target = '';
      if (/l\.facebook\.com\/l\.php|\/l\.php\?/i.test(href)) {
        target = realLink(a.href);
      } else if (/^https?:/i.test(a.href)) {
        try { const h = new URL(a.href).hostname; if (!/facebook\.com|fbcdn\.net|instagram\.com/i.test(h)) target = a.href; } catch {}
      }
      if (target) { e.preventDefault(); e.stopPropagation(); openExternal(target); }
    }, true);
  }

  function tick() {
    try {
      installMediaHook();
      injectStyle();
      installClickInterceptor();
      injectToolbar();
      pushPageDown();
      const found = findCards();
      const live = new Set(found.map((f) => String(f.id)));
      // Bars whose ad is gone (Facebook re-rendered/virtualised it) must not linger.
      document.querySelectorAll('.mg-card-bar').forEach((b) => { if (!live.has(b.getAttribute('data-adid'))) b.remove(); });
      for (const { id, card } of found) injectCardOverlay(id, card);
      updateSelCount();
      const adv = accountOf('adlibrary', location.href);
      save.page(adv && { id: 'account:' + adv.key, read: () => pageOf(adv) });
    } catch (e) {
      if (!tick.reported) { tick.reported = true; console.error('[MediaGrab] adlib tick failed:', e && (e.stack || e.message)); }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick);
  else tick();
  setInterval(tick, 1500);
  refreshDownloadedMarks();
  setInterval(refreshDownloadedMarks, 4000);
})();
