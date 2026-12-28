// Handing the connection to a second device: the first shows it as a QR code, the second takes a photo of it.
import qrcode from 'qrcode-generator';
import jsQR from 'jsqr';

/** Black squares on white, as an SVG path that stays sharp at any size. */
export function qr(text) {
  const q = qrcode(0, 'M');
  q.addData(text); q.make();
  const n = q.getModuleCount(), edge = 4, ns = 'http://www.w3.org/2000/svg';
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + edge} ${y + edge}h1v1h-1z`;
  const svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', `0 0 ${n + 2 * edge} ${n + 2 * edge}`); svg.setAttribute('class', 'qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code');
  path.setAttribute('d', d); svg.append(path);
  return svg;
}

const SIGN = 'cv-editor-key';
export const pairText = (cfg) => [SIGN, cfg.repo, cfg.token].join(' ');

/** Read a photo of the code. Returns { repo, token }, or null when there is no such code in it. */
export async function readPair(file) {
  const u = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = u; await img.decode();
    // A photo of a screen has moiré and noise at full size, so several sizes are tried.
    for (const side of [1000, 700, 1500, 450, 2200]) {
      const k = Math.min(1, side / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, c.width, c.height);
      const hit = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
      const [sign, repo, token] = (hit?.data || '').split(' ');
      if (sign === SIGN && token) return { repo, token };
      if (k === 1) break;
    }
    return null;
  } finally { URL.revokeObjectURL(u); }
}
