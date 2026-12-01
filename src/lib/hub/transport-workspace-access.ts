import 'server-only';

import type {createClient} from '@/lib/supabase/server';

type Database = Awaited<ReturnType<typeof createClient>>;

export async function transportWorkspaceAccess(db: Database, tenantId: string) {
  const {data} = await db.rpc('hub_has_permission', {
    p_tenant_id: tenantId,
    p_permission: 'transport.workspace.manage',
  });
  return data === true;
}

export const isStenaAttachment = (file: {filename: string; sender: string | null; subject: string | null}) =>
  /stena|^mina transporter|^avräknade transporter/i.test(file.filename) ||
  /stena/i.test(file.sender ?? '') || /stena/i.test(file.subject ?? '');

export const isJohanssonAttachment = (file: {filename: string; sender: string | null; subject: string | null}) =>
  /johans+s?ons|kyll?inge|^elleholm\.xls/i.test(file.filename) ||
  /johans+s?ons|kyll?inge/i.test(`${file.sender} ${file.subject}`);
