'use strict';
// PDF text without the optional Python tools (0.41). The vendored PDF.js runs
// in a separate Node process (Gambit.exe with ELECTRON_RUN_AS_NODE), so a
// large or hostile PDF cannot stall Nyquest Maxwell: it has a memory cap, a time limit
// and no network, never evaluates font code, and returns only text as JSON.
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');

// Preview limits, a little above the optional Python reader's 80 pages and 120,000 characters.
const MAX_BYTES = 256 * 1024 * 1024, MAX_PAGES = 500, MAX_CHARS = 200_000, TIME_MS = 60_000;
const VENDOR = path.join(__dirname, '..', 'vendor', 'pdfjs');

// Lines from one page's text items. PDF.js marks line ends; long gaps become spaces.
function pageText(items) {
  let out = '', lastY = null;
  for (const item of items) {
    if (typeof item?.str !== 'string') continue;
    const y = Array.isArray(item.transform) ? item.transform[5] : null;
    if (out && lastY !== null && y !== null && Math.abs(y - lastY) > 2 && !out.endsWith('\n')) out += '\n';
    out += item.str;
    if (item.hasEOL) out += '\n';
    if (y !== null) lastY = y;
  }
  return out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

// In the child process: read the file, print one JSON line, exit.
async function child(file) {
  const data = new Uint8Array(fs.readFileSync(file));
  const pdfjs = await import(pathToFileURL(path.join(VENDOR, 'pdf.min.mjs')).href);
  pdfjs.GlobalWorkerOptions.workerSrc = pathToFileURL(path.join(VENDOR, 'pdf.worker.min.mjs')).href;
  const task = pdfjs.getDocument({ data, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, useWorkerFetch: false,
    cMapUrl: pathToFileURL(path.join(VENDOR, 'cmaps')).href + '/', cMapPacked: true, stopAtErrors: false, verbosity: 0,
    enableXfa: false, isOffscreenCanvasSupported: false, disableAutoFetch: true, disableStream: true });
  let doc;
  try { doc = await task.promise; }
  catch (e) {
    const reason = e?.name === 'PasswordException' ? 'PASSWORD' : 'UNREADABLE';
    process.stdout.write(JSON.stringify({ error: reason }) + '\n');
    return;
  }
  const pages = doc.numPages, parts = [];
  let chars = 0, read = 0;
  for (let n = 1; n <= Math.min(pages, MAX_PAGES) && chars < MAX_CHARS; n++) {
    let text = '';
    try { const page = await doc.getPage(n); text = pageText((await page.getTextContent({ disableNormalization: false })).items); page.cleanup(); }
    catch { text = ''; }
    parts.push(text);
    chars += text.length;
    read = n;
  }
  await task.destroy();
  let text = parts.map((t, i) => (parts.length > 1 ? '[Page ' + (i + 1) + ']\n' : '') + (t || (parts.length > 1 ? '[No text layer on this page]' : ''))).join('\n\n');
  const truncated = read < pages || text.length > MAX_CHARS;
  if (text.length > MAX_CHARS) text = text.slice(0, MAX_CHARS);
  process.stdout.write(JSON.stringify({ pages, read, text, empty: !parts.some(t => t.trim()), truncated }) + '\n');
}

const MESSAGES = {
  PASSWORD: 'This PDF is password-protected. Open it in the PDF viewer to read it.',
  UNREADABLE: 'This PDF could not be read. Open it in the PDF viewer instead.',
  TIMEOUT: 'This PDF took too long to read. Open it in the PDF viewer instead.',
  FAILED: 'Nyquest Maxwell could not read the text of this PDF.'
};

// In Nyquest Maxwell: extract text from a local PDF. Resolves {pages, read, text, empty, truncated}.
function extract(file, { signal, timeout = TIME_MS, exe = process.execPath, run = spawn } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof file !== 'string' || !path.isAbsolute(file)) return reject(Error(MESSAGES.FAILED));
    let stat;
    try { stat = fs.statSync(file); } catch { return reject(Error(MESSAGES.FAILED)); }
    if (!stat.isFile() || stat.size > MAX_BYTES) return reject(Error('PDFs over 256 MB are not read for text. Open it in the PDF viewer instead.'));
    const env = { ELECTRON_RUN_AS_NODE: '1', GAMBIT_PDF_FILE: file, SystemRoot: process.env.SystemRoot || 'C:\\Windows' };
    const proc = run(exe, ['--max-old-space-size=768', __filename], { env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '', done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      try { proc.kill(); } catch {}
      error ? reject(error) : resolve(value);
    };
    const abort = () => finish(Object.assign(Error('Stopped.'), { name: 'AbortError' }));
    const timer = setTimeout(() => finish(Error(MESSAGES.TIMEOUT)), timeout);
    signal?.addEventListener('abort', abort, { once: true });
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', chunk => { out += chunk; if (out.length > MAX_CHARS * 3) finish(Error(MESSAGES.FAILED)); });
    proc.on('error', () => finish(Error(MESSAGES.FAILED)));
    proc.on('close', () => {
      let result;
      try { result = JSON.parse(out.trim().split('\n').at(-1)); } catch { return finish(Error(MESSAGES.FAILED)); }
      if (result.error) return finish(Error(MESSAGES[result.error] || MESSAGES.FAILED));
      if (typeof result.text !== 'string' || !Number.isInteger(result.pages)) return finish(Error(MESSAGES.FAILED));
      finish(null, { pages: result.pages, read: result.read, text: result.text, empty: !!result.empty, truncated: !!result.truncated });
    });
  });
}

if (require.main === module && process.env.GAMBIT_PDF_FILE) {
  child(process.env.GAMBIT_PDF_FILE).catch(() => process.stdout.write(JSON.stringify({ error: 'UNREADABLE' }) + '\n'));
}

module.exports = { extract, pageText, MESSAGES, MAX_PAGES };
