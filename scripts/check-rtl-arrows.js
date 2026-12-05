// Fails the release when an arrow points the wrong way in this RTL UI:
// «السابق» points right (→), «التالي» points left (←), and no ‹ › characters
// (the bidi algorithm mirrors them).
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const files = [
  ...fs.readdirSync(root).filter((f) => /^(preload-.*|main)\.js$/.test(f)),
  ...['server/public', 'embed', 'android-app/www-shim']
    .flatMap((d) => fs.readdirSync(path.join(root, d)).map((f) => `${d}/${f}`))
    .filter((f) => /\.(js|html|css)$/.test(f)),
];
const BAD = [/[‹›❮❯]|&[lr]saquo;/, /(⬅|←)\s*السابق|السابق\s*(⬅|←)/, /(➡|→)\s*التالي|التالي\s*(➡|→)/];

const hits = files.flatMap((f) => fs.readFileSync(path.join(root, f), 'utf8').split('\n')
  .map((line, i) => (BAD.some((re) => re.test(line)) ? `${f}:${i + 1}: ${line.trim()}` : null))
  .filter(Boolean));

if (hits.length) {
  console.error(`RTL arrows are reversed:\n${hits.join('\n')}`);
  process.exit(1);
}
console.log(`RTL arrows ok (${files.length} files)`);
