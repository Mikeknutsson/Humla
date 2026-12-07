import Link from 'next/link';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {budgetContext} from '@/lib/budget/server';
import {budgetMatches,centers,kinds,finance,monthsFor,totals,type BudgetDetail,type BudgetVersion} from '@/lib/budget/model';
import {BudgetView,VersionTools,GenerateBudget} from './views';
import styles from './budget.module.css';

export const dynamic = 'force-dynamic';

const primaryTabs = [['overview','Översikt'],['actual','Budget mot utfall'],['forecast','Rullande prognos']];
const detailTabs = [
  ['groups','Affärsområden'], ['units','Ekonomiska enheter'], ['season','Säsongsfaktorer'],
  ['assumptions','Förutsättningar'], ['investments','Investeringar'], ['simulation','Simulering'],
  ['versions','Versioner'],
];

export default async function BudgetPage({searchParams}: {searchParams: Promise<Record<string,string|undefined>>}) {
  const search = await searchParams;
  const context = await budgetContext();
  if (!context) return <KpiDetailShell title="Budget & prognos" query=""><section className="panel">Budgetbehörighet krävs.</section></KpiDetailShell>;
  const versionsResult = await context.run('list');
  const versions = (versionsResult.data ?? []) as BudgetVersion[];
  const tab = [...primaryTabs,...detailTabs].some(([key]) => key === search.tab) ? search.tab! : 'overview';
  const baseVersion = versions.find(item=>item.kind==='approved') ?? versions.find(item=>item.kind!=='forecast') ?? versions[0];
  const version = versions.find(item => item.id === search.id) ??
    (tab==='forecast' ? versions.find(item=>item.kind==='forecast'&&item.fiscal_year===baseVersion?.fiscal_year) : undefined) ?? baseVersion;
  const [result,candidates] = await Promise.all([
    version ? context.run('get',{id:version.id}) : null,
    tab==='versions'||!version ? context.run('candidates') : null,
  ]);
  const detail = result?.data as BudgetDetail | undefined;
  const compared = detail?.kind === 'forecast' && tab === 'forecast'
    ? [versions.find(item=>item.kind==='approved' && item.fiscal_year===detail.fiscal_year),
      versions.find(item=>item.kind==='forecast' && item.id!==detail.id && item.version<detail.version && item.fiscal_year===detail.fiscal_year)]
    : [];
  const comparisons = await Promise.all(compared.flatMap(item=>item ? [context.run('get',{id:item.id})] : []));
  const query = new URLSearchParams(Object.entries(search).filter((entry): entry is [string,string] =>
    ['center','group','unit','month','direction','sort'].includes(entry[0]) && typeof entry[1] === 'string'));
  if (version) query.set('id',version.id);
  query.set('tab',tab);
  const error = versionsResult.error || result?.error;
  const effect = search.effect === undefined ? null : Number(search.effect);
  const unallocated = search.unallocated === undefined ? null : Number(search.unallocated);
  const activeVersion = detail?.fiscal_year ?? 2026;
  function tabLink(key:string) {
    const params=new URLSearchParams(query);
    params.set('tab',key);
    if(key!=='units'&&key!=='season')params.delete('unit');
    if(key!=='season')params.delete('group');
    if(key==='forecast'&&tab!=='forecast'&&detail) {
      const currentForecast=versions.find(v=>v.kind==='forecast'&&v.fiscal_year===detail.fiscal_year);
      const approved=versions.find(v=>v.kind==='approved'&&v.fiscal_year===detail.fiscal_year);
      if(currentForecast||approved)params.set('id',(currentForecast??approved)!.id);
    }
    if(key==='actual'&&detail?.kind==='forecast') {
      const approved=versions.find(v=>v.kind==='approved'&&v.fiscal_year===detail.fiscal_year);
      if(approved)params.set('id',approved.id);
    }
    return '/kpi/budget?'+params;
  }
  const approvedForecastBase = tab==='forecast' && detail?.kind==='forecast'
    ? versions.find(v=>v.kind==='approved'&&v.fiscal_year===detail.fiscal_year)
    : undefined;
  return <KpiDetailShell title="Budget & prognos" breadcrumb="Humla / Styrning & ekonomi" query="">
    <div className={styles.workspace}>
      {error && <section className="panel" role="alert">Budgetunderlaget kunde inte hämtas. Försök igen.</section>}
      {search.error && <p className={styles.notice} role="alert">{search.error.slice(0,200)}</p>}
      {search.saved && <p className={styles.notice} role="status">Versionen sparades.
        {unallocated !== null && Number.isFinite(unallocated) && <> Ofördelat mot målet {finance.format(unallocated)}.</>}
        {effect !== null && Number.isFinite(effect) && <> Förändring i resultat {finance.format(effect)}.</>}
      </p>}
      {!error && <section className="panel">
        <div className={styles.toolbar}>
          {versions.length>0 && <form className={styles.controls}>
            <input type="hidden" name="tab" value={tab}/>
            {['center','direction'].map(key=>search[key] && <input key={key} type="hidden" name={key} value={search[key]}/>)}
            <label>Budgetversion
              <select name="id" defaultValue={version?.id}>
                {versions.map(v=><option key={v.id} value={v.id}>{v.fiscal_year}/{String(v.fiscal_year+1).slice(-2)} · v{v.version} · {v.name} ({kinds[v.kind]})</option>)}
              </select>
            </label>
            <button type="submit" className="secondary">Visa version</button>
          </form>}
          <span className={styles.versionBadge}>{activeVersion}/{String(activeVersion+1).slice(-2)}{detail && ' · '+kinds[detail.kind]}</span>
        </div>
        {(tab==='versions'||!version) && <GenerateBudget sample={(candidates?.data as BudgetDetail['basis']['one_offs']|null)?.map(item=>({
          ...item,excluded:detail?.basis.one_offs.some(saved=>saved.fact_id===item.fact_id&&saved.excluded)??false,
        }))}/>}
        {detail && tab==='versions' && <VersionTools detail={detail} search={{...search,tab}}/>}
      </section>}
      {(detail || !error) && <nav aria-label="Budgetvyer" className={styles.navigation}>
        <div className={styles.tabs}>{primaryTabs.map(([key,label])=><Link key={key} href={tabLink(key)}
          aria-current={key===tab?'page':undefined} prefetch={false}>{label}</Link>)}</div>
        <details open={detailTabs.some(([key])=>key===tab)||undefined}>
          <summary>Budgetarbete och detaljer</summary>
          <div className={styles.detailTabs}>{detailTabs.map(([key,label])=><Link key={key} href={tabLink(key)}
            aria-current={key===tab?'page':undefined} prefetch={false}>{label}</Link>)}</div>
        </details>
      </nav>}
      {detail && !['versions','assumptions','investments','simulation'].includes(tab) && <form className={styles.controls}>
        <input type="hidden" name="id" value={detail.id}/><input type="hidden" name="tab" value={tab}/>
        <label>Kostnadsställe<select name="center" defaultValue={search.center??''}>
          <option value="">Transport & Återvinning</option>
          {Object.entries(centers).map(([key,label])=><option key={key} value={key}>{key} · {label}</option>)}
        </select></label>
        {tab==='season'&&<label>Verksamhetsgrupp<select name="group" defaultValue={search.group??''}>
          <option value="">Alla verksamhetsgrupper</option>
          {[...new Set(detail.budget.map(line=>line.business_group))].sort((a,b)=>a.localeCompare(b,'sv')).map(group=><option key={group}>{group}</option>)}
        </select></label>}
        {tab==='season'&&<label>Ekonomisk enhet<select name="unit" defaultValue={search.unit??''}>
          <option value="">Alla ekonomiska enheter</option>
          {[...new Map(detail.budget.flatMap(line=>line.object_id?[[line.object_id,line.unit_name] as const]:[]))].sort((a,b)=>a[1].localeCompare(b[1],'sv'))
          .map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select></label>}
        {tab==='units'&&<label>Sortera på<select name="sort" defaultValue={search.sort??''}>
          <option value="">Enhetsnamn</option><option value="revenue">Högst intäkt</option><option value="cost">Högst kostnad</option>
          <option value="result">Lägst resultat</option><option value="margin">Lägst marginal</option>
        </select></label>}
        {tab!=='season'&&<label>Period<select name="month" defaultValue={search.month??''}>
          <option value="">Helår</option><option value="ytd">Stängda månader</option>
          {monthsFor(detail.fiscal_year).map(m=><option key={m.period} value={m.period}>{m.label}</option>)}
        </select></label>}
        {tab!=='season'&&<label>Interna poster<select name="direction" defaultValue={search.direction??''}>
          <option value="">Inklusive interna</option><option value="external">Exklusive interna</option><option value="internal">Endast interna</option>
        </select></label>}
        <button type="submit" className="secondary">Visa urval</button>
      </form>}
      {approvedForecastBase && <Link href={'/kpi/budget?'+new URLSearchParams({...Object.fromEntries(query),id:approvedForecastBase.id})} prefetch={false}>
        Skapa ny prognos från fastställd budget
      </Link>}
      <BudgetView tab={tab} detail={detail} search={search} query={query}/>
      {tab==='forecast' && detail?.kind==='forecast' && comparisons.length>0 && <section className="panel">
        <h2>Jämförelse med sparade versioner</h2>
        {comparisons.map(({data})=>{
          const matches=budgetMatches(detail.basis.closed_through,search);
          const other=data as BudgetDetail|null;
          if(!other)return null;
          const previous=totals(other.budget.filter(matches)).result;
          const difference=totals(detail.budget.filter(matches)).result-previous;
          return <p key={other.id}>{other.name} · resultat {finance.format(previous)}
            {' · '}{finance.format(difference)} i avvikelse för valt urval</p>;
        })}
      </section>}
    </div>
  </KpiDetailShell>;
}
