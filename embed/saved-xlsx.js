'use strict';

/** «المحفوظات» as an Excel sheet: right-to-left, our teal header, live counts, clickable links. */

const zlib = require('zlib');

const x = (s) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function zip(files) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), raw = Buffer.from(text, 'utf8'), z = zlib.deflateRawSync(raw);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(zlib.crc32(raw), 14); h.writeUInt32LE(z.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
    parts.push(h, n, z); dir.push(c, n);
    at += 30 + n.length + z.length;
  }
  const cd = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
}

const COLS = [['المنتج', 34], ['النوع', 11], ['الاسم', 44], ['الحساب', 26], ['الموقع', 22], ['الملاحظة', 34], ['اتحفظ يوم', 14], ['اللينك', 62]];
const HEAD = 4; // the row the column titles sit on
const T = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/** rows: [{ product, type, name, account, site, note, at, url }] */
function savedSheet(rows) {
  const last = HEAD + Math.max(rows.length, 1);
  const cell = (c, r, v, s) => `<c r="${c}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`;
  const day = (t) => { const d = new Date(t); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5) + 25569; };
  const count = (what) => (what ? `COUNTIF(B${HEAD + 1}:B${last},"${what}")` : `SUBTOTAL(103,A${HEAD + 1}:A${last})`);
  const num = (c, v, f, s) => `<c r="${c}2" s="${s}"><f>${x(f)}</f><v>${v}</v></c>`;
  const n = (t) => rows.filter((r) => r.type === t).length;
  const body = rows.map((r, i) => {
    const k = HEAD + 1 + i, s = i % 2 ? 1 : 0;
    return `<row r="${k}" ht="22" customHeight="1">` + cell('A', k, r.product, 3 + s) + cell('B', k, r.type, 3 + s) + cell('C', k, r.name, 3 + s) + cell('D', k, r.account, 3 + s)
      + cell('E', k, r.site, 3 + s) + cell('F', k, r.note, 3 + s) + `<c r="G${k}" s="${5 + s}"><v>${day(r.at)}</v></c>` + cell('H', k, r.url, 7 + s) + '</row>';
  }).join('');
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet ${T} xmlns:r="${REL}"><sheetViews><sheetView rightToLeft="1" showGridLines="0" workbookViewId="0"><pane ySplit="${HEAD}" topLeftCell="A${HEAD + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    + `<cols>${COLS.map(([, w], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>`
    + `<row r="1" ht="34" customHeight="1">${cell('A', 1, 'MediaGrab · المحفوظات', 1)}</row>`
    + `<row r="2" ht="22" customHeight="1">${cell('A', 2, 'حسابات', 9)}${num('B', n('حساب'), count('حساب'), 10)}${cell('C', 2, 'فيديوهات', 9)}${num('D', n('فيديو'), count('فيديو'), 10)}${cell('E', 2, 'الظاهر دلوقتي', 9)}${num('F', rows.length, count(), 10)}</row>`
    + `<row r="${HEAD}" ht="26" customHeight="1">${COLS.map(([t], i) => cell('ABCDEFGH'[i], HEAD, t, 2)).join('')}</row>${body}</sheetData>`
    + `<autoFilter ref="A${HEAD}:H${last}"/>`
    + (rows.length ? `<hyperlinks>${rows.map((_, i) => `<hyperlink ref="H${HEAD + 1 + i}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : '')
    + '<pageSetup orientation="landscape" fitToHeight="0"/></worksheet>';
  const font = (sz, color, extra = '') => `<font>${extra}<sz val="${sz}"/><color rgb="FF${color}"/><name val="Segoe UI"/></font>`;
  const fill = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
  const xf = (f, bg, b, nf, al) => `<xf numFmtId="${nf}" fontId="${f}" fillId="${bg}" borderId="${b}" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" ${al}/></xf>`;
  const R = 'horizontal="right"', C = 'horizontal="center"', L = 'horizontal="left" readingOrder="1"';
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet ${T}><numFmts count="1"><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/></numFmts>`
    + `<fonts count="6">${font(11, '17161A')}${font(16, '087269', '<b/>')}${font(11, 'FFFFFF', '<b/>')}${font(11, '075E57', '<u/>')}${font(10, '6B6771')}${font(12, '17161A', '<b/>')}</fonts>`
    + `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fill('087269')}${fill('F6F5F1')}${fill('FFFFFF')}</fills>`
    + '<borders count="2"><border/><border><left/><right/><top/><bottom style="thin"><color rgb="FFE7E4DD"/></bottom><diagonal/></border></borders>'
    + `<cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="11">${xf(0, 0, 0, 0, R)}${xf(1, 0, 0, 0, R)}${xf(2, 2, 0, 0, C)}${xf(0, 4, 1, 0, R)}${xf(0, 3, 1, 0, R)}${xf(0, 4, 1, 170, C)}${xf(0, 3, 1, 170, C)}${xf(3, 4, 1, 0, L)}${xf(3, 3, 1, 0, L)}${xf(4, 0, 0, 0, 'horizontal="left"')}${xf(5, 0, 0, 0, R)}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', pk = 'http://schemas.openxmlformats.org/package/2006';
  return zip([
    ['[Content_Types].xml', `${head}<Types xmlns="${pk}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="${pk}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${head}<workbook ${T} xmlns:r="${REL}"><sheets><sheet name="المحفوظات" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${head}<Relationships xmlns="${pk}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', styles],
    ['xl/worksheets/sheet1.xml', sheet],
    ['xl/worksheets/_rels/sheet1.xml.rels', `${head}<Relationships xmlns="${pk}/relationships">${rows.map((r, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/hyperlink" Target="${x(r.url)}" TargetMode="External"/>`).join('')}</Relationships>`],
  ]);
}

module.exports = { savedSheet };
