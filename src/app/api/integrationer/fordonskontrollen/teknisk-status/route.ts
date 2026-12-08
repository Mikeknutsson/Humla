import {createClient} from '@/lib/supabase/server';

export async function GET(){
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)return Response.json({error:'Inloggning krävs.'},{status:401});
  const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  if(!member)return Response.json({error:'Arbetsyta saknas.'},{status:403});
  const {data,error}=await db.from('hub_vehicle_registry_runs').select('started_at,state,summary').eq('tenant_id',member.tenant_id)
    .order('started_at',{ascending:false}).limit(12);
  return error?Response.json({error:'Synkstatus kunde inte läsas.'},{status:500}):Response.json(data??[],{headers:{'Cache-Control':'private, no-store'}});
}
