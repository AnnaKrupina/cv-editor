// The two colours a person may choose, and everything that follows from them so that the CV stays readable.

export const COLOURS = {
  side: ['#1c2230', '#1d3b34', '#54202f', '#3b2c52', '#e9e3d9', '#dbe5ef'],
  accent: ['#ffb703', '#ff7a59', '#e5484d', '#3fb8a5', '#6aa3ff', '#b79af0'],
};
export const COLOUR_NAMES = { side: ['Ink', 'Forest', 'Wine', 'Plum', 'Sand', 'Pale blue'], accent: ['Amber', 'Coral', 'Red', 'Teal', 'Blue', 'Lilac'] };
export const isColour = (x) => /^#[0-9a-f]{6}$/i.test(x || '');

const INK = '#161a23';
const parts = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const light = (c) => { const [r, g, b] = parts(c).map((v) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** Contrast of two colours, 1 to 21, as WCAG counts it. */
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
const mix = (a, b, t) => { const p = parts(a), q = parts(b); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
/** `c`, moved towards `to` only as far as it must to stand out from `on`. */
const lift = (c, on, to, least) => { for (let t = 0; t < 1; t += 0.05) { const m = mix(c, to, t); if (contrast(m, on) >= least) return m; } return to; };

/** Every thing on the sheet that may have its own colour: its key in the saved colours, its name, its style sheet variable. */
export const PARTS = {
  left: [['sHead', 'Headings', '--onacc'], ['sTitle', 'Titles', '--ct2'], ['sOrg', 'Places', '--org2'], ['sWhen', 'Dates', '--onmut'], ['sText', 'Text', '--tx2'], ['sLink', 'Links', '--onlnk'], ['sContact', 'Contacts', '--cc2'], ['sSign', 'Contact signs', '--ci2']],
  right: [['page', 'Background', '--page'], ['name', 'Name', '--cn'], ['role', 'Role', '--cr'], ['head', 'Headings', '--acc'], ['title', 'Titles', '--ct'], ['org', 'Places', '--org'], ['when', 'Dates', '--cw'], ['text', 'Text', '--tx'], ['link', 'Links', '--lnk'], ['consent', 'Consent', '--cc']],
};
/** What the accent colours. A new accent replaces their own colours. */
export const OF_ACCENT = ['sHead', 'head', 'org'];

/** Style sheet variables for the colours chosen in `chosen` ({ side, accent }, both optional). */
export function palette(chosen, own = true) {
  const side = isColour(chosen?.side) ? chosen.side : COLOURS.side[0], accent = isColour(chosen?.accent) ? chosen.accent : COLOURS.accent[0];
  let text = contrast('#ffffff', side) >= contrast(INK, side) ? '#ffffff' : INK;
  if (contrast(text, side) < 4.5) text = '#000000';
  const plain = accent === COLOURS.accent[0], strong = lift(accent, '#ffffff', '#000000', 4.8); // until another accent is chosen, headings stay black and white
  const all = { '--dark': side, '--on': text, '--onmut': lift(mix(text, side, 0.14), side, text, 4.5), '--accent': lift(accent, '#ffffff', INK, 1.7), '--acc': plain ? INK : strong, '--org': plain ? '#44557a' : strong, '--onlnk': text === '#ffffff' ? lift('#9cc2ff', side, text, 4.8) : lift('#0b57d0', side, text, 4.8), '--onacc': plain ? text : lift(accent, side, text, 4.8),
    '--ct2': text, '--org2': text, '--tx2': text, '--cc2': text, '--ci2': text, '--page': '#ffffff', '--cn': INK, '--cr': INK, '--ct': INK, '--cw': '#6b7080', '--tx': '#2a2d35', '--lnk': '#0b57d0', '--cc': '#666a75' };
  if (!own) return all;
  for (const [key, , name] of [...PARTS.left, ...PARTS.right]) if (isColour(chosen?.[key])) all[name] = chosen[key]; // a colour of its own is used as it is
  return all;
}
