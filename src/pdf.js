// The PDF is drawn from the sheet on screen: every line of text is measured there and
// placed at the same spot with the same font, so the file cannot differ from the page.
import fontkit from '@pdf-lib/fontkit';
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFString, rgb } from 'pdf-lib';
import regular from './fonts/Regular.ttf';
import bold from './fonts/Bold.ttf';
import italic from './fonts/It.ttf';
import boldItalic from './fonts/BoldIt.ttf';

const FACES = { R: [regular, 'normal', 'normal'], B: [bold, 'bold', 'normal'], I: [italic, 'normal', 'italic'], BI: [boldItalic, 'bold', 'italic'] };
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const PT = 0.75; // CSS px to points
export const A4 = { w: 595.28 / PT, h: 841.89 / PT };

/** The sheet uses the very font files that go into the PDF. */
export async function loadFonts() {
  await Promise.all(Object.values(FACES).map(async ([src, weight, style]) => { document.fonts.add(await new FontFace('Sheet', bytes(src), { weight, style }).load()); }));
}

/** Crop the stored photo to the Polish CV format, 35 by 45 mm. */
export async function cropPhoto(photo) {
  if (!photo) return null;
  const img = new Image();
  img.src = photo.src;
  await img.decode();
  const W = 560, H = 720, k = Math.max(W / img.width, H / img.height) * photo.zoom;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const w = img.width * k, h = img.height * k;
  c.getContext('2d').drawImage(img, (W - w) * photo.x, (H - h) * photo.y, w, h);
  return c.toDataURL('image/jpeg', 0.9);
}

/** Pieces of text that sit on one line in one style: {text, spans:[{text, x}], top, height}. */
function lines(root) {
  const out = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), r = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const box = n.parentElement;
    if (!n.data.trim() || box.closest('[data-ui]') || !box.getClientRects().length) continue;
    let cur = null;
    const add = (from, to) => {
      r.setStart(n, from); r.setEnd(n, to);
      const rects = [...r.getClientRects()].filter((b) => b.width > 0);
      if (!rects.length) return;
      // A word broken over two lines is measured letter by letter.
      if (to - from > 1 && rects.some((b) => Math.abs(b.top - rects[0].top) > 2)) { for (let i = from; i < to; i++) add(i, i + 1); return; }
      const b = rects[0], text = n.data.slice(from, to);
      if (!cur || Math.abs(cur.top - b.top) > 2) { cur = { box, top: b.top, height: b.height, spans: [] }; out.push(cur); }
      cur.spans.push({ text, x: b.left });
    };
    for (const m of n.data.matchAll(/[^\s\u00a0-]+-*|-+|[\s\u00a0]+/g)) add(m.index, m.index + m[0].length);
  }
  return out;
}

const colour = (css) => { const [a, b, c] = css.match(/[\d.]+/g).map(Number); return rgb(a / 255, b / 255, c / 255); };

/** Letters the embedded font does not have. */
export function missing(text) {
  const f = (missing.font ||= fontkit.create(bytes(regular)));
  return [...new Set([...text.normalize('NFC')].filter((c) => !/\s/.test(c) && !f.hasGlyphForCodePoint(c.codePointAt(0))))];
}

/** `sheet` is the laid out page, `period` the distance between page tops in CSS px, `pages` their number. */
export async function makePdf(sheet, { pages, period, title, author, lang }) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title); doc.setAuthor(author); doc.setLanguage(lang); doc.setCreator('CV editor');
  const all = lines(sheet), base = sheet.getBoundingClientRect(), z = base.width / A4.w;
  const X = (x) => ((x - base.left) / z) * PT;
  const page = Array.from({ length: pages }, () => doc.addPage([A4.w * PT, A4.h * PT]));
  const where = (top) => { const y = (top - base.top) / z, i = Math.min(pages - 1, Math.max(0, Math.floor(y / period))); return [page[i], (A4.h - (y - i * period)) * PT]; };
  const fonts = {};

  for (const e of sheet.querySelectorAll('[data-fill]')) {
    const b = e.getBoundingClientRect(), [p, y] = where(b.top), ht = (b.height / z) * PT;
    p.drawRectangle({ x: X(b.left), y: y - ht, width: (b.width / z) * PT, height: ht, color: colour(getComputedStyle(e).backgroundColor) });
  }
  const img = sheet.querySelector('.pic img');
  if (img) {
    const b = img.getBoundingClientRect(), [p, y] = where(b.top);
    const h = (b.height / z) * PT;
    p.drawImage(await doc.embedJpg(img.src), { x: X(b.left), y: y - h, width: (b.width / z) * PT, height: h });
  }
  for (const l of all) {
    const css = getComputedStyle(l.box), face = (+css.fontWeight >= 600 ? 'B' : '') + (css.fontStyle === 'italic' ? 'I' : '') || 'R';
    const font = (fonts[face] ||= await doc.embedFont(bytes(FACES[face][0]), { subset: false }));
    const fk = font.embedder.font, size = parseFloat(css.fontSize) * PT, k = 1000 / fk.unitsPerEm;
    const [p, top] = where(l.top), y = top - ((l.height / z) * PT * fk.ascent) / (fk.ascent - fk.descent);
    // One text run per line. Glyphs are shifted so that each word starts exactly where the screen has it.
    const arr = PDFArray.withContext(doc.context), start = X(l.spans[0].x);
    let pen = start;
    for (const s of l.spans) {
      const want = X(s.x), text = s.text.replace(/[\s\u00a0]+/g, ' ').normalize('NFC');
      arr.push(PDFNumber.of(+(((pen - want) * 1000) / size).toFixed(2)));
      pen = want;
      const run = fk.layout(text);
      run.glyphs.forEach((g, i) => {
        arr.push(PDFHexString.of(g.id.toString(16).padStart(4, '0')));
        const extra = run.positions[i].xAdvance - g.advanceWidth;
        if (extra) arr.push(PDFNumber.of(+(-extra * k).toFixed(2)));
        pen += (run.positions[i].xAdvance / fk.unitsPerEm) * size;
      });
    }
    p.setFont(font);
    const name = p.getFont()[1], c = colour(css.color), op = (o, ...a) => PDFOperator.of(o, a), num = (v) => PDFNumber.of(+v.toFixed(3));
    p.pushOperators(op('BT'), op('rg', num(c.red), num(c.green), num(c.blue)), op('Tf', name, num(size)), op('Tm', num(1), num(0), num(0), num(1), num(start), num(y)), op('TJ', arr), op('ET'));
  }
  // List dots are drawn by the style sheet (.rich li::after), so they are drawn here as well.
  for (const li of sheet.querySelectorAll('.rich:not(.para) li:not(:only-child)')) {
    const b = li.getBoundingClientRect(), css = getComputedStyle(li), em = parseFloat(css.fontSize) * PT, [p, top] = where(b.top);
    if (b.height && li.textContent.trim()) p.drawCircle({ x: X(b.left) + 0.29 * em, y: top - 0.76 * em, size: 0.14 * em, color: colour(css.color) });
  }
  for (const a of sheet.querySelectorAll('[data-href]')) {
    if (!a.dataset.href) continue;
    for (const b of a.getClientRects()) {
      const [p, y] = where(b.top);
      const link = doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [X(b.left), y - (b.height / z) * PT, X(b.right), y], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(encodeURI(decodeSafe(a.dataset.href))) } }));
      const list = p.node.lookup(PDFName.of('Annots'), PDFArray);
      if (list) list.push(link); else p.node.set(PDFName.of('Annots'), doc.context.obj([link]));
    }
  }
  return new Blob([await doc.save()], { type: 'application/pdf' });
}
const decodeSafe = (u) => { try { return decodeURI(u); } catch { return u; } };
