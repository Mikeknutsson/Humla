import * as XLSX from 'xlsx';
import { isNextArticleResourceExport } from './next-article-file';

import { resolveNextProjectCostCenter } from './next-project-mapping';

const columns = {
  project_number:['Projektnr','Projektnummer'],
  project_name:['Projektnamn'],
  cost_center:['Kostnadsställe nummer','Kostnadsställenummer','Kostnadsställe'],
  cost_center_name:['Kostnadsställe namn','Kostnadsställe'],
  project_manager:['Projektledare'],
  project_status:['Projektstatus'],
  project_category:['Projektkategori'],
  source_business_groups:['Verksamhetsgrupper','Verksamhetsgrupp'],
} as const;

export function readNextProjectFile(bytes:Uint8Array){
  const workbook=XLSX.read(bytes,{type:'array'});
  const seen=new Set<string>();
  for(const name of workbook.SheetNames){
    const sheet=workbook.Sheets[name];
    const [header,...rows]=XLSX.utils.sheet_to_json<string[]>(sheet,{header:1,raw:false,defval:'',blankrows:true});
    if(!header)continue;
    if(isNextArticleResourceExport(header))throw Error('Det här är Arbetsorder – Resursuppföljning. Släpp filen i den vanliga dropprutan högst upp på Dataimport för att importera NeXT-artiklar.');
    const labels=header.map(value=>String(value).trim().toLocaleLowerCase('sv'));
    const indexes=Object.fromEntries(Object.entries(columns).map(([key,names])=>[key,names.map(label=>labels.indexOf(label.toLocaleLowerCase('sv'))).find(index=>index>=0)??-1]));
    if(indexes.project_number<0||indexes.project_name<0)continue;
    if(indexes.cost_center_name===indexes.cost_center)indexes.cost_center_name=-1;
    const firstDataRow=XLSX.utils.decode_range(sheet['!ref']??'A1').s.r+2;
    const invalidCostCenterRows:number[]=[];
    const incompleteProjectRows:number[]=[];
    const projects=rows.flatMap((values,index)=>{
      if(!values.some(value=>String(value).trim()))return [];
      const project=Object.fromEntries(Object.entries(indexes).map(([key,column])=>[key,String(values[column]??'').trim()]));
      const excelRow=firstDataRow+index;
      if(!project.project_number||!project.project_name){
        incompleteProjectRows.push(excelRow);
        return [];
      }
      if(seen.has(project.project_number))throw Error(`Rad ${excelRow} har ett projektnummer som redan finns i filen.`);
      const mapped=resolveNextProjectCostCenter(project.cost_center,project.cost_center_name);
      if(mapped.status==='unmapped')invalidCostCenterRows.push(excelRow);
      project.cost_center=mapped.code;
      project.cost_center_name=mapped.name;
      project.source_cost_center=mapped.source;
      project.cost_center_status=mapped.status;
      seen.add(project.project_number);
      return [project];
    });
    if(!projects.length&&incompleteProjectRows.length)throw Error('Inga projekt med både projektnummer och projektnamn hittades.');
    if(!projects.length||projects.length>10000)throw Error('Filen måste innehålla 1–10 000 projekt.');
    return {projects,invalidCostCenterRows,incompleteProjectRows};
  }
  throw Error('Inget blad med Projektnr och Projektnamn hittades.');
}

export function nextProjectImportPreview({projects,invalidCostCenterRows,incompleteProjectRows}:ReturnType<typeof readNextProjectFile>){
  const summarize=(rows:number[])=>({count:rows.length,rows:rows.slice(0,10)});
  const groups=new Map<string,{code:string;name:string;source:string;count:number}>();
  for(const p of projects){
    const key=p.cost_center||`unknown:${p.source_cost_center}`;
    const group=groups.get(key);
    if(group)group.count++;
    else groups.set(key,{code:p.cost_center,name:p.cost_center_name,source:p.cost_center?'':p.source_cost_center,count:1});
  }
  return {rows:projects.length,preview:projects.slice(0,5),mapping:[...groups.values()].sort((a,b)=>(a.code||'zzz').localeCompare(b.code||'zzz')||b.count-a.count),
    warnings:{costCenter:summarize(invalidCostCenterRows),incomplete:summarize(incompleteProjectRows)}};
}
export type NextProjectPreview=ReturnType<typeof nextProjectImportPreview>;
