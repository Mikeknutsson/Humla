import 'server-only';

import {createClient} from '@/lib/supabase/server';
import {vehicleWeightsReadAccess} from './access';
import {withRegistryWeights} from './registry-overlay';
import type {Workspace} from './model';

export async function vehicleWeightAccess() {
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if (!user) return {status:'signed-out'} as const;
  const {data:member}=await db.from('hub_tenant_members').select('tenant_id')
    .eq('user_id',user.id).eq('status','active').maybeSingle();
  if (!member) return {status:'forbidden'} as const;
  const tenantId=member.tenant_id;
  const [manage,workspace]=await Promise.all([
    db.rpc('hub_has_permission',{p_tenant_id:tenantId,p_permission:'kpi.manage'}),
    vehicleWeightsReadAccess(db,tenantId),
  ]);
  const canManage=manage.data===true;
  if (!canManage && !workspace) return {status:'forbidden'} as const;
  return {status:'ready',tenantId,db,canManage} as const;
}

export async function readVehicleWeights(access: Extract<Awaited<ReturnType<typeof vehicleWeightAccess>>, {status:'ready'}>, includeRegistry=false) {
  const result=await access.db.rpc('hub_vehicle_weight_workspace',{p_tenant:access.tenantId});
  if (result.error || !result.data) throw new Error('Fordonsuppgifterna kan inte läsas just nu.');
  const workspace=result.data as Workspace;
  if(!includeRegistry)return workspace;
  const registry=await access.db.rpc('hub_vehicle_registry_weights',{p_tenant:access.tenantId});
  if(registry.error)throw new Error('Tekniska registeruppgifter kunde inte läsas.');
  return withRegistryWeights(workspace,registry.data??{});
}
