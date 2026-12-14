'use strict';

// From the project root: .\node_modules\.bin\electron.cmd relay/branding/theme-icons.cjs
// Repaint the original vector in memory. Coordinates, gradients and opacity
// stay identical at each size, including the narrow facets of the knight.
const { app, BrowserWindow, nativeImage } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const source = fs.readFileSync(path.join(__dirname, 'rook-series/icons/11-gambit.svg'), 'utf8');
const icons = path.join(__dirname, 'theme-icons');
const marks = path.join(__dirname, '../src/marks');
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256, 512];
const palettes = {
  // Layer order: tile, face and base, mane, drop shadow, mane cut,
  // shoulder highlight, muzzle, eye, neck cut and nostril.
  light: ['Ivory',     'E03A46 720D2C', 'FFFAEA FFF1D0 FFBD99', 'FFF8DF FF947C', '870D2F CB4D4D FFFCDE FBAC87 8B1532 AF3241 B4263B'],
  dark:  ['Obsidian',  '48454E 121217', 'FFF9F4 FFDAD2 FF9B92', 'FFE9DF F96B70', '0A070C 773C4C FFEDE6 F27D78 A22E47 853346 9E344B'],
  sage:  ['Garden',    '21866C 053E37', 'FDFFF2 E7FAE9 9DDAC7', 'F5FFE9 76CFAE', '043528 267969 FBFFEC 7AC9AE 094D40 146451 135E4F'],
  sand:  ['Parchment', 'C57533 663114', 'FFFDF3 FBECCF E6BB88', 'FFF6DA D89A52', '5E2C12 AA5C26 FFF9EA D49658 652D11 894320 8E491B'],
  ink:   ['Midnight',  '387CDD 112F6A', 'F9FDFF E4F3FF A3D3FF', 'F1FCFF 73B2EF', '0C275D 3268B3 F5FCFF 80B7E6 102E6C 24549A 1E4D94'],
  plum:  ['Amethyst',  '985CD4 432077', 'FFFEFF EFEAFF C7C4EB', 'FCF7FF B19CE5', '35145D 7947A9 FAF8FF B5A2DE 482077 673395 673492']
};
const colors = row => row.slice(1).join(' ').split(' ');
const original = colors(palettes.light);
assert.deepEqual([...source.matchAll(/#([A-F0-9]{6})/g)].map(m => m[1]), original);
function vectorURL(row) {
  const stops = colors(row);
  assert.equal(stops.length, original.length);
  assert(stops.every(c => /^[A-F0-9]{6}$/.test(c)));
  const svg = source.replace(/#([A-F0-9]{6})/g, (_, hex) => '#' + stops[original.indexOf(hex)]);
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

function windowsIcon(frames) {
  const table = Buffer.alloc(6 + 16 * frames.length);
  table.writeUInt16LE(1, 2);
  table.writeUInt16LE(frames.length, 4);
  let offset = table.length;
  frames.forEach((png, i) => {
    const p = 6 + i * 16;
    table[p] = table[p + 1] = sizes[i] % 256;
    table.writeUInt16LE(1, p + 4);
    table.writeUInt16LE(32, p + 6);
    table.writeUInt32LE(png.length, p + 8);
    table.writeUInt32LE(offset, p + 12);
    offset += png.length;
  });
  return Buffer.concat([table, ...frames]);
}

function verify(bytes, expected) {
  const image = nativeImage.createFromBuffer(bytes);
  assert.deepEqual(image.getSize(), { width: expected, height: expected });
  const pixels = image.toBitmap();
  assert.equal(pixels[3], 0);
  assert.equal(pixels[(expected * expected / 2 + expected / 2) * 4 + 3], 255);
}

function verifyFile(key) {
  const png = fs.readFileSync(path.join(marks, key + '.png'));
  verify(png, 512);
  const data = fs.readFileSync(path.join(icons, key + '.ico'));
  assert.equal(data.readUInt16LE(2), 1);
  assert.equal(data.readUInt16LE(4), sizes.length - 1);
  let offset = 6 + 16 * (sizes.length - 1);
  for (let i = 0; i < sizes.length - 1; i++) {
    const p = 6 + 16 * i;
    assert.equal(data[p] || 256, sizes[i]);
    assert.equal(data[p + 1] || 256, sizes[i]);
    assert.equal(data.readUInt16LE(p + 6), 32);
    assert.equal(data.readUInt32LE(p + 12), offset);
    const end = offset + data.readUInt32LE(p + 8);
    verify(data.subarray(offset, end), sizes[i]);
    offset = end;
  }
  assert.equal(offset, data.length);
  return png.toString('base64');
}

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-marks-')));
app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  for (const dir of [icons, marks]) fs.mkdirSync(dir, { recursive: true });
  const win = new BrowserWindow({
    width: 1140, height: 720, show: false, useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  });
  const web = win.webContents;
  web.session.webRequest.onBeforeRequest((req, done) => done({ cancel: !req.url.startsWith('data:') }));
  const keys = Object.keys(palettes);
  const sheet = `<!doctype html><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;display:grid;grid-template-columns:repeat(3,1fr);
      background:#f8f6f3;color:#28252f;font-family:'Segoe UI',sans-serif}
    section{height:360px;display:grid;justify-items:center;align-content:center;gap:19px}
    section:nth-child(n+4){background:#19191f;color:#f5f5fa}
    img{width:198px;height:198px;filter:drop-shadow(0 5px 6px #15122220)}
    b{font-size:22px;letter-spacing:-.5px;font-weight:600}
    div{display:flex;align-items:center;gap:21px}div img{height:auto;filter:none}
    </style>` + keys.map(k => {
      const row = palettes[k];
      const uri = vectorURL(row);
      return '<section><img src="' + uri + '"><b>' + row[0] + '</b><div>' +
        [16, 24, 32, 40].map(n => '<img style="width:' + n + 'px" src="' + uri + '">').join('') + '</div></section>';
    }).join('');
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(sheet));
  const frames = await web.executeJavaScript(`(async () => {
    await Promise.all(Array.from(document.images, image => image.decode()));
    const canvas = document.createElement('canvas');
    return Array.from(document.querySelectorAll('section > img'), image =>
      ${JSON.stringify(sizes)}.map(size => {
        canvas.width = canvas.height = size;
        canvas.getContext('2d').drawImage(image,0,0,size,size);
        return canvas.toDataURL().split(',')[1];
      }));
  })()`);
  assert.equal(frames.length, keys.length);
  for (const [i, name] of keys.entries()) {
    const output = frames[i].map(encoded => Buffer.from(encoded, 'base64'));
    fs.writeFileSync(path.join(marks, name + '.png'), output.at(-1));
    fs.writeFileSync(path.join(icons, name + '.ico'), windowsIcon(output.slice(0, -1)));
  }
  assert.equal(new Set(keys.map(verifyFile)).size, 6);
  web.invalidate();
  await new Promise(resolve => setTimeout(resolve, 250));
  const preview = await web.capturePage();
  assert.deepEqual(preview.getSize(), { width: 1140, height: 720 });
  fs.writeFileSync(path.join(icons, 'preview.png'), preview.toPNG());
  console.log('Verified six 512px marks and 60 Windows icon frames.');
  app.exit(0);
}).catch(error => { console.error(error); app.exit(1); });
