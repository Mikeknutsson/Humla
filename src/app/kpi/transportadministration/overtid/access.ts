import 'server-only';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';

export async function overtimeAccess() {
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').maybeSingle();
 if(!data)return null;
 return {db,tenant:data.tenant_id};
}
