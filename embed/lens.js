/* Google Lens in one step: a throw-away local page puts the picture into a form
 * and submits it from Chrome itself, so Chrome lands on the results page. The
 * picture goes to Google only; the page is deleted a minute later. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { shell } = require('electron');
const { findChrome } = require('./chrome');

function lensPage(buffer, mime) {
  const type = /^image\/(png|jpeg|webp|gif)$/.test(mime) ? mime : 'image/jpeg';
  return `<!doctype html><meta charset="utf-8"><title>بحث بالصورة…</title>
<body dir="rtl" style="font-family:sans-serif;text-align:center;padding-top:30vh">بنبحث بالصورة…
<form method="post" enctype="multipart/form-data"><input type="file" name="encoded_image" hidden></form>
<script>
const bytes = Uint8Array.from(atob('${buffer.toString('base64')}'), (c) => c.charCodeAt(0));
const data = new DataTransfer();
data.items.add(new File([bytes], 'image.${type.split('/')[1]}', { type: '${type}' }));
const form = document.forms[0];
form.encoded_image.files = data.files;
form.action = 'https://lens.google.com/v3/upload?ep=ccm&hl=ar&st=' + Date.now();
form.submit();
</script>`;
}

async function searchByImage(buffer, mime) {
  const file = path.join(os.tmpdir(), `mediagrab-lens-${Date.now()}.html`);
  fs.writeFileSync(file, lensPage(buffer, mime), 'utf8');
  setTimeout(() => fs.rm(file, { force: true }, (e) => { if (e) console.warn('[lens] cleanup', e.message); }), 60000);
  const chrome = findChrome();
  if (!chrome) {
    const error = await shell.openPath(file);
    return { success: !error, chrome: false, error };
  }
  const child = spawn(chrome, [pathToFileURL(file).href], { detached: true, stdio: 'ignore' });
  child.on('error', (e) => console.warn('[lens] chrome', e.message));
  child.unref();
  return { success: true, chrome: true };
}

module.exports = { searchByImage, lensPage };
