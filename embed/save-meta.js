'use strict';

/**
 * Name and picture of what is on screen, read off the site's own page. Best
 * effort by design: the link is what matters, so anything missing stays empty.
 */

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
const ytThumb = (platform, key) => (platform === 'youtube' ? ['https://i.ytimg.com/vi/' + key + '/hqdefault.jpg'] : []);
// TikTok: «caption created by CoolFinds with X's original sound»
const caption = (alt) => String(alt || '').replace(/\s+created by .+ with .+$/i, '').trim();

/** A tile in a grid. `owner` = the account whose page this is, if it is one. */
function tile(platform, card, owner) {
  const box = card.el.closest('ytd-rich-item-renderer,ytd-video-renderer,ytd-grid-video-renderer,yt-lockup-view-model,ytm-shorts-lockup-view-model') || card.el;
  const img = q('img', card.el);
  const name = platform === 'youtube' ? text(q('#video-title, h3', box)) : caption(img && img.alt);
  const author = authorIn(card.url) || (platform === 'youtube' ? text(q('ytd-channel-name a, #channel-name', box) || q('a[href^="/@"]:not(:empty)', box)) : '') || (owner && owner.handle) || '';
  return { type: 'video', key: String(card.id), url: card.url, name, author, thumbs: [imgSrc(img), ...ytThumb(platform, card.id)] };
}

/** The one post that is open. */
function open(platform, cur) {
  let name = '', author = authorIn(cur.url);
  if (platform === 'youtube') {
    name = text(q('ytd-watch-metadata h1')) || title().replace(/ - YouTube$/, '');
    author = text(q('ytd-watch-metadata ytd-channel-name a')) || text(q('ytd-reel-video-renderer[is-active] ytd-channel-name a'));
  } else if (platform === 'tiktok') {
    name = text(q('[data-e2e="browse-video-desc"], [data-e2e="video-desc"]')) || title().replace(/\s*\|\s*TikTok$/, '');
  } else {
    name = title().replace(/\s*[|\-–•]\s*(Facebook|Instagram|Pinterest).*$/i, '');
    if (platform === 'instagram') { const a = q('article header a[href^="/"], main header a[href^="/"]'); if (a) author = '@' + a.getAttribute('href').split('/')[1]; }
  }
  const grid = q('a[href*="' + CSS.escape(String(cur.id)) + '"] img');
  const video = q('video[poster]');
  return { type: 'video', key: String(cur.id), url: cur.url, name, author, thumbs: [imgSrc(grid), (video && video.poster) || '', ...ytThumb(platform, cur.id), ogImage(cur.id)] };
}

module.exports = { account, tile, open };
