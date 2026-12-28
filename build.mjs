// node build.mjs  ->  docs/ (site for GitHub Pages) and cv-editor.html (one offline file for a computer)
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const r = await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, write: false, format: 'iife', target: ['safari16', 'chrome110'], loader: { '.ttf': 'base64' }, legalComments: 'none', charset: 'ascii', define: { 'import.meta.url': '"about:blank"' }, external: ['canvas', 'fs', 'url', 'module'], logLevel: 'warning' });
const js = r.outputFiles[0].text, font = (f) => 'data:font/woff2;base64,' + readFileSync(`src/fonts/${f}.woff2`).toString('base64'),
  css = readFileSync('src/style.css', 'utf8').replace('FONT_R', font('Regular')).replace('FONT_B', font('Bold')).replace('FONT_I', font('It'));
const html = readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css);
const head = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' https://api.github.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'">
<link rel="manifest" href="manifest.webmanifest"><link rel="apple-touch-icon" href="icon-180.png"><link rel="icon" href="icon-192.png">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="CV"><meta name="theme-color" content="#0b3d91">`;
const site = html.replace('<!--HOSTED-->', () => head).replace('<!--SCRIPT-->', '<script src="app.js"></script>');
mkdirSync('docs', { recursive: true });
cpSync('public', 'docs', { recursive: true });
writeFileSync('docs/app.js', js); writeFileSync('docs/index.html', site); writeFileSync('docs/.nojekyll', '');
writeFileSync('docs/sw.js', readFileSync('src/sw.js', 'utf8').replace('__HASH__', createHash('sha256').update(js + site).digest('hex').slice(0, 12)));
writeFileSync('cv-editor.html', html.replace('<!--HOSTED-->', '').replace('<!--SCRIPT-->', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`));
console.log('app.js', (js.length / 1e6).toFixed(2), 'MB');
