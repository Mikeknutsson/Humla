import 'server-only';

import type {createClient} from '@/lib/supabase/server';
import {previewNextInvoiceFile,type InvoiceRow} from './next-invoice-file';

type ProjectStatus={project_number:string;project_name:string|null;status:'linked'|'register'|'missing'|'review'};

export async function previewNextInvoiceProjects(db:Awaited<ReturnType<typeof createClient>>,tenant:string,rows:InvoiceRow[]) {
 const projectRows=new Map<string,number[]>();
 for(const row of rows){
  const numbers=projectRows.get(row.project_number)??[];
  numbers.push(row.row_number);
  projectRows.set(row.project_number,numbers);
 }
 const {data,error}=await db.rpc('hub_next_invoice_project_status_v1',{t:tenant,p_numbers:[...projectRows.keys()]});
 if(error||!data||data.length!==projectRows.size)throw new Error('Projektkopplingarna kunde inte kontrolleras. Kontrollera importbehörigheten eller läs om filen.');
 const projects=(data as ProjectStatus[]).filter(project=>project.status!=='linked').map(project=>{
  const numbers=projectRows.get(project.project_number)??[];
  return {...project,rowCount:numbers.length,rows:numbers.slice(0,6)};
 });
 return {...previewNextInvoiceFile(rows),projects};
}
