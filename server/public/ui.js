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
    b.title = title;
    b.setAttribute('aria-label', title);
    b.appendChild(icon(name));
    b.addEventListener('click', onClick);
    return b;
  }

  /* toasts: dark pill at the bottom centre, three at most */
  const TOAST_ICON = { success: 'check', error: 'alert', warning: 'alert', info: 'info' };
  function toast(message, type = 'info', duration = 4000, actions = []) {
    const box = document.getElementById('toast-container');
    if (!box) return;
    while (box.children.length >= 3) box.firstChild.remove();
    const t = el('div', 'toast ' + type);
    t.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const ic = el('span', 'toast-icon');
    ic.appendChild(icon(TOAST_ICON[type] || 'info'));
    t.append(ic, el('span', 'toast-msg', message));
    if (actions && actions.length) {
      const row = el('div', 'toast-actions');
      for (const a of actions) {
        const b = el('button', 'toast-action', a.label);
        b.type = 'button';
        b.addEventListener('click', (e) => {
          e.stopPropagation();
          try { a.onClick(); } catch (err) { console.error('[ui] toast action', err); }
          dismiss();
        });
        row.appendChild(b);
      }
      t.appendChild(row);
    }
    box.appendChild(t);
    let timer = setTimeout(dismiss, duration);
    t.addEventListener('mouseenter', () => clearTimeout(timer));
    t.addEventListener('mouseleave', () => { timer = setTimeout(dismiss, 1800); });
    function dismiss() {
      t.classList.add('toast-out');
      setTimeout(() => t.remove(), 220);
    }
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
    if (sel.title) btn.title = sel.title;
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

  /* Dotted labels: hover shows the title on desktop; a tap (or Enter) opens it on touch and keyboard. */
  let tipPop = null;
  function closeTip() { if (tipPop) { tipPop.remove(); tipPop = null; } }
  function openTip(t) {
    closeTip();
    const text = t.getAttribute('title') || t.dataset.tip || '';
    if (!text) return;
    t.dataset.tip = text;
    tipPop = el('div', 'tip-pop', text);
    tipPop.setAttribute('role', 'tooltip');
    document.body.appendChild(tipPop);
    const r = t.getBoundingClientRect(), w = tipPop.offsetWidth;
    tipPop.style.top = Math.min(innerHeight - tipPop.offsetHeight - 8, r.bottom + 8) + 'px';
    tipPop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.right - w)) + 'px';
  }
  const touch = matchMedia('(hover: none)');
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('.tip');
    if (t && touch.matches) { e.preventDefault(); return tipPop && tipPop.dataset.for === t.dataset.tip ? closeTip() : (openTip(t), tipPop && (tipPop.dataset.for = t.dataset.tip)); }
    closeTip();
  }, true);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return closeTip();
    const t = e.target.closest && e.target.closest('.tip');
    if (t && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openTip(t); }
  });
  document.addEventListener('scroll', closeTip, true);
  window.addEventListener('resize', closeTip);
  const tabbable = () => document.querySelectorAll('.tip:not([tabindex])').forEach((t) => t.setAttribute('tabindex', '0'));
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tabbable); else tabbable();

  window.MGUI = { el, icon, iconBtn, toast, ask, seg, segSet, enhanceSelect, busy };
})();
