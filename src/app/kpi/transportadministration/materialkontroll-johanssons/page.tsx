import {isJohanssonAttachment, transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {createClient} from '@/lib/supabase/server';
import type {DocumentEntry} from '@/lib/hub/johansson-review';
import MaterialWorkspace from './workspace';

export const dynamic = 'force-dynamic';
const title = 'Materialkontroll Johanssons';

export default async function Page() {
  const db = await createClient();
  const {data: {user}} = await db.auth.getUser();
  if (!user) redirect('/kpi/login');
  const {data: member} = await db.from('hub_tenant_members').select('tenant_id,role')
    .eq('user_id', user.id).eq('status', 'active').maybeSingle();
  const [{data: allowed}, transportOnly] = member ? await Promise.all([
    db.rpc('hub_can_manage_transport', {p_tenant_id: member.tenant_id}),
    transportWorkspaceAccess(db, member.tenant_id),
  ]) : [{data: false}, false];
  if (!member || !allowed) return <KpiDetailShell query="" title={title} breadcrumb="Humla Dashboard / Transportadministration" personal>
    <div className="content"><section className="panel"><p>Behörighet saknas för materialkontrollen.</p></section></div>
  </KpiDetailShell>;
  const [mail, saved] = await Promise.all([member.role === 'owner' || transportOnly ? db.from('hub_gmail_attachments')
    .select('id,filename,sender,subject,received_at')
    .eq('tenant_id', member.tenant_id).eq('status', 'stored')
    .or('filename.ilike.%.xls,filename.ilike.%.xlsx')
    .order('received_at', {ascending: false}).order('id').limit(250) : null,
    db.rpc('hub_johansson_review', {p_tenant: member.tenant_id, p_action: 'list'}),
  ]);
  const candidates = (mail?.data ?? []).map(file => ({
    ...file, likely: isJohanssonAttachment(file),
  })).filter(file => !transportOnly || file.likely);
  const attachments = [...candidates.filter(file => file.likely), ...candidates.filter(file => !file.likely)];
  return <KpiDetailShell query="" title={title} breadcrumb="Humla Dashboard / Transportadministration" transportAdministration="material" personal={transportOnly}>
    <MaterialWorkspace attachments={attachments} mailAvailable={!!mail} mailError={!!mail?.error} saved={(saved.data ?? []) as DocumentEntry[]} listError={!!saved.error}/>
  </KpiDetailShell>;
}
