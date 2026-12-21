'use client';

import {useEffect, useRef, useState} from 'react';
import {FileText} from 'lucide-react';
import type {Partner} from './weekly-types';
import styles from './pdf-row-button.module.css';

type Target = {partner: Partner; reference: string; day: string; registration: string | null; invoice?: string | null};
type Preview = {url:string; filename:string; page:number};

function PdfPreview({target, close}:{target:Target;close:()=>void}) {
 const dialog = useRef<HTMLDialogElement>(null);
 const [preview,setPreview] = useState<Preview|null>(null);
 const [error,setError] = useState('');
 const {partner,reference,day,registration,invoice} = target;
 useEffect(() => {
  dialog.current?.showModal();
  const controller = new AbortController();
  const params = new URLSearchParams({partner,reference,day});
  if (registration) params.set('registration',registration);
  if (invoice) params.set('invoice',invoice);
  let objectUrl: string | undefined;
  async function load() {
   try {
    const response = await fetch('/api/kpi/settlement-pdf-row?' + params,{signal:controller.signal});
    if (!response.ok) {
     const issue = await response.json().catch(() => null);
     throw Error(issue?.error ?? 'PDF-filen kunde inte öppnas.');
    }
    const filename = decodeURIComponent(response.headers.get('X-Humla-Pdf-Name') ?? 'Avräkning.pdf');
    const page = Number(response.headers.get('X-Humla-Pdf-Page'));
    const bytes = await response.blob();
    if (controller.signal.aborted) return;
    objectUrl = URL.createObjectURL(bytes);
    setPreview({url:objectUrl,filename,page});
   } catch (issue) {
    if (!controller.signal.aborted) setError(issue instanceof Error ? issue.message : 'PDF-filen kunde inte öppnas.');
   }
  }
  void load();
  return () => {
   controller.abort();
   if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
 },[partner,reference,day,registration,invoice]);
 const src = preview ? preview.url + (preview.page ? '#page=' + preview.page : '') : '';
 return <dialog ref={dialog} onClose={close} className={styles.dialog} aria-label={`PDF-underlag för ${reference}`}>
  <header className={styles.header}>
   <div><h2>PDF-underlag · {reference}</h2><p>{day}{registration && ' · ' + registration}</p></div>
   {preview && <a className="secondary" href={src} target="_blank" rel="noopener noreferrer">Öppna i ny flik</a>}
   <button type="button" className="secondary" onClick={() => dialog.current?.close()}>Stäng PDF</button>
  </header>
  {error ? <p className={styles.status} role="alert">{error}</p> : preview ? <>
   <p role="status" className={styles.status}>{preview.filename} · {preview.page
    ? `Markerad körning på sida ${preview.page}` : 'Original-PDF öppnad. Radens position kunde inte verifieras.'}</p>
   <iframe className={styles.preview} src={src} title={preview.filename}/>
  </> : <p className={styles.status} role="status">Hämtar och letar upp körningen i PDF-filen…</p>}
 </dialog>;
}

export default function PdfRowButton({label='Visa rad i PDF',...target}:Target & {label?:string}) {
 const [open,setOpen] = useState(false);
 const button = useRef<HTMLButtonElement>(null);
 return <>
  <button ref={button} type="button" className={styles.open} aria-haspopup="dialog"
   aria-label={`Visa rad ${target.reference} i PDF`} onClick={() => setOpen(true)}>
   <FileText size={15} aria-hidden="true"/>{label}
  </button>
  {open && <PdfPreview target={target} close={() => {setOpen(false); button.current?.focus();}}/>}
 </>;
}
