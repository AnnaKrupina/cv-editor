// node build.mjs [cv.json]  ->  docs/ (site for GitHub Pages) and cv-editor.html (one offline file for a computer)
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const r = await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, write: false, format: 'iife', target: ['safari16', 'chrome110'], loader: { '.ttf': 'base64' }, legalComments: 'none', charset: 'ascii', define: { 'import.meta.url': '"about:blank"' }, external: ['canvas', 'fs', 'url', 'module'], logLevel: 'warning' });
const js = r.outputFiles[0].text, css = readFileSync('src/style.css', 'utf8');
const html = readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css);
// The key in a scanned code leaves the address before anything else is loaded.
const FIRST = `{const k=/^#key=./.test(location.hash);if(k)window.cvKey=location.hash.slice(5);if(k||/^\\?new=/.test(location.search))history.replaceState(null,'',location.pathname+(k?'':location.hash))}`;
const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update(FIRST).digest('base64')}'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' https://api.github.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'">
<script>${FIRST}</script>
<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="CV"><meta name="theme-color" content="#0b3d91">`;
const BUILD = createHash('sha256').update(js + html + head).digest('hex').slice(0, 12);
const site = html.replace('<!--SEED-->\n', '').replace('<!--HOSTED-->', () => head).replace('<!--SCRIPT-->', `<script src="app.js?v=${BUILD}"></script>`); // a cached older script must never meet a newer page
mkdirSync('docs', { recursive: true });
cpSync('public', 'docs', { recursive: true });
writeFileSync('docs/app.js', js); writeFileSync('docs/index.html', site); writeFileSync('docs/.nojekyll', '');
writeFileSync('docs/sw.js', readFileSync('src/sw.js', 'utf8').replace('__BUILD__', BUILD));
// Only the computer file may carry a CV, and that file is never committed.
const cv = process.argv[2] && existsSync(process.argv[2]) ? `<script type="application/json" id="seed">${JSON.stringify(JSON.parse(readFileSync(process.argv[2], 'utf8'))).replace(/</g, '\\u003c')}</script>\n` : '';
writeFileSync('cv-editor.html', html.replace('<!--HOSTED-->', '').replace('<!--SEED-->\n', () => cv).replace('<!--SCRIPT-->', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`));
console.log('app.js', (js.length / 1e6).toFixed(2), 'MB');
