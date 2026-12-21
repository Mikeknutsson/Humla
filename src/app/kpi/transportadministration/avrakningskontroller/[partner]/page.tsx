import Link from 'next/link';
import {notFound,redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {settlementLinks,settlementsPath} from '@/lib/kpi/settlement-partners';
import FileComparison from './file-comparison';
import MailSettlements,{type MailSettlement} from './mail-settlements';
import WorkifyComparison,{type WorkifySettlement} from './workify-comparison';
import MissingWorkify,{type MissingWorkifyReport} from './missing-workify';
import styles from '../settlement-workspace.module.css';
import {createClient} from '@/lib/supabase/server';

export default async function PartnerSettlementPage({params}:{params:Promise<{partner:string}>}){
 const {partner}=await params;
 const target=settlementLinks.find(link=>link.href===settlementsPath+'/'+partner);
 if(!target)notFound();
 const navigation=await dashboardNavigation();
 if(!navigation)redirect('/kpi/login');
 if(!featureVisible(navigation.access,'settlement'))return <p>Åtkomst till avräkningskontroller krävs.</p>;
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').maybeSingle();
 const [mail,workify,missing]=member?await Promise.all([
  db.rpc('hub_partner_settlement_mail_v1',{p_tenant:member.tenant_id,p_partner:partner}),
  db.rpc('hub_partner_settlement_comparison_v1',{t:member.tenant_id,p_partner:partner}),
  db.rpc('hub_partner_workify_missing_settlements_v1',{p_tenant:member.tenant_id,p_partner:partner}),
 ]):[null,null,null];
 return <KpiDetailShell query="" title={target.name} breadcrumb="Transportadministration / Avräkningskontroller">
  <div className={`content ${styles.workspace}`}><p><Link href={settlementsPath} prefetch={false}>Alla avräkningskontroller</Link></p>
  <MissingWorkify data={(missing?.data??null) as MissingWorkifyReport|null} error={Boolean(!missing||missing.error)}/>
  <MailSettlements files={(mail?.data??[]) as MailSettlement[]} error={Boolean(!mail||mail.error)}/>
  <WorkifyComparison showCommission={partner==='bjorklunds-grus'} data={(workify?.data??[]) as WorkifySettlement[]} error={Boolean(!workify||workify.error)}/>
  <FileComparison key={partner} partner={target.name}/></div>
 </KpiDetailShell>;
}
