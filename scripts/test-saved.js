// node scripts/test-saved.js : links + store, in a throwaway folder.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { accountOf } = require('../embed/saved-links');
const { createStore } = require('../embed/saved-store');

const A = (p, u) => (accountOf(p, u) || {}).url || null;
for (const [p, u, want] of [
  ['tiktok', 'https://www.tiktok.com/@worthingdembitzer15?_t=x&_r=1', 'https://www.tiktok.com/@worthingdembitzer15'],
  ['tiktok', 'https://www.tiktok.com/@a.b/video/123', null],
  ['tiktok', 'https://www.tiktok.com/search/video?q=x', null],
  ['tiktok', 'https://evil.com/@a', null],
  ['youtube', 'https://www.youtube.com/@MrBeast/videos', 'https://www.youtube.com/@MrBeast'],
  ['youtube', 'https://www.youtube.com/channel/UCabc/shorts', 'https://www.youtube.com/channel/UCabc'],
  ['youtube', 'https://www.youtube.com/results?search_query=x', null],
  ['instagram', 'https://www.instagram.com/nike/reels/', 'https://www.instagram.com/nike/'],
  ['instagram', 'https://www.instagram.com/explore/search/keyword/?q=x', null],
  ['instagram', 'https://www.instagram.com/reel/abc/', null],
  ['facebook', 'https://m.facebook.com/profile.php?id=42&x=1', 'https://www.facebook.com/profile.php?id=42'],
  ['facebook', 'https://www.facebook.com/nike/videos', 'https://www.facebook.com/nike'],
  ['facebook', 'https://www.facebook.com/nike/videos/123', null],
  ['facebook', 'https://www.facebook.com/watch/search/?query=x', null],
  ['pinterest', 'https://eg.pinterest.com/nike/_created/', 'https://www.pinterest.com/nike/'],
  ['pinterest', 'https://www.pinterest.com/search/pins/?q=x', null],
  ['pinterest', 'https://www.pinterest.com/pin/123/', null],
]) assert.strictEqual(A(p, u), want, `${p} ${u}`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-saved-'));
const base = path.join(dir, 'dl'), real = 'حامل';
fs.mkdirSync(path.join(base, real), { recursive: true });
let s = createStore(path.join(dir, 's'));
const acc = (k) => ({ type: 'account', platform: 'tiktok', key: k, url: 'https://www.tiktok.com/@' + k, name: k, handle: '@' + k });
const one = s.add(acc('x'), { name: 'حامل الأكواب' }, { base, sub: real });
assert.strictEqual(s.add(acc('x'), { name: 'حامل الاكواب' }, null).productId, one.productId, 'same name, same product');
assert.strictEqual(s.load().items.length, 1);
assert.strictEqual(s.forFolder({ base, sub: real }), one.productId, 'folder leads to its product');
const two = s.add(acc('x'), { name: 'منتج تاني' }, { base, sub: real });
assert.strictEqual(s.forFolder({ base, sub: real }), one.productId, 'the folder keeps its first product');
s.note(one.id, one.productId, 'هوك حلو');
assert.ok(s.rename(two.productId, 'حامل الاكواب').dup);
let took = s.removeProduct(one.productId);
assert.strictEqual(s.load().items.length, 1, 'still under the other product');
s.restore(took);
assert.strictEqual(s.item(one.id).links[one.productId].note, 'هوك حلو');
took = s.move(one.id, one.productId, { name: 'تالت' });
assert.ok(!s.item(one.id).links[one.productId] && s.item(one.id).links[took.to].note === 'هوك حلو');
s.restore(took);
assert.strictEqual(s.load().products.length, 2, 'undoing a move takes its new product away');
assert.deepStrictEqual(Object.keys(s.item(one.id).links).sort(), [one.productId, two.productId].sort());
took = s.unlink(one.id);
assert.strictEqual(s.load().items.length, 0);
s.restore(took);
// survives a restart, a torn file, and a missing one
const f = path.join(dir, 's', 'saved.json');
assert.strictEqual(createStore(path.join(dir, 's')).load().items.length, 1);
fs.writeFileSync(f, '{"products":[{"id');
s = createStore(path.join(dir, 's'));
assert.strictEqual(s.load().products.length, 2, 'falls back to the copy');
s.add(acc('y'), { id: one.productId }, null);
assert.ok(fs.readdirSync(path.join(dir, 's')).some((n) => /broken/.test(n)), 'the torn file is kept aside');
fs.rmSync(f); 
assert.ok(createStore(path.join(dir, 's')).load().products.length === 2);
// a write that fails changes nothing
const before = JSON.stringify(s.load()), open = fs.openSync;
fs.openSync = () => { throw new Error('disk full'); };
assert.throws(() => s.add(acc('z'), { name: 'q' }, null));
fs.openSync = open;
assert.strictEqual(JSON.stringify(s.load()), before);
fs.rmSync(dir, { recursive: true, force: true });
console.log('saved: ok');
