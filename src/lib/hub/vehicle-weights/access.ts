import 'server-only';

import type {createClient} from '@/lib/supabase/server';

type Database = Awaited<ReturnType<typeof createClient>>;

export async function vehicleWeightsReadAccess(db: Database, tenantId: string) {
  const {data, error} = await db.rpc('hub_can_use_vehicle_weights', {p_tenant_id:tenantId});
  if (!error) return data === true;
  // Deployments running before the migration retain their existing transport access.
  if (error.code !== 'PGRST202') return false;
  const {data:legacy} = await db.rpc('hub_has_permission', {p_tenant_id:tenantId,p_permission:'transport.workspace.manage'});
  return legacy === true;
}
