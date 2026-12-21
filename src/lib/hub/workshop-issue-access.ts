import 'server-only';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';

export async function workshopIssueAccess() {
 const db=await createClient();
 const {data:{user},error}=await db.auth.getUser();
 if(error||!user)redirect('/kpi/login?return_to=%2Fkpi%2Fverkstad%2Flager%2Futtag');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id')
  .eq('user_id',user.id).eq('status','active').maybeSingle();
 return member?{db,tenantId:member.tenant_id}:null;
}
