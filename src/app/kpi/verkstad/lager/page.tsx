import {randomUUID} from 'node:crypto';
import Link from 'next/link';
import {Suspense} from 'react';
import {WorkshopStockVisual,warehouses,type Warehouse} from './workshop-stock-visual';
import styles from './workshop-stock.module.css';
import {WorkshopPurchaseImport} from './workshop-purchase-import';
import {WorkshopNextSales} from './workshop-next-sales';
import {redirect} from 'next/navigation';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {reviewAccess} from '@/lib/hub/review-access';

export const dynamic='force-dynamic';
const path='/kpi/verkstad/lager';
const units=['st','liter','kg','m'];
const centerOptions=[
 ['10','Entreprenad'],['20','Sortergården'],['30','Transport'],['40','Verkstad'],
 ['50','Fastigheter'],['60','Skåne'],['70','Maskin'],['90','Övrigt'],
];
const kinds={receipt:'Inleverans',issue:'Uttag',count:'Inventering'};
type Kind=keyof typeof kinds;
type Item={sku:string;label:string;unit:string;quantity:number;value:number;warehouse:Warehouse};
type Movement={id:string;sku:string;kind:Kind;quantity:number;value:number;reference:string;created_at:string;center:string|null;recipient:string|null;recipient_ref:string|null};
type Stock={can_edit:boolean;can_issue:boolean;issue_members:{id:string;name:string|null;allowed:boolean}[];issues_by_center:{center:string|null;value:number}[];items:Item[];movements:Movement[];total_value:number|null;monthly:Record<Kind,number|null>};
const kronor=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:2});
const amount=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});
const date=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
const notices:Record<string,string>={
 saved:'Lagerhändelsen är registrerad.',
 settings:'Lagerinställningen sparades.',
 invalid:'Kontrollera artikelkod, enhet, antal och referens. En registrerad artikel behåller sin enhet.',
 recipient:'Ange ett entydigt NeXT-projektnummer eller registreringsnummer för mottagaren.',
 missing:'Artikelkoden saknas. Registrera artikeln genom inleverans eller inventering först.',
 shortage:'Uttaget överstiger lagersaldot.',
 valuation:'Ange anskaffningsvärde per enhet när lagret ökar.',
 denied:'Du saknar rätt att registrera lagerhändelser.',
 error:'Lagerhändelsen kunde inte registreras. Kontrollera historiken innan du försöker igen.',
};
const errors:Record<string,string>={'22023':'invalid',P0002:'recipient',P0003:'missing',P0004:'shortage',P0005:'valuation','42501':'denied'};

async function postStock(form:FormData) {
 'use server';
 const access=await reviewAccess();
 if(!access)redirect(path+'?status=denied');
 const field=(key:string)=>String(form.get(key)??'').trim();
 const decimal=(key:string)=>{
  const raw=field(key).replace(',','.');
  return raw&&/^\d{1,8}(?:\.\d{1,4})?$/.test(raw)?Number(raw):null;
 };
 const kind=field('kind'),id=field('request_id'),qty=decimal('quantity'),cost=decimal('unit_cost');
 if(!Object.hasOwn(kinds,kind)||!(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))||
  qty===null||(field('unit_cost')&&cost===null)||field('recipient_ref').length>64)redirect(path+'?status=invalid');
 const {error}=await access.db.rpc('hub_workshop_stock_post_v1',{
  p_tenant_id:access.tenantId,p_request_id:id,p_kind:kind,p_sku:field('sku'),p_label:field('label')||null,
  p_unit:field('unit')||null,p_quantity:qty,p_unit_cost:cost,p_recipient_center:field('center')||null,
  p_recipient_ref:field('recipient_ref')||null,p_reference:field('reference'),
 });
 redirect(path+'?status='+(error?errors[error.code]??'error':'saved'));
}

async function saveStockSettings(form:FormData){
 'use server';
 const access=await reviewAccess();
 if(!access)redirect(path+'?status=denied');
 const field=(key:string)=>String(form.get(key)??'').trim();
 const member=field('member'),sku=field('sku');
 const {error}=member?await access.db.rpc('hub_workshop_stock_set_issue_access_v1',{
  t:access.tenantId,p_user:member,p_allowed:field('allowed')==='yes',
 }):await access.db.rpc('hub_workshop_stock_warehouse_v1',{
  t:access.tenantId,p_sku:sku,p_warehouse:field('warehouse')||null,
 });
 redirect(path+'?status='+(error?errors[error.code]??'error':'settings')+'#lagerinstallningar');
}

function StockForm({kind}:{kind:Kind}) {
 return <details>
  <summary>{kinds[kind]}</summary>
  <form className="period-form" action={postStock}>
   <input type="hidden" name="request_id" value={randomUUID()}/>
   <input type="hidden" name="kind" value={kind}/>
   <label>Artikelkod <input name="sku" list="workshop-stock-skus" required maxLength={40}/></label>
   {kind!=='issue'&&<>
    <label>Namn för ny artikel <input name="label" maxLength={100}/></label>
    <label>Enhet för ny artikel <select name="unit" defaultValue=""><option value="">Befintlig enhet</option>{units.map(unit=><option key={unit}>{unit}</option>)}</select></label>
   </>}
   <label>{kind==='count'?'Räknat antal':'Antal'} <input name="quantity" type="number" step="0.001" min={kind==='count'?0:0.001} max={1000000} required/></label>
   {kind!=='issue'&&<label>Anskaffningsvärde per enhet, kr <input name="unit_cost" type="number" step="0.0001" min={0} max={1000000} required={kind==='receipt'}/></label>}
   {kind==='issue'&&<>
    <label>Mottagande KST <select name="center" defaultValue="40">{centerOptions.map(([code,label])=><option key={code} value={code}>{code} – {label}</option>)}</select></label>
    <label>NeXT-projekt eller regnr <input name="recipient_ref" maxLength={64}/></label>
   </>}
   <label>{kind==='receipt'?'Faktura eller följesedel':kind==='issue'?'Arbetsorder eller uttagsreferens':'Inventeringsreferens'} <input name="reference" required maxLength={150}/></label>
   <button type="submit" className="primary">Registrera</button>
  </form>
 </details>;
}

export default async function WorkshopStock({searchParams}:{searchParams:Promise<{status?:string;sales_from?:string;sales_to?:string;sales_page?:string}>}) {
 const access=await reviewAccess();
 if(!access)return <main className="content"><p>Åtkomst till lagret saknas.</p></main>;
 const query=await searchParams;
 const {status}=query;
 const response=await access.db.rpc('hub_workshop_stock_report_v1',{p_tenant_id:access.tenantId}).abortSignal(AbortSignal.timeout(8000));
 const stock=response.error?null:response.data as Stock|null;
 return <KpiDetailShell title="Verkstadslager" breadcrumb="Humla Dashboard / Verkstad / Lager" query="cost_center=40">
  <div className="content">
   <section className="panel">
    <div className="panel-head"><div><h2>Verkstadslager · KST 40</h2><p>4202 Lager Verkstad och 3032 Lager Olja &amp; Fett är NeXT:s ekonomiprojekt. Lagervärdet här bygger på registrerade lagerhändelser i Humla.</p></div><Link prefetch={false} href="/kpi/verkstad">Verkstaden</Link></div>
    <p>Intern lageruppföljning med vägt genomsnitt. Lagerhändelserna bokförs inte automatiskt i Fortnox eller NeXT.</p>
    {status&&Object.hasOwn(notices,status)&&<p role={status==='saved'||status==='settings'?'status':'alert'}>{notices[status]}</p>}
    {!stock?<p role="alert">Lagret kunde inte hämtas. Försök igen.</p>:<>
     <WorkshopStockVisual items={stock.items} monthly={stock.monthly} centers={stock.issues_by_center} canIssue={stock.can_issue}/>
     {stock.can_edit&&<>
      <p>Starta med inventering och anskaffningsvärde. Vid uttag till annan avdelning behövs ett matchat projekt eller fordon.</p>
      <datalist id="workshop-stock-skus">{stock.items.map(item=><option value={item.sku} key={item.sku}>{item.label}</option>)}</datalist>
      <StockForm kind="count"/><StockForm kind="receipt"/>
      <details className={styles.settings} id="lagerinstallningar" open={status==='settings'}>
       <summary>Lagerplatser och behörighet för mekaniker</summary>
       <p>Ge valda konton åtkomst till sidan för uttag. De ser tillgängligt antal och registrerar uttag, medan lageransvarig hanterar priser, lagerplatser och inköp.</p>
       <Link href="/kpi/verkstad/lager/uttag" prefetch={false}>Öppna mekanikernas sida</Link>
       {stock.issue_members.map(member=><form key={member.id} action={saveStockSettings}>
        <input type="hidden" name="member" value={member.id}/>
        <input type="hidden" name="allowed" value={member.allowed?'no':'yes'}/>
        <span>{member.name||'Medlem'} · {member.allowed?'Har åtkomst':'Saknar åtkomst'}</span>
        <button className="secondary" type="submit">{member.allowed?'Stäng av uttag':'Tillåt uttag'}</button>
       </form>)}
      </details>
     </>}
    </>}
   </section>
   {stock?.can_edit&&<WorkshopPurchaseImport/>}
   <Suspense fallback={<section className="panel" role="status">Hämtar lagerförsäljning från NeXT…</section>}>
    <WorkshopNextSales access={access} query={query}/>
   </Suspense>
   {stock&&<section className="panel">
    <h2>Artiklar och saldo</h2>
    {!stock.items.length?<p>Lagret får sitt första saldo när startinventeringen registreras.</p>:<div className="table-wrap"><table>
     <thead><tr><th>Artikelkod</th><th>Namn</th><th>Lagerplats</th><th>Saldo</th><th>Värde per enhet</th><th>Lagervärde</th></tr></thead>
     <tbody>{stock.items.map(item=><tr key={item.sku}><th scope="row">{item.sku}</th><td>{item.label}</td><td>{stock.can_edit?<form className={styles.issueForm} action={saveStockSettings}>
      <input type="hidden" name="sku" value={item.sku}/>
      <select aria-label={'Lagerplats för '+item.label} name="warehouse" defaultValue={item.warehouse??''}>
       <option value="">Lagerplats saknas</option>
       {warehouses.flatMap(([id,label])=>id?[<option key={id} value={id}>{id} · {label}</option>]:[])}
      </select>{' '}<button className="secondary" type="submit">Spara</button>
     </form>:warehouses.find(([id])=>id===item.warehouse)?.[1]}</td><td>{amount.format(item.quantity)} {item.unit}</td><td>{item.quantity>0?kronor.format(item.value/item.quantity):'–'}</td><td>{kronor.format(item.value)}</td></tr>)}</tbody>
    </table></div>}
   </section>}
   {stock&&<section className="panel">
    <h2>Senaste lagerhändelserna</h2>
    {!stock.movements.length?<p>Det finns inga lagerhändelser ännu.</p>:<div className="table-wrap"><table>
     <thead><tr><th>Tid</th><th>Artikel</th><th>Händelse</th><th>Antal ±</th><th>Värde ±</th><th>Mottagare</th><th>Referens</th></tr></thead>
     <tbody>{stock.movements.map(entry=><tr key={entry.id}><td>{date.format(new Date(entry.created_at))}</td><th scope="row">{entry.sku}</th><td>{kinds[entry.kind]}</td><td>{amount.format(entry.quantity)}</td><td>{kronor.format(entry.value)}</td><td>{[entry.center&&'KST '+entry.center,entry.recipient??entry.recipient_ref].filter(Boolean).join(' · ')||'–'}</td><td>{entry.reference}</td></tr>)}</tbody>
    </table></div>}
   </section>}
  </div>
 </KpiDetailShell>;
}
