import 'server-only';

import {cache} from 'react';
import {vehicleWeightsReadAccess} from './vehicle-weights/access';
import {createClient} from '@/lib/supabase/server';
import {toolsPath, transportPaths} from '@/lib/kpi/transport-paths';
import {dashboardFeatures,featureVisible,type FeatureBases} from './dashboard-features';

type Database = Awaited<ReturnType<typeof createClient>>;

export const readDashboardPermission = cache(async (db:Database,tenantId:string,permission:string) =>
  db.rpc('hub_has_permission',{p_tenant_id:tenantId,p_permission:permission}));


export async function navigationForMember(db: Database, tenantId: string, role: string):Promise<FeatureBases & {owner:boolean;deniedFeatures?:string[]}> {
  const has = (p_permission: string) => readDashboardPermission(db,tenantId,p_permission).then(({data})=>data===true);
  const [read, manage, fleet, transport, documents, weights, tonPrice, workshopOps, denials] = await Promise.all([
    has('kpi.read'),has('kpi.manage'),has('fleet.read'),has('transport.workspace.manage'),
    has('transport.documents.use'),vehicleWeightsReadAccess(db,tenantId),
    db.rpc('hub_can_use_ton_price',{p_tenant_id:tenantId}).then(({data})=>data===true),
    has('workshop.workspace.manage'),
    role==='owner'?Promise.resolve({data:[],error:null}):db.rpc('hub_dashboard_my_feature_denials'),
  ]);
  return {
    read,workshopOps,
    deniedFeatures:denials.error?dashboardFeatures.map(f=>f.id):(denials.data??[]) as string[],
    manage, fleet, transport:manage || transport, documents:manage || documents,
    waste:manage || (transport && documents),
    weights:manage || weights, tonPrice,
    route:['owner','supervisor','transport_admin'].includes(role),
    foreman:role==='owner'||role==='supervisor',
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
  if (featureVisible(access,'overview')) return '/kpi?view=overview';
  if (featureVisible(access,'foreman')) return '/kpi/mina-enheter';
  if (featureVisible(access,'documents')) return transportPaths.document;
  if (featureVisible(access,'settlement')) return transportPaths.settlement;
  const first=dashboardFeatures.find(f=>featureVisible(access,f.id));
  return first?.href ?? fallback ?? toolsPath;
}

