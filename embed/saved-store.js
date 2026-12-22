'use strict';

/**
 * «المحفوظات»: accounts and videos kept under a product name.
 *
 * One JSON file on this machine (userData/data/saved/saved.json). MediaGrab has
 * no accounts or sync, so this is the only copy: every write goes to a temp file,
 * is flushed to disk, and only then takes the place of the old one, which stays
 * beside it as saved.json.bak.
 *
 *   products [{ id, name, createdAt, usedAt, folder: { base, sub } | null }]
 *   items    [{ id, type: 'account'|'video', platform, key, url, name, handle,
 *               author, thumb, links: { [productId]: { at, note } } }]
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u200e\u200f\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// «أكواب» and «اكواب», «حقيبة» and «حقيبه» are the same product to a person.
function fold(s) {
  return clip(s, 300).toLowerCase().replace(/[\u064b-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
}

const folderPath = (f) => (f && f.sub ? path.join(f.base || '', ...String(f.sub).split('/')) : '');
const samePath = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
function dirExists(p) {
  if (!p) return false;
  const long = process.platform === 'win32' && !p.startsWith('\\\\') ? '\\\\?\\' + p : p;
  try { return fs.statSync(long).isDirectory(); } catch { return false; }
}

function createStore(dir) {
  const file = path.join(dir, 'saved.json');
  const bak = file + '.bak';
  let data = null;

  function readFile(p) {
    let text;
    try { text = fs.readFileSync(p, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    try {
      const d = JSON.parse(text);
      if (Array.isArray(d.products) && Array.isArray(d.items)) return d;
    } catch (e) { console.error('[saved] unreadable', p, e.message); }
    // Never write over something we could not read: put it aside.
    try { fs.renameSync(p, `${p}.broken-${Date.now()}`); } catch (e) { console.error('[saved] set aside', e.message); }
    return null;
  }

  function load() {
    if (!data) data = readFile(file) || readFile(bak) || { v: 1, products: [], items: [] };
    return data;
  }

  function persist(next) {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp';
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeSync(fd, JSON.stringify(next)); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    if (fs.existsSync(file)) fs.copyFileSync(file, bak);
    // An antivirus scan can hold the file for a moment.
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, file); return; } catch (e) {
        if (i >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60);
      }
    }
  }

  // The change counts only once it is on disk; a failed write leaves memory as it was.
  function change(fn) {
    const next = structuredClone(load());
    const out = fn(next);
    persist(next);
    data = next;
    return out;
  }

  const product = (d, id) => {
    const p = d.products.find((x) => x.id === id);
    if (!p) throw new Error('product gone');
    return p;
  };
  const byName = (d, name) => d.products.find((p) => fold(p.name) === fold(name));
  const dropOrphans = (d) => { d.items = d.items.filter((it) => Object.keys(it.links).length); };

  function findOrCreate(d, ref) {
    if (ref && ref.id) return product(d, ref.id);
    const name = clip(ref && ref.name, 120);
    if (!name) throw new Error('no name');
    let p = byName(d, name);
    if (!p) {
      p = { id: 'p' + crypto.randomBytes(6).toString('hex'), name, createdAt: Date.now(), usedAt: 0, folder: null };
      d.products.push(p);
    }
    return p;
  }

  // The folder on the bar belongs to the first product saved from it, so next time it is the one offered.
  function adoptFolder(d, p, folder) {
    const full = folderPath(folder);
    if (!full || d.products.some((x) => samePath(folderPath(x.folder), full))) return;
    if (!p.folder || !dirExists(folderPath(p.folder))) p.folder = { base: folder.base || '', sub: folder.sub };
  }

  const itemId = (it) => `${it.platform}:${it.type}:${it.key}`;

  function add(raw, ref, folder) {
    return change((d) => {
      const p = findOrCreate(d, ref);
      const id = itemId(raw);
      let it = d.items.find((x) => x.id === id);
      if (!it) {
        it = { id, type: raw.type === 'account' ? 'account' : 'video', platform: raw.platform, key: String(raw.key), thumb: '', links: {} };
        d.items.push(it);
      }
      it.url = raw.url;
      for (const k of ['name', 'handle', 'author']) it[k] = clip(raw[k], 300) || it[k] || '';
      if (!it.links[p.id]) it.links[p.id] = { at: Date.now(), note: '' };
      p.usedAt = Date.now();
      adoptFolder(d, p, folder);
      return { id, productId: p.id };
    });
  }

  /* Everything that takes something away returns what it took, for «رجّعه». */
  const snap = (d, pred) => structuredClone(d.items.filter(pred));

  function unlink(id, pid) {
    return change((d) => {
      const items = snap(d, (x) => x.id === id);
      const it = d.items.find((x) => x.id === id);
      if (it) { if (pid) delete it.links[pid]; else it.links = {}; }
      dropOrphans(d);
      return { products: [], items };
    });
  }

  function removeProduct(pid) {
    return change((d) => {
      const products = structuredClone(d.products.filter((p) => p.id === pid));
      const items = snap(d, (x) => x.links[pid]);
      for (const it of items) it.links = { [pid]: it.links[pid] };
      d.products = d.products.filter((p) => p.id !== pid);
      for (const it of d.items) delete it.links[pid];
      dropOrphans(d);
      return { products, items };
    });
  }

  function move(id, from, ref) {
    return change((d) => {
      const it = d.items.find((x) => x.id === id);
      if (!it) throw new Error('item gone');
      const known = d.products.length;
      const to = findOrCreate(d, ref);
      const items = snap(d, (x) => x.id === id);
      if (to.id === from) return { products: [], items: [], to: to.id };
      const was = it.links[from] || { at: Date.now(), note: '' };
      const had = !!it.links[to.id];
      delete it.links[from];
      if (!had) it.links[to.id] = was;
      to.usedAt = Date.now();
      return { products: [], items, to: to.id, cut: had ? [] : [[id, to.id]], made: d.products.length > known ? to.id : '' };
    });
  }

  function restore(took) {
    return change((d) => {
      for (const p of took.products || []) if (!d.products.some((x) => x.id === p.id)) d.products.push(p);
      for (const old of took.items || []) {
        const now = d.items.find((x) => x.id === old.id);
        if (now) now.links = Object.assign({}, old.links, now.links); else d.items.push(old);
      }
      for (const [id, pid] of took.cut || []) { const it = d.items.find((x) => x.id === id); if (it) delete it.links[pid]; }
      if (took.made && !d.items.some((x) => x.links[took.made])) d.products = d.products.filter((p) => p.id !== took.made);
      dropOrphans(d);
    });
  }

  function rename(pid, name) {
    return change((d) => {
      const p = product(d, pid);
      const clean = clip(name, 120);
      if (!clean) return { ok: false };
      const other = byName(d, clean);
      if (other && other.id !== pid) return { ok: false, dup: true };
      p.name = clean;
      return { ok: true };
    });
  }

  function note(id, pid, text) {
    return change((d) => {
      const it = d.items.find((x) => x.id === id);
      if (it && it.links[pid]) it.links[pid].note = clip(text, 300);
    });
  }

  function setThumb(id, name) {
    return change((d) => { const it = d.items.find((x) => x.id === id); if (it) it.thumb = name; });
  }

  function setName(id, name) {
    return change((d) => { const it = d.items.find((x) => x.id === id); if (it) it.name = clip(name, 300); });
  }

  // Most recently used first: what the picker and the cards both show.
  function products() {
    const d = load();
    return d.products.slice().sort((a, b) => (b.usedAt || b.createdAt) - (a.usedAt || a.createdAt)).map((p) => {
      const mine = d.items.filter((it) => it.links[p.id]);
      return {
        id: p.id, name: p.name, sub: (p.folder && p.folder.sub) || '', base: (p.folder && p.folder.base) || '',
        accounts: mine.filter((it) => it.type === 'account').length,
        videos: mine.filter((it) => it.type === 'video').length,
      };
    });
  }

  return {
    load, products, add, unlink, removeProduct, move, restore, rename, note, setThumb, setName, itemId,
    list: () => ({ products: products().map((p) => Object.assign(p, { folderExists: dirExists(folderPath(p)) })), items: load().items }),
    item: (id) => load().items.find((x) => x.id === id) || null,
    ids: () => load().items.map((x) => x.id),
    productFolder: (pid) => folderPath((load().products.find((x) => x.id === pid) || {}).folder),
    forFolder: (folder) => {
      const full = folderPath(folder);
      const p = full && load().products.find((x) => samePath(folderPath(x.folder), full) || fold(x.name) === fold(path.basename(full)));
      return p ? p.id : '';
    },
  };
}

module.exports = { createStore, fold };
