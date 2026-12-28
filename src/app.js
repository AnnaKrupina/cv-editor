import {
  HAS_DATES, HAS_PLACE, RODO, SIDE, SECTION_TITLES, TYPES, TYPE_UI, assignDeep, clone, equal, hasEntries, initialState, isState, merge,
  newItem, orderedItems, other, repair, uid, value, wrongLang,
} from './model.js';
import { ICONS } from './icons.js';
import { KeyError, STATE_KEY, SyncError, connect, disconnect, history, load, local, save, snapshot, sync } from './store.js';
import { A4, cropPhoto, loadFonts, makePdf, missing } from './pdf.js';
import { makeWord } from './word.js';
const WORD = false; // the Word file waits for Anna's look
import { makeImage } from './image.js';
import { fromHash, hasCv } from './link.js';
import { pairText, qr, readPair } from './pair.js';
import { layout } from './sheet.js';
import { COLOURS, COLOUR_NAMES, PARTS, OF_ACCENT, palette } from './colours.js';
import { adLanguage, directions, inCv, keywords } from './words.js';

let S;
// sel: the part being typed in. zoom: the section that fills a phone screen. over: 'menu', 'long' or 'words' on top. pop: small panel (laptop).
const ui = { ver: null, sel: null, zoom: null, over: null, pop: null, newLink: false, open: {} };
let fitted = { pages: 1, over: [], lines: 0, period: A4.h };
const wide = matchMedia('(min-width: 900px)'); // the sheet is edited in place; on narrower screens a part of it opens in large type
const mobile = /iPhone|iPad|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ver = () => S.versions[ui.ver];
const $ = (id) => document.getElementById(id);
const LANG = { pl: 'Polish', en: 'English' };

/* ---------- DOM helpers ---------- */
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && k !== 'list') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}
const btn = (label, onclick, cls = '', extra = {}) => h('button', { type: 'button', class: cls, onclick, ...extra }, label);

let toastTimer;
function toast(text, action, fn, ms = action ? 6000 : 4000) {
  const t = $('toast');
  t.replaceChildren(h('span', {}, text), action ? btn(action, () => { t.hidden = true; fn(); }) : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function field(label, get, set, o = {}) {
  const id = 'f' + uid();
  const el = o.rows
    ? h('textarea', { id, rows: o.rows, placeholder: o.placeholder, spellcheck: true, lang: o.lang })
    : h('input', { id, type: o.type || 'text', placeholder: o.placeholder, inputMode: o.inputMode, autocomplete: 'off', autocapitalize: o.plain ? 'none' : undefined, spellcheck: !o.plain, lang: o.lang });
  el.value = get() || '';
  const grow = () => { if (o.rows) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; } };
  el.reload = () => { const v = get() || ''; if (el.value !== v) { el.value = v; grow(); } };
  el.addEventListener('input', () => { set(el.value); grow(); if (!o.free) touch(); });
  if (o.rows) requestAnimationFrame(grow);
  return h('div', { class: 'field' }, h('label', { htmlFor: id }, label), el);
}
function seg(options, cur, set, label) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, t]) => btn(t, () => set(v), '', { 'aria-pressed': String(v === cur) })));
}

/* ---------- text you edit where it stands ---------- */
/** Up and Down go on into the next field, as in one text. */
function walk(e) {
  const el = document.activeElement, s = getSelection(), box = el?.closest?.('#paper, #zoom');
  if (!box || !el.classList.contains('ed') || !s.rangeCount || !s.isCollapsed) return;
  const down = e.key === 'ArrowDown', all = el.getBoundingClientRect(), r = s.getRangeAt(0), c = [...r.getClientRects()].at(-1) || (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).getBoundingClientRect(), half = Math.min(c.height, 40) * 0.6;
  if (down ? c.bottom + half < all.bottom : c.top - half > all.top) return; // there is another line in this field
  const col = el.closest('.side, .main') || box, list = [...col.querySelectorAll('.ed')].filter((x) => x !== el && x.offsetParent).map((x) => [x, x.getBoundingClientRect()]).filter(([, b]) => (down ? b.top > c.bottom - half : b.bottom < c.top + half));
  if (!list.length) return;
  const edge = down ? Math.min(...list.map(([, b]) => b.top)) : Math.max(...list.map(([, b]) => b.bottom)), away = (b) => Math.max(b.left - c.left, c.left - b.right, 0);
  const [to, b] = list.filter(([, x]) => Math.abs((down ? x.top : x.bottom) - edge) < half).sort((m, n) => away(m[1]) - away(n[1]))[0];
  e.preventDefault();
  to.focus({ preventScroll: true });
  const y = down ? b.top + half : b.bottom - half, x = Math.min(Math.max(c.left, b.left + 1), b.right - 1), at = document.caretRangeFromPoint?.(x, y);
  if (at && to.contains(at.startContainer)) s.collapse(at.startContainer, at.startOffset); else if (down) caretAt(to, 0); else caretEnd(to);
  to.scrollIntoView({ block: 'nearest' });
}
/** Text from Word, a PDF or a web page: no bullets of its own, no invisible characters. */
const tidy = (l) => l.replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, '').replace(/^\s*(?:[-–—•·●○■□▪▫◦‣∙*➢✓✔§\uf0a7\uf0b7]\s+|o\t\s*|\d+[.)]\t\s*)/, '').replace(/\s+/g, ' ').trim();
/** **bold**, *italic* and [words](address) as separate runs. */
const runs = (text) => text.split(/(\[(?:[^\]]|\](?!\())+\]\((?:https?:|mailto:|tel:)[^\s()]+\))/).filter(Boolean).flatMap((part) => {
  const m = part.match(/^\[([\s\S]+)\]\(((?:https?:|mailto:|tel:)[^\s()]+)\)$/), link = m ? m[2] : '';
  return (m ? m[1] : part).split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((p) => (/^\*\*[^*]+\*\*$/.test(p) ? { text: p.slice(2, -2), b: true, link } : /^\*[^*]+\*$/.test(p) ? { text: p.slice(1, -1), i: true, link } : { text: p, link }));
});
/** The same runs back as text. */
const writeRuns = (list) => {
  const same = (x, y) => !x.b === !y.b && !x.i === !y.i && (x.link || '') === (y.link || ''), all = [];
  for (const r of list) if (r.text) { if (all.length && same(all.at(-1), r)) all.at(-1).text += r.text; else all.push({ ...r }); }
  const flat = (x) => x.map((r) => (r.b ? mark(r.text, '**') : r.i ? mark(r.text, '*') : r.text)).join('');
  let out = '';
  for (let i = 0, j; i < all.length; i = j) {
    for (j = i + 1; j < all.length && (all[j].link || '') === (all[i].link || '');) j++;
    const t = flat(all.slice(i, j)), [, a, b, c] = t.match(/^(\s*)([\s\S]*?)(\s*)$/);
    out += all[i].link && b ? `${a}[${b}](${all[i].link})${c}` : t;
  }
  return out;
};
/** Put a link on the letters from..to of a line, or take it off with an empty address. */
const linkLetters = (line, from, to, link) => {
  let n = 0;
  return writeRuns(runs(line).flatMap((r) => [...r.text].reduce((a, ch) => { const at = n; n += ch.length; a.push({ ...r, text: ch, link: at >= from && at < to ? link : r.link }); return a; }, [])));
};
const styled = (line, live) => runs(line).reduce((a, r) => {
  const t = r.b ? h('b', {}, r.text) : r.i ? h('i', {}, r.text) : r.text;
  // In a field a real address keeps what is typed after the link out of it.
  if (r.link) { if (a.at(-1)?.dataset?.href === r.link) a.at(-1).append(t); else a.push(h('a', { class: 'lnk', 'data-href': r.link, href: live ? r.link : undefined }, t)); } else a.push(t);
  return a;
}, []);
const mark = (t, m) => { const [, a, b, c] = t.match(/^(\s*)([\s\S]*?)(\s*)$/); return b ? a + m + b + m + c : t; };

/** Polish typography: a one-letter word never stays alone at the end of a line. */
const tie = (s) => s.replace(/(^|[\s\u00a0(])([aiouwzAIOUWZ]) (?=\S)/g, '$1$2\u00a0').replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0');
const untie = (s) => s.replace(/\u00a0/g, ' ');

/** Read an edited line back to text with its bold, italic and links. */
function readLine(node) {
  const out = [];
  const walk = (n, b, i, link) => {
    if (n.nodeType === 3) { out.push({ text: n.data.replace(/\u00a0/g, ' ').replace(/\n/g, ' '), b, i, link }); return; }
    if (n.nodeType !== 1) return;
    const w = n.style?.fontWeight, bold = /^(B|STRONG)$/.test(n.tagName) || w === 'bold' || +w >= 600;
    n.childNodes.forEach((c) => walk(c, b || (bold && w !== 'normal'), i || /^(I|EM)$/.test(n.tagName) || n.style?.fontStyle === 'italic', n.dataset?.href || link));
  };
  walk(node, false, false, '');
  return writeRuns(out);
}
const caretEnd = (n) => { const s = getSelection(), r = document.createRange(); r.selectNodeContents(n); r.collapse(false); s.removeAllRanges(); s.addRange(r); };

function plainText(get, set, ph, cls = '', o = {}) {
  const el = h(o.tag || 'div', { class: 'ed ' + cls, 'data-ph': ph, role: 'textbox', 'aria-label': ph, lang: o.lang, spellcheck: true, 'data-href': o.href });
  el.setAttribute('contenteditable', 'plaintext-only');
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  const shown = () => o.rest && document.activeElement !== el ? tie(o.rest()) : tie(o.join ? get().split('\n').map((x) => x.trim()).filter(Boolean).join(o.join) : get());
  el.textContent = shown();
  el.reload = () => { if (untie(el.textContent) !== untie(shown())) el.textContent = shown(); };
  if (o.rest) el.addEventListener('focus', () => { const t = shown(); if (el.textContent !== t) { el.textContent = t; caretEnd(el); fitSheet(); } });
  el.addEventListener('blur', () => { if (el.textContent !== shown()) { el.textContent = shown(); fitSheet(); } });
  el.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) { e.preventDefault(); const sec = el.classList.contains('h') && el.closest('.sec').dataset.sec; if (sec && types().includes(sec)) { const id = shownIn(sec)[0]; if (id) { select({ kind: 'item', id }); writeIn({ kind: 'item', id }); } else addItem(sec); return; } const all = [...el.closest('#paper, #zoom, #pop')?.querySelectorAll('.ed') || []].filter((x) => x.offsetParent); (all[all.indexOf(el) + 1] || el).focus(); } });
  el.addEventListener('paste', (e) => { e.preventDefault(); const link = o.entry && !getSelection().isCollapsed && address(e.clipboardData.getData('text/plain')); if (link) { seal(); S.items[o.entry].link = link; touch(); drawAll(); return; } document.execCommand('insertText', false, tidy(e.clipboardData.getData('text/plain').replace(/\s*\n\s*/g, ' '))); });
  el.addEventListener('input', () => { const t = el.textContent.replace(/\u00a0/g, ' ').replace(/\n/g, ''); if (!t) el.textContent = ''; set(t); touch(); });
  return el;
}

/** Several lines, each its own bullet. Enter starts the next one. */
function richText(get, set, ph, cls = '', o = {}) {
  const el = h('ul', { class: 'ed rich ' + cls, contentEditable: 'true', 'data-ph': ph, role: 'textbox', 'aria-multiline': 'true', 'aria-label': ph, lang: o.lang, spellcheck: true });
  const fill = () => { el.replaceChildren(...(get() || '').split('\n').map((l) => { const x = h('li', {}, styled(tie(l.replace(/^\s*[-–•]\s+/, '')), true)); if (!x.firstChild) x.append(h('br')); return x; })); blank(); };
  const blank = () => el.classList.toggle('blank', !el.textContent);
  const read = () => [...el.children].map(readLine).join('\n').replace(/\s+$/, '');
  const split = () => {
    const s = getSelection(), r = s.getRangeAt(0);
    r.deleteContents();
    const li = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest('li');
    if (!li || !el.contains(li)) return;
    const tail = document.createRange();
    tail.setStart(r.startContainer, r.startOffset); tail.setEnd(li, li.childNodes.length);
    const next = h('li', {}, tail.extractContents());
    if (!li.textContent) li.replaceChildren(h('br'));
    if (!next.textContent) next.replaceChildren(h('br'));
    li.after(next);
    const at = document.createRange(); at.setStart(next, 0); at.collapse(true);
    s.removeAllRanges(); s.addRange(at);
  };
  const changed = () => {
    if (!el.children.length || [...el.childNodes].some((n) => n.nodeName !== 'LI')) {
      const lines = [...el.childNodes].map(readLine);
      el.replaceChildren(...(lines.length ? lines : ['']).map((l) => { const x = h('li', {}, styled(l, true)); if (!x.firstChild) x.append(h('br')); return x; }));
      caretEnd(el.lastChild);
    }
    blank(); set(read()); touch();
  };
  el.reload = () => { if (read() !== (get() || '').trim()) fill(); };
  el.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) { e.preventDefault(); split(); changed(); } });
  el.text = [get, set]; el.fill = fill;
  el.addEventListener('paste', (e) => {
    e.preventDefault();
    const words = !getSelection().isCollapsed && wordsAt(), link = words && address(e.clipboardData.getData('text/plain'));
    if (link) { seal(); setWords(words, link); el.focus(); pick(words); return; }
    e.clipboardData.getData('text/plain').split(/\r\n|[\r\n\v\u2028]/).map(tidy).filter(Boolean).forEach((l, i) => { if (i) split(); document.execCommand('insertText', false, l); });
    changed();
  });
  el.addEventListener('input', changed);
  el.addEventListener('blur', () => { fill(); fitSheet(); });
  fill();
  return el;
}
const keepFocus = (e) => e.preventDefault();
const arrow = (name, f) => { const b = h('button', { type: 'button', class: 'ar ' + name, 'aria-label': name === 'undo' ? 'Undo' : 'Redo', disabled: !(name === 'undo' ? undos : redos).length, onclick: f, onpointerdown: keepFocus, onmousedown: keepFocus }); return b; };
const styleBtns = () => h('span', { class: 'fmt' }, [['bold', h('b', {}, 'B'), 'Bold'], ['italic', h('i', {}, 'I'), 'Italic']].map(([cmd, t, n]) => btn(t, () => { if (document.activeElement?.classList.contains('rich')) document.execCommand(cmd); else toast('Select some text first.'); }, '', { onpointerdown: keepFocus, onmousedown: keepFocus, 'aria-label': n, title: n })), btn('Link', openLinkCard, 'txt', { onpointerdown: keepFocus, onmousedown: keepFocus, title: 'Link (Ctrl+K)' }));

/* ---------- links ---------- */
/** The address in a text that is nothing but one, as it is stored; otherwise nothing. */
const address = (t) => {
  t = t.trim();
  if (/^[^\s@/:]+@[^\s@/]+\.[^\s@/.]{2,}$/.test(t)) return 'mailto:' + t;
  return /^(mailto:|tel:)\S+$/i.test(t) || /^(https?:\/\/)?([\p{L}\d-]+\.)+\p{L}{2,}([/?#:]\S*)?$/iu.test(t) ? url(t).replace(/\(/g, '%28').replace(/\)/g, '%29') : '';
};
/** The chosen words in a text, or the link the cursor stands in: { el, from: [line, letter], to, link }. */
function wordsAt() {
  const s = getSelection(), el = s.rangeCount && (s.anchorNode?.nodeType === 1 ? s.anchorNode : s.anchorNode?.parentElement)?.closest('.ed.rich');
  if (!el || !el.contains(s.focusNode)) return null;
  const r = s.getRangeAt(0), on = (r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement).closest('.lnk');
  const spot = (node, at) => {
    const li = [...el.children].findIndex((x) => x.contains(node)), b = document.createRange();
    if (li < 0) return node === el ? (at < el.children.length ? [at, 0] : [el.children.length - 1, el.lastChild.textContent.length]) : null;
    b.selectNodeContents(el.children[li]); b.setEnd(node, at);
    return [li, b.toString().length];
  };
  if (s.isCollapsed && !on) return null;
  if (s.isCollapsed) r.selectNodeContents(on);
  const from = spot(r.startContainer, r.startOffset), to = spot(r.endContainer, r.endOffset);
  if (s.isCollapsed) { s.collapse(on, 1); }
  return from && to && r.toString().trim() ? { el, from, to, words: r.toString().replace(/\s+/g, ' ').trim(), link: on?.dataset.href || '' } : null;
}
function setWords(w, link) {
  const [get, set] = w.el.text, lines = get().split('\n');
  for (let i = w.from[0]; i <= w.to[0]; i++) if (lines[i] !== undefined) lines[i] = linkLetters(lines[i], i === w.from[0] ? w.from[1] : 0, i === w.to[0] ? w.to[1] : Infinity, link);
  w.link = link;
  set(lines.join('\n')); touch(); w.el.fill(); fitSheet();
}
/** Choose those words again. */
function pick(w) {
  const at = ([li, n]) => { const t = document.createTreeWalker(w.el.children[li], NodeFilter.SHOW_TEXT); let x = t.nextNode(), last = x; while (x && n > x.length) { n -= x.length; last = x; x = t.nextNode(); } return [x || last, x ? n : last.length]; };
  getSelection().setBaseAndExtent(...at(w.from), ...at(w.to));
}
/** Where the link of an entry shows: on chosen words of its text, else on the company, else on the title. */
const linkAt = (id) => { const it = S.items[id], u = it.link.trim(); return !u ? '' : value(it, id, ver(), 'text').includes('](' + url(u) + ')') ? 'text' : value(it, id, ver(), 'org').trim() ? 'org' : 'title'; };
const LINKED = (id) => !['languages', 'skills'].includes(S.items[id]?.type);
/** Link the chosen words; with none chosen, the entry the cursor or the pointer is in. */
function openLinkCard(id) {
  const w = wordsAt(), unit = document.activeElement?.closest?.('[data-drag]')?.dataset.drag, entry = typeof id === 'string' ? id : S.items[unit] ? unit : null;
  const own = w && (typeof id !== 'string' || w.el.closest('[data-drag]')?.dataset.drag === id);
  if (!own && !(entry && LINKED(entry))) { toast('Select some words first.'); return; }
  const at = own ? getSelection().getRangeAt(0).getBoundingClientRect() : document.querySelector(`#paper [data-sel="item-${entry}"]`)?.getBoundingClientRect();
  openPop({ kind: 'link', words: own ? w : null, id: own ? null : entry }, at?.width || at?.height ? at : w?.el.getBoundingClientRect());
  if (!(own ? w.link : S.items[entry].link)) $('pop').querySelector('input')?.focus();
}
function linkCard({ words: w, id }) {
  const get = () => (w ? w.link : S.items[id]?.link || ''), bad = h('p', { class: 'note bad', hidden: true }, 'This address is not complete.');
  const put = (x) => { if (w) setWords(w, x); else { S.items[id].link = x; touch(); drawSheet(); if (ui.zoom) drawZoom(); } show(); };
  const input = h('input', { type: 'text', class: 'linkin', inputMode: 'url', autocapitalize: 'off', autocomplete: 'off', spellcheck: false, 'aria-label': 'Address', placeholder: 'https://', value: get() });
  const open = h('a', { class: 'button', target: '_blank', rel: 'noopener noreferrer' }, 'Open'), off = btn('Remove link', () => { put(''); closePop(); });
  const show = () => { const x = get(); open.hidden = off.hidden = !x; if (x) open.href = url(x); };
  input.addEventListener('input', () => { const x = address(input.value); bad.hidden = true; if (x && x !== get()) put(x); });
  input.addEventListener('blur', () => { bad.hidden = !input.value.trim() || !!address(input.value); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (address(input.value) || !input.value.trim()) closePop(); else bad.hidden = false; } });
  show();
  return [h('p', { class: 'note' }, w ? `“${w.words.length > 70 ? w.words.slice(0, 70) + '…' : w.words}”` : itemName(id)), input, bad, h('div', { class: 'btns' }, open, off)];
}
const drawAll = () => { drawSheet(); if (ui.zoom) drawZoom(); };

/** Text of an item as this version shows it. Editing writes this version's language, or its own text if it has one. */
function bind(id, f) {
  return [() => value(S.items[id], id, ver(), f), (x) => {
    const v = ver(), it = S.items[id], own = v.over[id]?.[f] !== undefined;
    remember(id, f);
    // Another version prints this very text: it keeps it, and the edit becomes this version's own.
    const shared = !own && !(it[f][other(v.lang)] && !it[f][v.lang]) && peers().some((p) => p.show[id] && p.over[id]?.[f] === undefined);
    if (own || shared) v.over[id] = { ...v.over[id], [f]: x }; else it[f][v.lang] = x;
  }];
}

/* ---------- the same text in other versions ---------- */
// An edit changes only the version it is made in. Where another version in the same language still prints the old text,
// one button makes the same change there. A text that already differs is never touched.
const edited = new Map(); // what was edited since the editor was opened -> { ver, id, f, was: earlier texts, at, fresh }
const peers = (id = ui.ver) => S.versionOrder.filter((x) => x !== id && S.versions[x].lang === S.versions[id].lang).map((x) => S.versions[x]);
const OWN = { summary: (v) => v.summary, headline: (v) => v.headline, city: (v) => v.city ?? S.profile.city }; // texts of a version, not of an entry
const textIn = (v, e) => (e.id ? (S.items[e.id] && v.show[e.id] ? value(S.items[e.id], e.id, v, e.f) : undefined) : OWN[e.f](v));
function remember(id, f) {
  const k = [ui.ver, id, f].join(' '), e = edited.get(k) || { ver: ui.ver, id, f, was: new Set(), at: 0 }, now = textIn(ver(), e);
  if (Date.now() - e.at > 1500 && now !== undefined) e.was.add(now);
  e.at = Date.now(); e.fresh = true;
  edited.set(k, e);
}
/** Versions where the old text of these edits still stands: [[edit, version]]. */
const behind = (list) => list.flatMap((e) => {
  const from = S.versions[e.ver], now = from && textIn(from, e);
  return now === undefined ? [] : peers(e.ver).filter((v) => { const t = textIn(v, e); return t !== undefined && t !== now && e.was.has(t); }).map((v) => [e, v]);
});
async function carry(list) {
  if (dirty) await flush();
  burst = 0;
  const done = behind(list);
  for (const [e, v] of done) {
    const now = textIn(S.versions[e.ver], e);
    if (e.id) v.over[e.id] = { ...v.over[e.id], [e.f]: now }; else v[e.f] = now;
  }
  if (!done.length) return;
  touch(); await flush(); render();
  removed(`Changed in ${places(done)}.`);
}
const places = (pairs) => { const n = [...new Set(pairs.map((p) => p[1].name))]; return n.length > 1 ? n.length + ' other versions' : n[0]; };
function offer() {
  const list = [...edited.values()].filter((e) => e.fresh);
  list.forEach((e) => { e.fresh = false; });
  const late = behind(list);
  if (late.length) toast(`Changed in ${S.versions[late[0][0].ver].name}.`, `Change in ${places(late)} too`, () => carry(list), 12000);
}
const live = (tag, cls, get, extra = {}) => { const e = h(tag, { class: cls, 'data-live': true, ...extra }); e.reload = () => { e.textContent = get(); e.classList.toggle('none', !e.textContent); }; e.reload(); return e; };

/* ---------- saving and undo ---------- */
let saveTimer, syncTimer, wordsTimer, dirty = false, since = 0, lastSnap = 0, settled = null, burst = 0, begun = 0;
const undos = [], redos = [];
/** Something was changed. A pause, or a few seconds of steady typing, starts a new step for Undo. */
function touch() {
  const now = Date.now();
  if (now - burst > 1200 || now - begun > 4000) {
    if (dirty && settled) seal();
    if (settled) { undos.push({ before: settled, at: spot() }); if (undos.length > 120) undos.shift(); }
    begun = now;
  }
  burst = now;
  redos.length = 0;
  if (!dirty) since = now;
  dirty = true;
  undoButtons();
  status('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, Math.max(0, Math.min(250, since + 1500 - now))); // steady typing must not put saving off
  stalePdf();
  if (ui.over === 'words') { clearTimeout(wordsTimer); wordsTimer = setTimeout(() => { if (ui.over === 'words' && !$('over').contains(document.activeElement)) drawOver(); }, 500); }
  scheduleSync(2000);
}
/** What a button does is a step of its own for Undo, however soon after typing it is pressed. */
function seal() {
  if (dirty) { settled = clone(S); if (undos.length) undos[undos.length - 1].after = settled; }
  burst = 0;
}
document.addEventListener('click', (e) => { if (e.target.closest?.('button')) seal(); }, true);
function undoButtons() { document.querySelectorAll('.undo').forEach((b) => { b.disabled = !undos.length; }); document.querySelectorAll('.redo').forEach((b) => { b.disabled = !redos.length; }); }
async function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  settled = clone(S);
  if (undos.length && !redos.length) undos[undos.length - 1].after = settled;
  if (Date.now() - lastSnap > 10 * 60e3) { lastSnap = Date.now(); snapshot(S, 'Automatic'); }
  if (await save(S)) status('Saved');
  else { status('Not saved!', true); toast('Could not save on this device. Save a backup from the menu.'); }
}
/** The field being typed in, so that Undo can put the cursor back into it. */
const field$ = (e) => e?.classList?.contains('ed') && e.closest('[data-sel]');
function spot() {
  const e = document.activeElement, u = field$(e);
  return u ? { ver: ui.ver, zoom: ui.zoom, sel: u.dataset.sel, i: [...u.querySelectorAll('.ed')].indexOf(e) } : null;
}
const fieldAt = (p) => p && document.querySelectorAll(`${wide.matches ? '#paper' : '#zoom'} [data-sel="${p.sel}"] .ed`)[p.i];
/** Put the cursor after `n` letters of a field. */
function caretAt(el, n) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let x = w.nextNode(), last = null;
  while (x && n > x.length) { n -= x.length; last = x; x = w.nextNode(); }
  const at = x || last, s = getSelection();
  el.focus({ preventScroll: true });
  if (at) s.collapse(at, x ? n : at.length); else caretEnd(el);
}
function step(from, to, back) {
  seal();
  const u = from.pop();
  if (!u) return;
  // Only that change is taken back or made again, so edits that arrived from another device since then stay.
  assignDeep(S, repair(back ? merge(u.after || S, S, u.before) : merge(u.before, S, u.after)));
  to.push(u);
  if (u.at && S.versions[u.at.ver] && u.at.ver !== ui.ver) ui.ver = u.at.ver;
  if (!wide.matches && u.at?.zoom && ui.zoom) ui.zoom = u.at.zoom;
  fixUi();
  const was = (fieldAt(u.at)?.innerText || '').replace(/\n/g, '');
  dirty = true; since = Date.now(); burst = 0;
  settled = clone(S);
  flush(); undoButtons();
  cancelAnimationFrame(drawTimer);
  render(); scheduleSync(2000);
  const e = wide.matches || ui.zoom ? fieldAt(u.at) : null;
  if (!e) return;
  // The cursor goes to the end of what changed.
  const now = e.innerText.replace(/\n/g, '');
  let k = 0; while (k < now.length && k < was.length && now[now.length - 1 - k] === was[was.length - 1 - k]) k++;
  let p = 0; while (p < now.length && p < was.length && now[p] === was[p]) p++;
  caretAt(e, Math.max(p, now.length - k));
}
const undo = () => step(undos, redos, true), redo = () => step(redos, undos, false);
function status(t, bad) { const e = $('status'); e.textContent = t; e.classList.toggle('bad', !!bad); }
function fixUi() {
  if (!S.versions[ui.ver]) ui.ver = S.versionOrder[0];
  if (ui.sel?.kind === 'item' && !S.items[ui.sel.id]) ui.sel = null;
}
async function replaceState(next, why) {
  await snapshot(S, why);
  seal();
  assignDeep(S, repair(clone(next)));
  ui.sel = null; fixUi();
  touch(); await flush(); render();
}
const removed = (text) => toast(text, 'Undo', undo);

// While text is being edited the screen is not rebuilt under it: other fields are refreshed in place.
const busy = () => { const a = document.activeElement; return !!a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };
let renderLater = false;
function showRemote() {
  if (!busy()) { render(); return; }
  document.querySelectorAll('#zoom .ed, #paper .ed, .field input, .field textarea, [data-live]').forEach((e) => { if (e !== document.activeElement) e.reload?.(); });
  renderLater = true;
}
document.addEventListener('focusout', () => setTimeout(() => { if (renderLater && !busy()) { renderLater = false; render(); } }, 250));

const PUSH_GAP = 5000, LOOK = 4000; // GitHub limits writes per hour; reading an unchanged file is free
let waiting = 0, lastPush = 0, failed = false;
function scheduleSync(ms) {
  if (!local.get('sync')) return;
  clearTimeout(syncTimer);
  // Steady typing must not put sync off for ever: go at the latest 5 s after the first unsent edit.
  if (ms !== 2000) waiting = 0; else waiting ||= Date.now();
  const wait = ms !== 2000 ? ms : Math.max(Math.min(ms, waiting + 5000 - Date.now()), lastPush + PUSH_GAP - Date.now(), 0);
  syncTimer = setTimeout(() => runSync(), wait);
}
let syncing = null, badKey = false;
function runSync(loud) {
  if (!local.get('sync')) return Promise.resolve();
  clearTimeout(syncTimer); waiting = 0;
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const r = await sync(() => S, async (next, before) => {
        assignDeep(S, repair(merge(before, S, next)));
        if (ui.sel?.kind === 'item' && !S.items[ui.sel.id]) document.activeElement?.blur?.();
        fixUi(); if (!dirty) settled = clone(S);
        stalePdf(); showRemote(); await save(S);
      });
      failed = badKey = false;
      if (r.pushed) lastPush = Date.now();
      if (!dirty) status(equal(local.get('base'), S) ? 'Synced' : 'Saved');
      if (r.conflicts) toast('The same text was edited on two devices. This one was kept; the other is in History.', 'History', () => { ui.open.history = true; openOver('menu'); });
      else if (loud) toast('Synced.');
    } catch (e) {
      failed = true;
      if (!(e instanceof SyncError)) console.error(e);
      badKey = e instanceof KeyError;
      status(badKey ? 'Not synced' : navigator.onLine ? 'Saved, not synced' : 'Saved, offline', badKey);
      if (loud) toast(e instanceof SyncError ? e.message : 'Sync failed. Your edits are saved here.');
    } finally {
      syncing = null;
      if (!document.hidden) scheduleSync(failed ? 20000 : equal(local.get('base'), S) ? LOOK : 2000);
    }
  })();
  return syncing;
}


/* ---------- what the sheet says ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function oneDate(s, lang, numbers = lang === 'pl') {
  const m = s.trim().match(/^(\d{1,2})\s*[./-]\s*(\d{4})$/);
  if (!m || +m[1] < 1 || +m[1] > 12) return s.trim();
  return numbers ? m[1].padStart(2, '0') + '.' + m[2] : MONTHS[m[1] - 1] + ' ' + m[2];
}
function dates(item, lang) {
  const n = lang === 'pl' || ver().onePage, end = item.now ? (lang === 'pl' ? 'obecnie' : 'present') : oneDate(item.end, lang, n);
  return [oneDate(item.start, lang, n), end].filter(Boolean).join(' – ').replace(/ (?!–)/g, '\u00a0');
}
const clause = (v) => tie(v.rodoText.replace(/ (przez|by) \{firma\}/g, '').replaceAll('{firma}', '').trim());
const url = (s) => (/^[a-z]+:/i.test(s.trim()) ? s.trim() : 'https://' + s.trim());
/** An address as it is printed: whole when short, otherwise the site and the last part of the path, with the cut shown. */
const shortUrl = (s, room) => {
  const b = bare(s).replace(/^(mailto|tel):/, ''), parts = b.replace(/[?#].*$/, '').split('/'), last = parts.at(-1);
  if (b.length <= room) return b;
  return parts[0] + '/…' + (parts.length > 2 && last && parts[0].length + last.length <= room + 9 ? '/' + last : '');
};
const bare = (s) => s.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/([^-])\/$/, '$1'); // an address ending in a hyphen keeps its slash, or the next line is read as its continuation
/** A profile shows as the name of its site, linked: nobody has to copy an address. Any other address stays as it is. */
const SITES = { 'linkedin.com': 'LinkedIn', 'lnkd.in': 'LinkedIn', 'huggingface.co': 'Hugging Face', 'github.com': 'GitHub', 'gitlab.com': 'GitLab', 'kaggle.com': 'Kaggle', 'medium.com': 'Medium', 'behance.net': 'Behance', 'dribbble.com': 'Dribbble', 'youtube.com': 'YouTube', 'scholar.google.com': 'Google Scholar', 'orcid.org': 'ORCID', 'stackoverflow.com': 'Stack Overflow', 'x.com': 'X', 'instagram.com': 'Instagram', 'facebook.com': 'Facebook', 't.me': 'Telegram' };
const siteOf = (s) => { const host = bare(s).split(/[/?#]/)[0].toLowerCase(), key = Object.keys(SITES).find((k) => host === k || host.endsWith('.' + k)); return SITES[key]; };
const siteName = (s) => siteOf(s) || bare(s);
/** The sign of a site, or a chain for a site without one. */
const siteIcon = (s) => (siteOf(s) || 'link').replace(/ /g, '').toLowerCase();
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('class', 'ico'); svg.setAttribute('aria-hidden', 'true'); svg.dataset.icon = name;
  p.setAttribute('d', ICONS[name]); p.setAttribute('fill', 'currentColor'); svg.append(p);
  return svg;
}
const linkList = () => S.profile.links.split('\n').filter((x) => x.trim());
/** Phone, email, links and city in this version's order; what it does not list yet goes last. */
function contactIds() {
  const all = ['phone', 'email', ...linkList(), 'city'], listed = (ver().order.contact || []).filter((x) => all.includes(x));
  return [...listed, ...all.filter((x) => !listed.includes(x))];
}
const phone = (s) => { const d = s.replace(/[^\d+]/g, ''), m = d.match(/^(?:\+?48)?(\d{3})(\d{3})(\d{3})$/); return m ? (d.length > 9 ? '+48 ' : '') + m.slice(1).join(' ') : s.trim(); };
const nb = (s) => s.replace(/ /g, '\u00a0');
const kindOf = (sec) => (sec.startsWith('own-') ? 'other' : sec); // a section of one's own works like "Other"
const types = () => [...TYPES, ...new Set([...ver().sections, ...Object.values(S.items).map((i) => i.type)].filter((t) => t.startsWith('own-')))];
const ownTitle = (sec) => Object.values(S.versions).map((v) => (v.titles[sec] || '').trim()).find(Boolean) || (ver().lang === 'pl' ? 'Nowa sekcja' : 'New section');
const secTitle = (sec) => (ver().titles[sec] || '').trim() || SECTION_TITLES[ver().lang][sec] || ownTitle(sec);
const plain = (s) => runs(s).map((r) => r.text).join('').replace(/\*+/g, '').trim();
const itemName = (id) => plain(value(S.items[id], id, ver(), 'title')) || plain(value(S.items[id], id, ver(), 'text').split('\n')[0]) || 'New entry';
const shownIn = (sec) => orderedItems(S, ver(), sec).filter((id) => ver().show[id]);
const isOn = (sec) => !ver().off[sec] && shownIn(sec).length > 0;
const same = (a, b) => !!a && !!b && key(a) === key(b);
const key = (s) => [s.kind, s.id || s.sec || ''].join('-');

// Start of each month's name in Polish and English, whatever its ending: styczeń, stycznia, January.
const MONTH_WORDS = [/^(stycz|jan)/, /^(lut|feb)/, /^(mar[zc]|mar)/, /^(kwie|apr)/, /^(maj|may)/, /^(czerw|jun)/, /^(lip|jul)/, /^(sierp|aug)/, /^(wrze|sep)/, /^(pa[zź]|oct)/, /^(lis|nov)/, /^(gru|dec)/];
/** "10.2025 – obecnie", typed as it reads, back to the start, end and "ongoing" of an entry. */
function readDates(text) {
  const one = (s) => {
    const t = s.trim().toLowerCase(), m = t.match(/^(\d{1,2})\s*[./-]\s*(\d{4})$/), w = t.match(/^(\p{L}{3,})\.?\s+(\d{4})(?:\s*r\.?)?$/u), i = w ? MONTH_WORDS.findIndex((x) => x.test(w[1])) : -1;
    return m ? m[1].padStart(2, '0') + '/' + m[2] : i >= 0 ? String(i + 1).padStart(2, '0') + '/' + w[2] : s.trim();
  };
  const [a, ...b] = untie(text).replace(/(\d{4})-(?=\d{4}|\d{1,2}[./]\d{4}|\p{L})/gu, '$1 – ').split(/\s*[–—]\s*|\s+-\s*|\s*-\s+/), end = b.join(' – ').trim();
  const now = /^(obecnie|nadal|teraz|present|now|current|ongoing|today)\.?$/i.test(end);
  return { start: one(a), end: now ? '' : one(end), now };
}
const city = () => ver().city ?? S.profile.city; // a version may name the city its own way

/* ---------- the sheet ---------- */
let photoSrc = null, photoKey = '';
async function readyPhoto() {
  const k = S.photo ? [S.photo.src.length, S.photo.src.slice(-60), S.photo.zoom, S.photo.x, S.photo.y].join() : '';
  if (k === photoKey) return;
  photoKey = k;
  const src = await cropPhoto(S.photo).catch(() => null);
  if (k !== photoKey) return;
  photoSrc = src;
  drawSheet();
  if (ui.zoom) drawZoom();
}
const home = (id) => S.items[id].type; // the section an entry stands in
const title = (sec) => (sec === 'contact' ? (ver().titles.contact || '').trim() || SECTION_TITLES[ver().lang].contact : secTitle(sec));

/**
 * One section of the CV, as it stands on the sheet. `edit`: its text is typed in place.
 * The same section fills the screen of a phone, only larger.
 */
function section(sec, edit) {
  const v = ver(), L = v.lang, side = SIDE.has(sec);
  const T = (get, set, ph, cls, o = {}) => (edit ? plainText(get, set, ph, cls, { lang: L, ...o }) : h('div', { class: cls, 'data-href': o.href }, tie(get())));
  const R = (get, set, ph, cls = '') => (edit ? richText(get, set, ph, cls, { lang: L }) : h('ul', { class: 'rich ' + cls }, get().split('\n').map((l) => l.replace(/^\s*[-–•]\s+/, '')).filter((l) => l.trim()).map((l) => h('li', {}, styled(tie(l))))));
  const unit = (sel, cls, kind, ...kids) => h('div', { class: `unit ${cls}${edit && same(ui.sel, sel) ? ' sel' : ''}`, 'data-sel': key(sel), 'data-unit': kind, 'data-drag': kind === 'entry' || kind === 'row' ? sel.id : undefined, onfocusin: () => edit && select(sel) }, kids);
  const when = (id) => HAS_DATES.has(kindOf(S.items[id].type)) && T(() => (S.items[id] ? dates(S.items[id], ver().lang) : ''), (x) => Object.assign(S.items[id], readDates(x)), L === 'pl' ? 'MM.RRRR – obecnie' : 'MM.YYYY – present', 'when opt', { dates: true });
  const org = (id) => { const ph = TYPE_UI[kindOf(S.items[id].type)][2]; return ph && h('div', { class: 'orgline' }, T(...bind(id, 'org'), ph, 'org opt', { entry: id, href: linkAt(id) === 'org' ? url(S.items[id].link) : undefined }), goes(id, 'org'), plus(id, 'org'), live('span', 'place', () => (S.items[id] ? tie(value(S.items[id], id, ver(), 'place').trim()) : ''))); };
  const name = (id) => T(...bind(id, 'title'), TYPE_UI[kindOf(S.items[id].type)][1], 't opt', { entry: id, href: linkAt(id) === 'title' ? url(S.items[id].link) : undefined });
  // The link of an entry: the same chain in every entry, right after the company's name (or after the title without one). Both open it.
  const goes = (id, where) => linkAt(id) === where && (wide.matches || !edit) && h('span', { class: 'goes' + (edit ? ' tap' : ''), 'data-href': url(S.items[id].link), onmousedown: keepFocus, onclick: (e) => { if (edit && wide.matches) { e.stopPropagation(); openLinkCard(id); } } }, '\u00a0', icon('link'));
  // An entry without a link has a button in the same place. It is on the screen only and takes no room on the sheet.
  const plus = (id, where) => edit && wide.matches && LINKED(id) && !linkAt(id) && (where === 'org') === !!value(S.items[id], id, ver(), 'org').trim() && h('button', { type: 'button', class: 'pluslink', 'data-ui': true, 'aria-label': 'Add link: ' + itemName(id), onmousedown: keepFocus, onclick: (e) => { e.stopPropagation(); openLinkCard(id); } }, '+ Link');
  const web = (id) => { // the address of an entry is edited here on the phone; on a computer the panel beside the entry has it
    if (!LINKED(id)) return null;
    const u = S.items[id].link.trim(), open = (e) => { if (!edit) return; e.stopPropagation(); openPop({ kind: 'link', id }, e.currentTarget.getBoundingClientRect()); };
    return edit && !wide.matches && h('button', { type: 'button', class: 'weblink', 'data-ui': true, onclick: open }, u ? h('span', {}, 'Link: ' + shortUrl(u, 40)) : 'Add link');
  };
  const text = (id, cls) => R(...bind(id, 'text'), { skills: 'Skill', experience: 'What you did', projects: 'What you did' }[S.items[id].type] || 'Details', cls + ' opt');
  // The title alone, then where, then when, then what was done.
  const draw = sec === 'languages' ? (id) => [name(id), T(...bind(id, 'text'), 'Level', 'val opt')]
    : (id) => [linkAt(id) === 'title' || (edit && wide.matches && LINKED(id) && !linkAt(id) && !value(S.items[id], id, ver(), 'org').trim()) ? h('div', { class: 'titleline' }, name(id), goes(id, 'title'), plus(id, 'title')) : name(id), h('div', { class: 'meta' }, sec === 'certificates' ? [when(id), org(id)] : [org(id), when(id)]), web(id), text(id, side ? '' : 'dots')];
  let body;
  if (sec === 'contact') {
    const ids = contactIds(); if (ui.newLink) ids.push('');
    const row = (id, i) => {
      let now = id; // the address while it is being changed
      const setLink = (x) => {
        const old = now, list = linkList(), at = list.indexOf(old); now = x.replace(/\n/g, ' ').trim();
        if (at < 0) list.push(now); else list[at] = now;
        S.profile.links = list.filter((l) => l).join('\n');
        if (old) for (const w of Object.values(S.versions)) if (w.order.contact) w.order.contact = w.order.contact.map((l) => (l === old ? now : l)).filter(Boolean);
      };
      const [get, set, ph, show, href, rest] = {
        phone: [() => S.profile.phone, (x) => { S.profile.phone = x; }, 'Phone', phone, (x) => 'tel:' + x.replace(/[^\d+]/g, '')],
        email: [() => S.profile.email, (x) => { S.profile.email = x; }, 'Email', null, (x) => 'mailto:' + x.trim()],
        city: [city, (x) => { remember('', 'city'); ver().city = x; }, 'City'],
      }[id] || [() => now, setLink, 'Link', edit ? bare : siteName, url, edit && wide.matches && (() => (now ? siteName(now) : ''))];
      if (!edit && !get().trim()) return null;
      const u = unit({ kind: 'contact', id }, 'row', 'row', icon(ICONS[id] && !linkList().includes(id) ? id : siteIcon(id)), T(() => (show ? show(get()) : get()), set, ph, 'val opt', { rest: rest || undefined, href: href && get().trim() ? href(get()) : undefined }),
        edit && !wide.matches && id && h('span', { class: 'updown', 'data-ui': true }, btn('↑', () => moveContact(id, -1), '', { 'aria-label': 'Move up', disabled: !i }), btn('↓', () => moveContact(id, 1), '', { 'aria-label': 'Move down', disabled: i === contactIds().length - 1 })));
      if (!id) u.classList.add('sel'); // a new link shows its empty line
      const val = u.querySelector('.val');
      if (edit && !['phone', 'email', 'city'].includes(id)) val.addEventListener('blur', () => { if (now) val.dataset.href = url(now); else delete val.dataset.href; u.querySelector('.ico').replaceWith(icon(siteIcon(now))); });
      u.token = () => (['phone', 'email', 'city'].includes(id) ? id : now);
      return u;
    };
    body = h('div', { class: 'rows' }, ids.map(row), edit && wide.matches && h('button', { type: 'button', class: 'addlink', 'data-ui': true, onclick: (e) => { e.stopPropagation(); addLink(); } }, '+ Add link'));
  } else if (sec === 'summary') return h('section', { class: 'sec summary inmain', 'data-sec': sec }, unit({ kind: 'summary' }, 'about', 'entry', R(() => ver().summary, (x) => { remember('', 'summary'); ver().summary = x; }, 'Two or three sentences about you', 'para')));
  else body = h('div', { class: 'items ' + sec, 'data-list': sec }, shownIn(sec).map((id) => unit({ kind: 'item', id }, 'entry', 'entry', draw(id))), !shownIn(sec).length && h('button', { type: 'button', class: 'addhere', 'data-ui': true, onclick: (e) => { e.stopPropagation(); addTo(sec, wide.matches && e.currentTarget.getBoundingClientRect()); } }, '+ Add'));
  // A phone number and an email need no heading on the sheet; opened on the phone, the section keeps its name.
  const head = !(sec === 'contact' && (!edit || wide.matches)) && unit({ kind: 'section', sec }, 'mh', 'heading', T(() => secTitle(sec), (x) => { ver().titles[sec] = x; }, SECTION_TITLES[L][sec] || ownTitle(sec), 'h'));
  return h('section', { class: 'sec ' + (side || sec === 'contact' ? 'inside' : 'inmain'), 'data-sec': sec, 'data-drag': sec === 'contact' ? undefined : sec }, head, body);
}
/** Name and role. */
function names(edit) {
  const T = (get, set, ph, cls) => (edit ? plainText(get, set, ph, cls, { lang: ver().lang }) : h('div', { class: cls, 'data-ph': ph }, tie(get())));
  return h('div', { class: 'unit names', 'data-sel': 'head-', onfocusin: () => edit && select({ kind: 'head' }) }, T(() => S.profile.name, (x) => { S.profile.name = x; }, 'Full name', 'name'), T(() => ver().headline, (x) => { remember('', 'headline'); ver().headline = x; }, 'Role', 'role opt'));
}
// A CV being started shows the usual sections before anything is in them. On screen only, never in the PDF.
const USUAL = new Set(['experience', 'projects', 'education', 'skills', 'languages', 'certificates']);
const waits = (sec) => !ver().off[sec] && !shownIn(sec).length && (sec.startsWith('own-') ? ver().titles[sec] !== undefined : USUAL.has(sec) && types().reduce((n, t) => n + shownIn(t).length, 0) < 6);
const sideSecs = (print) => ['contact', ...ver().sections.filter((s) => SIDE.has(s) && (isOn(s) || (!print && waits(s))))];
const mainSecs = (print) => [...(!ver().off.summary && (ver().summary.trim() || wide.matches) ? ['summary'] : []), ...ver().sections.filter((s) => s !== 'summary' && !SIDE.has(s) && (isOn(s) || (!print && waits(s))))];

const paint = (e, own) => { for (const [k, v] of Object.entries(palette(S.colours, own))) e.style.setProperty(k, v); };

/** Build the page from the data. On a laptop it is typed on directly; on a phone every part opens large. */
let printing = false;
function drawSheet(print) { // print: without what is on screen only
  print = print === true || printing;
  const v = ver(), edit = wide.matches, old = $('paper');
  hideTools();
  readyPhoto();
  const foot = v.rodo && clause(v), pic = v.photo && S.photo, room = v.photo && !S.photo && !print, begun = print || S.profile.phone.trim() || S.profile.email.trim();
  const paper = h('article', { id: 'paper', lang: v.lang, class: 'cv' + (v.onePage ? ' one' : '') + (edit ? ' edit' : '') + (pic || room ? ' withphoto' : '') + (begun ? '' : ' start') }, h('div', { class: 'back' }), h('div', { class: 'limit', 'data-ui': true }, 'End of the page'),
    h('div', { class: 'side' },
      pic && h('button', { type: 'button', class: 'pic', 'aria-label': 'Change photo', onclick: (e) => { e.stopPropagation(); openPop({ kind: 'photo' }, e.currentTarget.getBoundingClientRect()); } }, photoSrc && h('img', { src: photoSrc, alt: 'Photo' })),
      room && h('button', { type: 'button', class: 'pic empty', 'data-ui': true, onclick: (e) => { e.stopPropagation(); pickPhoto(); } }, h('b', {}, '+'), 'Add photo'),
      sideSecs(print).map((s) => section(s, edit))),
    h('div', { class: 'main' }, names(edit), mainSecs(print).map((s) => section(s, edit))),
    foot && h('div', { class: 'clause', 'data-sel': 'rodo-', onclick: (e) => { if (edit) { e.stopPropagation(); openPop({ kind: 'rodo' }, e.currentTarget.getBoundingClientRect()); } } }, foot));
  paint(paper);
  if (old) old.replaceWith(paper); else $('desk').prepend(paper);
  fitSheet();
}
/** Phone: which part of the sheet a tap means. The zones cover the whole page, so no tap can miss. */
function tapped(e) {
  if (wide.matches) return;
  const p = $('paper'), b = p.getBoundingClientRect(), x = e.clientX, y = e.clientY, foot = p.querySelector('.clause');
  if (y > b.bottom || y < b.top) return;
  const dark = [...p.querySelectorAll('.panel')].map((e) => e.getBoundingClientRect()), left = dark.some((d) => x < d.right && y >= d.top && y <= d.bottom);
  if (!left && foot && y > foot.getBoundingClientRect().top - 4) { openZoom('rodo'); return; }
  const hit = [...p.querySelectorAll((left ? '.side' : '.main') + ' .sec')].filter((s) => s.getBoundingClientRect().top <= y).at(-1);
  openZoom(hit ? hit.dataset.sec : left && !p.querySelector('.pic') ? 'contact' : 'head'); // above the first section: name and photo
}

/** Spacing, type size and page breaks for the text as it is now. */
function fitSheet() {
  const paper = $('paper');
  if (!paper) return;
  const room = $('stage').clientWidth - (wide.matches ? ($('stage').classList.contains('beside') ? 520 : 210) : 16), z = wide.matches ? Math.max(0.75, Math.min(1.15, room / A4.w)) : room / A4.w;
  paper.style.transform = `scale(${z.toFixed(4)})`;
  // A long name, address or link gets a little smaller to stay on one line; past that it wraps.
  for (const e of paper.querySelectorAll('.name, .rows .val')) {
    e.style.fontSize = e.style.whiteSpace = '';
    const fits = (e.clientWidth - 1) / e.scrollWidth, least = e.classList.contains('name') ? 0.75 : 0.88;
    if (e.scrollWidth <= e.clientWidth + 1) continue;
    e.style.fontSize = parseFloat(getComputedStyle(e).fontSize) * Math.max(least, fits) + 'px';
    if (fits < least) e.style.whiteSpace = 'pre-wrap';
  }
  fitted = layout(paper, ver().onePage);
  $('desk').style.width = A4.w * z + 'px'; $('desk').style.height = paper.offsetHeight * z + 'px';
  $('long').hidden = !fitted.over.length;
  if (ui.over === 'long' && !fitted.over.length) { ui.over = null; drawOver(); }
}
const overIds = () => fitted.over.map((u) => u.dataset.sel).filter((s) => s.startsWith('item-')).map((s) => s.slice(5));
/** After any edit: the text being typed stays as it is, everything around it is brought up to date. */
let drawTimer;
function stalePdf() {
  cancelAnimationFrame(drawTimer);
  drawTimer = requestAnimationFrame(() => {
    document.querySelectorAll('#paper [data-live], #zoom [data-live]').forEach((e) => e.reload());
    if ($('paper')?.contains(document.activeElement)) fitSheet(); else drawSheet();
  });
}

/* ---------- PDF ---------- */
const safe = (s) => s.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/[\\/:*?"<>|\s]+/g, '_');
/** No two versions share a file name: a later one that would adds its role, and a number only when even that is the same. */
function fileName(ending) {
  const taken = new Set();
  for (const id of S.versionOrder) {
    const v = S.versions[id], lang = v.lang.toUpperCase();
    // The version's name goes to the employer as part of the file name. The three it started with say nothing to them.
    const own = /^(Poland PL|Poland EN|Fellowships)( \d+)?$/.test(v.name.trim()) ? '' : safe(v.name.trim().replace(/\s+(PL|EN)$/i, ''));
    const name = (...more) => ['CV', safe(S.profile.name), own, ...more].filter(Boolean).join('_');
    const role = safe(v.headline).split('_').reduce((a, w) => ((a + '_' + w).length > 40 ? a : a ? a + '_' + w : w), '');
    let file = name(lang);
    if (taken.has(file.toLowerCase())) file = name(role, lang);
    for (let i = 2, base = file; taken.has(file.toLowerCase()); i++) file = base + '_' + i;
    taken.add(file.toLowerCase());
    if (id === ui.ver) return `${file}.${ending}`;
  }
}

/** Phones get the system share sheet (Files, mail, messengers); computers get a normal download. */
async function deliver(blob, name) {
  if (mobile && navigator.canShare) {
    for (const f of [new File([blob], name, { type: blob.type }), new File([blob], name + '.txt', { type: 'text/plain' })]) {
      if (blob.type !== 'application/json' && f.type !== blob.type) break;
      if (!navigator.canShare({ files: [f] })) continue;
      try { await navigator.share({ files: [f] }); return true; } catch (e) {
        if (e.name === 'AbortError') return false;
        if (e.name === 'NotAllowedError') { toast('Ready. Tap again.'); return false; }
      }
    }
  }
  if (mobile && installed) { toast('This device refused to share the file. Open the editor in Safari and try again.'); return false; }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  return true;
}

/** The sheet itself goes to the printer; the rest of the screen is left out by the style sheet. */
async function printCv() {
  document.activeElement?.blur?.();
  await readyPhoto(); drawSheet(true);
  if (fitted.over.length) { drawSheet(); openOver('long'); return; }
  window.print();
}

let ready = null; // a finished file waiting for a second tap, as phones allow sharing only right after a tap
async function download(kind, anyway) { closePop(); try { await toFile(kind, anyway); } finally { drawSheet(); } }
async function toFile(kind, anyway) {
  if (ui.sel && wide.matches) { document.activeElement?.blur?.(); select(null); }
  await readyPhoto();
  drawSheet(true);
  if (fitted.over.length) { openOver('long'); return; }
  const paper = $('paper'), v = ver(), odd = missing([...paper.querySelectorAll('.side,.main,.clause')].map((e) => e.textContent).join(''));
  if (odd.length) { toast(`These characters cannot be printed: ${odd.slice(0, 5).join(' ')}. Replace them first.`); return; }
  const foreign = Object.keys(S.items).filter((id) => v.show[id] && isOn(home(id)) && wrongLang(S.items[id], id, v));
  if (foreign.length && anyway !== true) { toast(`Still in ${LANG[other(v.lang)]}: ${foreign.map(itemName).join(', ')}.`, 'Download anyway', () => download(kind, true), 12000); return; }
  const mark = JSON.stringify([kind, ui.ver, S]), about = { title: `${S.profile.name} CV`.trim(), author: S.profile.name, lang: v.lang };
  try {
    const make = { pdf: () => makePdf(paper, { pages: fitted.pages, period: fitted.period, ...about }), docx: () => makeWord(paper, about), png: () => makeImage(paper, paper.offsetHeight) }[kind];
    if (ready?.mark !== mark) ready = { mark, blob: await make() };
    await deliver(ready.blob, fileName(kind));
  } catch (e) { console.error(e); toast('The file could not be made. Your text is safe.'); }
}

/* ---------- changes to the structure ---------- */
function hideItem(id) { delete ver().show[id]; if (ui.sel?.id === id) ui.sel = null; closePop(); touch(); render(); removed('Hidden in this version.'); }
/** An entry this version has never placed goes among the others by its start date, newest first. */
function place(id) {
  const v = ver(), sec = home(id), at = (x) => { const m = S.items[x].start.match(/^(\d{2})\/(\d{4})$/); return m ? m[2] + m[1] : ''; };
  if (!HAS_DATES.has(kindOf(sec)) || !at(id) || v.order[sec]?.includes(id)) return;
  const ids = orderedItems(S, v, sec).filter((x) => x !== id), i = ids.findIndex((x) => v.show[x] && at(x) && at(x) <= at(id));
  if (i >= 0) v.order[sec] = [...ids.slice(0, i), id, ...ids.slice(i)];
}
function showItem(id) { place(id); ver().show[id] = true; delete ver().off[home(id)]; closePop(); touch(); render(); }
function hideSection(sec) {
  if (sec.startsWith('own-') && !Object.values(S.items).some((i) => i.type === sec)) { ver().sections = ver().sections.filter((x) => x !== sec); delete ver().titles[sec]; } else ver().off[sec] = true;
  ui.sel = null; ui.zoom = null; closePop(); touch(); render(); removed('Section hidden.'); }
function showSection(sec) { delete ver().off[sec]; touch(); render(); }
function addItem(type, after) {
  const id = uid(), v = ver(), rest = orderedItems(S, v, type);
  S.items[id] = newItem(type);
  // Newest first: a new entry with dates starts at the top of its section.
  if (after) v.order[type] = rest.flatMap((x) => (x === after ? [x, id] : [x])); else if (HAS_DATES.has(kindOf(type))) v.order[type] = [id, ...rest];
  v.show[id] = true; delete v.off[type];
  if (!wide.matches) ui.zoom = type;
  ui.sel = { kind: 'item', id };
  closePop(); touch(); render(); writeIn(ui.sel);
}
/** Put the cursor into a part of the CV. */
function writeIn(sel) {
  const u = document.querySelector(`${wide.matches ? '#paper' : '#zoom'} [data-sel="${key(sel)}"]`), e = u?.querySelector('.ed');
  if (!e) return;
  u.scrollIntoView({ block: 'center' }); e.focus(); caretEnd(e);
}
function removeItem(id) {
  const t = S.items[id].type;
  delete S.items[id];
  for (const v of Object.values(S.versions)) { delete v.show[id]; delete v.over[id]; if (v.order[t]) v.order[t] = v.order[t].filter((x) => x !== id); }
}
/** An entry opened and never filled in should not stay behind. */
function dropEmpty(sel) {
  const i = sel?.kind === 'item' && S.items[sel.id];
  if (i && !['title', 'org', 'place', 'text'].some((f) => i[f].pl.trim() || i[f].en.trim()) && !i.link && !i.start && !i.end && !S.versionOrder.some((x) => S.versions[x].over[sel.id])) { removeItem(sel.id); touch(); return true; }
  return false;
}
/** Work on one part of the CV: its empty fields become visible. */
function select(sel) {
  if (same(ui.sel, sel)) return;
  const dropped = dropEmpty(ui.sel);
  offer();
  ui.sel = sel;
  if (ui.newLink && sel?.kind !== 'contact') { ui.newLink = false; if (!sel) drawSheet(); }
  document.querySelectorAll('.unit.sel').forEach((e) => e.classList.remove('sel'));
  if (sel) document.querySelectorAll(`[data-sel="${key(sel)}"]`).forEach((e) => e.classList.add('sel'));
  if (dropped) document.querySelectorAll('.unit.entry').forEach((e) => { if (!S.items[e.dataset.drag]) e.remove(); });
  fitSheet();
}
function addSection() {
  const sec = 'own-' + uid(), v = ver();
  v.sections = [...v.sections, sec]; v.titles[sec] = ownTitle(sec);
  if (!wide.matches) ui.zoom = sec;
  touch(); render();
  const e = document.querySelector(`${wide.matches ? '#paper' : '#zoom'} [data-sec="${sec}"] .h`);
  e.scrollIntoView({ block: 'center' }); e.focus(); getSelection().selectAllChildren(e);
}
function addLink() { ui.newLink = true; drawSheet(); if (ui.zoom) drawZoom(); const all = [...document.querySelectorAll(wide.matches ? '#paper .rows .ed' : '#zoom .rows .ed')]; all.at(-1)?.focus(); }
const hiddenIn = (sec) => orderedItems(S, ver(), sec).filter((id) => !ver().show[id]);
/** Add to a section: straight away, or with the hidden entries to choose from. */
function addTo(sec, at) { if (hiddenIn(sec).length && at) openPop({ kind: 'add', sec }, at); else addItem(sec); }
function setOrder(sec, ids) { ver().order[sec] = [...ids, ...orderedItems(S, ver(), sec).filter((x) => !ids.includes(x))]; }
function moveContact(id, d) {
  const ids = contactIds(), i = ids.indexOf(id);
  if (!ids[i + d]) return;
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  ver().order.contact = ids; touch(); render();
}
function moveItem(id, d) {
  const sec = home(id), ids = shownIn(sec), i = ids.indexOf(id);
  if (!ids[i + d]) return;
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  setOrder(sec, ids); touch(); render();
}
function setSections(list) { const v = ver(); v.sections = ['summary', ...list, ...[...v.sections, ...types()].filter((t, i, a) => t !== 'summary' && !list.includes(t) && a.indexOf(t) === i)]; }

/* ---------- laptop: what can be done with the block under the pointer ---------- */
let hot = null, coolTimer;
function hideTools() { clearTimeout(coolTimer); hot?.classList.remove('hot'); hot = null; $('tools').hidden = true; }
function showTools(u) {
  clearTimeout(coolTimer);
  if (u === hot) return;
  hideTools();
  const [kind, id] = u.dataset.sel.split(/-(.*)/s), sec = u.closest('.sec')?.dataset.sec, box = $('tools');
  const at = (e) => e.currentTarget.getBoundingClientRect();
  const kids = kind === 'item' ? [dragger(u), btn('Hide', () => hideItem(id)), LINKED(id) && btn('Link', () => openLinkCard(id), '', { onpointerdown: keepFocus, onmousedown: keepFocus }), btn('More', (e) => openPop({ kind: 'item', id }, at(e)))].filter(Boolean)
    : sec === 'contact' ? [u.dataset.unit === 'row' && dragger(u), btn('Add link', addLink)].filter(Boolean)
      : kind === 'summary' ? [btn('Hide', () => hideSection('summary'))]
        : kind === 'section' ? [dragger(u.closest('.sec')), btn('Add', (e) => addTo(sec, at(e))), btn('Hide', () => hideSection(sec))] : null;
  if (!kids) return;
  hot = u; u.classList.add('hot');
  box.replaceChildren(...kids); box.hidden = false;
  // They stand outside the page, level with the block, and never cover its text.
  const d = $('desk').getBoundingClientRect(), b = u.getBoundingClientRect(), right = sec !== 'contact' && !SIDE.has(sec);
  box.classList.toggle('right', right);
  box.style.left = right ? d.width + 8 + 'px' : -box.offsetWidth - 8 + 'px';
  box.style.top = Math.max(0, b.top - d.top - 4) + 'px';
}
/** Still on the way from the block to its buttons? */
function between(e) {
  const a = hot.getBoundingClientRect(), t = $('tools').getBoundingClientRect();
  return e.clientX >= Math.min(a.left, t.left) - 4 && e.clientX <= Math.max(a.right, t.right) + 4 && e.clientY >= Math.min(a.top, t.top) - 4 && e.clientY <= Math.max(a.bottom, t.bottom) + 4;
}
function track(e) {
  if (!wide.matches || dragging || ui.pop || e.pointerType === 'touch') return;
  const u = e.target.closest?.('#paper [data-sel]'), other = u && u !== hot && !/^(rodo|head)-/.test(u.dataset.sel);
  if (hot && !other && (u === hot || e.target.closest?.('#tools') || between(e))) { clearTimeout(coolTimer); return; }
  clearTimeout(coolTimer);
  if (other) coolTimer = setTimeout(() => showTools(u), hot ? 140 : 40); else if (hot) coolTimer = setTimeout(hideTools, 350);
}
/** Drag a block by its handle. Blocks trade places as the pointer passes them; arrow keys work too. */
let dragging = false;
function dragger(el) {
  const g = h('button', { type: 'button', class: 'grip', title: 'Drag to move' }, 'Move');
  const column = el.classList.contains('sec') ? el.classList.contains('inside') : null;
  const rows = () => [...el.parentElement.children].filter((x) => x.dataset.drag);
  const done = () => {
    const ids = rows().map((x) => x.dataset.drag);
    if (el.token) ver().order.contact = rows().map((x) => x.token()).filter(Boolean); else if (column === null) setOrder(home(el.dataset.drag), ids); else setSections([...ver().sections.filter((s) => SIDE.has(s) !== column && s !== 'summary'), ...ids]);
    touch(); render();
  };
  g.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], all = rows(), to = all[all.indexOf(el) + d];
    if (!to) return;
    e.preventDefault(); if (d < 0) to.before(el); else to.after(el);
    const id = el.token ? el.token() : el.dataset.drag; done();
    const again = document.querySelector(`#paper [data-drag="${CSS.escape(id)}"]`); showTools(again.classList.contains('sec') ? again.querySelector('.unit') : again); $('tools').querySelector('.grip').focus();
  });
  g.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); document.activeElement?.blur?.();
    g.setPointerCapture(e.pointerId);
    dragging = true; el.classList.add('drag');
    const before = rows().map((x) => x.dataset.drag).join(), box = $('stage');
    let y = e.clientY, tick;
    const move = () => {
      const over = rows().find((r) => { if (r === el) return false; const b = r.getBoundingClientRect(); return y > b.top && y < b.bottom; });
      if (!over) return;
      const all = rows(), a = all.indexOf(el), i = all.indexOf(over), b = over.getBoundingClientRect(), m = el.getBoundingClientRect();
      // With blocks of different height, trade only when that leaves the pointer on the moved block.
      if (i > a && y > b.bottom - m.height) over.after(el); else if (i < a && y < b.top + m.height) over.before(el);
    };
    const roll = () => { const b = box.getBoundingClientRect(), d = y < b.top + 50 ? -10 : y > b.bottom - 50 ? 10 : 0; if (d) { box.scrollTop += d; move(); } tick = requestAnimationFrame(roll); };
    const on = (ev) => { y = ev.clientY; move(); };
    const off = () => { cancelAnimationFrame(tick); dragging = false; g.removeEventListener('pointermove', on); el.classList.remove('drag'); if (rows().map((r) => r.dataset.drag).join() !== before) done(); else hideTools(); };
    g.addEventListener('pointermove', on);
    g.addEventListener('pointerup', off, { once: true }); g.addEventListener('pointercancel', off, { once: true });
    roll();
  });
  return g;
}

/* ---------- things that are not text on the sheet ---------- */
function details(sel) {
  const v = ver();
  if (sel.kind === 'item') {
    const id = sel.id, it = S.items[id];
    const mine = [...edited.values()].filter((e) => e.id === id && e.ver === ui.ver), late = behind(mine);
    const ids = shownIn(home(id)), i = ids.indexOf(id), step = (d) => { moveItem(id, d); openPop(sel); };
    return [
      !wide.matches && h('div', { class: 'btns three' }, btn('Hide', () => hideItem(id)), btn('Move up', () => step(-1), '', { disabled: i < 1 }), btn('Move down', () => step(1), '', { disabled: i > ids.length - 2 })),
      wrongLang(it, id, v) && h('p', { class: 'note' }, `This is the ${LANG[other(v.lang)]} text. What you type becomes the ${LANG[v.lang]} one.`),
      HAS_PLACE.has(kindOf(it.type)) && field('City', ...bind(id, 'place'), { lang: v.lang }),
      late.length > 0 && btn(`Change in ${places(late)} too`, () => { closePop(); carry(mine); }),
      btn('Delete from all versions', () => { removeItem(id); ui.sel = null; closePop(); touch(); render(); removed('Deleted from all versions.'); }, 'danger'),
    ];
  }
  if (sel.kind === 'save') return [h('div', { class: 'saves' }, btn('PDF', () => download('pdf'), 'main'), WORD && btn('Word', () => download('docx')), btn('Picture', () => download('png')))];
  if (sel.kind === 'open') return openCard();
  if (sel.kind === 'link') return linkCard(sel);
  if (sel.kind === 'versions') return versionList();
  if (sel.kind === 'version') return versionTools(sel.id);
  if (sel.kind === 'new') return [nameField(S.versions[sel.id])];
  if (sel.kind === 'colours') return colourCard();
  if (sel.kind === 'photo') return [photoCard(), btn('Hide photo in this version', () => { v.photo = false; ui.zoom = null; closePop(); touch(); render(); })];
  if (sel.kind === 'add') return [btn('New entry', () => addItem(sel.sec), 'main'), h('div', { class: 'list' }, hiddenIn(sel.sec).map((id) => h('div', { class: 'item' }, h('span', { class: 'grow' }, itemName(id)), btn('Show', () => showItem(id)))))];
  return [field('Text', () => ver().rodoText, (x) => { ver().rodoText = x; }, { rows: 6, lang: v.lang }), btn('Hide in this version', () => { v.rodo = false; ui.zoom = null; closePop(); touch(); render(); })];
}
const nodes = (x) => [x].flat(9).filter((n) => n instanceof Node);

/** Laptop: a small panel next to where it was opened. */
function openPop(sel, at) {
  hideTools();
  if ((/^(version|new)$/.test(sel.kind) && !S.versions[sel.id]) || (sel.kind === 'link' && (sel.words ? !sel.words.el.isConnected : !S.items[sel.id]))) { closePop(); return; } // taken back with Undo
  ui.pop = sel;
  const p = $('pop'), y = p.scrollTop;
  p.hidden = false;
  p.replaceChildren(h('div', { class: 'pophead' }, h('b', {}, { photo: 'Photo', colours: 'Colours', versions: 'CV versions', version: 'CV version', new: 'New CV', open: 'Open a CV', link: 'Link', save: 'Download', rodo: 'Consent' }[sel.kind] || (sel.kind === 'item' ? itemName(sel.id) : secTitle(sel.sec))), btn('Done', () => closePop())), ...nodes(details(sel)));
  p.scrollTop = y;
  p.classList.toggle('small', sel.kind === 'save');
  p.classList.toggle('clear', sel.kind === 'colours'); // the sheet stays in view while its colours change
  if (at) { p.dataset.x = at.left; p.dataset.y = at.bottom; }
  p.style.left = p.style.top = '';
  if (!wide.matches) { document.activeElement?.blur?.(); return; }
  const b = p.getBoundingClientRect();
  p.style.left = Math.max(12, Math.min(+p.dataset.x, innerWidth - b.width - 12)) + 'px';
  p.style.top = Math.max(64, Math.min(+p.dataset.y + 6, innerHeight - b.height - 12)) + 'px';
}
/** The side column and the accent, the same in every version. Text colours follow by themselves. */
function colourCard() {
  const row = (label, k) => {
    const now = () => S.colours[k] || COLOURS[k][0], box = h('div', { class: 'swatches', role: 'group', 'aria-label': label });
    const any = h('input', { type: 'color', 'aria-label': label + ', any colour' }), own = h('label', { class: 'swatch any', title: 'Any colour' }, any);
    const show = () => {
      any.value = now(); own.style.setProperty('--now', now());
      own.classList.toggle('on', !COLOURS[k].includes(now()));
      [...box.children].slice(0, -1).forEach((b, i) => { const on = COLOURS[k][i] === now(); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
      reset.disabled = !Object.keys(S.colours).length;
    };
    const set = (c) => { if (c === COLOURS[k][0]) delete S.colours[k]; else S.colours[k] = c; if (k === 'accent') for (const x of OF_ACCENT) delete S.colours[x]; rows.forEach((f) => f()); touch(); };
    any.addEventListener('input', () => set(any.value.toLowerCase()));
    box.append(...COLOURS[k].map((c, i) => { const b = btn('', () => set(c), 'swatch', { 'aria-label': COLOUR_NAMES[k][i], title: COLOUR_NAMES[k][i] }); b.style.background = c; return b; }), own);
    rows.push(show);
    return h('div', {}, h('div', { class: 'lab' }, label), box);
  };
  const rows = [], reset = btn('Reset', () => { S.colours = {}; rows.forEach((f) => f()); touch(); });
  // One thing at a time, or all the text of a column together.
  const pick = (label, get, set, clear) => {
    const input = h('input', { type: 'color' }), back = btn('↺', () => { clear(); rows.forEach((f) => f()); touch(); }, 'back1', { 'aria-label': label + ': back to the usual colour', title: 'Back to the usual colour' });
    input.addEventListener('input', () => { set(input.value.toLowerCase()); rows.forEach((f) => f()); touch(); });
    rows.push(() => { const [c, own] = get(); if (input.value !== c) input.value = c; back.hidden = !own; });
    return h('div', { class: 'one' }, h('label', {}, input, label), back);
  };
  const group = (label, parts) => {
    const texts = parts.filter(([k]) => k !== 'page').map(([k]) => k), all = pick('All text', () => [texts.every((k) => S.colours[k] === S.colours[texts[0]]) && S.colours[texts[0]] || palette(S.colours)[parts.find(([k]) => /text$/i.test(k))[2]], texts.some((k) => S.colours[k])], (c) => { for (const k of texts) S.colours[k] = c; }, () => { for (const k of texts) delete S.colours[k]; });
    all.classList.add('all');
    return h('div', { class: 'onecol', role: 'group', 'aria-label': label }, h('div', { class: 'lab' }, label), all, parts.map(([k, name, v]) => pick(name, () => [palette(S.colours)[v], !!S.colours[k]], (c) => { S.colours[k] = c; }, () => { delete S.colours[k]; })));
  };
  const card = [row('Side column', 'side'), row('Accent', 'accent'), group('Left column', PARTS.left), group('Right column', PARTS.right), h('div', { class: 'btns' }, reset)];
  rows.forEach((f) => f());
  return card;
}
function closePop() { ui.pop = null; const p = $('pop'); p.hidden = true; p.replaceChildren(); }

/* ---------- phone: one section of the CV on the whole screen, typed on directly ---------- */
function openZoom(sec) { $('toast').hidden = true; ui.zoom = sec; ui.sel = null; drawZoom(); $('zoom').scrollTop = 0; }
function closeZoom() { $('toast').hidden = true; document.activeElement?.blur?.(); if (dropEmpty(ui.sel)) touch(); ui.zoom = null; ui.sel = null; ui.newLink = false; render(); offer(); }
function drawZoom() {
  const sec = ui.zoom, box = $('zoom'), y = box.scrollTop;
  box.hidden = !sec || wide.matches;
  if (box.hidden) { box.replaceChildren(); return; }
  const done = btn('Done', closeZoom, 'main done'), list = types().includes(sec);
  box.className = 'cv edit big'; paint(box, false); // typing here stays dark on white
  let body;
  if (sec === 'head') body = h('div', {}, names(true));
  else if (sec === 'rodo') body = h('div', { class: 'plain' }, h('h2', {}, 'Consent'), nodes(details({ kind: sec })));
  else {
    body = section(sec, true);
    if (sec === 'contact') { body.append(btn('Add link', addLink, 'weblink')); } else {
      if (sec === 'summary') body.prepend(h('h2', {}, SECTION_TITLES[ver().lang].summary));
      if (list) body.querySelectorAll('.unit.entry').forEach((u) => u.append(btn('⋯', () => openPop({ kind: 'item', id: u.dataset.drag }), 'dots3', { 'aria-label': 'Options' })));
      body.append(...(list ? hiddenIn(sec) : []).map((id) => h('div', { class: 'away' }, h('span', {}, itemName(id)), btn('Show', () => showItem(id)))), btn('Hide this section', () => hideSection(sec), 'quiet'));
    }
  }
  box.replaceChildren(h('div', { class: 'zbar' }, list && btn('Add', () => addItem(sec), '', { 'aria-label': 'Add to ' + secTitle(sec) }), arrow('undo', undo), arrow('redo', redo), styleBtns(), done), body);
  box.scrollTop = y;
}

async function setPhoto(f) {
  const u = URL.createObjectURL(f), had = !!S.photo;
  try {
    const img = new Image(); img.src = u; await img.decode();
    const k = Math.min(1, 1100 / Math.max(img.width, img.height)), c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // a see-through PNG would turn black
    g.drawImage(img, 0, 0, c.width, c.height);
    seal();
    S.photo = { src: c.toDataURL('image/jpeg', 0.85), zoom: 1, x: 0.5, y: 0.3 }; ver().photo = true;
    $('toast').hidden = true;
    touch(); render();
    if (had) removed('Photo replaced.');
  } catch { toast('This photo could not be opened. Try a JPG or PNG.'); } finally { URL.revokeObjectURL(u); }
}
function pickPhoto() {
  const pick = h('input', { type: 'file', accept: 'image/*', id: 'pick', hidden: true });
  $('pick')?.remove();
  document.body.append(pick);
  pick.addEventListener('change', async () => {
    const f = pick.files[0];
    pick.remove();
    if (f) await setPhoto(f);
  });
  pick.click();
}
function photoCard() {
  const box = h('div', { class: 'photo' });
  const redraw = async () => { const src = await cropPhoto(S.photo); if (src) box.replaceChildren(h('img', { src, alt: '' })); };
  const slide = (label, k, min, max) => {
    const r = h('input', { type: 'range', min, max, step: 0.01, 'aria-label': label });
    r.value = S.photo[k];
    r.addEventListener('input', () => { S.photo[k] = +r.value; redraw(); touch(); });
    return h('label', { class: 'slide' }, h('span', {}, label), r);
  };
  if (S.photo) redraw();
  return h('div', { class: 'photobox' },
    h('div', { class: 'photorow' }, S.photo && box,
      h('div', { class: 'grow' },
        S.photo && [slide('Zoom', 'zoom', 1, 3), slide('Left, right', 'x', 0, 1), slide('Up, down', 'y', 0, 1)],
        h('div', { class: 'btns' }, btn(S.photo ? 'Replace' : 'Choose photo', pickPhoto),
          S.photo && btn('Remove', () => { S.photo = null; touch(); render(); removed('Photo removed.'); }, 'plain')))));
}

/* ---------- menu, page view, "too long" ---------- */
const nameField = (v) => { const f = field('Name', () => v.name, (x) => { v.name = x; bar(); }, { placeholder: 'Company or job' }); f.querySelector('input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) closePop(); }); return f; };
function versionTools(id) {
  const v = S.versions[id];
  if (!v) return [];
  return [
    nameField(v),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Language'), seg([['pl', 'Polish'], ['en', 'English']], v.lang, (l) => { if (l === v.lang) return; if (v.rodoText === RODO[v.lang]) v.rodoText = RODO[l]; v.lang = l; touch(); render(); }, 'Language')),
    h('div', { class: 'btns' }, btn('Duplicate', () => newCv(id)), S.versionOrder.length > 1 && btn('Delete', () => deleteVersion(id), 'danger')),
  ];
}
function versionList() {
  return [h('div', { class: 'list' }, S.versionOrder.map((id) => h('div', { class: 'item' }, btn(verName(id), () => (id === ui.ver ? closePop() : setVersion(id)), 'grow row' + (id === ui.ver ? ' on' : ''), { 'aria-current': id === ui.ver ? 'true' : undefined }), btn('⋯', () => openPop({ kind: 'version', id }), 'dots', { 'aria-label': 'Options for ' + verName(id) })))),
    btn('+ New CV', () => newCv(), 'main')];
}
/** A copy of a version, ready to be named. The versions already there do not change. */
function newCv(from) {
  if (!S.versions[from]) from = ui.ver;
  dropEmpty(ui.sel);
  const id = uid(), v = clone(S.versions[from]), base = v.name.trim().replace(/ \d+$/, ''), names = S.versionOrder.map(verName);
  let n = 2; while (names.includes(`${base} ${n}`)) n++;
  v.name = `${base} ${n}`.trim();
  S.versions[id] = v; S.versionOrder = [...S.versionOrder, id];
  touch(); ui.over = null; setVersion(id);
  const at = $('versions').querySelector('.on,.pick').getBoundingClientRect();
  openPop({ kind: 'new', id }, at);
  $('pop').querySelector('input').select();
}
function deleteVersion(id) {
  const name = verName(id), i = S.versionOrder.indexOf(id);
  delete S.versions[id]; S.versionOrder = S.versionOrder.filter((x) => x !== id);
  if (ui.ver === id) { ui.ver = S.versionOrder[Math.max(0, i - 1)]; local.set('ver', ui.ver); ui.sel = null; ui.zoom = null; }
  closePop(); touch(); render(); removed(`${name} deleted.`);
}
/** Connecting: a computer takes the key as text; a phone or tablet takes a photo of the code on a connected device. */
async function join(token, repo) {
  try { await connect(token, repo); await runSync(true); ui.open.pair = 0; render(); } catch (e) { toast(e instanceof SyncError ? e.message : 'Could not connect.'); }
}
function scan() {
  const pick = h('input', { type: 'file', accept: 'image/*', id: 'pick', hidden: true });
  if (mobile) pick.setAttribute('capture', 'environment');
  $('pick')?.remove(); document.body.append(pick);
  pick.addEventListener('change', async () => {
    const f = pick.files[0];
    pick.remove();
    if (!f) return;
    const key = await readPair(f).catch(() => null);
    if (key) await join(key.token, key.repo); else toast('No code found in this photo. Move closer and try again.');
  });
  pick.click();
}
let pairTimer;
const KEY_PAGE = 'https://github.com/settings/personal-access-tokens/new?name=CV%20editor&expires_in=366&contents=write';
const site = (cfg) => (/^https/.test(location.protocol) ? location.origin + location.pathname : `https://${cfg.repo.split('/')[0].toLowerCase()}.github.io/cv-editor/`);
function devices(cfg, when) {
  const f = { token: '', repo: cfg?.repo || '' };
  const enter = [mobile && h('div', { class: 'btns' }, btn('Scan code', scan, 'main')),
    field('Access key', () => '', (x) => { f.token = x; }, { type: 'password', plain: true, free: true }),
    !cfg && field('Private GitHub repository', () => '', (x) => { f.repo = x; }, { free: true, placeholder: 'login/name', plain: true }),
    h('div', { class: 'btns' }, btn('Connect', () => join(f.token, f.repo), mobile ? '' : 'main'), !mobile && h('a', { class: 'link', href: KEY_PAGE, target: '_blank', rel: 'noopener noreferrer' }, 'Make a key on GitHub'))];
  if (!cfg) return enter;
  const step = !!ui.open.pair, go = (n) => () => { clearTimeout(pairTimer); ui.open.pair = n; if (n) pairTimer = setTimeout(go(0), 120e3); render(); }; // the code does not stay on the screen
  return [h('p', { class: 'note' }, badKey ? `GitHub no longer accepts the key for ${cfg.repo}.` : `Connected to ${cfg.repo}.` + (when('synced') ? ` Last synced ${when('synced')}.` : '')),
    badKey && enter,
    step && h('div', { class: 'pair' }, h('b', {}, 'Point the camera of the other device at this code'), qr(pairText(site(cfg), cfg)), h('small', {}, 'It gives access to your CV. Show it to nobody.'), h('div', { class: 'btns' }, btn('Done', go(0), 'main'))),
    !step && h('div', { class: 'btns' }, !badKey && btn('Connect another device', go(1)), !badKey && btn('Sync now', async () => { await runSync(true); render(); }), btn('Disconnect here', async () => { await disconnect(); badKey = false; render(); toast('Disconnected. Your CV is still on this device.'); }))];
}
function menuScreen() {
  const cfg = local.get('sync');
  const hist = h('div', {});
  if (ui.open.history) history().then((l) => hist.replaceChildren(...(l.length ? l.map((s) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, new Date(s.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })), h('small', {}, s.why)), btn('Restore', async () => { await replaceState(s.state, 'Before restoring'); ui.over = null; render(); toast('Restored.'); }))) : [h('p', { class: 'note' }, 'Nothing here yet.')])));
  const when = (k) => local.get(k) && new Date(local.get(k)).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const part = (title, ...kids) => h('section', { class: 'part' }, h('h2', {}, title), kids);
  const v = ver(), gone = types().filter((t) => !isOn(t)), other = part('Other devices', devices(cfg, when)), bare = !cfg && !Object.keys(S.items).length;
  return [
    bare && other, // nothing here yet: the CV is most likely on another device
    part('Sections', h('div', { class: 'btns' }, v.off.summary && btn('Show ' + SECTION_TITLES[v.lang].summary, () => { ui.over = null; showSection('summary'); }), !v.photo && btn('Show photo', () => { v.photo = true; ui.over = null; touch(); render(); }), !v.rodo && btn('Show consent', () => { v.rodo = true; ui.over = null; touch(); render(); }),
      gone.map((t) => btn((v.off[t] ? 'Show ' : 'Add ') + secTitle(t), () => { ui.over = null; if (v.off[t] && shownIn(t).length) showSection(t); else if (hiddenIn(t).length) { hiddenIn(t).forEach((id) => { v.show[id] = true; }); showSection(t); } else { addItem(t); } })), btn('+ New section', () => { ui.over = null; render(); addSection(); }))),
    part('Colours', h('div', { class: 'btns' }, btn('Change colours', () => { ui.over = null; render(); openPop({ kind: 'colours' }, { left: innerWidth, bottom: 60 }); $('stage').scrollTop = 0; }))),
    !bare && other,
    part('Backup', when('backup') && h('p', { class: 'note' }, 'Last saved ' + when('backup') + '.'),
      h('div', { class: 'btns' }, btn('Save backup', async () => { if (await deliver(new Blob([JSON.stringify(S)], { type: 'application/json' }), 'cv-backup-' + new Date().toISOString().slice(0, 10) + '.json')) { local.set('backup', Date.now()); render(); } }), btn('Open a CV', (e) => { const at = e.currentTarget.getBoundingClientRect(); ui.over = null; render(); openPop({ kind: 'open' }, at); }))),
    part('History', ui.open.history ? hist : h('div', { class: 'btns' }, btn('Show earlier versions', () => { ui.open.history = true; render(); }))),
  ];
}
/** The CV does not fit on its one page: say what is left over instead of exporting a cut file. */
function longScreen() {
  const ids = overIds(), whole = types().filter((t) => isOn(t) && shownIn(t).every((id) => ids.includes(id)));
  return [h('p', {}, `${ver().name} is about ${fitted.lines} ${fitted.lines === 1 ? 'line' : 'lines'} too long for one page. Shorten any text, or hide what does not fit:`),
    h('div', { class: 'list' }, whole.map((t) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, secTitle(t)), h('small', {}, 'Whole section')), btn('Hide', () => { ver().off[t] = true; touch(); render(); }))),
      ids.filter((id) => !whole.includes(home(id))).map((id) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, itemName(id)), h('small', {}, secTitle(home(id)))), btn('Hide', () => { delete ver().show[id]; touch(); render(); }))))];
}
/* ---------- keywords of a job ad ---------- */
/** Every text this version prints, skills first, with the place it stands in. */
function printed() {
  const v = ver(), list = types().filter(isOn).sort((a, b) => (kindOf(b) === 'skills') - (kindOf(a) === 'skills')).flatMap((sec) => shownIn(sec).flatMap((id) => ['title', 'org', 'text'].flatMap((f) => value(S.items[id], id, v, f).split('\n').map((l) => ({ text: plain(l), sec, sel: { kind: 'item', id }, line: kindOf(sec) === 'skills' && f === 'text' })))));
  return [{ text: plain(v.headline), sec: 'head', sel: { kind: 'head' } }, ...list, ...(v.off.summary ? [] : [{ text: plain(v.summary.replace(/\n/g, ' ')), sec: 'summary', sel: { kind: 'summary' } }])].filter((t) => t.text);
}
/** Bring a place of the CV into view and mark the words there for a moment. */
let markTimer;
function show(at, said) {
  if (!wide.matches) { ui.over = null; render(); openZoom(at.sec); }
  const u = document.querySelector(`${wide.matches ? '#paper' : '#zoom'} [data-sel="${key(at.sel)}"]`);
  if (!u) return;
  u.scrollIntoView({ block: 'center' });
  clearTimeout(markTimer);
  u.classList.add('found');
  if (said && window.Highlight) {
    const w = document.createTreeWalker(u, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const n = w.currentNode, i = untie(n.data).indexOf(said); if (i >= 0) { const g = document.createRange(); g.setStart(n, i); g.setEnd(n, i + said.length); CSS.highlights.set('found', new window.Highlight(g)); break; } }
  }
  markTimer = setTimeout(() => { document.querySelectorAll('.found').forEach((e) => e.classList.remove('found')); window.CSS?.highlights?.delete('found'); }, 3500);
}
const opened = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const setText = (id, lines) => { ver().over[id] = { ...ver().over[id], text: lines.join('\n') }; }; // in this version only
function addSkill(label) {
  seal();
  const v = ver(); let id = shownIn('skills').at(-1);
  if (!id) { id = uid(); S.items[id] = newItem('skills'); v.show[id] = true; }
  delete v.off.skills;
  setText(id, [...value(S.items[id], id, v, 'text').split('\n').filter((l) => l.trim()), opened(label)]);
  touch(); render(); removed(`${opened(label)} added to ${secTitle('skills')}.`);
}
function useWording(hit, label) {
  seal();
  const { id } = hit.at.sel;
  setText(id, value(S.items[id], id, ver(), 'text').split('\n').map((l) => (plain(l) === hit.at.text ? opened(label) : l)));
  touch(); render(); removed(`${hit.at.text} is now ${opened(label)}.`);
}
function wordsScreen() {
  const v = ver(), ad = v.ad || '', list = ui.open.list, typing = ui.open.ad && !list;
  const pick = seg([['', 'Job ad'], ...directions(v.lang).map((d) => [d.name, d.name])], list || '', (x) => { ui.open.list = x || null; ui.open.ad = !v.ad; render(); $('over').scrollTop = 0; }, 'Compare with');
  pick.classList.add('wraps');
  if (typing) {
    const box = h('textarea', { rows: 12, 'aria-label': 'Job ad', placeholder: 'Paste the whole job ad', class: 'ad' }); box.value = ad;
    const go = () => { const t = box.value.trim(); if (t === ad.trim() && !t) return; if (t !== ad) { seal(); if (t) v.ad = t; else delete v.ad; touch(); } ui.open.ad = !t; document.activeElement?.blur?.(); render(); $('over').scrollTop = 0; };
    box.addEventListener('paste', () => { if (!box.value.trim()) setTimeout(go); });
    return [pick, box, h('div', { class: 'btns' }, btn('Compare', go, 'main'), ad && btn('Cancel', () => { ui.open.ad = false; render(); }))];
  }
  const all = list ? directions(v.lang).find((d) => d.name === list).all : keywords(ad).all, texts = printed(), foreign = !list && adLanguage(ad) !== v.lang;
  const found = all.map((k) => ({ k, hit: inCv(k, texts) })), title = found.find((f) => f.k.kind === 'j');
  const group = (name, kids) => kids.length > 0 && h('section', { class: 'part' }, h('h2', {}, name), h('div', { class: 'chips' }, kids));
  const chip = (f, act, label, cls = '') => btn(f.k.label, act, 'chip ' + cls, { 'aria-label': label });
  const mine = found.filter((f) => f.hit?.exact), others = found.filter((f) => f.hit && !f.hit.exact), none = found.filter((f) => !f.hit && f.k.kind !== 'j');
  return [pick,
    !list && h('div', { class: 'item adname' }, h('div', { class: 'grow' }, h('span', {}, title ? title.k.label : ad.split('\n')[0].slice(0, 90)), h('small', {}, foreign ? `The ad is in ${LANG[other(v.lang)]}, this CV is in ${LANG[v.lang]}` : title && !title.hit ? 'This job title is not in your CV' : '')), title && !title.hit && btn('Edit role', () => { ui.over = null; if (!wide.matches) openZoom('head'); else render(); document.querySelector(`${wide.matches ? '#paper' : '#zoom'} .role`)?.focus(); }), btn('Edit ad', () => { ui.open.ad = true; render(); })),
    !all.length && h('p', { class: 'note' }, 'No keywords found in this text.'),
    group('In your CV', mine.map((f) => chip(f, () => show(f.hit.at, f.hit.said), `Show ${f.k.label}`, 'has'))),
    others.length > 0 && h('section', { class: 'part' }, h('h2', {}, 'Other wording in your CV'), h('div', { class: 'list' }, others.map((f) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, f.k.label), h('small', {}, 'Your CV: ' + f.hit.said)), !foreign && !f.hit.loose && f.hit.at.line && f.hit.said === f.hit.at.text ? btn('Replace', () => useWording(f.hit, f.k.label)) : btn('Show', () => show(f.hit.at, f.hit.said)))))),
    group('Not in your CV', none.map((f) => (['l', 'c'].includes(f.k.kind) ? h('span', { class: 'chip' }, f.k.label) : chip(f, () => addSkill(f.k.label), `Add ${f.k.label} to ${secTitle('skills')}`, 'add')))),
  ];
}
function openOver(x) { if (!wide.matches && ui.sel) select(null); closePop(); hideTools(); ui.over = x; render(); $('over').scrollTop = 0; }
function drawOver() {
  if (ui.over !== 'menu') { ui.open.pair = 0; clearTimeout(pairTimer); }
  const o = $('over'), y = o.scrollTop, x = ui.over;
  o.hidden = !x; $('veil').hidden = o.hidden || (x === 'words' && wide.matches); // the sheet stays open to work on beside the keywords
  $('stage').classList.toggle('beside', x === 'words');
  o.classList.toggle('sheetlong', x === 'long');
  if (o.hidden) o.replaceChildren(); else {
    o.replaceChildren(h('div', { class: 'bar' }, h('b', {}, { long: 'Does not fit on one page', words: 'Keywords' }[x] || 'Menu'), btn('Close', () => { ui.over = null; render(); })), h('div', { class: 'fields' }, nodes({ long: longScreen, words: wordsScreen }[x]?.() || menuScreen())));
    o.scrollTop = y;
  }
}

/* ---------- frame ---------- */
function setVersion(id) { dropEmpty(ui.sel); offer(); ui.ver = id; ui.zoom = null; ui.sel = null; closePop(); local.set('ver', id); render(); $('stage').scrollTop = 0; }
const verName = (id) => S.versions[id].name.trim() || 'Untitled';
/** Computer: a tab for each version. Phone: the current one, which opens the list. New CV stands beside them on both. */
function bar() {
  const now = h('button', { type: 'button', class: 'pick', 'aria-label': `CV version: ${verName(ui.ver)}`, onclick: (e) => openPop({ kind: 'versions' }, e.currentTarget.getBoundingClientRect()) }, h('span', {}, verName(ui.ver)));
  const make = btn(h('span', {}, h('b', {}, '+'), h('i', {}, ' New CV')), newCv, 'newcv', { 'aria-label': 'New CV' });
  if (!wide.matches) { $('versions').replaceChildren(now, make); return; }
  const old = $('versions').querySelector('.tabs')?.scrollLeft || 0;
  const tabs = h('div', { class: 'tabs' }, S.versionOrder.map((id) => { const on = id === ui.ver; return h('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), title: verName(id), onclick: (e) => (on ? openPop({ kind: 'version', id }, e.currentTarget.getBoundingClientRect()) : setVersion(id)) }, h('span', {}, verName(id))); }));
  const all = btn(`All ${S.versionOrder.length}`, (e) => openPop({ kind: 'versions' }, e.currentTarget.getBoundingClientRect()), 'all');
  $('versions').replaceChildren(tabs, all, make);
  all.hidden = true; all.hidden = tabs.scrollWidth <= tabs.clientWidth + 1; // the list is offered only when the tabs do not fit
  tabs.scrollLeft = old;
  const t = tabs.querySelector('.on'), a = t.getBoundingClientRect(), b = tabs.getBoundingClientRect();
  if (a.left < b.left) tabs.scrollLeft -= b.left - a.left; else if (a.right > b.right) tabs.scrollLeft += a.right - b.right;
}
/**
 * Every browser on a phone, and every app that opens pages in a window of its own, keeps its own data. One without the CV
 * says so and connects from here, instead of showing an empty sheet. After a scan it offers the way to Safari.
 */
let handOver = null; // the address that opens this connection in Safari, for as long as the card stands
function firstCard() {
  const box = $('first'), alone = mobile && !hasEntries(S) && !local.get('sync') && !local.get('alone');
  $('open').hidden = hasEntries(S) || alone; $('desk').classList.toggle('waits', alone); // still measured, only not seen
  box.hidden = !alone && !handOver;
  if (alone) box.replaceChildren(h('h2', {}, 'This browser is not connected to your CV'), h('p', {}, 'On the laptop open Menu, press Connect another device, and take a photo of the code.'), btn('Scan code', scan, 'main'), h('div', { class: 'btns' }, btn('Open a file or link', (e) => openPop({ kind: 'open' }, e.currentTarget.getBoundingClientRect())), btn('Start an empty CV', () => { local.set('alone', 1); render(); })));
  else if (handOver) box.replaceChildren(h('h2', {}, 'Your CV is here'), h('p', {}, 'If there is an ✕ in the top corner, this window may not keep it. Safari does.'), h('a', { class: 'button main', href: handOver }, 'Open in Safari'), h('div', { class: 'btns' }, btn('Stay here', () => { handOver = null; render(); })));
  else box.replaceChildren();
}
function render() {
  firstCard();
  bar(); drawOver(); drawSheet(); drawZoom();
  if (ui.pop) openPop(ui.pop);
}
/** Fit the app into the part of the screen the on-screen keyboard leaves free. */
function fit() {
  const vv = window.visualViewport, a = $('app');
  if (!vv || vv.scale > 1.05) return;
  a.style.top = vv.offsetTop + 'px'; a.style.height = vv.height + 'px';
  document.documentElement.style.setProperty('--kb', Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) + 'px'); // panels stand above the keyboard
}
/** Bold and italic appear above selected text. */
function formatBar() {
  const s = getSelection(), f = $('format'), el = document.activeElement;
  const on = wide.matches && !s.isCollapsed && s.rangeCount && el?.classList.contains('rich') && el.contains(s.anchorNode);
  f.hidden = !on;
  if (!on) return;
  const r = s.getRangeAt(0).getBoundingClientRect();
  f.style.left = Math.max(8, r.left + r.width / 2 - f.offsetWidth / 2) + 'px'; f.style.top = Math.max(64, r.top - f.offsetHeight - 8) + 'px';
}

const isEmpty = (s) => !s || (!Object.keys(s.items).length && !s.photo && !Object.values(s.profile).some((x) => String(x).trim()) && !Object.values(s.versions).some((v) => (v.summary || v.headline || '').trim()));
/**
 * A link that carries a CV fills an empty editor. A CV with edits, or one that is synced, is never replaced:
 * the linked one goes to History. Opening the same link again changes nothing. Returns what to tell, if anything.
 */
let linked = null; // the other CV after a link was opened: the one from the link if it only went to History, else the one it replaced
const tellLink = (t) => t && toast(t, linked && (/^Your CV is open/.test(t) ? 'Undo' : 'Open it'), async () => { await replaceState(linked, 'Before the CV from the link'); linked = null; }, 15000);
async function openLink() {
  linked = null;
  const hash = location.hash;
  if (!hasCv(hash)) return null;
  const clean = () => window.history.replaceState(null, '', location.pathname + location.search); // personal data does not stay in the address bar
  let cv;
  try { cv = fromHash(hash); if (!isState(cv)) throw 0; repair(cv); } catch { clean(); return 'The link is incomplete. Copy the whole link and open it again.'; }
  const origin = local.get('origin'), text = (s) => ({ ...s, photo: null }), untouched = !!S && !!origin && equal(text(S), text(repair(origin)));
  // Nothing written yet, or nothing changed since it came: take the linked CV. A photo already added here stays.
  if (!local.get('sync') && (!hasEntries(S) || untouched)) {
    const old = isEmpty(S) ? null : clone(S), ask = !untouched;
    if (old) await snapshot(old, 'Before the CV from the link');
    const next = { ...clone(cv), photo: cv.photo || S?.photo || null };
    S = next;
    if (!await save(S, cv)) return 'This browser does not keep data, so edits will be gone when you close it.'; // the address keeps the CV
    local.set('linked', cv);
    clean();
    if (old && ask) { linked = old; return 'Your CV is open. What was here before is in History.'; }
    return null;
  }
  const known = equal(local.get('linked'), cv) || (!!origin && equal(repair(origin), cv));
  if (!known) { await snapshot(cv, 'CV from the link'); local.set('linked', cv); }
  clean();
  if (!known) linked = cv;
  return known ? null : 'Your CV here was kept. The one from the link is in History.';
}

/** The third version the editor used to start with goes, unless something was changed in it. */
async function dropFellowships() {
  const v = S?.versions.fel, was = local.get('origin')?.versions?.fel, blank = v && !v.headline && !v.summary && !Object.keys(v.show).length && !Object.keys(v.over).length;
  if (!v || local.get('nofel') || S.versionOrder.length < 2 || !(blank || (was && equal(v, repair({ versions: { fel: was }, versionOrder: ['fel'] }).versions.fel)))) return;
  if (!blank) await snapshot(S, 'With Fellowships');
  delete S.versions.fel; S.versionOrder = S.versionOrder.filter((x) => x !== 'fel');
  if (was) { const o = local.get('origin'); delete o.versions.fel; o.versionOrder = o.versionOrder.filter((x) => x !== 'fel'); local.set('origin', o); }
  local.set('nofel', 1);
  await save(S);
}

/** A CV from a backup file, a saved link, or the editor file that carries one. */
function readCv(text) {
  const link = text.match(/#cv=[\w-]+/), seed = text.match(/<script type="application\/json" id="seed">([\s\S]*?)<\/script>/);
  try { const x = link ? fromHash(link[0]) : JSON.parse(seed ? seed[1] : text); return isState(x) ? x : null; } catch { return null; }
}
async function openCv(text) {
  const x = readCv(text), first = !hasEntries(S);
  if (!x) { toast('There is no CV in this. It takes a backup file or your whole CV link.'); return; }
  if (!x.photo && first) x.photo = S.photo;
  await replaceState(x, 'Before opening a CV');
  if (first) local.set('origin', S);
  closePop(); ui.over = null; render();
  if (!first) toast('Opened. The CV that was here is in History.', 'Undo', undo);
}
function openCard() {
  const file = h('input', { type: 'file', accept: '.json,.txt,.html,application/json,text/plain,text/html', hidden: true });
  file.addEventListener('change', async () => { if (file.files[0]) await openCv(await file.files[0].text()); });
  const link = field('Or paste your CV link', () => '', (x) => { if (x.trim()) openCv(x); }, { free: true, plain: true, placeholder: 'https://' });
  return [btn('Choose a file', () => file.click(), 'main'), link, file];
}

/** Move to a new version of the editor without being asked, but never while something is being typed or chosen. */
function keepUpdated() {
  const sw = navigator.serviceWorker, mine = new URL(document.querySelector('script[src^="app.js"]').src).searchParams.get('v');
  let late = false, looked = Date.now();
  const go = async () => {
    if (!late || printing || dragging || (!document.hidden && (busy() || ui.pop || ui.over || ui.zoom || !$('toast').hidden))) return;
    late = false;
    if (dirty) await flush();
    if (ui.sel) dropEmpty(ui.sel);
    sessionStorage.setItem('cv-editor:scroll', $('stage').scrollTop);
    location.reload();
  };
  const ask = () => new Promise((ok) => { const c = new MessageChannel(); c.port1.onmessage = (e) => ok(e.data); setTimeout(ok, 3000); sw.controller?.postMessage('build', [c.port2]); });
  const check = async () => { const now = await ask(); if (now && now !== mine) { late = true; go(); } };
  sw.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    const look = () => { if (navigator.onLine && Date.now() - looked > 60e3) { looked = Date.now(); reg.update().catch(() => {}); } };
    setInterval(look, 5 * 60e3);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) look(); });
    addEventListener('focus', look); addEventListener('online', look);
  }).catch((e) => console.error(e));
  sw.addEventListener('controllerchange', check);
  setInterval(go, 2000);
  document.addEventListener('visibilitychange', go);
}

/** Opened by the code on a connected device: connect with the key it carries. The key has already left the address. */
async function joinByCode(key) {
  const [, repo, token, rest] = key.match(/^([\w.-]+\/[\w.-]+)~(\w+)(~s)?$/) || [];
  if (!token) { toast('The code was not read in full. Scan it again.'); return; }
  toast('Connecting…', null, null, 60e3);
  try {
    if (dirty) await flush();
    await connect(token, repo);
    await runSync();
    if (failed) throw new SyncError(badKey ? 'GitHub no longer accepts this key.' : 'Connected, but the CV has not arrived yet. It comes when the connection is back.');
  } catch (e) { toast(e instanceof SyncError ? e.message : 'Could not connect. Scan the code again.', null, null, 12000); return; }
  // A page cannot tell the window of a code scanner, which may keep nothing, from Safari. So the way to Safari is always offered.
  const iphone = /iPhone|iPad/.test(navigator.userAgent) && !installed && !rest;
  handOver = iphone ? `x-safari-${location.origin}${location.pathname}#key=${repo}~${token}~s` : null;
  render();
  if (iphone) { $('toast').hidden = true; $('stage').scrollTop = 0; } else toast('Connected. Your CV is here.', null, null, 6000);
}
const codeIn = () => { const m = location.hash.match(/^#key=(.+)/); if (m) window.history.replaceState(null, '', location.pathname + location.search); return m && m[1]; };

async function start() {
  await loadFonts();
  S = await load();
  // The laptop file carries the prepared CV inside. It never replaces a CV that is already on this device.
  let seed = null;
  try { seed = JSON.parse($('seed')?.textContent || 'null'); } catch { /* no prepared CV */ }
  if (isState(seed)) {
    const empty = !S || (!Object.keys(S.items).length && !S.profile.name.trim());
    const origin = local.get('origin');
    if (!empty && origin && !equal(origin, repair(seed))) {
      // A newer file: take its changes, keep everything edited here since the previous one.
      await snapshot(S, 'Before the newer file');
      S = repair(merge(origin, S, seed)); await save(S); local.set('origin', seed);
    }
    if (empty) { S = repair(seed); await save(S); local.set('origin', S); /* where edits on every device with this file began */ } else if (!local.get('seeded')) await snapshot(repair(seed), 'Prepared CV from this file');
    local.set('seeded', 1);
  }
  if (S) repair(S);
  const told = await openLink();
  await dropFellowships();
  S ||= initialState();
  ui.ver = S.versions[local.get('ver')] ? local.get('ver') : S.versionOrder[0];
  settled = clone(S);
  $('format').append(...styleBtns().childNodes);
  render();
  status('Saved');
  $('stage').scrollTop = +sessionStorage.getItem('cv-editor:scroll') || 0; sessionStorage.removeItem('cv-editor:scroll');
  tellLink(told);
  addEventListener('hashchange', async () => { // the link opened in a tab where the editor already runs
    const code = codeIn();
    if (code) { joinByCode(code); return; }
    if (!hasCv(location.hash)) return;
    await flush();
    const before = S, said = await openLink();
    await dropFellowships();
    if (S !== before) { settled = clone(S); undos.length = redos.length = 0; undoButtons(); ui.sel = null; fixUi(); render(); }
    tellLink(said);
  });
  navigator.storage?.persist?.().catch(() => {});
  wide.addEventListener('change', () => { ui.sel = null; closePop(); ui.zoom = null; render(); });
  addEventListener('resize', () => { fitSheet(); bar(); });
  addEventListener('pagehide', flush);
  document.addEventListener('selectionchange', formatBar);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { flush(); clearTimeout(syncTimer); if (!equal(local.get('base'), S)) runSync(); } else scheduleSync(100);
  });
  addEventListener('online', () => { scheduleSync(300); });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (ui.pop) closePop(); else if (ui.over) { ui.over = null; render(); } else if (ui.zoom) closeZoom(); else if (ui.sel) { document.activeElement?.blur?.(); select(null); } }
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      // The letter, or its place on a keyboard that types another alphabet.
      const k = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : { KeyZ: 'z', KeyY: 'y', KeyP: 'p', KeyK: 'k' }[e.code];
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && k !== 'p') return;
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); } else if (k === 'y') { e.preventDefault(); redo(); } else if (k === 'p') { e.preventDefault(); printCv(); } else if (k === 'k') { e.preventDefault(); openLinkCard(); }
    }
    if (/^Arrow(Up|Down)$/.test(e.key) && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) walk(e);
  });
  for (const [q, f] of [['#undo', undo], ['#redo', redo]]) { const b = document.querySelector(q); b.addEventListener('click', f); b.addEventListener('mousedown', keepFocus); b.addEventListener('pointerdown', keepFocus); }
  addEventListener('beforeinput', (e) => { if (/^history(Undo|Redo)$/.test(e.inputType) && e.target.isContentEditable) { e.preventDefault(); if (e.inputType === 'historyUndo') undo(); else redo(); } else if (/^format(?!Bold|Italic)/.test(e.inputType)) e.preventDefault(); }, true);
  addEventListener('beforeprint', () => { printing = true; drawSheet(); }); addEventListener('afterprint', () => { printing = false; drawSheet(); });
  $('open').addEventListener('click', (e) => openPop({ kind: 'open' }, e.currentTarget.getBoundingClientRect()));
  $('pdf').addEventListener('click', (e) => { e.stopPropagation(); const b = e.currentTarget.getBoundingClientRect(); if (ui.pop?.kind === 'save') closePop(); else openPop({ kind: 'save' }, { left: b.right - 220, bottom: b.bottom }); });
  $('menu').addEventListener('click', () => openOver('menu'));
  $('keys').addEventListener('click', () => { ui.open.ad = !ver().ad; ui.open.list = null; openOver('words'); });
  $('long').addEventListener('click', () => openOver('long'));
  // A picture may also be dropped anywhere on the editor, or pasted.
  const filesIn = (d) => !!d && [...d.types].includes('Files'), picture = (d) => [...d?.files || []].find((f) => /^image\//.test(f.type)), over = (on) => $('stage').classList.toggle('dropping', on);
  addEventListener('dragover', (e) => { if (filesIn(e.dataTransfer)) { e.preventDefault(); over(true); } });
  addEventListener('dragleave', (e) => { if (!e.relatedTarget) over(false); });
  addEventListener('drop', (e) => { over(false); if (!filesIn(e.dataTransfer)) return; e.preventDefault(); const f = picture(e.dataTransfer), other = e.dataTransfer.files[0]; if (f) setPhoto(f); else if (/\.(json|txt|html)$/i.test(other?.name)) other.text().then(openCv); else toast('This is not a picture.'); });
  addEventListener('paste', (e) => { const f = picture(e.clipboardData); if (f && !e.clipboardData.getData('text/plain')) { e.preventDefault(); e.stopPropagation(); setPhoto(f); } }, true);
  $('veil').addEventListener('click', () => { ui.over = null; render(); });
  $('stage').addEventListener('click', (e) => { if (!wide.matches) tapped(e); else if (ui.sel && !e.target.closest('.unit,#tools')) select(null); });
  document.addEventListener('pointermove', track);
  document.addEventListener('pointerdown', (e) => { if (wide.matches && e.pointerType === 'touch') { const u = e.target.closest?.('#paper [data-sel]:not(.clause)'); if (u) setTimeout(() => showTools(u), 60); } });
  document.addEventListener('beforeinput', (e) => { hideTools(); if (ui.pop?.kind === 'link' && !$('pop').contains(e.target)) closePop(); });
  document.addEventListener('click', (e) => { // a link in a text shows where it leads
    const a = e.target.closest?.('.lnk');
    if (!a) return;
    e.preventDefault();
    if (wide.matches && a.closest('#paper.edit') && getSelection().isCollapsed) { const w = wordsAt(); if (w) openPop({ kind: 'link', words: w }, a.getBoundingClientRect()); }
  });
  document.addEventListener('pointerdown', (e) => { if (ui.pop && !$('pop').contains(e.target)) closePop(); }, true);
  if (window.visualViewport) { fit(); visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); }
  // The same editor open in a second tab: take over what that tab saved.
  addEventListener('storage', (e) => {
    if (e.key !== STATE_KEY || !e.newValue || dirty) return;
    try { const n = JSON.parse(e.newValue).state; if (isState(n) && !equal(n, S)) { assignDeep(S, repair(n)); fixUi(); settled = clone(S); stalePdf(); showRemote(); } } catch { /* ignore a half-written value */ }
  });
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) keepUpdated();
  const code = window.cvKey || codeIn();
  delete window.cvKey;
  if (code) joinByCode(code); else scheduleSync(300);
}
start();
