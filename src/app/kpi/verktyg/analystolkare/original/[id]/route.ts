import { yardAccess } from '@/lib/hub/sortergard-server';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const access = await yardAccess();
  if (!access) return new Response('Behörighet saknas.', { status: 403 });
  const { id } = await params;
  if (!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) return new Response('Ogiltigt dokument.', { status: 400 });
  const { data: entry, error } = await access.db.from('hub_fill_analyses').select('filename,storage_path')
    .eq('tenant_id', access.tenantId).eq('id', id).or('site_id.is.null,parameters.like.Haltklassning:*').maybeSingle();
  if (error || !entry) return new Response('Analysrapporten saknas.', { status: 404 });
  const { data, error: downloadError } = await access.db.storage.from('fill-analyses').download(entry.storage_path);
  if (downloadError || !data) return new Response('PDF-filen kunde inte hämtas.', { status: 404 });
  return new Response(data, { headers: {
    'Content-Type': 'application/pdf',
    'Content-Disposition': "inline; filename*=UTF-8''" + encodeURIComponent(entry.filename),
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  } });
}
