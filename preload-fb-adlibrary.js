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
const { setLabel } = require('./preload-icons.js');

(function () {
  const CARD_FLAG = 'mgAdCard';        // dataset flag marking a processed card
  const LIB_RE = /(?:Library ID|معرّف المكتبة|معرف المكتبة)\s*:?\s*(\d{5,})/i;

  let defaultFolder = '';
  let baseDir = '';
  let downloadedSet = new Set();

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

  function toast(msg, bg) {
    const t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);z-index:2147483647;background:' + (bg || '#16a34a') + ';color:#fff;padding:10px 18px;border-radius:10px;font-family:sans-serif;font-size:13px;font-weight:700;box-shadow:0 4px 18px rgba(0,0,0,.6);direction:rtl;';
    document.body.appendChild(t);
    setTimeout(() => { try { t.remove(); } catch {} }, 2200);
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
        const cc = /"collation_count":(\d+)/.exec(chunk), ed = /"end_date":(\d+)/.exec(chunk), pn = /"page_name":"((?:[^"\\]|\\.)*)"/.exec(chunk), ia = /"is_active":(true|false)/.exec(chunk);
        if (media.length && !store[m[1]]) { store[m[1]] = { media, start: sd ? Number(sd[1]) : 0, end: ed ? Number(ed[1]) : 0, copies: cc ? Number(cc[1]) : 1, page: pn ? dec(pn[1]) : '', active: ia ? ia[1] === 'true' : null }; changed = true; }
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

  /* winner index = days running x creative copies (log-scaled) */
  function winnerOf(id) {
    const h = hdMedia(id);
    if (!h || !h.start) return null;
    const end = h.end && h.active === false ? h.end : Math.floor(Date.now() / 1000);
    const days = Math.max(1, Math.round((end - h.start) / 86400));
    const copies = Math.max(1, h.copies || 1);
    const score = Math.round(days * (1 + Math.log2(copies)));
    const tier = score >= 90 ? 3 : score >= 40 ? 2 : score >= 15 ? 1 : 0;
    return { days, copies, score, tier, active: h.active };
  }
  const TIER_LABEL = ['\u062c\u062f\u064a\u062f', '\u0648\u0627\u0639\u062f', '\u0642\u0648\u064a', '\u0648\u064a\u0646\u0631'];
  const TIER_COLOR = ['#6b6b66', '#b45309', '#c2410c', '#15803d'];
  function decorateWinner(id, bar) {
    const w = winnerOf(id);
    let el = bar.querySelector(':scope > .mg-win');
    if (!w) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div'); el.className = 'mg-win';
      el.style.cssText = 'flex:1 0 100%;display:flex;align-items:center;gap:8px;font:600 12px/1.3 system-ui,Segoe UI,Tahoma;direction:rtl;';
      bar.prepend(el);
    }
    const t = (w.tier === 3 ? '\ud83c\udfc6 ' : '') + TIER_LABEL[w.tier] + ' \u00b7 ' + w.days + ' \u064a\u0648\u0645 \u00b7 ' + w.copies + ' \u0646\u0633\u062e\u0629 \u00b7 ' + w.score;
    if (el.textContent !== t) el.textContent = t;
    el.style.color = TIER_COLOR[w.tier];
  }
  let lastSig = '';
  function pushResults(found) {
    try {
      const items = found.map(({ id, card }) => {
        const d = readCard(card, id), w = winnerOf(id), h = hdMedia(id);
        const v = card.querySelector('video');
        const hdl = h ? h.media.filter((m, i, a) => a.findIndex((x) => x.url === m.url) === i).map((m) => ({ kind: m.kind, url: m.url })) : [];
        return { id, kind: d.kind, thumb: d.kind === 'video' ? ((v && v.poster) || pickImageSrc(card) || '') : d.media, text: (d.text || '').slice(0, 400), landing: d.landing || '', advertiser: (d.advertiser && d.advertiser.name) || (h && h.page) || '', days: w ? w.days : 0, copies: w ? w.copies : 1, score: w ? w.score : 0, tier: w ? w.tier : 0, start: h ? h.start : 0, active: h ? h.active : null, media: hdl, fallback: d.media };
      });
      const sig = items.map((i) => i.id + ':' + i.score + ':' + (i.thumb ? 1 : 0)).join(',');
      if (sig === lastSig) return;
      lastSig = sig;
      ipcRenderer.send('fb-adlib:results', { q: new URL(location.href).searchParams.get('q') || '', items });
    } catch (e) {}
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

  function markDone(id) {
    downloadedSet.add(String(id));
    const dl = document.querySelector('.mg-card-dl[data-adid="' + id + '"]');
    if (dl) { setLabel(dl, '✓ اتحمّل'); dl.style.background = '#16a34a'; }
    const cb = document.querySelector('.mg-card-sel[data-adid="' + id + '"]');
    if (cb) cb.checked = false;
  }

  /* ── per-card overlay injection ────────────────────────────────────────── */

  function injectCardOverlay(id, card) {
    // One bar per ad id, inside THIS card. Facebook re-renders cards and our
    // card-resolution can pick a different ancestor between ticks, so the flag
    // on the element is not enough: dedupe by ad id and drop stale/stray bars.
    const mine = card.querySelector(':scope > .mg-card-bar[data-adid="' + id + '"]');
    const all = document.querySelectorAll('.mg-card-bar[data-adid="' + id + '"]');
    if (mine && all.length === 1) return;
    all.forEach((b) => b.remove());
    card.dataset[CARD_FLAG] = '1';
    const bar = document.createElement('div');
    bar.className = 'mg-card-bar';
    bar.setAttribute('data-adid', id);
    // In the card's own flow, under the ad: never floats over Facebook's page.
    bar.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;width:100%;max-width:100%;box-sizing:border-box;margin-top:auto;padding:8px;border-top:1px solid #ebe9e4;direction:rtl;';
    const more = document.createElement('div');
    more.className = 'mg-card-more';
    more.style.cssText = 'display:none;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;width:100%;';

    const data = () => readCard(card, id);

    const dl = document.createElement('button');
    dl.className = 'mg-card-dl';
    dl.setAttribute('data-adid', id);
    dl.style.cssText = chip(downloadedSet.has(String(id)) ? '#16a34a' : '#2257c4');
    setLabel(dl, downloadedSet.has(String(id)) ? '✓ اتحمّل' : '⬇ تحميل');
    dl.title = 'حمّل إبداع الإعلان (صورة/فيديو)';
    dl.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const n = sendDownload([data()]);
      if (n) { setLabel(dl, '✓ في الطابور'); dl.style.background = '#16a34a'; markDone(id); }
    }, true);
    const txt = document.createElement('button');
    txt.style.cssText = chip('#f4f3ef');
    setLabel(txt, '📋 نص');
    txt.title = 'انسخ نص الإعلان';
    txt.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const d = data();
      if (copyText(d.text)) toast('اتنسخ نص الإعلان'); else toast('مفيش نص', '#b91c1c');
    }, true);
    more.appendChild(txt);

    const adBtn = document.createElement('button');
    adBtn.style.cssText = chip('#f4f3ef');
    setLabel(adBtn, '🔎 إعلان');
    adBtn.title = 'افتح الإعلان نفسه في المتصفح (تشوف تفاصيله)';
    adBtn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      openExternal(adPermalink(id));
      toast('فتحنا الإعلان في المتصفح');
    }, true);
    more.appendChild(adBtn);

    const link = document.createElement('button');
    link.style.cssText = chip('#f4f3ef');
    setLabel(link, '🔗 لاند');
    link.title = 'انسخ رابط صفحة الهبوط (الموقع)';
    link.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const d = data();
      if (d.landing && copyText(d.landing)) toast('اتنسخ رابط اللاند: ' + d.landing.slice(0, 40) + '…');
      else toast('الإعلان ده مفيهوش رابط موقع', '#b91c1c');
    }, true);
    more.appendChild(link);

    const openLand = document.createElement('button');
    openLand.style.cssText = chip('#f4f3ef');
    setLabel(openLand, '🌐 افتح');
    openLand.title = 'افتح موقع الهبوط في المتصفح (كروم)';
    openLand.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const d = data();
      if (d.landing) { openExternal(d.landing); toast('فتحنا الموقع في المتصفح'); }
      else toast('الإعلان ده مفيهوش رابط موقع', '#b91c1c');
    }, true);
    more.appendChild(openLand);

    const page = document.createElement('button');
    page.style.cssText = chip('#f4f3ef');
    setLabel(page, '📑 الصفحة');
    page.title = 'كل إعلانات نفس الصفحة';
    page.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      const adv = data().advertiser;
      if (!adv || !adv.name) { toast('معرفتش اسم الصفحة', '#b91c1c'); return; }
      openSamePageAds(adv.name);
    }, true);
    more.appendChild(page);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'mg-card-sel';
    cb.setAttribute('data-adid', id);
    cb.style.cssText = 'grid-column:1/-1;justify-self:start;width:22px;height:22px;margin:0;cursor:pointer;accent-color:#2257c4;display:none;';
    cb.addEventListener('click', (e) => e.stopPropagation(), true);
    cb.addEventListener('change', updateSelCount);
    bar.prepend(cb);
    dl.style.flex = '1 1 0';
    bar.appendChild(dl);
    const dots = document.createElement('button');
    dots.style.cssText = chip('#f4f3ef') + 'flex:0 0 40px;font-size:18px;';
    dots.textContent = '⋯';
    dots.title = 'نص · لاند · الصفحة · افتح · تفاصيل';
    dots.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      more.style.display = more.style.display === 'none' ? 'grid' : 'none';
    }, true);
    bar.appendChild(dots);
    bar.appendChild(more);
    card.appendChild(bar);
  }

  // Re-search the Ad Library for a specific advertiser by name, keeping the
  // current country / language filters from the URL.
  function openSamePageAds(name) {
    try {
      const cur = new URL(location.href);
      cur.searchParams.set('q', name);
      cur.searchParams.set('search_type', 'keyword_unordered');
      location.href = cur.toString();
    } catch {}
  }

  /* ── toolbar ───────────────────────────────────────────────────────────── */

  function allCardData() {
    return findCards().map(({ id, card }) => readCard(card, id));
  }

  function updateSelCount() {
    const n = document.querySelectorAll('.mg-card-sel:checked').length;
    const el = document.getElementById('mg-sel-btn');
    if (el) setLabel(el, '⬇ حمّل المحدد (' + n + ')');
  }

  function downloadAllVisible() {
    const data = allCardData();
    if (!data.length) { toast('مفيش إعلانات ظاهرة', '#b91c1c'); return; }
    if (!confirm('هتحمّل إبداعات ' + data.length + ' إعلان ظاهرين. متأكد؟')) return;
    const n = sendDownload(data);
    data.forEach((d) => markDone(d.id));
    if (n) toast('ضفنا ' + n + ' للطابور');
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
    if (n) toast('ضفنا ' + n + ' للطابور');
  }

  async function refreshDownloadedMarks() {
    try {
      const ids = await ipcRenderer.invoke('embed:downloadedIds');
      if (Array.isArray(ids)) downloadedSet = new Set(ids.map(String));
    } catch {}
    for (const dl of document.querySelectorAll('.mg-card-dl[data-adid]')) {
      if (downloadedSet.has(dl.getAttribute('data-adid'))) { setLabel(dl, '✓ اتحمّل'); dl.style.background = '#16a34a'; }
    }
  }

  async function resetMarks() {
    try { await ipcRenderer.invoke('embed:clearDownloaded'); } catch {}
    downloadedSet = new Set();
    for (const dl of document.querySelectorAll('.mg-card-dl[data-adid]')) { setLabel(dl, '⬇ تحميل'); dl.style.background = '#2257c4'; }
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
      '#mg-toolbar button{flex:0 0 auto !important;}';
    (document.head || document.documentElement).appendChild(s);
  }

  function injectToolbar() {
    if (document.getElementById('mg-toolbar')) return;
    if (!document.body) return;

    const bar = document.createElement('div');
    bar.id = 'mg-toolbar';
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#1f2c4a;color:#fff;display:flex;align-items:center;gap:8px;padding:10px 16px;font-size:13px;box-shadow:0 2px 16px rgba(0,0,0,.7);direction:rtl;border-bottom:1px solid #2a2740;flex-wrap:wrap;';

    const brand = document.createElement('strong');
    brand.textContent = 'MediaGrab · مكتبة الإعلانات';
    brand.style.cssText = 'color:#8fb3f5;font-size:15px;white-space:nowrap;margin-left:6px;';
    bar.appendChild(brand);

    const dlAll = document.createElement('button');
    setLabel(dlAll, '⬇ حمّل كل الظاهر');
    dlAll.style.cssText = btnStyle('#2257c4');
    dlAll.addEventListener('click', downloadAllVisible);
    bar.appendChild(dlAll);

    const selToggle = document.createElement('button');
    setLabel(selToggle, '☑ تحديد');
    selToggle.style.cssText = btnStyle('rgba(255,255,255,.12)');
    bar.appendChild(selToggle);

    const selBtn = document.createElement('button');
    selBtn.id = 'mg-sel-btn';
    setLabel(selBtn, '⬇ حمّل المحدد (0)');
    selBtn.style.cssText = btnStyle('#2257c4') + 'display:none;';
    selBtn.addEventListener('click', downloadSelected);
    bar.appendChild(selBtn);

    selToggle.addEventListener('click', () => {
      const on = document.documentElement.classList.toggle('mg-selecting');
      setLabel(selToggle, on ? '✓ خلّصت تحديد' : '☑ تحديد');
      selToggle.style.background = on ? '#2257c4' : 'rgba(255,255,255,.12)';
      selBtn.style.display = on ? '' : 'none';
      for (const cb of document.querySelectorAll('.mg-card-sel')) cb.style.display = on ? 'block' : 'none';
      if (!on) { for (const cb of document.querySelectorAll('.mg-card-sel:checked')) cb.checked = false; updateSelCount(); }
    });

    const reset = document.createElement('button');
    setLabel(reset, '↺ صفّر');
    reset.style.cssText = btnStyle('rgba(255,255,255,.12)');
    reset.addEventListener('click', resetMarks);
    bar.appendChild(reset);

    const stopBtn = document.createElement('button');
    setLabel(stopBtn, '⏹ إيقاف');
    stopBtn.style.cssText = btnStyle('rgba(255,255,255,.12)');
    stopBtn.addEventListener('click', async () => {
      try {
        const r = await ipcRenderer.invoke('embed:stopAll');
        setLabel(stopBtn, '⏹ وقفنا ' + ((r && r.cancelled) || 0));
        setTimeout(() => { setLabel(stopBtn, '⏹ إيقاف'); }, 2500);
      } catch {}
    });
    bar.appendChild(stopBtn);

    const openBtn = document.createElement('button');
    setLabel(openBtn, '📂 فتح المجلد');
    openBtn.style.cssText = btnStyle('rgba(255,255,255,.12)');
    openBtn.addEventListener('click', () => { ipcRenderer.invoke('embed:openFolder', currentFolder()); });
    bar.appendChild(openBtn);

    // Real window close — see the note in the embed preloads: a full-screen
    // window on macOS has no visible traffic lights.
    const closeWin = document.createElement('button');
    setLabel(closeWin, '✕ إغلاق النافذة');
    closeWin.title = 'يقفل النافذة ويرجّعك للبرنامج';
    closeWin.style.cssText = btnStyle('rgba(255,255,255,.12)');
    closeWin.addEventListener('click', () => {
      ipcRenderer.invoke('embed:close').catch(() => {});
    });
    bar.appendChild(closeWin);

    const note = document.createElement('span');
    setLabel(note, '📁 كل إعلان بيتحفظ في فولدر باسم صفحته');
    note.style.cssText = 'opacity:.65;font-size:12px;white-space:nowrap;margin-right:auto;';
    bar.appendChild(note);

    (document.body || document.documentElement).appendChild(bar);
    pushPageDown();
    setTimeout(pushPageDown, 400);
    window.addEventListener('resize', pushPageDown); // the bar wraps when narrow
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
      for (const { id, card } of found) {
        injectCardOverlay(id, card);
        const bar = card.querySelector(':scope > .mg-card-bar[data-adid="' + id + '"]');
        if (bar) decorateWinner(id, bar);
      }
      pushResults(found);
    } catch {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick);
  else tick();
  setInterval(tick, 1500);
  refreshDownloadedMarks();
  setInterval(refreshDownloadedMarks, 4000);
})();
