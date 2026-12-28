// The CV as a picture, drawn from the same measured lines as the PDF.
import { ICONS } from './icons.js';
import { A4, lines } from './pdf.js';

const WIDTH = 2480; // A4 at 300 dpi

export function makeImage(sheet, tall) {
  const base = sheet.getBoundingClientRect(), k = WIDTH / base.width, c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = WIDTH; c.height = Math.round((tall * WIDTH) / A4.w);
  const X = (x) => (x - base.left) * k, Y = (y) => (y - base.top) * k;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  for (const e of sheet.querySelectorAll('[data-fill]')) { const b = e.getBoundingClientRect(); g.fillStyle = getComputedStyle(e).backgroundColor; g.fillRect(X(b.left), Y(b.top), b.width * k, b.height * k); }
  const img = sheet.querySelector('.pic img');
  if (img) {
    const b = img.getBoundingClientRect(), r = (b.width * k) / 2;
    g.save(); g.beginPath(); g.arc(X(b.left) + r, Y(b.top) + r, r, 0, 7); g.clip(); g.drawImage(img, X(b.left), Y(b.top), 2 * r, 2 * r); g.restore();
  }
  for (const e of sheet.querySelectorAll('.ico')) {
    const b = e.getBoundingClientRect(), s = (b.width * k) / 24;
    if (!s) continue;
    g.save(); g.translate(X(b.left), Y(b.top)); g.scale(s, s); g.fillStyle = getComputedStyle(e).color; g.fill(new Path2D(ICONS[e.dataset.icon])); g.restore();
  }
  const z = base.width / A4.w;
  g.textBaseline = 'alphabetic';
  for (const l of lines(sheet)) {
    const css = getComputedStyle(l.box), size = parseFloat(css.fontSize) * z * k;
    g.font = `${css.fontStyle} ${css.fontWeight} ${size}px ${css.fontFamily}`; g.fillStyle = css.color;
    const m = g.measureText('x'), up = m.fontBoundingBoxAscent, y = Y(l.top) + (l.height * k * up) / (up + m.fontBoundingBoxDescent);
    let end = 0;
    for (const s of l.spans) { const t = s.text.replace(/\u00a0/g, ' '); g.fillText(t, X(s.x), y); end = X(s.x) + g.measureText(t.trimEnd()).width; }
    const a = l.box.closest('[data-href]');
    if (a && getComputedStyle(a).textDecorationLine.includes('underline')) g.fillRect(X(l.spans[0].x), y + 0.13 * size, end - X(l.spans[0].x), 0.06 * size);
  }
  for (const li of sheet.querySelectorAll('.dots li')) {
    const b = li.getBoundingClientRect(), css = getComputedStyle(li), em = parseFloat(css.fontSize) * z * k;
    if (getComputedStyle(li, '::after').content === 'none' || !b.height || !li.textContent.trim()) continue;
    g.fillStyle = css.color; g.beginPath(); g.arc(X(b.left) + 0.22 * em, Y(b.top) + 0.7 * em, 0.12 * em, 0, 7); g.fill();
  }
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/png'));
}
