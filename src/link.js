// A CV inside a link to the editor: everything after "#" stays in the browser and is never sent to the server.
import pako from 'pako';

const MARK = '#cv=';
export const hasCv = (hash) => hash.startsWith(MARK);

export function toHash(state) {
  const b = pako.deflateRaw(new TextEncoder().encode(JSON.stringify(state)), { level: 9 });
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return MARK + btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** Throws when the link was cut short or changed on the way. */
export function fromHash(hash) {
  const s = atob(hash.slice(MARK.length).replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(pako.inflateRaw(Uint8Array.from(s, (c) => c.charCodeAt(0)))));
}
