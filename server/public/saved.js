/**
 * «المحفوظات»: the accounts and videos saved from the site windows, by product.
 * Two screens in one section: the products (#saved) and one product
 * (#saved/<id>). The data lives in Electron (embed/saved.js); this file draws it.
 */
(function () {
  'use strict';
  const { el, icon, iconBtn, toast } = window.MGUI;
  const api = window.electronAPI && window.electronAPI.saved;
  const fold = (s) => String(s || '').toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
  const ADS = { adlibrary: { name: 'إعلانات فيسبوك', icon: 'megaphone' }, tiktokads: { name: 'إعلانات تيك توك', icon: 'megaphone' } };
  const FAIL = 'ماتحفظش، جرّب تاني';

  let cfg = null, root = null, data = null, query = '', popEl = null, popFor = null;

  const site = (key) => ADS[key] || { name: (cfg.sites[key] || {}).name || key, icon: key };
  const pidInUrl = () => (location.hash.match(/^#saved\/([\w-]+)/) || [])[1] || '';
  const day = (t) => new Date(t).toLocaleDateString('en-GB');
  const nAcc = (n) => cfg.count(n, 'حساب واحد', 'حسابين', 'حسابات', 'حساب');
  const nVid = (n) => cfg.count(n, 'فيديو واحد', 'فيديوهين', 'فيديوهات', 'فيديو');
  const counts = (p) => [p.accounts && nAcc(p.accounts), p.videos && nVid(p.videos)].filter(Boolean).join(' · ') || 'فاضي';
  const nameOf = (it) => it.name || it.handle || it.author || (it.type === 'account' ? 'حساب' : 'فيديو');

  async function call(name, ...a) {
    try { return await api.call(name, ...a); } catch (e) { console.warn('[saved]', name, e); return { ok: false }; }
  }
  function changed(r, msg) {
    if (!r.ok) { toast(FAIL, 'error'); return; }
    toast(msg, 'info', 8000, [{ label: 'رجّعه', onClick: async () => { if (!(await call('undo', r.undo)).ok) toast(FAIL, 'error'); } }]);
  }

  /* ── small pieces ── */
  function picture(it, cls) {
    const box = el('span', 'sv-pic ' + cls);
    box.appendChild(icon(it.type === 'account' ? 'user' : 'play'));
    if (it.thumb) {
      const img = el('img');
      img.alt = ''; img.loading = 'lazy'; img.src = '/saved-thumbs/' + it.thumb;
      img.addEventListener('error', () => img.remove());
      box.appendChild(img);
    }
    return box;
  }

  // A long name is shortened after a whole word; the full one is in the tooltip.
  function short(text, max) {
    if (text.length <= max) return text;
    const cut = text.slice(0, max), at = cut.lastIndexOf(' ');
    return (at > max / 2 ? cut.slice(0, at) : cut).replace(/[\s,،:·|(\-]+$/, '') + '…';
  }
  function title(text, max) { const b = el('b', '', short(text, max)); b.dir = 'auto'; return b; }

  function closePop() { if (popEl) { popEl.remove(); if (popFor) popFor.setAttribute('aria-expanded', 'false'); popEl = popFor = null; } }
  function popover(btn, fill) {
    if (popFor === btn) return closePop();
    closePop();
    popFor = btn;
    btn.setAttribute('aria-expanded', 'true');
    popEl = el('div', 'pop sv-pop');
    popEl.addEventListener('click', (e) => e.stopPropagation());
    fill(popEl);
    document.body.appendChild(popEl);
    placePop();
  }
  function placePop() {
    if (!popEl) return;
    const r = popFor.getBoundingClientRect(), w = popEl.offsetWidth, h = popEl.offsetHeight;
    popEl.style.top = (r.bottom + 6 + h <= innerHeight - 8 ? r.bottom + 6 : Math.max(8, r.top - 6 - h)) + 'px';
    popEl.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  }
  function popItem(ic, label, onClick) {
    const b = el('button', 'pop-item');
    b.type = 'button';
    b.append(icon(ic), el('span', '', label));
    b.addEventListener('click', onClick);
    return b;
  }
  function more(fill) {
    const b = iconBtn('more', 'المزيد', (e) => { e.stopPropagation(); popover(b, fill); }, 'sv-more');
    b.setAttribute('aria-haspopup', 'true');
    return b;
  }

  // One line to type, in the app's own dialog. `save` returns an error line, or nothing when done.
  function askText({ title, value, placeholder, save }) {
    const over = el('div', 'modal-overlay sv-ask'), box = el('form', 'modal');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-label', title);
    const body = el('div', 'modal-body'), input = el('input', 'pop-field'), err = el('div', 'sv-err');
    input.type = 'text'; input.value = value || ''; input.placeholder = placeholder || ''; input.maxLength = 120; input.dir = 'auto'; input.setAttribute('aria-label', title);
    err.setAttribute('role', 'alert');
    body.append(el('h3', '', title), input, err);
    const foot = el('div', 'ask-foot'), no = el('button', 'btn btn-ghost', 'لأ'), ok = el('button', 'btn btn-primary', 'احفظ');
    no.type = 'button';
    foot.append(no, ok); box.append(body, foot); over.appendChild(box);
    const close = () => { over.remove(); document.removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', key, true);
    no.addEventListener('click', close);
    over.addEventListener('mousedown', (e) => { if (e.target === over) close(); });
    input.addEventListener('input', () => { err.textContent = ''; input.classList.remove('fld-err'); });
    box.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (ok.disabled) return;
      ok.disabled = true;
      const bad = await save(input.value.trim());
      ok.disabled = false;
      if (!bad) return close();
      err.textContent = bad; input.classList.add('fld-err'); input.focus();
    });
    document.body.appendChild(over);
    input.focus(); input.select();
  }

  /* ── what can be done ── */
  async function openItem(it, btn, p) {
    if (btn.classList.contains('busy')) return; // a double press opens one window
    btn.classList.add('busy');
    const spin = el('span', 'sv-spin');
    spin.appendChild(el('span', 'spinner'));
    btn.querySelector('.sv-pic').appendChild(spin);
    setTimeout(() => { btn.classList.remove('busy'); spin.remove(); }, 1600);
    // Downloads from that window land back in this product's folder, when it is under the current main folder.
    const folder = p.sub && p.base === cfg.base() ? p.sub : '';
    let r = null;
    try { r = await window.electronAPI.embed.open(it.platform, { url: it.url, base: cfg.base(), folder }); } catch (e) { console.warn('[saved] open', e); }
    if (!r || r.success === false) toast('الموقع مافتحش، اتأكد من النت', 'error');
  }
  function rename(p) {
    closePop();
    askText({
      title: 'اسم المنتج', value: p.name,
      save: async (v) => {
        if (!v) return 'اكتب اسم المنتج';
        const r = await call('rename', p.id, v);
        return r.ok ? '' : r.dup ? 'فيه منتج تاني بالاسم ده' : FAIL;
      },
    });
  }
  async function removeProduct(p) {
    closePop();
    if (pidInUrl() === p.id) goTo('');
    changed(await call('removeProduct', p.id), `اتمسح «${p.name}» من المحفوظات`);
  }
  async function openFolder(p) {
    closePop();
    if (!(await call('openFolder', p.id)).ok) toast('الفولدر مش موجود مكانه', 'error');
  }
  function editNote(it, p) {
    closePop();
    askText({
      title: 'ملاحظة', value: it.links[p.id].note, placeholder: 'مثلًا: البداية بتاعته حلوة',
      save: async (v) => ((await call('note', it.id, p.id, v)).ok ? '' : FAIL),
    });
  }
  function moveMenu(it, p, box) {
    box.textContent = '';
    const input = el('input', 'pop-field'), list = el('div', 'pop-list');
    input.type = 'text'; input.placeholder = 'دوّر أو اكتب منتج جديد'; input.maxLength = 120;
    const go = async (ref, name) => { closePop(); changed(await call('move', it.id, p.id, ref), `اتنقل لـ «${name}»`); };
    const draw = () => {
      list.textContent = '';
      const typed = input.value.trim(), f = fold(typed);
      for (const x of data.products) if (x.id !== p.id && (!f || fold(x.name).includes(f))) list.appendChild(popItem('bookmark', x.name, () => go({ id: x.id }, x.name)));
      if (typed && !data.products.some((x) => fold(x.name) === f)) list.appendChild(popItem('folder-plus', 'منتج جديد: ' + typed, () => go({ name: typed }, typed)));
      if (!list.firstChild) list.appendChild(el('div', 'pop-empty', typed ? 'هو محفوظ هنا أصلًا' : 'اكتب اسم المنتج'));
      placePop();
    };
    input.addEventListener('input', draw);
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = list.querySelector('button'); if (b) b.click(); } });
    box.append(input, list);
    draw();
    input.focus();
  }
  const itemMenu = (it, p) => more((box) => {
    box.append(
      popItem('pen', it.links[p.id].note ? 'عدّل الملاحظة' : 'اكتب ملاحظة', () => editNote(it, p)),
      popItem('folder', 'انقله لمنتج تاني', () => moveMenu(it, p, box)),
      popItem('trash', 'شيله من هنا', async () => { closePop(); changed(await call('unlink', it.id, p.id), `اتشال من «${p.name}»`); }),
    );
  });
  const productMenu = (p, inside) => more((box) => {
    if (!inside && p.folderExists) box.append(popItem('folder-open', 'افتح فولدر التنزيل', () => openFolder(p)));
    box.append(popItem('pen', 'غيّر الاسم', () => rename(p)), popItem('trash', 'امسح المنتج', () => removeProduct(p)));
  });
  async function exportSheet() {
    const r = await call('export');
    if (r.cancelled) return;
    if (!r.ok) { toast('الشيت ماتحفظش. لو مفتوح في إكسل اقفله وجرّب تاني', 'error'); return; }
    toast('الشيت اتحفظ', 'success', 8000, [{ label: 'الفولدر', onClick: () => window.electronAPI.shell.showItemInFolder(r.path) }]);
  }

  /* ── drawing ── */
  function goTo(pid) {
    const want = '#saved' + (pid ? '/' + pid : '');
    if (location.hash !== want) history.pushState(null, '', want);
    query = '';
    draw();
    window.scrollTo(0, 0);
  }

  function openButton(it, p) {
    const main = el('button', 'sv-open');
    main.type = 'button';
    main.dataset.tip = 'افتحه في ' + site(it.platform).name + (nameOf(it).length > 40 ? ': \u2068' + nameOf(it) + '\u2069' : '');
    main.addEventListener('click', () => openItem(it, main, p));
    return main;
  }

  function accountRow(it, p, withProduct) {
    const row = el('div', 'sv-row'), main = openButton(it, p);
    const txt = el('span', 'sv-txt'), meta = el('span', 'sv-meta');
    if (it.handle && it.handle !== nameOf(it)) meta.append(el('bdi', '', it.handle));
    meta.append(el('span', '', site(it.platform).name), el('span', '', withProduct ? p.name : day(it.links[p.id].at)));
    txt.append(title(nameOf(it), 90), meta);
    if (it.links[p.id].note) txt.append(el('span', 'sv-note', it.links[p.id].note));
    main.append(picture(it, 'round'), txt);
    row.append(main, itemMenu(it, p));
    return row;
  }

  function videoCard(it, p, withProduct) {
    const card = el('div', 'sv-vid'), main = openButton(it, p);
    const pic = picture(it, 'tall'), badge = el('span', 'sv-badge');
    badge.appendChild(icon(site(it.platform).icon));
    pic.appendChild(badge);
    const txt = el('span', 'sv-txt'), sub = withProduct ? p.name : it.author && it.author !== nameOf(it) ? it.author : site(it.platform).name;
    txt.append(title(nameOf(it), 40), el('span', 'sv-meta'));
    txt.lastChild.appendChild(el('bdi', '', sub));
    if (it.links[p.id].note) txt.append(el('span', 'sv-note', it.links[p.id].note));
    main.append(pic, txt);
    card.append(main, itemMenu(it, p));
    return card;
  }

  function productCard(p) {
    const card = el('div', 'sv-card'), main = el('button', 'sv-open');
    main.type = 'button';
    const mine = data.items.filter((it) => it.links[p.id]).sort((a, b) => !!b.thumb - !!a.thumb || b.links[p.id].at - a.links[p.id].at).slice(0, 4);
    const cover = el('span', 'sv-cover n' + mine.length);
    for (const it of mine) cover.appendChild(picture(it, ''));
    if (!mine.length) cover.appendChild(icon('bookmark'));
    const txt = el('span', 'sv-txt');
    txt.append(title(p.name, 48), el('span', 'sv-meta', counts(p)));
    if (p.name.length > 48) main.dataset.tip = p.name;
    main.append(cover, txt);
    main.addEventListener('click', () => goTo(p.id));
    card.append(main, productMenu(p));
    return card;
  }

  function group(title, cls, nodes) {
    const g = el('section', 'sv-group'), h = el('h2', '', title), box = el('div', cls);
    h.appendChild(el('span', 'count', String(nodes.length)));
    box.append(...nodes);
    g.append(h, box);
    return g;
  }

  function empty(title, text, label, onClick) {
    const e = el('div', 'empty'), art = el('div', 'empty-art');
    art.appendChild(icon('bookmark'));
    e.append(art, el('b', '', title), el('p', '', text));
    if (label) {
      const b = el('button', 'btn btn-primary sv-first', label);
      b.type = 'button';
      b.addEventListener('click', () => onClick(b));
      e.appendChild(b);
    }
    return e;
  }

  function drawList(body) {
    const f = fold(query);
    body.textContent = '';
    if (!data.products.length) {
      body.appendChild(empty('لسه مفيش محفوظات', 'افتح أي موقع، ولما حساب أو فيديو يعجبك دوس «احفظ» واختار المنتج. هتلاقيه هنا تحت اسم المنتج.', 'افتح تيك توك',
        (b) => { window.MGUI.busy(b); window.electronAPI.embed.open('tiktok', { base: cfg.base() }); }));
      return;
    }
    if (!f) {
      const grid = el('div', 'sv-cards');
      grid.append(...data.products.map(productCard));
      body.appendChild(grid);
      return;
    }
    const hit = (...s) => s.some((v) => fold(v).includes(f));
    const byId = new Map(data.products.map((p) => [p.id, p]));
    const found = [];
    for (const it of data.items) {
      for (const pid of Object.keys(it.links)) if (byId.has(pid) && hit(it.name, it.handle, it.author, it.links[pid].note)) found.push([it, byId.get(pid)]);
    }
    const prods = data.products.filter((p) => hit(p.name)), acc = found.filter(([it]) => it.type === 'account'), vid = found.filter(([it]) => it.type === 'video');
    if (prods.length) body.appendChild(group('منتجات', 'sv-cards', prods.map(productCard)));
    if (acc.length) body.appendChild(group('حسابات', 'sv-rows', acc.map(([it, p]) => accountRow(it, p, true))));
    if (vid.length) body.appendChild(group('فيديوهات', 'sv-vids', vid.map(([it, p]) => videoCard(it, p, true))));
    if (!body.firstChild) body.appendChild(empty('مفيش حاجة بالاسم ده', 'جرّب اسم المنتج أو الحساب أو كلمة من الملاحظة.'));
  }

  function drawProduct(p) {
    const head = el('div', 'sv-head'), t = el('h1', '', p.name), act = el('div', 'sv-act');
    t.dir = 'auto';
    if (p.folderExists) {
      const b = el('button', 'btn btn-secondary');
      b.type = 'button';
      b.append(icon('folder-open'), el('span', '', 'افتح فولدر التنزيل'));
      b.addEventListener('click', () => openFolder(p));
      act.appendChild(b);
    }
    act.appendChild(productMenu(p, true));
    head.append(iconBtn('back', 'كل المنتجات', () => goTo('')), t, act);
    root.appendChild(head);
    const mine = data.items.filter((it) => it.links[p.id]).sort((a, b) => b.links[p.id].at - a.links[p.id].at);
    const acc = mine.filter((it) => it.type === 'account'), vid = mine.filter((it) => it.type === 'video');
    if (acc.length) root.appendChild(group('الحسابات', 'sv-rows', acc.map((it) => accountRow(it, p))));
    if (vid.length) root.appendChild(group('الفيديوهات', 'sv-vids', vid.map((it) => videoCard(it, p))));
    if (!mine.length) root.appendChild(empty('المنتج ده فاضي', 'من شباك أي موقع دوس «احفظ» واختاره من القايمة.'));
  }

  function drawProducts() {
    const typing = document.activeElement && document.activeElement.id === 'saved-q';
    root.textContent = '';
    const head = el('div', 'sv-head'), body = el('div', 'sv-body');
    head.appendChild(el('h1', '', 'المحفوظات'));
    root.append(head, body);
    if (data.products.length) {
      const box = el('label', 'sv-search'), input = el('input'), act = el('div', 'sv-act');
      input.id = 'saved-q'; input.type = 'text'; input.value = query; input.placeholder = 'دوّر على منتج أو حساب أو فيديو'; input.spellcheck = false; input.autocomplete = 'off';
      input.setAttribute('aria-label', input.placeholder);
      input.addEventListener('input', () => { query = input.value; drawList(body); });
      box.append(icon('search'), input);
      act.append(box, iconBtn('sheet', 'نزّلها شيت إكسل', exportSheet));
      head.appendChild(act);
      if (typing) { input.focus(); input.setSelectionRange(query.length, query.length); }
    }
    drawList(body);
  }

  function draw() {
    closePop();
    const y = window.scrollY, p = data.products.find((x) => x.id === pidInUrl());
    if (p) { root.textContent = ''; drawProduct(p); } else {
      if (pidInUrl()) history.replaceState(null, '', '#saved');
      drawProducts();
    }
    window.scrollTo(0, y);
  }

  async function show() {
    const r = await call('list');
    if (root.classList.contains('hidden')) return;
    if (r.ok) { data = r; draw(); return; }
    root.textContent = '';
    root.appendChild(empty('المحفوظات مافتحتش', 'اللي حفظته لسه في مكانه.', 'جرّب تاني', show));
  }

  function init(options) {
    cfg = options;
    root = document.getElementById('saved-section');
    if (!api) return;
    document.getElementById('saved-menu-btn').classList.remove('hidden');
    api.onChange(() => { if (!root.classList.contains('hidden')) show(); });
    document.addEventListener('click', closePop);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && popEl) { const b = popFor; closePop(); b.focus(); } });
    window.addEventListener('resize', closePop);
    window.addEventListener('scroll', (e) => { if (popEl && !(e.target instanceof Node && popEl.contains(e.target))) closePop(); }, true);
  }

  window.MGSaved = { init, show, ready: !!api };
})();
