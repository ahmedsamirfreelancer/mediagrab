/**
 * MediaGrab UI primitives: built once, used by every screen.
 *   el(tag, cls, text)      element builder
 *   icon(name)              <svg class="i"><use href="#i-name"></svg>
 *   toast(msg, type, ms, actions)
 *   ask({title, text, yes, no, danger}) → Promise<boolean>   (no system confirm())
 *   enhanceSelect(select)   styled dropdown; the <select> stays the source of truth
 *   seg(container, onPick)  segmented control: buttons with .on
 */
(function () {
  'use strict';
  const SVG = 'http://www.w3.org/2000/svg';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function icon(name) {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('class', 'i');
    s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(SVG, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }

  function iconBtn(name, title, onClick, extra) {
    const b = el('button', 'icon-btn' + (extra ? ' ' + extra : ''));
    b.type = 'button';
    b.dataset.tip = title;
    b.setAttribute('aria-label', title);
    b.appendChild(icon(name));
    b.addEventListener('click', onClick);
    return b;
  }

  /* Messages (20/12). ONE place: a shared host fixed top-centre of the viewport (#toast-container[data-toast-host]).
   * Newest on top, max 3, close x, success ~3s, error ~7s. The only exception is a field error: red outline + one line
   * under the field itself (opts.field).  */
  const TOAST_ICON = { success: 'check', error: 'alert', warning: 'alert', info: 'info' };
  const MAX_TOASTS = 3;
  let noteEl = null, noteTimer = null, noteFor = null;
  function clearNote() {
    clearTimeout(noteTimer);
    if (noteEl) { noteEl.remove(); noteEl = null; }
    if (noteFor) { noteFor.classList.remove('fld-err'); noteFor.removeAttribute('aria-invalid'); noteFor = null; }
  }
  function toast(message, type = 'info', duration = 4000, actions = [], opts) {
    const f = opts && opts.field;
    if (f && type !== 'success' && f.isConnected && f.getBoundingClientRect().width && !(actions && actions.length)) return inlineNote(f, message, type, duration);
    return hostToast(message, type, duration, actions);
  }
  function inlineNote(a, message, type, duration) {
    clearNote();
    const n = el('div', 'note note-field ' + type);
    n.setAttribute('role', 'alert');
    n.dir = 'auto';
    const ic = el('span', 'note-ic'); ic.appendChild(icon(TOAST_ICON[type] || 'info'));
    n.append(ic, el('span', 'note-msg', message));
    const bm = a.closest && a.closest('.box') ? document.getElementById('box-msg') : null;
    if (bm) { n.classList.add('note-in'); bm.replaceChildren(n); } else { a.insertAdjacentElement('afterend', n); }
    noteEl = n;
    a.classList.add('fld-err'); a.setAttribute('aria-invalid', 'true'); noteFor = a;
    noteTimer = setTimeout(() => { n.classList.add('note-out'); setTimeout(() => { if (noteEl === n) clearNote(); else n.remove(); }, 200); }, Math.min(duration, 5000));
    return n;
  }
  function hostToast(message, type, duration, actions) {
    const box = document.getElementById('toast-container');
    if (!box) return;
    box.querySelectorAll('.toast').forEach((o) => { if (o._msg === message && !o._gone) o._close(true); });
    let timer = null, gone = false;
    const hasActs = !!(actions && actions.length);
    const ms = hasActs ? Math.max(duration, 6000) : type === 'error' ? 7000 : type === 'success' ? 3000 : Math.min(duration, 5000);
    const t = el('div', 'toast ' + type);
    t._msg = message;
    t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const ic = el('span', 'toast-icon');
    ic.appendChild(icon(TOAST_ICON[type] || 'info'));
    const m = el('span', 'toast-msg', message);
    m.dir = 'auto';
    t.append(ic, m);
    if (hasActs) {
      const row = el('div', 'toast-actions');
      for (const a of actions) {
        const b = el('button', 'toast-action', a.label);
        b.type = 'button';
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          try { a.onClick(); } catch (err) { console.error('[ui] toast action', err); }
          close();
        });
        row.appendChild(b);
      }
      t.appendChild(row);
    }
    const x = el('button', 'toast-x');
    x.type = 'button';
    x.setAttribute('aria-label', 'اقفل');
    x.appendChild(icon('x'));
    x.addEventListener('click', (e) => { e.stopPropagation(); close(); });
    t.appendChild(x);
    function close(now) {
      if (gone) return;
      gone = true; t._gone = true;
      clearTimeout(timer);
      if (now) { t.remove(); return; }
      t.classList.add('toast-out');
      setTimeout(() => t.remove(), 200);
    }
    t._close = close;
    box.prepend(t);
    [...box.querySelectorAll('.toast')].filter((o) => !o._gone).slice(MAX_TOASTS).forEach((o) => o._close());
    timer = setTimeout(close, ms);
    t.addEventListener('mouseenter', () => clearTimeout(timer));
    t.addEventListener('mouseleave', () => { timer = setTimeout(close, 1800); });
    return t;
  }

  /* ask: the app's own confirm */
  function ask(o) {
    const m = document.getElementById('ask-modal');
    if (!m) return Promise.resolve(window.confirm(o.title + '\n' + (o.text || '')));
    const yes = document.getElementById('ask-yes');
    const no = document.getElementById('ask-no');
    document.getElementById('ask-title').textContent = o.title || '';
    const p = document.getElementById('ask-text');
    p.textContent = o.text || '';
    p.dir = 'auto';
    p.classList.toggle('hidden', !o.text);
    yes.textContent = o.yes || 'أيوه';
    no.textContent = o.no || 'لأ';
    yes.className = 'btn ' + (o.danger ? 'btn-danger' : 'btn-primary');
    m.classList.remove('hidden');
    yes.focus();
    return new Promise((resolve) => {
      const done = (v) => {
        m.classList.add('hidden');
        yes.onclick = no.onclick = m.onclick = null;
        document.removeEventListener('keydown', key, true);
        resolve(v);
      };
      const key = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); done(false); }
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(true); }
      };
      yes.onclick = () => done(true);
      no.onclick = () => done(false);
      m.onclick = (e) => { if (e.target === m) done(false); };
      document.addEventListener('keydown', key, true);
    });
  }

  /* segmented control: one .on button */
  function seg(box, onPick) {
    if (!box) return;
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b || !box.contains(b)) return;
      for (const x of box.children) {
        x.classList.toggle('on', x === b);
        if (x.getAttribute('role') === 'tab') x.setAttribute('aria-selected', String(x === b));
      }
      onPick(b);
    });
  }
  function segSet(box, pred) {
    if (!box) return;
    for (const x of box.children) x.classList.toggle('on', !!pred(x));
  }

  /* a styled dropdown over a real <select> */
  function enhanceSelect(sel) {
    if (!sel || sel.dataset.mgs) return;
    sel.dataset.mgs = '1';
    const wrap = el('div', 'mgs');
    sel.parentNode.insertBefore(wrap, sel);
    wrap.appendChild(sel);
    const btn = el('button', 'mgs-btn');
    btn.type = 'button';
    if (sel.title) btn.dataset.tip = sel.title;
    const val = el('span', 'mgs-val');
    btn.append(val, icon('chevron-down'));
    const pop = el('div', 'mgs-pop');
    pop.setAttribute('role', 'listbox');
    wrap.append(btn, pop);
    let q = null;
    if (sel.options.length > 8) {
      q = el('input', 'mgs-q');
      q.type = 'text';
      q.placeholder = 'دوّر…';
      pop.appendChild(q);
    }
    const list = el('div');
    pop.appendChild(list);
    let hl = -1;
    const opts = () => Array.from(sel.options).filter((o) => !q || !q.value.trim() || o.textContent.includes(q.value.trim()));
    const sync = () => { val.textContent = (sel.options[sel.selectedIndex] || {}).textContent || ''; };
    const render = () => {
      list.textContent = '';
      opts().forEach((o, i) => {
        const d = el('div', 'mgs-opt' + (o.value === sel.value ? ' sel' : '') + (i === hl ? ' hl' : ''), o.textContent);
        d.setAttribute('role', 'option');
        d.addEventListener('click', () => pick(o));
        list.appendChild(d);
      });
    };
    const pick = (o) => {
      sel.value = o.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sync(); close(); btn.focus();
    };
    const close = () => wrap.classList.remove('open');
    const open = () => {
      document.querySelectorAll('.mgs.open').forEach((w) => w.classList.remove('open'));
      hl = Array.from(sel.options).findIndex((o) => o.value === sel.value);
      render();
      const r = btn.getBoundingClientRect();
      wrap.classList.toggle('up', window.innerHeight - r.bottom < 290 && r.top > 290);
      wrap.classList.add('open');
      if (q) { q.value = ''; q.focus(); }
    };
    btn.addEventListener('click', () => (wrap.classList.contains('open') ? close() : open()));
    if (q) q.addEventListener('input', () => { hl = 0; render(); });
    wrap.addEventListener('keydown', (e) => {
      const isOpen = wrap.classList.contains('open');
      if (e.key === 'Escape' && isOpen) { e.stopPropagation(); close(); btn.focus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) return open();
        const n = opts().length;
        hl = (hl + (e.key === 'ArrowDown' ? 1 : -1) + n) % n;
        render();
      }
      if (e.key === 'Enter' && isOpen) { e.preventDefault(); const o = opts()[hl]; if (o) pick(o); }
    });
    document.addEventListener('click', (e) => { if (!wrap.contains(e.target)) close(); });
    sel.addEventListener('change', sync);
    sel.addEventListener('mgs-sync', sync);
    sync();
  }

  /* A press that opens a window takes a second or two: say so on the button itself. */
  function busy(btn, label = 'بيفتح…', ms = 1600) {
    if (!btn || btn.classList.contains('busy')) return;
    const span = [...btn.childNodes].reverse().find((n) => n.nodeType === 3 ? n.textContent.trim() : n.tagName === 'SPAN' || n.tagName === 'B');
    const was = span ? span.textContent : '';
    btn.classList.add('busy'); btn.setAttribute('aria-busy', 'true');
    if (span) span.textContent = label;
    setTimeout(() => { btn.classList.remove('busy'); btn.removeAttribute('aria-busy'); if (span && span.textContent === label) span.textContent = was; }, ms);
  }

  /* One styled tooltip for the whole app (no native title box): hover (after a short delay) or keyboard focus on desktop,
     long-press on touch; dotted .tip labels also open on tap / Enter. Any [title] is moved to data-tip the first time it's reached. */
  let tipPop = null, tipFor = null, tipTimer = 0, pressTimer = 0;
  function closeTip() { clearTimeout(tipTimer); if (tipPop) { tipPop.remove(); tipPop = null; tipFor = null; } }
  function tipText(t) {
    const tt = t.getAttribute('title');
    if (tt) { t.dataset.tip = tt; t.removeAttribute('title'); if (!t.getAttribute('aria-label') && !t.textContent.trim()) t.setAttribute('aria-label', tt); }
    return t.dataset.tip || '';
  }
  function openTip(t) {
    closeTip();
    const text = tipText(t);
    if (!text || !t.isConnected) return;
    tipPop = el('div', 'tip-pop', text);
    tipPop.setAttribute('role', 'tooltip');
    tipFor = t;
    document.body.appendChild(tipPop);
    const r = t.getBoundingClientRect(), w = tipPop.offsetWidth, h = tipPop.offsetHeight;
    const below = r.bottom + 8 + h <= innerHeight - 8;
    tipPop.style.top = (below ? r.bottom + 8 : Math.max(8, r.top - h - 8)) + 'px';
    tipPop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)) + 'px';
  }
  const tipHost = (n) => n && n.closest && n.closest('[title],[data-tip]');
  const touch = matchMedia('(hover: none)');
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const t = tipHost(e.target);
    if (t === tipFor) return;
    closeTip();
    if (t) { tipText(t); tipTimer = setTimeout(() => openTip(t), 350); }
  });
  document.addEventListener('pointerdown', (e) => {
    clearTimeout(pressTimer);
    const t = tipHost(e.target);
    if (t && e.pointerType === 'touch') { tipText(t); pressTimer = setTimeout(() => openTip(t), 500); }
  }, true);
  ['pointerup', 'pointercancel', 'pointermove'].forEach((ev) => document.addEventListener(ev, (e) => { if (ev !== 'pointermove' || e.pointerType === 'touch') clearTimeout(pressTimer); }, true));
  document.addEventListener('focusin', (e) => { const t = tipHost(e.target); if (t && t.matches(':focus-visible')) openTip(t); });
  document.addEventListener('focusout', closeTip);
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.tip');
    if (t && touch.matches) { e.preventDefault(); return tipFor === t ? closeTip() : openTip(t); }
    if (!(t && tipFor === t)) closeTip();
  }, true);
  document.addEventListener('contextmenu', (e) => { if (tipFor && e.target.closest && tipHost(e.target) === tipFor) e.preventDefault(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return closeTip();
    const t = e.target.closest && e.target.closest('.tip');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTip(t); }
  });
  document.addEventListener('scroll', closeTip, true);
  window.addEventListener('resize', closeTip);
  window.addEventListener('blur', closeTip);
  const tabbable = () => document.querySelectorAll('.tip:not([tabindex])').forEach((t) => t.setAttribute('tabindex', '0'));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tabbable); else tabbable();

  window.MGUI = { el, icon, iconBtn, toast, ask, seg, segSet, enhanceSelect, busy };
  try { if (localStorage.getItem('qa-toast') === '1') window.__toast = toast; } catch (e) {}
})();
