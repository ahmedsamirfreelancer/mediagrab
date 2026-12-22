'use strict';

/**
 * Whose page is this? Turns the address of a site window into the account it
 * shows, with one clean link that keeps working after tracking parameters and
 * signed picture addresses expire. Pure: no DOM, no Electron.
 */

const SITES = {
  tiktok: ['tiktok.com'],
  tiktokads: ['tiktok.com'],
  youtube: ['youtube.com', 'youtu.be'],
  instagram: ['instagram.com'],
  facebook: ['facebook.com', 'fb.watch'],
  adlibrary: ['facebook.com'],
  pinterest: ['pinterest.com'],
};

// First path words that are the site's own pages, not somebody's account.
const OWN = {
  instagram: /^(explore|reels?|p|tv|stories|accounts|direct|about|legal|developer|web|challenge|emails|session|api|graphql|your_activity|notifications|ar)$/i,
  facebook: /^(watch|reel|reels|videos?|share|groups|events|marketplace|gaming|login|login\.php|recover|help|policies|privacy|settings|search|hashtag|ads|business|photo|photo\.php|photos|story\.php|permalink\.php|stories|messages|notifications|friends|bookmarks|home\.php|public|pages|dialog|checkpoint|saved|live|sharer|sharer\.php|l\.php|plugins|legal|about|media|games|memories|feeds|menu|composer|me|r\.php|reg|cookie|careers|games|fundraisers|lite|mobile|directory)$/i,
  pinterest: /^(pin|search|ideas|today|login|signup|settings|business|_|about|explore|topics|resource|password|convert|videos|shopping|email|news_hub|homefeed|pin-builder|pin-creation-tool|categories|source|oauth|secure|_tools|categories|website|download)$/i,
};

const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

function onSite(platform, url) {
  try {
    const u = new URL(String(url));
    const h = u.hostname.toLowerCase();
    return u.protocol === 'https:' && (SITES[platform] || []).some((d) => h === d || h.endsWith('.' + d) || (platform === 'pinterest' && /(^|\.)pinterest\.[a-z.]{2,7}$/.test(h)));
  } catch { return false; }
}

/** → { key, url, handle } or null when the page is not an account. */
function accountOf(platform, href) {
  if (!onSite(platform, href)) return null;
  const u = new URL(href);
  const seg = u.pathname.split('/').filter(Boolean).map(dec);
  const first = seg[0] || '';
  switch (platform) {
    case 'tiktok': {
      if (!/^@[^/]+$/.test(first) || seg.length > 1) return null;
      return { key: first.slice(1).toLowerCase(), url: 'https://www.tiktok.com/' + first, handle: first };
    }
    case 'youtube': {
      if (/^@./.test(first)) return { key: first.toLowerCase(), url: 'https://www.youtube.com/' + encodeURI(first), handle: first };
      if (/^(channel|c|user)$/.test(first) && seg[1]) {
        const p = first + '/' + seg[1];
        return { key: first === 'channel' ? p : p.toLowerCase(), url: 'https://www.youtube.com/' + encodeURI(p), handle: first === 'channel' ? '' : seg[1] };
      }
      return null;
    }
    case 'instagram': {
      if (!/^[\w.]{1,30}$/.test(first) || OWN.instagram.test(first)) return null;
      if (seg[1] && !/^(reels|tagged|reposts)$/i.test(seg[1])) return null;
      return { key: first.toLowerCase(), url: `https://www.instagram.com/${first}/`, handle: '@' + first };
    }
    case 'facebook': {
      if (first === 'profile.php') {
        const id = u.searchParams.get('id');
        return /^\d+$/.test(id || '') ? { key: id, url: 'https://www.facebook.com/profile.php?id=' + id, handle: '' } : null;
      }
      if (first === 'people' && /^\d+$/.test(seg[2] || '')) return { key: seg[2], url: 'https://www.facebook.com/profile.php?id=' + seg[2], handle: '' };
      if (!/^[\p{L}\p{N}.\-]{2,}$/u.test(first) || OWN.facebook.test(first)) return null;
      if (seg[1] && !/^(videos|reels|photos|about|posts|mentions|followers)(_|$)/i.test(seg[1])) return null;
      if (seg[2]) return null; // one post of theirs
      return { key: first.toLowerCase(), url: 'https://www.facebook.com/' + encodeURIComponent(first), handle: '@' + first };
    }
    case 'pinterest': {
      if (!/^[\w-]{3,}$/.test(first) || OWN.pinterest.test(first)) return null;
      if (seg.length > 1 && !/^_/.test(seg[1])) return null; // a board, not the account
      return { key: first.toLowerCase(), url: `https://www.pinterest.com/${first}/`, handle: '@' + first };
    }
    case 'adlibrary': {
      const id = u.searchParams.get('view_all_page_id');
      if (!/^\d+$/.test(id || '')) return null;
      return { key: id, url: `https://www.facebook.com/ads/library/?active_status=all&ad_type=all&country=ALL&media_type=all&search_type=page&view_all_page_id=${id}`, handle: '' };
    }
    default: return null;
  }
}

module.exports = { accountOf, onSite };
