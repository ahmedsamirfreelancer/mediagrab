'use strict';

/**
 * «احفظ» inside a site window: the button on the bar, the small one on every
 * tile, and the picker both open. createElement only (Trusted Types).
 *
 *   const save = require('./embed/save-ui.js')({ platform, folder });
 *   bar.build({ …, save: save.button() })
 *   save.page(target)      what the bar button saves now; null hides it
 *   save.tile(id, read)    → a button for one post
 *
 * A target is { id: 'account:x' | 'video:x', read: () => item }: `read` runs
 * only when pressed, by then the page has finished drawing its names.
 */

const { ipcRenderer } = require('electron');
const { svgIcon } = require('../preload-icons.js');

const CSS = [
  '.mgbar .mgb-save .mgb-l{display:inline}',
  '@media (max-width:620px){.mgbar .mgb-save .mgb-l{display:none}}',
  '.mgbar .mgb-save.mg-saved{background:var(--soft);color:var(--accink);}',
  '.mgbar .mgb-save.mg-saved svg,.mg-save-btn.mg-saved svg{fill:currentColor;}',
  '.mg-save-btn{position:absolute;top:44px;left:8px;z-index:50;display:grid;place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:50%;background:rgba(23,22,26,.62);color:#fff;cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:background-color .15s;}',
  '.mg-save-btn.mg-save-chan{display:inline-flex;align-items:center;gap:5px;direction:rtl;width:auto;height:28px;padding:0 10px;border-radius:14px;font:600 12px/1 system-ui,"Segoe UI",Tahoma,sans-serif;white-space:nowrap;}',
  'html.mg-own-page .mg-save-chan{display:none!important;}',
  '.mg-save-btn svg{margin:0!important;vertical-align:0!important;}',
  '.mg-save-btn:hover{background:rgba(23,22,26,.88);}',
  '.mg-save-btn.mg-saved{background:#087269;}',
  '.mg-save-btn:focus-visible{outline:3px solid rgba(53,195,180,.6);outline-offset:1px;}',
  '.mg-hide-btns .mg-save-btn,html.mg-selecting .mg-save-btn{display:none!important;}',
  '.mgbar .mgs-pick{position:fixed;z-index:3;width:min(320px,calc(100vw - 16px));padding:8px;border-radius:14px;background:var(--bg);border:1px solid var(--line);box-shadow:0 2px 6px rgba(0,0,0,.06),0 22px 48px -12px rgba(0,0,0,.4);display:flex;flex-direction:column;gap:4px;}',
  '.mgbar .mgs-head{padding:4px 8px 6px;display:flex;gap:6px;align-items:baseline;min-width:0;}',
  '.mgbar .mgs-head span{color:var(--mute);white-space:nowrap;}',
  '.mgbar .mgs-head b{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;unicode-bidi:plaintext;min-width:0;}',
  '.mgbar .mgs-pick input{width:100%;height:38px;padding:0 10px;border-radius:9px;border:1px solid var(--line3);background:var(--bg);color:var(--ink);outline:none;unicode-bidi:plaintext;text-align:right;}',
  '.mgbar .mgs-pick input::placeholder{color:var(--mute);opacity:1;}',
  '.mgbar .mgs-pick input:focus{border-color:var(--acc);box-shadow:0 0 0 3px var(--ring);}',
  '.mgbar .mgs-list{display:flex;flex-direction:column;gap:2px;max-height:min(264px,42vh);overflow-y:auto;overscroll-behavior:contain;}',
  '.mgbar .mgs-row{min-height:40px;padding:6px 10px;border-radius:9px;display:flex;align-items:center;gap:10px;text-align:right;width:100%;color:var(--ink);flex:none;}',
  '.mgbar .mgs-row svg{color:var(--mute);}',
  '.mgbar .mgs-row span{flex:1;min-width:0;overflow-wrap:anywhere;unicode-bidi:plaintext;text-align:right;}',
  '.mgbar .mgs-row small{color:var(--mute);font-size:12px;white-space:nowrap;}',
  '.mgbar .mgs-row.hl{background:var(--hov);}',
  '.mgbar .mgs-row.on{color:var(--accink);font-weight:600;}',
  '.mgbar .mgs-row.on svg{color:var(--acc);}',
  '.mgbar .mgs-foot{border-top:1px solid var(--line);margin-top:4px;padding-top:4px;}',
  '.mgbar .mgs-foot .mgs-row:hover{background:var(--hov);}',
  '.mgbar .mgs-err{padding:4px 10px;color:#bf352e;}',
  '.mgbar.mg-dark .mgs-err{color:#f08a82;}',
].join('');

// Same folding as embed/saved-store.js, so the search finds what the store calls the same name.
const fold = (s) => String(s || '').toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  if (tag === 'button') n.type = 'button';
  return n;
}

module.exports = function initSave({ platform, folder }) {
  const call = async (name, ...a) => {
    try { return await ipcRenderer.invoke('saved:' + name, ...a); } catch (e) { console.error('[MediaGrab] saved:' + name, e.message); return { ok: false }; }
  };
  let ids = new Set(), pageTarget = null, main = null, pick = null, asked = '';
  const has = (id) => ids.has(platform + ':' + id);

  function style() {
    if (document.getElementById('mg-save-style')) return;
    const s = node('style');
    s.id = 'mg-save-style';
    s.textContent = CSS;
    (document.head || document.documentElement).appendChild(s);
  }

  /* ── what is saved, painted on every button ── */
  function paint(btn, id) {
    const on = has(id);
    btn.classList.toggle('mg-saved', on);
    btn.setAttribute('aria-pressed', String(on));
    const what = id.startsWith('account:') ? 'القناة' : 'الإعلان';
    btn.dataset.mgtip = on ? 'محفوظة. دوس تنقلها أو تشيلها' : `احفظ ${what} تحت منتج`;
    const l = btn.querySelector('.mgb-l');
    if (l) l.textContent = on ? 'محفوظة' : 'احفظ القناة';
    btn.setAttribute('aria-label', btn.dataset.mgtip);
  }
  function paintAll() {
    if (main && pageTarget) paint(main, pageTarget.id);
    for (const b of document.querySelectorAll('.mg-save-btn')) paint(b, b.dataset.saveId);
  }
  async function refresh() {
    const r = await call('ids');
    if (r.ok) { ids = new Set(r.ids); paintAll(); }
  }

  /* ── the picker ── */
  function close(focusBack) {
    if (!pick) return;
    const p = pick;
    pick = null;
    p.el.remove();
    if (focusBack && p.anchor.isConnected) p.anchor.focus();
  }

  function place() {
    if (!pick) return;
    if (!pick.anchor.isConnected) return close();
    const bar = document.getElementById('mg-toolbar');
    const z = parseFloat(bar.style.zoom) || 1; // the TikTok ads window shows its page at 70% and our bar at full size
    const r = pick.anchor.getBoundingClientRect(), top0 = bar.querySelector('.mgb-row').getBoundingClientRect().bottom;
    const w = pick.el.offsetWidth * z, h = pick.el.offsetHeight * z;
    let top = Math.max(r.bottom, pick.anchor === main ? top0 : 0) + 6;
    if (top + h > innerHeight - 8) top = Math.max(top0 + 6, innerHeight - 8 - h);
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    pick.el.style.top = top / z + 'px';
    pick.el.style.left = left / z + 'px';
  }

  async function open(target, anchor) {
    if (pick && pick.anchor === anchor) { if (Date.now() - pick.at > 400) close(); return; } // the second half of a double press
    close();
    const item = target.read();
    const el = node('div', 'mgs-pick');
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'احفظ تحت منتج');
    const me = pick = { el, anchor, at: Date.now(), item, busy: true, naming: false, hl: 0, rows: [] };
    const head = node('div', 'mgs-head');
    head.append(node('span', '', item.type === 'account' ? 'القناة' : 'الإعلان'), node('b', '', item.name || item.handle || item.author || ''));
    const input = me.input = node('input');
    input.type = 'text';
    input.maxLength = 120;
    input.spellcheck = false;
    input.autocomplete = 'off';
    me.list = node('div', 'mgs-list');
    me.foot = node('div', 'mgs-foot');
    me.err = node('div', 'mgs-err');
    me.err.setAttribute('role', 'alert');
    me.err.style.display = 'none';
    el.append(head, input, me.list, me.err, me.foot);
    // The site listens for keys and clicks too: ours stop here.
    for (const ev of ['keydown', 'keyup', 'keypress', 'click', 'mousedown', 'pointerdown', 'wheel', 'paste']) el.addEventListener(ev, (e) => e.stopPropagation(), { passive: ev === 'wheel' });
    input.addEventListener('input', () => { me.hl = 0; draw(); });
    el.addEventListener('keydown', onKey);
    document.getElementById('mg-toolbar').appendChild(el);
    place();
    input.focus();
    await reload();
  }

  async function reload() {
    const me = pick;
    const r = await call('picker', { type: me.item.type, key: me.item.key }, folder());
    if (pick !== me) return;
    me.busy = false;
    if (!r.ok) { fail('المحفوظات مش راضية تفتح، جرّب تاني'); return; }
    me.data = r;
    draw();
  }

  function fail(text) {
    pick.err.textContent = text;
    pick.err.style.display = text ? '' : 'none';
    place();
  }

  // The list as it should read now: this folder's product first, then the latest used.
  function choices() {
    const { data, input, naming } = pick, typed = input.value.replace(/\s+/g, ' ').trim(), f = fold(typed);
    const rows = [];
    const exact = data.products.some((p) => fold(p.name) === f);
    if (!naming) {
      const linked = data.linked.length > 0;
      const rank = (p) => (data.linked.includes(p.id) ? 0 : p.id === data.offer ? 1 : 2);
      const list = data.products.filter((p) => !f || fold(p.name).includes(f)).sort((a, b) => rank(a) - rank(b));
      for (const p of list) rows.push({ product: p, on: data.linked.includes(p.id) });
      if (!f && !data.offer && data.folderName && !linked) rows.unshift({ create: data.folderName });
    }
    if (typed && !exact) rows.push({ create: typed });
    return rows;
  }

  function draw() {
    const me = pick;
    if (!me || !me.data) return;
    me.input.placeholder = me.naming ? 'اسم المنتج الجديد' : me.data.products.length ? 'دوّر على منتج' : 'اسم المنتج';
    me.rows = choices();
    me.hl = Math.max(0, Math.min(me.hl, me.rows.length - 1));
    me.list.textContent = '';
    me.rows.forEach((r, i) => {
      const b = node('button', 'mgs-row' + (r.on ? ' on' : '') + (i === me.hl ? ' hl' : ''));
      b.append(svgIcon(r.create ? 'plus' : r.on ? 'check' : 'bookmark', 16), node('span', '', r.create || r.product.name));
      b.children[1].dir = 'auto';
      const n = r.product ? r.product.accounts + r.product.videos : 0;
      if (r.create) b.appendChild(node('small', '', 'منتج جديد')); else if (n) b.appendChild(node('small', '', String(n)));
      if (r.product) b.setAttribute('aria-pressed', String(r.on));
      b.addEventListener('pointermove', () => { if (me.hl !== i) { me.hl = i; mark(); } });
      b.addEventListener('click', () => choose(r));
      me.list.appendChild(b);
    });
    me.foot.textContent = '';
    if (!me.naming && !me.input.value.trim() && me.data.products.length) {
      const add = node('button', 'mgs-row');
      add.append(svgIcon('plus', 16), node('span', '', 'منتج جديد'));
      add.addEventListener('click', () => { me.naming = true; me.input.value = ''; draw(); me.input.focus(); });
      me.foot.appendChild(add);
    }
    if (me.data.linked.length && !me.naming) {
      const off = node('button', 'mgs-row');
      off.append(svgIcon('trash', 16), node('span', '', 'شيله من المحفوظات'));
      off.addEventListener('click', () => change(() => call('drop', me.item), true));
      me.foot.appendChild(off);
    }
    me.foot.style.display = me.foot.firstChild ? '' : 'none';
    place();
  }
  function mark() { [...pick.list.children].forEach((b, i) => b.classList.toggle('hl', i === pick.hl)); }

  function onKey(e) {
    const me = pick;
    if (!me) return;
    if (e.key === 'Escape') { e.preventDefault(); return close(true); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!me.rows.length) return;
      me.hl = (me.hl + (e.key === 'ArrowDown' ? 1 : -1) + me.rows.length) % me.rows.length;
      mark();
      me.list.children[me.hl].scrollIntoView({ block: 'nearest' });
    }
    if (e.key === 'Enter' && e.target === me.input) { e.preventDefault(); if (me.rows[me.hl]) choose(me.rows[me.hl]); }
  }

  // First save: one press and done. Already saved: ticks on and off, the picker stays for the next one.
  function choose(r) {
    const me = pick;
    const first = !me.data.linked.length;
    if (r.on) return change(() => call('drop', me.item, r.product.id), false);
    return change(() => call('add', me.item, r.create ? { name: r.create } : { id: r.product.id }, folder()), first);
  }

  async function change(run, thenClose) {
    const me = pick;
    if (me.busy) return;
    me.busy = true;
    const r = await run();
    if (pick !== me) return;
    if (!r.ok) { me.busy = false; return fail('ماتحفظش، جرّب تاني'); }
    me.input.value = '';
    me.naming = false;
    me.err.style.display = 'none';
    await Promise.all([refresh(), reload()]);
    if (!thenClose || pick !== me) return;
    // The tick shows for a moment, and a double press lands here rather than on the site behind.
    me.busy = true;
    setTimeout(() => { if (pick === me) close(true); }, 500);
  }

  document.addEventListener('pointerdown', (e) => {
    if (pick && !pick.el.contains(e.target) && !pick.anchor.contains(e.target)) close();
  }, true);
  // It follows its tile while the page scrolls, and goes when the tile leaves the screen.
  window.addEventListener('scroll', () => {
    if (!pick) return;
    const r = pick.anchor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) close(); else place();
  }, true);
  window.addEventListener('resize', place);
  ipcRenderer.on('saved:changed', refresh);
  refresh();

  return {
    button() {
      style();
      main = node('button', 'mgb-txt mgb-save');
      main.id = 'mg-save';
      main.style.display = 'none';
      main.append(svgIcon('bookmark', 16), node('span', 'mgb-l', 'احفظ القناة'));
      main.addEventListener('click', () => { if (pageTarget) open(pageTarget, main); });
      return main;
    },
    page(target) {
      if (!main) return;
      const was = pageTarget && pageTarget.id;
      pageTarget = target;
      main.style.display = target ? '' : 'none';
      if (!target) { if (pick && pick.anchor === main) close(); return; }
      if (target.id !== was) { if (pick && pick.anchor === main) close(); paint(main, target.id); }
      // Saved before without a picture: this page has it.
      if (has(target.id) && asked !== target.id) {
        asked = target.id;
        setTimeout(() => { if (pageTarget && pageTarget.id === target.id) call('picture', target.read()); }, 2500);
      }
    },
    tile(id, read) {
      style();
      const b = node('button', 'mg-save-btn');
      b.dataset.saveId = id;
      b.appendChild(svgIcon('bookmark', 16));
      if (id.startsWith('account:')) { b.classList.add('mg-save-chan'); b.appendChild(node('span', 'mgb-l', '')); }
      paint(b, id);
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); open({ id, read }, b); }, true);
      return b;
    },
    // A window opened from «المحفوظات» keeps downloading into that product's folder.
    async startFolder() {
      let f = '';
      try { f = await ipcRenderer.invoke('embed:startFolder'); } catch (e) { console.error('[MediaGrab] startFolder', e.message); }
      const input = document.getElementById('mg-folder');
      if (!f || !input) return;
      input.value = f;
      input.dispatchEvent(new Event('input'));
    },
  };
};
