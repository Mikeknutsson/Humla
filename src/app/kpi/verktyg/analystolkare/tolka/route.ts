import { yardAccess } from '@/lib/hub/sortergard-server';
import { interpretLabPages, labPageText } from '@/lib/hub/lab-analysis';

export const runtime = 'nodejs';
export const maxDuration = 30;

const maxPdfBytes = 4 * 1024 * 1024;
const maxPages = 40;

export async function POST(request: Request) {
  if (!await yardAccess()) return Response.json({ error: 'Behörighet saknas.' }, { status: 403 });
  if (Number(request.headers.get('content-length')) > maxPdfBytes + 8192) {
    return Response.json({ error: 'PDF-filen får vara högst 4 MB för automatisk tolkning.' }, { status: 413 });
  }
  try {
    const file = (await request.formData()).get('file');
    if (!(file instanceof File) || !file.size || file.size > maxPdfBytes || await file.slice(0, 5).text() !== '%PDF-') {
      return Response.json({ error: 'Välj en PDF på högst 4 MB.' }, { status: 400 });
    }
    const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, useSystemFonts: false });
    try {
      const pdf = await task.promise;
      if (pdf.numPages > maxPages) return Response.json({ error: 'PDF-filen får ha högst 40 sidor.' }, { status: 413 });
      const pages = [];
      for (let num = 1; num <= pdf.numPages; num++) {
        const page = await pdf.getPage(num);
        pages.push({ num, text: labPageText((await page.getTextContent()).items) });
        page.cleanup();
      }
      try {
        return Response.json(interpretLabPages(pages));
      } catch (error) {
        return Response.json({ error: error instanceof Error ? error.message : 'Tolkningen kunde inte slutföras.' }, { status: 422 });
      }
    } finally {
      await task.destroy();
    }
  } catch {
    return Response.json({ error: 'PDF-filen kunde inte läsas. Försök med laboratoriets originalfil.' }, { status: 422 });
  }
}
