'use client';
import Link from 'next/link';
import {useEffect,useRef,useState} from 'react';
import {ArrowDownUp, ArrowUpRight, BarChart3, ExternalLink, FolderOpen, History, Layers3, MessageSquare, ReceiptText, Recycle, Search, Send, Trash2, Truck} from 'lucide-react';
import styles from './humla-chat.module.css';
type Source={key:string;title:string;href:string;date:string;summary?:string};
type Message={role:'user'|'assistant';content:string;sources?:Source[];searchedAt?:string};
const examples = [
 {label:'Internöverföringar',icon:ArrowDownUp,tone:'teal',question:'Vilka rader ingår i internöverföringen KST 10 → 20 för november 2026?'},
 {label:'Stena',icon:ReceiptText,tone:'blue',question:'Hur mycket är avräknat för Stena i november 2026 och vad återstår?'},
 {label:'Workify',icon:BarChart3,tone:'indigo',question:'Hur skiljer sig Workify-exporten från publicerad KPI för KST 30 i november 2026?'},
 {label:'Fordon',icon:Truck,tone:'slate',question:'Visa de senaste verifierade besiktningsuppgifterna för WCF22U.'},
 {label:'Materialpriser',icon:Layers3,tone:'amber',question:'Vad kostar makadam 5/8 i Kylinge per ton den 1 december 2026?'},
 {label:'Sortergården',icon:Recycle,tone:'green',question:'Hur många ton har vi registrerat i Årsrapport Miljöförbundet 2026 per leveranstyp?'},
 {label:'Projekt och dokument',icon:FolderOpen,tone:'violet',question:'Hitta NEXT-projekt och dokument som matchar Flintab.'},
 {label:'Importhistorik',icon:History,tone:'rose',question:'Vilka importer kom in senast och vilka behöver granskas?'},
];
function answerParts(m:Message){return m.content.split(/(\*\*[^*]+\*\*|\[K\d+\])/g).map((part,i)=>{if(part.startsWith('**')&&part.endsWith('**'))return <strong key={i}>{part.slice(2,-2)}</strong>;const source=m.sources?.find(s=>`[${s.key}]`===part);return source?<Link key={i} href={source.href} target="_blank" rel="noopener noreferrer" prefetch={false}>{part}</Link>:part;});}
export function HumlaChat(){
 const [messages,setMessages]=useState<Message[]>([]),[question,setQuestion]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');const end=useRef<HTMLDivElement>(null);const controller=useRef<AbortController|null>(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 useEffect(()=>{if(messages.length || busy)end.current?.scrollIntoView({behavior:'smooth',block:'end'});},[messages,busy]);
 async function send(value=question){const text=value.trim();if(!text||busy)return;const previous=messages.slice(-14);const next:Message[]=[...previous,{role:'user',content:text}];setMessages(next);setQuestion('');setError('');setBusy(true);controller.current=new AbortController();
 try{const res=await fetch('/api/ai/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({messages:next.map(({role,content})=>({role,content}))}),signal:controller.current.signal});const body=await res.json();if(!res.ok)throw Error(body.error??'Frågan kunde inte besvaras.');setMessages([...next,{role:'assistant',content:body.answer,sources:body.sources,searchedAt:body.searchedAt}]);}catch(e){setError(e instanceof Error?e.message:'Frågan kunde inte besvaras.');setMessages(previous);setQuestion(text);}finally{setBusy(false);}}
 const hasConversation=messages.length>0 || busy;
 const composer = (
  <form className={styles.composer} onSubmit={e=>{e.preventDefault();void send();}}><textarea id="humla-question" aria-label="Din fråga" value={question} maxLength={4000} rows={2} disabled={busy} placeholder="Ställ en fråga…" onChange={e=>setQuestion(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void send();}}}/><button type="submit" disabled={busy||!question.trim()}><Send size={18} aria-hidden="true"/>{busy?'Söker…':'Fråga'}</button></form>
 );
 return <div className={styles.page}>
  <header className={styles.header}>
   <span className={styles.brandIcon}><MessageSquare size={24} aria-hidden="true"/></span>
   <h1>Fråga Humla</h1>
   {hasConversation&&<button type="button" disabled={busy} onClick={()=>{setMessages([]);setError('');setQuestion('');}}>
    <Trash2 size={16} aria-hidden="true"/>Nytt samtal
   </button>}
  </header>
  {!hasConversation&&<div className={styles.start}>
   {composer}
   {error&&<p className={styles.error} role="alert">{error}</p>}
   <section className={styles.examples} aria-label="Exempelfrågor">
    {examples.map(({label,question,icon:Icon,tone})=>(
     <button type="button" key={label} onClick={()=>void send(question)} aria-label={[label,question].join(". ")} title={question} data-tone={tone}>
      <span className={styles.tileIcon}><Icon size={24} aria-hidden="true"/></span>
      <ArrowUpRight size={17} className={styles.tileArrow} aria-hidden="true"/>
      <span className={styles.tileLabel}>{label}</span>
     </button>
    ))}
   </section>
  </div>}
  {hasConversation&&<>
  <div className={styles.conversation} aria-live="polite" aria-busy={busy}>
 {messages.map((m,i)=><article key={i} className={m.role==='user'?styles.user:styles.assistant}><strong>{m.role==='user'?'Du':'Humla'}</strong><p className={styles.answer}>{answerParts(m)}</p>{m.sources?.length? <div className={styles.sources}><h3>Underlag bakom svaret</h3>{m.sources.map(s=><Link href={s.href} target="_blank" rel="noopener noreferrer" prefetch={false} key={s.key}><span>[{s.key}] {s.title}</span><small>{[s.date,s.summary].filter(Boolean).join(' · ')} <ExternalLink size={13}/></small></Link>)}</div>:null}{m.searchedAt&&<small>Sökt {new Date(m.searchedAt).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'})}</small>}</article>)}
 {busy&&<div className={styles.pending} role="status"><Search size={18} aria-hidden="true"/>Söker…</div>}<div ref={end}/></div>
 {error&&<p className={styles.error} role="alert">{error}</p>}
  {composer}
  </>}

 </div>;
}
