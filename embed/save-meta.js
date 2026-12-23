'use strict';

/**
 * Name and picture of what is on screen, read off the site's own page. Best
 * effort by design: the link is what matters, so anything missing stays empty.
 */

const { accountOf } = require('./saved-links.js');

const q = (sel, root) => { try { return (root || document).querySelector(sel); } catch { return null; } };
const text = (n) => ((n && (n.innerText || n.textContent)) || '').replace(/\s+/g, ' ').trim();
const imgSrc = (n) => {
  if (!n) return '';
  const s = n.currentSrc || n.src || n.getAttribute('src') || n.getAttribute('xlink:href') || n.getAttribute('href') || '';
  return /^https:/i.test(s) ? s : '';
};
// The page's own preview picture, only while it still is the page the window loaded:
// these sites swap pages without refreshing it.
function ogImage(needle) {
  const nav = performance.getEntriesByType('navigation')[0];
  const m = nav && decodeURIComponent(nav.name).toLowerCase().includes(String(needle).toLowerCase()) && q('meta[property="og:image"]');
  return (m && m.content) || '';
}
// «(3) CoolFinds (@x) | TikTok» → «CoolFinds»
const title = () => document.title.replace(/^\(\d+\+?\)\s*/, '').trim();

const AVATAR = {
  tiktok: ['[data-e2e="user-page"] [data-e2e="user-avatar"] img', '[data-e2e="user-page"] img[class*="Avatar"]', '[data-e2e="user-avatar"] img', '#main-content-others_homepage img'],
  youtube: ['yt-page-header-renderer yt-avatar-shape img', 'yt-page-header-renderer img', '#channel-header #avatar img', 'ytd-channel-name ~ #avatar img'],
  instagram: ['header img[alt*="profile" i]', 'header img', 'main img[alt*="profile" i]'],
  facebook: ['[role="main"] a[href*="photo"] svg image', '[role="main"] svg image', 'img[alt*="profile" i]'],
  pinterest: ['[data-test-id="profile-header"] img', '[data-test-id="gestalt-avatar-svg"] img', 'main img'],
};
const NAME = {
  tiktok: () => { const m = title().match(/^(.*?)\s*\(@/); return (m && m[1]) || text(q('[data-e2e="user-subtitle"]')); },
  youtube: () => text(q('yt-page-header-renderer h1')) || title().replace(/ - YouTube$/, ''),
  instagram: () => { const m = title().match(/^(.*?)\s*\(@/); return (m && m[1]) || text(q('header h2')); },
  facebook: () => text(q('[role="main"] h1')) || title().replace(/\s*[|\-–]\s*Facebook.*$/i, ''),
  pinterest: () => text(q('[data-test-id="profile-header"] h1, [data-test-id="profile-name"]')) || title().replace(/\s*[(|].*$/, ''),
};

function account(platform, a) {
  const thumbs = (AVATAR[platform] || []).map((s) => imgSrc(q(s))).filter(Boolean);
  let name = '';
  try { name = (NAME[platform] || (() => ''))(); } catch { /* the handle is enough */ }
  thumbs.push(ogImage(a.key));
  return Object.assign({ type: 'account', name, thumbs }, a);
}

const authorIn = (url) => { const m = String(url).match(/tiktok\.com\/(@[^/?]+)/); return m ? m[1] : ''; };
/* Whose post is this? The link to its owner's page, near a tile or in the open post. */
function profileLink(platform, href) {
  try {
    const u = new URL(href, location.origin);
    return accountOf(platform, u.href);
  } catch { return null; }
}
function near(el, platform, want) {
  const name = [], thumbs = [];
  for (let box = el, i = 0; box && i < 6; box = box.parentElement, i++) {
    // One step too far is the whole grid: somebody else's picture.
    if (i && box.querySelectorAll('a[href*="/video/"], a[href*="/photo/"], a#thumbnail').length > 3) break;
    for (const a of box.querySelectorAll('a[href]')) {
      const o = profileLink(platform, a.getAttribute('href'));
      if (!o || (want && o.key !== want.key)) continue;
      want = want || o;
      const t = text(a), im = imgSrc(q('img', a));
      if (t && t.length < 80) name.push(t);
      if (im) thumbs.push(im);
    }
    if (want && name.length && thumbs.length) break;
  }
  return want ? Object.assign({ type: 'account', name: (name[0] || '').replace(/^@/, ''), thumbs }, want) : null;
}

/** The account behind a tile, or null when the site does not say. */
function tileOwner(platform, card) {
  if (platform === 'tiktok') return accountOf('tiktok', 'https://www.tiktok.com/' + authorIn(card.url));
  if (platform === 'youtube') { const a = near(card.el, platform); return a && { key: a.key, url: a.url, handle: a.handle }; }
  return null;
}
const readTileOwner = (platform, card, o) => near(card.el, platform, o) || Object.assign({ type: 'account', name: '', thumbs: [] }, o);

/** The account behind the open post, or null. */
function openOwner(platform, cur) {
  if (platform === 'tiktok') return accountOf('tiktok', 'https://www.tiktok.com/' + authorIn(cur.url));
  const a = platform === 'youtube' ? q('ytd-watch-metadata ytd-channel-name a, ytd-reel-video-renderer[is-active] a[href^="/@"]')
    : platform === 'instagram' ? q('article header a[href^="/"], main header a[href^="/"]') : null;
  return a ? profileLink(platform, a.getAttribute('href')) : null;
}
function readOpenOwner(platform, o) {
  const PIC = { tiktok: ['[data-e2e="browse-user-avatar"] img', 'a[href*="/@"] [data-e2e*="avatar"] img'], youtube: ['ytd-watch-metadata #avatar img'], instagram: ['article header img', 'main header img'] };
  const NICK = { tiktok: '[data-e2e="browser-nickname"] span, [data-e2e="browse-nickname"]', youtube: 'ytd-watch-metadata ytd-channel-name a' };
  return Object.assign({ type: 'account', name: text(q(NICK[platform] || 'x-none')), thumbs: (PIC[platform] || []).map((s) => imgSrc(q(s))).filter(Boolean) }, o);
}

module.exports = { account, tileOwner, readTileOwner, openOwner, readOpenOwner };
