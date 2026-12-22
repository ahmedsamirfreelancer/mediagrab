'use strict';

/**
 * «المحفوظات», the Electron side: the saved:* channels the main window and the
 * site windows use, the local copy of each picture, and the Excel export.
 * The data itself is embed/saved-store.js.
 */

const { app, ipcMain, session, dialog, shell, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createStore } = require('./saved-store');
const { accountOf, onSite } = require('./saved-links');
const { savedSheet } = require('./saved-xlsx');

const SITE = { tiktok: 'تيك توك', youtube: 'يوتيوب', instagram: 'إنستجرام', facebook: 'فيسبوك', pinterest: 'بنترست', adlibrary: 'إعلانات فيسبوك', tiktokads: 'إعلانات تيك توك' };
const EXT = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/avif': '.avif', 'image/gif': '.gif' };

let store = null;
const undo = new Map(); // what was taken away, by number, until the app closes

/** cfg: { getMainWin, platforms, senderPlatform(evt), base() } */
function registerSaved(cfg) {
  const dir = path.join(app.getPath('userData'), 'data', 'saved');
  const thumbs = path.join(dir, 'thumbs');
  store = createStore(dir);
  bringIn(app.getPath('userData') + '-import', thumbs);
  sweepThumbs(thumbs);

  const tell = () => { for (const w of webContents.getAllWebContents()) if (!w.isDestroyed()) w.send('saved:changed'); };
  const on = (name, fn) => ipcMain.handle('saved:' + name, async (evt, ...a) => {
    try { return Object.assign({ ok: true }, await fn(evt, ...a)); } catch (e) {
      console.error('[saved]', name, e.message);
      return { ok: false, error: e.message };
    }
  });
  const taking = (fn) => (_e, ...a) => { const took = fn(...a), n = undo.size + 1; undo.set(n, took); tell(); return { undo: n, to: took.to }; };
  const folderOf = (sub) => (typeof sub === 'string' && sub.trim() ? { base: cfg.base() || '', sub: sub.trim().slice(0, 300) } : null);

  // What a site window sends is read off somebody else's page: keep only a link that belongs to that site.
  function clean(platform, raw) {
    const r = raw || {};
    if (r.type === 'account') {
      const a = accountOf(platform, r.url);
      if (!a) throw new Error('not an account');
      return Object.assign({ type: 'account', platform, name: r.name }, a);
    }
    if (!r.key || !onSite(platform, r.url)) throw new Error('not a video');
    return { type: 'video', platform, key: String(r.key).slice(0, 100), url: String(r.url).slice(0, 600), name: r.name, handle: r.handle, author: r.author };
  }

  // Site pictures sit behind addresses that expire, so a copy is kept beside the data.
  async function keepThumb(id, urls, ses) {
    for (const u of (Array.isArray(urls) ? urls : []).slice(0, 4)) {
      if (!/^https:\/\//i.test(u || '')) continue;
      try {
        const r = await ses.fetch(u, { signal: AbortSignal.timeout(15000) });
        const ext = EXT[(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
        if (!r.ok || !ext) continue;
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 200 || buf.length > 6e6) continue;
        const name = crypto.createHash('sha1').update(id).digest('hex').slice(0, 20) + ext;
        fs.mkdirSync(thumbs, { recursive: true });
        fs.writeFileSync(path.join(thumbs, name + '.tmp'), buf);
        fs.renameSync(path.join(thumbs, name + '.tmp'), path.join(thumbs, name));
        store.setThumb(id, name);
        tell();
        return;
      } catch (e) { console.warn('[saved] picture', e.message); }
    }
  }

  /* ── site windows ── */
  on('ids', () => ({ ids: store.ids() }));
  on('picker', (evt, raw, folder) => {
    const platform = cfg.senderPlatform(evt);
    const it = raw ? store.item(`${platform}:${raw.type}:${raw.key}`) : null;
    const f = folderOf(folder);
    return { products: store.products(), offer: store.forFolder(f), folderName: f ? f.sub.split('/').pop() : '', linked: it ? Object.keys(it.links) : [] };
  });
  on('add', (evt, raw, ref, folder) => {
    const item = clean(cfg.senderPlatform(evt), raw);
    const r = store.add(item, ref, folderOf(folder));
    tell();
    if (!store.item(r.id).thumb) keepThumb(r.id, raw.thumbs, evt.sender.session);
    return r;
  });
  // Saved earlier without a name or a picture (offline, page still loading): the page being open again is the chance to get them.
  on('picture', (evt, raw) => {
    const it = store.item(`${cfg.senderPlatform(evt)}:${raw && raw.type}:${raw && raw.key}`);
    if (it && !it.name && raw.name) { store.setName(it.id, raw.name); tell(); }
    if (it && !it.thumb) keepThumb(it.id, raw.thumbs, evt.sender.session);
  });
  on('drop', (evt, raw, pid) => { store.unlink(`${cfg.senderPlatform(evt)}:${raw.type}:${raw.key}`, pid); tell(); });

  /* ── the app's own screen ── */
  on('list', () => store.list());
  on('unlink', taking((id, pid) => store.unlink(id, pid)));
  on('move', taking((id, from, ref) => store.move(id, from, ref)));
  on('removeProduct', taking((pid) => store.removeProduct(pid)));
  on('undo', (_e, n) => { const took = undo.get(n); if (took) { store.restore(took); undo.set(n, null); tell(); } });
  on('rename', (_e, pid, name) => { const r = store.rename(pid, name); tell(); return r; });
  on('note', (_e, id, pid, text) => { store.note(id, pid, text); tell(); });
  on('openFolder', async (_e, pid) => {
    const p = store.productFolder(pid);
    const err = p ? await shell.openPath(p) : 'no folder';
    return { ok: !err };
  });
  on('export', async () => {
    const d = new Date(), two = (n) => String(n).padStart(2, '0');
    const r = await dialog.showSaveDialog(cfg.getMainWin() || undefined, {
      title: 'احفظ شيت المحفوظات',
      defaultPath: path.join(app.getPath('downloads'), `محفوظات MediaGrab ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.xlsx`),
      filters: [{ name: 'Excel', extensions: ['xlsx'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    fs.writeFileSync(r.filePath, savedSheet(sheetRows()));
    return { path: r.filePath };
  });

}

function sheetRows() {
  const { products, items } = store.list();
  const rows = [];
  for (const p of products) {
    const mine = items.filter((it) => it.links[p.id]).sort((a, b) => (a.type === b.type ? b.links[p.id].at - a.links[p.id].at : a.type === 'account' ? -1 : 1));
    for (const it of mine) {
      rows.push({
        product: p.name, type: it.type === 'account' ? 'حساب' : 'فيديو', name: it.name || it.handle || it.author || '', account: it.type === 'account' ? it.handle : it.author,
        site: SITE[it.platform] || it.platform, note: it.links[p.id].note, at: it.links[p.id].at, url: it.url,
      });
    }
  }
  return rows;
}

// A saved.json left beside our folder (MediaGrab-import, with its thumbs) is added to what is here, once, at start.
function bringIn(from, thumbs) {
  const file = path.join(from, 'saved.json');
  if (!fs.existsSync(file)) return;
  try {
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const it of d.items) {
      if (!onSite(it.platform, it.url)) continue;
      for (const [pid, link] of Object.entries(it.links)) {
        const p = d.products.find((x) => x.id === pid);
        const r = store.add(it, { name: p.name }, p.folder);
        if (link.note) store.note(r.id, r.productId, link.note);
      }
      const pic = path.basename(it.thumb || '');
      if (!pic || !fs.existsSync(path.join(from, 'thumbs', pic))) continue;
      fs.mkdirSync(thumbs, { recursive: true });
      fs.copyFileSync(path.join(from, 'thumbs', pic), path.join(thumbs, pic));
      store.setThumb(store.itemId(it), pic);
    }
    fs.renameSync(file, file + '.done');
  } catch (e) { console.error('[saved] import', e.message); }
}

// Pictures of things removed in an earlier run (undo has passed by now).
function sweepThumbs(dir) {
  try {
    const keep = new Set(store.load().items.map((x) => x.thumb));
    if (!keep.size) return;
    for (const f of fs.readdirSync(dir)) if (!keep.has(f)) fs.unlinkSync(path.join(dir, f));
  } catch (e) { if (e.code !== 'ENOENT') console.warn('[saved] sweep', e.message); }
}

module.exports = { registerSaved };
