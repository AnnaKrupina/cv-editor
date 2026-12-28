import {
  HAS_DATES, HAS_PLACE, RODO, SECTION_TITLES, TYPES, TYPE_UI, assignDeep, clone, equal, initialState, isState, merge,
  newItem, orderedItems, other, repair, uid, value, wrongLang,
} from './model.js';
import { STATE_KEY, SyncError, connect, history, load, local, save, snapshot, sync } from './store.js';
import { A4, cropPhoto, loadFonts, makePdf, missing } from './pdf.js';
import { layout } from './sheet.js';

let S;
// sel: the part being edited. over: 'menu', 'page' (phone) or 'long' screen on top. pop: details panel (laptop).
const ui = { ver: null, sel: null, over: null, pop: null, open: {} };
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
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 9000 : 4000);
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
  el.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) { e.preventDefault(); el.blur(); } });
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
  document.querySelectorAll('#edit .ed, #paper .ed, .field input, .field textarea, [data-live]').forEach((e) => { if (e !== document.activeElement) e.reload?.(); });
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
const city = () => ver().city ?? S.profile.city; // a version may name the city its own way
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
  if (!wide.matches) drawPhone();
}
/** Build the page from the data. On a laptop its text is edited right there. */
function drawSheet() {
  const v = ver(), L = v.lang, edit = wide.matches, old = $('paper');
  readyPhoto();
  const T = (get, set, ph, cls, o = {}) => (edit ? plainText(get, set, ph, cls, { lang: L, ...o }) : h(o.tag || 'div', { class: cls }, tie(get())));
  const R = (get, set, ph, cls = '') => (edit ? richText(get, set, ph, cls, { lang: L }) : h('ul', { class: 'rich ' + cls }, get().split('\n').map((l) => l.replace(/^\s*[-–•]\s+/, '')).filter((l) => l.trim()).map((l) => h('li', {}, styled(tie(l))))));
  const unit = (sel, cls, unitKind, ...kids) => h('div', { class: `unit ${cls}${same(ui.sel, sel) ? ' sel' : ''}`, 'data-sel': key(sel), 'data-unit': unitKind, onfocusin: () => edit && select(sel), onclick: (e) => { e.stopPropagation(); if (!same(ui.sel, sel)) select(sel); } }, kids);
  const more = (sel) => (e) => { if (!edit) return; e.stopPropagation(); select(sel); openPop(sel, e.currentTarget.getBoundingClientRect()); };
  const hide = (id) => h('span', { class: 'hidebtn', 'data-ui': true, contentEditable: 'false' }, btn('Hide', (e) => { e.stopPropagation(); hideItem(id); }));

  const entry = (id) => { const it = S.items[id], [, a, b] = TYPE_UI[it.type], sel = { kind: 'item', id };
    return unit(sel, 'entry', 'entry',
      h('div', { class: 'line' },
        HAS_DATES.has(it.type) ? live('div', 'when', () => (S.items[id] ? dates(S.items[id], ver().lang) : ''), { onclick: more(sel), title: edit ? 'Dates and link' : undefined }) : h('div'),
        h('div', { class: 'what' }, T(...bind(id, 'title'), a, 't', { tag: 'span', href: it.link.trim() && url(it.link) }), b && T(...bind(id, 'org'), b, 'org opt', { tag: 'span' }), HAS_PLACE.has(it.type) && live('span', 'org place', () => (S.items[id] ? tie(value(S.items[id], id, ver(), 'place').trim()) : '')))),
      R(...bind(id, 'text'), 'Description', 'opt'), hide(id)); };
  const row = (id) => { const [, a] = TYPE_UI[S.items[id].type]; return unit({ kind: 'item', id }, 'pairrow', 'entry', T(...bind(id, 'title'), a, 't opt', { tag: 'span' }), T(...bind(id, 'text'), S.items[id].type === 'languages' ? 'Level' : 'Skills, separated by commas', 'val', { tag: 'span', join: ', ' }), hide(id)); };

  const head = { kind: 'head' };
  const contact = [[S.profile.phone.trim() && [phone(S.profile.phone), 'tel:' + S.profile.phone.replace(/[^\d+]/g, '')], S.profile.email.trim() && [S.profile.email.trim(), 'mailto:' + S.profile.email.trim()], city().trim() && [city().trim(), '']].filter(Boolean),
    S.profile.links.split('\n').filter((x) => x.trim()).map((x) => [bare(x), url(x)])].filter((x) => x.length);
  const flow = h('div', { class: 'flow' },
    unit(head, v.photo ? 'top withphoto' : 'top', 'top',
      h('div', { class: 'band', 'data-fill': true }),
      v.photo && !S.photo && photoPlace(),
      v.photo && photoSrc && h('div', { class: 'pic', onclick: more(head) }, h('img', { src: photoSrc, alt: 'Photo' })),
      h('div', { class: 'who' },
        T(() => S.profile.name, (x) => { S.profile.name = x; }, 'Full name', 'name'),
        T(() => ver().headline, (x) => { ver().headline = x; }, 'Role', 'role opt'),
        h('div', { class: 'contacts', onclick: more(head) }, contact.length ? contact.map((l) => h('div', {}, l.map(([t, href]) => h('span', { 'data-href': href }, nb(t))))) : edit && h('span', { 'data-ui': true }, 'Phone, email, city')))),
    !v.off.summary && (v.summary.trim() || same(ui.sel, { kind: 'summary' })) && unit({ kind: 'summary' }, 'intro', 'intro', R(() => ver().summary, (x) => { ver().summary = x; }, 'Two or three sentences about you', 'para')),
    v.sections.filter((s) => s !== 'summary' && isOn(s)).map((sec) => [
      unit({ kind: 'section', sec }, 'heading', 'heading', T(() => secTitle(sec), (x) => { ver().titles[sec] = x; }, SECTION_TITLES[L][sec], 'h')),
      h('div', { class: 'group ' + sec }, shownIn(sec).map(sec === 'skills' || sec === 'languages' ? row : entry))]));
  const foot = v.rodo && clause(v) && h('div', { class: 'clause unit' + (same(ui.sel, { kind: 'rodo' }) ? ' sel' : ''), 'data-sel': 'rodo-', onclick: more({ kind: 'rodo' }) }, clause(v));
  const paper = h('article', { id: 'paper', lang: L, class: edit ? 'edit' : '' }, h('div', { class: 'back', 'data-ui': true }), h('div', { class: 'limit', 'data-ui': true }, 'End of the page'), flow, foot);
  if (old) old.replaceWith(paper); else $('desk').append(paper);
  fitSheet();
}
/** Spacing, type size and page breaks for the text as it is now. */
function fitSheet() {
  const paper = $('paper');
  if (!paper) return;
  const room = $('stage').clientWidth - (wide.matches ? 64 : 24);
  const z = wide.matches ? Math.max(0.75, Math.min(1.15, room / A4.w)) : room / A4.w;
  paper.style.transform = `scale(${z.toFixed(4)})`;
  fitted = layout(paper, ver().onePage);
  $('desk').style.width = A4.w * z + 'px'; $('desk').style.height = paper.offsetHeight * z + 'px';
  const n = fitted.pages, long = fitted.over.length;
  $('count').textContent = long ? 'Too long for one page' : n + (n === 1 ? ' page' : ' pages');
  $('count').classList.toggle('bad', !!long);
  document.querySelectorAll('#outline [data-row]').forEach((r) => r.classList.toggle('over', overIds().includes(r.dataset.row)));
  if (ui.over === 'long' && !long) { ui.over = null; drawOver(); }
}
const overIds = () => fitted.over.map((u) => u.dataset.sel).filter((s) => s.startsWith('item-')).map((s) => s.slice(5));
/** After any edit: the text being typed stays as it is, everything around it is brought up to date. */
let drawTimer;
function stalePdf() {
  cancelAnimationFrame(drawTimer);
  drawTimer = requestAnimationFrame(() => {
    document.querySelectorAll('#edit [data-live]').forEach((e) => e.reload());
    if ($('paper')?.contains(document.activeElement)) { $('paper').querySelectorAll('[data-live]').forEach((e) => e.reload()); fitSheet(); } else drawSheet();
    if (!$('outline').contains(document.activeElement)) drawOutline();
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
  const paper = $('paper'), v = ver(), odd = missing([...paper.querySelectorAll('.flow,.clause')].map((e) => e.textContent).join(''));
  if (odd.length) { toast(`These characters cannot be printed: ${odd.slice(0, 5).join(' ')}. Replace them first.`); return; }
  const mark = JSON.stringify([ui.ver, S]);
  try {
    if (ready?.mark !== mark) ready = { mark, blob: await makePdf(paper, { pages: fitted.pages, period: fitted.period, title: `${S.profile.name} CV`.trim(), author: S.profile.name, lang: v.lang }) };
    await deliver(ready.blob, pdfName());
  } catch (e) { console.error(e); toast('The PDF could not be made. Your text is safe.'); }
}

/* ---------- changes to the structure ---------- */
function hideItem(id) { delete ver().show[id]; if (ui.sel?.id === id) ui.sel = null; closePop(); touch(); render(); removed('Hidden in this version.'); }
function showItem(id) { ver().show[id] = true; delete ver().off[S.items[id].type]; touch(); render(); }
function addItem(type) {
  const id = uid(), v = ver();
  S.items[id] = newItem(type);
  // Newest first: a new entry starts at the top of its section.
  if (HAS_DATES.has(type)) v.order[type] = [id, ...orderedItems(S, v, type).filter((x) => x !== id)];
  v.show[id] = true; delete v.off[type];
  if (!wide.matches) ui.sec = type;
  touch(); select({ kind: 'item', id }, true);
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
/** Work on one part of the CV. `jump`: also bring it into view with the cursor in it. */
function select(sel, jump) {
  if (same(ui.sel, sel) && !jump) return;
  const dropped = !same(ui.sel, sel) && dropEmpty(ui.sel);
  const was = ui.sel;
  ui.sel = sel;
  if (!sel || !same(ui.pop, sel)) closePop();
  if (!wide.matches) { drawEdit(); drawOutline(); return; }
  if (dropped || jump || (was?.kind === 'summary' && !ver().summary.trim())) { drawSheet(); drawOutline(); } else {
    document.querySelectorAll('#paper .sel, #outline .sel').forEach((e) => e.classList.remove('sel'));
    if (sel) document.querySelectorAll(`#paper [data-sel="${key(sel)}"], #outline [data-key="${key(sel)}"]`).forEach((e) => e.classList.add('sel'));
    fitSheet();
  }
  if (jump && sel) { const u = document.querySelector(`#paper [data-sel="${key(sel)}"]`); u?.scrollIntoView({ block: 'center' }); const e = u?.querySelector('.ed'); if (e) { e.focus(); caretEnd(e); } }
}

/** Drag a row by its grip, with mouse, pen or finger; arrow keys work on the grip too. */
function grip(label, item, list, done) {
  const g = h('button', { type: 'button', class: 'grip', 'aria-label': 'Move ' + label, title: 'Drag to move' }, h('i'));
  const rows = () => [...list().children].filter((x) => x.dataset.drag !== undefined);
  g.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -1, ArrowDown: 1 }[e.key], el = item(), all = rows(), to = all[all.indexOf(el) + d];
    if (!d) return;
    e.preventDefault();
    if (to) { if (d < 0) to.before(el); else to.after(el); done(rows().map((x) => x.dataset.drag)); [...document.querySelectorAll('.grip')].find((x) => x.getAttribute('aria-label') === g.getAttribute('aria-label'))?.focus(); }
  });
  g.addEventListener('click', (e) => e.stopPropagation());
  g.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault(); document.activeElement?.blur?.();
    const el = item(), box = $('outline'), before = rows().map((x) => x.dataset.drag).join();
    let y = e.clientY, tick;
    g.setPointerCapture(e.pointerId); el.classList.add('drag');
    const move = () => {
      const all = rows(), i = all.indexOf(el), r = el.getBoundingClientRect(), up = all[i - 1], dn = all[i + 1];
      const mid = (x) => { const b = x.getBoundingClientRect(); return b.top + b.height / 2; };
      if (up && y < Math.max(mid(up), up.getBoundingClientRect().bottom - r.height / 2)) el.after(up); // the held row stays in place in the document, so the finger is not lost
      else if (dn && y > Math.min(mid(dn), dn.getBoundingClientRect().top + r.height / 2) && y > r.bottom) el.before(dn);
    };
    const roll = () => { const b = box.getBoundingClientRect(), d = y < b.top + 50 ? -10 : y > b.bottom - 50 ? 10 : 0; if (d) { box.scrollTop += d; move(); } tick = requestAnimationFrame(roll); };
    const on = (ev) => { y = ev.clientY; move(); };
    const off = () => { cancelAnimationFrame(tick); g.removeEventListener('pointermove', on); el.classList.remove('drag'); const now = rows().map((x) => x.dataset.drag); if (now.join() !== before) done(now); };
    g.addEventListener('pointermove', on);
    g.addEventListener('pointerup', off, { once: true }); g.addEventListener('pointercancel', off, { once: true });
    roll();
  });
  return g;
}

/* ---------- list of everything on the CV: beside the sheet on a laptop, the main screen on a phone ---------- */
function drawOutline() {
  if (!wide.matches) { drawPhone(); return; }
  const v = ver(), box = $('outline'), y = box.scrollTop, big = !wide.matches;
  const go = (sel) => () => select(sel, wide.matches);
  const rowOf = (sel, name, sub, text, extra = {}) => h('div', { class: `row${same(ui.sel, sel) ? ' sel' : ''}${extra.off ? ' off' : ''}`, 'data-key': key(sel), 'data-row': sel.id, 'data-drag': extra.drag },
    extra.grip, h('button', { type: 'button', class: 'open', onclick: extra.off ? extra.show : go(sel) }, h('span', { class: 'n' }, name), sub && h('span', { class: 's' }, sub), extra.tag && h('span', { class: 'tag' }, extra.tag), big && !extra.off && text && h('span', { class: 'x' }, text)),
    extra.dots && !big && !extra.off && btn('⋯', (e) => { const r = e.currentTarget.getBoundingClientRect(); select(sel); openPop(sel, r); }, 'dots', { 'aria-label': 'Dates and more: ' + name, title: 'Dates and more' }),
    extra.off ? btn('Show', extra.show, 'small') : extra.hide && btn('Hide', extra.hide, 'small hide'));

  const item = (id, sec) => { const it = S.items[id], g = (f) => plain(value(it, id, v, f)), on = !!v.show[id];
    return rowOf({ kind: 'item', id }, itemName(id), [g('org'), HAS_DATES.has(it.type) && dates(it, v.lang)].filter(Boolean).join(' · '), g('title') && g('text').replace(/\s*\n\s*/g, ' '), {
      drag: id, off: !on, show: () => showItem(id), hide: () => hideItem(id), dots: true, tag: on && wrongLang(it, id, v) && `No ${LANG[v.lang]} text yet`,
      grip: on && grip(itemName(id), () => box.querySelector(`[data-drag="${id}"]`), () => box.querySelector(`[data-list="${sec}"]`), (ids) => { v.order[sec] = [...ids.filter((x) => v.show[x]), ...ids.filter((x) => !v.show[x])]; touch(); render(); }) }); };
  const order = v.sections.filter((s) => s !== 'summary'), used = order.filter((s) => orderedItems(S, v, s).length), unused = TYPES.filter((s) => !used.includes(s));
  const group = (sec) => { const all = orderedItems(S, v, sec), ids = [...all.filter((x) => v.show[x]), ...all.filter((x) => !v.show[x])], off = !!v.off[sec], sel = { kind: 'section', sec };
    return h('section', { 'data-drag': sec, class: off ? 'off' : '' }, h('div', { class: 'gh' + (same(ui.sel, sel) ? ' sel' : ''), 'data-key': key(sel) },
      grip(secTitle(sec), () => box.querySelector(`section[data-drag="${sec}"]`), () => $('groups'), (list) => { v.sections = ['summary', ...list, ...TYPES.filter((t) => !list.includes(t))]; touch(); render(); }),
      h('button', { type: 'button', class: 'open', onclick: () => { if (!off) go(sel)(); } }, h('h2', {}, secTitle(sec))),
      off ? btn('Show', () => { delete v.off[sec]; touch(); render(); }, 'small') : [btn('Hide', () => hideSection(sec), 'small hide'), btn('Add', () => addItem(sec), 'small add', { 'aria-label': 'Add to ' + secTitle(sec) })]),
    !off && h('div', { class: 'list', 'data-list': sec }, ids.map((id) => item(id, sec)))); };
  const contact = [S.profile.phone && phone(S.profile.phone), S.profile.email, city()].filter(Boolean).join(' · ');
  box.replaceChildren(...[
    h('div', { class: 'list first' },
      rowOf({ kind: 'head' }, big ? S.profile.name || 'Name and contacts' : 'Name, photo, contacts', big && v.headline, contact, { dots: true }),
      rowOf({ kind: 'summary' }, SECTION_TITLES[v.lang].summary, '', plain(v.summary), { off: !!v.off.summary, show: () => { delete v.off.summary; touch(); render(); }, hide: () => hideSection('summary') })),
    h('div', { id: 'groups' }, used.map(group)),
    h('div', { class: 'list last' }, rowOf({ kind: 'rodo' }, v.lang === 'pl' ? 'Klauzula RODO' : 'GDPR consent', '', '', { off: !v.rodo, dots: true, show: () => { v.rodo = true; touch(); render(); }, hide: () => { v.rodo = false; closePop(); touch(); render(); } })),
    unused.length > 0 && h('div', { class: 'new' }, unused.map((s) => btn('+ ' + SECTION_TITLES[v.lang][s], () => addItem(s), 'small')))].filter(Boolean));
  box.scrollTop = y;
  document.querySelectorAll('#outline [data-row]').forEach((r) => r.classList.toggle('over', overIds().includes(r.dataset.row)));
}

/** Phone: a short list of sections, then one section, then one entry on the whole screen. */
function drawPhone() {
  const v = ver(), box = $('outline'), here = ui.sec || '', y = box.dataset.at === here ? box.scrollTop : 0;
  if (ui.sec && !orderedItems(S, v, ui.sec).length) ui.sec = null;
  const order = v.sections.filter((s) => s !== 'summary'), used = order.filter((s) => orderedItems(S, v, s).length), unused = TYPES.filter((s) => !used.includes(s));
  const red = overIds();
  const line = (name, sub, tap, o = {}) => h('div', { class: `pl${o.off ? ' off' : ''}${o.over ? ' over' : ''}`, 'data-drag': o.drag, 'data-row': o.row },
    h('button', { type: 'button', class: 'open', onclick: tap }, h('span', { class: 'n' }, name), sub && h('span', { class: 's' }, sub), o.tag && h('span', { class: 'tag' }, o.tag)),
    o.off ? btn('Show', o.show, 'text') : o.over && o.hide ? btn('Hide', o.hide, 'text danger') : null, o.grip);
  if (ui.sec) {
    const sec = ui.sec, all = orderedItems(S, v, sec), ids = [...all.filter((x) => v.show[x]), ...all.filter((x) => !v.show[x])];
    box.replaceChildren(
      h('div', { class: 'phead' }, btn('Sections', () => { ui.sec = null; drawPhone(); box.scrollTop = 0; }, 'text backto'), btn('Add', () => addItem(sec), 'text', { 'aria-label': 'Add to ' + secTitle(sec) })),
      h('button', { type: 'button', class: 'ptitle', onclick: () => select({ kind: 'section', sec }) }, secTitle(sec)),
      h('div', { class: 'plist roomy', 'data-list': sec }, ids.map((id) => { const it = S.items[id], on = !!v.show[id];
        return line(itemName(id), [plain(value(it, id, v, 'org')), HAS_DATES.has(it.type) ? dates(it, v.lang) : plain(value(it, id, v, 'title')) && plain(value(it, id, v, 'text'))].filter(Boolean).join('\n'), () => (on ? select({ kind: 'item', id }) : showItem(id)), {
          row: id, drag: id, off: !on, show: () => showItem(id), hide: () => hideItem(id), over: red.includes(id), tag: on && wrongLang(it, id, v) && `No ${LANG[v.lang]} text yet`,
          grip: on && grip(itemName(id), () => box.querySelector(`[data-drag="${id}"]`), () => box.querySelector(`[data-list="${sec}"]`), (list) => { v.order[sec] = [...list.filter((x) => v.show[x]), ...list.filter((x) => !v.show[x])]; touch(); render(); }) }); })));
  } else {
    box.replaceChildren(...[
      h('div', { class: 'me' }, v.photo && (S.photo ? h('button', { type: 'button', class: 'face', 'aria-label': 'Photo', onclick: () => select({ kind: 'head' }) }, photoSrc && h('img', { src: photoSrc, alt: '' })) : photoPlace()),
        h('button', { type: 'button', class: 'open', onclick: () => select({ kind: 'head' }) }, h('span', { class: 'big' }, S.profile.name || 'Full name'), h('span', { class: 's' }, v.headline || 'Role'))),
      h('div', { class: 'plist' }, [
        line(SECTION_TITLES[v.lang].summary, '', () => (v.off.summary ? showSection('summary') : select({ kind: 'summary' })), { off: !!v.off.summary, show: () => showSection('summary') }),
        h('div', { id: 'groups' }, used.filter(isOn).map((sec) => {
          return line(secTitle(sec), String(shownIn(sec).length), () => { ui.sec = sec; drawPhone(); }, { drag: sec, over: shownIn(sec).some((id) => red.includes(id)),
            grip: grip(secTitle(sec), () => box.querySelector(`#groups [data-drag="${sec}"]`), () => $('groups'), (list) => { v.sections = ['summary', ...list, ...order.filter((t) => !list.includes(t))]; touch(); render(); }) }); })),
        v.rodo && line(v.lang === 'pl' ? 'Klauzula RODO' : 'GDPR consent', '', () => select({ kind: 'rodo' }))]),
      ui.open.add ? h('div', { class: 'new' }, used.filter((x) => !isOn(x)).map((x) => btn(secTitle(x), () => { ui.sec = x; if (shownIn(x).length) showSection(x); else drawPhone(); }, 'small')), unused.map((x) => btn(SECTION_TITLES[v.lang][x], () => addItem(x), 'small')),
        !v.rodo && btn(v.lang === 'pl' ? 'Klauzula RODO' : 'GDPR consent', () => { v.rodo = true; touch(); render(); }, 'small')) : btn('More sections', () => { ui.open.add = true; drawPhone(); }, 'text addsec'),
    ].filter(Boolean));
  }
  box.dataset.at = here; box.scrollTop = y;
}
function showSection(sec) { delete ver().off[sec]; touch(); render(); }
function hideSection(sec) { ver().off[sec] = true; ui.sel = null; ui.sec = null; closePop(); touch(); render(); removed('Section hidden.'); }

/* ---------- fields that are not text on the sheet ---------- */
function details(sel) {
  const v = ver();
  if (sel.kind === 'item') {
    const id = sel.id, it = S.items[id], p = (k) => [() => S.items[id]?.[k], (x) => { S.items[id][k] = x; }];
    const shared = S.versionOrder.filter((x) => x !== ui.ver && S.versions[x].show[id] && !v.over[id] && !S.versions[x].over[id] && S.versions[x].lang === v.lang).map((x) => S.versions[x].name);
    return [
      HAS_DATES.has(it.type) && [h('div', { class: 'pair' }, field('Start', ...p('start'), { placeholder: 'MM/YYYY' }), !it.now && field('End', ...p('end'), { placeholder: 'MM/YYYY' })),
        check('Still ongoing', () => S.items[id].now, (x) => { S.items[id].now = x; }, true)],
      HAS_PLACE.has(it.type) && field('City', ...bind(id, 'place'), { lang: v.lang }),
      HAS_DATES.has(it.type) && field('Link', ...p('link'), { plain: true, inputMode: 'url' }),
      (shared.length > 0 || v.over[id]) && check(shared.length ? `Separate text here (now shared with ${shared.join(', ')})` : 'Separate text in this version', () => v.over[id], (on) => {
        if (on) v.over[id] = Object.fromEntries(['title', 'org', 'place', 'text'].map((f) => [f, value(it, id, v, f)])); else delete v.over[id];
      }, true),
      h('div', { class: 'pair' }, btn('Hide here', () => hideItem(id)), btn('Delete everywhere', () => { removeItem(id); ui.sel = null; closePop(); touch(); render(); removed('Deleted from all versions.'); }, 'danger')),
    ];
  }
  if (sel.kind === 'head') {
    const p = (k) => [() => S.profile[k], (x) => { S.profile[k] = x; }];
    return [field('Phone', ...p('phone'), { type: 'tel' }), field('Email', ...p('email'), { type: 'email', plain: true }), field('City', city, (x) => { ver().city = x; }), field('Links, one per line', ...p('links'), { rows: 2, plain: true }),
      check('Photo in this version', () => v.photo, (x) => { v.photo = x; }, true), v.photo && photoCard()];
  }
  if (sel.kind === 'rodo') return [field('Text', () => ver().rodoText, (x) => { ver().rodoText = x; }, { rows: 5, lang: v.lang }), btn('Hide in this version', () => { v.rodo = false; ui.sel = null; closePop(); touch(); render(); })];
  return [btn('Hide section', () => hideSection(sel.sec || 'summary'))];
}
const nodes = (x) => [x].flat(9).filter((n) => n instanceof Node);

/** Laptop: details of the selected part, next to where they were opened. */
function openPop(sel, at) {
  ui.pop = sel;
  const p = $('pop');
  p.hidden = false;
  const name = sel.kind === 'item' ? itemName(sel.id) : sel.kind === 'head' ? 'Photo and contacts' : sel.kind === 'rodo' ? 'Consent' : secTitle(sel.sec || 'summary');
  const y = p.scrollTop;
  p.replaceChildren(h('div', { class: 'pophead' }, h('b', {}, name), btn('Done', () => closePop(), 'small')), ...nodes(details(sel)));
  p.scrollTop = y;
  if (at) { p.dataset.x = at.left; p.dataset.y = at.bottom; }
  const b = p.getBoundingClientRect();
  p.style.left = Math.max(12, Math.min(+p.dataset.x, innerWidth - b.width - 12)) + 'px';
  p.style.top = Math.max(64, Math.min(+p.dataset.y + 8, innerHeight - b.height - 12)) + 'px';
}
function closePop() { ui.pop = null; const p = $('pop'); p.hidden = true; p.replaceChildren(); }

/** Phone: one part of the CV on the whole screen. The text stands there as on paper; the rest is one tap away. */
function drawEdit() {
  const s = ui.sel, box = $('edit');
  box.hidden = !s || wide.matches;
  if (box.hidden) { box.replaceChildren(); return; }
  const v = ver(), L = v.lang, k = key(s), again = box.dataset.key === k, at = again ? box.scrollTop : 0;
  if (!again) ui.open.details = false;
  const T = (get, set, ph, cls) => plainText(get, set, ph, 'w ' + cls, { lang: L });
  const R = (get, set, ph, cls = '') => richText(get, set, ph, 'w wtext ' + cls, { lang: L });
  const more = (label) => h('button', { type: 'button', class: 'more', 'aria-expanded': String(!!ui.open.details), onclick: () => { ui.open.details = !ui.open.details; drawEdit(); } }, label);
  let body = [], rich = false;
  if (s.kind === 'item') {
    const it = S.items[s.id], [, a, b] = TYPE_UI[it.type], when = HAS_DATES.has(it.type);
    rich = when || it.type === 'interests';
    body = [T(...bind(s.id, 'title'), a, 'wtitle'), b && T(...bind(s.id, 'org'), b, 'worg'),
      when && h('button', { type: 'button', class: 'wdates', onclick: () => { ui.open.details = !ui.open.details; drawEdit(); } }, live('span', '', () => (S.items[s.id] && dates(S.items[s.id], ver().lang)) || 'Dates')),
      wrongLang(it, s.id, v) && h('p', { class: 'note' }, `This is the ${LANG[other(L)]} text. What you type becomes the ${LANG[L]} one.`),
      rich ? R(...bind(s.id, 'text'), 'Description') : T(...bind(s.id, 'text'), it.type === 'languages' ? 'Level' : 'Skills, separated by commas', 'wtext'),
      more(when ? 'Dates, link and more' : 'More')];
  } else if (s.kind === 'summary') { rich = true; body = [R(() => ver().summary, (x) => { ver().summary = x; }, 'Two or three sentences about you', 'para'), more('More')];
  } else if (s.kind === 'section') body = [T(() => secTitle(s.sec), (x) => { ver().titles[s.sec] = x; }, SECTION_TITLES[L][s.sec], 'wtitle'), more('More')];
  else if (s.kind === 'head') { ui.open.details = true; body = [T(() => S.profile.name, (x) => { S.profile.name = x; }, 'Full name', 'wtitle'), T(() => ver().headline, (x) => { ver().headline = x; }, 'Role', 'worg')]; } else ui.open.details = true;
  const name = s.kind === 'item' ? secTitle(S.items[s.id].type) : s.kind === 'summary' ? SECTION_TITLES[L].summary : s.kind === 'section' ? 'Heading' : s.kind === 'rodo' ? 'Consent' : '';
  box.dataset.key = k;
  box.replaceChildren(h('div', { class: 'bar' }, h('span', { id: 'edittitle' }, name), rich && styleBtns(), btn('Done', () => { document.activeElement?.blur?.(); select(null); }, 'text')),
    h('div', { class: 'write' }, nodes(body), ui.open.details && h('div', { class: 'extra' }, nodes(details(s)))));
  box.scrollTop = at;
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
/** Where the photo will be. Only on screen: it never reaches the PDF. */
const photoPlace = () => h('button', { type: 'button', class: 'photoplace', 'data-ui': true, 'aria-label': 'Add photo', onclick: (e) => { e.stopPropagation(); pickPhoto(); } }, h('i'), h('span', {}, 'Add photo'));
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
    h('div', { class: 'btns' }, btn('Copy this version', copyVersion), S.versionOrder.length > 1 && btn('Delete it', () => { const id = ui.ver; delete S.versions[id]; S.versionOrder = S.versionOrder.filter((x) => x !== id); ui.ver = S.versionOrder[0]; ui.sel = null; touch(); render(); removed('Version deleted.'); }, 'danger')),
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
  return [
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
function openOver(x) { if (!wide.matches && ui.sel) select(null); closePop(); ui.over = x; render(); $('over').scrollTop = 0; }
function drawOver() {
  const o = $('over'), y = o.scrollTop, x = ui.over;
  document.body.classList.toggle('page', x === 'page');
  o.hidden = !x || x === 'page'; $('veil').hidden = o.hidden;
  o.classList.toggle('sheetlong', x === 'long');
  if (o.hidden) o.replaceChildren(); else {
    o.replaceChildren(h('div', { class: 'bar' }, h('b', {}, x === 'long' ? 'Does not fit on one page' : 'Menu'), btn('Close', () => { ui.over = null; render(); })), h('div', { class: 'fields' }, nodes(x === 'long' ? longScreen() : menuScreen())));
    o.scrollTop = y;
  }
}

/* ---------- frame ---------- */
function setVersion(id) { dropEmpty(ui.sel); ui.ver = id; ui.sec = null; ui.sel = null; closePop(); local.set('ver', id); render(); $('stage').scrollTop = 0; $('outline').scrollTop = 0; }
function bar() {
  $('versions').replaceChildren(...S.versionOrder.map((id) => btn(S.versions[id].name || 'Untitled', () => setVersion(id), '', { 'aria-pressed': String(id === ui.ver) })));
}
function render() {
  bar(); drawOver(); drawEdit(); drawSheet(); drawOutline();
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
  wide.addEventListener('change', () => { ui.sel = null; closePop(); if (ui.over === 'page') ui.over = null; render(); });
  addEventListener('resize', fitSheet);
  addEventListener('pagehide', flush);
  document.addEventListener('selectionchange', formatBar);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { flush(); clearTimeout(syncTimer); if (!equal(local.get('base'), S)) runSync(); } else scheduleSync(100);
  });
  addEventListener('online', () => { scheduleSync(300); });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { if (ui.pop) closePop(); else if (ui.over) { ui.over = null; render(); } else if (ui.sel) { document.activeElement?.blur?.(); select(null); } }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') { e.preventDefault(); undo(); }
  });
  $('undo').addEventListener('click', undo);
  $('pdf').addEventListener('click', exportPdf);
  $('menu').addEventListener('click', () => openOver('menu'));
  $('look').addEventListener('click', () => openOver('page'));
  $('back').addEventListener('click', () => { ui.over = null; render(); });
  $('veil').addEventListener('click', () => { ui.over = null; render(); });
  $('stage').addEventListener('click', () => { if (wide.matches && ui.sel) select(null); });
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
