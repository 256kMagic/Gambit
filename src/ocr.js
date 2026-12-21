// The hidden OCR window (0.67): draws PDF pages with PDF.js or decodes a picture,
// reads each with tesseract.js and returns only the text. See src/ocr.cjs.
const base = 'maxwell-ocr://app/';
const LONGEST = 4000;

function canvasFor(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

function message(error) {
  if (error?.name === 'PasswordException') return 'This PDF is password protected.';
  if (error?.name === 'InvalidPDFException') return 'This PDF could not be read.';
  if (/decode|source image/i.test(String(error?.message))) return 'This picture could not be decoded.';
  return 'OCR could not read this file.';
}

window.ocrBridge.onJob(async job => {
  let worker = null;
  try {
    // English, or English and the language chosen in Settings (0.73).
    const languages = /^eng(?:\+[a-z_]{3,7})?$/.test(job.languages) ? job.languages : 'eng';
    worker = await Tesseract.createWorker(languages, 1, {
      workerPath: base + 'tesseract/worker.min.js', corePath: base + 'tesseract/tesseract-core-simd-lstm.wasm.js',
      langPath: base + 'tesseract', gzip: true, workerBlobURL: false, cacheMethod: 'none'
    });
    const pages = [];
    let total = 1;
    if (job.type === 'image') {
      window.ocrBridge.progress(1, 1);
      const bitmap = await createImageBitmap(new Blob([job.bytes]));
      const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
      const { canvas, context } = canvasFor(bitmap.width * scale, bitmap.height * scale);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      const { data } = await worker.recognize(canvas);
      pages.push({ n: 1, text: data.text });
    } else {
      const pdfjs = await import(base + 'pdfjs/pdf.min.mjs');
      pdfjs.GlobalWorkerOptions.workerSrc = base + 'pdfjs/pdf.worker.min.mjs';
      const task = pdfjs.getDocument({ data: job.bytes, isEvalSupported: false, useSystemFonts: false, enableXfa: false,
        disableAutoFetch: true, disableStream: true, stopAtErrors: false, verbosity: 0 });
      const doc = await task.promise;
      total = doc.numPages;
      const count = Math.min(total, job.maxPages);
      for (let n = 1; n <= count; n++) {
        window.ocrBridge.progress(n, count);
        const page = await doc.getPage(n);
        const size = page.getViewport({ scale: 1 });
        // About 250 dpi for a letter page, never more than LONGEST pixels on a side.
        const scale = Math.min(3.5, LONGEST / Math.max(size.width, size.height, 1));
        const viewport = page.getViewport({ scale });
        const { canvas, context } = canvasFor(viewport.width, viewport.height);
        await page.render({ canvas, canvasContext: context, viewport }).promise;
        const { data } = await worker.recognize(canvas);
        pages.push({ n, text: data.text });
        page.cleanup();
        canvas.width = canvas.height = 0;
      }
      await task.destroy();
    }
    window.ocrBridge.done({ pages, total });
  } catch (error) {
    window.ocrBridge.done({ error: message(error) });
  } finally {
    await worker?.terminate().catch(() => {});
  }
});
window.ocrBridge.ready();
