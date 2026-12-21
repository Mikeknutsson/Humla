import Link from 'next/link';
import {notFound,redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {dashboardNavigation} from '@/lib/hub/dashboard-navigation';
import {featureVisible} from '@/lib/hub/dashboard-features';
import {settlementLinks,settlementsPath} from '@/lib/kpi/settlement-partners';
import FileComparison from './file-comparison';
import MailSettlements,{type MailSettlement} from './mail-settlements';
import WorkifyComparison,{type WorkifySettlement} from './workify-comparison';
import WeeklyWorkify from '../../_settlement/weekly-workify';
import type {WeeklyReport} from '../../_settlement/weekly-types';
import styles from '../settlement-workspace.module.css';
import {createClient} from '@/lib/supabase/server';

export default async function PartnerSettlementPage({params}:{params:Promise<{partner:string}>}){
 const {partner}=await params;
 const target=settlementLinks.find(link=>link.href===settlementsPath+'/'+partner);
 if(!target||(partner!=='bjorklunds-grus'&&partner!=='flexilast'))notFound();
 const navigation=await dashboardNavigation();
 if(!navigation)redirect('/kpi/login');
 if(!featureVisible(navigation.access,'settlement'))return <p>Åtkomst till avräkningskontroller krävs.</p>;
 const db=await createClient();
 const {data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').maybeSingle();
 const [mail,workify,weekly,comments]=member?await Promise.all([
  db.rpc('hub_partner_settlement_mail_v1',{p_tenant:member.tenant_id,p_partner:partner}),
  db.rpc('hub_partner_settlement_comparison_v1',{t:member.tenant_id,p_partner:partner}),
  db.rpc('hub_workify_weekly_review_workspace',{p_tenant:member.tenant_id,p_partner:partner}),
  db.rpc('hub_workify_weekly_article_comments',{p_tenant:member.tenant_id,p_partner:partner}),
 ]):[null,null,null,null];
 const report = (weekly?.data??null) as WeeklyReport|null;
 const articleComments = (comments?.data??{}) as Record<string,string>;
 return <KpiDetailShell query="" title={target.name} breadcrumb="Transportadministration / Avräkningskontroller">
  <div className={`content ${styles.workspace}`}><p><Link href={settlementsPath} prefetch={false}>Alla avräkningskontroller</Link></p>
  <WeeklyWorkify key={partner} partner={partner} data={weekly?.error || comments?.error || !report ? null : {...report,rows:report.rows.map(row=>({
   ...row,article_comment:row.id.startsWith('w:') ? row.reference : articleComments[row.id]??null,
  }))}}/>
  <MailSettlements files={(mail?.data??[]) as MailSettlement[]} error={Boolean(!mail||mail.error)}/>
  <WorkifyComparison partner={partner} data={(workify?.data??[]) as WorkifySettlement[]} error={Boolean(!workify||workify.error)}/>
  <FileComparison key={partner} partner={target.name}/></div>
 </KpiDetailShell>;
}
