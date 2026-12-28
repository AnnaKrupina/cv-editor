// The CV sheet: one built-in look, a dark narrow column at the left and a wide one for the work. Distances in each column
// come from one unit, so their proportions never change.
import { A4 } from './pdf.js';

export const GAP = 24; // between two pages on screen, px
const PERIOD = A4.h + GAP;
const ROOMY = 1.4, TIGHT = 0.5; // spacing, relative to the normal page

/** Narrow a paragraph a little, without adding a line, until its last line is no longer a stub of a word or two. */
function noStub(item) {
  const li = item.matches(':last-child') && item.closest('.flow') || item; // with the link that closes it
  li.style.paddingRight = '';
  const range = document.createRange(); range.selectNodeContents(li);
  const read = () => {
    const rows = [];
    for (const r of range.getClientRects()) {
      const row = rows.at(-1);
      if (!r.width) continue;
      if (row && r.top < row.bottom - r.height / 2) { row.left = Math.min(row.left, r.left); row.right = Math.max(row.right, r.right); } else rows.push({ left: r.left, right: r.right, bottom: r.bottom });
    }
    return [rows.length, rows.length ? rows.at(-1).right - rows.at(-1).left : 0];
  };
  const wide = li.getBoundingClientRect().width, [count, last] = read();
  if (count < 2 || last > wide * 0.17) return;
  for (let pad = 6; pad <= 120; pad += 6) {
    li.style.paddingRight = pad + 'px';
    const [n, w] = read();
    if (n > count) break;
    if (w > wide * 0.17) return;
  }
  li.style.paddingRight = '';
}

/**
 * Lay the sheet out. A one-page CV tightens its spacing first and its type second, in each column
 * on its own; what still does not fit is reported, never cut. Other CVs run on to further pages.
 * Returns { pages, over: [elements that do not fit], lines: how much too long }.
 */
export function layout(paper, onePage) {
  const clause = paper.querySelector('.clause');
  const z = () => paper.getBoundingClientRect().width / A4.w;
  const top = (e) => (e.getBoundingClientRect().top - paper.getBoundingClientRect().top) / z();
  const bottom = (e) => (e.getBoundingClientRect().bottom - paper.getBoundingClientRect().top) / z();
  paper.classList.add('measure'); paper.classList.remove('long');
  paper.style.height = A4.h + 'px';
  const EDGE = 46; // free space at the top and bottom of a page, px
  let pages = 1, dark = 1, lines = 0, tall = A4.h;
  const over = [];
  for (const [name, full, floor] of [['.side', 11.2, 10.6], ['.main', 10.6, 9.8]]) {
    const col = paper.querySelector(name), units = [...col.querySelectorAll('[data-unit]')];
    const set = (fs, k) => { col.style.setProperty('--fs', fs + 'pt'); col.style.setProperty('--k', k.toFixed(3)); };
    units.forEach((u) => { u.style.marginTop = ''; u.classList.remove('over', 'wide'); });
    const limit = A4.h - (name === '.main' && clause ? clause.offsetHeight + 19 + 8 : 26);
    /** Move a block down to a height on the paper. Twice, as its margin may first have to outgrow a neighbour's. */
    const drop = (u, y) => { for (let i = 0; i < 2; i++) u.style.marginTop = parseFloat(getComputedStyle(u).marginTop) + (y - top(u)) + 'px'; };
    const end = () => Math.max(0, ...units.map(bottom));
    /** The largest spacing at which `fits()` holds, then the largest type at the tightest spacing. */
    const settle = (fits, roomy = ROOMY) => {
      set(full, roomy); if (fits()) return true;
      set(full, TIGHT);
      if (fits()) {
        let a = TIGHT, b = roomy;
        for (let i = 0; i < 6; i++) { const m = (a + b) / 2; set(full, m); if (fits()) a = m; else b = m; }
        set(full, a); return true;
      }
      for (let fs = full - 0.1; fs >= floor - 0.001; fs -= 0.1) { set(+fs.toFixed(1), TIGHT); if (fits()) return true; }
      return false;
    };
    if (onePage) {
      if (settle(() => end() <= limit + 0.5, name === '.side' ? 0.8 : ROOMY)) continue; // the side column keeps close: its blocks are not spread to fill the page
      const left = units.filter((u) => bottom(u) > limit + 0.5);
      left.forEach((u) => u.classList.add('over'));
      over.push(...left);
      const line = parseFloat(getComputedStyle(left[0]).lineHeight) || 20;
      lines = Math.max(lines, Math.ceil((end() - limit) / line));
      tall = Math.max(tall, end() + (name === '.main' && clause ? clause.offsetHeight + 60 : 40));
      paper.style.setProperty('--end', A4.h - 1 + 'px');
    } else {
      const spread = () => {
        units.forEach((u) => { u.style.marginTop = ''; u.classList.remove('wide'); });
        let p = 0;
        units.forEach((u, i) => {
          // A heading moves together with the first entry under it.
          const check = u.dataset.unit === 'heading' && units[i + 1] ? units[i + 1] : u;
          if (bottom(check) > p * PERIOD + A4.h - EDGE && top(u) > p * PERIOD + EDGE + 1) {
            p++;
            drop(u, p * PERIOD + EDGE);
          }
          // Where the narrow column has ended, the text takes the whole width of the page.
          if (name === '.main' && p >= dark) u.classList.add('wide');
          while (bottom(u) > p * PERIOD + A4.h) p++; // an entry longer than a page
        });
        return p + 1;
      };
      if (name === '.side') { if (!settle(() => end() <= A4.h - EDGE)) dark = spread(); pages = dark; continue; }
      if (!settle(() => spread() <= 2, 1.25)) { set(full, 0.9); spread(); }
      pages = Math.max(pages, spread());
      tall = pages * PERIOD - GAP;
    }
  }
  paper.querySelectorAll('.main li').forEach(noStub);
  paper.classList.toggle('long', over.length > 0);
  paper.style.height = tall + 'px';
  paper.classList.remove('measure');
  const box = (cls, i) => { const d = document.createElement('div'); d.className = cls; d.dataset.fill = ''; d.style.cssText = `top:${i * PERIOD}px;height:${pages === 1 ? tall : A4.h}px`; return d; };
  paper.querySelector('.back').replaceChildren(...Array.from({ length: pages }, (_, i) => [box('white', i), i < dark && box('panel', i)]).flat().filter(Boolean));
  return { pages, over, lines, period: PERIOD };
}
