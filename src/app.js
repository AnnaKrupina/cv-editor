import {
  HAS_DATES, HAS_PLACE, RODO, SECTION_TITLES, TYPES, TYPE_UI, clone, equal, initialState, isState, merge,
  newItem, newVersion, orderedItems, other, repair, uid, value, wrongLang,
} from './model.js';
import { STATE_KEY, SyncError, connect, history, load, local, save, snapshot, sync } from './store.js';
import { cropPhoto, dates, makePdf, renderPdf } from './pdf.js';

let S;
const ui = { tab: 'cv', ver: null, sheet: null, open: {}, zoom: 1 };
const wide = matchMedia('(min-width: 1000px)');
const mobile = /iPhone|iPad|Android/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const ver = () => S.versions[ui.ver];
const $ = (id) => document.getElementById(id);

/* ---------- tiny DOM helpers ---------- */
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
const iconBtn = (sign, name, onclick, disabled) => h('button', { type: 'button', class: 'icon', title: name, 'aria-label': name, disabled, onclick }, sign);

let toastTimer;
function toast(text, action, fn) {
  const t = $('toast');
  t.replaceChildren(h('span', {}, text), action ? btn(action, () => { t.hidden = true; fn(); }) : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 9000 : 4500);
}

/** Labelled text input; get/set always go through live state. */
function field(label, get, set, o = {}) {
  const id = 'f' + uid();
  const el = o.rows
    ? h('textarea', { id, rows: o.rows, placeholder: o.placeholder, spellcheck: true, lang: o.lang })
    : h('input', { id, type: o.type || 'text', placeholder: o.placeholder, inputMode: o.inputMode, autocomplete: 'off', autocapitalize: o.plain ? 'none' : undefined, spellcheck: !o.plain, lang: o.lang });
  el.value = get() || '';
  const grow = () => { if (o.rows) { el.style.height = 'auto'; el.style.height = el.scrollHeight + 2 + 'px'; } };
  el.addEventListener('input', () => { set(el.value); grow(); touch(); });
  if (o.rows) requestAnimationFrame(grow);
  const wrap = (mark) => {
    const [a, b] = [el.selectionStart, el.selectionEnd];
    if (a === b) { toast('Сначала выдели слово.'); return; }
    el.setRangeText(mark + el.value.slice(a, b) + mark, a, b, 'select');
    el.dispatchEvent(new Event('input'));
    el.focus();
  };
  const keep = (e) => e.preventDefault(); // do not lose the selection
  return h('div', { class: 'field ' + (o.cls || '') },
    h('div', { class: 'lab' }, h('label', { htmlFor: id }, label),
      o.format && h('span', { class: 'fmt' },
        h('button', { type: 'button', title: 'Жирный', 'aria-label': 'Жирный', onpointerdown: keep, onclick: () => wrap('**') }, h('b', {}, 'Ж')),
        h('button', { type: 'button', title: 'Курсив', 'aria-label': 'Курсив', onpointerdown: keep, onclick: () => wrap('*') }, h('i', {}, 'К')))),
    el);
}
function check(label, get, set) {
  const c = h('input', { type: 'checkbox', checked: !!get() });
  c.addEventListener('change', () => { set(c.checked); touch(); });
  return h('label', { class: 'check' }, c, h('span', {}, label));
}
function seg(options, cur, set, label) {
  return h('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([v, t]) => btn(t, () => set(v), '', { 'aria-pressed': String(v === cur) })));
}
function move(arr, i, d) { const a = [...arr];[a[i], a[i + d]] = [a[i + d], a[i]]; return a; }

/* ---------- saving ---------- */
let saveTimer, pdfTimer, syncTimer, dirty = false, lastSnap = 0;
function touch() {
  dirty = true;
  status('Сохраняю…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 250);
  stalePdf();
  scheduleSync(8000);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  dirty = false;
  if (Date.now() - lastSnap > 10 * 60e3) { lastSnap = Date.now(); snapshot(S, 'Автоматически'); }
  if (await save(S)) status('Сохранено на устройстве');
  else { status('Не сохранено!', true); toast('Не получилось сохранить на устройстве. Сделай копию в разделе «Ещё».'); }
}
function status(t, bad) { const e = $('status'); e.textContent = t; e.classList.toggle('bad', !!bad); }
async function replaceState(next, why) {
  await snapshot(S, why);
  S = repair(clone(next));
  if (!S.versions[ui.ver]) ui.ver = S.versionOrder[0];
  ui.sheet = null;
  touch(); await flush(); render();
}

const busy = () => ui.sheet || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '');
function scheduleSync(ms) { if (!local.get('sync')) return; clearTimeout(syncTimer); syncTimer = setTimeout(() => (busy() ? scheduleSync(5000) : runSync()), ms); }
let syncing = null;
function runSync(loud) {
  if (!local.get('sync')) return Promise.resolve();
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      const r = await sync(() => S, async (next, before) => {
        S = repair(merge(before, S, next));
        if (!S.versions[ui.ver]) ui.ver = S.versionOrder[0];
        if (ui.sheet && !S.items[ui.sheet.id]) ui.sheet = null;
        await save(S); stalePdf(); render();
      });
      status('Синхронизировано');
      if (r.conflicts) toast('Одно и то же место правилось на двух устройствах. Оставлен текст отсюда, второй лежит в истории.', 'История', () => { ui.tab = 'more'; ui.open.history = true; render(); });
      else if (loud) toast('Синхронизировано.');
    } catch (e) {
      if (!(e instanceof SyncError)) console.error(e);
      status(navigator.onLine ? 'Не синхронизировано' : 'Сохранено, нет сети');
      if (loud) toast(e instanceof SyncError ? e.message : 'Синхронизация не удалась. Правки сохранены здесь.');
    } finally { syncing = null; }
  })();
  return syncing;
}

/* ---------- PDF ---------- */
let pdf = null, pdfRun = 0;
function stalePdf() {
  pdf = null; pdfRun++;
  clearTimeout(pdfTimer);
  if (ui.tab === 'pdf' || wide.matches) pdfTimer = setTimeout(preview, 600);
}
async function preview() {
  const box = $('pages');
  if (!box) return;
  const run = ++pdfRun, id = ui.ver;
  try {
    const blob = await makePdf(S, id);
    if (run !== pdfRun) return;
    const width = Math.max(200, box.clientWidth);
    const pages = await renderPdf(blob, width);
    if (run !== pdfRun) return;
    pdf = { blob, id };
    pages.forEach((c, i) => { c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Страница ' + (i + 1)); });
    box.replaceChildren(...pages);
    const n = pages.length;
    $('count').textContent = n + (n % 10 === 1 && n % 100 !== 11 ? ' страница' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 > 20) ? ' страницы' : ' страниц');
  } catch (e) {
    console.error(e);
    if (run === pdfRun) box.replaceChildren(h('p', { class: 'note' }, 'PDF не собрался. Текст CV цел. Попробуй убрать последнее изменение.'));
  }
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
        if (e.name === 'NotAllowedError') { toast('Готово, нажми ещё раз.'); return false; }
      }
    }
  }
  if (mobile && installed) { toast('Это устройство не дало передать файл. Открой редактор в Safari и повтори.'); return false; }
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
  return true;
}
async function exportPdf() {
  if (!pdf || pdf.id !== ui.ver) {
    const id = ui.ver, run = pdfRun;
    try { const blob = await makePdf(S, id); if (run === pdfRun) pdf = { blob, id }; await deliver(blob, pdfName()); } catch (e) { console.error(e); toast('PDF не собрался.'); }
    return;
  }
  await deliver(pdf.blob, pdfName());
}

/* ---------- screens ---------- */
function cvScreen() {
  const v = ver(), L = v.lang;
  const set = (k) => (x) => { ver()[k] = x; };
  const secs = v.sections.map((sec, i) => {
    const off = v.off[sec], open = ui.open[sec];
    const ids = sec === 'summary' ? [] : orderedItems(S, v, sec);
    const shown = ids.filter((id) => v.show[id]).length;
    const title = (v.titles[sec] || '').trim() || SECTION_TITLES[L][sec];
    const hint = sec === 'summary' ? (v.summary.trim() ? '' : 'пусто') : ids.length ? `${shown} из ${ids.length}` : 'пусто';
    return h('section', { class: 'card' + (off ? ' off' : '') },
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'head', 'aria-expanded': String(!!open), onclick: () => { ui.open[sec] = !open; render(); } }, h('span', { class: 'tri' }, open ? '▾' : '▸'), h('b', {}, title), h('small', {}, off ? 'скрыт' : hint)),
        iconBtn('↑', 'Выше: ' + title, () => { v.sections = move(v.sections, i, -1); touch(); render(); }, i === 0),
        iconBtn('↓', 'Ниже: ' + title, () => { v.sections = move(v.sections, i, 1); touch(); render(); }, i === v.sections.length - 1)),
      open && h('div', { class: 'body' },
        check('Показывать раздел', () => !v.off[sec], (x) => { if (x) delete ver().off[sec]; else ver().off[sec] = true; setTimeout(render); }),
        sec === 'summary'
          ? field('Текст', () => ver().summary, set('summary'), { rows: 4, format: true, lang: L })
          : [ids.map((id) => itemRow(id, ids)), btn('+ Добавить', () => addItem(sec), 'add')],
        field('Название раздела', () => ver().titles[sec], (x) => { ver().titles[sec] = x; }, { placeholder: SECTION_TITLES[L][sec], lang: L })));
  });
  return [
    h('section', { class: 'card pad' },
      field('Кто ты: строка рядом с именем', () => ver().headline, set('headline'), { lang: L }),
      field('Компания, куда подаёшься', () => ver().company, set('company'), { placeholder: 'Попадёт в RODO и имя файла' })),
    secs,
    h('section', { class: 'card pad' },
      h('div', { class: 'two' },
        check(S.photo ? 'Фото' : 'Фото (ещё не добавлено)', () => ver().photo, set('photo')),
        check('Согласие RODO', () => ver().rodo, (x) => { ver().rodo = x; setTimeout(render); })),
      v.rodo && field('Текст RODO', () => ver().rodoText, set('rodoText'), { rows: 3, lang: L }),
      h('div', { class: 'two' },
        h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Размер текста'), seg([['small', 'Мелкий'], ['normal', 'Обычный'], ['large', 'Крупный']], v.size, (x) => { v.size = x; touch(); render(); }, 'Размер текста')),
        h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Цвет'), h('div', { class: 'colors' }, [['#002e73', 'Синий'], ['#111111', 'Чёрный'], ['#0f5a4a', 'Зелёный'], ['#7a1f3d', 'Бордовый']].map(([c, n]) => h('button', { type: 'button', title: n, 'aria-label': n, 'aria-pressed': String(v.color === c), style: 'background:' + c, onclick: () => { v.color = c; touch(); render(); } }))))),
    ),
  ];
}

function itemRow(id, ids) {
  const v = ver(), it = S.items[id], i = ids.indexOf(id), on = !!v.show[id];
  const name = value(it, id, v, 'title').trim() || value(it, id, v, 'text').split('\n')[0].trim() || 'Без названия';
  const sub = [value(it, id, v, 'org'), dates(it, v.lang)].filter(Boolean).join(', ');
  const c = h('input', { type: 'checkbox', checked: on, 'aria-label': 'Показывать: ' + name });
  c.addEventListener('change', () => { if (c.checked) v.show[id] = true; else delete v.show[id]; touch(); render(); });
  return h('div', { class: 'item' + (on ? '' : ' off') }, h('label', { class: 'hit' }, c),
    h('button', { type: 'button', class: 'open', onclick: () => openItem(id, false) }, h('span', {}, name), sub && h('small', {}, sub),
      (v.over[id] || (on && wrongLang(it, id, v))) && h('small', { class: 'tag' }, v.over[id] ? 'свой текст в этой версии' : `нет текста на ${v.lang.toUpperCase()}, выводится ${other(v.lang).toUpperCase()}`)),
    iconBtn('↑', 'Выше: ' + name, () => { v.order[it.type] = move(ids, i, -1); touch(); render(); }, i === 0),
    iconBtn('↓', 'Ниже: ' + name, () => { v.order[it.type] = move(ids, i, 1); touch(); render(); }, i === ids.length - 1));
}
function addItem(type) {
  const id = uid();
  S.items[id] = newItem(type);
  ver().show[id] = true;
  touch(); openItem(id, false);
}
function openItem(id, only) { ui.sheet = { id, lang: ver().lang, only: only || !!ver().over[id] }; render(); $('sheet').scrollTop = 0; }

function allScreen() {
  const p = (k) => [() => S.profile[k], (x) => { S.profile[k] = x; }];
  return [
    h('section', { class: 'card pad' }, h('h2', {}, 'Контакты'),
      field('Имя и фамилия', ...p('name')),
      h('div', { class: 'two' }, field('Почта', ...p('email'), { type: 'email', plain: true }), field('Телефон', ...p('phone'), { type: 'tel' })),
      field('Город', ...p('city')),
      field('Ссылки, каждая с новой строки', ...p('links'), { rows: 2, plain: true })),
    photoCard(),
    TYPES.map((t) => {
      const ids = Object.keys(S.items).filter((id) => S.items[id].type === t).sort((a, b) => S.items[a].made - S.items[b].made);
      return h('section', { class: 'card pad' }, h('h2', {}, TYPE_UI[t][0]),
        ids.map((id) => {
          const it = S.items[id], nm = it.title[ver().lang] || it.title[other(ver().lang)] || (it.text[ver().lang] || it.text[other(ver().lang)]).split('\n')[0] || 'Без названия';
          const where = S.versionOrder.filter((x) => S.versions[x].show[id]).map((x) => S.versions[x].name).join(', ');
          return h('div', { class: 'item' }, h('button', { type: 'button', class: 'open', onclick: () => openItem(id, false) }, h('span', {}, nm), h('small', {}, where || 'нигде не показывается')));
        }), btn('+ Добавить', () => addItem(t), 'add'));
    }),
  ];
}

function photoCard() {
  const box = h('div', { class: 'photo' });
  const redraw = async () => { const src = await cropPhoto(S.photo); if (src) box.replaceChildren(h('img', { src, alt: 'Фото в CV' })); };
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
    } catch { toast('Это фото не открылось. Попробуй JPG или PNG.'); } finally { URL.revokeObjectURL(u); }
  });
  const slide = (label, k, min, max) => {
    const r = h('input', { type: 'range', min, max, step: 0.01, 'aria-label': label });
    r.value = S.photo[k];
    r.addEventListener('input', () => { S.photo[k] = +r.value; redraw(); touch(); });
    return h('label', { class: 'slide' }, h('span', {}, label), r);
  };
  if (S.photo) redraw();
  return h('section', { class: 'card pad' }, h('h2', {}, 'Фото'),
    h('div', { class: 'photorow' }, S.photo && box,
      h('div', { class: 'grow' },
        S.photo && [slide('Крупнее', 'zoom', 1, 3), slide('Влево, вправо', 'x', 0, 1), slide('Вверх, вниз', 'y', 0, 1)],
        h('div', { class: 'btns' }, btn(S.photo ? 'Заменить' : 'Выбрать фото', () => pick.click()),
          S.photo && btn('Убрать', () => { const old = S.photo; S.photo = null; touch(); render(); toast('Фото убрано.', 'Вернуть', () => { S.photo = old; touch(); render(); }); }, 'plain')))), pick);
}

function pdfScreen() {
  return h('div', { class: 'pdf' },
    h('div', { class: 'pdfbar' }, h('span', { id: 'count', role: 'status' }, 'Собираю…'), btn(mobile ? 'Отправить PDF' : 'Скачать PDF', exportPdf, 'main')),
    h('div', { id: 'pages' }));
}

const AI = [
  ['review', 'Разобрать CV', 'Разбери это CV. Назови, что в нём слабее всего и почему, и предложи конкретные замены формулировок.'],
  ['job', 'Подогнать под вакансию', 'Сравни CV с вакансией. Скажи, что в CV уже подходит, чего не хватает и что переформулировать. Предложи готовые формулировки.'],
  ['pl', 'Перевести на польский', 'Переведи текст CV на естественный деловой польский, как пишут в CV в Польше. Сохрани структуру.'],
  ['en', 'Перевести на английский', 'Переведи текст CV на естественный деловой английский. Сохрани структуру.'],
  ['ask', 'Свой вопрос', ''],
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
  const text = () => [mode[2] || a.extra.trim(), 'Не выдумывай факты, цифры и навыки: используй только то, что есть в тексте. Если чего-то не хватает, спроси. Отвечай по-русски, а формулировки для CV давай на языке CV' + (['pl', 'en'].includes(a.mode) ? ' перевода' : '') + '.', a.mode === 'job' ? 'ВАКАНСИЯ:\n' + a.extra.trim() : '', 'CV:\n' + plainCv(ver())].filter(Boolean).join('\n\n');
  const ready = () => { if ((a.mode === 'job' || a.mode === 'ask') && !a.extra.trim()) { toast(a.mode === 'job' ? 'Вставь текст вакансии.' : 'Напиши вопрос.'); return false; } return true; };
  return h('section', { class: 'card pad' }, h('h2', {}, 'Спросить ИИ'),
    h('p', { class: 'note' }, `Соберёт готовый запрос с текстом версии «${ver().name}». Вставь его в любой ИИ-чат. Имя, почта, телефон и ссылки из контактов в запрос не попадают.`),
    h('div', { class: 'chips' }, AI.map(([k, t]) => btn(t, () => { a.mode = k; render(); }, '', { 'aria-pressed': String(k === a.mode) }))),
    (a.mode === 'job' || a.mode === 'ask') && field(a.mode === 'job' ? 'Текст вакансии' : 'Вопрос', () => a.extra, (x) => { a.extra = x; }, { rows: 4 }),
    h('div', { class: 'btns' },
      btn('Скопировать запрос', async () => { if (!ready()) return; try { await navigator.clipboard.writeText(text()); toast('Скопировано. Вставь в ИИ-чат.'); } catch { ui.manual = text(); render(); } }, 'main'),
      mobile && navigator.share && btn('Поделиться', () => ready() && navigator.share({ text: text() }).catch(() => {}))),
    ui.manual && field('Скопируй отсюда', () => ui.manual, () => {}, { rows: 6 }));
}

function moreScreen() {
  const cfg = local.get('sync'), v = ver();
  const f = { token: '', repo: '' };
  const file = h('input', { type: 'file', accept: '.json,.txt,application/json,text/plain', hidden: true });
  file.addEventListener('change', async () => {
    if (!file.files[0]) return;
    let x = null;
    try { x = JSON.parse(await file.files[0].text()); } catch { /* reported below */ }
    if (!isState(x)) { toast('Это не копия из редактора CV.'); return; }
    await replaceState(x, 'Перед загрузкой копии');
    toast('Копия загружена. Прежнее состояние лежит в истории.');
  });
  const hist = h('div', {});
  if (ui.open.history) history().then((l) => hist.replaceChildren(...(l.length ? l.map((s) => h('div', { class: 'item' }, h('div', { class: 'open' }, h('span', {}, new Date(s.at).toLocaleString('ru')), h('small', {}, s.why)), btn('Вернуть', async () => { await replaceState(s.state, 'Перед возвратом'); toast('Возвращено.'); }))) : [h('p', { class: 'note' }, 'Пока пусто.')])));
  const card = (key, title, ...kids) => h('section', { class: 'card' }, h('div', { class: 'row' }, h('button', { type: 'button', class: 'head', 'aria-expanded': String(!!ui.open[key]), onclick: () => { ui.open[key] = !ui.open[key]; render(); } }, h('span', { class: 'tri' }, ui.open[key] ? '▾' : '▸'), h('b', {}, title))), ui.open[key] && h('div', { class: 'body' }, kids));
  return [
    aiCard(),
    h('section', { class: 'card pad' }, h('h2', {}, 'Резервная копия'),
      h('p', { class: 'note' }, 'Один файл со всем: опыт, версии, фото. Его можно загрузить на другом устройстве.'),
      h('div', { class: 'btns' }, btn('Сохранить копию', async () => { if (await deliver(new Blob([JSON.stringify(S)], { type: 'application/json' }), 'cv-kopia-' + new Date().toISOString().slice(0, 10) + '.json')) { local.set('backup', Date.now()); render(); } }, 'main'), btn('Загрузить копию', () => file.click())),
      local.get('backup') && h('p', { class: 'note' }, 'Последняя копия: ' + new Date(local.get('backup')).toLocaleString('ru')), file),
    h('section', { class: 'card pad' }, h('h2', {}, 'Синхронизация'),
      cfg ? [h('p', { class: 'note' }, `Подключено: ${cfg.repo}. ` + (local.get('synced') ? 'Последний раз: ' + new Date(local.get('synced')).toLocaleString('ru') : '')),
        h('div', { class: 'btns' }, btn('Синхронизировать', async () => { await runSync(true); render(); }, 'main'), btn('Отключить здесь', () => { local.del('sync'); local.del('base'); render(); toast('Отключено. CV на устройстве осталось.'); }, 'plain'))]
        : [h('p', { class: 'note' }, 'Бесплатно, через приватное хранилище на GitHub. Ключ хранится только на этом устройстве.'),
          field('Хранилище', () => '', (x) => { f.repo = x; }, { placeholder: 'логин/название', plain: true }),
          field('Ключ доступа', () => '', (x) => { f.token = x; }, { type: 'password', plain: true }),
          h('div', { class: 'btns' }, btn('Подключить', async () => { try { await connect(f.token, f.repo); await runSync(true); render(); } catch (e) { toast(e instanceof SyncError ? e.message : 'Не получилось подключить.'); } }, 'main'))]),
    card('version', 'Версия «' + v.name + '»',
      field('Название', () => ver().name, (x) => { ver().name = x; header(); }),
      h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Язык версии'), seg([['pl', 'Польский'], ['en', 'Английский']], v.lang, (l) => { if (l === v.lang) return; if (v.rodoText === RODO[v.lang]) v.rodoText = RODO[l]; v.lang = l; touch(); render(); }, 'Язык версии')),
      h('div', { class: 'btns' }, btn('Сделать копию версии', () => copyVersion()),
        S.versionOrder.length > 1 && btn('Удалить версию', () => {
          const id = ui.ver, old = clone(v), order = [...S.versionOrder];
          delete S.versions[id]; S.versionOrder = S.versionOrder.filter((x) => x !== id); ui.ver = S.versionOrder[0]; touch(); render();
          toast('Версия удалена.', 'Вернуть', () => { S.versions[id] = old; S.versionOrder = order; ui.ver = id; touch(); render(); });
        }, 'danger'))),
    card('history', 'История изменений', hist),
  ];
}
function copyVersion() {
  const id = uid(), v = clone(ver());
  v.name += ' (копия)';
  S.versions[id] = v; S.versionOrder = [...S.versionOrder, id]; ui.ver = id; ui.open.version = true; ui.tab = 'more';
  touch(); render(); toast('Готово. Назови её, например, именем компании.');
}

/* ---------- item editor ---------- */
function sheet() {
  const s = ui.sheet, box = $('sheet');
  box.hidden = $('shade').hidden = !s;
  document.body.classList.toggle('lock', !!s);
  if (!s) return box.replaceChildren();
  const id = s.id, it = S.items[id], v = ver(), [tName, tTitle, tOrg] = TYPE_UI[it.type];
  const lang = s.only ? v.lang : s.lang;
  const bind = (f) => (s.only
    ? [() => value(S.items[id], id, ver(), f), (x) => { (ver().over[id] ||= {})[f] = x; }]
    : [() => S.items[id][f][lang], (x) => { S.items[id][f][lang] = x; }]);
  // While a translation is empty, show the text in the other language as a grey reference.
  const ref = (f) => (s.only ? undefined : it[f][other(lang)] || undefined);
  const plain = (f) => [() => S.items[id][f], (x) => { S.items[id][f] = x; }];
  const close = () => {
    const i = S.items[id]; // drop an entry that was opened and never filled in
    const empty = i && !['title', 'org', 'place', 'text'].some((f) => i[f].pl.trim() || i[f].en.trim()) && !i.link && !i.start && !i.end && !S.versionOrder.some((x) => S.versions[x].over[id]);
    if (empty) { remove(id); touch(); }
    ui.sheet = null; render(); scheduleSync(1500);
  };
  s.close = close;
  const textLabel = { skills: 'Навыки через запятую', languages: 'Уровень' }[it.type] || 'Текст: каждая строка станет пунктом';
  box.replaceChildren(...[
    h('div', { class: 'sheethead' }, h('b', { id: 'sheettitle' }, tName), btn('Готово', close, 'main')),
    seg([[false, 'Общий текст'], [true, 'Только в «' + v.name + '»']], s.only, (x) => { s.only = x; render(); }, 'Где менять текст'),
    !s.only && seg([['pl', 'Польский'], ['en', 'Английский']], lang, (l) => { s.lang = l; render(); }, 'Язык текста'),
    s.only && h('p', { class: 'note' }, 'Правки ниже увидит только эта версия. Даты и ссылка общие для всех.'),
    field(tTitle, ...bind('title'), { lang, placeholder: ref('title') }),
    tOrg && field(tOrg, ...bind('org'), { lang, placeholder: ref('org') }),
    HAS_DATES.has(it.type) && [h('div', { class: 'two' }, field('Начало', ...plain('start'), { placeholder: '10/2025' }), field('Конец', ...plain('end'), { placeholder: '06/2026' })),
      check('По настоящее время', ...plain('now'))],
    HAS_PLACE.has(it.type) && field('Место', ...bind('place'), { lang, placeholder: ref('place') }),
    field(textLabel, ...bind('text'), { rows: it.type === 'languages' ? undefined : 5, format: it.type !== 'languages', lang, placeholder: ref('text') }),
    HAS_DATES.has(it.type) && field('Ссылка', ...plain('link'), { plain: true, inputMode: 'url' }),
    h('div', { class: 'field' }, h('div', { class: 'lab' }, 'Показывать в версиях'),
      S.versionOrder.map((x) => check(S.versions[x].name, () => S.versions[x].show[id], (on) => { if (on) S.versions[x].show[id] = true; else delete S.versions[x].show[id]; }))),
    h('div', { class: 'btns' },
      v.over[id] && btn('Вернуть общий текст', () => { const old = v.over[id]; delete v.over[id]; s.only = false; touch(); render(); toast('В этой версии снова общий текст.', 'Отменить', () => { ver().over[id] = old; touch(); render(); }); }),
      btn('Удалить везде', () => {
        const before = clone(S);
        remove(id); ui.sheet = null; touch(); render();
        toast('Удалено из всех версий.', 'Вернуть', () => {
          S.items[id] = before.items[id];
          for (const x of Object.keys(before.versions)) if (S.versions[x]) for (const k of ['show', 'over']) if (before.versions[x][k][id]) S.versions[x][k][id] = before.versions[x][k][id];
          for (const x of Object.keys(before.versions)) if (S.versions[x] && before.versions[x].order[it.type]) S.versions[x].order[it.type] = before.versions[x].order[it.type];
          touch(); render();
        });
      }, 'danger')),
  ].flat(9).filter((x) => x instanceof Node));
}
function remove(id) {
  const t = S.items[id].type;
  delete S.items[id];
  for (const v of Object.values(S.versions)) { delete v.show[id]; delete v.over[id]; if (v.order[t]) v.order[t] = v.order[t].filter((x) => x !== id); }
}

/* ---------- frame ---------- */
const TABS = [['cv', 'CV'], ['all', 'Весь опыт'], ['pdf', 'PDF'], ['more', 'Ещё']];
function header() {
  const sel = h('select', { 'aria-label': 'Версия CV' }, S.versionOrder.map((id) => h('option', { value: id, selected: id === ui.ver }, S.versions[id].name || 'Без названия')), h('option', { value: '+' }, '+ Новая версия'));
  sel.addEventListener('change', () => {
    if (sel.value === '+') {
      const id = uid(); S.versions[id] = newVersion('Новая версия', 'pl'); S.versionOrder = [...S.versionOrder, id];
      ui.ver = id; ui.tab = 'more'; ui.open.version = true; touch();
    } else { ui.ver = sel.value; local.set('ver', ui.ver); stalePdf(); }
    render();
  });
  $('version').replaceChildren(sel);
}
let lastTab;
function render() {
  if (wide.matches && ui.tab === 'pdf') ui.tab = 'cv';
  header();
  $('tabs').replaceChildren(...TABS.filter(([k]) => !(wide.matches && k === 'pdf')).map(([k, t]) => btn(t, () => { ui.tab = k; render(); }, '', { 'aria-current': ui.tab === k ? 'page' : undefined })));
  const y = window.scrollY, main = $('main');
  const pane = { cv: cvScreen, all: allScreen, more: moreScreen, pdf: pdfScreen }[ui.tab]();
  main.replaceChildren(...[pane].flat(9).filter((x) => x instanceof Node));
  const side = $('side');
  side.hidden = !wide.matches;
  if (wide.matches) { if (!side.firstChild) { side.replaceChildren(pdfScreen()); preview(); } } else side.replaceChildren();
  if (ui.tab === 'pdf') preview();
  sheet();
  window.scrollTo(0, lastTab === ui.tab ? y : 0);
  lastTab = ui.tab;
}

async function start() {
  S = await load();
  S = S ? repair(S) : initialState();
  lastSnap = 0;
  ui.ver = S.versions[local.get('ver')] ? local.get('ver') : S.versionOrder[0];
  if (!Object.keys(S.items).length && !S.profile.name) ui.tab = 'all';
  render();
  status('Сохранено на устройстве');
  navigator.storage?.persist?.().catch(() => {});
  wide.addEventListener('change', render);
  let rw = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== rw) { rw = innerWidth; stalePdf(); } });
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { flush(); if (busy()) document.activeElement?.blur?.(); runSync(); } else scheduleSync(300);
  });
  addEventListener('online', () => scheduleSync(500));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.sheet) ui.sheet.close(); });
  $('shade').addEventListener('click', () => ui.sheet?.close());
  // The same editor open in a second tab: take over what that tab saved.
  addEventListener('storage', (e) => {
    if (e.key !== STATE_KEY || !e.newValue || dirty) return;
    try { const n = JSON.parse(e.newValue).state; if (isState(n) && !equal(n, S)) { S = repair(n); if (!S.versions[ui.ver]) ui.ver = S.versionOrder[0]; if (ui.sheet && !S.items[ui.sheet.id]) ui.sheet = null; stalePdf(); render(); } } catch { /* ignore a half-written value */ }
  });
  if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  scheduleSync(300);
}
start();
