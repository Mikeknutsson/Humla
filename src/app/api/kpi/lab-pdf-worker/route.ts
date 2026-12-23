import { createHash } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { savedLabReport } from '@/lib/hub/lab-analysis';
import { maxLabPdfBytes, readLabPdf } from '@/lib/hub/lab-pdf';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function POST(request: Request) {
  const key = request.headers.get('x-humla-worker-key');
  if (!key || key.length < 32) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data: allowed, error } = await db.rpc('hub_stena_verify_pdf_worker', { p_key: key });
  if (error) return Response.json({ error: 'Verifieringen är tillfälligt otillgänglig.' }, { status: 503 });
  if (!allowed) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  if (Number(request.headers.get('content-length')) > maxLabPdfBytes) return Response.json({ error: 'PDF-filen är för stor.' }, { status: 413 });
  const bytes = new Uint8Array(await request.arrayBuffer());
  const sha = request.headers.get('x-sha256');
  if (!bytes.length || bytes.length > maxLabPdfBytes || createHash('sha256').update(bytes).digest('hex') !== sha) {
    return Response.json({ error: 'Bilagan kunde inte verifieras.' }, { status: 400 });
  }
  try {
    const data = await readLabPdf(bytes);
    if (!data.date) throw new Error('Provdatum kunde inte läsas ur PDF-filen.');
    return Response.json({ sample: data.sample, date: data.date, matrix: data.matrix, lot: data.marked,
      origin: data.location, report: savedLabReport(data) });
  } catch {
    return Response.json({ parseError: 'Mejlimporten stöder Eurofins med ett prov och provdatum. Importera TEKOMO och andra flerprovsdokument direkt i Analystolkaren.' });
  }
}
