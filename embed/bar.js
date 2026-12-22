'use strict';

/**
 * The MediaGrab bar every search window wears: one slim row, same look on
 * every site, light or dark with the app. Built with createElement only:
 * YouTube, Facebook and Instagram enforce Trusted Types, so innerHTML throws.
 *
 *   const bar = require('./embed/bar.js');
 *   bar.injectStyle();
 *   const el = bar.build({ folder, onFolder, onOpenFolder, main, onSelect, extras, menu, onBack, onClose });
 *   bar.setMain(label, enabled, title) · bar.progress(done, total) · bar.note(text)
 *
 * Colours mirror server/public/tokens.css (the bar cannot load the app's sheet
 * inside a foreign site).
 */

const { svgIcon, setLabel } = require('../preload-icons.js');

const CSS = [
  '.mgbar{--bg:#ffffff;--ink:#17161a;--ink2:#47444d;--mute:#6b6771;--hov:#f3f1ec;--chip:#f0eee9;--line:#e7e4dd;--line2:#d6d2c9;--line3:#8a8690;',
  '--acc:#087269;--acch:#065f57;--on:#ffffff;--soft:#e2f2ef;--accink:#075e57;--brand:linear-gradient(135deg,#13978b,#0a6c64);--onbrand:#f6f5f1;--sh:0 1px 0 rgba(23,22,26,.04),0 6px 18px -8px rgba(23,22,26,.18);--ring:rgba(8,114,105,.28);}',
  '.mgbar.mg-dark{--bg:#18191d;--ink:#edecf0;--ink2:#c4c2ca;--mute:#918e98;--hov:#24252a;--chip:#202126;--line:#2a2b31;--line2:#3a3b42;--line3:#6e6b75;',
  '--acc:#35c3b4;--acch:#55d3c5;--on:#05211e;--soft:rgba(53,195,180,.14);--accink:#6fdccf;--sh:0 8px 24px -8px rgba(0,0,0,.6);--ring:rgba(53,195,180,.32);}',
  '.mgbar{position:fixed;top:0;left:0;right:0;z-index:2147483647;color:var(--ink);background:var(--bg);border-bottom:1px solid var(--line);box-shadow:var(--sh);direction:rtl;',
  "font:500 13px/1.3 'Segoe UI','IBM Plex Sans Arabic',system-ui,Tahoma,sans-serif;letter-spacing:normal;text-align:right;}",
  '.mgbar *{box-sizing:border-box;font:inherit;letter-spacing:normal;}',
  '.mgbar svg{margin:0!important;vertical-align:0!important;flex:none;}',
  '.mgbar .mgb-row{height:52px;padding:0 10px;display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:10px;position:relative;}',
  '.mgbar .mgb-grp{display:flex;align-items:center;gap:4px;min-width:0;}',
  '.mgbar .mgb-end{justify-self:end;}',
  '.mgbar button{cursor:pointer;border:0;outline:none;background:transparent;color:inherit;margin:0;transition:background-color .15s,color .15s,opacity .15s;}',
  '.mgbar button:focus-visible{outline:none!important;box-shadow:0 0 0 3px var(--ring);}',
  '.mgbar .mgb-mark{width:28px;height:28px;border-radius:8px;flex:none;display:grid;place-items:center;background:var(--brand);color:var(--onbrand);box-shadow:inset 0 0 0 1px rgba(255,255,255,.12);margin-inline-end:2px;}',
  '.mgbar .mgb-chip{display:flex;align-items:center;gap:6px;height:34px;max-width:100%;min-width:0;padding:0 10px;border-radius:999px;color:var(--ink2);}',
  '.mgbar .mgb-chip:hover,.mgbar .mgb-chip.on{background:var(--hov);color:var(--ink);}',
  '.mgbar .mgb-chip b{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px;unicode-bidi:plaintext;}',
  '.mgbar .mgb-ib{width:34px;height:34px;border-radius:9px;color:var(--ink2);display:grid;place-items:center;}',
  '.mgbar .mgb-ib:hover{background:var(--hov);color:var(--ink);}',
  '.mgbar .mgb-txt{height:34px;padding:0 10px;border-radius:9px;color:var(--ink2);display:flex;align-items:center;gap:6px;white-space:nowrap;}',
  '.mgbar .mgb-txt:hover{background:var(--hov);color:var(--ink);}',
  '.mgbar .mgb-txt.on{background:var(--soft);color:var(--accink);}',
  '.mgbar .mgb-main{height:36px;padding:0 18px;border-radius:10px;font-weight:700;display:flex;align-items:center;gap:7px;white-space:nowrap;background:var(--acc);color:var(--on);}',
  '.mgbar .mgb-main:hover{background:var(--acch);}',
  '.mgbar .mgb-main[disabled]{background:var(--chip);color:var(--mute);cursor:default;}',
  '.mgbar .mgb-cnt{font-weight:700;color:var(--accink);white-space:nowrap;direction:ltr;font-variant-numeric:tabular-nums;padding:0 4px;}',
  '.mgbar .mgb-pop{display:none;position:absolute;top:56px;z-index:2;min-width:260px;padding:8px;border-radius:14px;background:var(--bg);border:1px solid var(--line);',
  'box-shadow:0 2px 6px rgba(0,0,0,.06),0 22px 48px -12px rgba(0,0,0,.28);flex-direction:column;gap:4px;}',
  '.mgbar .mgb-pop.open{display:flex;}',
  '.mgbar .mgb-pop input{width:100%;height:36px;padding:0 10px;border-radius:9px;border:1px solid var(--line3);background:var(--bg);color:var(--ink);font-weight:600;outline:none;unicode-bidi:plaintext;text-align:right;}',
  '.mgbar .mgb-pop input:focus{border-color:var(--acc);box-shadow:0 0 0 3px var(--ring);}',
  '.mgbar .mgb-pop small{display:block;color:var(--mute);direction:ltr;text-align:left;word-break:break-all;font-size:12px;padding:2px 4px 4px;}',
  '.mgbar .mgb-item{height:36px;padding:0 10px;border-radius:8px;color:var(--ink);display:flex;align-items:center;gap:10px;text-align:right;width:100%;}',
  '.mgbar .mgb-item svg{color:var(--mute);}',
  '.mgbar .mgb-item:hover{background:var(--hov);}',
  '.mgbar .mgb-note{display:none;align-items:center;gap:8px;min-height:34px;margin:0 10px 8px;padding:6px 12px;border-radius:10px;background:var(--chip);color:var(--ink2);}',
  '.mgbar .mgb-note.on{display:flex;}',
  '.mgbar .mgb-note span{flex:1;min-width:0;}',
  '.mgbar .mgb-bar{position:absolute;left:0;right:0;bottom:-1px;height:2px;display:none;}',
  '.mgbar .mgb-bar i{display:block;height:100%;width:0;background:var(--acc);transition:width .4s;}',
  '.mgb-tip{position:fixed;z-index:2147483647;max-width:min(280px,calc(100vw - 24px));padding:8px 12px;border-radius:10px;background:#ffffff;color:#17161a;border:1px solid #d6d2c9;box-shadow:0 2px 6px rgba(0,0,0,.06),0 22px 48px -12px rgba(0,0,0,.28);direction:rtl;text-align:right;unicode-bidi:plaintext;overflow-wrap:anywhere;pointer-events:none;font:500 13px/1.6 \'Segoe UI\',\'IBM Plex Sans Arabic\',system-ui,Tahoma,sans-serif;letter-spacing:normal;}',
  '.mgb-tip.mg-dark{background:#18191d;color:#edecf0;border-color:#3a3b42;}',
  '@media (max-width:860px){.mgbar .mgb-chip b{max-width:110px}.mgbar .mgb-txt .mgb-l{display:none}.mgbar .mgb-txt{padding:0 8px}}',
  '@media (max-width:620px){.mgbar .mgb-row{padding:0 6px;gap:4px}.mgbar .mgb-chip b{max-width:64px}.mgbar .mgb-main{padding:0 12px}.mgbar .mgb-mark{display:none}}',
  /* the pill on every post */
  '.mg-dl-btn{position:absolute;top:8px;left:8px;z-index:50;display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 11px;border:0;border-radius:999px;',
  "background:#087269;color:#fff;font:700 12.5px/1 'Segoe UI',system-ui,Tahoma,sans-serif;letter-spacing:normal;cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.25),0 4px 12px -2px rgba(0,0,0,.3);direction:rtl;}",
  '.mg-dl-btn:hover{background:#065f57;}',
  '.mg-dl-btn svg{margin:0!important;vertical-align:0!important;}',
  '.mg-dl-btn[data-done="1"]{background:rgba(23,22,26,.72);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);}',
  '.mg-dl-btn[data-done="1"]:hover{background:rgba(23,22,26,.88);}',
  '.mg-sel{position:absolute;top:8px;right:8px;z-index:50;width:22px;height:22px;cursor:pointer;accent-color:#087269;}',
].join('');

let el = null;

function injectStyle(extra) {
  if (document.getElementById('mg-bar-style')) return;
  const s = document.createElement('style');
  s.id = 'mg-bar-style';
  s.textContent = CSS + (extra || '');
  (document.head || document.documentElement).appendChild(s);
  initTips();
}

/* One styled tooltip for every MediaGrab control inside a site window ([data-mgtip]); no native title box.
   Hover (short delay) or keyboard focus; long-press on touch. */
let tipEl = null, tipFor = null, tipTimer = 0;
function hideTip() { clearTimeout(tipTimer); if (tipEl) { tipEl.remove(); tipEl = null; tipFor = null; } }
function showTip(t) {
  hideTip();
  const text = t.dataset.mgtip;
  if (!text || !t.isConnected) return;
  tipEl = node('div', 'mgb-tip' + (el && el.classList.contains('mg-dark') ? ' mg-dark' : ''), text);
  tipEl.setAttribute('role', 'tooltip');
  tipFor = t;
  document.documentElement.appendChild(tipEl);
  const r = t.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
  tipEl.style.top = (r.bottom + 8 + h <= innerHeight - 8 ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
  tipEl.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
}
let tipsOn = false;
function initTips() {
  if (tipsOn) return;
  tipsOn = true;
  const host = (n) => n && n.closest && n.closest('[data-mgtip]');
  document.addEventListener('pointerover', (e) => {
    const t = host(e.target);
    if (t === tipFor) return;
    hideTip();
    if (t) tipTimer = setTimeout(() => showTip(t), e.pointerType === 'touch' ? 500 : 350);
  }, true);
  document.addEventListener('focusin', (e) => { const t = host(e.target); if (t && t.matches(':focus-visible')) showTip(t); }, true);
  ['pointerdown', 'focusout', 'scroll', 'keydown'].forEach((ev) => document.addEventListener(ev, hideTip, true));
  window.addEventListener('blur', hideTip);
}

function node(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

function ib(icon, title, onClick) {
  const b = node('button', 'mgb-ib');
  b.type = 'button';
  b.dataset.mgtip = title;
  b.setAttribute('aria-label', title);
  b.appendChild(svgIcon(icon, 18));
  b.addEventListener('click', onClick);
  return b;
}

// A text button whose words fold away on narrow windows (icon + tooltip stay).
function txt(icon, label, title, onClick) {
  const b = node('button', 'mgb-txt');
  b.type = 'button';
  b.dataset.mgtip = title || label;
  b.appendChild(svgIcon(icon, 16));
  b.appendChild(node('span', 'mgb-l', label));
  b.addEventListener('click', onClick);
  return b;
}
function setTxt(b, icon, label) {
  b.textContent = '';
  b.appendChild(svgIcon(icon, 16));
  b.appendChild(node('span', 'mgb-l', label));
}

function closePops(except) {
  if (!el) return;
  for (const p of el.querySelectorAll('.mgb-pop')) if (p !== except) p.classList.remove('open');
  for (const c of el.querySelectorAll('.mgb-chip')) c.classList.toggle('on', !!(except && except.id === 'mgb-pop-folder'));
}

function pop(id, side) {
  const p = node('div', 'mgb-pop');
  p.id = id;
  p.style[side] = '10px';
  p.addEventListener('click', (e) => e.stopPropagation());
  return p;
}

function toggle(p) {
  const was = p.classList.contains('open');
  closePops(was ? null : p);
  p.classList.toggle('open', !was);
}

/**
 * o.folder        default folder name
 * o.folderNote    optional line under the folder field (e.g. "one folder per advertiser")
 * o.onFolder      (name) => void, on every edit
 * o.onOpenFolder  () => void
 * o.main          () => void (the one big button)
 * o.onSelect      (on) => void; omit to hide «تحديد»
 * o.save          HTMLElement, the «احفظ» button (embed/save-ui.js)
 * o.extras        [HTMLElement] site-specific buttons (left group)
 * o.menu          [{icon, label, onClick}] items under ⋯
 * o.onStop        () => void (shown while downloading)
 * o.onBack / o.onClose
 */
function build(o) {
  el = node('div', 'mgbar');
  el.id = 'mg-toolbar';
  const row = node('div', 'mgb-row');

  const right = node('div', 'mgb-grp');
  const mark = node('span', 'mgb-mark');
  mark.setAttribute('aria-label', 'MediaGrab');
  const mi = svgIcon('grab', 16);
  mi.setAttribute('stroke-width', '2.4');
  mark.appendChild(mi);
  const chip = node('button', 'mgb-chip');
  chip.type = 'button';
  chip.id = 'mg-chip';
  chip.appendChild(svgIcon('folder', 16));
  chip.appendChild(node('b', '', o.folder || 'التنزيلات'));
  chip.appendChild(svgIcon('chevron', 14));
  right.append(mark, chip);

  const fpop = pop('mgb-pop-folder', 'right');
  const input = node('input');
  input.id = 'mg-folder';
  input.value = o.folder || '';
  input.placeholder = 'اسم الفولدر';
  input.setAttribute('aria-label', 'بينزّل في فولدر');
  input.addEventListener('input', () => { if (o.onFolder) o.onFolder(input.value.trim()); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === 'Escape') closePops(); });
  const path = node('small');
  path.id = 'mg-pop-path';
  fpop.append(input, path);
  if (o.folderNote) fpop.appendChild(node('small', '', o.folderNote)).style.cssText = 'direction:rtl;text-align:right;';
  const of = node('button', 'mgb-item');
  of.type = 'button';
  of.append(svgIcon('folder-open', 16), node('span', '', 'افتح الفولدر'));
  of.addEventListener('click', () => { closePops(); if (o.onOpenFolder) o.onOpenFolder(); });
  fpop.appendChild(of);
  chip.addEventListener('click', (e) => { e.stopPropagation(); toggle(fpop); if (fpop.classList.contains('open')) input.focus(); });

  const mid = node('div', 'mgb-grp');
  const main = node('button', 'mgb-main');
  main.type = 'button';
  main.id = 'mg-main';
  main.disabled = true;
  setLabel(main, '⬇ نزّل');
  main.addEventListener('click', () => o.main && o.main());
  mid.appendChild(main);
  if (o.onSelect) {
    const sel = txt('check-square', 'تحديد', 'علّم على كذا حاجة ونزّلهم مرة واحدة', () => {
      const on = !sel.classList.contains('on');
      sel.classList.toggle('on', on);
      o.onSelect(on);
    });
    sel.id = 'mg-seltoggle';
    mid.appendChild(sel);
  }
  if (o.save) mid.appendChild(o.save);
  const cnt = node('span', 'mgb-cnt');
  cnt.id = 'mg-cnt';
  cnt.style.display = 'none';
  mid.appendChild(cnt);
  if (o.onStop) {
    const stop = ib('stop', 'وقّف التحميل', o.onStop);
    stop.id = 'mg-stop';
    stop.style.display = 'none';
    mid.appendChild(stop);
  }

  const left = node('div', 'mgb-grp mgb-end');
  for (const x of o.extras || []) left.appendChild(x);
  if (o.menu && o.menu.length) {
    const mpop = pop('mgb-pop-menu', 'left');
    for (const m of o.menu) {
      const it = node('button', 'mgb-item');
      it.type = 'button';
      it.append(svgIcon(m.icon, 16), node('span', '', m.label));
      it.addEventListener('click', () => { closePops(); m.onClick(); });
      mpop.appendChild(it);
    }
    left.appendChild(ib('more', 'المزيد', (e) => { e.stopPropagation(); toggle(mpop); }));
    row.appendChild(mpop);
  }
  if (o.onBack) left.appendChild(ib('arrow-right', 'رجوع', o.onBack));
  // A real close: on macOS a full-screen window hides the traffic lights.
  if (o.onClose) left.appendChild(ib('x', 'اقفل الشباك', o.onClose));

  const bar = node('div', 'mgb-bar');
  bar.id = 'mg-bar';
  bar.appendChild(node('i'));
  row.append(right, mid, left, fpop, bar);
  el.appendChild(row);
  const note = node('div', 'mgb-note');
  note.id = 'mg-note';
  note.appendChild(node('span'));
  el.appendChild(note);
  document.addEventListener('click', () => closePops(), true);
  // While a site shows a dialog of its own (TikTok's captcha, a sign-up box) it marks everything
  // beside it `inert`, and our bar would stop answering.
  const awake = () => { for (const a of ['inert', 'aria-hidden']) if (el.hasAttribute(a)) el.removeAttribute(a); };
  new MutationObserver(awake).observe(el, { attributes: true, attributeFilter: ['inert', 'aria-hidden'] });
  return el;
}

// Full path in the popover and tooltip; the chip shows the folder's own name.
function setPath(full) {
  const p = document.getElementById('mg-pop-path');
  if (p) p.textContent = full || '';
  const chip = document.getElementById('mg-chip');
  if (!chip) return;
  chip.dataset.mgtip = 'بينزّل في: \u2068' + (full || '') + '\u2069 · دوس تغيّره';
  chip.querySelector('b').textContent = String(full || '').split(/[\\/]/).filter(Boolean).pop() || 'التنزيلات';
}

function setMain(label, enabled, title) {
  const b = document.getElementById('mg-main');
  if (!b) return;
  if (b.dataset.mgLabel !== label) setLabel(b, label);
  b.disabled = !enabled;
  if (title) b.dataset.mgtip = title; else delete b.dataset.mgtip;
}

function progress(done, total) {
  const cnt = document.getElementById('mg-cnt');
  if (!cnt) return;
  const on = total > 0;
  const stop = document.getElementById('mg-stop');
  const bar = document.getElementById('mg-bar');
  cnt.style.display = on ? '' : 'none';
  if (stop) stop.style.display = on ? '' : 'none';
  bar.style.display = on ? 'block' : 'none';
  if (!on) return;
  const d = Math.min(done, total);
  cnt.textContent = d + ' / ' + total;
  cnt.dataset.mgtip = d === total ? 'نزلوا كلهم' : 'بينزّل';
  bar.firstChild.style.width = Math.round((100 * d) / total) + '%';
}

// One calm line under the bar (status, a site asking for login…); '' hides it.
// `actions` is one {icon, label, onClick} or a list of them.
function note(text, actions) {
  const n = document.getElementById('mg-note');
  if (!n) return;
  n.classList.toggle('on', !!text);
  if (n.firstChild.textContent !== (text || '')) n.firstChild.textContent = text || '';
  const list = text ? [].concat(actions || []) : [];
  const key = list.map((x) => x.label).join('|');
  if (n.dataset.k === key) return;
  n.dataset.k = key;
  for (const old of n.querySelectorAll('button')) old.remove();
  list.forEach((x, i) => {
    const b = node('button', 'mgb-txt' + (i === 0 ? ' on' : ''));
    b.type = 'button';
    b.append(svgIcon(x.icon || 'search', 16), node('span', '', x.label));
    b.addEventListener('click', x.onClick);
    n.appendChild(b);
  });
}

function setDark(on) { if (el) el.classList.toggle('mg-dark', !!on); }

module.exports = { injectStyle, build, setMain, setPath, progress, note, setDark, txt, setTxt, ib };
