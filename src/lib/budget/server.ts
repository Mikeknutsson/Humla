import 'server-only';

import {createClient} from '@/lib/supabase/server';

export async function budgetContext() {
  const db = await createClient();
  const {data: {user}} = await db.auth.getUser();
  if (!user) return null;
  const {data: member} = await db.from('hub_tenant_members').select('tenant_id,role')
    .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  if (!member) return null;
  const {data: manage} = await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'});
  if (!manage) return null;
  return {
    run: (action: string, input: Record<string,unknown> = {}) => db.rpc('hub_budget_action_v1',{
      p_tenant: member.tenant_id, p_action: action, p_input: input,
    }),
  };
}
