'use client';
import {useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import styles from '../workshop-stock.module.css';

export type IssueItem={sku:string;label:string;unit:string;quantity:number;warehouse:'4202'|'3032'|null};
const centers=[['10','Entreprenad'],['20','Sortergården'],['30','Transport'],['40','Verkstad'],
 ['50','Fastigheter'],['60','Skåne'],['70','Maskin'],['90','Övrigt']];
const number=new Intl.NumberFormat('sv-SE',{maximumFractionDigits:3});

export function WorkshopIssueForm({items}:{items:IssueItem[]}){
 const router=useRouter();
 const [query,setQuery]=useState('');
 const [sku,setSku]=useState('');
 const [quantity,setQuantity]=useState('1');
 const [center,setCenter]=useState('');
 const [recipient,setRecipient]=useState('');
 const [order,setOrder]=useState('');
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState<{error:boolean;text:string}|null>(null);
 const pending=useRef<{body:string;id:string}|null>(null);
 const selected=items.find(item=>item.sku===sku);
 const search=query.trim().toLocaleLowerCase('sv-SE');
 const results=items.filter(item=>(item.sku+' '+item.label).toLocaleLowerCase('sv-SE').includes(search));
 const groups=[['4202','Verkstadslager'],['3032','Olja & fett'],[null,'Lagerplats saknas']] as const;

 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!selected||busy)return;
  const inputs={sku,quantity,center,recipient,order};
  const body=JSON.stringify(inputs);
  const id=pending.current?.body===body?pending.current.id:crypto.randomUUID();
  pending.current={body,id};
  setBusy(true);setMessage(null);
  try{
   const response=await fetch('/api/kpi/workshop-stock-issue',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({...inputs,id})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??'Uttaget kunde inte registreras.');
   pending.current=null;
   setMessage({error:false,text:quantity+' '+selected.unit+' '+selected.label+' registrerat på KST '+center+'.'});
   setQuery('');setSku('');setQuantity('1');
   router.refresh();
  }catch(error){setMessage({error:true,text:error instanceof Error?error.message:'Uttaget kunde inte registreras.'});}
  finally{setBusy(false);}
 }

 if(!items.length)return <p>Det finns inga artiklar med saldo. Lagret behöver en inventering eller inleverans.</p>;
 return <form className={styles.issueForm} onSubmit={submit} aria-busy={busy}>
  <fieldset disabled={busy}>
   <label>Sök artikel <input type="search" value={query} onChange={event=>{setQuery(event.target.value);setSku('');}} placeholder="Namn eller artikelnummer"/></label>
   <label>Välj artikel <select required value={sku} onChange={event=>{setSku(event.target.value);setQuantity('1');}}>
    <option value="">{results.length?'Välj artikel':'Ingen artikel matchar'}</option>
    {groups.map(([group,label])=>results.some(item=>item.warehouse===group)&&<optgroup key={label} label={label}>
     {results.filter(item=>item.warehouse===group).map(item=><option key={item.sku} value={item.sku}>
      {item.label} · {item.sku} · {number.format(item.quantity)} {item.unit} i lager
     </option>)}
    </optgroup>)}
   </select></label>
   <label>Antal{selected?' i '+selected.unit:''} <input type="number" inputMode="decimal" min={0.001} max={selected?.quantity} step={0.001} required value={quantity} onChange={event=>setQuantity(event.target.value)}/></label>
   <label>Vilket kostnadsställe gäller jobbet? <select required value={center} onChange={event=>setCenter(event.target.value)}>
    <option value="">Välj mottagare</option>{centers.map(([id,label])=><option key={id} value={id}>{id} · {label}</option>)}
   </select></label>
   <label>Registreringsnummer eller NeXT-projekt <input maxLength={64} required={!!center&&center!=='40'} value={recipient} onChange={event=>setRecipient(event.target.value)}/></label>
   <label>Arbetsordernummer <input maxLength={75} required={center==='40'&&!recipient.trim()} value={order} onChange={event=>setOrder(event.target.value)}/></label>
   <button className="primary" type="submit" disabled={!selected}>{busy?'Registrerar…':'Registrera uttag'}</button>
  </fieldset>
  {message&&<p role={message.error?'alert':'status'}>{message.text}</p>}
 </form>;
}
