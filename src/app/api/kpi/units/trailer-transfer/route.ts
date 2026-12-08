import {revalidateTag} from 'next/cache';
import {createClient} from '@/lib/supabase/server';
import {uuid} from '@/lib/hub/vehicle-cards/data';
import {validDate} from '@/lib/hub/vehicle-weights/validate';

export async function POST(request:Request) {
  const db=await createClient();
  const {data:{user}}=await db.auth.getUser();
  if(!user)return Response.json({error:'Inloggning krävs.'},{status:401});
  const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
  if(!member)return Response.json({error:'Arbetsyta saknas.'},{status:403});
  const body=await request.json().catch(()=>null);
  if(!body||!uuid(body.source)||!uuid(body.target)||!validDate(body.day))return Response.json({error:'Ange släpenhet, bilenhet och ändringsdatum.'},{status:400});
  const {error}=await db.rpc('hub_move_standalone_trailer',{p_tenant:member.tenant_id,p_source:body.source,p_target:body.target,p_day:body.day});
  if(error)return Response.json({error:error.code==='P0001'?error.message:'Flytten kunde inte sparas.'},{status:400});
  revalidateTag('kpi-report:'+user.id,{expire:0});
  return Response.json({ok:true});
}
