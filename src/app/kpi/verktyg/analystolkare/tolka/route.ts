import { yardAccess } from '@/lib/hub/sortergard-server';
import { maxLabPdfBytes, readLabPdfSamples } from '@/lib/hub/lab-pdf';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(request: Request) {
  if (!await yardAccess()) return Response.json({ error: 'Behörighet saknas.' }, { status: 403 });
  if (Number(request.headers.get('content-length')) > maxLabPdfBytes + 8192) {
    return Response.json({ error: 'PDF-filen får vara högst 4 MB för automatisk tolkning.' }, { status: 413 });
  }
  try {
    const file = (await request.formData()).get('file');
    if (!(file instanceof File) || !file.size || file.size > maxLabPdfBytes) {
      return Response.json({ error: 'Välj en PDF på högst 4 MB.' }, { status: 400 });
    }
    return Response.json({ analyses: await readLabPdfSamples(new Uint8Array(await file.arrayBuffer())) });
  } catch (error) {
    const message = error instanceof Error && /^(Välj|PDF-filen får|TEKOMO:)/.test(error.message)
      ? error.message : 'PDF-filen kunde inte läsas. Försök med laboratoriets originalfil.';
    return Response.json({ error: message }, { status: 422 });
  }
}
