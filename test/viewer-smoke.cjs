'use strict';
// "Open anything": Office, Markdown and CSV in the file viewer without Python,
// and the Maxwell viewer window for PDFs, local pages (scripts off) and links.
// Electron, an isolated profile and synthetic fixtures only.
const { app, safeStorage, BaseWindow, BrowserWindow, session } = require('electron');
const { join, resolve } = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const zlib = require('node:zlib');
const assert = require('node:assert/strict');
const { setTimeout: wait } = require('node:timers/promises');
const root = resolve(__dirname, '..');
const src = process.argv.includes('--archive') ? join(root, 'dist', 'Maxwell', 'resources/app.asar/src') : join(root, 'src');
const { registerScheme } = require(join(src, 'file-window.cjs'));
registerScheme();
const { Host } = require(join(src, 'host.cjs'));
const { createWindow } = require(join(src, 'window.cjs'));
const { openViewer, PARTITION } = require(join(src, 'web-viewer.cjs'));
const temp = fs.mkdtempSync(join(os.tmpdir(), 'Gambit-viewer-test-'));
app.setPath('userData', temp);
app.commandLine.appendSwitch('force-device-scale-factor', '1');

// A window that has not drawn yet makes Chromium fail the capture (UnknownVizError)
// or return an empty picture; src/preview.cjs retries the same way.
async function grab(contents) {
  for (let i = 0; ; i++) {
    try { const image = await contents.capturePage(); if (!image.isEmpty() || i === 5) return image; } catch (error) { if (i === 5) throw error; }
    await wait(300);
  }
}

function zip(files) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.isBuffer(text) ? text : Buffer.from(text), packed = zlib.deflateRawSync(data), n = Buffer.from(name);
    const head = Buffer.alloc(30), dir = Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(8, 8); head.writeUInt32LE(zlib.crc32(data), 14);
    head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(8, 10); dir.writeUInt32LE(zlib.crc32(data), 16);
    dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(data.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(offset, 42);
    locals.push(head, n, packed); central.push(dir, n); offset += 30 + n.length + packed.length;
  }
  const d = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(central.length / 2, 8); end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(d.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, d, end]);
}
// A one-page PDF with a text line, with a correct cross-reference table.
function pdf(text) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const stream = 'BT /F1 18 Tf 30 100 Td (' + text + ') Tj ET';
  objects[3] = '<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream';
  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => { const at = out.length; out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n'; return at; });
  const xref = out.length;
  out += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return out;
}

// A "scanned" one-page PDF: only a JPEG of the page, no text layer (0.67 OCR).
function scanPdf(jpeg, width, height) {
  const w = width / 2, h = height / 2, content = 'q ' + w + ' 0 0 ' + h + ' 0 0 cm /Im1 Do Q';
  const parts = [Buffer.from('%PDF-1.4\n')], offsets = [];
  const add = (n, head, stream) => {
    offsets[n] = parts.reduce((s, p) => s + p.length, 0);
    parts.push(Buffer.from(n + ' 0 obj\n' + head + (stream ? '\nstream\n' : '\nendobj\n')));
    if (stream) parts.push(stream, Buffer.from('\nendstream\nendobj\n'));
  };
  add(1, '<< /Type /Catalog /Pages 2 0 R >>');
  add(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  add(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + w + ' ' + h + '] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>');
  add(4, '<< /Length ' + content.length + ' >>', Buffer.from(content));
  add(5, '<< /Type /XObject /Subtype /Image /Width ' + width + ' /Height ' + height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>', jpeg);
  const xref = parts.reduce((s, p) => s + p.length, 0);
  parts.push(Buffer.from('xref\n0 6\n0000000000 65535 f \n' + offsets.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'));
  return Buffer.concat(parts);
}
// A picture of printed text, drawn by Chromium.
async function textPicture(lines) {
  const w = new BrowserWindow({ show: false, width: 1000, height: 420, webPreferences: { sandbox: true } });
  await w.loadURL('data:text/html,' + encodeURIComponent('<body style="margin:0;background:#fff;color:#111;font:44px Arial,sans-serif;padding:40px">' + lines.map(l => '<p style="margin:0 0 24px">' + l + '</p>').join('') + '</body>'));
  await wait(400);
  const image = await grab(w.webContents);
  w.destroy();
  return image;
}

async function run() {
  const files = {
    'budget.xlsx': zip({
      'xl/workbook.xml': '<workbook><sheets><sheet name="Totals" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>',
      'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Region</t></is></c><c r="B1" t="inlineStr"><is><t>Sales</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>West</t></is></c><c r="B2"><v>1250</v></c></row></sheetData></worksheet>',
      'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Checked by Lee</t></is></c></row></sheetData></worksheet>'
    }),
    'plan.docx': zip({ 'word/document.xml': '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Launch plan</w:t></w:r></w:p><w:p><w:r><w:t>Ship the viewer.</w:t></w:r></w:p>' +
      '<w:p><w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture 1" descr="Release chart"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="rId9"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p></w:body></w:document>',
      'word/_rels/document.xml.rels': '<Relationships><Relationship Id="rId9" Target="media/chart.png"/></Relationships>',
      // A 4 x 4 green PNG.
      'word/media/chart.png': Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNgYPiPhJA5DAwAAKAdA/3TCs3OAAAAAElFTkSuQmCC', 'base64') }),
    'notes.md': '# Notes\n\nSome **bold** text and a [link](https://example.com).\n\n| A | B |\n|---|---|\n| 1 | 2 |\n',
    'people.csv': 'Name,City\n"Smith, J",Boston\nLee,Austin\n',
    'page.html': '<!doctype html><html><head><title>Static page</title></head><body><h1>Hello</h1><script>document.title="scripts ran"</script></body></html>',
    'atlas.pdf': pdf('Viewer fixture page')
  };
  for (const [name, data] of Object.entries(files)) fs.writeFileSync(join(temp, name), data);
  let paths = [];
  const host = new Host({ dir: temp, vault:await require(join(src,'vault.cjs')).createVault({storage:safeStorage,dir:temp}), readMeters: async () => ({}), dialog: { files: async () => paths }, cli: { fallbackModels: () => [] }, api: {} });
  const win = await createWindow(host, false);
  const web = win.webContents;
  web.on('console-message', d => { if (d?.level === 'error') console.log('Renderer error', String(d.message).slice(0, 160)); });
  const js = expr => web.executeJavaScript(expr);
  const until = async (expr, what = expr) => { for (let i = 0; i < 150; i++) { if (await js('Boolean(' + expr + ')')) return; await wait(80); } throw Error('Timed out: ' + what); };
  const click = sel => js('document.querySelector(' + JSON.stringify(sel) + ').click()');
  const press = op => click('[data-file="' + op + '"]');
  await until('document.querySelector("[data-do=files]")');
  paths = Object.keys(files).map(n => join(temp, n));
  await click('[data-do="files"]');
  await until('document.querySelector(".readerMain")', 'file viewer');

  // Excel: a grid with sheet tabs, built-in reader (no Python needed).
  await until('document.querySelector(".sheetGrid td")', 'Excel grid');
  assert.deepEqual(await js('[...document.querySelectorAll(".sheetGrid tbody tr")].map(r=>[...r.cells].map(c=>c.textContent))'), [['1', 'Region', 'Sales'], ['2', 'West', '1250']]);
  assert.equal(await js('document.querySelector(".sheetGrid td.num")?.textContent'), '1250');
  assert.deepEqual(await js('[...document.querySelectorAll(".sheetTabs button")].map(b=>b.textContent)'), ['Totals', 'Notes']);
  const shot = async name => { await wait(250); fs.mkdirSync(join(root, 'dist', 'preview'), { recursive: true }); fs.writeFileSync(join(root, 'dist', 'preview', name + '.png'), (await grab(web)).toPNG()); };
  await shot('viewer-grid');
  await click('.sheetTabs button:nth-child(2)');
  await until('document.querySelector(".sheetGrid td")?.textContent==="Checked by Lee"', 'second sheet');
  await press('source');
  await until('document.querySelector("pre#readerText")?.textContent.includes("Region\\tSales")', 'plain text view');
  assert.ok(await js('!!document.querySelector("[data-file=attach]")'), 'excerpts still attach from the text');
  console.log('PASS Excel grid with sheet tabs and plain text');

  const choose = async i => { await click('.readerGrid aside [data-index="' + i + '"]'); await wait(120); };
  await choose(1);
  await until('document.querySelector(".readerRich h1")?.textContent==="Launch plan"', 'Word as formatted text');
  console.log('PASS Word as formatted text');
  // 0.42: its picture shows in place and attaches to the next message.
  await until('document.querySelector(".readerRich .docPicture img")?.naturalWidth===4', 'Word picture');
  assert.equal(await js('document.querySelector(".readerRich .docPicture img").alt'), 'Release chart');
  assert.match(await js('document.querySelector(".readerRich .docPicture figcaption").textContent'), /^Picture 1 · Release chart · /);
  assert.ok(await js('document.querySelector(".readerRich .docPicture img").src.startsWith("data:image/png;base64,")'));
  await click('.docPicture [data-file="attachPicture"]');
  await until('document.querySelector(".fileMessage")?.textContent.includes("Picture 1 attached")', 'picture attached');
  assert.deepEqual(host.view().chat.images.map(i => [i.name, i.mime]), [['plan · chart.png', 'image/png']]);
  await shot('viewer-word-picture');
  console.log('PASS Word picture shown in place and attached to the next message');
  await choose(2);
  await until('document.querySelector(".readerRich strong")?.textContent==="bold"', 'Markdown rendered');
  assert.equal(await js('document.querySelectorAll(".readerRich table td").length'), 2);
  assert.equal(await js('document.querySelector(".readerRich script,.readerRich img")'), null);
  await shot('viewer-markdown');
  console.log('PASS Markdown rendered and sanitised');
  await choose(3);
  await until('document.querySelector(".sheetGrid td")', 'CSV grid');
  assert.deepEqual(await js('[...document.querySelectorAll(".sheetGrid tbody tr")].map(r=>[...r.cells].slice(1).map(c=>c.textContent))'), [['Name', 'City'], ['Smith, J', 'Boston'], ['Lee', 'Austin']]);
  console.log('PASS CSV grid');

  // HTML page: opens in the viewer window with scripts off.
  await choose(4);
  const opened = () => BaseWindow.getAllWindows().filter(w => w.id !== win.id && !w.isDestroyed());
  await until('document.querySelector("[data-file=view]")', 'page viewer button');
  await press('view');
  for (let i = 0; i < 100 && !opened().length; i++) await wait(50);
  const page = opened()[0];
  await new Promise(r => page.webContents.isLoading() ? page.webContents.once('did-stop-loading', r) : r());
  assert.equal(page.webContents.getTitle(), 'Static page', 'scripts never ran');
  assert.ok(page.webContents.getURL().startsWith('file:///'));
  assert.equal(page.webContents.session, session.fromPartition(PARTITION));
  assert.equal(page.webContents.session.isPersistent(), false, 'temporary session');
  page.close();
  console.log('PASS local page in the viewer with scripts off');

  // PDF: the viewer button works with or without the optional page tools.
  await choose(5);
  await until('document.querySelector("[data-file=view]")', 'PDF viewer button');
  // 0.41: its text comes from the built-in PDF.js reader and can be attached.
  await until('document.querySelector("#readerBody")?.textContent.includes("Viewer fixture page")&&document.querySelector("[data-file=attach]")', 'PDF text');
  assert.match(await js('document.querySelector(".readerInfo").textContent'), /Text layer from 1 PDF page/);
  console.log('PASS PDF text without the Python tools, ready to attach');
  await press('view');
  for (let i = 0; i < 100 && !opened().length; i++) await wait(50);
  const reader = opened()[0];
  let failed = false;
  reader.webContents.once('did-fail-load', () => { failed = true; });
  await new Promise(r => reader.webContents.isLoading() ? reader.webContents.once('did-stop-loading', r) : r());
  await wait(1200);
  assert.equal(failed, false);
  assert.ok(reader.webContents.getURL().endsWith('/atlas.pdf'));
  fs.mkdirSync(join(root, 'dist', 'preview'), { recursive: true });
  fs.writeFileSync(join(root, 'dist', 'preview', 'viewer-pdf.png'), (await grab(reader.webContents)).toPNG());
  reader.close();
  console.log('PASS PDF in the viewer window');
  await click('[data-file="close"]');

  // 0.67.0: offline OCR for a scanned PDF and a picture, without network.
  const scanImage = await textPicture(['Invoice 4821', 'Paid in full']);
  const { width: sw, height: sh } = scanImage.getSize();
  fs.writeFileSync(join(temp, 'scan.pdf'), scanPdf(scanImage.toJPEG(90), sw, sh));
  fs.writeFileSync(join(temp, 'label.png'), (await textPicture(['Shipping label', 'Order 7730'])).toPNG());
  const ocrRequests = [];
  session.fromPartition('maxwell-ocr').webRequest.onCompleted(details => ocrRequests.push(details.url));
  paths = [join(temp, 'scan.pdf'), join(temp, 'label.png')];
  await click('[data-do="files"]');
  await until('document.querySelector(".readerMain")', 'second file batch');
  // Without the optional page tools the scan shows an empty state, with them a page picture; OCR is offered either way.
  await until('document.querySelector("[data-file=ocr]")', 'OCR offered for a scanned PDF');
  assert.match(await js('document.querySelector(".readerInfo").textContent'), /scanned pages need OCR|no selectable text/);
  await click('[data-file="ocr"]');
  await until('document.querySelector("#readerText")?.textContent.includes("4821")', 'scanned PDF text');
  assert.match(await js('document.querySelector("#readerText").textContent'), /Invoice 4821[\s\S]*Paid in full/);
  assert.match(await js('document.querySelector(".readerInfo").textContent'), /Text read with OCR from 1 of 1 page/);
  assert.match(await js('document.querySelector(".fileMessage").textContent'), /Check it before attaching/);
  assert.ok(await js('!!document.querySelector("[data-file=attach]")'), 'OCR text attaches like any excerpt');
  assert.equal(await js('!!document.querySelector("[data-file=ocr]")'), false, 'read once');
  await shot('viewer-ocr');
  await choose(1);
  await until('document.querySelector(".readerActions [data-file=ocr]")', 'OCR offered for a picture');
  await click('.readerActions [data-file="ocr"]');
  await until('document.querySelector("#readerText")?.textContent.includes("7730")', 'picture text');
  assert.match(await js('document.querySelector("#readerText").textContent'), /Shipping label/);
  assert.ok(ocrRequests.length > 3 && ocrRequests.every(u => u.startsWith('maxwell-ocr://app/')), 'OCR loaded only its own files: ' + ocrRequests.join(' '));
  await click('[data-file="close"]');
  console.log('PASS OCR reads a scanned PDF and a picture on this PC, ready to attach, with no network');

  // A web link: other schemes are refused, pop-ups stay in the viewer, permissions are denied.
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html');
    res.end(req.url === '/two' ? '<title>Two</title>Second page' : '<title>One</title><a href="/two">two</a>');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const link = openViewer({ url: base + '/', parent: win });
  const view = link.webContents;
  const settled = () => new Promise(r => setTimeout(r, 400));
  await new Promise(r => view.once('did-finish-load', r));
  assert.match(link.getTitle(), /^One · 127\.0\.0\.1:\d+ · Maxwell viewer$/);
  await view.executeJavaScript('location.href="file:///C:/Windows/win.ini"').catch(() => {});
  await settled();
  assert.equal(view.getURL(), base + '/', 'local files stay out of reach');
  await view.executeJavaScript('window.open("' + base + '/two")');
  await new Promise(r => view.once('did-finish-load', r));
  assert.equal(view.getURL(), base + '/two');
  assert.equal(opened().length, 1, 'a pop-up loads in the same viewer');
  assert.equal(await view.executeJavaScript('navigator.permissions.query({name:"geolocation"}).then(s=>s.state)'), 'denied');
  assert.equal(await view.executeJavaScript('Notification.permission'), 'denied');
  assert.equal(await view.executeJavaScript('typeof require + typeof process'), 'undefinedundefined');
  assert.throws(() => openViewer({ url: 'file:///C:/Windows/win.ini' }), /web links and the files you choose/);
  assert.throws(() => openViewer({ url: 'javascript:alert(1)' }), /web links/);
  console.log('PASS web links: other schemes refused, pop-ups contained, permissions denied, no Node');

  // 0.64.0: Maxwell's browser bar above the page.
  const bar = link.maxwellViews.bar();
  const barJs = expr => bar.executeJavaScript(expr);
  const barUntil = async (check, what) => { for (let i = 0; i < 150; i++) { if (typeof check === 'function' ? await check() : await barJs('Boolean(' + check + ')')) return; await wait(80); } throw Error('Timed out: ' + what + ' · ' + view.getURL()); };
  const go = text => barJs('(()=>{const i=document.getElementById("address");i.focus();i.value=' + JSON.stringify(text) + ';document.getElementById("bar").requestSubmit();})()');
  await barUntil('document.getElementById("address").value===' + JSON.stringify(base + '/two'), 'bar shows the address');
  assert.equal(await barJs('document.getElementById("lock").textContent'), 'Local');
  assert.equal(await barJs('document.getElementById("console").hidden'), true, 'the console belongs to previews');
  await barUntil('!document.getElementById("back").disabled', 'back enabled');
  await barJs('document.getElementById("back").click()');
  await barUntil(() => view.getURL() === base + '/', 'back');
  await barUntil('!document.getElementById("forward").disabled', 'forward enabled');
  await barJs('document.getElementById("forward").click()');
  await barUntil(() => view.getURL() === base + '/two', 'forward');
  // A host name without a scheme; loopback stays http.
  await go(base.slice(7) + '/');
  await barUntil(() => view.getURL() === base + '/', 'host name in the address field');
  // Words search the web (the request is stopped here, nothing leaves the PC).
  let searched = '';
  session.fromPartition(PARTITION).webRequest.onBeforeRequest({ urls: ['https://duckduckgo.com/*'] }, (details, done) => { searched = details.url; done({ cancel: true }); });
  await go('maxwell smoke words');
  await barUntil(() => searched === 'https://duckduckgo.com/?q=maxwell%20smoke%20words', 'search');
  session.fromPartition(PARTITION).webRequest.onBeforeRequest(null);
  await view.loadURL(base + '/');
  await go('javascript:alert(1)');
  await barUntil('document.getElementById("lock").textContent==="Type a web address or search words"', 'other schemes refused');
  assert.equal(view.getURL(), base + '/');
  // The bar has only its two calls; the page has no preload at all.
  assert.equal(await barJs('typeof require + typeof process + typeof window.webBar.call'), 'undefinedundefinedfunction');
  assert.equal(await view.executeJavaScript('typeof window.webBar'), 'undefined');
  // Developer tools open for the page, without Node.
  await barJs('document.getElementById("devtools").click()');
  await barUntil(() => view.isDevToolsOpened() && view.devToolsWebContents, 'developer tools');
  await new Promise(r => view.devToolsWebContents.isLoading() ? view.devToolsWebContents.once('did-stop-loading', r) : r());
  assert.equal(await view.devToolsWebContents.executeJavaScript('typeof require + typeof process'), 'undefinedundefined');
  view.closeDevTools();
  link.close();
  console.log('PASS browser bar: address, host names, search, back and forward, refused schemes, developer tools without Node');

  // Ctrl+K Open web browser: an empty window with the address field ready.
  await web.sendInputEvent({ type: 'keyDown', keyCode: 'K', modifiers: ['control'] });
  await until('document.querySelector("#palette")', 'palette');
  await js('(()=>{const i=document.querySelector("#palette");i.value="web browser";i.dispatchEvent(new Event("input"));})()');
  await until('[...document.querySelectorAll(".palRow")].some(r=>r.textContent.includes("Open web browser"))', 'Open web browser row');
  await js('[...document.querySelectorAll(".palRow")].find(r=>r.textContent.includes("Open web browser")).click()');
  for (let i = 0; i < 100 && !opened().length; i++) await wait(50);
  const browser = opened()[0];
  assert.ok(browser, 'browser window');
  assert.equal(browser.getTitle(), 'Maxwell browser');
  assert.equal(browser.webContents.session, session.fromPartition(PARTITION), 'the viewer\'s temporary session');
  const empty = browser.maxwellViews.bar();
  for (let i = 0; i < 100 && !(await empty.executeJavaScript('document.activeElement?.id==="address"').catch(() => false)); i++) await wait(50);
  assert.equal(await empty.executeJavaScript('document.activeElement.id'), 'address');
  await empty.executeJavaScript('(()=>{const i=document.getElementById("address");i.value=' + JSON.stringify(base + '/two') + ';document.getElementById("bar").requestSubmit();})()');
  for (let i = 0; i < 100 && browser.webContents.getURL() !== base + '/two'; i++) await wait(50);
  assert.equal(browser.webContents.getURL(), base + '/two');
  await wait(300);
  fs.writeFileSync(join(root, 'dist', 'preview', 'browser.png'), (await grab(browser.webContents)).toPNG());
  browser.close();
  server.close();
  console.log('PASS Ctrl+K Open web browser starts empty with the address field focused');
  win.close();
}
app.whenReady().then(run).then(() => app.exit(0)).catch(e => { console.error(e); app.exit(1); });
