'use strict';

/**
 * TikTok popup rules. The toolbar, the buttons and the queueing all come from
 * preload-embed-core.js — this file only says where TikTok keeps its posts.
 */

const { ipcRenderer } = require('electron');
const initEmbed = require('./preload-embed-core.js');

// A post link: /@user/video/123 or /@user/photo/123 (photo = slideshow post).
const POST = /\/@([^/]+)\/(video|photo)\/(\d+)/;

function postUrl(m) { return 'https://www.tiktok.com/@' + m[1] + '/' + m[2] + '/' + m[3]; }

initEmbed({
  // Default folder = the search query, so a search's videos group together.
  folder() {
    try { return new URLSearchParams(location.search).get('q') || ''; } catch { return ''; }
  },

  // A listing is a page whose thumbnails are a clean list of posts: search
  // results or a creator's profile. A single open post is NOT one — its
  // related/creator links would get buttons sprayed over the open video.
  listing() {
    const p = location.pathname;
    if (POST.test(p)) return false;
    return /^\/search/.test(p) || /^\/@[^/]+\/?$/.test(p);
  },

  cards() {
    const out = [];
    for (const a of document.querySelectorAll('a[href*="/video/"], a[href*="/photo/"]')) {
      const m = (a.getAttribute('href') || '').match(POST);
      if (!m) continue;
      if (a.closest('[role="dialog"]')) continue;   // the opened-post overlay
      if (!a.querySelector('img')) continue;        // real cards wrap an <img>
      out.push({ el: a, id: m[3], url: postUrl(m), kind: m[2] === 'photo' ? 'photo' : 'video' });
    }
    return out;
  },

  current() {
    const m = location.pathname.match(POST);
    return m ? { url: postUrl(m), id: m[3], kind: m[2] === 'photo' ? 'photo' : 'video' } : null;
  },

  // 27/08: a logged-in session returned zero videos for an Arabic search that
  // returned 24 logged out — and TikTok paints an empty page saying nothing.
  rescue: true,

  // 13/12: on a creator's profile, TikTok answers the Popular / Oldest sort
  // with an EMPTY list (200, 0 items) to a guest session — the grid just sits
  // blank. Say why, and put «Latest» back in one tap.
  onTick() { sortNote(); },
  keepEmpty() { return sortBlank(); },

  // 13/12: auto-scroll everywhere a listing is; «whole channel» on a profile.
  autoScroll() { return /^\/@[^/]+\/?$/.test(location.pathname) ? 'profile' : 'search'; },
  blocked() { return captchaUp() ? 'ظهرت كابتشا من تيك توك' : ''; },
});

/* ── blank Popular/Oldest on a profile ─────────────────────────────────── */
let blankSince = 0, blankKey = '', ttLogged = null;
// TikTok answers a guest's Popular/Oldest request with a slider captcha. The
// core's empty-page rescue used to reload the page ~9s later, which destroyed
// the challenge and left the grid blank forever — so never reload over it.
function captchaUp() {
  return !!document.querySelector('[id*="captcha" i], [class*="captcha" i], iframe[src*="captcha" i]');
}
function sortBlank() {
  if (captchaUp()) return true;
  const active = document.querySelector('button.TUXSegmentedControl-item[data-active="true"]');
  const label = active && (active.getAttribute('aria-label') || '');
  return /^\/@[^/]+\/?$/.test(location.pathname) && (label === 'Popular' || label === 'Oldest')
    && !document.querySelector('a[href*="/video/"] img, a[href*="/photo/"] img');
}
function sortNote() {
  let note = document.getElementById('mg-sort-note');
  const active = document.querySelector('button.TUXSegmentedControl-item[data-active="true"]');
  const label = active && (active.getAttribute('aria-label') || '');
  const onProfile = /^\/@[^/]+\/?$/.test(location.pathname);
  const blank = onProfile && (label === 'Popular' || label === 'Oldest')
    && !document.querySelector('a[href*="/video/"] img, a[href*="/photo/"] img');
  const key = location.pathname + '|' + label;
  if (key !== blankKey || !blank) { blankKey = key; blankSince = blank ? Date.now() : 0; }
  if (!blank || captchaUp() || Date.now() - blankSince < 5000) { if (note) note.style.display = 'none'; return; }
  if (ttLogged === null) {
    ttLogged = false;
    ipcRenderer.invoke('embed:ttLoggedIn').then((v) => { ttLogged = !!v; }).catch(() => {});
  }
  if (!note) {
    note = document.createElement('div');
    note.id = 'mg-sort-note';
    note.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:2147483000;'
      + 'display:flex;gap:10px;align-items:center;background:#1f1f1f;color:#fff;border:1px solid #444;'
      + 'border-radius:12px;padding:8px 14px;font:14px/1.5 Tahoma,Arial,sans-serif;direction:rtl;max-width:92vw;';
    const msg = document.createElement('span'); msg.id = 'mg-sort-msg'; note.appendChild(msg);
    const mk = (id, t, fn) => { const b = document.createElement('button'); b.id = id; b.textContent = t;
      b.style.cssText = 'background:#2257c4;color:#fff;border:0;border-radius:8px;padding:6px 12px;cursor:pointer;font:inherit;';
      b.onclick = fn; note.appendChild(b); return b; };
    mk('mg-sort-latest', 'الأحدث', () => {
      const l = document.querySelector('button.TUXSegmentedControl-item[aria-label="Latest"]'); if (l) l.click();
    });
    mk('mg-sort-login', '🔑 سجّل دخول', () => { ipcRenderer.invoke('embed:relogin').catch(() => {}); });
    document.body.appendChild(note);
  }
  note.style.display = 'flex';
  document.getElementById('mg-sort-login').style.display = ttLogged ? 'none' : '';
  document.getElementById('mg-sort-msg').textContent = ttLogged
    ? 'تيك توك مرجّعش فيديوهات للترتيب ده دلوقتي.'
    : 'تيك توك مش بيعرض «' + (label === 'Popular' ? 'الرائج' : 'الأقدم') + '» غير لما تسجّل دخول.';
}
