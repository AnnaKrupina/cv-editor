// Saving on the device (two copies), history of snapshots, and sync with a private GitHub repo.
import { clone, equal, hasEntries, initialState, isState, merge, repair } from './model.js';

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
  set(k, v) { if (TWICE.includes(k)) put('ls:' + k, v).catch(() => {}); try { localStorage.setItem(LS + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { if (TWICE.includes(k)) idb('readwrite', (s) => s.delete('ls:' + k)).catch(() => {}); try { localStorage.removeItem(LS + k); } catch { /* storage unavailable */ } },
};
// Where this CV came from and what it is connected to is kept twice, like the CV: Safari writes localStorage late, and a page
// closed at once would lose it. Without it, edits made here could not be told from old text when the repository comes in.
const TWICE = ['sync', 'base', 'origin', 'linked', 'nofel', 'alone'];
export const STATE_KEY = LS + 'state';

export async function load() {
  const a = local.get('state');
  let b = null;
  try { b = await get('state'); } catch { /* only one copy available */ }
  const ok = [a, b].filter((x) => x && isState(x.state)).sort((x, y) => y.at - x.at);
  // The notes that belong to the copy taken; one that is missing comes from the other place.
  for (const k of TWICE) {
    try {
      const there = await get('ls:' + k), here = local.get(k);
      if (there !== undefined && (here === null || (ok[0] === b && ok[0] !== a && !equal(there, here)))) localStorage.setItem(LS + k, JSON.stringify(there));
      else if (there === undefined && here !== null) await put('ls:' + k, here);
    } catch { /* only one copy available */ }
  }
  return ok[0] ? ok[0].state : null;
}

/** Writes both copies. Returns false only if neither could be written. `origin`: the CV this one starts from, written in the same step. */
export async function save(state, origin) {
  const rec = { at: Date.now(), state };
  const a = local.set('state', rec);
  if (origin) { try { localStorage.setItem(LS + 'origin', JSON.stringify(origin)); } catch { /* the other copy has it */ } }
  try { await idb('readwrite', (s) => { if (origin) s.put(clone(origin), 'ls:origin'); return s.put(clone(rec), 'state'); }); return true; } catch { return a; }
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
/** GitHub does not accept the key any more; trying again does not help. */
export class KeyError extends SyncError {}

async function api(cfg, path, init = {}) {
  let r;
  try {
    r = await fetch('https://api.github.com' + path, { ...init, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + cfg.token, ...(init.headers || {}) } });
  } catch { throw new SyncError('No connection to GitHub. Your edits are saved on this device.'); }
  if (r.status === 401) throw new KeyError('GitHub rejected the key: it is wrong or has expired.');
  return r;
}

export async function connect(token, repo) {
  const cfg = { token: token.trim(), repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '') };
  if (!cfg.token) throw new SyncError('Paste the access key first.');
  if (!cfg.repo) {
    // A key made for one private repository names it by itself.
    const l = await api(cfg, '/user/repos?visibility=private&per_page=3'), found = l.ok ? await l.json() : [];
    if (!Array.isArray(found) || found.length !== 1) throw new SyncError('Enter the repository as login/name.');
    cfg.repo = found[0].full_name;
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new SyncError('Enter the repository as login/name.');
  const r = await api(cfg, '/repos/' + cfg.repo);
  if (!r.ok) throw new SyncError('Repository not found, or the key has no access to it.');
  if ((await r.json()).private !== true) throw new SyncError('This repository is public, so your CV was not sent. Make it private first.');
  if (local.get('sync')?.repo !== cfg.repo) local.del('base');
  local.set('sync', cfg);
  try { await put('ls:sync', cfg); } catch { /* kept once */ }
  return cfg;
}
export async function disconnect() {
  local.del('sync'); local.del('base');
  try { await idb('readwrite', (s) => s.delete('ls:sync')); } catch { /* it was kept once */ }
}

const FILE = '/contents/cv.json';
let etag = null; // of the last file seen, so an unchanged file costs an empty reply
let etagBase = null; // the base that file was merged into
const replaced = new Map(); // file versions this device has overwritten -> when
let lastSnap = 0;

/**
 * Pull, merge, push. `current()` returns the live state, so text typed during the request is kept.
 * `apply(next)` replaces it.
 */
export async function sync(current, apply) {
  const cfg = local.get('sync');
  if (!cfg) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const base = local.get('base');
    const clean = base && equal(base, current());
    const r = await api(cfg, '/repos/' + cfg.repo + FILE, clean && etag && etagBase === cfg.repo ? { headers: { 'If-None-Match': etag } } : {});
    if (r.status === 304) { local.set('synced', Date.now()); return { conflicts: 0 }; }
    let remote = null, sha;
    if (r.ok) {
      const j = await r.json();
      sha = j.sha;
      // Right after a save GitHub can briefly serve the version before it. Taking that would undo the edit.
      if (Date.now() - (replaced.get(sha) || 0) < 30e3) return { conflicts: 0, stale: true };
      etag = r.headers.get('etag'); etagBase = cfg.repo;
      let text = j.content ? dec(j.content) : '';
      if (!text) { // files over 1 MB come without content
        const b = await api(cfg, '/repos/' + cfg.repo + '/git/blobs/' + sha);
        if (!b.ok) throw new SyncError('GitHub did not return the CV file. Your edits are saved here.');
        text = dec((await b.json()).content);
      }
      try { remote = JSON.parse(text); } catch { /* reported below */ }
      if (!isState(remote)) throw new SyncError('The CV file in the repository is damaged. Nothing was changed.');
    } else if (r.status !== 404) throw new SyncError('GitHub returned error ' + r.status + '. Your edits are saved here.');

    const conflicts = [];
    let pushed = false;
    const mine = clone(current());
    let next = mine;
    if (remote) {
      const since = local.get('base') || local.get('origin') || local.get('linked'), none = !hasEntries(mine) && hasEntries(remote);
      if (since && !none) next = repair(merge(since, mine, remote, conflicts));
      // First time here, and nothing says where this device's text comes from: the CV in the repository leads.
      // A device with only a name or a phone number takes it whole; entries typed here are added to it.
      else if (none) next = repair({ ...clone(remote), photo: remote.photo || mine.photo });
      else next = repair(merge(initialState(), remote, mine, conflicts));
      if ((!since || none) && !equal(next, mine)) await snapshot(mine, 'Before connecting');
      if (conflicts.length) await snapshot(remote, 'Other device, before merging');
      if (!equal(next, mine)) { if (Date.now() - lastSnap > 10 * 60e3) { lastSnap = Date.now(); await snapshot(mine, 'Before sync'); } await apply(next, mine); }
    }
    if (!remote || !equal(next, remote)) {
      const w = await api(cfg, '/repos/' + cfg.repo + FILE, { method: 'PUT', body: JSON.stringify({ message: 'CV ' + new Date().toISOString(), content: enc(JSON.stringify(next)), ...(sha ? { sha } : {}) }) });
      if (w.status === 409 || w.status === 422) { local.set('base', remote || local.get('base')); continue; } // someone else saved first
      if (!w.ok) throw new (w.status === 403 || w.status === 404 ? KeyError : SyncError)(w.status === 403 || w.status === 404 ? 'The key cannot write (it needs Contents: Read and write).' : 'GitHub returned error ' + w.status + '.');
      const saved = (await w.json()).content?.sha;
      if (sha && sha !== saved) replaced.set(sha, Date.now());
      if (saved) replaced.delete(saved);
      etag = null; pushed = true;
    }
    local.set('base', next);
    local.set('synced', Date.now());
    return { conflicts: conflicts.length, pushed };
  }
  throw new SyncError('Another device is saving at the same time. Will try again.');
}
