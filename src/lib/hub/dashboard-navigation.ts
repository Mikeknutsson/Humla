import 'server-only';

import {cache} from 'react';
import {vehicleWeightsReadAccess} from './vehicle-weights/access';
import {createClient} from '@/lib/supabase/server';
import {toolsPath, transportPaths} from '@/lib/kpi/transport-paths';

type Database = Awaited<ReturnType<typeof createClient>>;


export async function navigationForMember(db: Database, tenantId: string, role: string) {
  const has = (p_permission: string) => db.rpc('hub_has_permission',{p_tenant_id:tenantId,p_permission}).then(({data})=>data===true);
  const [read, manage, fleet, transport, documents, weights, tonPrice] = await Promise.all([
    has('kpi.read'),has('kpi.manage'),has('fleet.read'),has('transport.workspace.manage'),
    has('transport.documents.use'),vehicleWeightsReadAccess(db,tenantId),
    db.rpc('hub_can_use_ton_price',{p_tenant_id:tenantId}).then(({data})=>data===true),
  ]);
  return {
    read:read && !['supervisor','transport_admin','worker'].includes(role),
    manage, fleet, transport:manage || transport, documents:manage || documents,
    waste:manage || (transport && documents),
    weights:manage || weights, tonPrice,
    route:['owner','supervisor','transport_admin'].includes(role),
    foreman:role==='owner'||role==='supervisor', driver:role==='owner'||role==='worker',
    owner:role==='owner',
  };
}

export type DashboardAccess = Awaited<ReturnType<typeof navigationForMember>>;

export const dashboardNavigation = cache(async () => {
  const db = await createClient();
  const {data:{user}} = await db.auth.getUser();
  if (!user) return null;
  const {data:member} = await db.from('hub_tenant_members').select('tenant_id,role,display_name')
    .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  if (!member) return null;
  return {
    access:await navigationForMember(db,member.tenant_id,member.role),
    userName:member.display_name ?? user.email ?? 'Användare',
  };
});

export function availableWorkspace(access: DashboardAccess, fallback?: string) {
  if (access.read) return '/kpi?view=overview';
  if (access.foreman) return '/kpi/mina-enheter';
  if (access.driver) return '/chauffor';
  if (access.documents) return transportPaths.document;
  if (access.transport) return transportPaths.settlement;
  return fallback ?? toolsPath;
}
