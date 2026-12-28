# CV editor

A web app with no server: works offline, keeps data on the device and builds the PDF there.

- `npm install && npm run build` makes `docs/` (the GitHub Pages site) and `cv-editor.html` (one file for a computer). `node build.mjs cv.json` puts a CV into the computer file; that file is ignored by git.
- `src/sheet.js` lays the page out: a one-page CV tightens spacing, then type a little, and marks what still does not fit. `src/pdf.js` draws the PDF from the measured page, so both are the same.
- This repository holds code only and is public. Never put CV files here.
- Sync writes `cv.json` to a separate private repository. It needs a fine-grained token with Contents: Read and write on that repository only.

Libraries: pdf-lib, @pdf-lib/fontkit and qrcode-generator (MIT), jsQR (Apache-2.0), Figtree and Source Sans 3 fonts (OFL 1.1).
