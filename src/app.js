import {
  HAS_DATES, HAS_PLACE, RODO, SECTION_TITLES, TYPES, TYPE_UI, assignDeep, clone, equal, initialState, isState, merge,
  newItem, newVersion, orderedItems, other, repair, uid, value, wrongLang,
} from './model.js';
import { STATE_KEY, SyncError, connect, history, load, local, save, snapshot, sync } from './store.js';
import { cropPhoto, dates, makePdf, renderPdf, rodo, runs } from './pdf.js';

let S;
// sel: the part of the CV being worked on. over: 'more' or 'pdf' screen on top.
const ui = { ver: null, sel: null, over: null, open: {}, hidden: {} };
const wide = matchMedia('(min-width: 900px)'); // the page itself; narrower screens get large blocks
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
  el.addEventListener('input', () => { set(el.value); grow(); if (!o.free) touch(); if (o.page) mirror(el); });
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
function move(arr, i, d) { const a = [...arr]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; }

/* ---------- text you edit where it stands ---------- */
const styled = (line) => runs(line).map((r) => (r.bold ? h('b', {}, r.text) : r.italics ? h('i', {}, r.text) : r.text));
const mark = (t, m) => { const [, a, b, c] = t.match(/^(\s*)([\s\S]*?)(\s*)$/); return b ? a + m + b + m + c : t; };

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
  const el = h(o.tag || 'div', { class: 'ed ' + cls, 'data-ph': ph, role: 'textbox', 'aria-label': ph, lang: o.lang, spellcheck: true });
  el.setAttribute('contenteditable', 'plaintext-only');
  if (el.contentEditable !== 'plaintext-only') el.contentEditable = 'true';
  el.textContent = get();
  el.reload = () => { if (el.textContent !== get()) el.textContent = get(); };
  el.addEventListener('beforeinput', (e) => { if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) { e.preventDefault(); el.blur(); } });
  el.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain').replace(/\s+/g, ' ')); });
  el.addEventListener('input', () => { const t = el.textContent.replace(/\u00a0/g, ' ').replace(/\n/g, ''); if (!t) el.textContent = ''; set(t); touch(); });
  return el;
}

/** Several lines, each its own bullet. Enter starts the next one. */
function richText(get, set, ph, cls = '', o = {}) {
  const el = h('ul', { class: 'ed rich ' + cls, contentEditable: 'true', 'data-ph': ph, role: 'textbox', 'aria-multiline': 'true', 'aria-label': ph, lang: o.lang, spellcheck: true });
  const fill = () => { el.replaceChildren(...(get() || '').split('\n').map((l) => { const x = h('li', {}, styled(l.replace(/^\s*[-–•]\s+/, ''))); if (!x.firstChild) x.append(h('br')); return x; })); blank(); };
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
  fill();
  return el;
}
const keepFocus = (e) => e.preventDefault();
const styleBtns = () => h('span', { class: 'fmt' }, [['bold', h('b', {}, 'B'), 'Bold'], ['italic', h('i', {}, 'I'), 'Italic']].map(([cmd, t, n]) => btn(t, () => { if (document.activeElement?.classList.contains('rich')) document.execCommand(cmd); else toast('Select some text first.'); }, '', { onpointerdown: keepFocus, onmousedown: keepFocus, 'aria-label': n, title: n })));

/** Text of an item as this version shows it. Editing writes this version's language, or its own text if it has one. */
function bind(id, f) {
  return [() => value(S.items[id], id, ver(), f), (x) => { const v = ver(); if (v.over[id]) v.over[id][f] = x; else S.items[id][f][v.lang] = x; }];
}
/** Side fields such as dates are drawn on the page too: refresh them there. */
function mirror() { document.querySelectorAll('[data-live]').forEach((e) => e.reload()); }
const live = (tag, cls, get) => { const e = h(tag, { class: cls, 'data-live': true }); e.reload = () => { e.textContent = get(); }; e.reload(); return e; };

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
  document.querySelectorAll('.ed, .field input, .field textarea, [data-live]').forEach((e) => { if (e !== document.activeElement) e.reload?.(); });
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
      if (r.conflicts) toast('The same text was edited on two devices. This one was kept; the other is in History.', 'History', () => { ui.open.history = true; openOver('more'); });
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


/* ---------- PDF ---------- */
let pdf = null, pdfRun = 0;
function stalePdf() {
  pdf = null; pdfRun++;
  clearTimeout(pdfTimer);
  pdfTimer = setTimeout(preview, 500);
}
/** Builds the real file: for the PDF screen, the page count and the page-break marks. */
async function preview() {
  const run = ++pdfRun, id = ui.ver;
  try {
    const blob = await makePdf(S, id);
    if (run !== pdfRun) return;
    const box = $('pages');
    const pages = await renderPdf(blob, box ? Math.max(200, box.clientWidth) : 60);
    if (run !== pdfRun) return;
    pdf = { blob, id };
    const n = pages.length;
    $('count').textContent = n + (n === 1 ? ' page' : ' pages');
    marks(pages);
    if (box) { pages.forEach((c, i) => { c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Page ' + (i + 1)); }); box.replaceChildren(...pages); }
  } catch (e) {
    console.error(e);
    if (run === pdfRun) { $('count').textContent = ''; $('pages')?.replaceChildren(h('p', { class: 'note' }, 'The PDF could not be made. Your text is safe. Try undoing the last change.')); }
  }
}
/** Mark the block that starts each new page, found by walking the PDF text in order. */
function marks(pages) {
  let page = 0, from = 0;
  document.querySelectorAll('.block[data-at]').forEach((b) => {
    b.classList.remove('newpage');
    const words = b.dataset.at && (b.querySelector('.t')?.textContent || b.textContent).replace(/\s+/g, '').slice(0, 24);
    if (!words) return;
    for (let p = page; p < pages.length; p++) {
      const at = pages[p].text.indexOf(words, p === page ? from : 0);
      if (at < 0) continue;
      if (p > page) { b.classList.add('newpage'); b.dataset.page = 'Page ' + (p + 1); }
      page = p; from = at + words.length;
      return;
    }
  });
}
const safe = (s) => s.trim().replace(/[\\/:*?"<>|\s]+/g, '_');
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

async function exportPdf() {
  if (!pdf || pdf.id !== ui.ver) {
    const id = ui.ver, run = pdfRun;
    try { const blob = await makePdf(S, id); if (run === pdfRun) pdf = { blob, id }; await deliver(blob, pdfName()); } catch (e) { console.error(e); toast('The PDF could not be made.'); }
    return;
  }
  await deliver(pdf.blob, pdfName());
}


/* ---------- parts shared by both layouts ---------- */
const secTitle = (sec) => (ver().titles[sec] || '').trim() || SECTION_TITLES[ver().lang][sec];
const itemName = (id) => value(S.items[id], id, ver(), 'title').trim() || value(S.items[id], id, ver(), 'text').split('\n')[0].replace(/\*/g, '').trim() || 'Untitled';
const shownIn = (sec) => orderedItems(S, ver(), sec).filter((id) => ver().show[id]);
const hiddenIn = (sec) => orderedItems(S, ver(), sec).filter((id) => !ver().show[id]);
const isOn = (sec) => !ver().off[sec] && (sec === 'summary' ? !!ver().summary.trim() || ui.sel?.kind === 'summary' : shownIn(sec).length > 0);
const same = (a, b) => a && b && a.kind === b.kind && a.id === b.id && a.sec === b.sec;

function addItem(type) {
  const id = uid(), v = ver();
  S.items[id] = newItem(type);
  v.show[id] = true; delete v.off[type];
  touch(); select({ kind: 'item', id }, true);
}
/** Bring back a section that is not on the CV: unhide it, or start it. */
function startSection(sec) {
  const v = ver();
  delete v.off[sec];
  if (sec === 'summary') { touch(); select({ kind: 'summary' }, true); return; }
  if (shownIn(sec).length) { touch(); select({ kind: 'section', sec }); return; }
  const ids = hiddenIn(sec);
  if (!ids.length) { addItem(sec); return; }
  ids.forEach((id) => { v.show[id] = true; });
  touch(); select({ kind: 'section', sec });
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
function select(sel, focus) {
  if (same(ui.sel, sel)) return;
  const dropped = dropEmpty(ui.sel);
  const summary = ui.sel?.kind === 'summary' && !ver().summary.trim();
  const inPlace = wide.matches && !dropped && !summary && !focus && sel;
  ui.sel = sel;
  if (inPlace) { document.querySelectorAll('.sel').forEach((e) => e.classList.remove('sel')); document.querySelector(`[data-sel="${key(sel)}"]`)?.classList.add('sel'); rail(); return; }
  render();
  if (focus) { const e = (wide.matches ? document.querySelector('.block.sel') : $('sheet')).querySelector('.ed, input'); e?.focus(); e?.scrollIntoView({ block: 'center' }); }
}
const key = (s) => [s.kind, s.id || s.sec || ''].join('-');

/** Move an entry past the next visible one. */
function moveItem(id, d) {
  const v = ver(), t = S.items[id].type, seen = shownIn(t), i = seen.indexOf(id), swap = seen[i + d];
  if (!swap) return;
  const all = orderedItems(S, v, t).filter((x) => x !== id), at = all.indexOf(swap);
  all.splice(d > 0 ? at + 1 : at, 0, id);
  v.order[t] = all; touch(); render();
}
function moveSection(sec, d) {
  const v = ver(), on = v.sections.filter(isOn), swap = on[on.indexOf(sec) + d];
  if (!swap) return;
  const all = v.sections.filter((x) => x !== sec), at = all.indexOf(swap);
  all.splice(d > 0 ? at + 1 : at, 0, sec);
  v.sections = all; touch(); render();
}
const mover = (list, x, fn) => h('div', { class: 'pair' }, btn('↑ Up', () => fn(x, -1), '', { disabled: list.indexOf(x) <= 0 }), btn('↓ Down', () => fn(x, 1), '', { disabled: list.indexOf(x) === list.length - 1 }));

/** Everything about the selected part except the text itself. */
function tools(sel) {
  const v = ver();
  if (sel.kind === 'item') {
    const id = sel.id, it = S.items[id], p = (k) => [() => S.items[id][k], (x) => { S.items[id][k] = x; }];
    const elsewhere = S.versionOrder.filter((x) => x !== ui.ver && S.versions[x].show[id] && !S.versions[x].over[id] && S.versions[x].lang === v.lang).map((x) => S.versions[x].name);
    return [
      HAS_DATES.has(it.type) && [h('div', { class: 'pair' }, field('Start', ...p('start'), { placeholder: '10/2025', page: true }), field('End', ...p('end'), { placeholder: '06/2026', page: true })),
        check('Present', () => S.items[id].now, (x) => { S.items[id].now = x; setTimeout(mirror); }), field('Link', ...p('link'), { plain: true, inputMode: 'url' })],
      mover(shownIn(it.type), id, moveItem),
      check('Different text in this version', () => v.over[id], (on) => {
        if (on) v.over[id] = Object.fromEntries(['title', 'org', 'place', 'text'].map((f) => [f, value(it, id, v, f)])); else delete v.over[id];
      }, true),
      !v.over[id] && elsewhere.length > 0 && h('p', { class: 'note' }, 'Edits here also change: ' + elsewhere.join(', ') + '.'),
      h('div', { class: 'pair' }, btn('Hide', () => { delete v.show[id]; touch(); ui.sel = null; render(); removed('Hidden in this version.'); }),
        btn('Delete', () => { removeItem(id); ui.sel = null; touch(); render(); removed('Deleted from all versions.'); }, 'danger')),
    ];
  }
  if (sel.kind === 'section' || sel.kind === 'summary') {
    const sec = sel.sec || 'summary';
    return [mover(v.sections.filter(isOn), sec, moveSection), sec !== 'summary' && btn('+ Add entry', () => addItem(sec)),
      btn('Hide section', () => { v.off[sec] = true; ui.sel = null; touch(); render(); removed('Section hidden.'); })];
  }
  if (sel.kind === 'head') {
    const p = (k) => [() => S.profile[k], (x) => { S.profile[k] = x; }];
    return [field('Email', ...p('email'), { type: 'email', plain: true, page: true }), field('Phone', ...p('phone'), { type: 'tel', page: true }), field('City', ...p('city'), { page: true }), field('Links, one per line', ...p('links'), { rows: 2, plain: true, page: true }),
      check('Photo', () => v.photo, (x) => { v.photo = x; }, true), v.photo && photoCard()];
  }
  return [field('Company', () => ver().company, (x) => { ver().company = x; }, { placeholder: 'Company you are applying to', page: true }),
    field('Text ({firma} becomes the company)', () => ver().rodoText, (x) => { ver().rodoText = x; }, { rows: 4, lang: v.lang, page: true }),
    btn('Remove from this version', () => { v.rodo = false; ui.sel = null; touch(); render(); removed('RODO consent removed.'); })];
}
const badge = (id) => (ver().over[id] ? h('span', { class: 'tag' }, 'Own text') : wrongLang(S.items[id], id, ver()) ? h('span', { class: 'tag warn' }, `No ${LANG[ver().lang]} yet`) : null);
const contactLine = () => [S.profile.email, S.profile.phone, S.profile.city].filter((x) => x.trim()).join('   |   ');
const linkLine = () => S.profile.links.split('\n').map((x) => x.trim().replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')).filter(Boolean).join('   |   ');

/** Sections that are not on this CV, and hidden entries, one click away. */
const spare = () => { const off = ver().sections.filter((s) => !isOn(s)); return [off.length > 0 && h('div', { class: 'spare' }, off.map((s) => btn('+ ' + SECTION_TITLES[ver().lang][s], () => startSection(s)))), !ver().rodo && h('div', { class: 'spare' }, btn('+ RODO', () => { ver().rodo = true; touch(); render(); }))]; };
const hiddenRow = (sec) => { const ids = hiddenIn(sec); return ids.length > 0 && h('div', { class: 'spare hid' }, h('span', {}, 'Hidden:'), ids.map((id) => btn('+ ' + itemName(id), () => { ver().show[id] = true; touch(); render(); }))); };

/* ---------- laptop: the page itself ---------- */
function paper() {
  const v = ver(), L = v.lang, FS = { small: 9, normal: 10, large: 11 }[v.size];
  const block = (sel, cls, ...kids) => h('div', { class: `block ${cls}${same(ui.sel, sel) ? ' sel' : ''}`, 'data-sel': key(sel), 'data-at': cls.includes('nomark') ? '' : 'x', onfocusin: () => select(sel), onclick: (e) => { e.stopPropagation(); select(sel); } }, kids);
  const T = (id, f, ph, cls, o) => plainText(...bind(id, f), ph, cls, { lang: L, ...o });
  const text = (id, ph = 'Text. Enter starts a new bullet') => richText(...bind(id, 'text'), ph, 'opt', { lang: L });
  const draw = {
    entry: (id) => { const it = S.items[id], [, a, b] = TYPE_UI[it.type]; return block({ kind: 'item', id }, 'entry', badge(id),
      h('div', { class: 'cols' }, h('div', {}, T(id, 'title', a, 't'), b && T(id, 'org', b, 'org opt')), h('div', { class: 'right' }, HAS_DATES.has(it.type) && live('div', '', () => (S.items[id] ? dates(S.items[id], ver().lang) : '')), HAS_PLACE.has(it.type) && T(id, 'place', 'Location', 'opt'))), text(id)); },
    skills: (id) => block({ kind: 'item', id }, 'skill', badge(id), T(id, 'title', 'Group', 't opt', { tag: 'span' }), richText(...bind(id, 'text'), 'Skills, separated by commas', '', { lang: L })),
    languages: (id) => block({ kind: 'item', id }, 'cell', badge(id), T(id, 'title', 'Language', 't'), T(id, 'text', 'Level', '')),
    certificates: (id) => block({ kind: 'item', id }, 'cell', badge(id), T(id, 'title', 'Title', 't'), T(id, 'org', 'Issued by', 'opt'), live('div', '', () => (S.items[id] ? dates(S.items[id], ver().lang) : ''))),
  };
  const out = [block({ kind: 'head' }, 'top nomark', h('div', { class: 'who' },
    h('div', {}, plainText(() => S.profile.name, (x) => { S.profile.name = x; }, 'Your name', 'name', { tag: 'span' }), ' ', plainText(() => ver().headline, (x) => { ver().headline = x; }, 'Headline', 'headline opt', { tag: 'span', lang: L })),
    live('div', 'contacts', () => contactLine() || 'Email, phone, city'), live('div', 'contacts', linkLine)), v.photo && h('div', { class: 'pic' }, S.photo ? '' : 'Photo'))];
  for (const sec of v.sections.filter(isOn)) {
    const kind = sec === 'summary' ? { kind: 'summary' } : { kind: 'section', sec };
    const head = block({ kind: 'section', sec }, 'heading', plainText(() => secTitle(sec), (x) => { ver().titles[sec] = x; }, SECTION_TITLES[L][sec], 't', { lang: L }));
    if (sec === 'summary') { out.push(head, block(kind, 'nomark para', richText(() => ver().summary, (x) => { ver().summary = x; }, 'A few sentences about you', '', { lang: L }))); continue; }
    const cells = sec === 'languages' || sec === 'certificates';
    out.push(head, h('div', { class: cells ? 'grid ' + sec : '' }, shownIn(sec).map(draw[sec] || draw.entry)), h('div', { class: 'after' }, btn('+ Add', () => addItem(sec), 'quiet', { 'aria-label': 'Add to ' + secTitle(sec) }), hiddenRow(sec)));
  }
  if (v.rodo) out.push(block({ kind: 'rodo' }, 'nomark rodo', live('div', '', () => rodo(ver()))));
  const page = h('article', { id: 'paper', lang: L, style: `--fs:${FS}pt;--c:${v.color}` }, out);
  if (v.photo && S.photo) cropPhoto(S.photo).then((src) => page.querySelector('.pic')?.replaceChildren(h('img', { src, alt: 'CV photo' })));
  return page;
}
function rail() {
  const s = ui.sel, r = $('rail');
  if (!wide.matches) { r.replaceChildren(); return; }
  const name = !s ? 'This version' : s.kind === 'item' ? TYPE_UI[S.items[s.id].type][0] : s.kind === 'head' ? 'Contacts' : s.kind === 'rodo' ? 'RODO consent' : 'Section';
  const rich = s && (s.kind === 'summary' || (s.kind === 'item' && S.items[s.id].type !== 'languages'));
  r.replaceChildren(h('div', { class: 'railhead' }, h('b', {}, name), rich && styleBtns(), s && btn('×', () => select(null), 'x', { 'aria-label': 'Close' })), ...[s ? tools(s) : versionTools()].flat(9).filter((x) => x instanceof Node));
}
function zoom() {
  const p = $('paper');
  if (p) p.style.zoom = Math.max(0.8, Math.min(1.35, ($('main').clientWidth - 48) / 794)).toFixed(3);
}

/* ---------- phone: large blocks ---------- */
function blocks() {
  const v = ver();
  const card = (sel, ...kids) => h('button', { type: 'button', class: 'card', onclick: () => select(sel) }, kids);
  const plain = (t) => t.split('\n').map((l) => l.replace(/\*/g, '')).filter((l) => l.trim());
  const item = (id) => { const it = S.items[id], g = (f) => value(it, id, v, f).trim(), t = plain(g('text'));
    return card({ kind: 'item', id }, badge(id), g('title') && h('span', { class: 'ct' }, g('title')), [g('org'), dates(it, v.lang)].filter(Boolean).length > 0 && h('span', { class: 'cs' }, [g('org'), dates(it, v.lang)].filter(Boolean).join(' · ')), t.length > 0 && h('span', { class: 'cx' }, t.map((l) => h('span', {}, t.length > 1 ? '– ' + l : l)))); };
  return [
    card({ kind: 'head' }, h('span', { class: 'ct big' }, S.profile.name || 'Your name'), h('span', { class: 'cs' }, v.headline || 'Headline'), h('span', { class: 'cx' }, contactLine().replace(/ {3}\| {3}/g, ' · ') || 'Email, phone, city')),
    v.sections.filter(isOn).map((sec) => h('section', {}, h('div', { class: 'sechead' }, h('button', { type: 'button', class: 'secname', onclick: () => select({ kind: 'section', sec }) }, h('h2', {}, secTitle(sec)), h('span', { 'aria-hidden': 'true' }, '⋯')), sec !== 'summary' && btn('+ Add', () => addItem(sec), 'quiet', { 'aria-label': 'Add to ' + secTitle(sec) })),
      sec === 'summary' ? card({ kind: 'summary' }, h('span', { class: 'cx' }, plain(v.summary).map((l) => h('span', {}, l)))) : [shownIn(sec).map(item), hiddenRow(sec)])),
    v.rodo && h('section', {}, h('div', { class: 'sechead' }, h('h2', {}, 'RODO')), card({ kind: 'rodo' }, h('span', { class: 'cx' }, rodo(v)))),
    spare(),
  ];
}
function sheet() {
  const s = ui.sel, box = $('sheet');
  box.hidden = !s || wide.matches;
  if (box.hidden) { box.replaceChildren(); return; }
  const v = ver(), L = v.lang;
  const big = (label, el, fmt) => h('div', { class: 'field' }, h('div', { class: 'lab' }, label, fmt && styleBtns()), el);
  let name, body = [];
  if (s.kind === 'item') {
    const it = S.items[s.id], [n, a, b] = TYPE_UI[it.type], one = (f, l) => big(l, plainText(...bind(s.id, f), l, 'box', { lang: L }));
    name = n;
    body = [wrongLang(it, s.id, v) && h('p', { class: 'note' }, `This is the ${LANG[other(L)]} text. What you type becomes the ${LANG[L]} one.`),
      one('title', a), b && one('org', b), it.type === 'languages' ? one('text', 'Level') : big(it.type === 'skills' ? 'Skills, separated by commas' : 'Text', richText(...bind(s.id, 'text'), it.type === 'skills' ? 'Python, …' : 'Return starts a new bullet', 'box', { lang: L }), true), HAS_PLACE.has(it.type) && one('place', 'Location')];
  } else if (s.kind === 'summary') { name = secTitle('summary'); body = [big('Text', richText(() => ver().summary, (x) => { ver().summary = x; }, 'A few sentences about you', 'box plain', { lang: L }), true)]; }
  else if (s.kind === 'section') { name = secTitle(s.sec); body = [big('Heading', plainText(() => secTitle(s.sec), (x) => { ver().titles[s.sec] = x; }, SECTION_TITLES[L][s.sec], 'box', { lang: L }))]; }
  else if (s.kind === 'head') { name = 'Name and contacts'; body = [big('Full name', plainText(() => S.profile.name, (x) => { S.profile.name = x; }, 'Your name', 'box')), big('Headline', plainText(() => ver().headline, (x) => { ver().headline = x; }, 'Who you are, in a few words', 'box', { lang: L }))]; }
  else name = 'RODO consent';
  const at = box.dataset.key === key(s) ? box.scrollTop : 0;
  box.dataset.key = key(s);
  box.replaceChildren(h('div', { class: 'sheethead' }, h('b', { id: 'sheettitle' }, name), btn('Done', () => select(null), 'main')), ...[body, tools(s)].flat(9).filter((x) => x instanceof Node));
  box.scrollTop = at;
}

/* ---------- rare things ---------- */
function photoCard() {
  const box = h('div', { class: 'photo' });
  const redraw = async () => { const src = await cropPhoto(S.photo); if (src) { box.replaceChildren(h('img', { src, alt: '' })); document.querySelector('.pic')?.replaceChildren(h('img', { src, alt: 'CV photo' })); } };
  const pick = h('input', { type: 'file', accept: 'image/*', hidden: true });
  pick.addEventListener('change', async () => {
    const f = pick.files[0];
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
        h('div', { class: 'btns' }, btn(S.photo ? 'Replace' : 'Choose photo', () => pick.click()),
          S.photo && btn('Remove', () => { S.photo = null; touch(); render(); removed('Photo removed.'); }, 'plain')))), pick);
}


const AI = [
  ['review', 'Review my CV', 'Review this CV. Say what is weakest and why, and suggest specific replacement wording.'],
  ['job', 'Match to a job', 'Compare the CV with the job ad. Say what already fits, what is missing and what to reword. Suggest ready wording.'],
  ['pl', 'Translate to Polish', 'Translate the CV into natural professional Polish, the way CVs are written in Poland. Keep the structure.'],
  ['en', 'Translate to English', 'Translate the CV into natural professional English. Keep the structure.'],
  ['ask', 'Own question', ''],
];
function plainCv(v) {
  const out = [];
  if (v.headline.trim()) out.push(v.headline.trim());
  for (const sec of v.sections) {
    if (v.off[sec]) continue;
    const part = sec === 'summary' ? [v.summary.trim()].filter(Boolean) : orderedItems(S, v, sec).filter((id) => v.show[id]).map((id) => {
      const it = S.items[id], g = (f) => value(it, id, v, f).trim();
      return [[g('title'), g('org'), dates(it, v.lang)].filter(Boolean).join(' | '), g('text')].filter(Boolean).join('\n');
    });
    if (part.length) out.push('## ' + ((v.titles[sec] || '').trim() || SECTION_TITLES[v.lang][sec]) + '\n' + part.join('\n\n'));
  }
  return out.join('\n\n').replace(/\*+/g, '');
}
function aiCard() {
  const a = (ui.ai ||= { mode: 'review', extra: '' });
  const mode = AI.find((m) => m[0] === a.mode);
  const text = () => [mode[2] || a.extra.trim(), 'Do not invent facts, numbers or skills: use only what is in the text. If something is missing, ask.' + (['pl', 'en'].includes(a.mode) ? '' : ' Write suggested wording in the language of the CV.'), a.mode === 'job' ? 'JOB AD:\n' + a.extra.trim() : '', 'CV:\n' + plainCv(ver())].filter(Boolean).join('\n\n');
  const ready = () => { if ((a.mode === 'job' || a.mode === 'ask') && !a.extra.trim()) { toast(a.mode === 'job' ? 'Paste the job ad first.' : 'Write your question first.'); return false; } return true; };
  return h('section', { class: 'card pad' }, h('h2', {}, 'Ask AI'),
    h('p', { class: 'note' }, `Makes a ready prompt with the text of “${ver().name}”. Paste it into any AI chat. The name, email, phone and links from Contacts are left out.`),
    h('div', { class: 'chips' }, AI.map(([k, t]) => btn(t, () => { a.mode = k; render(); }, '', { 'aria-pressed': String(k === a.mode) }))),
    (a.mode === 'job' || a.mode === 'ask') && field(a.mode === 'job' ? 'Job ad' : 'Question', () => a.extra, (x) => { a.extra = x; }, { rows: 4, free: true }),
    h('div', { class: 'btns' },
      btn('Copy prompt', async () => { if (!ready()) return; try { await navigator.clipboard.writeText(text()); toast('Copied. Paste it into an AI chat.'); } catch { ui.manual = text(); render(); } }, 'main'),
      mobile && navigator.share && btn('Share', () => ready() && navigator.share({ text: text() }).catch(() => {}))),
    ui.manual && field('Copy from here', () => ui.manual, () => {}, { rows: 6, free: true }));
}


function versionTools() {
  const v = ver();
  return [
    field('Name', () => ver().name, (x) => { ver().name = x; bar(); }),
    field('Company you are applying to', () => ver().company, (x) => { ver().company = x; }, { placeholder: 'For RODO and the file name', page: true }),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Language'), seg([['pl', 'Polish'], ['en', 'English']], v.lang, (l) => { if (l === v.lang) return; if (v.rodoText === RODO[v.lang]) v.rodoText = RODO[l]; v.lang = l; touch(); render(); }, 'Language')),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Text size'), seg([['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']], v.size, (x) => { v.size = x; touch(); render(); }, 'Text size')),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Colour'), h('div', { class: 'colors' }, [['#002e73', 'Navy'], ['#111111', 'Black'], ['#0f5a4a', 'Green'], ['#7a1f3d', 'Burgundy']].map(([c, n]) => h('button', { type: 'button', title: n, 'aria-label': n, 'aria-pressed': String(v.color === c), style: 'background:' + c, onclick: () => { v.color = c; touch(); render(); } })))),
    check('Photo', () => v.photo, (x) => { v.photo = x; }, true), check('RODO consent', () => v.rodo, (x) => { v.rodo = x; }, true),
    h('div', { class: 'pair' }, btn('Duplicate', copyVersion), S.versionOrder.length > 1 && btn('Delete', () => { const id = ui.ver; delete S.versions[id]; S.versionOrder = S.versionOrder.filter((x) => x !== id); ui.ver = S.versionOrder[0]; ui.sel = null; touch(); render(); removed('Version deleted.'); }, 'danger')),
  ];
}
function copyVersion() {
  const id = uid(), v = clone(ver());
  v.name += ' (copy)';
  S.versions[id] = v; S.versionOrder = [...S.versionOrder, id];
  touch(); setVersion(id); toast('Copy made. Rename it, for example to the company.');
}
function moreScreen() {
  const cfg = local.get('sync'), v = ver();
  const f = { token: '', repo: '' };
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
  if (ui.open.history) history().then((l) => hist.replaceChildren(...(l.length ? l.map((s) => h('div', { class: 'item' }, h('div', { class: 'open' }, h('span', {}, new Date(s.at).toLocaleString('en-GB')), h('small', {}, s.why)), btn('Restore', async () => { await replaceState(s.state, 'Before restoring'); ui.over = null; render(); toast('Restored.'); }))) : [h('p', { class: 'note' }, 'Nothing here yet.')])));
  const card = (key, title, ...kids) => h('section', { class: 'card' }, h('div', { class: 'row' }, h('button', { type: 'button', class: 'head', 'aria-expanded': String(!!ui.open[key]), onclick: () => { ui.open[key] = !ui.open[key]; render(); } }, h('span', { class: 'tri' }, ui.open[key] ? '▾' : '▸'), h('b', {}, title))), ui.open[key] && h('div', { class: 'body' }, kids));
  return [
    !wide.matches && card('version', 'This version: ' + v.name, versionTools()),
    aiCard(),
    h('section', { class: 'card pad' }, h('h2', {}, 'Backup'),
      h('p', { class: 'note' }, 'One file with everything: experience, versions, photo. You can load it on another device.'),
      h('div', { class: 'btns' }, btn('Save backup', async () => { if (await deliver(new Blob([JSON.stringify(S)], { type: 'application/json' }), 'cv-backup-' + new Date().toISOString().slice(0, 10) + '.json')) { local.set('backup', Date.now()); render(); } }, 'main'), btn('Load backup', () => file.click())),
      local.get('backup') && h('p', { class: 'note' }, 'Last backup: ' + new Date(local.get('backup')).toLocaleString('en-GB')), file),
    h('section', { class: 'card pad' }, h('h2', {}, 'Sync'),
      cfg ? [h('p', { class: 'note' }, `Connected: ${cfg.repo}. ` + (local.get('synced') ? 'Last synced: ' + new Date(local.get('synced')).toLocaleString('en-GB') : '')),
        h('div', { class: 'btns' }, btn('Sync now', async () => { await runSync(true); render(); }, 'main'), btn('Disconnect here', () => { local.del('sync'); local.del('base'); render(); toast('Disconnected. Your CV is still on this device.'); }, 'plain'))]
        : [h('p', { class: 'note' }, 'Free, through a private GitHub repository. The key is stored only on this device.'),
          field('Repository', () => '', (x) => { f.repo = x; }, { free: true, placeholder: 'login/name', plain: true }),
          field('Access key', () => '', (x) => { f.token = x; }, { type: 'password', plain: true, free: true }),
          h('div', { class: 'btns' }, btn('Connect', async () => { try { await connect(f.token, f.repo); await runSync(true); render(); } catch (e) { toast(e instanceof SyncError ? e.message : 'Could not connect.'); } }, 'main'))]),
    card('history', 'History', hist),
  ];
}

/* ---------- frame ---------- */
function setVersion(id) { dropEmpty(ui.sel); ui.ver = id; ui.sel = null; local.set('ver', id); stalePdf(); render(); $('main').scrollTop = 0; }
function bar() {
  $('versions').replaceChildren(...S.versionOrder.map((id) => btn(S.versions[id].name || 'Untitled', () => setVersion(id), '', { 'aria-pressed': String(id === ui.ver) })),
    btn('+', () => { const id = uid(); S.versions[id] = newVersion('New version', 'pl'); S.versionOrder = [...S.versionOrder, id]; touch(); setVersion(id); if (!wide.matches) { ui.over = 'more'; ui.open.version = true; render(); } }, 'plus', { 'aria-label': 'New version', title: 'New version' }));
}
function openOver(x) { if (!wide.matches && ui.sel) select(null); ui.over = x; render(); $('over').scrollTop = 0; }
function render() {
  const main = $('main'), y = main.scrollTop, over = $('over'), oy = over.scrollTop;
  bar();
  main.replaceChildren(...(wide.matches ? [paper(), h('div', { class: 'below' }, spare())] : blocks()).flat(9).filter((x) => x instanceof Node));
  zoom(); rail(); sheet();
  main.scrollTop = y;
  over.hidden = !ui.over;
  const title = ui.over === 'pdf' ? 'PDF' : 'Menu';
  const head = h('div', { class: 'sheethead' }, h('b', {}, title), ui.over === 'pdf' && btn(mobile ? 'Share PDF' : 'Download PDF', exportPdf, 'main'), btn('Close', () => { ui.over = null; render(); }));
  if (ui.over === 'pdf') { if (!$('pages')) { over.replaceChildren(head, h('div', { id: 'pages' })); preview(); } } else over.replaceChildren(...(ui.over ? [head, ...[moreScreen()].flat(9).filter((x) => x instanceof Node)] : []));
  over.scrollTop = oy;
  if (!pdf) { clearTimeout(pdfTimer); pdfTimer = setTimeout(preview, 300); }
}
/** Fit the app into the part of the screen the on-screen keyboard leaves free. */
function fit() {
  const vv = window.visualViewport, a = $('app');
  if (!vv || vv.scale > 1.05) return;
  a.style.top = vv.offsetTop + 'px'; a.style.height = vv.height + 'px';
}

async function start() {
  S = await load();
  S = S ? repair(S) : initialState();
  lastSnap = 0;
  ui.ver = S.versions[local.get('ver')] ? local.get('ver') : S.versionOrder[0];
  settled = clone(S);
  render();
  status('Saved');
  navigator.storage?.persist?.().catch(() => {});
  wide.addEventListener('change', render);
  addEventListener('resize', zoom);
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { flush(); clearTimeout(syncTimer); if (!equal(local.get('base'), S)) runSync(); } else scheduleSync(100);
  });
  addEventListener('online', () => { scheduleSync(300); });
  addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (ui.over) { ui.over = null; render(); } else if (ui.sel) { document.activeElement?.blur?.(); select(null); } });
  $('undo').addEventListener('click', undo);
  $('pdf').addEventListener('click', () => openOver('pdf'));
  $('more').addEventListener('click', () => openOver('more'));
  $('main').addEventListener('click', (e) => { if (wide.matches && !e.target.closest('button')) select(null); });
  if (window.visualViewport) { fit(); visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); }
  // The same editor open in a second tab: take over what that tab saved.
  addEventListener('storage', (e) => {
    if (e.key !== STATE_KEY || !e.newValue || dirty) return;
    try { const n = JSON.parse(e.newValue).state; if (isState(n) && !equal(n, S)) { assignDeep(S, repair(n)); fixUi(); settled = clone(S); stalePdf(); showRemote(); } } catch { /* ignore a half-written value */ }
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast('A new version of the editor is ready.', 'Reload', async () => { await flush(); location.reload(); }); });
  }
  scheduleSync(300);
}
start();
