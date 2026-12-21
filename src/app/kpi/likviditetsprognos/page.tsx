import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import LiquidityWorkspace from './LiquidityWorkspace';
export const dynamic='force-dynamic';
export default async function Page(){
 const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const {data:allowed}=member?await db.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'}):{data:false};
 if(!member||!allowed)return <main><h1>Behörighet saknas</h1></main>;
 const {data,error}=await db.rpc('hub_liquidity_weeks',{p_tenant:member.tenant_id});
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 return <KpiDetailShell query="" title="Likviditetsprognos · 13 veckor" breadcrumb="Humla Dashboard / Ekonomi">{error?<p role="alert">Likviditetsunderlaget kunde inte hämtas.</p>:<LiquidityWorkspace tenant={member.tenant_id} today={today} initial={data??[]}/>}</KpiDetailShell>;
}