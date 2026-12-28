// Data model, storage-independent logic: defaults, reading values, three-way merge.

export const TYPES = ['experience', 'skills', 'projects', 'education', 'languages', 'certificates', 'development', 'interests', 'other'];

export const TYPE_UI = {
  experience: ['Experience', 'Job title', 'Company'],
  skills: ['Skills', 'Skill group (optional)', null],
  projects: ['Projects', 'Title', 'Organisation'],
  education: ['Education', 'Degree, field', 'School'],
  languages: ['Languages', 'Language', null],
  certificates: ['Certificates', 'Title', 'Issued by'],
  development: ['Professional development', 'Title', 'Organisation'],
  interests: ['Interests', 'Title (optional)', null],
  other: ['Other', 'Title (optional)', 'Organisation'],
};

export const SECTION_TITLES = {
  pl: { contact: 'Kontakt', summary: 'O mnie', experience: 'Doświadczenie', skills: 'Umiejętności', projects: 'Projekty', education: 'Wykształcenie', languages: 'Języki', certificates: 'Certyfikaty', development: 'Rozwój zawodowy', interests: 'Zainteresowania', other: 'Inne' },
  en: { contact: 'Contact', summary: 'About me', experience: 'Experience', skills: 'Skills', projects: 'Projects', education: 'Education', languages: 'Languages', certificates: 'Certificates', development: 'Professional Development', interests: 'Interests', other: 'Other' },
};

export const RODO = {
  pl: 'Wyrażam zgodę na przetwarzanie moich danych osobowych dla potrzeb niezbędnych do realizacji procesu rekrutacji zgodnie z Rozporządzeniem Parlamentu Europejskiego i Rady (UE) 2016/679 z dnia 27 kwietnia 2016 r. w sprawie ochrony osób fizycznych w związku z przetwarzaniem danych osobowych i w sprawie swobodnego przepływu takich danych oraz uchylenia dyrektywy 95/46/WE (RODO).',
  en: 'I consent to the processing of my personal data for the purposes necessary to carry out the recruitment process, in accordance with Regulation (EU) 2016/679 of the European Parliament and of the Council of 27 April 2016 (GDPR).',
};

/** Sections of the narrow column. */
export const SIDE = new Set(['education', 'skills', 'languages', 'certificates', 'interests']);
export const HAS_DATES = new Set(['experience', 'projects', 'education', 'certificates', 'development', 'other']);
export const HAS_PLACE = new Set(['experience', 'projects', 'education', 'development', 'other']);

const POLAND = ['summary', 'experience', 'skills', 'projects', 'education', 'languages', 'certificates', 'development', 'interests', 'other'];

export function newVersion(name, lang) {
  return {
    name, lang, headline: '', summary: '', company: '', photo: true, rodo: true, rodoText: RODO[lang],
    onePage: true, sections: [...POLAND], off: {}, titles: {}, show: {}, order: {}, over: {},
  };
}

export function initialState() {
  return {
    v: 1,
    profile: { name: '', email: '', phone: '', city: '', links: '' },
    photo: null,
    colours: {}, // { side, accent } and the keys of PARTS in colours.js, only what differs from the built-in look
    items: {},
    versions: {
      pl: newVersion('Poland PL', 'pl'),
      plen: newVersion('Poland EN', 'en'),
    },
    versionOrder: ['pl', 'plen'],
  };
}

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

export function newItem(type) {
  return { type, title: { pl: '', en: '' }, org: { pl: '', en: '' }, place: { pl: '', en: '' }, text: { pl: '', en: '' }, link: '', start: '', end: '', now: false, made: Date.now() };
}

export const other = (lang) => (lang === 'pl' ? 'en' : 'pl');

/** Value of a text field in a version: version-only text, then its language, then the other language. */
export function value(item, id, ver, field) {
  const o = ver.over[id];
  if (o && o[field] !== undefined) return o[field];
  return item[field][ver.lang] || item[field][other(ver.lang)] || '';
}

/** True when the version would print text written in the other language. */
export function wrongLang(item, id, ver) {
  return ['title', 'text'].some((f) => !(ver.over[id] && ver.over[id][f] !== undefined) && !item[f][ver.lang].trim() && item[f][other(ver.lang)].trim());
}

/** Item ids of a type in the version's order; items it does not list yet go last. */
export function orderedItems(state, ver, sec) {
  const all = Object.keys(state.items).filter((id) => state.items[id].type === sec).sort((a, b) => state.items[a].made - state.items[b].made);
  const listed = (ver.order[sec] || []).filter((id) => all.includes(id));
  return [...listed, ...all.filter((id) => !listed.includes(id))];
}

export function isState(x) {
  return !!x && x.v === 1 && typeof x.items === 'object' && typeof x.versions === 'object' && Array.isArray(x.versionOrder) && x.versionOrder.some((id) => x.versions[id]) && typeof x.profile === 'object';
}

export function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => equal(a[k], b[k]));
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

/**
 * Three-way merge of base, local and remote. Edits to different fields are both kept.
 * When the same field changed on both sides the local value wins and its path is added to
 * `conflicts`; an edit always wins over a deletion.
 */
export function merge(base, local, remote, conflicts = [], path = '') {
  if (equal(local, remote)) return clone(local);
  if (equal(base, local)) return clone(remote);
  if (equal(base, remote)) return clone(local);
  if (local === undefined) return clone(remote);
  if (remote === undefined) return clone(local);
  if (Array.isArray(local) && Array.isArray(remote)) {
    const b = Array.isArray(base) ? base : [];
    const kept = local.filter((x) => remote.includes(x) || !b.includes(x));
    return [...kept, ...remote.filter((x) => !local.includes(x) && !b.includes(x))];
  }
  // A photo is one thing: mixing the picture of one device with the crop of another makes no sense.
  if (isObj(local) && isObj(remote) && path !== '/photo') {
    const out = {};
    for (const k of new Set([...Object.keys(remote), ...Object.keys(local)])) {
      const m = merge(isObj(base) ? base[k] : undefined, local[k], remote[k], conflicts, path + '/' + k);
      if (m !== undefined) out[k] = m;
    }
    return out;
  }
  conflicts.push(path);
  return clone(local);
}

// Default version names from the first release, renamed when the interface became English.
const OLD_NAMES = { 'Польша PL': 'Poland PL', 'Польша EN': 'Poland EN', 'Фелоушипы': 'Fellowships' };

/** Merge can leave a version listed but gone, or present but unlisted. */
export function repair(s) {
  for (const v of Object.values(s.versions)) {
    v.name = OLD_NAMES[v.name] || v.name;
    delete v.joined; // one list of jobs and projects, tried and dropped
    const c = (v.company || '').trim(); // was a field of its own; the version's name does its work now
    if (c) { v.rodoText = v.rodoText.replaceAll('{firma}', c); if (!v.name.includes(c)) v.name = `${v.name} ${c}`.trim(); }
    v.company = '';
    v.onePage ??= !!v.rodo; // CVs for the Polish market are always exactly one page
  }
  s.colours ??= {};
  s.versionOrder = s.versionOrder.filter((id) => s.versions[id]);
  for (const id of Object.keys(s.versions)) if (!s.versionOrder.includes(id)) s.versionOrder.push(id);
  if (!s.versionOrder.length) { s.versions.pl = newVersion('Poland PL', 'pl'); s.versionOrder = ['pl']; }
  return s;
}

/** Make `target` equal to `src` while keeping the same nested objects, which open screens still point at. */
export function assignDeep(target, src) {
  for (const k of Object.keys(target)) if (!(k in src)) delete target[k];
  for (const k of Object.keys(src)) {
    if (isObj(target[k]) && isObj(src[k])) assignDeep(target[k], src[k]);
    else target[k] = clone(src[k]);
  }
  return target;
}

/** Has the CV any entry with text, or only a name and contact details? */
export const hasEntries = (s) => !!s && Object.values(s.items).some((i) => ['title', 'org', 'text'].some((f) => i[f].pl.trim() || i[f].en.trim()));
