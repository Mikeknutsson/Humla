'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {ArrowDownUp, ArrowUpRight, BarChart3, ExternalLink, FolderOpen, History, Layers3, MessageSquare, Plug, ReceiptText, Recycle, Search, Send, SquarePen, Truck} from 'lucide-react';
import styles from './humla-chat.module.css';
import {previousMonth,type Evidence,type ReportCard,type SearchStatus} from '@/lib/ai/chat-answer';
type Choice={label:string;question:string};
type Message={
 role:'user'|'assistant';content:string;sources?:Evidence[];searchedAt?:string;status?:SearchStatus;
 reports?:ReportCard[]; checks?:{name:string;status:SearchStatus;source?:Evidence}[];choices?:Choice[];
};
const statusLabel:Record<SearchStatus,string>={
 found:'Underlag hittat', partial:'Delvis underlag', empty:'Inga träffar',
 unavailable:'Källan gick inte att läsa', clarify:'Förtydliga frågan',
};
const dateFormat=new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});

const examples = [
 {label:'Internöverföringar',icon:ArrowDownUp,tone:'teal',question:'Vilka rader ingår i internöverföringen KST 10 → 20 för [period]?'},
 {label:'Stena',icon:ReceiptText,tone:'blue',question:'Hur mycket är avräknat för Stena i [period] och vad inväntar avräkning?'},
 {label:'Workify',icon:BarChart3,tone:'indigo',question:'Hur skiljer sig Workify-exporten från publicerad KPI för KST 30 i [period]?'},
 {label:'Fordon',icon:Truck,tone:'slate',question:'Visa de senaste verifierade besiktningsuppgifterna för [registreringsnummer].'},
 {label:'Materialpriser',icon:Layers3,tone:'amber',question:'Vilket pris gäller för [material och täkt] i Humlas prisbank?'},
 {label:'Sortergården',icon:Recycle,tone:'green',question:'Hur många ton har vi registrerat i Årsrapport Miljöförbundet för [år], per leveranstyp?'},
 {label:'Projekt och dokument',icon:FolderOpen,tone:'violet',question:'Hitta NEXT-projekt och dokument som matchar [projektnamn eller filnamn].'},
 {label:'Filimporter',icon:History,tone:'rose',question:'Vilka filimporter kom in senast och vilka behöver granskas?'},
 {label:'API-kopplingar',icon:Plug,tone:'blue',question:'Vilka API-kopplingar har hämtat data senast och vilka hämtningar behöver följas upp?'},
];
function answerParts(m:Message){return m.content.split(/(\*\*[^*]+\*\*|\[K\d+\])/g).map((part,i)=>{if(part.startsWith('**')&&part.endsWith('**'))return <strong key={i}>{part.slice(2,-2)}</strong>;const source=m.sources?.find(s=>`[${s.key}]`===part);return source?<Link key={i} href={source.href} target="_blank" rel="noopener noreferrer" prefetch={false}>{part}</Link>:part;});}
function Report({report,draft,busy}:{report:ReportCard;draft:(question:string)=>void;busy:boolean}) {
 const {source}=report;
 return <section className={styles.report}>
  <header className={styles.reportHeader}>
   <div><h3>{source.title}</h3><span>{source.date}</span></div>
   <Link href={source.href} target="_blank" rel="noopener noreferrer" prefetch={false}>Öppna underlaget <ExternalLink size={14} aria-hidden="true"/></Link>
  </header>
  <dl className={styles.metrics}>{report.metrics.map(({label,value})=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  {report.notes.map(note=><p className={styles.note} key={note}>{note}</p>)}
  {report.rows.length>0&&<details className={styles.reportRows}><summary>{report.rowLabel}</summary>
   <div className={styles.tableScroll}><table>
    <thead><tr>{report.columns.map(column=><th key={column} scope="col">{column}</th>)}</tr></thead>
    <tbody>{report.rows.map((row,index)=><tr key={index}>{row.map((cell,column)=><td key={report.columns[column]}>
     {typeof cell==='string'?cell:<Link href={cell.href} target="_blank" rel="noopener noreferrer" prefetch={false}>{cell.text}</Link>}
    </td>)}</tr>)}</tbody>
   </table></div>
  </details>}
  {report.compare&&<button type="button" className={styles.action} disabled={busy} onClick={()=>draft(report.compare!)}>Jämför med föregående månad <ArrowUpRight size={14} aria-hidden="true"/></button>}
 </section>;
}
export function HumlaChat(){
 const [messages,setMessages]=useState<Message[]>([]),[question,setQuestion]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');const end=useRef<HTMLDivElement>(null);const input=useRef<HTMLTextAreaElement>(null);const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{if(messages.length || busy)end.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,busy]);
 function draft(template:string){
  const current=new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',timeZone:'Europe/Stockholm'}).format(new Date());
  const month=previousMonth(current) ?? current;
  const text=template.replace('[period]',month);
  const target=template.includes('[period]')?month:text.match(/\[[^\]]+\]/)?.[0];
  setQuestion(text);setError('');input.current?.focus();
  if(target)requestAnimationFrame(()=>{
    const start=text.indexOf(target);
    input.current?.setSelectionRange(start,start+target.length);
  });
 }
 async function send(){const text=question.trim();if(!text||controller.current)return;const previous=messages.slice(-14);const next:Message[]=[...previous,{role:'user',content:text}];setMessages(next);setQuestion('');setError('');setBusy(true);controller.current=new AbortController();
 try{const res=await fetch('/api/ai/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:next.map(({role,content})=>({role,content:content.slice(0,4000)}))}),signal:controller.current.signal});const body=await res.json();if(!res.ok)throw Error(body.error??'Frågan kunde inte besvaras.');setMessages([...next,{role:'assistant',content:body.answer,sources:body.sources,searchedAt:body.searchedAt,reports:body.reports,checks:body.checks,status:body.status,choices:body.choices}]);}catch(e){setError(e instanceof Error?e.message:'Frågan kunde inte besvaras.');setMessages(previous);setQuestion(text);}finally{controller.current=null;setBusy(false);}}
 const hasConversation=messages.length>0 || busy;
 const composer = (
  <form className={styles.composer} onSubmit={e=>{e.preventDefault();void send();}}><textarea ref={input} id="humla-question" aria-label="Din fråga" value={question} maxLength={4000} rows={2} disabled={busy} placeholder="Sök på en fråga, ett ordernummer eller en fil…" onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/><button type="submit" disabled={busy||!question.trim()}><Send size={18} aria-hidden="true"/>{busy?'Söker…':'Fråga'}</button></form>
 );
 return <div className={styles.page}>
  <header className={styles.header}>
   <span className={styles.brandIcon}><MessageSquare size={24} aria-hidden="true"/></span>
   <h1>Fråga Humla</h1>
   {hasConversation&&<button type="button" disabled={busy} onClick={()=>{setMessages([]);setError('');setQuestion('');}}>
    <SquarePen size={16} aria-hidden="true"/>Nytt samtal
   </button>}
  </header>
  {!hasConversation&&<div className={styles.start}>
   {composer}
   {error&&<p className={styles.error} role="alert">{error}</p>}
   <section className={styles.examples} aria-label="Exempelfrågor">
    {examples.map(({label,question,icon:Icon,tone})=>(
     <button type="button" key={label} onClick={()=>draft(question)} data-tone={tone}>
      <span className={styles.tileIcon}><Icon size={24} aria-hidden="true"/></span>
      <ArrowUpRight size={17} className={styles.tileArrow} aria-hidden="true"/>
      <span className={styles.tileLabel}>{label}</span>
     </button>
    ))}
   </section>
  </div>}
  {hasConversation&&<>
  <div className={styles.conversation} aria-live="polite" aria-busy={busy}>
 {messages.map((m,i)=><article key={i} className={m.role==='user'?styles.user:styles.assistant}>
  {m.status&&<span className={styles.status} data-status={m.status}>{statusLabel[m.status]}</span>}
  {m.reports?.map(report=><Report key={report.source.key} report={report} draft={draft} busy={busy}/>)}
  <p className={styles.answer}>{answerParts(m)}</p>
  {!!m.choices?.length&&<div className={styles.actions}>{m.choices.map(choice=>
   <button type="button" key={choice.label} className={styles.action} disabled={busy} onClick={()=>draft(choice.question)}>{choice.label}</button>
  )}</div>}
  {!!m.sources?.length&&<details className={styles.sources}>
   <summary>{m.sources.length} {m.sources.length===1?'källa':'källor'} i svaret</summary>
   {m.sources.map(s=><Link href={s.href} target="_blank" rel="noopener noreferrer" prefetch={false} key={s.key}>
    <span>[{s.key}] {s.title}</span><small>{[s.date,s.summary].filter(Boolean).join(' · ')} <ExternalLink size={13} aria-hidden="true"/></small>
   </Link>)}
  </details>}
  {!!m.checks?.length&&<details className={styles.checks} open={m.status==='partial'||m.status==='unavailable'||undefined}>
   <summary>Sökta underlag</summary><ul>{m.checks.map(({name,status,source},index)=><li key={index}>
    {source?<Link href={source.href} target="_blank" rel="noopener noreferrer" prefetch={false}>{source.title}</Link>:name}
    {source?.date&&<small> {source.date}</small>}
    <span className={styles.status} data-status={status}>{statusLabel[status]}</span>
   </li>)}</ul>
  </details>}
  {m.searchedAt&&<small>Sökt {dateFormat.format(new Date(m.searchedAt))}</small>}
 </article>)}
 {busy&&<div className={styles.pending} role="status"><Search size={18} aria-hidden="true"/>Hämtar underlag… <button className={styles.action} type="button" onClick={()=>controller.current?.abort()}>Avbryt</button></div>}<div ref={end}/></div>
 {error&&<p className={styles.error} role="alert">{error}</p>}
  {composer}
  </>}

 </div>;
}
