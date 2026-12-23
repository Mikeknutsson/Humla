import { interpretLabSamples, labPageText } from './lab-analysis';

export const maxLabPdfBytes = 4 * 1024 * 1024;

export async function readLabPdfSamples(bytes: Uint8Array) {
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Välj en giltig PDF.');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: false });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 40) throw new Error('PDF-filen får ha högst 40 sidor.');
    const pages = [];
    for (let num = 1; num <= pdf.numPages; num++) {
      const page = await pdf.getPage(num);
      pages.push({ num, text: labPageText((await page.getTextContent()).items) });
      page.cleanup();
    }
    return interpretLabSamples(pages);
  } finally {
    await task.destroy();
  }
}

// The existing email queue stores one sample per attachment. Multi-sample files
// must be handled through the upload flow until that queue supports multiple records.
export async function readLabPdf(bytes: Uint8Array) {
  const samples = await readLabPdfSamples(bytes);
  if (samples.length !== 1 || samples[0].lab === 'TEKOMO') throw new Error('Använd Analystolkarens filimport för denna rapport.');
  return samples[0];
}
