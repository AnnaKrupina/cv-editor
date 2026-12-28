// The CV sheet: one built-in look. All distances come from one unit, so the proportions
// between "inside an entry", "between entries" and "between sections" never change.
import { A4 } from './pdf.js';

export const GAP = 24; // between two pages on screen, px
const PERIOD = A4.h + GAP;
const FULL = 11, FLOOR = 10; // body type, pt
const ROOMY = 1.15, TIGHT = 0.6; // spacing, relative to the normal page

/**
 * Lay the sheet out. A one-page CV tightens its spacing first and its type second; what still does
 * not fit is reported, never cut. Other CVs run on to further pages without splitting an entry.
 * Returns { pages, over: [elements that do not fit], lines: how much too long }.
 */
export function layout(paper, onePage) {
  const flow = paper.querySelector('.flow'), clause = paper.querySelector('.clause');
  const units = [...flow.querySelectorAll('[data-unit]')];
  const z = () => paper.getBoundingClientRect().width / A4.w;
  const top = (e) => (e.getBoundingClientRect().top - paper.getBoundingClientRect().top) / z();
  const bottom = (e) => (e.getBoundingClientRect().bottom - paper.getBoundingClientRect().top) / z();
  const set = (fs, k) => { paper.style.setProperty('--fs', fs + 'pt'); paper.style.setProperty('--k', k.toFixed(3)); };
  paper.classList.add('measure'); paper.classList.remove('long');
  paper.style.height = A4.h + 'px';
  units.forEach((u) => { u.style.marginTop = ''; u.classList.remove('over'); });
  const edge = parseFloat(getComputedStyle(flow).paddingTop);
  const limit = () => A4.h - (clause ? clause.offsetHeight + 40 + 18 : edge);
  const last = units.at(-1);
  const end = () => (last ? bottom(last) : 0);

  let pages = 1, over = [], lines = 0;
  /** The largest spacing at which `fits()` holds, then the largest type at the tightest spacing. */
  const settle = (fits, roomy = ROOMY) => {
    set(FULL, roomy); if (fits()) return true;
    set(FULL, TIGHT);
    if (fits()) {
      let a = TIGHT, b = roomy;
      for (let i = 0; i < 6; i++) { const m = (a + b) / 2; set(FULL, m); if (fits()) a = m; else b = m; }
      set(FULL, a); return true;
    }
    for (let fs = FULL - 0.1; fs >= FLOOR - 0.001; fs -= 0.1) { set(+fs.toFixed(1), TIGHT); if (fits()) return true; }
    return false;
  };
  if (onePage) {
    if (!settle(() => end() <= limit())) {
      over = units.filter((u) => bottom(u) > limit() + 0.5);
      over.forEach((u) => u.classList.add('over'));
      const line = parseFloat(getComputedStyle(paper).lineHeight);
      lines = Math.ceil((end() - limit()) / line);
      paper.classList.add('long');
      paper.style.setProperty('--end', Math.min(limit(), top(over[0]) - 5) + 'px'); // above the first thing that is left over
      paper.style.height = end() + 60 + (clause ? clause.offsetHeight + 58 : 0) + 'px';
    }
  } else {
    const spread = () => {
      units.forEach((u) => { u.style.marginTop = ''; });
      let p = 0;
      units.forEach((u, i) => {
        // A heading moves together with the first entry under it.
        const check = u.dataset.unit === 'heading' && units[i + 1] ? units[i + 1] : u;
        if (bottom(check) > p * PERIOD + A4.h - edge && top(u) > p * PERIOD + edge + 1) {
          p++;
          u.style.marginTop = parseFloat(getComputedStyle(u).marginTop) + (p * PERIOD + edge - top(u)) + 'px';
        }
        while (bottom(u) > p * PERIOD + A4.h) p++; // an entry longer than a page
      });
      pages = p + 1;
      return pages;
    };
    if (!settle(() => spread() <= 2, 1)) { set(FULL, 1); spread(); }
    paper.style.height = pages * PERIOD - GAP + 'px';
  }
  paper.classList.remove('measure');
  const back = paper.querySelector('.back');
  back.replaceChildren(...Array.from({ length: pages }, (_, i) => { const d = document.createElement('div'); d.style.cssText = `top:${i * PERIOD}px;height:${paper.classList.contains('long') ? paper.style.height : A4.h + 'px'}`; return d; }));
  return { pages, over, lines, period: PERIOD };
}
