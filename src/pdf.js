import pdfMake from 'pdfmake/build/pdfmake.js';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
import regular from './fonts/Regular.ttf';
import bold from './fonts/Bold.ttf';
import italic from './fonts/It.ttf';
import boldItalic from './fonts/BoldIt.ttf';
import { SECTION_TITLES, orderedItems, value } from './model.js';

globalThis.pdfjsWorker = worker; // run pdf.js without a separate worker file
pdfMake.addVirtualFileSystem({ 'R.ttf': regular, 'B.ttf': bold, 'I.ttf': italic, 'BI.ttf': boldItalic });
pdfMake.addFonts({ Sans: { normal: 'R.ttf', bold: 'B.ttf', italics: 'I.ttf', bolditalics: 'BI.ttf' } });

const SIZES = { small: 9, normal: 10, large: 11 };

/** **bold** and *italic* to pdfmake runs. */
export function runs(text) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).filter(Boolean).map((p) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return { text: p.slice(2, -2), bold: true };
    if (/^\*[^*]+\*$/.test(p)) return { text: p.slice(1, -1), italics: true };
    return { text: p };
  });
}

const url = (s) => (/^[a-z]+:/i.test(s) ? s : 'https://' + s);
const lines = (s) => s.split('\n').map((x) => x.replace(/^\s*[-–•]\s+/, '').trim()).filter(Boolean);

export function dates(item, lang) {
  const end = item.now ? (lang === 'pl' ? 'obecnie' : 'Present') : item.end;
  return [item.start, end].filter(Boolean).join(' – ');
}

export function rodo(ver) {
  const c = ver.company.trim();
  return c ? ver.rodoText.replaceAll('{firma}', c) : ver.rodoText.replace(/ (przez|by) \{firma\}/g, '').replaceAll('{firma}', '');
}

function body(text) {
  const l = lines(text);
  if (!l.length) return [];
  if (l.length === 1) return [{ text: runs(l[0]) }];
  return [{ stack: l.map((t) => ({ columns: [{ width: 10, text: '–' }, { width: '*', text: runs(t) }], margin: [0, 0.5, 0, 0.5] })) }];
}

export function docDefinition(state, verId, photo) {
  const ver = state.versions[verId], p = state.profile, color = ver.color, fs = SIZES[ver.size] || 10;
  const get = (id, f) => value(state.items[id], id, ver, f).trim();
  const width = 595.28 - 2 * 50;

  const entry = (id) => {
    const it = state.items[id];
    const title = { text: get(id, 'title'), bold: true, color, fontSize: fs + 1 };
    if (it.link.trim()) title.link = url(it.link.trim());
    const right = [dates(it, ver.lang), get(id, 'place')].filter(Boolean);
    const org = get(id, 'org');
    const left = [];
    if (title.text) left.push({ text: title.link ? [title, { text: ' ↗', color, link: title.link, fontSize: fs - 1 }] : [title] });
    if (org) left.push({ text: org, italics: true });
    const head = { columns: [{ width: '*', stack: left }, ...(right.length ? [{ width: 'auto', stack: right, alignment: 'right' }] : [])], columnGap: 12 };
    const text = get(id, 'text');
    return { stack: [...(left.length || right.length ? [head] : []), ...body(text)], margin: [0, 0, 0, 7], unbreakable: text.length < 900 };
  };

  const grid = (ids, n, cell) => {
    const rows = [];
    for (let i = 0; i < ids.length; i += n) {
      const part = ids.slice(i, i + n);
      rows.push({ columns: Array.from({ length: n }, (_, k) => ({ width: '*', stack: part[k] ? cell(part[k]).filter((x) => x.text) : [''] })), columnGap: 12, margin: [0, 0, 0, 6], unbreakable: true });
    }
    return rows;
  };

  const blocks = {
    languages: (ids) => grid(ids, 4, (id) => [{ text: get(id, 'title'), bold: true }, { text: get(id, 'text') }]),
    certificates: (ids) => grid(ids, 3, (id) => {
      const it = state.items[id], d = dates(it, ver.lang);
      const t = { text: get(id, 'title'), bold: true };
      if (it.link.trim()) t.link = url(it.link.trim());
      return [t, { text: get(id, 'org') + (d ? (get(id, 'org') ? ` (${d})` : d) : '') }, { text: runs(get(id, 'text')) }].filter((x) => x.text.length);
    }),
    skills: (ids) => ids.map((id) => ({ text: [...(get(id, 'title') ? [{ text: get(id, 'title') + ': ', bold: true }] : []), ...runs(lines(get(id, 'text')).join(', '))], margin: [0, 0, 0, 3] })),
  };

  const heading = (t) => ({
    table: { widths: ['*'], body: [[{ text: t, bold: true, color, fontSize: fs + 3, alignment: 'center', fillColor: '#ecf0f5', margin: [0, 1, 0, 2] }]] },
    layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingTop: () => 0, paddingBottom: () => 0 }, margin: [0, 9, 0, 6],
  });

  const content = [];
  const nameLine = { text: [{ text: p.name, bold: true, fontSize: fs + 9, color }, ...(ver.headline.trim() ? [{ text: '  ' + ver.headline.trim(), italics: true, fontSize: fs + 5, color }] : [])] };
  const contacts = [];
  if (p.email.trim()) contacts.push({ text: p.email.trim(), link: 'mailto:' + p.email.trim() });
  if (p.phone.trim()) contacts.push({ text: p.phone.trim(), link: 'tel:' + p.phone.replace(/[^\d+]/g, '') });
  if (p.city.trim()) contacts.push({ text: p.city.trim() });
  const links = lines(p.links).map((l) => ({ text: l.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), link: url(l) }));
  const row = (a) => ({ text: a.flatMap((x, i) => (i ? [{ text: '   |   ', color: '#9aa5b5' }, x] : [x])), margin: [0, 4, 0, 0] });
  const head = [nameLine, ...[contacts, links].filter((a) => a.length).map(row)];
  content.push(ver.photo && photo ? { columns: [{ width: '*', stack: head }, { width: 80, image: photo }], columnGap: 16 } : { stack: head });

  for (const sec of ver.sections) {
    if (ver.off[sec]) continue;
    let inner;
    if (sec === 'summary') inner = ver.summary.trim() ? [{ text: runs(ver.summary.trim()) }] : [];
    else {
      const ids = orderedItems(state, ver, sec).filter((id) => ver.show[id]);
      inner = ids.length ? (blocks[sec] ? blocks[sec](ids) : ids.map(entry)) : [];
    }
    if (!inner.length) continue;
    const title = heading((ver.titles[sec] || '').trim() || SECTION_TITLES[ver.lang][sec]);
    // Keep a heading on the same page as the first thing under it.
    content.push({ stack: [title, inner[0]], unbreakable: inner[0].unbreakable !== false }, ...inner.slice(1));
  }
  if (ver.rodo && rodo(ver).trim()) content.push({ text: rodo(ver).trim(), fontSize: 7.5, color: '#555555', margin: [0, 14, 0, 0], unbreakable: true });

  return {
    pageSize: 'A4', pageMargins: [50, 42, 50, 42], content, language: ver.lang,
    info: { title: `${p.name} CV`.trim(), author: p.name },
    defaultStyle: { font: 'Sans', fontSize: fs, lineHeight: 1.08, color: '#111111' }, width,
  };
}

/** Crop the stored photo to 4:5 using zoom and offset (all kept with the photo). */
export async function cropPhoto(photo) {
  if (!photo) return null;
  const img = new Image();
  img.src = photo.src;
  await img.decode();
  const W = 480, H = 600, k = Math.max(W / img.width, H / img.height) * photo.zoom;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const w = img.width * k, h = img.height * k;
  c.getContext('2d').drawImage(img, (W - w) * photo.x, (H - h) * photo.y, w, h);
  return c.toDataURL('image/jpeg', 0.88);
}

export async function makePdf(state, verId) {
  const photo = state.versions[verId].photo ? await cropPhoto(state.photo) : null;
  return pdfMake.createPdf(docDefinition(state, verId, photo)).getBlob();
}

/** Draw every page of the real PDF as canvases, so the preview is the file itself. */
export async function renderPdf(blob, width) {
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false });
  const doc = await task.promise;
  const out = [];
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const viewport = page.getViewport({ scale: (width * dpr) / page.getViewport({ scale: 1 }).width });
    const c = document.createElement('canvas');
    c.width = Math.floor(viewport.width); c.height = Math.floor(viewport.height);
    await page.render({ canvasContext: c.getContext('2d'), canvas: c, viewport }).promise;
    c.text = (await page.getTextContent()).items.map((t) => t.str || '').join('').replace(/\s+/g, '');
    out.push(c);
  }
  await task.destroy();
  return out;
}
