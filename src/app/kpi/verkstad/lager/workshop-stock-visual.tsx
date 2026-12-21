import Link from 'next/link';
import styles from './workshop-stock.module.css';

export type Warehouse='4202'|'3032'|null;
type Item={warehouse:Warehouse;quantity:number;value:number};
type Props={
 items:Item[];
 monthly:{receipt:number|null;issue:number|null;count:number|null};
 centers:{center:string|null;value:number}[];
 canIssue:boolean;
};
const kronor=new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK',maximumFractionDigits:0});
const money=(value:number|null)=>value===null?'—':kronor.format(value);
const names:Record<string,string>={'10':'Entreprenad','20':'Sortergården','30':'Transport','40':'Verkstad','50':'Fastigheter','60':'Skåne','70':'Maskin','90':'Övrigt'};
export const warehouses=[
 ['4202','Verkstadslager','parts'],['3032','Olja & fett','fluid'],[null,'Lagerplats saknas','unknown'],
] as const;

export function WorkshopStockVisual({items,monthly,centers,canIssue}:Props){
 const total=items.length?items.reduce((sum,item)=>sum+item.value,0):null;
 const maximum=Math.max(0,...centers.map(row=>row.value));
 return <section className={styles.overview} aria-label="Lageröversikt">
  <div className={styles.hero}>
   <div><h3>Totalt lagervärde</h3><strong>{total===null?'Inventering saknas':money(total)}</strong></div>
   {canIssue&&<Link className={styles.launch} prefetch={false} href="/kpi/verkstad/lager/uttag">Registrera uttag →</Link>}
  </div>
  <div className={styles.warehouses}>
   {warehouses.map(([id,label,tone])=>{
    const rows=items.filter(item=>item.warehouse===id);
    if(!id&&!rows.length)return null;
    const value=rows.length?rows.reduce((sum,item)=>sum+item.value,0):null;
    const live=rows.filter(item=>item.quantity>0).length;
    return <article className={styles.warehouse} data-tone={tone} key={label}>
     <h3>{label} {id&&<small>{id}</small>}</h3><strong>{money(value)}</strong>
     <span>{live} artiklar med saldo{rows.length>live?' · '+(rows.length-live)+' utan saldo':''}</span>
    </article>;
   })}
  </div>
  <div className={styles.flow}>
   <div data-flow="receipt"><span>Inlevererat denna månad</span><strong>{money(monthly.receipt)}</strong></div>
   <div data-flow="issue"><span>Uttaget denna månad</span><strong>{money(monthly.issue)}</strong></div>
   <div data-flow="count"><span>Inventeringsjustering</span><strong>{money(monthly.count)}</strong></div>
  </div>
  <section className={styles.allocation}>
   <h3>Materialuttag per mottagande KST denna månad</h3>
   {centers.length===0?<p>Inga lageruttag har registrerats den här månaden.</p>:<ul>
    {centers.map(({center,value})=><li key={center??'unknown'}>
     <div><span>{center?center+' · '+(names[center]??'Kostnadsställe'):'Kostnadsställe saknas'}</span><strong>{money(value)}</strong></div>
     <div className={styles.track} aria-hidden="true"><div style={{width:maximum>0?Math.max(0,value/maximum*100)+'%':'0%'}}/></div>
    </li>)}
   </ul>}
  </section>
 </section>;
}
