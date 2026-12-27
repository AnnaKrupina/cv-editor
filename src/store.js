// Saving on the device (two copies), history of snapshots, and sync with a private GitHub repo.
import { clone, equal, initialState, isState, merge, repair } from './model.js';

const LS = 'cv-editor:';
let dbp;
function db() {
  return (dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open('cv-editor', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  }));
}
async function idb(mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction('kv', mode), q = fn(t.objectStore('kv'));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
const get = (k) => idb('readonly', (s) => s.get(k));
const put = (k, v) => idb('readwrite', (s) => s.put(v, k));

export const local = {
  get(k) { try { return JSON.parse(localStorage.getItem(LS + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(LS + k); } catch { /* storage unavailable */ } },
};
export const STATE_KEY = LS + 'state';

export async function load() {
  const a = local.get('state');
  let b = null;
  try { b = await get('state'); } catch { /* only one copy available */ }
  const ok = [a, b].filter((x) => x && isState(x.state)).sort((x, y) => y.at - x.at);
  return ok[0] ? ok[0].state : null;
}

/** Writes both copies. Returns false only if neither could be written. */
export async function save(state) {
  const rec = { at: Date.now(), state };
  const a = local.set('state', rec);
  try { await put('state', clone(rec)); return true; } catch { return a; }
}

export async function history() { try { return (await get('history')) || []; } catch { return []; } }
export async function snapshot(state, why) {
  const h = await history();
  if (h[0] && equal(h[0].state, state)) return;
  h.unshift({ at: Date.now(), why, state: clone(state) });
  try { await put('history', h.slice(0, 40)); } catch { /* history is a bonus copy */ }
}

/* ---------- sync ---------- */
const enc = (s) => { const b = new TextEncoder().encode(s); let r = ''; for (let i = 0; i < b.length; i += 8192) r += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(r); };
const dec = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

export class SyncError extends Error {}

async function api(cfg, path, init = {}) {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, { ...init, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + cfg.token, ...(init.headers || {}) } });
  } catch { throw new SyncError('Нет связи с GitHub. Правки сохранены на этом устройстве.'); }
  if (r.status === 401) throw new SyncError('GitHub не принял ключ: он неверный или истёк.');
  return r;
}

export async function connect(token, repo) {
  const cfg = { token: token.trim(), repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '') };
  if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new SyncError('Хранилище нужно в виде логин/название.');
  const r = await api(cfg, '/repos/' + cfg.repo);
  if (!r.ok) throw new SyncError('Хранилище не найдено, или у ключа нет к нему доступа.');
  if ((await r.json()).private !== true) throw new SyncError('Это хранилище публичное. CV туда не отправляю: сделай его приватным.');
  local.set('sync', cfg);
  local.del('base');
  return cfg;
}

const FILE = '/contents/cv.json';

/**
 * Pull, merge, push. `current()` returns the live state, so text typed during the request is kept.
 * `apply(next)` replaces it.
 */
export async function sync(current, apply) {
  const cfg = local.get('sync');
  if (!cfg) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await api(cfg, '/repos/' + cfg.repo + FILE);
    let remote = null, sha;
    if (r.ok) {
      const j = await r.json();
      sha = j.sha;
      let text = j.content ? dec(j.content) : '';
      if (!text) { // files over 1 MB come without content
        const b = await api(cfg, '/repos/' + cfg.repo + '/git/blobs/' + sha);
        if (!b.ok) throw new SyncError('GitHub не отдал файл CV. Правки сохранены здесь.');
        text = dec((await b.json()).content);
      }
      try { remote = JSON.parse(text); } catch { /* reported below */ }
      if (!isState(remote)) throw new SyncError('Файл в хранилище повреждён. Ничего не меняю.');
    } else if (r.status !== 404) throw new SyncError('GitHub ответил ошибкой ' + r.status + '. Правки сохранены здесь.');

    const conflicts = [];
    const mine = clone(current());
    let next = mine;
    if (remote) {
      next = repair(merge(local.get('base') || initialState(), mine, remote, conflicts));
      if (conflicts.length) await snapshot(remote, 'Другое устройство, до слияния');
      if (!equal(next, mine)) { await snapshot(mine, 'Перед синхронизацией'); await apply(next, mine); }
    }
    if (!remote || !equal(next, remote)) {
      const w = await api(cfg, '/repos/' + cfg.repo + FILE, { method: 'PUT', body: JSON.stringify({ message: 'CV ' + new Date().toISOString(), content: enc(JSON.stringify(next)), ...(sha ? { sha } : {}) }) });
      if (w.status === 409 || w.status === 422) { local.set('base', remote || local.get('base')); continue; } // someone else saved first
      if (!w.ok) throw new SyncError(w.status === 403 || w.status === 404 ? 'У ключа нет права записи (Contents: Read and write).' : 'GitHub ответил ошибкой ' + w.status + '.');
    }
    local.set('base', next);
    local.set('synced', Date.now());
    return { conflicts: conflicts.length };
  }
  throw new SyncError('Другое устройство сохраняет одновременно. Попробую позже.');
}
