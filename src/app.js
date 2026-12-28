import {
  HAS_DATES, HAS_PLACE, RODO, SIDE, SECTION_TITLES, TYPES, TYPE_UI, assignDeep, clone, equal, initialState, isState, merge,
  newItem, orderedItems, other, repair, uid, value, wrongLang,
} from './model.js';
import { STATE_KEY, SyncError, connect, history, load, local, save, snapshot, sync } from './store.js';
import { A4, cropPhoto, loadFonts, makePdf, missing } from './pdf.js';
import { layout } from './sheet.js';

let S;
// sel: the part being typed in. zoom: the section that fills a phone screen. over: 'menu' or 'long' on top. pop: small panel (laptop).
const ui = { ver: null, sel: null, zoom: null, over: null, pop: null, more: null, newLink: false, open: {} };
let fitted = { pages: 1, over: [], lines: 0, period: A4.h };
const wide = matchMedia('(min-width: 900px)'); // the sheet is edited in place; narrower screens get cards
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
function toast(text, action, fn) {
  const t = $('toast');
  t.replaceChildren(h('span', {}, text), action ? btn(action, () => { t.hidden = true; fn(); }) : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 6000 : 4000);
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
function check(label, get, set, again) {
  const c = h('input', { type: 'checkbox', checked: !!get() });
  c.addEventListener('change', () => { set(c.checked); touch(); if (again) render(); });
  return h('label', { class: 'check' }, c, h('span', {}, label));
}
function seg(options, cur, set, label) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, t]) => btn(t, () => set(v), '', { 'aria-pressed': String(v === cur) })));
}

/* ---------- text you edit where it stands ---------- */
/** **bold** and *italic* as separate runs. */
const runs = (text) => text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((p) => (/^\*\*[^*]+\*\*$/.test(p) ? { text: p.slice(2, -2), bold: true } : /^\*[^*]+\*$/.test(p) ? { text: p.slice(1, -1), italics: true } : { text: p }));
const styled = (line) => runs(line).map((r) => (r.bold ? h('b', {}, r.text) : r.italics ? h('i', {}, r.text) : r.text));
const mark = (t, m) => { const [, a, b, c] = t.match(/^(\s*)([\s\S]*?)(\s*)$/); return b ? a + m + b + m + c : t; };

/** Polish typography: a one-letter word never stays alone at the end of a line. */
const tie = (s) => s.replace(/(^|[\s\u00a0(])([aiouwzAIOUWZ]) (?=\S)/g, '$1$2\u00a0').replace(/(\d) (?=\d{3}(?!\d))/g, '$1\u00a0');
const untie = (s) => s.replace(/\u00a0/g, ' ');

/** Read an edited line back to text with **bold** and *italic*. */
function readLine(node) {
  const out = [];
  const walk = (n, b, i) => {
    if (n.nodeType === 3) {
      const text = n.data.replace(/\u00a0/g, ' ').replace(/\n/g, ' '), last = out[out.length - 1];
      if (last && last.b === b && last.i === i) last.t += text; else if (text) out.push({ t: text, b, i });
      return;
    }
    if (n.nodeType !== 1) return;
    const w = n.style?.fontWeight, bold = /^(B|STRONG)$/.test(n.tagName) || w === 'bold' || +w >= 600;
    n.childNodes.forEach((c) => walk(c, b || (bold && w !== 'normal'), i || /^(I|EM)$/.test(n.tagName) || n.style?.fontStyle === 'italic'));
  };
  walk(node, false, false);
  return out.map((r) => (r.b ? mark(r.t, '**') : r.i ? mark(r.t, '*') : r.t)).join('');
}
const caretEnd = (n) => { const s = getSelection(), r = document.createRange(); r.selectNodeContents(n); r.collapse(false); s.removeAllRanges(); s.addRange(r); };

function plainText(get, set, ph, cls = '', o = {}) {
  const el = h(o.tag || 'div', { class: 'ed ' + cls, 'data-ph': ph, role: 'textbox', 'aria-label': ph, lang: o.lang, spellcheck: true, 'data-href': o.href });
  el.setAttribute('contenteditable', 'plaintext-only');
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  const shown = () => tie(o.join ? get().split('\n').map((x) => x.trim()).filter(Boolean).join(o.join) : get());
  el.textContent = shown();
  el.reload = () => { if (untie(el.textContent) !== untie(shown())) el.textContent = shown(); };
  el.addEventListener('blur', () => { if (el.textContent !== shown()) { el.textContent = shown(); fitSheet(); } });
  el.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) { e.preventDefault(); const all = [...el.closest('#paper, #zoom, #pop')?.querySelectorAll('.ed') || []].filter((x) => x.offsetParent); (all[all.indexOf(el) + 1] || el).focus(); } });
  el.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); });
  el.addEventListener('input', () => { const t = el.textContent.replace(/\u00a0/g, ' ').replace(/\n/g, ''); if (!t) el.textContent = ''; set(t); touch(); });
  return el;
}

/** Several lines, each its own bullet. Enter starts the next one. */
function richText(get, set, ph, cls = '', o = {}) {
  const el = h('ul', { class: 'ed rich ' + cls, contentEditable: 'true', 'data-ph': ph, role: 'textbox', 'aria-multiline': 'true', 'aria-label': ph, lang: o.lang, spellcheck: true });
  const fill = () => { el.replaceChildren(...(get() || '').split('\n').map((l) => { const x = h('li', {}, styled(tie(l.replace(/^\s*[-–•]\s+/, '')))); if (!x.firstChild) x.append(h('br')); return x; })); blank(); };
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
      el.replaceChildren(...(lines.length ? lines : ['']).map((l) => { const x = h('li', {}, styled(l)); if (!x.firstChild) x.append(h('br')); return x; }));
      caretEnd(el.lastChild);
    }
    blank(); set(read()); touch();
  };
  el.reload = () => { if (read() !== (get() || '').trim()) fill(); };
  el.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) { e.preventDefault(); split(); changed(); } });
  el.addEventListener('paste', (e) => {
    e.preventDefault();
    e.clipboardData.getData('text/plain').split(/\r?\n/).map((l) => l.replace(/^\s*[-–•]\s+/, '').trim()).filter(Boolean).forEach((l, i) => { if (i) split(); document.execCommand('insertText', false, l); });
    changed();
  });
  el.addEventListener('input', changed);
  el.addEventListener('blur', () => { fill(); fitSheet(); });
  fill();
  return el;
}
const keepFocus = (e) => e.preventDefault();
const styleBtns = () => h('span', { class: 'fmt' }, [['bold', h('b', {}, 'B'), 'Bold'], ['italic', h('i', {}, 'I'), 'Italic']].map(([cmd, t, n]) => btn(t, () => { if (document.activeElement?.classList.contains('rich')) document.execCommand(cmd); else toast('Select some text first.'); }, '', { onpointerdown: keepFocus, onmousedown: keepFocus, 'aria-label': n, title: n })));

/** Text of an item as this version shows it. Editing writes this version's language, or its own text if it has one. */
function bind(id, f) {
  return [() => value(S.items[id], id, ver(), f), (x) => { const v = ver(); if (v.over[id]) v.over[id][f] = x; else S.items[id][f][v.lang] = x; }];
}
const live = (tag, cls, get, extra = {}) => { const e = h(tag, { class: cls, 'data-live': true, ...extra }); e.reload = () => { e.textContent = get(); e.classList.toggle('none', !e.textContent); }; e.reload(); return e; };

/* ---------- saving and undo ---------- */
let saveTimer, pdfTimer, syncTimer, dirty = false, lastSnap = 0, settled = null, burst = 0;
const undos = [];
function touch() {
  if (Date.now() - burst > 1200 && settled) { undos.push({ before: settled }); if (undos.length > 60) undos.shift(); }
  burst = Date.now();
  dirty = true;
  $('undo').disabled = !undos.length;
  status('Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
  stalePdf();
  scheduleSync(2000);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  settled = clone(S);
  if (undos.length) undos[undos.length - 1].after = settled;
  if (Date.now() - lastSnap > 10 * 60e3) { lastSnap = Date.now(); snapshot(S, 'Automatic'); }
  if (await save(S)) status('Saved');
  else { status('Not saved!', true); toast('Could not save on this device. Save a backup from the menu.'); }
}
async function undo() {
  if (dirty) await flush();
  const u = undos.pop();
  if (!u) return;
  // Take back only that change, so edits that arrived from another device since then stay.
  assignDeep(S, repair(merge(u.after || S, S, u.before)));
  fixUi();
  dirty = true; burst = 0;
  await flush();
  if (undos.length) undos[undos.length - 1].after = settled;
  $('undo').disabled = !undos.length;
  stalePdf(); render(); scheduleSync(2000);
}
function status(t, bad) { const e = $('status'); e.textContent = t; e.classList.toggle('bad', !!bad); }
function fixUi() {
  if (!S.versions[ui.ver]) ui.ver = S.versionOrder[0];
  if (ui.sel?.kind === 'item' && !S.items[ui.sel.id]) ui.sel = null;
}
async function replaceState(next, why) {
  await snapshot(S, why);
  assignDeep(S, repair(clone(next)));
  ui.sel = null; fixUi();
  burst = 0; touch(); await flush(); render();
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
let syncing = null;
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
      failed = false;
      if (r.pushed) lastPush = Date.now();
      if (!dirty) status(equal(local.get('base'), S) ? 'Synced' : 'Saved');
      if (r.conflicts) toast('The same text was edited on two devices. This one was kept; the other is in History.', 'History', () => { ui.open.history = true; openOver('menu'); });
      else if (loud) toast('Synced.');
    } catch (e) {
      failed = true;
      if (!(e instanceof SyncError)) console.error(e);
      status(navigator.onLine ? 'Saved, not synced' : 'Saved, offline');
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
function clause(v) {
  const c = v.company.trim();
  return tie((c ? v.rodoText.replaceAll('{firma}', c) : v.rodoText.replace(/ (przez|by) \{firma\}/g, '').replaceAll('{firma}', '')).trim());
}
const url = (s) => (/^[a-z]+:/i.test(s.trim()) ? s.trim() : 'https://' + s.trim());
const bare = (s) => s.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const phone = (s) => { const d = s.replace(/[^\d+]/g, ''), m = d.match(/^(?:\+?48)?(\d{3})(\d{3})(\d{3})$/); return m ? (d.length > 9 ? '+48 ' : '') + m.slice(1).join(' ') : s.trim(); };
const nb = (s) => s.replace(/ /g, '\u00a0');
const secTitle = (sec) => (ver().titles[sec] || '').trim() || SECTION_TITLES[ver().lang][sec];
const plain = (s) => s.replace(/\*+/g, '').trim();
const itemName = (id) => plain(value(S.items[id], id, ver(), 'title')) || plain(value(S.items[id], id, ver(), 'text').split('\n')[0]) || 'New entry';
const shownIn = (sec) => orderedItems(S, ver(), sec).filter((id) => ver().show[id]);
const isOn = (sec) => !ver().off[sec] && shownIn(sec).length > 0;
const same = (a, b) => !!a && !!b && key(a) === key(b);
const key = (s) => [s.kind, s.id || s.sec || ''].join('-');

/** "10.2025 – obecnie", typed as it reads, back to the start, end and "ongoing" of an entry. */
function readDates(text) {
  const one = (s) => {
    const t = s.trim().toLowerCase(), m = t.match(/^(\d{1,2})\s*[./-]\s*(\d{4})$/), w = t.match(/^([a-z]{3})[a-z]*\.?\s+(\d{4})$/), i = w ? MONTHS.findIndex((x) => x.toLowerCase() === w[1]) : -1;
    return m ? m[1].padStart(2, '0') + '/' + m[2] : i >= 0 ? String(i + 1).padStart(2, '0') + '/' + w[2] : s.trim();
  };
  const [a, ...b] = untie(text).split(/\s*[–—]\s*|\s+-\s*|\s*-\s+/), end = b.join(' – ').trim();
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
const ICONS = { // Material Icons, Apache 2.0
  phone: 'M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.500c.6 0 1 .4 1 1 0 1.300.2 2.500.6 3.600.1.4 0 .7-.2 1z',
  email: 'M20 4H4c-1.100 0-2 .9-2 2v12c0 1.100.9 2 2 2h16c1.100 0 2-.9 2-2V6c0-1.100-.9-2-2-2zm0 4-8 5-8-5V6l8 5 8-5z',
  city: 'M12 2C8.100 2 5 5.100 5 9c0 5.300 7 13 7 13s7-7.700 7-13c0-3.900-3.100-7-7-7zm0 9.500a2.500 2.500 0 0 1 0-5 2.500 2.500 0 0 1 0 5z',
  link: 'M11.990 2C6.470 2 2 6.480 2 12s4.470 10 9.990 10C17.520 22 22 17.520 22 12S17.520 2 11.990 2zm6.930 6h-2.950a15.650 15.650 0 0 0-1.380-3.560A8.030 8.030 0 0 1 18.920 8zM12 4.040c.830 1.200 1.480 2.530 1.910 3.960h-3.820c.430-1.430 1.080-2.760 1.910-3.960zM4.260 14C4.100 13.360 4 12.690 4 12s.100-1.360.260-2h3.380c-.080.660-.140 1.320-.140 2 0 .680.060 1.340.140 2H4.260zm.820 2h2.950c.320 1.250.780 2.450 1.380 3.560A7.987 7.987 0 0 1 5.080 16zm2.950-8H5.080a7.987 7.987 0 0 1 4.330-3.560A15.650 15.650 0 0 0 8.030 8zM12 19.960c-.830-1.200-1.480-2.530-1.910-3.960h3.820c-.430 1.430-1.080 2.760-1.910 3.960zM14.340 14H9.660c-.090-.660-.160-1.320-.160-2 0-.680.070-1.350.160-2h4.680c.090.650.160 1.320.160 2 0 .680-.070 1.340-.160 2zm.250 5.560c.600-1.110 1.060-2.310 1.380-3.560h2.950a8.030 8.030 0 0 1-4.330 3.560zM16.360 14c.080-.660.140-1.320.140-2 0-.680-.060-1.340-.140-2h3.380c.160.640.260 1.310.260 2s-.100 1.360-.260 2h-3.380z',
};
function svg(path, box = 24, cls = '') {
  const NS = 'http://www.w3.org/2000/svg', e = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  e.setAttribute('viewBox', `0 0 ${box} ${box}`); e.setAttribute('class', cls); e.setAttribute('aria-hidden', 'true'); e.dataset.path = path;
  p.setAttribute('d', path); e.append(p);
  return e;
}
const photoPlace = () => h('button', { type: 'button', class: 'photoplace', 'data-ui': true, onclick: (e) => { e.stopPropagation(); pickPhoto(); } }, 'Add photo');
const sideOf = (sec) => sec === 'contact' || SIDE.has(sec);
const title = (sec) => (sec === 'contact' ? (ver().titles.contact || '').trim() || SECTION_TITLES[ver().lang].contact : secTitle(sec));

/**
 * One section of the CV, as it stands on the sheet. `edit`: its text is typed in place.
 * The same section fills the screen of a phone, only larger.
 */
function section(sec, edit) {
  const v = ver(), L = v.lang, side = sideOf(sec);
  const T = (get, set, ph, cls, o = {}) => (edit ? plainText(get, set, ph, cls, { lang: L, ...o }) : h('div', { class: cls, 'data-href': o.href }, tie(get())));
  const R = (get, set, ph, cls = '') => (edit ? richText(get, set, ph, cls, { lang: L }) : h('ul', { class: 'rich ' + cls }, get().split('\n').map((l) => l.replace(/^\s*[-–•]\s+/, '')).filter((l) => l.trim()).map((l) => h('li', {}, styled(tie(l))))));
  const unit = (sel, cls, kind, ...kids) => h('div', { class: `unit ${cls}${edit && same(ui.sel, sel) ? ' sel' : ''}`, 'data-sel': key(sel), 'data-unit': kind, 'data-drag': kind === 'entry' ? sel.id : undefined, onfocusin: () => edit && select(sel) }, kids);
  const when = (id) => T(() => (S.items[id] ? dates(S.items[id], ver().lang) : ''), (x) => Object.assign(S.items[id], readDates(x)), L === 'pl' ? 'MM.RRRR – obecnie' : 'MM.YYYY – present', 'when opt', { dates: true });
  const org = (id) => { const ph = TYPE_UI[S.items[id].type][2]; return ph && h('div', { class: 'orgline' }, T(...bind(id, 'org'), ph, 'org opt'), live('span', 'place', () => (S.items[id] ? tie(value(S.items[id], id, ver(), 'place').trim()) : ''))); };
  const name = (id, cls = 't') => T(...bind(id, 'title'), TYPE_UI[S.items[id].type][1], cls + ' opt', { href: S.items[id].link.trim() && url(S.items[id].link) });
  const text = (id, cls) => R(...bind(id, 'text'), S.items[id].type === 'skills' ? 'Skill' : 'What you did', cls + ' opt');
  const entry = {
    side: (id) => [name(id, 't caps'), HAS_DATES.has(S.items[id].type) && when(id), org(id), text(id, 'dots')],
    skills: (id) => [name(id, 't caps'), text(id, 'dots all')],
    languages: (id) => [name(id, 't'), T(...bind(id, 'text'), 'Level', 'val opt')],
    main: (id) => [when(id), org(id), name(id), text(id, 'dots all')],
    projects: (id) => [name(id), org(id), when(id), text(id, 'dots')],
  };
  const grid = sec === 'projects' && v.onePage;
  const draw = entry[sec === 'projects' && !grid ? 'main' : sec] || entry[side ? 'side' : 'main'];
  let body;
  if (sec === 'contact') {
    const rows = [['phone', () => S.profile.phone, (x) => { S.profile.phone = x; }, 'Phone', phone, (x) => 'tel:' + x.replace(/[^\d+]/g, '')], ['email', () => S.profile.email, (x) => { S.profile.email = x; }, 'Email', null, (x) => 'mailto:' + x.trim()], ['city', city, (x) => { ver().city = x; }, 'City']];
    const links = S.profile.links.split('\n').filter((x) => x.trim());
    if (ui.newLink) links.push('');
    links.forEach((_, i) => rows.push(['link', () => links[i], (x) => { links[i] = x; S.profile.links = links.filter((l) => l.trim()).join('\n'); }, 'Link', bare, url]));
    body = h('div', { class: 'rows' }, rows.filter(([, get]) => edit || get().trim()).map(([icon, get, set, ph, show, href]) => unit({ kind: 'contact' }, 'row' + (get().trim() ? '' : ' free'), 'row', svg(ICONS[icon], 24, 'icon'), T(() => (show ? show(get()) : get()), set, ph, 'val', { href: href && get().trim() ? href(get()) : undefined }))));
  } else if (sec === 'summary') body = unit({ kind: 'summary' }, 'about', 'entry', R(() => ver().summary, (x) => { ver().summary = x; }, 'Two or three sentences about you', 'para'));
  else body = h('div', { class: 'items ' + sec + (grid ? ' grid' : ''), 'data-list': sec }, shownIn(sec).map((id) => unit({ kind: 'item', id }, 'entry', 'entry', draw(id))));
  const head = unit({ kind: 'section', sec }, side ? 'ribbon' : 'mh', 'heading', side && h('i', { class: 'band', 'data-fill': true }), side && svg('M0 0H10L0 9Z', 10, 'fold'),
    T(() => title(sec), (x) => { ver().titles[sec] = x; }, SECTION_TITLES[L][sec], 'h'), !side && h('i', { class: 'rule', 'data-fill': true }));
  return h('section', { class: 'sec ' + (side ? 'inside' : 'inmain'), 'data-sec': sec, 'data-drag': sec === 'contact' || sec === 'summary' ? undefined : sec }, head, body);
}
/** Name, role and photo. */
function headParts(edit) {
  const v = ver(), T = (get, set, ph, cls) => (edit ? plainText(get, set, ph, cls, { lang: v.lang }) : h('div', { class: cls }, tie(get())));
  return {
    photo: v.photo && (S.photo ? h('div', { class: 'pic', onclick: (e) => { if (!wide.matches) return; e.stopPropagation(); openPop({ kind: 'photo' }, e.currentTarget.getBoundingClientRect()); } }, photoSrc && h('img', { src: photoSrc, alt: 'Photo' })) : photoPlace()),
    names: h('div', { class: 'unit names', 'data-sel': 'head-', 'data-unit': 'entry', onfocusin: () => edit && select({ kind: 'head' }) }, T(() => S.profile.name, (x) => { S.profile.name = x; }, 'Full name', 'name'), T(() => ver().headline, (x) => { ver().headline = x; }, 'Role', 'role opt')),
  };
}
const sideSecs = () => ['contact', ...ver().sections.filter((s) => SIDE.has(s) && isOn(s))];
const mainSecs = () => [...(!ver().off.summary && (ver().summary.trim() || wide.matches) ? ['summary'] : []), ...ver().sections.filter((s) => s !== 'summary' && !SIDE.has(s) && isOn(s))];

/** Build the page from the data. On a laptop it is typed on directly; on a phone every part opens large. */
function drawSheet() {
  const v = ver(), edit = wide.matches, old = $('paper');
  hideTools();
  readyPhoto();
  const { photo, names } = headParts(edit), foot = v.rodo && clause(v);
  const paper = h('article', { id: 'paper', lang: v.lang, class: 'cv' + (edit ? ' edit' : ''), style: edit ? '' : 'pointer-events:auto' }, h('div', { class: 'back' }), h('div', { class: 'limit', 'data-ui': true }, 'End of the page'),
    h('div', { class: 'side' + (v.photo ? '' : ' nophoto') }, photo, sideSecs().map((s) => section(s, edit))),
    h('div', { class: 'main' }, names, mainSecs().map((s) => section(s, edit))),
    foot && h('div', { class: 'clause', 'data-sel': 'rodo-', onclick: (e) => { if (edit) { e.stopPropagation(); openPop({ kind: 'rodo' }, e.currentTarget.getBoundingClientRect()); } } }, foot));
  if (old) old.replaceWith(paper); else $('desk').prepend(paper);
  fitSheet();
}
/** Phone: which part of the sheet a tap means. The zones cover the whole page, so no tap can miss. */
function tapped(e) {
  if (wide.matches || e.target.closest('.photoplace')) return;
  const p = $('paper'), b = p.getBoundingClientRect(), z = b.width / A4.w, x = (e.clientX - b.left) / z, y = e.clientY;
  if (y > b.bottom) return;
  const foot = p.querySelector('.clause');
  if (x < 267) { if (S.photo && ver().photo && y < p.querySelector('.side .sec').getBoundingClientRect().top) { openZoom('photo'); return; } } else {
    if (foot && y > foot.getBoundingClientRect().top - 4) { openZoom('rodo'); return; }
    if (y < (p.querySelector('.main .sec')?.getBoundingClientRect().top ?? Infinity)) { openZoom('head'); return; }
  }
  const all = [...p.querySelectorAll((x < 267 ? '.side' : '.main') + ' .sec')].filter((s) => s.getBoundingClientRect().top <= y);
  openZoom((all.at(-1) || p.querySelector('.side .sec')).dataset.sec);
}

/** Spacing, type size and page breaks for the text as it is now. */
function fitSheet() {
  const paper = $('paper');
  if (!paper) return;
  const room = $('stage').clientWidth - (wide.matches ? 96 : 20), z = wide.matches ? Math.max(0.75, Math.min(1.2, room / A4.w)) : room / A4.w;
  paper.style.transform = `scale(${z.toFixed(4)})`;
  // A long name, address or link gets a little smaller to stay on one line; past that it wraps.
  for (const e of paper.querySelectorAll('.name, .row .val')) {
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
const pdfName = () => ['CV', safe(S.profile.name), safe(ver().company), ver().lang.toUpperCase()].filter(Boolean).join('_') + '.pdf';

/** Phones get the system share sheet (Files, mail, messengers); computers get a normal download. */
async function deliver(blob, name) {
  if (mobile && navigator.canShare) {
    for (const f of [new File([blob], name, { type: blob.type }), new File([blob], name + '.txt', { type: 'text/plain' })]) {
      if (blob.type === 'application/pdf' && f.type !== blob.type) break;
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

let ready = null; // a finished file waiting for a second tap, as phones allow sharing only right after a tap
async function exportPdf() {
  if (ui.sel && wide.matches) { document.activeElement?.blur?.(); select(null); }
  await readyPhoto();
  drawSheet();
  if (fitted.over.length) { openOver('long'); return; }
  const paper = $('paper'), v = ver(), odd = missing([...paper.querySelectorAll('.side,.main,.clause')].map((e) => e.textContent).join(''));
  if (odd.length) { toast(`These characters cannot be printed: ${odd.slice(0, 5).join(' ')}. Replace them first.`); return; }
  const mark = JSON.stringify([ui.ver, S]);
  try {
    if (ready?.mark !== mark) ready = { mark, blob: await makePdf(paper, { pages: fitted.pages, period: fitted.period, title: `${S.profile.name} CV`.trim(), author: S.profile.name, lang: v.lang }) };
    await deliver(ready.blob, pdfName());
  } catch (e) { console.error(e); toast('The PDF could not be made. Your text is safe.'); }
}

/* ---------- changes to the structure ---------- */
function hideItem(id) { delete ver().show[id]; if (ui.sel?.id === id) ui.sel = null; closePop(); touch(); render(); removed('Hidden in this version.'); }
function showItem(id) { ver().show[id] = true; delete ver().off[S.items[id].type]; closePop(); touch(); render(); }
function hideSection(sec) { ver().off[sec] = true; ui.sel = null; ui.zoom = null; closePop(); touch(); render(); removed('Section hidden.'); }
function showSection(sec) { delete ver().off[sec]; touch(); render(); }
function addItem(type, after) {
  const id = uid(), v = ver(), rest = orderedItems(S, v, type);
  S.items[id] = newItem(type);
  // Newest first: a new entry with dates starts at the top of its section.
  if (after) v.order[type] = rest.flatMap((x) => (x === after ? [x, id] : [x])); else if (HAS_DATES.has(type)) v.order[type] = [id, ...rest];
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
  ui.sel = sel;
  if (ui.newLink && sel?.kind !== 'contact') { ui.newLink = false; if (!sel) drawSheet(); }
  document.querySelectorAll('.unit.sel').forEach((e) => e.classList.remove('sel'));
  if (sel) document.querySelectorAll(`[data-sel="${key(sel)}"]`).forEach((e) => e.classList.add('sel'));
  if (dropped) document.querySelectorAll('.unit.entry').forEach((e) => { if (!S.items[e.dataset.drag]) e.remove(); });
  fitSheet();
}
function addLink() { ui.newLink = true; drawSheet(); if (ui.zoom) drawZoom(); const all = [...document.querySelectorAll(wide.matches ? '#paper .row .ed' : '#zoom .row .ed')]; all.at(-1)?.focus(); }
const hiddenIn = (sec) => orderedItems(S, ver(), sec).filter((id) => !ver().show[id]);
/** Add to a section: straight away, or with the hidden entries to choose from. */
function addTo(sec, at) { if (hiddenIn(sec).length && at) openPop({ kind: 'add', sec }, at); else addItem(sec); }
function setOrder(sec, ids) { ver().order[sec] = [...ids, ...orderedItems(S, ver(), sec).filter((x) => !ids.includes(x))]; }
function moveItem(id, d) {
  const sec = S.items[id].type, ids = shownIn(sec), i = ids.indexOf(id);
  if (!ids[i + d]) return;
  [ids[i], ids[i + d]] = [ids[i + d], ids[i]];
  setOrder(sec, ids); touch(); render();
}
function setSections(list) { const v = ver(); v.sections = ['summary', ...list, ...[...v.sections, ...TYPES].filter((t, i, a) => t !== 'summary' && !list.includes(t) && a.indexOf(t) === i)]; }

/* ---------- laptop: what can be done with the block under the pointer ---------- */
let hot = null, coolTimer;
function hideTools() { clearTimeout(coolTimer); hot?.classList.remove('hot'); hot = null; $('tools').hidden = true; }
function showTools(u) {
  clearTimeout(coolTimer);
  if (u === hot) return;
  hideTools();
  const [kind, id] = u.dataset.sel.split(/-(.*)/s), sec = u.closest('.sec')?.dataset.sec, box = $('tools');
  const at = (e) => e.currentTarget.getBoundingClientRect();
  const kids = kind === 'item' ? [dragger(u), btn('Hide', () => hideItem(id)), btn('More', (e) => openPop({ kind: 'item', id }, at(e)))]
    : sec === 'contact' ? [btn('Add link', addLink)]
      : kind === 'summary' || sec === 'summary' ? [btn('Hide', () => hideSection('summary'))]
        : kind === 'section' ? [dragger(u.closest('.sec')), btn(hiddenIn(sec).length ? `Add (${hiddenIn(sec).length} hidden)` : 'Add', (e) => addTo(sec, at(e)), 'main'), btn('Hide', () => hideSection(sec))] : null;
  if (!kids) return;
  hot = u; u.classList.add('hot');
  box.replaceChildren(...kids); box.hidden = false;
  const d = $('desk').getBoundingClientRect(), b = u.getBoundingClientRect();
  box.style.left = Math.min(b.right - d.left + 7 - box.offsetWidth, d.width - box.offsetWidth) + 'px';
  if (sideOf(sec)) box.style.left = Math.max(4, b.left - d.left - 7) + 'px';
  box.style.top = b.top - d.top - box.offsetHeight - (kind === 'item' ? 5 : 1) + 'px';
}
function track(e) {
  if (!wide.matches || dragging || ui.pop || e.pointerType === 'touch') return;
  if (e.target.closest?.('#tools')) { clearTimeout(coolTimer); return; }
  const u = e.target.closest?.('#paper [data-sel]');
  if (u && !u.classList.contains('clause')) { if (u !== hot) { clearTimeout(coolTimer); coolTimer = setTimeout(() => showTools(u), hot ? 140 : 40); } else clearTimeout(coolTimer); } else if (hot) { clearTimeout(coolTimer); coolTimer = setTimeout(hideTools, 350); }
}
/** Drag a block by its handle. Blocks trade places as the pointer passes them; arrow keys work too. */
let dragging = false;
function dragger(el) {
  const g = h('button', { type: 'button', class: 'grip', 'aria-label': 'Move', title: 'Drag to move' }, h('i'));
  const column = el.classList.contains('sec') ? el.classList.contains('inside') : null;
  const rows = () => [...el.parentElement.children].filter((x) => x.dataset.drag);
  const done = () => {
    const ids = rows().map((x) => x.dataset.drag);
    if (column === null) setOrder(S.items[el.dataset.drag].type, ids); else setSections([...ver().sections.filter((s) => SIDE.has(s) !== column && s !== 'summary'), ...ids]);
    touch(); render();
  };
  g.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], all = rows(), to = all[all.indexOf(el) + d];
    if (!to) return;
    e.preventDefault(); if (d < 0) to.before(el); else to.after(el);
    const id = el.dataset.drag; done();
    const again = document.querySelector(`#paper [data-drag="${id}"]`); showTools(again.classList.contains('sec') ? again.querySelector('.unit') : again); $('tools').querySelector('.grip').focus();
  });
  g.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); document.activeElement?.blur?.();
    g.setPointerCapture(e.pointerId);
    dragging = true; el.classList.add('drag');
    const before = rows().map((x) => x.dataset.drag).join(), box = $('stage');
    let x = e.clientX, y = e.clientY, tick;
    const move = () => {
      const over = rows().find((r) => { if (r === el) return false; const b = r.getBoundingClientRect(); return y > b.top && y < b.bottom && (!el.parentElement.classList.contains('grid') || (x > b.left && x < b.right)); });
      if (!over) return;
      const all = rows(), a = all.indexOf(el), i = all.indexOf(over), b = over.getBoundingClientRect(), m = el.getBoundingClientRect();
      // With blocks of different height, trade only when that leaves the pointer on the moved block.
      if (i > a && (y > b.bottom - m.height || el.parentElement.classList.contains('grid'))) over.after(el); else if (i < a && (y < b.top + m.height || el.parentElement.classList.contains('grid'))) over.before(el);
    };
    const roll = () => { const b = box.getBoundingClientRect(), d = y < b.top + 50 ? -10 : y > b.bottom - 50 ? 10 : 0; if (d) { box.scrollTop += d; move(); } tick = requestAnimationFrame(roll); };
    const on = (ev) => { x = ev.clientX; y = ev.clientY; move(); };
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
    const shared = S.versionOrder.filter((x) => x !== ui.ver && S.versions[x].show[id] && !v.over[id] && !S.versions[x].over[id] && S.versions[x].lang === v.lang).map((x) => S.versions[x].name);
    return [
      wrongLang(it, id, v) && h('p', { class: 'note' }, `This is the ${LANG[other(v.lang)]} text. What you type becomes the ${LANG[v.lang]} one.`),
      HAS_DATES.has(it.type) && field('Link', () => S.items[id]?.link, (x) => { S.items[id].link = x; }, { plain: true, inputMode: 'url' }),
      HAS_PLACE.has(it.type) && field('City', ...bind(id, 'place'), { lang: v.lang }),
      (shared.length > 0 || v.over[id]) && check(shared.length ? `Separate text here (now shared with ${shared.join(', ')})` : 'Separate text in this version', () => v.over[id], (on) => {
        if (on) v.over[id] = Object.fromEntries(['title', 'org', 'place', 'text'].map((f) => [f, value(it, id, v, f)])); else delete v.over[id];
      }, true),
      btn('Delete from all versions', () => { removeItem(id); ui.sel = null; ui.more = null; closePop(); touch(); render(); removed('Deleted from all versions.'); }, 'danger'),
    ];
  }
  if (sel.kind === 'photo') return [photoCard(), btn('Hide photo in this version', () => { v.photo = false; ui.zoom = null; closePop(); touch(); render(); })];
  if (sel.kind === 'add') return [btn('New entry', () => addItem(sel.sec), 'main'), h('div', { class: 'list' }, hiddenIn(sel.sec).map((id) => h('div', { class: 'item' }, h('span', { class: 'grow' }, itemName(id)), btn('Show', () => showItem(id)))))];
  return [field('Text', () => ver().rodoText, (x) => { ver().rodoText = x; }, { rows: 6, lang: v.lang }), btn('Hide in this version', () => { v.rodo = false; ui.zoom = null; closePop(); touch(); render(); })];
}
const nodes = (x) => [x].flat(9).filter((n) => n instanceof Node);

/** Laptop: a small panel next to where it was opened. */
function openPop(sel, at) {
  hideTools();
  ui.pop = sel;
  const p = $('pop'), y = p.scrollTop;
  p.hidden = false;
  p.replaceChildren(h('div', { class: 'pophead' }, h('b', {}, sel.kind === 'item' ? itemName(sel.id) : sel.kind === 'photo' ? 'Photo' : sel.kind === 'add' ? title(sel.sec) : 'Consent'), btn('Done', () => closePop())), ...nodes(details(sel)));
  p.scrollTop = y;
  if (at) { p.dataset.x = at.left; p.dataset.y = at.bottom; }
  const b = p.getBoundingClientRect();
  p.style.left = Math.max(12, Math.min(+p.dataset.x, innerWidth - b.width - 12)) + 'px';
  p.style.top = Math.max(64, Math.min(+p.dataset.y + 6, innerHeight - b.height - 12)) + 'px';
}
function closePop() { ui.pop = null; const p = $('pop'); p.hidden = true; p.replaceChildren(); }

/* ---------- phone: one section of the CV on the whole screen, typed on directly ---------- */
function openZoom(sec) { $('toast').hidden = true; ui.zoom = sec; ui.sel = null; ui.more = null; drawZoom(); $('zoom').scrollTop = 0; }
function closeZoom() { $('toast').hidden = true; document.activeElement?.blur?.(); if (dropEmpty(ui.sel)) touch(); ui.zoom = null; ui.sel = null; ui.newLink = false; render(); }
function drawZoom() {
  const sec = ui.zoom, box = $('zoom'), y = box.scrollTop;
  box.hidden = !sec || wide.matches;
  if (box.hidden) { box.replaceChildren(); return; }
  const v = ver(), side = sideOf(sec) || sec === 'photo', done = btn('Done', closeZoom, 'main done');
  box.className = 'cv edit big ' + (side ? 'dark' : 'light');
  let body;
  if (sec === 'head') body = headParts(true).names;
  else if (sec === 'photo' || sec === 'rodo') body = h('div', { class: 'plain' }, h('h2', {}, sec === 'photo' ? 'Photo' : 'Consent'), nodes(details({ kind: sec })));
  else {
    body = section(sec, true);
    const ids = TYPES.includes(sec) ? shownIn(sec) : [];
    body.querySelectorAll('.unit.entry').forEach((u, i) => {
      const id = u.dataset.drag;
      if (!id) return;
      u.after(h('div', { class: 'under' }, btn('Hide', () => hideItem(id)), i > 0 && btn('Up', () => moveItem(id, -1)), i < ids.length - 1 && btn('Down', () => moveItem(id, 1)), btn('More', () => { ui.more = ui.more === id ? null : id; drawZoom(); }, '', { 'aria-expanded': String(ui.more === id) })), ui.more === id ? h('div', { class: 'plain' }, nodes(details({ kind: 'item', id }))) : '');
    });
    if (sec === 'contact') body.append(btn('Add link', addLink, 'wideadd'));
    else if (sec !== 'summary') body.append(...hiddenIn(sec).map((id) => h('div', { class: 'away' }, h('span', {}, itemName(id)), btn('Show', () => showItem(id)))), btn('Hide this section', () => hideSection(sec), 'quiet'));
    else body.append(btn('Hide this section', () => hideSection(sec), 'quiet'));
  }
  const text = sec !== 'photo' && sec !== 'rodo' && sec !== 'head' && sec !== 'contact' && sec !== 'languages';
  box.replaceChildren(body, h('div', { class: 'zbar' }, text && styleBtns(), TYPES.includes(sec) && btn('Add', () => addItem(sec), 'add', { 'aria-label': 'Add to ' + title(sec) }), done));
  box.scrollTop = y;
}

function pickPhoto() {
  const pick = h('input', { type: 'file', accept: 'image/*', id: 'pick', hidden: true });
  $('pick')?.remove();
  document.body.append(pick);
  pick.addEventListener('change', async () => {
    const f = pick.files[0];
    pick.remove();
    if (!f) return;
    const u = URL.createObjectURL(f);
    try {
      const img = new Image(); img.src = u; await img.decode();
      const k = Math.min(1, 1100 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      S.photo = { src: c.toDataURL('image/jpeg', 0.85), zoom: 1, x: 0.5, y: 0.3 };
      touch(); render();
    } catch { toast('This photo could not be opened. Try a JPG or PNG.'); } finally { URL.revokeObjectURL(u); }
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
function versionTools() {
  const v = ver();
  return [
    field('Name', () => ver().name, (x) => { ver().name = x; bar(); }),
    field('Company, for the file name', () => ver().company, (x) => { ver().company = x; }),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Language'), seg([['pl', 'Polish'], ['en', 'English']], v.lang, (l) => { if (l === v.lang) return; if (v.rodoText === RODO[v.lang]) v.rodoText = RODO[l]; v.lang = l; touch(); render(); }, 'Language')),
    h('div', { class: 'btns' }, btn('Copy this version', copyVersion), S.versionOrder.length > 1 && btn('Delete it', () => { const id = ui.ver; delete S.versions[id]; S.versionOrder = S.versionOrder.filter((x) => x !== id); ui.ver = S.versionOrder[0]; ui.sel = null; ui.zoom = null; touch(); render(); removed('Version deleted.'); }, 'danger')),
  ];
}
function copyVersion() {
  const id = uid(), v = clone(ver());
  v.name += ' copy';
  S.versions[id] = v; S.versionOrder = [...S.versionOrder, id];
  touch(); setVersion(id);
  ui.over = 'menu'; render(); $('over').querySelector('input')?.select();
}
function menuScreen() {
  const cfg = local.get('sync'), f = { token: '', repo: '' };
  const file = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true });
  file.addEventListener('change', async () => {
    if (!file.files[0]) return;
    let x = null;
    try { x = JSON.parse(await file.files[0].text()); } catch { /* reported below */ }
    if (!isState(x)) { toast('This is not a CV editor backup.'); return; }
    await replaceState(x, 'Before loading a backup');
    ui.over = null; render();
    toast('Backup loaded. The previous state is in History.');
  });
  const hist = h('div', {});
  if (ui.open.history) history().then((l) => hist.replaceChildren(...(l.length ? l.map((s) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, new Date(s.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })), h('small', {}, s.why)), btn('Restore', async () => { await replaceState(s.state, 'Before restoring'); ui.over = null; render(); toast('Restored.'); }))) : [h('p', { class: 'note' }, 'Nothing here yet.')])));
  const when = (k) => local.get(k) && new Date(local.get(k)).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const part = (title, ...kids) => h('section', { class: 'part' }, h('h2', {}, title), kids);
  const v = ver(), gone = TYPES.filter((t) => !isOn(t));
  return [
    part('Sections', h('div', { class: 'btns' }, v.off.summary && btn('Show ' + SECTION_TITLES[v.lang].summary, () => { ui.over = null; showSection('summary'); }), !v.photo && btn('Show photo', () => { v.photo = true; ui.over = null; touch(); render(); }), !v.rodo && btn('Show consent', () => { v.rodo = true; ui.over = null; touch(); render(); }),
      gone.map((t) => btn((v.off[t] ? 'Show ' : 'Add ') + secTitle(t), () => { ui.over = null; if (v.off[t] && shownIn(t).length) showSection(t); else if (hiddenIn(t).length) { hiddenIn(t).forEach((id) => { v.show[id] = true; }); showSection(t); } else { addItem(t); } })))),
    part('This version', versionTools()),
    part('Other devices', cfg ? [h('p', { class: 'note' }, `Connected to ${cfg.repo}.` + (when('synced') ? ` Last synced ${when('synced')}.` : '')),
      h('div', { class: 'btns' }, btn('Sync now', async () => { await runSync(true); render(); }), btn('Disconnect here', () => { local.del('sync'); local.del('base'); render(); toast('Disconnected. Your CV is still on this device.'); }))]
      : [field('Private GitHub repository', () => '', (x) => { f.repo = x; }, { free: true, placeholder: 'login/name', plain: true }),
        field('Access key', () => '', (x) => { f.token = x; }, { type: 'password', plain: true, free: true }),
        h('div', { class: 'btns' }, btn('Connect', async () => { try { await connect(f.token, f.repo); await runSync(true); render(); } catch (e) { toast(e instanceof SyncError ? e.message : 'Could not connect.'); } }, 'main'))]),
    part('Backup', when('backup') && h('p', { class: 'note' }, 'Last saved ' + when('backup') + '.'),
      h('div', { class: 'btns' }, btn('Save backup', async () => { if (await deliver(new Blob([JSON.stringify(S)], { type: 'application/json' }), 'cv-backup-' + new Date().toISOString().slice(0, 10) + '.json')) { local.set('backup', Date.now()); render(); } }), btn('Load backup', () => file.click())), file),
    part('History', ui.open.history ? hist : h('div', { class: 'btns' }, btn('Show earlier versions', () => { ui.open.history = true; render(); }))),
  ];
}
/** The CV does not fit on its one page: say what is left over instead of exporting a cut file. */
function longScreen() {
  const ids = overIds(), whole = TYPES.filter((t) => isOn(t) && shownIn(t).every((id) => ids.includes(id)));
  return [h('p', {}, `${ver().name} is about ${fitted.lines} ${fitted.lines === 1 ? 'line' : 'lines'} too long for one page. Shorten any text, or hide what does not fit:`),
    h('div', { class: 'list' }, whole.map((t) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, secTitle(t)), h('small', {}, 'Whole section')), btn('Hide', () => { ver().off[t] = true; touch(); render(); }))),
      ids.filter((id) => !whole.includes(S.items[id].type)).map((id) => h('div', { class: 'item' }, h('div', { class: 'grow' }, h('span', {}, itemName(id)), h('small', {}, secTitle(S.items[id].type))), btn('Hide', () => { delete ver().show[id]; touch(); render(); }))))];
}
function openOver(x) { if (!wide.matches && ui.sel) select(null); closePop(); hideTools(); ui.over = x; render(); $('over').scrollTop = 0; }
function drawOver() {
  const o = $('over'), y = o.scrollTop, x = ui.over;
  o.hidden = !x; $('veil').hidden = o.hidden;
  o.classList.toggle('sheetlong', x === 'long');
  if (o.hidden) o.replaceChildren(); else {
    o.replaceChildren(h('div', { class: 'bar' }, h('b', {}, x === 'long' ? 'Does not fit on one page' : 'Menu'), btn('Close', () => { ui.over = null; render(); })), h('div', { class: 'fields' }, nodes(x === 'long' ? longScreen() : menuScreen())));
    o.scrollTop = y;
  }
}

/* ---------- frame ---------- */
function setVersion(id) { dropEmpty(ui.sel); ui.ver = id; ui.zoom = null; ui.sel = null; closePop(); local.set('ver', id); render(); $('stage').scrollTop = 0; }
function bar() {
  $('versions').replaceChildren(...S.versionOrder.map((id) => btn(S.versions[id].name || 'Untitled', () => setVersion(id), '', { 'aria-pressed': String(id === ui.ver) })));
}
function render() {
  bar(); drawOver(); drawSheet(); drawZoom();
  if (ui.pop) openPop(ui.pop);
}
/** Fit the app into the part of the screen the on-screen keyboard leaves free. */
function fit() {
  const vv = window.visualViewport, a = $('app');
  if (!vv || vv.scale > 1.05) return;
  a.style.top = vv.offsetTop + 'px'; a.style.height = vv.height + 'px';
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
  S = S ? repair(S) : initialState();
  ui.ver = S.versions[local.get('ver')] ? local.get('ver') : S.versionOrder[0];
  settled = clone(S);
  $('format').append(...styleBtns().childNodes);
  render();
  status('Saved');
  navigator.storage?.persist?.().catch(() => {});
  wide.addEventListener('change', () => { ui.sel = null; closePop(); ui.zoom = null; render(); });
  addEventListener('resize', fitSheet);
  addEventListener('pagehide', flush);
  document.addEventListener('selectionchange', formatBar);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { flush(); clearTimeout(syncTimer); if (!equal(local.get('base'), S)) runSync(); } else scheduleSync(100);
  });
  addEventListener('online', () => { scheduleSync(300); });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (ui.pop) closePop(); else if (ui.over) { ui.over = null; render(); } else if (ui.zoom) closeZoom(); else if (ui.sel) { document.activeElement?.blur?.(); select(null); } }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') { e.preventDefault(); undo(); }
  });
  $('undo').addEventListener('click', undo);
  $('pdf').addEventListener('click', exportPdf);
  $('menu').addEventListener('click', () => openOver('menu'));
  $('long').addEventListener('click', () => openOver('long'));
  $('veil').addEventListener('click', () => { ui.over = null; render(); });
  $('stage').addEventListener('click', (e) => { if (!wide.matches) tapped(e); else if (ui.sel && !e.target.closest('.unit,#tools')) select(null); });
  document.addEventListener('pointermove', track);
  document.addEventListener('pointerdown', (e) => { if (wide.matches && e.pointerType === 'touch') { const u = e.target.closest?.('#paper [data-sel]:not(.clause)'); if (u) setTimeout(() => showTools(u), 60); } });
  document.addEventListener('beforeinput', () => hideTools());
  document.addEventListener('pointerdown', (e) => { if (ui.pop && !$('pop').contains(e.target)) closePop(); }, true);
  if (window.visualViewport) { fit(); visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); }
  // The same editor open in a second tab: take over what that tab saved.
  addEventListener('storage', (e) => {
    if (e.key !== STATE_KEY || !e.newValue || dirty) return;
    try { const n = JSON.parse(e.newValue).state; if (isState(n) && !equal(n, S)) { assignDeep(S, repair(n)); fixUi(); settled = clone(S); stalePdf(); showRemote(); } } catch { /* ignore a half-written value */ }
  });
  if (('serviceWorker' in navigator && location.protocol === 'https:') || location.hostname === 'localhost') {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast('A new version of the editor is ready.', 'Reload', async () => { await flush(); location.reload(); }); });
  }
  scheduleSync(300);
}
start();
