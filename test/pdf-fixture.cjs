'use strict';
// Builds small, valid PDFs for tests: one page per string, Helvetica text.
function makePdf(pages) {
  const objects = [];
  const add = body => { objects.push(body); return objects.length; };
  const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  const parent = objects.length + pages.length * 2 + 1;
  for (const text of pages) {
    const lines = String(text).split('\n').map((line, i) => 'BT /F1 14 Tf 72 ' + (720 - i * 20) + ' Td (' + line.replace(/[\\()]/g, c => '\\' + c) + ') Tj ET').join('\n');
    const content = add('<< /Length ' + Buffer.byteLength(lines, 'latin1') + ' >>\nstream\n' + lines + '\nendstream');
    pageIds.push(add('<< /Type /Page /Parent ' + parent + ' 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + font + ' 0 R >> >> /Contents ' + content + ' 0 R >>'));
  }
  const pagesId = add('<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>');
  if (pagesId !== parent) throw Error('page tree id mismatch');
  const catalog = add('<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>');
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets = [];
  objects.forEach((body, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += (i + 1) + ' 0 obj\n' + body + '\nendobj\n'; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalog + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(out, 'latin1');
}
module.exports = { makePdf };
