'use strict';

/**
 * The download toolbar every popup wears.
 *
 * Runs inside the platform's own page (real DOM, real session, real infinite
 * scroll) and gives it: a destination folder, a ⬇ button on every post, a
 * multi-select mode, badges for what was already downloaded, and a stop.
 * Everything it queues goes out on ONE channel (`embed:download`) as one
 * shape: { items: [{ url, id, kind }], folder }.
 *
 * A platform preload supplies only what differs — which page is a listing,
 * where its posts are, and what the currently open post is:
 *
 *   require('./preload-embed-core.js')({
 *     platform: 'tiktok',
 *     folder:  () => 'default folder name',
 *     listing: () => true,                  // buttons belong on this page
 *     cards:   () => [{ el, id, url, kind }],
 *     current: () => ({ url, id, kind }),   // a single open post, or null
 *     rescue:  true,                        // offer the empty-page rescues
 *     onTick:  () => {},                    // per-platform layout fixes
 *   })
 */

const { ipcRenderer } = require('electron');
const { setLabel, getLabel } = require('./preload-icons.js');
const bar = require('./embed/bar.js');
const initSave = require('./embed/save-ui.js');
const saveMeta = require('./embed/save-meta.js');
const { accountOf } = require('./embed/saved-links.js');

const BTN_CLASS = 'mg-dl-btn';
const BTN_LABEL = '⬇ نزّل';

module.exports = function initEmbed(rules) {
  const R = Object.assign({
    folder: () => '',
    listing: () => true,
    cards: () => [],
    current: () => null,
    rescue: false,
    onTick: () => {},
    keepEmpty: null,
    autoScroll: null,
    blocked: null,
    decorate: () => {},
    buttons: () => [],
    scanMs: 1500,
  }, rules || {});

  let defaultFolder = '';
  try { defaultFolder = R.folder() || ''; } catch {}
  let downloaded = new Set();
  let baseDir = '';
  const save = initSave({ platform: R.platform, folder: currentFolder });

  /* ── small helpers ────────────────────────────────────────────────── */

  const btnStyle = () => '';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.prototype.slice.call(document.querySelectorAll(sel));

  function currentFolder() {
    const el = $('#mg-folder');
    return ((el && el.value) || defaultFolder || '').trim();
  }

  function queue(items) {
    const list = (Array.isArray(items) ? items : [items]).filter((i) => i && i.url);
    if (!list.length) return 0;
    ipcRenderer.send('embed:download', { items: list, folder: currentFolder() });
    return list.length;
  }

  function flash(btn, text, restore) {
    const old = getLabel(btn);
    setLabel(btn, text);
    setTimeout(() => { setLabel(btn, restore || old); }, 2500);
  }

  /* ── per-post button state ────────────────────────────────────────── */

  function paint(btn) {
    const done = btn.dataset.done === '1';
    setLabel(btn, done ? '✓ اتنزّل' : BTN_LABEL);
    btn.dataset.mgtip = done ? 'نزل قبل كده. دوس تاني لو عايزه تاني' : 'نزّل ده';
  }

  function allButtons() { return $$('.' + BTN_CLASS + '[data-vid]'); }

  function itemOf(el) {
    return { url: el.getAttribute('data-url'), id: el.getAttribute('data-vid'), kind: el.getAttribute('data-kind') || 'video' };
  }

  function downloadAllVisible() {
    const items = [];
    for (const btn of allButtons()) {
      if (!btn.getAttribute('data-url')) continue;
      items.push(itemOf(btn));
      btn.dataset.done = '1';
      paint(btn);
    }
    return queue(items);
  }

  function selCount() { return $$('.mg-sel:checked').length; }

  function updateSelCount() { refreshMain(); }

  function downloadSelected() {
    const checked = $$('.mg-sel:checked');
    if (!checked.length) return 0;
    const items = [];
    for (const cb of checked) {
      items.push(itemOf(cb));
      const btn = $('.' + BTN_CLASS + '[data-vid="' + cb.getAttribute('data-vid') + '"]');
      if (btn) { btn.dataset.done = '1'; paint(btn); }
      cb.checked = false;
    }
    updateSelCount();
    return queue(items);
  }

  async function resetMarks() {
    try { await ipcRenderer.invoke('embed:clearDownloaded'); } catch {}
    downloaded = new Set();
    for (const btn of allButtons()) { btn.dataset.done = ''; paint(btn); }
  }

  async function refreshMarks() {
    try {
      const ids = await ipcRenderer.invoke('embed:downloadedIds');
      if (Array.isArray(ids)) downloaded = new Set(ids.map(String));
    } catch {}
    for (const btn of allButtons()) {
      if (downloaded.has(btn.getAttribute('data-vid')) && btn.dataset.done !== '1') {
        btn.dataset.done = '1';
        paint(btn);
      }
    }
  }

  /* ── injecting buttons on the page's posts ────────────────────────── */

  function attach(card) {
    if (!card || !card.el || !card.url || !card.id) return;
    const id = String(card.id);
    if ($('.' + BTN_CLASS + '[data-vid="' + CSS.escape(id) + '"]')) return;
    const el = card.el;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.style.isolation = 'isolate'; // our z-index stays inside the post, under sticky headers

    const btn = document.createElement('button');
    btn.className = BTN_CLASS;
    btn.type = 'button';
    btn.setAttribute('data-vid', id);
    btn.setAttribute('data-url', card.url);
    btn.setAttribute('data-kind', card.kind || 'video');
    // z-index stays modest (in the bar CSS) so the platform's own opened-post
    // overlay paints OVER the grid buttons instead of them bleeding through it.
    if (downloaded.has(id)) btn.dataset.done = '1';
    paint(btn);
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      queue(itemOf(btn));
      track(1);
      btn.dataset.done = '1';
      flash(btn, '✓ في التحميلات');
      setTimeout(() => paint(btn), 2500);
    }, true);
    el.appendChild(btn);

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'mg-sel';
    cb.setAttribute('data-vid', id);
    cb.setAttribute('data-url', card.url);
    cb.setAttribute('data-kind', card.kind || 'video');
    cb.addEventListener('click', (e) => e.stopPropagation(), true);
    cb.addEventListener('change', updateSelCount);
    el.appendChild(cb);

    // What gets kept is the CHANNEL behind the post, not the post (Ahmed 23/12).
    // On that channel's own page the button on the bar says it once for all.
    const owner = accountOf(R.platform, location.href) ? null : saveMeta.tileOwner(R.platform, card);
    if (owner) el.appendChild(save.tile('account:' + owner.key, () => saveMeta.readTileOwner(R.platform, card, owner)));

    try { R.decorate(card); } catch {}
  }

  function injectStyle() {
    // Checkboxes stay hidden until «تحديد» is on, so the grid reads clean;
    // the per-post button is always there for one-click downloads.
    bar.injectStyle('.mg-sel{display:none!important;}html.mg-selecting .mg-sel{display:inline-block!important;}'
      + '.mg-hide-btns .mg-dl-btn,.mg-hide-btns .mg-sel{display:none!important;}');
  }

  // Our toolbar is position:fixed at the top, so the page has to move down by
  // its height — body padding does that for the document and for inner scroll
  // containers, but viewport-anchored bars (fixed, or sticky to the WINDOW)
  // ignore padding and would hide underneath, so those get their top bumped.
  // A sticky bar inside an inner scroller is already offset and must be left
  // alone, or it lands a toolbar-height too low. Idempotent: runs every tick.
  function pushPageDown() {
    try {
      const bar = $('#mg-toolbar');
      if (!bar || !document.body) return;
      const h = bar.offsetHeight + 6;
      document.body.style.paddingTop = h + 'px';
      for (const el of $$('body *')) {
        if (el.id === 'mg-toolbar' || el.closest('#mg-toolbar')) continue;
        const cs = getComputedStyle(el);
        // An app shell pinned absolutely to the window (YouTube's <ytd-app>)
        // ignores body padding too: move it down and shrink it by the bar.
        if (cs.position === 'absolute' && el.parentElement === document.body
            && (el.dataset.mgShell || (parseFloat(cs.top) <= 4 && el.offsetHeight >= window.innerHeight * 0.8))) {
          el.dataset.mgShell = '1';
          el.style.top = h + 'px';
          el.style.height = 'calc(100% - ' + h + 'px)';
          continue;
        }
        // YouTube's side drawer manages its own top (it compensates for the
        // shifted app shell), so we pin it where its first row clears the
        // site's header instead of adding the bar on top of its own value.
        if (el.localName === 'tp-yt-app-drawer') {
          const dTop = (h + 44) + 'px';
          if (el.style.top !== dTop) el.style.top = dTop;
          continue;
        }
        if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
        if (cs.position === 'sticky' && !scrollsWithWindow(el)) continue;
        // Shift by the bar's height from the element's ORIGINAL offset: a
        // side drawer pinned at top:56px must stay 56px under the site's own
        // header, not land on top of it.
        if (el.dataset.mgTop0 === undefined) {
          const top = parseFloat(cs.top);
          if (!isFinite(top) || top > 80) continue; // near-top anchored bars only
          el.dataset.mgTop0 = String(top);
        }
        const want = (parseFloat(el.dataset.mgTop0) + h) + 'px';
        if (el.style.top !== want) el.style.top = want;
      }
    } catch {}
  }

  function scrollsWithWindow(el) {
    let n = el.parentElement;
    while (n && n !== document.body && n !== document.documentElement) {
      const cs = getComputedStyle(n);
      if (/(auto|scroll)/.test(cs.overflowY) || /(auto|scroll)/.test(cs.overflow)) return false;
      n = n.parentElement;
    }
    return true;
  }

  // Site preloads build their extra buttons with this; they land in the bar's left group.
  function mkBtn(label, title, _bg, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    setLabel(b, label);
    b.dataset.mgtip = title;
    if (!b.getAttribute('aria-label')) b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  }

  // The app's theme decides the bar's colours (asked of the main window).
  async function syncTheme() {
    try { bar.setDark((await ipcRenderer.invoke('embed:theme')) === 'dark'); } catch {}
  }

  /* what the one big button does depends on what is on screen */

  // A big batch asks once, on the button itself: the first press arms it, a
  // second press within 4s goes. No system dialog over someone else's site.
  let armed = 0;

  function mainAction() {
    const sel = document.documentElement.classList.contains('mg-selecting');
    if (sel && selCount() > 0) return { label: '⬇ نزّل المتعلّم (' + selCount() + ')', run: downloadSelected };
    if (sel) return { label: '⬇ علّم على اللي عايزه', none: true, title: 'دوس على المربع اللي في ركن كل بوست' };
    let open = null;
    try { open = R.current(); } catch {}
    if (open && open.url) return { label: '⬇ نزّل ده', run: () => queue(open) };
    const n = allButtons().length;
    if (n > 1) return { label: '⬇ نزّل الكل (' + n + ')', run: downloadAllVisible, big: n >= 10, n };
    if (n === 1) return { label: '⬇ نزّل', run: downloadAllVisible };
    return { label: '⬇ نزّل', none: true, title: 'مفيش حاجة تتنزّل في الصفحة دي لسه' };
  }

  function refreshMain() {
    const a = mainAction();
    if (armed && Date.now() - armed < 4000 && a.big) return bar.setMain('✓ متأكد؟ دوس تاني (' + a.n + ')', true);
    armed = 0;
    bar.setMain(a.label, !a.none, a.title || '');
  }

  function runMain() {
    const a = mainAction();
    if (a.none) return;
    if (a.big && !(armed && Date.now() - armed < 4000)) { armed = Date.now(); refreshMain(); setTimeout(refreshMain, 4100); return; }
    armed = 0;
    const n = a.run();
    if (n) track(n);
    refreshMain();
  }

  function onSelect(on) {
    document.documentElement.classList.toggle('mg-selecting', on);
    if (!on) for (const cb of $$('.mg-sel:checked')) cb.checked = false;
    refreshMain();
  }


  /* ── auto-scroll + «download the whole channel» (R.autoScroll) ───────────
   * Scrolls the listing to its end by itself (random 0.8–1.6s pause so the
   * site is not hammered), stops when the count has not grown 3 steps in a
   * row, when the user presses stop, or when the site throws a captcha
   * (R.blocked). Posts are remembered as they pass, so a virtualised grid
   * cannot lose the top ones. «Whole channel» then queues everything that was
   * not downloaded before, in the order the page shows (Latest/Popular/Oldest). */

  const AS = { run: null, key: '', seen: new Map(), mode: '', note: '', resume: false };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function asStatus(text) {
    AS.note = text || '';
    bar.note(AS.note);
  }

  function asGather() {
    for (const btn of allButtons()) {
      const id = btn.getAttribute('data-vid');
      if (id && btn.getAttribute('data-url') && !AS.seen.has(id)) AS.seen.set(id, itemOf(btn));
    }
    return AS.seen.size;
  }

  function asPaint() {
    const scrollBtn = $('#mg-autoscroll'), chanBtn = $('#mg-channel');
    if (!scrollBtn) return;
    const running = !!AS.run;
    const scrolling = running && AS.mode === 'scroll';
    const chan = running && AS.mode === 'channel';
    bar.setTxt(scrollBtn, scrolling ? 'stop' : 'to-end', scrolling ? 'وقّف' : 'لآخر الصفحة');
    scrollBtn.classList.toggle('on', scrolling);
    const armedCh = AS.armed && Date.now() - AS.armed < 4000;
    bar.setTxt(chanBtn, chan ? 'stop' : 'list-down', chan ? 'وقّف' : armedCh ? 'متأكد؟ دوس تاني' : AS.resume && !running ? 'كمّل القناة' : 'نزّل القناة كلها');
    chanBtn.classList.toggle('on', chan || armedCh);
  }

  async function asLoop(mode) {
    const key = location.pathname + location.search;
    if (key !== AS.key) { AS.key = key; AS.seen = new Map(); }
    const run = { stop: false };
    AS.run = run; AS.mode = mode; AS.resume = false; asPaint();
    let last = asGather(), stalls = 0, end = false, why = '';
    while (!run.stop) {
      let blocked = '';
      try { blocked = (R.blocked && R.blocked()) || ''; } catch {}
      if (blocked) { why = blocked; break; }
      const n = asGather();
      if (n > last) { last = n; stalls = 0; } else stalls++;
      try { for (const card of (R.cards() || [])) attach(card); } catch {}
      refreshMain(); // same tick as the note, so the two numbers never disagree
      asStatus('بنزل لتحت وبعدّ الفيديوهات…'); // the count lives on the main button only
      if (stalls >= 3) { end = true; break; }
      const cards = allButtons();
      const lastCard = cards.length ? cards[cards.length - 1] : null;
      try {
        if (lastCard && lastCard.parentElement) lastCard.parentElement.scrollIntoView({ block: 'end' });
        window.scrollBy(0, 1200);
        const se = document.scrollingElement; if (se) se.scrollTop = se.scrollHeight;
      } catch {}
      await sleep(800 + Math.random() * 800 + (stalls ? 1200 : 0));
    }
    AS.run = null; AS.resume = !!why || (run.stop && mode === 'channel'); asPaint();
    const n = asGather();
    if (why) { asStatus('وقفنا عند ' + n + ' فيديو: ' + why + '. حلّها ودوس «كمّل القناة».'); return; }
    if (run.stop) { asStatus('وقفنا عند ' + n + ' فيديو.'); return; }
    if (!end) return;
    if (mode === 'scroll') { asStatus('وصلنا لآخر الصفحة: ' + n + ' فيديو.'); return; }
    // channel: queue everything not downloaded before, in page order
    const todo = [], skipped = [];
    for (const it of AS.seen.values()) (downloaded.has(String(it.id)) ? skipped : todo).push(it);
    if (!todo.length) { asStatus('الـ ' + n + ' فيديو كلهم نازلين قبل كده.'); return; }
    const ids = todo.map((i) => String(i.id));
    for (const btn of allButtons()) if (ids.includes(btn.getAttribute('data-vid'))) { btn.dataset.done = '1'; paint(btn); }
    queue(todo); track(todo.length);
    asStatus('بننزّل ' + todo.length + ' من ' + n + (skipped.length ? '، و' + skipped.length + ' نازلين قبل كده' : '') + '.');
    asWatch(ids, n, skipped.length);
  }

  // When the queue drains, count what really landed (the app's downloaded list).
  async function asWatch(ids, n, skipped) {
    let calm = 0;
    for (let i = 0; i < 4000 && calm < 3; i++) {
      await sleep(3000);
      let active = 1;
      try { active = (await ipcRenderer.invoke('embed:active')).active || 0; } catch {}
      calm = active === 0 && Date.now() - lastQueued > 4000 ? calm + 1 : 0;
      if (AS.run) return;
    }
    let got = null;
    try { got = await ipcRenderer.invoke('embed:downloadedIds'); } catch {}
    if (!Array.isArray(got)) return;
    const have = new Set(got.map(String));
    const ok = ids.filter((id) => have.has(id)).length;
    asStatus('نزل ' + ok + ' من ' + ids.length + (ids.length - ok ? '، و' + (ids.length - ok) + ' ماتنزّلوش' : '') + '.');
  }

  function asToggle(mode) {
    if (AS.run) { AS.run.stop = true; return; }
    // The whole channel is a big job: the first press arms, the second goes.
    if (mode === 'channel' && !AS.resume && !(AS.armed && Date.now() - AS.armed < 4000)) {
      AS.armed = Date.now(); asPaint(); setTimeout(asPaint, 4100);
      return;
    }
    AS.armed = 0;
    asLoop(mode);
  }

  function asButtons() {
    const a = bar.txt('to-end', 'لآخر الصفحة', 'ينزل لآخر الصفحة لوحده ويعدّ الفيديوهات', () => asToggle('scroll'));
    a.id = 'mg-autoscroll'; a.style.display = 'none';
    const c = bar.txt('list-down', 'نزّل القناة كلها', 'ينزل لآخر الحساب وينزّل كل اللي مانزلش قبل كده، بنفس الترتيب', () => asToggle('channel'));
    c.id = 'mg-channel'; c.style.display = 'none';
    return [a, c];
  }

  function asSync(listing) {
    const a = $('#mg-autoscroll'), c = $('#mg-channel');
    if (!a) return;
    const mode = R.autoScroll ? R.autoScroll() : '';
    a.style.display = listing && mode ? '' : 'none';
    c.style.display = listing && mode === 'profile' ? '' : 'none';
    if (AS.key && AS.key !== location.pathname + location.search && !AS.run) { AS.seen = new Map(); AS.key = ''; AS.resume = false; asStatus(''); asPaint(); }
  }

  /* progress: «3 / 12» + a hairline under the bar, only while downloading */

  let total = 0, lastQueued = 0, idlePolls = 0, pollTimer = null;

  function showProgress(done) { bar.progress(done, total); }


  async function poll() {
    let active = 0;
    try { active = (await ipcRenderer.invoke('embed:active')).active || 0; } catch {}
    const settled = Date.now() - lastQueued > 4000;
    idlePolls = (active === 0 && settled) ? idlePolls + 1 : 0;
    showProgress(total - active);
    if (idlePolls >= 2) {
      showProgress(total);
      clearInterval(pollTimer); pollTimer = null;
      setTimeout(() => { if (!pollTimer) { total = 0; showProgress(0); } }, 2500);
    }
  }

  function track(n) {
    total += n;
    lastQueued = Date.now();
    idlePolls = 0;
    showProgress(0);
    if (!pollTimer) pollTimer = setInterval(poll, 1000);
  }

  async function stopAll() {
    try { await ipcRenderer.invoke('embed:stopAll'); } catch {}
    total = 0; idlePolls = 0;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    showProgress(0);
  }

  /* ── "the site came back empty": one calm line, one action ────────── */

  const EMPTY_AFTER_MS = 9000;
  let emptySince = 0, sawCards = false, lastKey = '', reloaded = false;

  function needsLogin() { return /login|accounts\/|signin/i.test(location.pathname + location.search); }

  let rescueShown = false;
  function rescueNote(text, login) {
    if (!text) { if (rescueShown) { rescueShown = false; if (!AS.note) bar.note(''); } return; }
    rescueShown = true;
    bar.note(text, login
      ? { icon: 'key', label: 'سجّل دخول', onClick: () => ipcRenderer.invoke('embed:relogin').catch(() => {}) }
      : { icon: 'search', label: 'جرّب كلمة تانية', onClick: () => ipcRenderer.invoke('embed:retype').catch(() => {}) });
  }

  // Waits before accusing anyone: an empty grid a second after navigating is
  // just a grid still loading. Still empty after the first wait: one reload;
  // only a second wait shows the line.
  function updateRescue(listing) {
    const key = location.pathname + location.search;
    if (key !== lastKey) { lastKey = key; emptySince = Date.now(); sawCards = false; reloaded = false; rescueNote(''); }
    if (allButtons().length > 0) sawCards = true;
    if (!listing || sawCards) return rescueNote('');
    // The platform's own note explains this blank (and a reload would only reset the sort).
    try { if (R.keepEmpty && R.keepEmpty()) { rescueNote(''); emptySince = Date.now(); return; } } catch {}
    const waited = Date.now() - emptySince;
    if (!reloaded && waited > EMPTY_AFTER_MS && !needsLogin()) {
      reloaded = true; emptySince = Date.now();
      try { location.reload(); } catch {}
      return;
    }
    if (waited <= EMPTY_AFTER_MS) return rescueNote('');
    const login = needsLogin();
    rescueNote(login ? 'الموقع عايزك تسجّل دخول الأول.' : 'مفيش نتايج للبحث ده.', login);
  }

  function injectToolbar() {
    if ($('#mg-toolbar') || !document.body) return;
    const extras = [];
    for (const extra of (R.buttons({ mkBtn, queue, currentFolder, btnStyle }) || [])) {
      extra.className = 'mgb-txt';
      extras.push(extra);
    }
    if (R.autoScroll) extras.unshift(...asButtons());
    const el = bar.build({
      folder: defaultFolder,
      onFolder: () => syncChip(),
      onOpenFolder: () => ipcRenderer.invoke('embed:openFolder', currentFolder()),
      main: runMain,
      onSelect,
      save: save.button(),
      onStop: stopAll,
      extras,
      menu: [{ icon: 'reset', label: 'شيل علامات «اتنزّل»', onClick: resetMarks }],
      onBack: () => { try { history.back(); } catch {} },
      onClose: () => ipcRenderer.invoke('embed:close').catch(() => {}),
    });
    syncTheme();
    setInterval(syncTheme, 4000);
    (document.body || document.documentElement).appendChild(el);
    pushPageDown();
    setTimeout(pushPageDown, 400);
    ipcRenderer.invoke('embed:baseDir').then((b) => { baseDir = b || ''; syncChip(); }).catch(() => {});
    save.startFolder();
  }

  // «احفظ القناة»: the channel of the open post, else the one whose page this is.
  function saveTarget(open) {
    if (open && open.url) {
      const o = saveMeta.openOwner(R.platform, open);
      return o ? { id: 'account:' + o.key, read: () => saveMeta.readOpenOwner(R.platform, o) } : null;
    }
    const a = accountOf(R.platform, location.href);
    return a ? { id: 'account:' + a.key, read: () => saveMeta.account(R.platform, a) } : null;
  }

  function syncChip() {
    const name = currentFolder();
    bar.setPath([baseDir, name].filter(Boolean).join('\\'));
  }


  /* ── the loop ─────────────────────────────────────────────────────── */

  function tick() {
    try {
      injectStyle();
      injectToolbar();
      pushPageDown();
      // No net: the site never came, only the browser's empty page.
      if (location.protocol === 'chrome-error:') return bar.note('الصفحة مافتحتش، اتأكد من النت.', { icon: 'reset', label: 'جرّب تاني', onClick: () => ipcRenderer.invoke('embed:reload').catch(() => {}) });
      let listing = false;
      try { listing = !!R.listing(); } catch {}
      // Off a listing page every grid button is hidden, so none of them can
      // bleed over an opened post.
      document.documentElement.classList.toggle('mg-hide-btns', !listing);
      document.documentElement.classList.toggle('mg-own-page', !!accountOf(R.platform, location.href));
      let open = null;
      try { open = R.current(); } catch {}
      if (listing) { for (const card of (R.cards() || [])) attach(card); }
      refreshMain(); // after attaching, so the count matches what's on the page
      save.page(saveTarget(open));
      if (R.rescue) updateRescue(listing);
      if (R.autoScroll) asSync(listing);
      R.onTick();
    } catch (e) {
      // The sweep runs every 1.5s, so log the reason once instead of
      // swallowing the same failure forever — a silent catch here is how a
      // missing toolbar becomes "the buttons just disappeared".
      if (!tick.reported) { tick.reported = true; console.error('[MediaGrab] toolbar tick failed:', e && (e.stack || e.message)); }
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tick);
  else setTimeout(tick); // after the site's own rules file has finished loading
  // Platforms load lazily on scroll, so keep sweeping for new posts.
  setInterval(tick, R.scanMs);
  refreshMarks();
  setInterval(refreshMarks, 3000);

  return { queue, currentFolder, btnStyle, mkBtn, ipcRenderer, tick };
};
