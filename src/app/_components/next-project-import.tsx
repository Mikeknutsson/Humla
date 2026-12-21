'use client';

import Link from 'next/link';
import {useState} from 'react';
import {requestImport} from '@/lib/kpi/import-request';

import type {NextProjectPreview} from '@/lib/kpi/next-project-file';
type RowWarnings = {count:number;rows:number[]};


function rowNumbers(warning:RowWarnings){
  return `Excelrad${warning.rows.length===1?'':'er'} ${warning.rows.join(', ')}${warning.count>warning.rows.length?', …':'.'}`;
}

export function NextProjectImport({initial,onBusyChange}:{initial?:{file:File;preview:NextProjectPreview};onBusyChange?:(busy:boolean)=>void}={}){
  const [file,setFile]=useState<File|null>(initial?.file??null);
  const [preview,setPreview]=useState<NextProjectPreview|null>(initial?.preview??null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');

  async function run(mode:'preview'|'import',selected=file){
    if(!selected||busy)return;
    setBusy(true);onBusyChange?.(true);setError('');setMessage('');
    if(mode==='preview')setPreview(null);
    const form=new FormData();
    form.set('file',selected);form.set('mode',mode);
    try {
      const result=await requestImport('/api/kpi/next-projects',form,{readOnly:mode==='preview'});
      if(mode==='preview')setPreview(result);
      else {
        setPreview(null);
        const costCenter=result.warnings?.costCenter?.count;
        const incomplete=result.warnings?.incomplete?.count;
        const warning=costCenter?` Kostnadsställe behöver granskas på ${costCenter} rader.`:'';
        const skipped=incomplete?` ${incomplete} ${incomplete===1?'ofullständig rad':'ofullständiga rader'} hoppades över.`:'';
        setMessage(result.duplicate?`Filen finns redan i importhistoriken.${result.repairedCenters? ` ${result.repairedCenters} tidigare saknade kostnadsställen kompletterades.`:''}${warning}`:`${result.rows} projekt har lästs in i projektregistret.${warning}${skipped}`);
      }
    } catch (failure) {
      setError(failure instanceof Error?failure.message:'Projektfilen kunde inte läsas.');
    } finally {
      setBusy(false);onBusyChange?.(false);
    }
  }
  return <section className="panel">
    <h2>Importera projekt från NeXT</h2>
    <p>Släpp Excel-exporten Projektöversikt från NeXT. Befintliga projekt uppdateras efter projektnummer. Projekt som saknas i filen behålls.</p>
    <fieldset disabled={busy} style={{border:0,padding:0,minWidth:0}}>
      {!initial&&<label className={`dropzone ${file?'has-file':''}`} onDragOver={event=>event.preventDefault()} onDrop={event=>{
        event.preventDefault();const selected=event.dataTransfer.files[0];if(selected&&!busy){setFile(selected);void run('preview',selected);}
      }}><input type="file" accept=".xlsx,.xls" onChange={event=>{
        const selected=event.target.files?.[0]??null;setFile(selected);setPreview(null);setMessage('');setError('');if(selected)void run('preview',selected);
      }}/><strong>{file?.name??'Dra in projektöversikten eller klicka för att välja'}</strong><span>Excel · Max 4 MB</span></label>}
      {initial&&<p>Identifierat som <strong>Projektöversikt – NeXT</strong> · {file?.name}</p>}
      {file&&!preview&&!message&&<button type="button" className="secondary" onClick={()=>void run('preview')}>Förhandsgranska</button>}
      {preview&&<>
        <p>{preview.rows} projekt hittades. Här visas fördelningen från filen och de första {preview.preview.length} projekten.</p>
        {!!preview.warnings?.incomplete.count&&<p role="status">
          {preview.warnings.incomplete.count===1?'En rad saknar projektnummer eller projektnamn och hoppas över.':`${preview.warnings.incomplete.count} rader saknar projektnummer eller projektnamn och hoppas över.`}
          {' '}{rowNumbers(preview.warnings.incomplete)}
        </p>}
        {!!preview.warnings?.costCenter.count&&<p role="status">
          {preview.warnings.costCenter.count===1?'En rad har ett kostnadsställe som inte kunnat mappas säkert.':`${preview.warnings.costCenter.count} rader har kostnadsställen som inte kunnat mappas säkert.`}
          {' '}{rowNumbers(preview.warnings.costCenter)}
          {' '}Projekten kan importeras. Befintliga kostnadsställen behålls och nya projekt får inget kostnadsställe på dessa rader.
        </p>}
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Kostnadsställe i projektregistret</th><th scope="col">Projekt</th></tr></thead>
          <tbody>{preview.mapping.map(group=><tr key={group.code||`unknown:${group.source}`}><td>{group.code?`${group.code} – ${group.name}`:group.source?`Granska: ${group.source}`:'Saknas i filen'}</td><td>{group.count}</td></tr>)}</tbody>
        </table></div>
        <p>Detta är källans kostnadsställen. Befintliga daterade KPI-klassificeringar och internöverföringar ändras inte av projektimporten. <Link prefetch={false} href="/kpi/projekt?register=1">Visa projektregistret</Link>.</p>
        <div className="table-wrap"><table className="data-table">
          <thead><tr><th scope="col">Projektnr</th><th scope="col">Projektnamn</th><th scope="col">Kostnadsställe</th><th scope="col">Verksamhetsgrupper i filen</th></tr></thead>
          <tbody>{preview.preview.map(project=><tr key={project.project_number}><td>{project.project_number}</td>
            <td>{project.project_name}</td><td>{project.cost_center?`${project.cost_center} – ${project.cost_center_name}`:project.source_cost_center?`Granska: ${project.source_cost_center}`:'–'}</td><td>{project.source_business_groups||'–'}</td></tr>)}</tbody>
        </table></div>
        <button type="button" className="primary" onClick={()=>void run('import')}>Importera {preview.rows} projekt</button>
      </>}
    </fieldset>
    {busy&&<p role="status">Bearbetar projektfilen…</p>}
    {error&&<p role="alert">{error}</p>}
    {message&&<p role="status">{message} <Link prefetch={false} href="/kpi?view=importhistorik&history_kind=next_projects">Visa projektimporter</Link></p>}
  </section>;
}
