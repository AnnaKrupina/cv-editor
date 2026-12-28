// The PDF is drawn from the sheet on screen: every line of text is measured there and
// placed at the same spot with the same font, so the file cannot differ from the page.
import fontkit from '@pdf-lib/fontkit';
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFString, popGraphicsState, pushGraphicsState, rgb } from 'pdf-lib';
import regular from './fonts/Regular.ttf';
import semibold from './fonts/SemiBold.ttf';
import fallback from './fonts/Fallback.ttf';
import bold from './fonts/Bold.ttf';
import { ICONS } from './icons.js';
import italic from './fonts/It.ttf';
import boldItalic from './fonts/BoldIt.ttf';

// F is a second typeface for the signs Figtree lacks: arrows and Cyrillic.
export const FACES = { F: [fallback, 'normal', 'normal', 'SheetMore'], R: [regular, '400', 'normal'], M: [semibold, '600', 'normal'], B: [bold, 'bold', 'normal'], I: [italic, 'normal', 'italic'], BI: [boldItalic, 'bold', 'italic'] };
export const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const PT = 0.75; // CSS px to points
export const A4 = { w: 595.28 / PT, h: 841.89 / PT };

/** The sheet uses the very font files that go into the PDF. */
export async function loadFonts() {
  await Promise.all(Object.values(FACES).map(async ([src, weight, style, family = 'Sheet']) => { document.fonts.add(await new FontFace(family, bytes(src), { weight, style }).load()); }));
}

/** Crop the stored photo to the square that the round frame shows. */
export async function cropPhoto(photo) {
  if (!photo) return null;
  const img = new Image();
  img.src = photo.src;
  await img.decode();
  const W = 640, H = 640, k = Math.max(W / img.width, H / img.height) * photo.zoom;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const w = img.width * k, h = img.height * k;
  c.getContext('2d').drawImage(img, (W - w) * photo.x, (H - h) * photo.y, w, h);
  return c.toDataURL('image/jpeg', 0.9);
}

/** Reading order of the file: name, contact, the main column, then the rest of the side column and the consent. */
const rank = (box) => (box.closest('.names') ? 0 : box.closest('[data-sec=contact]') ? 1 : box.closest('.main') ? 2 : box.closest('.side') ? 3 : 4);

/** Pieces of text that sit on one line in one style: {text, spans:[{text, x}], top, height}. */
export function lines(root) {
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

const opened = {};
const fontOf = (face) => (opened[face] ||= fontkit.create(bytes(FACES[face][0])));
/** Letters neither typeface has. */
export function missing(text) {
  const f = { hasGlyphForCodePoint: (c) => fontOf('R').hasGlyphForCodePoint(c) || fontOf('F').hasGlyphForCodePoint(c) };
  return [...new Set([...text.normalize('NFC')].filter((c) => !/\s/.test(c) && !f.hasGlyphForCodePoint(c.codePointAt(0))))];
}

/** `sheet` is the laid out page, `period` the distance between page tops in CSS px, `pages` their number. */
export async function makePdf(sheet, { pages, period, title, author, lang }) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(title); doc.setAuthor(author); doc.setLanguage(lang); doc.setCreator('CV editor');
  const all = lines(sheet).map((l) => [rank(l.box), l]).sort((a, b) => a[0] - b[0]).map((x) => x[1]), base = sheet.getBoundingClientRect(), z = base.width / A4.w;
  const X = (x) => ((x - base.left) / z) * PT;
  // A language and its level, or a date and a link, stand apart but are one line: spaces between them keep readers of the text from splitting it.
  const apart = [...all];
  for (let i = all.length - 1; i > 0; i--) {
    const l = all[i], prev = all[i - 1], entry = l.box.closest('.languages .entry, .whenline');
    if (!entry || !entry.contains(prev.box) || l.box === prev.box || Math.abs(prev.top - l.top) > 2) continue;
    const r = document.createRange(), step = parseFloat(getComputedStyle(l.box).fontSize) * z * 0.27;
    r.selectNodeContents(prev.box);
    for (let x = r.getBoundingClientRect().right; x < l.spans[0].x - step / 2; x += step) prev.spans.push({ text: ' ', x });
    prev.spans.push(...l.spans.map((s) => ({ ...s, ink: getComputedStyle(l.box).color }))); all.splice(i, 1);
  }
  const page = Array.from({ length: pages }, () => doc.addPage([A4.w * PT, A4.h * PT]));
  const where = (top) => { const y = (top - base.top) / z, i = Math.min(pages - 1, Math.max(0, Math.floor(y / period))); return [page[i], (A4.h - (y - i * period)) * PT]; };
  const fonts = {};

  for (const e of sheet.querySelectorAll('[data-fill]')) {
    const b = e.getBoundingClientRect(), [p, y] = where(b.top), ht = (b.height / z) * PT;
    p.drawRectangle({ x: X(b.left), y: y - ht, width: (b.width / z) * PT, height: ht, color: colour(getComputedStyle(e).backgroundColor) });
  }
  const img = sheet.querySelector('.pic img');
  if (img) {
    const b = img.getBoundingClientRect(), [p, y] = where(b.top), r = (b.height / z) * PT / 2, k = r * 0.5523, cx = X(b.left) + r, cy = y - r;
    const op = (o, ...a) => PDFOperator.of(o, a.map((v) => PDFNumber.of(+v.toFixed(3))));
    p.pushOperators(pushGraphicsState(), op('m', cx + r, cy), op('c', cx + r, cy + k, cx + k, cy + r, cx, cy + r), op('c', cx - k, cy + r, cx - r, cy + k, cx - r, cy), op('c', cx - r, cy - k, cx - k, cy - r, cx, cy - r), op('c', cx + k, cy - r, cx + r, cy - k, cx + r, cy), op('h'), op('W'), op('n'));
    p.drawImage(await doc.embedJpg(img.src), { x: cx - r, y: cy - r, width: 2 * r, height: 2 * r });
    p.pushOperators(popGraphicsState());
  }
  for (const e of sheet.querySelectorAll('.ico')) {
    const b = e.getBoundingClientRect(), [p, y] = where(b.top);
    if (b.width) p.drawSvgPath(ICONS[e.dataset.icon], { x: X(b.left), y, scale: ((b.width / z) * PT) / 24, color: colour(getComputedStyle(e).color), borderWidth: 0 });
  }
  const use = async (face) => (fonts[face] ||= await doc.embedFont(bytes(FACES[face][0]), { subset: false }));
  // Each entry also carries its text as one piece, for programs that go by position and would mix the two columns.
  const entryOf = (l) => l.box.closest('.unit.entry'), mark = (p, o, ...a) => p.pushOperators(PDFOperator.of(o, a));
  const said = (s) => s.text.replace(/[\s\u00a0]+/g, ' ').normalize('NFC');
  for (const l of all) if (entryOf(l) && !/\s$/.test(l.spans.at(-1).text)) { // letters and the piece must agree, so each line ends in a space
    const r = document.createRange(), last = l.spans.at(-1); r.selectNodeContents(l.box);
    l.spans.push({ ...last, text: ' ', x: Math.max(last.x, ...[...r.getClientRects()].filter((b) => Math.abs(b.top - l.top) < 3).map((b) => b.right)) });
  }
  let open = null;
  for (const l of all) {
    const own = entryOf(l), [at] = where(l.top);
    if (open && open.own !== own) { mark(open.p, 'EMC'); open = null; }
    if (own && !open) {
      const words = all.filter((x) => entryOf(x) === own).map((x) => x.spans.map(said).join('')).join('');
      open = { own, p: at }; mark(at, 'BDC', PDFName.of('Span'), `<</ActualText ${PDFHexString.fromText(words)}>>`);
    }
    const css = getComputedStyle(l.box), w = +css.fontWeight, it = css.fontStyle === 'italic';
    const main = it ? (w >= 600 ? 'BI' : 'I') : w >= 700 ? 'B' : w >= 600 ? 'M' : 'R', size = parseFloat(css.fontSize) * PT; let ink = css.color, c = colour(ink);
    const [p, top] = where(l.top), box = (await use(main)).embedder.font, y = top - ((l.height / z) * PT * box.ascent) / (box.ascent - box.descent);
    const num = (v) => PDFNumber.of(+v.toFixed(3)), op = (o, ...a) => PDFOperator.of(o, a);
    // One text run per line and typeface. Glyphs are shifted so that each word starts exactly where the screen has it.
    let run = null, pen = 0;
    const close = () => {
      if (!run) return;
      p.setFont(run.font);
      p.pushOperators(op('BT'), op('rg', num(c.red), num(c.green), num(c.blue)), op('Tf', p.getFont()[1], num(size)), op('Tm', num(1), num(0), num(0), num(1), num(run.x), num(y)), op('TJ', run.arr), op('ET'));
      run = null;
    };
    for (const s of l.spans) {
      if ((s.ink || css.color) !== ink) { close(); ink = s.ink || css.color; c = colour(ink); }
      let text = said(s), want = X(s.x);
      if (css.textTransform === 'uppercase') text = text.toUpperCase();
      for (const part of text.match(/./gsu).reduce((a, ch) => { const f = fontOf(main).hasGlyphForCodePoint(ch.codePointAt(0)) ? main : 'F'; if (a.at(-1)?.f === f) a.at(-1).t += ch; else a.push({ f, t: ch }); return a; }, [])) {
        const font = await use(part.f), fk = font.embedder.font, k = 1000 / fk.unitsPerEm;
        if (run?.font !== font) { close(); run = { font, x: want, arr: PDFArray.withContext(doc.context) }; pen = want; }
        run.arr.push(PDFNumber.of(+(((pen - want) * 1000) / size).toFixed(2)));
        pen = want;
        const g = fk.layout(part.t);
        g.glyphs.forEach((gl, i) => {
          run.arr.push(PDFHexString.of(gl.id.toString(16).padStart(4, '0')));
          const extra = g.positions[i].xAdvance - gl.advanceWidth;
          if (extra) run.arr.push(PDFNumber.of(+(-extra * k).toFixed(2)));
          pen += (g.positions[i].xAdvance / fk.unitsPerEm) * size;
        });
        want = pen;
      }
    }
    close();
  }
  if (open) mark(open.p, 'EMC');
  // Underlines, as the style sheet has them, under each line of the text.
  for (const e of sheet.querySelectorAll('[data-href]')) {
    const css = getComputedStyle(e), em = parseFloat(css.fontSize) * PT;
    if (!css.textDecorationLine.includes('underline')) continue;
    for (const l of apart.filter((l) => e.contains(l.box))) {
      const last = l.spans.at(-1), r = document.createRange(), [p, top] = where(l.top), y = top - (l.height / z) * PT;
      r.selectNodeContents(l.box);
      const right = Math.max(...[...r.getClientRects()].filter((b) => Math.abs(b.top - l.top) < 3).map((b) => b.right), last.x);
      p.drawRectangle({ x: X(l.spans[0].x), y: y + 0.07 * em, width: X(right) - X(l.spans[0].x), height: 0.06 * em, color: colour(css.color) });
    }
  }
  // List dots are drawn by the style sheet (li::after), so they are drawn here as well.
  for (const li of sheet.querySelectorAll('.dots li')) {
    if (getComputedStyle(li, '::after').content === 'none') continue;
    const b = li.getBoundingClientRect(), css = getComputedStyle(li), em = parseFloat(css.fontSize) * PT, [p, top] = where(b.top);
    if (b.height && li.textContent.trim()) p.drawCircle({ x: X(b.left) + 0.22 * em, y: top - 0.7 * em, size: 0.12 * em, color: colour(css.color) });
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
