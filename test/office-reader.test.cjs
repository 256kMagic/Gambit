'use strict';
// Word, Excel and PowerPoint without Python: synthetic OOXML files built here.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { readOffice, supports, parseDelimited } = require('../src/office-reader.cjs');

// A minimal ZIP writer: deflated parts unless `store` is set.
function zip(files, { store = false, encrypted = false } = {}) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
    const packed = store ? data : zlib.deflateRawSync(data);
    const nameBytes = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(encrypted ? 1 : 0, 6);
    head.writeUInt16LE(store ? 0 : 8, 8); head.writeUInt32LE(zlib.crc32(data), 14);
    head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBytes.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(encrypted ? 1 : 0, 8);
    dir.writeUInt16LE(store ? 0 : 8, 10); dir.writeUInt32LE(zlib.crc32(data), 16);
    dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(data.length, 24); dir.writeUInt16LE(nameBytes.length, 28);
    dir.writeUInt32LE(offset, 42);
    locals.push(head, nameBytes, packed);
    central.push(dir, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const dirBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(dirBytes.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dirBytes, end]);
}
function save(t, name, bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gambit-office-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, name);
  fs.writeFileSync(file, bytes);
  return file;
}
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const rels = items => '<?xml version="1.0"?><Relationships>' + items.map(([id, target, mode]) =>
  '<Relationship Id="' + id + '" Target="' + target + '"' + (mode ? ' TargetMode="' + mode + '"' : '') + '/>').join('') + '</Relationships>';

test('Excel opens as sheets of cells in workbook order, with shared, inline, boolean and saved formula values', async t => {
  const file = save(t, 'budget.xlsx', zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Q1 &amp; Q2" sheetId="1" r:id="rId1"/><sheet name="Notes" sheetId="2" r:id="rId2"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': rels([['rId1', 'worksheets/sheet1.xml'], ['rId2', '/xl/worksheets/sheet2.xml'], ['rId3', 'sharedStrings.xml']]),
    'xl/sharedStrings.xml': '<sst><si><t>Region</t></si><si><r><t>We</t></r><r><t>st</t></r><rPh><t>ignored</t></rPh></si><si><t xml:space="preserve">North &lt;1&gt;</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Total</t></is></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>12.5</v></c><c r="C2"><f>B2*2</f><v>25</v></c></row>' +
      '<row r="4"><c r="A4" t="s"><v>2</v></c><c r="B4" t="b"><v>1</v></c><c r="C4" s="3"/></row>' +
      '</sheetData></worksheet>',
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>Draft</v></c></row></sheetData></worksheet>'
  }));
  const r = await readOffice(file, 'xlsx');
  assert.deepEqual(r.sheets.map(s => s.name), ['Q1 & Q2', 'Notes']);
  assert.deepEqual(r.sheets[0].rows, [['Region', '', 'Total'], ['West', '12.5', '25'], ['', '', ''], ['North <1>', 'TRUE', '']]);
  assert.deepEqual(r.sheets[1].rows, [['Draft']]);
  assert.match(r.text, /## Q1 & Q2\nRegion\t\tTotal\nWest\t12\.5\t25/);
  assert.match(r.detail, /^2 sheets · 8 cells · formulas show saved values$/);
  assert.doesNotMatch(JSON.stringify(r), /ignored|B2\*2/);
});

test('Word opens as Markdown with headings, lists, tables and line breaks', async t => {
  const body = '<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Release plan</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:pStyle w:val="Heading2"/></w:pPr><w:r><w:t>Goals</w:t></w:r></w:p>' +
    '<w:p><w:r><w:t xml:space="preserve">Ship </w:t></w:r><w:r><w:t>on time</w:t><w:br/><w:t>and safely.</w:t></w:r></w:p>' +
    '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>Tests pass</w:t></w:r></w:p>' +
    '<w:p/>' +
    '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Owner</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Due</w:t></w:r></w:p></w:tc></w:tr>' +
    '<w:tr><w:tc><w:p><w:r><w:t>A | B</w:t></w:r></w:p></w:tc><w:tc><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Friday</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/></w:tc></w:tr></w:tbl>' +
    '<w:p><w:r><w:t>Done &amp; dusted</w:t></w:r></w:p>';
  const file = save(t, 'plan.docx', zip({ 'word/document.xml': '<w:document ' + W + '><w:body>' + body + '<w:sectPr/></w:body></w:document>' }));
  const r = await readOffice(file, 'docx');
  assert.equal(r.markdown, true);
  assert.match(r.text, /^# Release plan\n\n## Goals\n\nShip on time\nand safely\.\n\n- Tests pass/);
  assert.match(r.text, /\| Owner \| Due \|\n\| --- \| --- \|\n\| A \\\| B \| Friday \|/);
  assert.match(r.text, /Done & dusted$/);
  assert.match(r.detail, /words · 1 table$/);
});

test('PowerPoint opens slide by slide in presentation order', async t => {
  const slide = (title, ...lines) => '<p:sld><p:cSld><p:spTree>' + [title, ...lines].map(l => '<a:p><a:r><a:t>' + l + '</a:t></a:r></a:p>').join('') + '</p:spTree></p:cSld></p:sld>';
  const file = save(t, 'deck.pptx', zip({
    'ppt/presentation.xml': '<p:presentation><p:sldIdLst><p:sldId id="257" r:id="rId3"/><p:sldId id="256" r:id="rId2"/></p:sldIdLst></p:presentation>',
    'ppt/_rels/presentation.xml.rels': rels([['rId2', 'slides/slide1.xml'], ['rId3', 'slides/slide2.xml'], ['rId9', 'https://example.com/x', 'External']]),
    'ppt/slides/slide1.xml': slide('Second', 'Later point'),
    'ppt/slides/slide2.xml': slide('Presentation example', 'First point', 'Second point')
  }, { store: true }));
  const r = await readOffice(file, 'pptx');
  assert.equal(r.text, '## Slide 1: Presentation example\n\n- First point\n- Second point\n\n## Slide 2: Second\n\n- Later point');
  assert.equal(r.detail, '2 slides');
});

test('damaged, encrypted, oversized-part and legacy files are refused with a plain message', async t => {
  await assert.rejects(readOffice(save(t, 'x.docx', Buffer.from('not a zip at all, just text padding')), 'docx'), /damaged or outside the preview limits/);
  await assert.rejects(readOffice(save(t, 'x.xlsx', zip({ 'xl/workbook.xml': '<workbook/>' }, { encrypted: true })), 'xlsx'), /Password-protected/);
  await assert.rejects(readOffice(save(t, 'x.xlsx', zip({ 'xl/workbook.xml': '<workbook><sheets></sheets></workbook>' })), 'xlsx'), /no sheets/);
  await assert.rejects(readOffice(save(t, 'x.doc', Buffer.alloc(10)), 'doc'), /current format/);
  assert.equal(supports('xlsm'), true);
  assert.equal(supports('xls'), false);
  // A part that claims more than the limit is refused before it is inflated.
  const big = zip({ 'word/document.xml': '<w:document><w:body/></w:document>' });
  const at = big.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  big.writeUInt32LE(60 * 1024 * 1024, at + 24);
  await assert.rejects(readOffice(save(t, 'big.docx', big), 'docx'), /damaged or outside the preview limits/);
});

test('CSV parsing keeps quoted commas, doubled quotes and line breaks inside a field', () => {
  const { rows, truncated } = parseDelimited('Name,Note\r\n"Smith, J","Said ""hi""\nthen left"\nLee,\n');
  assert.deepEqual(rows, [['Name', 'Note'], ['Smith, J', 'Said "hi"\nthen left'], ['Lee', '']]);
  assert.equal(truncated, false);
  assert.deepEqual(parseDelimited('a\tb\nc\td', '\t').rows, [['a', 'b'], ['c', 'd']]);
  assert.equal(parseDelimited('1\n2\n3\n4\n', ',', 2).truncated, true);
});

// 0.42: pictures inside Word files.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
const drawing = (id, descr) => '<w:r><w:drawing><wp:inline><wp:docPr id="1" name="Picture"' + (descr ? ' descr="' + descr + '"' : '') + '/>' +
  '<a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="' + id + '"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
test('Word pictures appear where they are, numbered, with alt text, and only as PNG, JPEG, GIF or WebP', async t => {
  const file = save(t, 'pictures.docx', zip({
    'word/document.xml': '<w:document ' + W + '><w:body>' +
      '<w:p><w:r><w:t>Before the chart</w:t></w:r></w:p>' +
      '<w:p>' + drawing('rId5', 'Sales chart [Q1]') + '</w:p>' +
      '<w:p><w:r><w:t>Logo inline:</w:t></w:r>' + drawing('rId6') + '</w:p>' +
      '<w:p>' + drawing('rId5') + '</w:p>' +
      '<w:p>' + drawing('rId7', 'Diagram') + '</w:p>' +
      '<w:p><w:r><w:pict><v:shape><v:imagedata r:id="rId8" o:title=""/></v:shape></w:pict></w:r></w:p>' +
      '<w:p>' + drawing('rId9', 'Web') + '</w:p>' +
      '<w:p>' + drawing('rIdMissing') + '</w:p>' +
      '</w:body></w:document>',
    'word/_rels/document.xml.rels': rels([['rId5', 'media/image1.png'], ['rId6', 'media/logo.jpeg'], ['rId7', 'media/image3.emf'],
      ['rId8', 'media/fake.png'], ['rId9', 'https://example.com/x.png', 'External']]),
    'word/media/image1.png': PNG, 'word/media/logo.jpeg': JPEG,
    'word/media/image3.emf': Buffer.from([1, 0, 0, 0, 0x6c, 0, 0, 0]), 'word/media/fake.png': Buffer.from('<script>alert(1)</script>')
  }));
  const doc = await readOffice(file, 'docx');
  assert.equal(doc.text, 'Before the chart\n\n[Picture 1: Sales chart Q1]\n\nLogo inline:\n\n[Picture 2]\n\n[Picture 1: Sales chart Q1]\n\n' +
    '[Picture 3: Diagram (not shown: a Windows metafile)]\n\n[Picture 4 (not shown: an unsupported picture type)]');
  assert.match(doc.detail, /· 4 pictures$/);
  assert.deepEqual(doc.pictures.map(p => [p.n, p.name, p.mime || '', p.size || 0, p.skipped || '']), [
    [1, 'image1.png', 'image/png', PNG.length, ''], [2, 'logo.jpeg', 'image/jpeg', JPEG.length, ''],
    [3, 'image3.emf', '', 0, 'a Windows metafile'], [4, 'fake.png', '', 0, 'an unsupported picture type']]);
  assert.deepEqual(Buffer.from(doc.pictures[0].data, 'base64'), PNG);
  assert.equal(doc.pictures[2].data, undefined);
});

test('Word picture limits: oversized pictures are listed but not unpacked, and documents without pictures are unchanged', async t => {
  const big = Buffer.alloc(9 * 1024 * 1024);
  PNG.copy(big);
  const file = save(t, 'big.docx', zip({
    'word/document.xml': '<w:document ' + W + '><w:body><w:p>' + drawing('rId1', 'Huge') + '</w:p></w:body></w:document>',
    'word/_rels/document.xml.rels': rels([['rId1', 'media/huge.png']]),
    'word/media/huge.png': big
  }));
  const doc = await readOffice(file, 'docx');
  assert.equal(doc.text, '[Picture 1: Huge (not shown: larger than 8 MB)]');
  assert.equal(doc.pictures[0].data, undefined);
  const plain = await readOffice(save(t, 'plain.docx', zip({ 'word/document.xml': '<w:document ' + W + '><w:body><w:p><w:r><w:t>Hi</w:t></w:r></w:p></w:body></w:document>' })), 'docx');
  assert.equal(plain.pictures, undefined);
  assert.equal(plain.detail, '1 words');
});

// 0.73: pictures in tables, text boxes, headers and footers.
test('Word pictures in tables, text boxes, headers and footers are found, each shown once', async t => {
  const GIF = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64');
  const textBox = '<w:r><w:drawing><wp:anchor><wp:docPr id="7" name="Text Box"/><a:graphic><a:graphicData><wps:wsp><wps:txbx><w:txbxContent>' +
    '<w:p><w:r><w:t>Boxed</w:t></w:r>' + drawing('rId3', 'In the box') + drawing('rId4', 'Second in the box') + '</w:p>' +
    '</w:txbxContent></wps:txbx></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>';
  const file = save(t, 'places.docx', zip({
    'word/document.xml': '<w:document ' + W + '><w:body>' +
      '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc><w:tc><w:p>' + drawing('rId2', 'Table photo') + '</w:p></w:tc></w:tr></w:tbl>' +
      '<w:p>' + textBox + '</w:p>' +
      '<w:p><w:r><mc:AlternateContent><mc:Choice>' + drawing('rId2') + '</mc:Choice><mc:Fallback><w:pict><v:shape><v:imagedata r:id="rId2"/></v:shape></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>' +
      '<w:sectPr><w:headerReference w:type="default" r:id="rId10"/><w:footerReference w:type="default" r:id="rId11"/><w:footerReference w:type="first" r:id="rId11"/></w:sectPr>' +
      '</w:body></w:document>',
    'word/_rels/document.xml.rels': rels([['rId2', 'media/photo.png'], ['rId3', 'media/box.jpeg'], ['rId4', 'media/box2.gif'],
      ['rId10', 'header1.xml'], ['rId11', 'footer1.xml']]),
    // The header's rId1 is its own logo; the footer repeats the table photo through its own relationship.
    'word/header1.xml': '<w:hdr ' + W + '><w:p>' + drawing('rId1', 'Logo') + '</w:p></w:hdr>',
    'word/_rels/header1.xml.rels': rels([['rId1', 'media/logo.png']]),
    'word/footer1.xml': '<w:ftr ' + W + '><w:p>' + drawing('rId1') + '</w:p></w:ftr>',
    'word/_rels/footer1.xml.rels': rels([['rId1', 'media/photo.png']]),
    'word/media/photo.png': PNG, 'word/media/box.jpeg': JPEG, 'word/media/box2.gif': GIF, 'word/media/logo.png': PNG
  }));
  const doc = await readOffice(file, 'docx');
  assert.equal(doc.text, '| Cell |  |\n| --- | --- |\n\n[Picture 1: Table photo]\n\nBoxed\n\n[Picture 2: In the box]\n\n[Picture 3: Second in the box]\n\n' +
    '[Picture 1: Table photo]\n\n**Header and footer pictures**\n\n[Picture 4: Logo]');
  assert.deepEqual(doc.pictures.map(p => [p.n, p.name, p.mime]), [[1, 'photo.png', 'image/png'], [2, 'box.jpeg', 'image/jpeg'],
    [3, 'box2.gif', 'image/gif'], [4, 'logo.png', 'image/png']]);
  assert.match(doc.detail, /· 1 table · 4 pictures$/);
});
