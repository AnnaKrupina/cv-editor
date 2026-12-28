// The Word file: the same page as the PDF, but every line is ordinary text that can be edited. Sizes, colours and distances
// are measured on the sheet; one table with two cells holds the columns, the dark column and the lines are drawn behind it.
import pako from 'pako';
import { A4, FACES, bytes } from './pdf.js';

const PT = 0.75, EMU = 12700;
const GAP = 0.9; // gaps between entries a little tighter than on the sheet: spare room before a second page
const ROOM = 9; // points a line may grow past the column before Word breaks it elsewhere than the sheet does
const xml = (s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (css) => css.match(/[\d.]+/g).slice(0, 3).map((v) => Math.round(+v).toString(16).padStart(2, '0')).join('').toUpperCase();
const SERIF = 'CV Serif'; // the name and the headings
const NAME = 'Figtree CV'; // the sheet's own typeface travels inside the file
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/* ---------- zip ---------- */
const TABLE = Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = -1; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function zip(files) {
  const parts = [], dir = [], enc = new TextEncoder(); let at = 0;
  for (const [name, body] of files) {
    const raw = typeof body === 'string' ? enc.encode(body) : body, data = pako.deflateRaw(raw), n = enc.encode(name);
    const common = (v) => { v.setUint16(0, 20, true); v.setUint16(2, 0x800, true); v.setUint16(4, 8, true); v.setUint16(8, 0x5a21, true); v.setUint32(10, crc(raw), true); v.setUint32(14, data.length, true); v.setUint32(18, raw.length, true); v.setUint16(22, n.length, true); };
    const h = new Uint8Array(30), c = new Uint8Array(46);
    new DataView(h.buffer).setUint32(0, 0x04034b50, true); common(new DataView(h.buffer, 4));
    new DataView(c.buffer).setUint32(0, 0x02014b50, true); new DataView(c.buffer).setUint16(4, 20, true); common(new DataView(c.buffer, 6)); new DataView(c.buffer).setUint32(42, at, true);
    parts.push(h, n, data); dir.push(c, n); at += 30 + n.length + data.length;
  }
  const size = dir.reduce((s, x) => s + x.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...dir, end.buffer], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
/** Word keeps fonts inside a file with their first 32 bytes mixed with a number that names them. */
function lock(font, guid) {
  const key = guid.replace(/[^0-9A-F]/g, '').match(/../g).map((x) => parseInt(x, 16)).reverse(), out = font.slice();
  for (let i = 0; i < 32; i++) out[i] ^= key[i % 16];
  return out;
}

/** The photo cut to a circle, as the sheet shows it. */
async function round(img) {
  const c = document.createElement('canvas'), n = 480, g = c.getContext('2d');
  c.width = c.height = n; g.beginPath(); g.arc(n / 2, n / 2, n / 2, 0, 7); g.clip(); g.drawImage(img, 0, 0, n, n);
  return bytes(c.toDataURL('image/png').split(',')[1]);
}

export async function makeWord(sheet, { title, author, lang }) {
  const base = sheet.getBoundingClientRect(), z = base.width / A4.w, X = (x) => ((x - base.left) / z) * PT, Y = (y) => ((y - base.top) / z) * PT;
  const links = [], twip = (pt) => Math.round(pt * 20), size = (css) => parseFloat(css.fontSize) * PT;
  const linkId = (u) => { if (!links.includes(u)) links.push(u); return 'link' + links.indexOf(u); };
  /** The words of a block with their weight, colour and links. */
  const run = (text, css, line) => {
    const w = +css.fontWeight, s = Math.round(size(css) * 2);
    const face = (css.fontFamily.includes('SheetHead') ? SERIF : NAME) + (w === 600 ? ' SemiBold' : '');
    return `<w:r><w:rPr><w:rFonts w:ascii="${face}" w:hAnsi="${face}" w:cs="${face}"/>${w >= 700 ? '<w:b/>' : ''}${css.fontStyle === 'italic' ? '<w:i/>' : ''}<w:color w:val="${hex(css.color)}"/><w:kern w:val="2"/><w:sz w:val="${s}"/><w:szCs w:val="${s}"/>${line ? '<w:u w:val="single"/>' : ''}</w:rPr>${text === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${xml(text)}</w:t>`}</w:r>`;
  };
  const words = (el, one) => { // `one`: a single line needs no hard spaces, and searches find plain ones more surely
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [];
    while (walk.nextNode()) {
      const n = walk.currentNode, p = n.parentElement, css = getComputedStyle(p), a = p.closest('[data-href]'), href = a && el.parentElement.contains(a) ? a.dataset.href : '';
      if (!n.data || p.closest('[data-ui]')) continue;
      const text = n.data.replace(/\s*\n\s*/g, ' ').normalize('NFC'), r = run(one ? text.replace(/\u00a0/g, ' ') : text, css, href && getComputedStyle(a).textDecorationLine.includes('underline'));
      out.push(href ? `<w:hyperlink r:id="${linkId(href)}" w:history="1">${r}</w:hyperlink>` : r);
    }
    return out.join('');
  };
  /** One column: its blocks from top to bottom, blocks on one line together. Returns paragraphs. */
  const column = (els, left, right, start, slack = 0) => {
    const rows = [];
    for (const el of els) {
      const b = el.getBoundingClientRect();
      if (!b.height || el.closest('[data-ui]') || !el.textContent.trim()) continue;
      const lh = (parseFloat(getComputedStyle(el).lineHeight) || size(getComputedStyle(el)) / PT * 1.2) * PT, r = { el, top: Y(b.top), bottom: Y(b.bottom), left: X(b.left), right: X(b.right), lh }, last = rows.at(-1);
      if (last && Math.abs(last[0].top - r.top) < 3 && last.at(-1).right <= r.left + 1) last.push(r); else rows.push([r]);
    }
    let y = start;
    return rows.map((row, i) => {
      const f = row[0], css = getComputedStyle(f.el), clause = f.el.matches('.clause'), before = Math.max(0, f.top - y) * (clause || y === from ? 1 : GAP), head = f.el.matches('.h'), bar = head && f.el.parentElement.querySelector('.tick');
      y = Math.max(...row.map((r) => r.bottom));
      const lines = Math.max(1, Math.round((f.bottom - f.top) / f.lh)), lh = (f.bottom - f.top) / lines, far = row.length > 1 && row.at(-1).left - row.at(-2).right > 14;
      const dot = f.el.matches('.dots li:not(:only-child)');
      const tick = bar ? `<w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="24" w:space="0" w:color="${hex(getComputedStyle(bar).backgroundColor)}"/></w:pBdr><w:spacing w:before="${twip(Math.max(0, before - 8))}" w:after="0" w:line="${twip(Math.min(before, 8) - 3)}" w:lineRule="exact"/><w:ind w:left="${twip(f.left - left)}" w:right="${twip(right - f.left - 26 + ROOM)}"/></w:pPr></w:p>` : '';
      return tick + `<w:p><w:pPr>${head ? '<w:pStyle w:val="Heading2"/>' : f.el.matches('.name') ? '<w:pStyle w:val="Title"/>' : f.el.matches('.t') && !f.el.closest('.languages') ? '<w:pStyle w:val="Heading3"/>' : ''}${dot ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : ''}<w:tabs>${far ? `<w:tab w:val="right" w:pos="${twip(right - left)}"/>` : ''}</w:tabs><w:spacing w:before="${twip(tick ? 0 : before)}" w:after="0" w:line="${twip(lh)}" w:lineRule="exact"/><w:ind w:left="${twip(dot ? parseFloat(getComputedStyle(f.el).paddingLeft) * PT : f.left - left)}"${dot ? ` w:hanging="${twip(parseFloat(getComputedStyle(f.el).paddingLeft) * PT)}"` : ''}/></w:pPr>${row.map((r, k) => (k ? run(far && k === row.length - 1 ? '\t' : '  ', getComputedStyle(row[k - 1].el)) : '') + words(r.el, lines === 1)).join('')}</w:p>`;
    }).join('').replace(/<w:tabs><\/w:tabs>/g, '');
  };
  const BLOCKS = '.name,.role,.h,.t,.when,.org,.place,.val,.rich li';
  const side = sheet.querySelector('.side'), main = sheet.querySelector('.main'), panel = sheet.querySelector('.panel').getBoundingClientRect(), wide = X(panel.right), pageW = A4.w * PT, pageH = A4.h * PT;
  const sb = side.getBoundingClientRect(), mb = main.getBoundingClientRect(), L = [X(sb.left), X(sb.right)], M = [X(mb.left), X(mb.right)];
  const img = sheet.querySelector('.pic img'), media = [];
  let photo = '', from = 0;
  if (img) {
    const p = img.getBoundingClientRect(), e = Math.round((p.width / z) * PT * EMU);
    media.push(['word/media/photo.png', await round(img)]);
    from = Y(p.bottom);
    photo = `<w:p><w:pPr><w:spacing w:before="${twip(Y(p.top))}" w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="${twip(X(p.left) - L[0])}"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${e}" cy="${e}"/><wp:docPr id="10" name="Photo" descr="Photo"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="11" name="photo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="photo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${e}" cy="${e}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
    from += 3; // the room Word leaves under a picture that stands in a line
  }
  const clause = sheet.querySelector('.clause');
  const left = photo + column(side.querySelectorAll(BLOCKS), L[0], L[1], from), right = column([...main.querySelectorAll(BLOCKS), ...(clause ? [clause] : [])], M[0], M[1], 0, 0);
  const cell = (w, a, b, body) => `<w:tc><w:tcPr><w:tcW w:w="${twip(w)}" w:type="dxa"/><w:tcMar><w:left w:w="${twip(a)}" w:type="dxa"/><w:right w:w="${twip(b)}" w:type="dxa"/></w:tcMar></w:tcPr>${body}</w:tc>`;
  const tiny = '<w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/><w:rPr><w:sz w:val="2"/></w:rPr></w:pPr>';
  const doc = `${HEAD}<w:document ${NS}><w:body><w:tbl><w:tblPr><w:tblW w:w="${twip(pageW)}" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="0" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${twip(wide)}"/><w:gridCol w:w="${twip(pageW - wide)}"/></w:tblGrid><w:tr>${cell(wide, L[0], Math.max(0, wide - L[1] - 4), left)}${cell(pageW - wide, M[0] - wide, pageW - M[1] - ROOM, right)}</w:tr></w:tbl><w:p>${tiny}</w:p><w:sectPr><w:headerReference w:type="default" r:id="panel"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const cx = Math.round(wide * EMU), cy = Math.round((pageH + 1) * EMU);
  const head = `${HEAD}<w:hdr ${NS}><w:p>${tiny}<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="1" behindDoc="1" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="1" name="Column"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="${hex(getComputedStyle(sheet.querySelector('.panel')).backgroundColor)}"/></a:solidFill><a:ln><a:noFill/></a:ln></wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p></w:hdr>`;
  const fonts = [[NAME, 'embedRegular', 'R'], [NAME, 'embedBold', 'B'], [NAME, 'embedItalic', 'I'], [NAME, 'embedBoldItalic', 'BI'], [NAME + ' SemiBold', 'embedRegular', 'M'], [SERIF, 'embedBold', 'HB'], [SERIF + ' SemiBold', 'embedRegular', 'HM']].map(([name, slot, f], i) => ({ name, slot, f, guid: `{5A21F0C${i}-3B7D-4E19-9C42-7D60B1E8A35${i}}` }));
  const fontTable = `${HEAD}<w:fonts ${NS}>${[NAME, NAME + ' SemiBold', SERIF, SERIF + ' SemiBold'].map((n) => `<w:font w:name="${n}"><w:altName w:val="${n.startsWith(SERIF) ? 'Cambria' : 'Segoe UI'}"/><w:charset w:val="00"/><w:family w:val="${n.startsWith(SERIF) ? 'roman' : 'swiss'}"/><w:pitch w:val="variable"/>${fonts.map((f, i) => (f.name === n ? `<w:${f.slot} r:id="font${i}" w:fontKey="${f.guid}"/>` : '')).join('')}</w:font>`).join('')}</w:fonts>`;
  const rel = (id, type, target, more = '') => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${xml(target)}"${more}/>`;
  const rels = (...r) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.join('')}</Relationships>`;
  const style = (id, name, level) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr>${level === undefined ? '' : `<w:outlineLvl w:val="${level}"/>`}</w:pPr></w:style>`;
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/>${[['document', 'document.main'], ['styles', 'styles'], ['settings', 'settings'], ['fontTable', 'fontTable'], ['numbering', 'numbering'], ['header1', 'header']].map(([p, t]) => `<Override PartName="/word/${p}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${t}+xml"/>`).join('')}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`],
    ['_rels/.rels', rels(rel('doc', 'officeDocument', 'word/document.xml'), '<Relationship Id="core" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>')],
    ['docProps/core.xml', `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xml(title)}</dc:title><dc:creator>${xml(author)}</dc:creator><dc:language>${lang}</dc:language></cp:coreProperties>`],
    ['word/document.xml', doc], ['word/header1.xml', head], ['word/fontTable.xml', fontTable],
    ['word/settings.xml', `${HEAD}<w:settings ${NS}><w:embedTrueTypeFonts/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`],
    ['word/styles.xml', `${HEAD}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${NAME}" w:hAnsi="${NAME}" w:cs="${NAME}"/><w:sz w:val="21"/><w:lang w:val="${lang === 'pl' ? 'pl-PL' : 'en-GB'}"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:widowControl w:val="0"/><w:spacing w:before="0" w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${style('Title', 'Title')}${style('Heading2', 'heading 2', 0)}${style('Heading3', 'heading 3', 1)}</w:styles>`],
    ['word/numbering.xml', `${HEAD}<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
    ['word/_rels/document.xml.rels', rels(rel('styles', 'styles', 'styles.xml'), rel('settings', 'settings', 'settings.xml'), rel('fonts', 'fontTable', 'fontTable.xml'), rel('numbering', 'numbering', 'numbering.xml'), rel('panel', 'header', 'header1.xml'), img ? rel('photo', 'image', 'media/photo.png') : '', ...links.map((u, i) => rel('link' + i, 'hyperlink', u, ' TargetMode="External"')))],
    ['word/_rels/fontTable.xml.rels', rels(...fonts.map((f, i) => rel('font' + i, 'font', `fonts/font${i}.odttf`)))],
    ...fonts.map((f, i) => [`word/fonts/font${i}.odttf`, lock(bytes(FACES[f.f][0]), f.guid)]), ...media,
  ]);
}
