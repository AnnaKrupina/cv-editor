# CV editor

A web app with no server: works offline, keeps data on the device and builds the PDF there.

- `npm install && npm run build` makes `docs/` (the GitHub Pages site) and `cv-editor.html` (one file for a computer).
- This repository holds code only and is public. Never put CV files here.
- Sync writes `cv.json` to a separate private repository. It needs a fine-grained token with Contents: Read and write on that repository only.

Libraries: pdfmake (MIT), pdf.js (Apache-2.0), Source Sans 3 font (OFL 1.1).
