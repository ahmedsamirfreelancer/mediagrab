/**
 * MediaGrab: client.
 *
 * The app is one box and a download list. It never renders a platform's
 * content (one exception: YouTube keyword results, by decision). A video link
 * downloads straight away; several links download together; anything else (a
 * word, a profile, a page) opens the REAL site in its own window with a
 * download button on every post. What is clicked there lands in the list
 * through `embed:download`.
 */
(function () {
  'use strict';
  // the one counting formatter (DETAILS-STANDARD §8): 1 دقيقة · 2 دقيقتين · 3–10 دقايق · 11+ دقيقة
  const arN = (n, one, two, few, many) => { n = +n || 0; const a = Math.abs(n) % 100; return n === 1 ? one : n === 2 ? two : (a >= 3 && a <= 10) ? `${n} ${few}` : `${n} ${many}`; };
  const { el, icon, iconBtn, toast, ask, seg, segSet, busy } = window.MGUI;
// message beside the button that was just pressed · or on the link box (outline + one line under it)
const toastN = (m, t, ms) => toast(m, t, ms);
const toastF = (m, t, ms) => toast(m, t, ms, [], { field: document.querySelector('#launcher .box') });
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => document.querySelectorAll(sel);

  // ─── State ──────────────────────────────────────────
  const state = {
    platform: 'tiktok',
    queue: new Map(),
    activeBatch: null,
    product: null,
    env: { platform: 'win32', sep: '\\', home: '', defaultOutputDir: '' },
    settings: { outputDir: '', quality: 'best' },
  };
  // Engine options the UI no longer exposes keep these fixed values.
  const FIXED = {
    concurrent: 3, filenameTemplate: '{title}', skipExisting: true, organizeByAuthor: false,
    notifyOnComplete: true, speedLimitKBps: 0, downloadSubs: false, cookiesFile: '', customArgs: '',
  };
  const QUALITIES = ['best', '720', '480'];
  const SETTINGS_KEY = 'mediagrab_settings';
  const LAST_SUB_KEY = 'mediagrab_last_subfolder';
  const PLATFORM_KEY = 'mediagrab_platform';

  const dom = {
    page: $('#page'),
    mainInput: $('#main-input'),
    goBtn: $('#go-btn'),
    goLabel: $('#go-label'),
    goIcon: $('#go-icon'),
    subfolderInput: $('#subfolder-input'),
    folderChip: $('#folder-chip'),
    folderChipName: $('#folder-chip-name'),
    folderPop: $('#folder-pop'),
    folderList: $('#folder-list'),
    folderSuggest: $('#folder-suggest'),
    queueList: $('#queue-list'),
    queueCount: $('#queue-count'),
    queueEmpty: $('#queue-empty'),
    stopAllBtn: $('#stop-all-btn'),
    clearBtn: $('#clear-completed-btn'),
    settingsModal: $('#settings-modal'),
  };

  /* ─── The platforms ───────────────────────────────────────────────────────
   * `post` tells a single video apart from everything else on the same site:
   * a link that matches downloads; one that doesn't opens in a window. */
  const PLATFORMS = {
    tiktok: { name: 'تيك توك', site: /tiktok\.com|vm\.tiktok/i, post: /\/(video|photo)\/\d+|vm\.tiktok\.com\//i, id: /\/(?:video|photo)\/(\d+)/ },
    youtube: { name: 'يوتيوب', site: /youtube\.com|youtu\.be/i, post: /[?&]v=[\w-]{11}|youtu\.be\/[\w-]{11}|\/shorts\/[\w-]{11}/i, id: /(?:[?&]v=|youtu\.be\/|\/shorts\/)([\w-]{11})/ },
    instagram: { name: 'إنستجرام', site: /instagram\.com|instagr\.am/i, post: /\/(p|reel|tv)\/[^/?]+/i, id: /\/(?:p|reel|tv)\/([^/?]+)/ },
    facebook: { name: 'فيسبوك', site: /facebook\.com|fb\.watch|fb\.com/i, post: /[?&]v=\d+|\/reel\/\d+|\/videos\/\d+|fb\.watch\//i, id: /(?:[?&]v=|\/reel\/|\/videos\/)(\d+)/ },
    pinterest: { name: 'بنترست', site: /pinterest\.com|pin\.it/i, post: /\/pin\/\d+|pin\.it\//i, id: /\/pin\/(\d+)/ },
  };
  const platformName = (key) => (PLATFORMS[key] || {}).name || key;
  const isAndroid = () => state.env.platform === 'android';

  function detectPlatform(url) {
    for (const [key, p] of Object.entries(PLATFORMS)) if (p.site.test(url)) return key;
    return null;
  }
  function isValidUrl(s) {
    if (!s) return false;
    try { const u = new URL(s); return u.protocol === 'http:' || u.protocol === 'https:'; } catch { return false; }
  }
  const isSinglePost = (key, url) => !!(PLATFORMS[key] && PLATFORMS[key].post.test(url));
  const linksIn = (text) => (text || '').split(/[\s,;]+/).map((s) => s.trim()).filter(isValidUrl);

  // A download is named from the post's id, never the raw URL (a URL as a
  // filename came out as "https___www...mp4", which Windows would not open).
  function nameFor(key, url) {
    const p = PLATFORMS[key];
    const m = p && p.id && url.match(p.id);
    return m ? `${key}_${m[1]}` : '';
  }

  // ─── Socket ─────────────────────────────────────────
  function initSocket() {
    const socket = io({ transports: ['websocket', 'polling'], reconnection: true });
    socket.on('connect', async () => {
      try {
        const data = await (await fetch('/api/active')).json();
        for (const it of data.active || []) {
          if (!state.queue.has(it.id)) addQueueItem({ id: it.id, title: it.title, status: it.status, progress: 0 });
        }
      } catch (e) { console.warn('[ui] active', e); }
    });
    socket.on('download:progress', (d) => {
      // yt-dlp's last buffered lines can land after a cancel or finish; a closed row stays closed.
      const cur = state.queue.get(d.id);
      if (cur && (cur.status === 'cancelled' || cur.status === 'completed')) return;
      if (d.status === 'cancelled') return updateQueueItem(d.id, { status: 'cancelled' });
      if (!cur) addQueueItem({ id: d.id, title: d.title || 'فيديو', status: 'downloading', progress: d.progress || 0 });
      updateQueueItem(d.id, { progress: d.progress, speed: d.speed, eta: d.eta || estimateEta(state.queue.get(d.id), d.progress), title: d.title, status: 'downloading' });
    });
    // No ETA from the engine (streamed videos): estimate from this row's own pace, after a few seconds of it.
    function estimateEta(item, p) {
      if (!item || !(p > 0)) return '';
      const now = Date.now();
      if (item._t0 == null || p < item._p0) { item._t0 = now; item._p0 = p; return ''; }
      const dt = (now - item._t0) / 1000, dp = p - item._p0;
      if (dt < 4 || dp <= 0) return '';
      return Math.round(((100 - p) * dt) / dp);
    }
    socket.on('download:complete', (d) => {
      updateQueueItem(d.id, { progress: 100, status: 'completed', filePath: d.filePath, title: d.title, note: d.copied ? 'متنزّل قبل كده' : d.dedupe || d.skipped ? 'موجود قبل كده' : '' });
      if (!inBatch(d.id) && d.filePath) {
        toast('اتنزّل: ' + truncate(d.title || 'فيديو', 48), 'success', 6000, [
          { label: 'شغّل', onClick: () => openDownloadedFile(d.filePath) },
          { label: 'الفولدر', onClick: () => openDownloadedFolder(d.filePath) },
        ]);
      }
      onTaskFinished(d.id, d.skipped ? 'skipped' : 'completed');
    });
    socket.on('download:error', (d) => {
      updateQueueItem(d.id, { status: 'error', error: d.error });
      if (!inBatch(d.id)) {
        const it = state.queue.get(d.id);
        toast('ماتنزّلش: ' + truncate((it && it.title) || d.title || 'فيديو', 40), 'error', 9000, [{ label: 'جرّب تاني', onClick: () => retryDownload(d.id) }]);
      }
      onTaskFinished(d.id, 'error');
    });
    socket.on('download:queued', (d) => {
      if (!state.queue.has(d.id)) addQueueItem({ id: d.id, title: d.title || 'فيديو', status: 'queued', progress: 0 });
      else updateQueueItem(d.id, { status: 'queued', progress: 0 });
    });
    socket.on('download:cancelled', (d) => updateQueueItem(d.id, { status: 'cancelled' }));
  }

  // ─── API ────────────────────────────────────────────
  async function apiCall(endpoint, body, method = 'POST') {
    const opts = { method, headers: { 'Content-Type': 'application/json' } };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(`/api${endpoint}`, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }
  const engineOpts = () => Object.assign({ quality: state.settings.quality }, FIXED);
  const currentBase = () => (state.settings.outputDir || '').trim() || state.env.defaultOutputDir || '';

  // One link → the list. A fresh id every time, so the same link twice is two rows.
  async function startDownload(url, info = {}) {
    if (!isValidUrl(url)) return toastF('اللينك ده مش مظبوط', 'warning');
    const id = generateId();
    const platform = info.platform || detectPlatform(url) || state.platform;
    addQueueItem({ id, title: info.title || url, thumbnail: info.thumbnail || '', url, platform, status: 'queued', progress: 0 });
    try {
      await apiCall('/download', Object.assign(engineOpts(), {
        url, platform, id,
        title: info.title || '', author: info.author || '', kind: info.kind || null,
        outputDir: state.settings.outputDir,
        subfolder: state.product ? state.product.folder + (info.kind === 'image' ? '/صور' : '/فيديوهات') : getCurrentSubfolder(),
        downloadUrl: info.downloadUrl || null, hdDownloadUrl: info.hdDownloadUrl || null,
      }));
    } catch (err) {
      updateQueueItem(id, { status: 'error', error: err.message });
    }
  }

  /* Product mode (mediagrab://product…): every download is filed under
   * <base>/منتجات/<id name>/صور or /فيديوهات, whatever door it came through. */
  async function startBatchDownload(items, opts = {}) {
    const pr = state.product;
    if (pr && items.length && (!opts.subfolder || opts.subfolder === pr.folder)) {
      const imgs = items.filter((it) => it.kind === 'image');
      const vids = items.filter((it) => it.kind !== 'image');
      if (imgs.length) await startBatchRaw(imgs, Object.assign({}, opts, { subfolder: pr.folder + '/صور' }));
      if (vids.length) await startBatchRaw(vids, Object.assign({}, opts, { subfolder: pr.folder + '/فيديوهات' }));
      return;
    }
    return startBatchRaw(items, opts);
  }

  // Rows are created with ids we control, and those exact ids go to the server
  // so its progress events land on our rows.
  async function startBatchRaw(items, opts = {}) {
    if (!items.length) return;
    if (items.length >= 5 && !(await diskSpaceOk(items))) return;
    const list = items.map((it) => ({
      id: generateId(), url: it.url, title: it.title || 'فيديو', thumbnail: it.thumbnail || '',
      downloadUrl: it.downloadUrl || null, hdDownloadUrl: it.hdDownloadUrl || null,
      author: it.author || '', platform: it.platform || state.platform, kind: it.kind || null,
    }));
    for (const it of list) {
      // Keep where it was going, so a retry lands in the SAME folder.
      addQueueItem({ id: it.id, title: it.title, thumbnail: it.thumbnail, url: it.url, status: 'queued', progress: 0, platform: it.platform, kind: it.kind, batchOpts: opts });
    }
    if (list.length > 1) state.activeBatch = { ids: new Set(list.map((e) => e.id)), total: list.length, finished: 0, errors: 0 };
    try {
      await apiCall('/download', Object.assign(engineOpts(), {
        type: 'batch', platform: list[0].platform, url: list[0].url || '', selectedVideos: list,
        outputDir: opts.outputDir || state.settings.outputDir,
        subfolder: opts.subfolder !== undefined ? opts.subfolder : getCurrentSubfolder(),
        ignoreGlobalDedupe: opts.ignoreGlobalDedupe || false,
      }));
    } catch (err) {
      list.forEach((it) => updateQueueItem(it.id, { status: 'error', error: err.message }));
    }
  }

  // A full disk fails every item one by one, so warn before a big batch.
  async function diskSpaceOk(items) {
    try {
      const ds = await (await fetch('/api/disk-space')).json();
      if (!ds.supported) return true;
      const estimated = items.reduce((s, it) => s + (it.duration || 0), 0) * 200 * 1024;
      if (estimated <= ds.freeBytes * 0.9) return true;
      const gb = (b) => (b / 1024 ** 3).toFixed(1) + ' GB';
      return ask({ title: 'المساحة مش هتكفي غالبًا', text: `محتاج حوالي ${gb(estimated)} والفاضي ${gb(ds.freeBytes)}.`, yes: 'كمّل برضه', no: 'استنى' });
    } catch (e) { console.warn('[ui] disk', e); return true; }
  }

  async function cancelDownload(id) {
    try {
      await apiCall(`/cancel/${id}`, null, 'POST');
      updateQueueItem(id, { status: 'cancelled' });
    } catch (e) { toastN('معرفناش نوقّفه', 'error'); }
  }

  /* ─── The box ─────────────────────────────────────────────────────────────
   * One box, one button. What the button does is decided by what's in the
   * box, and its label says which before it's pressed. */
  function intent() {
    const text = (dom.mainInput.value || '').trim();
    if (!text) return { kind: 'empty' };
    const links = linksIn(text);
    if (links.length > 1) return { kind: 'many', links };
    if (!isValidUrl(text)) return { kind: 'word', text, yt: state.platform === 'youtube' && !isAndroid() };
    const key = detectPlatform(text) || state.platform;
    return isSinglePost(key, text) ? { kind: 'one', url: text, key } : { kind: 'page', url: text, key };
  }

  function updateGoButton() {
    const it = intent();
    const L = {
      empty: ['نزّل', 'download', 'الصق لينك فيديو'],
      one: ['نزّل', 'download', `فيديو من ${platformName(it.key)}: هينزل على طول`],
      many: [`نزّل ${it.links ? it.links.length : ''}`, 'download', 'كل اللينكات هتنزل في نفس الفولدر'],
      page: ['افتح', 'external', `هتتفتح في شباك ${platformName(it.key)} وعليها أزرار تحميل`],
      word: [it.yt ? 'دوّر' : 'دوّر', 'search', it.yt ? 'هنعرض فيديوهات يوتيوب الطويلة هنا' : `هندوّر في ${platformName(state.platform)}، وتقدر تغيّر الموقع من تحت`],
    }[it.kind];
    dom.goLabel.textContent = L[0];
    dom.goIcon.setAttribute('href', '#i-' + L[1]);
    dom.goBtn.dataset.tip = L[2];
  }

  function clearBox() { dom.mainInput.value = ''; updateGoButton(); }

  function go() {
    const it = intent();
    if (it.kind === 'empty') { dom.mainInput.focus(); return toastF('الصق لينك أو اكتب كلمة', 'info', 2500); }
    if (it.kind === 'many') {
      startBatchDownload(it.links.map((u) => { const k = detectPlatform(u) || state.platform; return { url: u, platform: k, title: nameFor(k, u) || u }; }));
      return clearBox();
    }
    if (it.kind === 'one') { startDownload(it.url, { platform: it.key, title: nameFor(it.key, it.url) }); return clearBox(); }
    if (it.kind === 'page') return openPopup(it.key, { url: it.url });
    if (it.yt) return ytSearch(it.text);
    openPopup(state.platform, { query: it.text });
  }

  async function openPopup(key, opts = {}, btn = dom.goBtn) {
    const api = window.electronAPI && window.electronAPI.embed;
    if (!api) return toastN('فتح المواقع على الكمبيوتر والموبايل بس', 'warning');
    busy(btn);
    const r = await api.open(key, Object.assign({ base: currentBase() }, opts));
    if (r && r.success === false) toastN('الموقع مافتحش، اتأكد من النت', 'error');
  }

  function selectPlatform(key) {
    state.platform = key;
    $$('.site').forEach((b) => {
      const on = b.dataset.platform === key;
      b.classList.toggle('on', on);
      b.setAttribute('aria-checked', String(on));
    });
    try { localStorage.setItem(PLATFORM_KEY, key); } catch (e) { console.warn('[ui] storage', e); }
    try { const u = new URL(location.href); if (u.searchParams.get('p') !== key) { u.searchParams.set('p', key); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } } catch (e) { console.warn('[ui] history', e); }
    updateGoButton();
  }

  // A pill picks where a word goes; with something in the box it opens it there.
  function onSite(key) {
    const was = state.platform;
    selectPlatform(key);
    const text = (dom.mainInput.value || '').trim();
    const pill = document.querySelector(`.site[data-platform="${key}"]`);
    if (!text) return was === key ? openPopup(key, {}, pill) : dom.mainInput.focus();
    if (isValidUrl(text)) return openPopup(key, { url: text }, pill);
    if (key === 'youtube' && !isAndroid()) return ytSearch(text);
    openPopup(key, { query: text }, pill);
  }

  /* ─── YouTube search inside the app ───────────────────────────────────────
   * The one exception to «no platform content inside»: a YouTube keyword shows
   * long videos only, plays them from the extracted stream, downloads in place. */
  const yt = { token: 0, current: null };

  function ytClose() { dom.page.classList.remove('has-yt'); $('#yt-results').classList.add('hidden'); $('#yt-grid').textContent = ''; yt.token++; }
  function ytDownload(it) { startDownload('https://www.youtube.com/watch?v=' + it.id, { platform: 'youtube', title: it.title, thumbnail: it.thumb }); }

  function ytPlay(it) {
    const video = $('#yt-player');
    const msg = $('#yt-player-msg');
    yt.current = it;
    $('#yt-player-title').textContent = it.title;
    msg.textContent = 'ثواني… بنجهّز الفيديو';
    video.pause();
    $('#yt-player-modal').classList.remove('hidden');
    video.onerror = () => { if (yt.current === it) msg.textContent = 'مش راضي يشتغل هنا. نزّله أحسن'; };
    video.onloadeddata = () => { msg.textContent = ''; };
    video.src = '/api/yt/play?id=' + encodeURIComponent(it.id);
    video.play().catch(() => {});
  }
  function ytClosePlayer() {
    const v = $('#yt-player');
    v.pause(); v.removeAttribute('src'); v.load();
    yt.current = null;
    $('#yt-player-modal').classList.add('hidden');
  }

  function ytCard(it) {
    const card = el('div', 'yt-card');
    const thumb = el('button', 'yt-thumb');
    thumb.type = 'button';
    thumb.dataset.tip = 'شغّل';
    const img = el('img'); img.src = it.thumb; img.alt = ''; img.loading = 'lazy';
    const play = el('span', 'yt-play'); play.appendChild(icon('play'));
    thumb.append(img, el('span', 'yt-dur', formatDuration(it.duration)), play);
    thumb.addEventListener('click', () => ytPlay(it));
    const meta = el('div', 'yt-meta');
    meta.append(el('div', 'yt-title', it.title), el('div', 'yt-channel', it.channel));
    const actions = el('div', 'yt-card-actions');
    const dl = el('button', 'btn btn-secondary btn-sm');
    dl.type = 'button';
    dl.append(icon('download'), document.createTextNode('نزّل'));
    dl.addEventListener('click', () => { ytDownload(it); dl.disabled = true; dl.lastChild.textContent = 'في التحميلات'; });
    actions.append(dl);
    card.append(thumb, meta, actions);
    return card;
  }

  async function ytSearch(q) {
    const my = ++yt.token;
    const status = $('#yt-status');
    const grid = $('#yt-grid');
    $('#yt-results').classList.remove('hidden');
    dom.page.classList.add('has-yt');
    grid.textContent = '';
    $('#yt-count').textContent = '';
    status.textContent = '';
    // Placeholder cards the size of real ones: the page keeps its shape while it searches.
    grid.setAttribute('aria-busy', 'true');
    for (let i = 0; i < 6; i++) {
      const sk = el('div', 'yt-card sk');
      const m = el('div', 'yt-meta');
      m.append(el('div', 'sk-line'), el('div', 'sk-line short'));
      sk.append(el('div', 'yt-thumb'), m, el('div', 'yt-card-actions', ''));
      sk.lastChild.appendChild(el('div', 'sk-btn'));
      grid.appendChild(sk);
    }
    try {
      const r = await fetch('/api/yt/search?q=' + encodeURIComponent(q));
      const j = await r.json();
      if (my !== yt.token) return;
      grid.textContent = ''; grid.removeAttribute('aria-busy');
      if (!r.ok) throw new Error(j.error || 'fail');
      if (!j.items.length) { status.textContent = 'مفيش فيديوهات طويلة للكلمة دي. جرّب كلمة تانية'; return; }
      status.textContent = '';
      $('#yt-count').textContent = arN(j.items.length, 'فيديو واحد', 'فيديوهين', 'فيديوهات', 'فيديو');
      j.items.forEach((it) => grid.appendChild(ytCard(it)));
    } catch (e) {
      console.warn('[ui] yt search', e);
      if (my === yt.token) {
        grid.textContent = ''; grid.removeAttribute('aria-busy');
        status.textContent = 'البحث ماشتغلش، اتأكد من النت. ';
        const again = el('button', 'btn btn-secondary btn-sm', 'جرّب تاني');
        again.type = 'button'; again.addEventListener('click', () => ytSearch(q));
        status.appendChild(again);
      }
    }
  }

  /* ─── Folder chip ─────────────────────────────────────────────────────────
   * The base folder lives in Settings; the chip picks the sub-folder the next
   * downloads land in, remembered across restarts. */
  const cleanName = (s) => String(s || '').replace(/[\\/:*?"<>|]/g, '').trim();
  const getCurrentSubfolder = () => (dom.subfolderInput.value || '').trim();

  function setSubfolder(name) {
    dom.subfolderInput.value = name;
    try { localStorage.setItem(LAST_SUB_KEY, name); } catch (e) { console.warn('[ui] storage', e); }
    updateFolderUI();
  }

  function updateFolderUI() {
    const base = currentBase();
    const baseName = base.split(/[\\/]/).filter(Boolean).pop() || 'التنزيلات';
    const sub = getCurrentSubfolder();
    dom.folderChipName.textContent = sub ? sub.split('/').pop() : baseName;
    const sep = state.env.sep || '\\';
    dom.folderChip.removeAttribute('title');
    dom.folderChip.dataset.tip = 'بينزّل في: \u2068' + (sub ? base + sep + sub.split('/').join(sep) : base) + '\u2069 (Ctrl+L)';
    const out = $('#output-dir-text');
    if (out) out.textContent = base;
    // The popups show the same base path in their own toolbar.
    const api = window.electronAPI && window.electronAPI.embed;
    if (api && api.setBaseDir) api.setBaseDir(base);
  }

  async function renderFolderList() {
    dom.folderList.textContent = '';
    let folders = [];
    try { folders = (await apiCall('/folders?base=' + encodeURIComponent(currentBase()), null, 'GET')).folders || []; } catch (e) { console.warn('[ui] folders', e); }
    const cur = getCurrentSubfolder();
    const add = (name, label, count) => {
      const row = el('button', 'pop-item' + (name === cur ? ' current' : ''));
      row.type = 'button';
      row.append(icon(name === cur ? 'check' : 'folder'), el('span', '', label));
      if (count != null) row.appendChild(el('small', '', String(count)));
      row.addEventListener('click', () => { setSubfolder(name); toggleFolderPop(false); });
      dom.folderList.appendChild(row);
    };
    add('', currentBase().split(/[\\/]/).filter(Boolean).pop() || 'الفولدر الأساسي', null);
    for (const f of folders) add(f.name, f.name, f.count);
  }

  function toggleFolderPop(open) {
    const show = open === undefined ? dom.folderPop.classList.contains('hidden') : open;
    dom.folderPop.classList.toggle('hidden', !show);
    dom.folderChip.setAttribute('aria-expanded', String(show));
    if (!show) return;
    dom.subfolderInput.value = '';
    // A product name already typed in the box is offered, never forced.
    const text = (dom.mainInput.value || '').trim();
    const suggest = text && !isValidUrl(text) && text.length < 60 ? cleanName(text) : '';
    dom.folderSuggest.classList.toggle('hidden', !suggest);
    dom.folderSuggest.textContent = '';
    if (suggest) dom.folderSuggest.append(icon('folder-plus'), el('span', '', suggest));
    dom.folderSuggest.dataset.name = suggest;
    renderFolderList();
    dom.subfolderInput.focus();
  }

  function bindFolderPicker() {
    try { dom.subfolderInput.value = localStorage.getItem(LAST_SUB_KEY) || ''; } catch (e) { console.warn('[ui] storage', e); }
    dom.folderChip.addEventListener('click', (e) => { e.stopPropagation(); toggleFolderPop(); });
    dom.folderPop.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => toggleFolderPop(false));
    dom.subfolderInput.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const name = cleanName(dom.subfolderInput.value);
      if (!name) return;
      setSubfolder(name);
      toggleFolderPop(false);
    });
    dom.folderSuggest.addEventListener('click', () => {
      if (dom.folderSuggest.dataset.name) setSubfolder(dom.folderSuggest.dataset.name);
      toggleFolderPop(false);
    });
    $('#folder-numbered').addEventListener('click', async () => {
      try {
        const r = await apiCall('/next-subfolder', { outputDir: currentBase(), prefix: '' });
        if (r && r.name) setSubfolder(r.name);
      } catch (e) { console.warn('[ui] next-subfolder', e); toastN('معرفناش نرقّم، اكتب اسم بإيدك', 'warning'); }
      toggleFolderPop(false);
    });
    $('#folder-pick').addEventListener('click', () => { toggleFolderPop(false); pickBaseFolder(); });
    $('#folder-open').addEventListener('click', () => {
      toggleFolderPop(false);
      const sep = state.env.sep || '\\';
      const sub = getCurrentSubfolder();
      openDir(currentBase() + (sub ? sep + sub.split('/').join(sep) : ''));
    });
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey && e.key.toLowerCase() === 'l') || e.key === 'F2') { e.preventDefault(); showView('home'); toggleFolderPop(true); }
      else if (e.key === 'Escape') toggleFolderPop(false);
    });
  }

  function openDir(dir) {
    const sh = window.electronAPI && window.electronAPI.shell;
    if (!sh) return;
    sh.openPath(dir).then((d) => { if (d && d.success === false) toastN('الفولدر لسه فاضي، هيتعمل أول ما ينزل فيه حاجة', 'info'); });
  }

  async function pickBaseFolder() {
    const api = window.electronAPI && window.electronAPI.dialog;
    if (!api) return;
    const r = await api.pickFolder(currentBase());
    if (!r || !r.success) return;
    state.settings.outputDir = r.path;
    saveSettings();
    setSubfolder('');
  }

  // ─── Views ──────────────────────────────────────────
  const TAB = { home: 'home-btn', ads: 'adlib-menu-btn', saved: 'saved-menu-btn' };
  // «المحفوظات» also opens one product: #saved/<id>
  const viewInUrl = () => (location.hash === '#ads' ? 'ads' : /^#saved(\/|$)/.test(location.hash) && window.MGSaved.ready ? 'saved' : 'home');
  function showView(v, fromHistory) {
    const ads = v === 'ads', saved = v === 'saved';
    $('#launcher').classList.toggle('hidden', ads || saved);
    $('#adlib-section').classList.toggle('hidden', !ads);
    $('#saved-section').classList.toggle('hidden', !saved);
    dom.page.classList.toggle('wide', saved);
    for (const id of ['queue-section', 'yt-results']) $('#' + id).classList.toggle('off', ads || saved);
    segSet($('.top .seg'), (b) => b.id === TAB[v]);
    $$('.top .seg button').forEach((b) => b.setAttribute('aria-selected', String(b.classList.contains('on'))));
    // the view lives in the URL and the back button steps between views (DETAILS-STANDARD §2)
    try { const want = ads ? '#ads' : saved ? '#saved' : ''; if ((location.hash || '') !== want && !fromHistory) history.pushState(null, '', want || location.pathname + location.search); } catch (e) { console.warn('[ui] history', e); }
    if (saved) return window.MGSaved.show();
    (ads ? $('#ads-query') : dom.mainInput).focus();
  }

  /* ─── What the popups send back ───────────────────────────────────────────
   * One channel for every platform: { platform, items:[{url,id,kind}], folder }. */
  function bindEmbedDownloads() {
    const api = window.electronAPI && window.electronAPI.embed;
    if (api && api.onDownload) api.onDownload(onEmbedDownload);
    // Ad Library creatives carry a direct media URL + the advertiser's name.
    const fb = window.electronAPI && window.electronAPI.facebook;
    if (fb && fb.onAdLibDownload) fb.onAdLibDownload(onAdLibraryDownload);
  }

  function onEmbedDownload(data) {
    if (!data) return;
    const key = data.platform || state.platform;
    const raw = Array.isArray(data.items) ? data.items : Array.isArray(data.urls) ? data.urls.map((u) => ({ url: u })) : data.url ? [{ url: data.url, kind: data.kind }] : [];
    const items = raw.filter((it) => it && it.url).map((it) => ({ url: it.url, kind: it.kind || null, title: it.id ? `${key}_${it.id}` : it.url, platform: key }));
    if (items.length) startBatchDownload(items, { outputDir: currentBase(), subfolder: (data.folder || '').trim(), ignoreGlobalDedupe: true });
  }

  function onAdLibraryDownload(data) {
    if (!data || !Array.isArray(data.items)) return;
    const items = data.items.filter((it) => it && it.downloadUrl).map((it) => ({
      url: it.downloadUrl, downloadUrl: it.downloadUrl, kind: it.kind || 'image',
      title: it.title || ('fb_ad_' + (it.id || '')), author: (it.advertiser || '').trim() || 'fb-ads', platform: 'facebook-ad',
    }));
    if (items.length) startBatchDownload(items, { outputDir: currentBase(), subfolder: (data.folder || '').trim(), ignoreGlobalDedupe: true });
  }

  // ─── Product mode ───────────────────────────────────
  function openProduct(p) {
    if (!p || !(p.name || p.id)) return;
    const folder = 'منتجات/' + [p.id, p.name].filter(Boolean).join(' ');
    state.product = { id: p.id, name: p.name, image: p.image, folder };
    setSubfolder(folder);
    const box = $('#product-banner');
    box.classList.remove('hidden');
    const img = box.querySelector('img');
    img.src = p.image || '';
    img.classList.toggle('hidden', !p.image);
    box.querySelector('.pb-name').textContent = [p.id, p.name].filter(Boolean).join(' · ');
    $('#product-img').classList.toggle('hidden', !p.image);
    showView('home');
  }
  function closeProduct() { state.product = null; setSubfolder(''); $('#product-banner').classList.add('hidden'); }
  function bindProduct() {
    const api = window.electronAPI && window.electronAPI.product;
    if (!api) return;
    api.onOpen(openProduct);
    api.pending().then(openProduct).catch((e) => console.warn('[ui] product', e));
    $('#product-close').addEventListener('click', closeProduct);
    $('#product-img').addEventListener('click', () => { if (state.product && state.product.image) window.open('https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(state.product.image)); });
    $('#product-vid').addEventListener('click', () => state.product && openPopup('tiktok', { query: state.product.name }));
    $('#product-open').addEventListener('click', () => {
      if (!state.product) return;
      const sep = state.env.sep || '\\';
      openDir(currentBase() + sep + state.product.folder.split('/').join(sep));
    });
  }

  // ─── Batch tracking ─────────────────────────────────
  const inBatch = (id) => !!(state.activeBatch && state.activeBatch.ids.has(id));
  function onTaskFinished(id, kind) {
    const b = state.activeBatch;
    if (!b || !b.ids.has(id)) return;
    b.finished++;
    if (kind === 'error') b.errors++;
    if (b.finished < b.total) return;
    state.activeBatch = null;
    const ok = b.total - b.errors;
    if (b.errors) toast(`نزل ${ok} من ${b.total}، و${b.errors} ${b.errors === 1 ? 'ماتنزّلش' : 'ماتنزّلوش'}`, 'warning', 9000, [{ label: b.errors === 1 ? 'جرّبه تاني' : 'جرّبهم تاني', onClick: retryFailed }]);
    else toast(`نزلوا الـ ${b.total}`, 'success', 5000);
    notifyUser(b.errors ? `نزل ${ok} من ${b.total}` : `نزلوا الـ ${b.total}`);
  }
  function notifyUser(title) {
    if (!('Notification' in window) || document.hasFocus()) return;
    if (Notification.permission === 'granted') {
      try { new Notification(title, { icon: '/icon.png' }); } catch (e) { console.warn('[ui] notify', e); }
    } else if (Notification.permission !== 'denied') Notification.requestPermission();
  }

  async function checkInterrupted() {
    try {
      const list = (await (await fetch('/api/interrupted')).json()).interrupted || [];
      if (!list.length) return;
      const yes = await ask({ title: `فيه ${arN(list.length, 'تحميل', 'تحميلين', 'تحميلات', 'تحميل')} ماكملش المرة اللي فاتت`, text: 'تكمّلهم دلوقتي؟', yes: 'كمّلهم', no: 'سيبهم' });
      if (yes) startBatchDownload(list.map((t) => ({ url: t.url, title: t.title, downloadUrl: t.downloadUrl, hdDownloadUrl: t.hdDownloadUrl, author: t.author, platform: t.platform })));
      await fetch('/api/interrupted', { method: 'DELETE' });
    } catch (e) { console.warn('[ui] interrupted', e); }
  }

  // ─── The list ───────────────────────────────────────
  const STATUS = { queued: 'مستني دوره', downloading: '', completed: 'اتنزّل', error: 'ماتنزّلش', cancelled: 'اتلغى' };
  const rowOf = (id) => dom.queueList.querySelector(`[data-queue-id="${cssEscape(id)}"]`);

  function addQueueItem(item) {
    const yid = !item.thumbnail && item.url && item.url.match(PLATFORMS.youtube.id);
    if (yid && PLATFORMS.youtube.site.test(item.url)) item.thumbnail = `https://i.ytimg.com/vi/${yid[1]}/mqdefault.jpg`;
    state.queue.set(item.id, item);
    renderRow(item);
    updateQueueCount();
  }

  function renderRow(item) {
    let row = rowOf(item.id);
    if (!row) {
      row = el('div', 'row');
      row.dataset.queueId = item.id;
      const wrap = el('div', 'thumb-wrap');
      const th = el('div', 'thumb');
      wrap.append(th);
      const ok = el('span', 'ok-badge'); ok.appendChild(icon('check'));
      wrap.appendChild(ok);
      const main = el('div', 'row-main');
      const meta = el('div', 'row-meta');
      meta.append(el('span', 'st'), el('span', 'dot', '·'), el('span', 'x'));
      main.append(el('div', 'row-title'), meta);
      const bar = el('div', 'bar'); bar.appendChild(el('i'));
      row.append(wrap, main, el('div', 'row-act'), bar);
      row.addEventListener('dblclick', () => { const c = state.queue.get(item.id); if (c && c.filePath) openDownloadedFile(c.filePath); });
      dom.queueList.insertBefore(row, dom.queueEmpty.nextSibling);
    }
    paintRow(row, item);
  }

  function paintThumb(th, item) {
    if (item.thumbnail) {
      if (!th.querySelector('img') && !item._noThumb) {
        th.textContent = ''; delete th.dataset.ic;
        const img = el('img'); img.alt = ''; img.referrerPolicy = 'no-referrer';
        const drop = () => { item._noThumb = true; img.remove(); paintThumb(th, item); };
        img.onerror = drop;
        img.onload = () => { if (/ytimg\.com/.test(img.src) && img.naturalWidth <= 120) drop(); };
        img.src = item.thumbnail; th.appendChild(img);
      }
      if (!item._noThumb) return;
    }
    const want = PLATFORMS[item.platform] ? item.platform : item.platform === 'facebook-ad' ? 'megaphone' : 'link';
    if (th.dataset.ic !== want) { th.textContent = ''; th.appendChild(icon(want)); th.dataset.ic = want; }
  }

  function paintRow(row, item) {
    row.className = 'row ' + item.status;
    paintThumb(row.querySelector('.thumb'), item);
    const t = row.querySelector('.row-title');
    if (t.textContent !== item.title) { t.textContent = item.title; t.dataset.tip = item.title; }
    const pct = Math.round(item.progress || 0);
    const st = item.status === 'downloading' ? (pct || item.speed ? `${pct}%` : 'بيبدأ…') : STATUS[item.status] || item.status;
    let x = '';
    if (item.status === 'downloading') x = [fmtEta(item.eta), fmtSpeed(item.speed)].filter(Boolean).join(' · ');
    else if (item.status === 'completed') x = item.note || '';
    else if (item.status === 'error') x = shortError(item.error);
    row.querySelector('.st').textContent = st;
    row.querySelector('.x').textContent = x;
    row.querySelector('.dot').classList.toggle('hidden', !x);
    row.querySelector('.row-meta').dataset.tip = item.status === 'error' ? String(item.error || '') : '';
    row.querySelector('.bar i').style.width = pct + '%';
    const act = row.querySelector('.row-act');
    if (act.dataset.for === item.status + !!item.filePath) return;
    act.dataset.for = item.status + !!item.filePath;
    act.textContent = '';
    const id = item.id;
    if (item.status === 'queued' || item.status === 'downloading') act.append(iconBtn('x', 'وقّف', () => cancelDownload(id)));
    if (item.status === 'completed' && item.filePath) {
      act.append(iconBtn('play', 'شغّل', () => openDownloadedFile(state.queue.get(id).filePath)),
        iconBtn('folder-open', 'وريني مكانه', () => openDownloadedFolder(state.queue.get(id).filePath)),
        iconBtn('trash', 'امسحه من الجهاز', () => deleteFile(id), 'danger'));
    }
    if (item.status === 'error' || item.status === 'cancelled') act.append(iconBtn('retry', 'جرّب تاني', () => retryDownload(id)), iconBtn('x', 'شيله من القايمة', () => removeRow(id)));
  }

  // yt-dlp errors are long English traces; the row shows the gist, the tooltip the rest.
  function shortError(e) {
    const s = String(e || '');
    if (/private|login|sign in|cookies/i.test(s)) return 'محتاج تسجيل دخول';
    if (/not available|unavailable|removed|404/i.test(s)) return 'الفيديو مش متاح';
    if (/network|timed? ?out|ENOTFOUND|ECONN/i.test(s)) return 'النت فصل';
    if (/unsupported url/i.test(s)) return 'لينك مش مدعوم';
    if (/cannot write|permission|EACCES|EPERM/i.test(s)) return 'الفولدر ده مقفول، اختار غيره';
    if (/no space|ENOSPC/i.test(s)) return 'المساحة خلصت';
    return 'معرفناش ننزّله'; // the full reason is in the tooltip
  }
  /* "00:47" → «فاضل أقل من دقيقة», "02:10" → «فاضل دقيقتين», "1:20:00" → «فاضل ساعة و20 دقيقة». */
  function fmtEta(eta) {
    let sec = typeof eta === 'number' ? eta : NaN;
    if (typeof eta === 'string' && /^\d+(:\d+){1,2}$/.test(eta.trim())) sec = eta.trim().split(':').reduce((a, n) => a * 60 + Number(n), 0);
    if (!isFinite(sec) || sec <= 0) return '';
    if (sec < 15) return 'فاضل ثواني';
    if (sec < 60) return 'فاضل أقل من دقيقة';
    const mins = (m) => arN(m, 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة');
    const m = Math.round(sec / 60);
    if (m < 60) return 'فاضل ' + mins(m);
    const h = Math.floor(m / 60), rest = m % 60;
    const hrs = arN(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
    return 'فاضل ' + hrs + (rest >= 5 ? ' و' + mins(Math.round(rest / 5) * 5) : '');
  }
  /* "2.77MiB/s" → «2.8 ميجا/ث» */
  function fmtSpeed(sp) {
    const mm = /^([\d.]+)\s*([KMG]?)i?B\/s$/i.exec(String(sp || '').trim());
    if (!mm) return '';
    const n = parseFloat(mm[1]), u = { '': 'بايت', K: 'كيلو', M: 'ميجا', G: 'جيجا' }[mm[2].toUpperCase()];
    return `${n >= 10 ? Math.round(n) : Math.round(n * 10) / 10} ${u}/ث`;
  }

  function updateQueueItem(id, updates) {
    const item = state.queue.get(id);
    if (!item) return;
    // A pasted link labels its row with the URL; the first real title replaces it.
    const title = updates.title && isPlaceholder(item.title) ? updates.title : item.title;
    Object.assign(item, updates, { title });
    const row = rowOf(id);
    if (row) paintRow(row, item);
    updateQueueCount();
  }

  // Rows start labelled with the URL or a <platform>_<id> name until the real title arrives.
  const isPlaceholder = (t) => !t || /^https?:\/\//i.test(t) || /^[a-z-]+_[\w-]+$/i.test(t);

  function removeRow(id) {
    state.queue.delete(id);
    const r = rowOf(id);
    if (r) r.remove();
    updateQueueCount();
  }

  async function deleteFile(id) {
    const cur = state.queue.get(id);
    if (!cur || !cur.filePath) return;
    const yes = await ask({ title: 'تمسح الملف من الجهاز؟', text: cur.filePath, yes: 'امسحه', no: 'لأ', danger: true });
    if (!yes) return;
    try {
      const d = await (await fetch('/api/file', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filePath: cur.filePath }) })).json();
      if (!d.success) throw new Error('delete failed');
      removeRow(id);
      toastN('اتمسح', 'success', 2500);
    } catch (e) { console.warn('[ui] delete', e); toastN('معرفناش نمسحه', 'error'); }
  }

  function retryDownload(id) {
    const item = state.queue.get(id);
    if (!item || !item.url) return toastN('الصق اللينك تاني', 'warning');
    removeRow(id);
    if (item.batchOpts) return startBatchRaw([{ url: item.url, title: item.title, platform: item.platform, kind: item.kind }], item.batchOpts);
    startDownload(item.url, { title: item.title, platform: item.platform, thumbnail: item.thumbnail, downloadUrl: item.downloadUrl, hdDownloadUrl: item.hdDownloadUrl });
  }
  function retryFailed() { [...state.queue.values()].filter((q) => q.status === 'error').forEach((q) => retryDownload(q.id)); }

  function updateQueueCount() {
    const all = [...state.queue.values()];
    const active = all.filter((q) => q.status === 'downloading' || q.status === 'queued').length;
    const done = all.length - active;
    // Says what it counts, so «1» next to three rows never reads as the total.
    dom.queueCount.textContent = active ? arN(active, 'واحد شغّال', 'اتنين شغّالين', 'شغّالين', 'شغّالين') : '';
    delete dom.queueCount.dataset.tip;
    dom.stopAllBtn.classList.toggle('hidden', active < 2);
    dom.clearBtn.classList.toggle('hidden', done === 0);
    dom.queueEmpty.classList.toggle('hidden', all.length > 0);
    dom.page.classList.toggle('has-items', all.length > 0);
  }

  // Undo instead of «are you sure?»: the rows go now, the history is wiped only if nobody takes them back.
  function clearFinished() {
    const gone = [...state.queue.values()].filter((it) => !['downloading', 'queued'].includes(it.status));
    if (!gone.length) return;
    gone.forEach((it) => removeRow(it.id));
    let undone = false;
    const wipe = setTimeout(() => { if (!undone) apiCall('/downloads', null, 'DELETE').catch((e) => console.warn('[ui] clear', e)); }, 6500);
    const one = gone.length === 1;
    toast(one ? 'شلناه من القايمة، والملف زي ما هو' : `شلنا ${gone.length} من القايمة، والملفات زي ما هي`, 'info', 6000, [{
      label: one ? 'رجّعه' : 'رجّعهم', onClick: () => { undone = true; clearTimeout(wipe); gone.forEach((it) => { delete it._noThumb; addQueueItem(it); }); },
    }]);
  }

  async function stopAll() {
    const n = [...state.queue.values()].filter((q) => q.status === 'downloading' || q.status === 'queued').length;
    if (!n || !(await ask({ title: n === 1 ? 'توقّف التحميل؟' : `توقّف ${arN(n, 'التحميل', 'التحميلين', 'تحميلات', 'تحميل')}؟`, yes: 'وقّفهم', no: 'لأ', danger: true }))) return;
    try { await apiCall('/cancel-all', null, 'POST'); } catch (e) { toastN('معرفناش نوقّفهم', 'error'); }
  }

  function openDownloadedFile(p) {
    const sh = window.electronAPI && window.electronAPI.shell;
    if (!p || !sh) return;
    sh.openPath(p).then((d) => { if (!d || !d.success) toastN('الملف مش موجود مكانه', 'error'); }).catch(() => toastN('الملف مش موجود مكانه', 'error'));
  }
  function openDownloadedFolder(p) {
    const sh = window.electronAPI && window.electronAPI.shell;
    if (!p || !sh) return;
    sh.showItemInFolder(p).then((d) => { if (!d || !d.success) toastN('الفولدر مش موجود', 'error'); }).catch(() => toastN('الفولدر مش موجود', 'error'));
  }

  // ─── Settings: every change applies at once ─────────
  function loadSettings() {
    try { Object.assign(state.settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch (e) { console.warn('[ui] settings', e); }
    if (!QUALITIES.includes(state.settings.quality)) state.settings.quality = 'best';
  }
  function saveSettings() {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify({ outputDir: state.settings.outputDir, quality: state.settings.quality })); } catch (e) { console.warn('[ui] storage', e); }
    updateFolderUI();
    segSet($('#quality-seg'), (b) => b.dataset.q === state.settings.quality);
  }

  const LOGIN_PRE = { instagram: 'ig', facebook: 'fb', tiktok: 'tt' };
  async function refreshLogin(site) {
    const api = window.electronAPI && window.electronAPI[site];
    const pre = LOGIN_PRE[site];
    if (!api) return;
    try {
      const { loggedIn, cookiesFile } = await api.status();
      const on = !!(loggedIn || cookiesFile);
      const s = $(`#${pre}-login-status`);
      s.textContent = on ? 'متسجّل' : 'مش متسجّل';
      s.classList.toggle('on', on);
      $(`#${pre}-login-btn`).textContent = 'سجّل دخول';
      $(`#${pre}-login-btn`).classList.toggle('hidden', on);
      $(`#${pre}-logout-btn`).classList.toggle('hidden', !on);
    } catch (e) { console.warn('[ui] login status', e); }
  }

  function bindLogin(site, label) {
    const api = () => window.electronAPI && window.electronAPI[site];
    const pre = LOGIN_PRE[site];
    const btn = $(`#${pre}-login-btn`);
    btn.addEventListener('click', async () => {
      if (!api()) return;
      btn.disabled = true;
      try {
        const r = await api().login();
        toastN(r && r.success ? `اتسجّلت في ${label}` : 'الدخول ماكملش', r && r.success ? 'success' : 'warning');
      } catch (e) { console.warn('[ui] login', e); toastN('شباك الدخول مافتحش', 'error'); }
      btn.disabled = false;
      refreshLogin(site);
    });
    $(`#${pre}-logout-btn`).addEventListener('click', async () => {
      if (!api() || !(await ask({ title: `تخرج من ${label}؟`, text: 'هتحتاج تسجّل تاني عشان تنزّل الحاجات اللي محتاجة دخول.', yes: 'اخرج', no: 'لأ' }))) return;
      await api().logout();
      refreshLogin(site);
    });
  }

  function applyUpdateState(s) {
    if (!s) return;
    if (s.current) $('#appupdate-current').textContent = 'MediaGrab ' + s.current;
    if (s.justUpdated) toast(`اتحدّث MediaGrab لنسخة ${s.justUpdated}`, 'success', 6000);
    const L = {
      checking: '· بيدوّر…', uptodate: '· آخر نسخة', available: '· بينزّل نسخة جديدة', downloading: `· بينزّل التحديث ${s.progress || 0}%`,
      downloaded: '· التحديث جاهز', manual: `· فيه نسخة ${s.version || ''}`, error: '· التحديث مش متاح دلوقتي',
    };
    $('#appupdate-status').textContent = L[s.status] || '';
    const ready = s.status === 'downloaded' || s.status === 'manual';
    $('#appupdate-banner').classList.toggle('hidden', !ready || applyUpdateState.later);
    if (s.status === 'manual') $('#appupdate-banner-btn').textContent = 'نزّلها';
    if (s.version) $('#appupdate-banner-text').textContent = `نسخة ${s.version} من MediaGrab جاهزة`;
  }

  function bindUpdates() {
    const app = window.electronAPI && window.electronAPI.app;
    if (!app) return;
    if (app.onUpdateStatus) app.onUpdateStatus(applyUpdateState);
    if (app.updateState) app.updateState().then(applyUpdateState).catch((e) => console.warn('[ui] update', e));
    if (app.version) app.version().then((v) => { if (v) $('#appupdate-current').textContent = 'MediaGrab ' + v; }).catch(() => {});
    $('#appupdate-check-btn').addEventListener('click', async () => {
      $('#appupdate-status').textContent = '· بيدوّر…';
      try {
        const r = await app.checkForUpdate();
        if (r && r.supported === false) $('#appupdate-status').textContent = '· التحديث التلقائي مش في النسخة دي';
        else if (r && r.error) $('#appupdate-status').textContent = '· مفيش نت';
        else if (r && r.latest && r.latest !== r.current) $('#appupdate-status').textContent = `· فيه ${r.latest}`;
        else $('#appupdate-status').textContent = '· آخر نسخة';
      } catch (e) { console.warn('[ui] update', e); $('#appupdate-status').textContent = '· مفيش نت'; }
    });
    $('#appupdate-banner-btn').addEventListener('click', () => app.installUpdate());
    $('#appupdate-banner-later').addEventListener('click', () => { applyUpdateState.later = true; $('#appupdate-banner').classList.add('hidden'); });
  }

  function openSettings() {
    saveSettings();
    refreshLogin('instagram');
    refreshLogin('facebook');
    refreshLogin('tiktok');
    dom.settingsModal.classList.remove('hidden');
    $('#settings-close').focus();
  }

  // ─── Theme ──────────────────────────────────────────
  // no saved choice = follow the system (and keep following it); a tap on the toggle saves the choice
  function applyTheme(t, save = true) {
    document.documentElement.setAttribute('data-theme', t);
    if (save) { try { localStorage.setItem('mg-look2', t); } catch (e) { console.warn('[ui] storage', e); } }
    const dark = t === 'dark';
    const b = $('#theme-btn');
    b.setAttribute('aria-pressed', String(dark));
    syncThemeSeg();
  }
  // الإعدادات ⇐ الشكل: فاتح · غامق · زي الجهاز (يرجّع «يمشي مع ويندوز» بعد ما اتداس على القمر)
  function savedTheme() { try { return localStorage.getItem('mg-look2'); } catch (e) { return null; } }
  function syncThemeSeg() {
    const box = $('#theme-seg'); if (!box) return;
    const cur = savedTheme() || 'auto';
    for (const x of box.children) { const on = x.dataset.t === cur; x.classList.toggle('on', on); x.setAttribute('aria-checked', String(on)); }
  }
  function pickTheme(t) {
    if (t === 'auto') {
      try { localStorage.removeItem('mg-look2'); } catch (e) { console.warn('[ui] storage', e); }
      let dark = false; try { dark = matchMedia('(prefers-color-scheme: dark)').matches; } catch (e) {}
      applyTheme(dark ? 'dark' : 'light', false);
    } else applyTheme(t);
  }

  /* ─── Image search ────────────────────────────────────────────────────────
   * Drop, paste, pick or link a picture → Google Lens opens in Chrome. */
  function bindImageSearch() {
    const modal = $('#lens-modal');
    const fileInput = $('#lens-file');
    const drop = $('#lens-drop');
    const close = () => modal.classList.add('hidden');

    // Phone photos are huge: Lens only needs about 1200px.
    async function shrink(blob) {
      const bmp = await createImageBitmap(blob);
      const k = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
      const c = el('canvas');
      c.width = Math.round(bmp.width * k);
      c.height = Math.round(bmp.height * k);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    }
    async function search(blob) {
      const api = window.electronAPI && window.electronAPI.image;
      if (!api) return;
      try {
        const jpg = await shrink(blob);
        const r = await api.reverseSearch(new Uint8Array(await jpg.arrayBuffer()), jpg.type);
        if (!r || !r.success) return toastN('البحث مافتحش، جرّب تاني', 'error');
        close();
        toastN('النتايج بتفتح في كروم', 'success', 3000);
      } catch (e) { console.warn('[ui] lens', e); toastN('ده مش ملف صورة', 'error'); }
    }
    function searchLink(link) {
      const url = String(link || '').trim();
      if (!/^https?:\/\//i.test(url)) return toastN('الصق لينك صورة يبدأ بـ https', 'warning');
      window.open('https://lens.google.com/uploadbyurl?url=' + encodeURIComponent(url));
      $('#lens-url').value = '';
      close();
    }
    const imageIn = (list) => [...(list || [])].find((x) => x.type && x.type.startsWith('image/'));

    document.addEventListener('paste', (e) => {
      const item = imageIn(e.clipboardData && e.clipboardData.items);
      if (item) { e.preventDefault(); return search(item.getAsFile()); }
      // Ctrl+V anywhere on the page lands in the box.
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const text = e.clipboardData && e.clipboardData.getData('text');
      if (!text || !$('#launcher') || $('#launcher').classList.contains('hidden')) return;
      e.preventDefault();
      dom.mainInput.focus();
      pasteIntoBox(text);
    });
    document.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    document.addEventListener('dragleave', () => drop.classList.remove('over'));
    document.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      const file = imageIn(e.dataTransfer.files);
      if (file) return search(file);
      const link = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text');
      if (!link) return;
      if (!modal.classList.contains('hidden')) return searchLink(link);
      pasteIntoBox(link);
    });
    $('#img-search-btn').addEventListener('click', () => { modal.classList.remove('hidden'); drop.focus(); });
    $('#lens-close').addEventListener('click', close);
    modal.addEventListener('click', (e) => { if (e.target === modal) close(); });
    drop.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => { if (fileInput.files[0]) search(fileInput.files[0]); fileInput.value = ''; });
    $('#lens-go').addEventListener('click', () => searchLink($('#lens-url').value));
    $('#lens-url').addEventListener('keydown', (e) => { if (e.key === 'Enter') searchLink(e.target.value); });
  }

  // Several links pasted at once stay several links (an input drops newlines).
  function pasteIntoBox(text) {
    const links = linksIn(text);
    dom.mainInput.value = links.length > 1 ? links.join('  ') : String(text).trim();
    updateGoButton();
  }

  // ─── Events ─────────────────────────────────────────
  function initEvents() {
    $$('.site').forEach((b) => b.addEventListener('click', () => onSite(b.dataset.platform)));
    seg($('.top .seg'), (b) => showView(Object.keys(TAB).find((v) => TAB[v] === b.id)));
    dom.goBtn.addEventListener('click', go);
    dom.mainInput.addEventListener('input', updateGoButton);
    dom.mainInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
    dom.mainInput.addEventListener('paste', (e) => {
      const text = e.clipboardData && e.clipboardData.getData('text');
      if (text && linksIn(text).length > 1) { e.preventDefault(); e.stopPropagation(); pasteIntoBox(text); }
    });
    dom.stopAllBtn.addEventListener('click', stopAll);
    dom.clearBtn.addEventListener('click', clearFinished);

    $('#yt-close').addEventListener('click', ytClose);
    $('#yt-player-close').addEventListener('click', ytClosePlayer);
    $('#yt-player-modal').addEventListener('click', (e) => { if (e.target.id === 'yt-player-modal') ytClosePlayer(); });
    $('#yt-player-dl').addEventListener('click', () => { if (yt.current) { ytDownload(yt.current); ytClosePlayer(); } });

    $('#settings-btn').addEventListener('click', openSettings);
    $('#settings-close').addEventListener('click', () => dom.settingsModal.classList.add('hidden'));
    dom.settingsModal.addEventListener('click', (e) => { if (e.target === dom.settingsModal) dom.settingsModal.classList.add('hidden'); });
    seg($('#quality-seg'), (b) => { state.settings.quality = b.dataset.q; saveSettings(); });
    $('#output-dir-open').addEventListener('click', () => openDir(currentBase()));
    $('#output-dir-pick').addEventListener('click', pickBaseFolder);
    bindLogin('instagram', 'إنستجرام');
    bindLogin('facebook', 'فيسبوك');
    bindLogin('tiktok', 'تيك توك');

    applyTheme(document.documentElement.getAttribute('data-theme') || 'light', false);
    try {
      const mq = matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', (e) => { let saved = null; try { saved = localStorage.getItem('mg-look2'); } catch (err) {} if (!saved) applyTheme(e.matches ? 'dark' : 'light', false); });
    } catch (e) { console.warn('[ui] theme', e); }
    $('#theme-btn').addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
    seg($('#theme-seg'), (b) => pickTheme(b.dataset.t));

    bindImageSearch();
    bindFolderPicker();

    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !$('#ask-modal').classList.contains('hidden')) return;
      if (!$('#yt-player-modal').classList.contains('hidden')) ytClosePlayer();
      for (const m of $$('.modal-overlay')) m.classList.add('hidden');
    });
    window.addEventListener('scroll', () => $('#top').classList.toggle('scrolled', window.scrollY > 4), { passive: true });
  }

  // ─── Utils ──────────────────────────────────────────
  const generateId = () => 'dl_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const cssEscape = (s) => String(s).replace(/["\\]/g, '\\$&');
  const truncate = (s, n) => { s = String(s || ''); return s.length > n ? s.substring(0, n - 1) + '…' : s; };
  function formatDuration(sec) {
    if (!sec || sec <= 0) return '';
    sec = Math.round(sec);
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${p(m)}:${p(s)}` : `${m}:${p(s)}`;
  }

  // Ask the server which OS it runs on before anything renders a path.
  async function loadEnv() {
    try {
      const env = await apiCall('/env', null, 'GET');
      if (env && env.platform) Object.assign(state.env, env);
    } catch (e) { console.warn('[ui] env', e); }
    document.documentElement.classList.toggle('os-android', isAndroid());
    updateFolderUI();
    updateGoButton();
  }

  // ─── Init ───────────────────────────────────────────
  function init() {
    loadSettings();
    initEvents();
    loadEnv();
    initSocket();
    bindEmbedDownloads();
    bindProduct();
    bindUpdates();
    window.MGAds.init({ base: currentBase });
    window.MGSaved.init({ base: currentBase, sites: PLATFORMS, count: arN });
    let p = 'tiktok';
    try { p = new URLSearchParams(location.search).get('p') || localStorage.getItem(PLATFORM_KEY) || 'tiktok'; } catch (e) { console.warn('[ui] storage', e); }
    selectPlatform(PLATFORMS[p] ? p : 'tiktok');
    updateFolderUI();
    updateQueueCount();
    if (viewInUrl() !== 'home') showView(viewInUrl(), true); else dom.mainInput.focus();
    window.addEventListener('popstate', () => showView(viewInUrl(), true));
    setTimeout(checkInterrupted, 1500);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
