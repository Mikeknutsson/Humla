import {transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {GoogleMapsProvider} from '@/app/_components/google-maps-provider';
import {readGoogleMapsConfig} from '@/lib/hub/google-maps-config';
import {stockholmDate} from '@/lib/hub/material-price-bank';
import {readRoutePlanner} from '@/lib/hub/route-planner-server';
import type {RoundPayrollSettings} from '@/lib/hub/round-payroll';
import RoutePlannerWorkspace from './workspace';

export const dynamic='force-dynamic';

export default async function RoutePlanningPage(){
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id,role')
   .eq('user_id',user.id).eq('status','active').limit(1).maybeSingle();
 const permitted=member&&['owner','supervisor','transport_admin'].includes(member.role);
 const today=stockholmDate();
 const [routeData,maps,transportOnly,salary]=permitted?await Promise.all([
   readRoutePlanner(db,member.tenant_id,today),
   readGoogleMapsConfig(db,member.tenant_id),
   transportWorkspaceAccess(db,member.tenant_id),
   db.from('kpi_personnel_salary_settings').select('monthly_salary,weekly_hours,overtime_multiplier,employer_contribution_pct,pension_pct,other_overhead_pct').eq('tenant_id',member.tenant_id).eq('is_default',true).maybeSingle(),
 ]):[null,null,false,null];
 const cfg=salary?.error?null:salary?.data;
 const hours=Number(cfg?.weekly_hours),multiplier=Number(cfg?.overtime_multiplier),monthly=Number(cfg?.monthly_salary);
 const hourly=monthly/(hours*52/12)*(1+(Number(cfg?.employer_contribution_pct??31.42)+Number(cfg?.pension_pct??4.5)+Number(cfg?.other_overhead_pct??0))/100);
 const payroll:RoundPayrollSettings|null=cfg&&hours>0&&multiplier>=1&&Number.isFinite(hourly)&&hourly>=0?{hourly,weeklyHours:hours,overtimeMultiplier:multiplier}:null;

 return <KpiDetailShell query="" title="Ruttplanerare" breadcrumb="Humla / Transportledning"
   transportAdministration={permitted?'route-planning':false} personal={!permitted||transportOnly}>
   {routeData?<GoogleMapsProvider browserKey={maps?.browserKey??null}>
     <RoutePlannerWorkspace data={routeData} today={today} payroll={payroll}/>
   </GoogleMapsProvider>:<div className="content"><section className="panel">
     <p>Behörighet saknas för körningsbanken.</p>
   </section></div>}
 </KpiDetailShell>;
}