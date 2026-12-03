import Link from 'next/link';
import {createClient} from '@/lib/supabase/server';
import {finance,percent} from '@/lib/budget/model';
import type {TransportScorecard} from '@/lib/kpi/transport-leader';
import styles from './budget.module.css';

type BudgetComparison = {
  closed_through: string;
  version: string;
  units: Array<{unit_id:string;revenue:number|null;cost:number|null;margin_target:number|null;expected_result:number|null}>;
};

export async function ForemanBudgetComparison({tenant,user,year,from,to,months,query}:{
  tenant:string;user:string;year:number;from:string;to:string;months?:number[];query:string;
}) {
  const db=await createClient();
  const {data,error}=await db.rpc('hub_foreman_budget_v1',{
    p_tenant:tenant,p_user:user,p_year:year,p_from:from,p_to:to,...(months?{p_months:months}:{}),
  });
  const budget=data as BudgetComparison|null;
  if(error||!budget?.units.length)return null;

  const start=new Date(from+'T00:00:00Z');
  if(start.getUTCDate()!==1) start.setUTCMonth(start.getUTCMonth()+1,1);
  const end=new Date((to<budget.closed_through?to:budget.closed_through)+'T00:00:00Z');
  const endOfMonth=new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0));
  if(end.getUTCDate()!==endOfMonth.getUTCDate())end.setUTCDate(0);
  if(start>end)return null;
  const {data:actual,error:actualError}=await db.rpc('hub_foreman_comparison_v1',{
    p_tenant:tenant,p_user:user,p_from:start.toISOString().slice(0,10),p_to:end.toISOString().slice(0,10),
    ...(months?{p_months:months}:{}),
  });
  const report=actual as TransportScorecard|null;
  if(actualError||!report)return null;
  const units=new Map(report.units.map(unit=>[unit.unit_id,unit]));
  return <section className="panel">
    <h2>Budget mot utfall</h2><p>{budget.version} · {start.toISOString().slice(0,10)}–{end.toISOString().slice(0,10)}</p>
    <div className={styles.scroll}><table>
      <thead><tr><th>Enhet</th><th>Budget / utfall intäkt</th><th>Budget / utfall kostnad</th><th>Budget / utfall resultat</th>
        <th>Resultatavvikelse</th><th>Marginalmål / utfall</th><th>Marginalavvikelse</th><th>Prognos helårsresultat</th></tr></thead>
      <tbody>{budget.units.map(row=>{
        const unit=units.get(row.unit_id);
        if(!unit)return null;
        const expected=(row.revenue??0)-(row.cost??0);
        const delta=unit.result-expected;
        return <tr key={row.unit_id}>
          <th scope="row"><Link prefetch={false} href={'/kpi/transportledare?'+new URLSearchParams({...Object.fromEntries(new URLSearchParams(query)),unit:row.unit_id})}>{unit.unit_name??'Ekonomisk enhet'}</Link></th>
          <td>{finance.format(row.revenue??0)} / {finance.format(unit.revenue)}</td>
          <td>{finance.format(row.cost??0)} / {finance.format(unit.cost)}</td>
          <td>{finance.format(expected)} / {finance.format(unit.result)}</td>
          <td className={delta<0?styles.bad:styles.good}>{finance.format(delta)}{expected!==0&&<> / {percent.format(100*delta/Math.abs(expected))} %</>}</td>
          <td>{row.margin_target===null?'–':percent.format(row.margin_target)+' %'} / {unit.margin_percent===null?'–':percent.format(unit.margin_percent)+' %'}</td>
          <td>{row.margin_target!==null&&unit.margin_percent!==null?percent.format(unit.margin_percent-row.margin_target)+' pp':'–'}</td>
          <td>{row.expected_result===null?'–':finance.format(row.expected_result)}</td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}
