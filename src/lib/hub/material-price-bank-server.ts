import 'server-only';

import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {transportWorkspaceAccess} from './transport-workspace-access';
import type {MaterialPriceBank} from './material-price-bank';

export async function priceBankAccess() {
  const db = await createClient();
  const {data: {user}, error} = await db.auth.getUser();
  if (error || !user) redirect('/kpi/login');
  const {data: member} = await db.from('hub_tenant_members').select('tenant_id')
    .eq('user_id', user.id).eq('status', 'active').maybeSingle();
  if (!member) return null;
  const tenantId = member.tenant_id;
  const [read, manage, transportOnly] = await Promise.all([
    db.rpc('hub_has_permission', {p_tenant_id: tenantId, p_permission: 'kpi.read'}),
    db.rpc('hub_has_permission', {p_tenant_id: tenantId, p_permission: 'kpi.manage'}),
    transportWorkspaceAccess(db, tenantId),
  ]);
  if (read.data !== true && !transportOnly) return null;
  return {db, tenantId, canManage: manage.data === true || transportOnly, transportOnly};
}

export async function readPriceBank(access: {db: Awaited<ReturnType<typeof createClient>>; tenantId: string}, forTonPrice = false) {
  const {data, error} = await access.db.rpc(forTonPrice ? 'hub_ton_price_material_bank' : 'hub_material_price_bank', {p_tenant: access.tenantId});
  if (error) {
    console.error('Hub material price bank could not be read', error.code);
    return null;
  }
  return data as MaterialPriceBank;
}
