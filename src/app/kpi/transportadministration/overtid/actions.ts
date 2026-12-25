'use server';

import {redirect} from 'next/navigation';
import {revalidatePath} from 'next/cache';
import {parseImportFile} from '@/lib/kpi/parser';
import {overtimeAccess} from './access';
import {validGravelDate} from '@/lib/hub/gravel-report/report';
import {overtimePath} from '@/lib/kpi/transport-paths';

function minutes(value:string){
 const text=value.trim().replace(',','.');
 if(!/^\d{1,2}(?:\.\d{1,4})?$/.test(text)||Number(text)>24)throw new Error('Ange faktiskt arbetad övertid i timmar, mellan 0 och 24 per dag.');
 return Math.round(Number(text)*60);
}

export async function saveOvertime(form:FormData) {
 const result=await overtimeAccess();
 if(!result)redirect('/kpi/login');
 const {db,tenant}=result;
 const field=(key:string)=>String(form.get(key)??'').trim();
 const until=field('until');
 const mode=field('mode');
 let feedback:string;
 let failed=false;
 try{
  if(!validGravelDate(until))throw new Error('Ogiltigt uppföljningsdatum.');
  if(mode==='rule'){
   const hours=(key:string)=>field(key)===''?null:Number(field(key));
   const response=await db.rpc('hub_transport_overtime_save_rule',{t:tenant,p_year:Number(until.slice(0,4)),
    p_agreement:field('agreement'),p_year_hours:hours('year_hours'),p_month_hours:hours('month_hours'),p_rolling_hours:hours('rolling_hours')});
   if(response.error)throw new Error(response.error.code==='22023'?response.error.message:'Avtalsgränserna kunde inte sparas.');
   feedback='Avtalsgränserna sparades.';
  }else if(mode==='manual'||mode==='import'){
   let rows;
   if(mode==='manual'){
    const date=field('date'),person=field('person');
    if(!validGravelDate(date)||!/^[a-f0-9-]{36}$/i.test(person))throw new Error('Välj en person och ett giltigt arbetsdatum.');
    rows=[{work_date:date,person_id:person,minutes:minutes(field('hours'))}];
   }else{
    const file=form.get('file');
    if(!(file instanceof File)||!/\.(xlsx?|csv)$/i.test(file.name)||file.size>900_000)throw new Error('Välj en Excel- eller CSV-fil på högst 900 kB.');
    const table=await parseImportFile(file);
    const headers=new Map(table.headers.map(header=>[header.trim().toLocaleLowerCase('sv-SE'),header]));
    const number=headers.get('anställningsnummer')??headers.get('anställningsnr');
    const date=headers.get('arbetsdatum')??headers.get('datum');
    const overtime=headers.get('övertid timmar')??headers.get('övertid (tim)')??headers.get('övertidstimmar');
    if(!number||!date||!overtime)throw new Error('Filen behöver kolumnerna Anställningsnummer, Arbetsdatum och Övertid timmar.');
    rows=table.rows.map((row,index)=>{
     if(!validGravelDate(row[date])||!row[number])throw new Error(`Datarad ${index+1} behöver anställningsnummer och arbetsdatum i format ÅÅÅÅ-MM-DD.`);
     try{return {employee_number:row[number],work_date:row[date],minutes:minutes(row[overtime]??''),line:index+1};}
     catch{throw new Error(`Datarad ${index+1} har ogiltiga övertidstimmar.`);}
    });
   }
   const response=await db.rpc('hub_transport_overtime_save_days',{t:tenant,p_rows:rows,p_manual:mode==='manual'});
   if(response.error)throw new Error(response.error.code==='22023'?response.error.message:'Dagsraderna kunde inte sparas.');
   feedback=response.data===0?'Alla inskickade värden var redan registrerade.':`Sparade dagsrader · ${response.data}`;
  }else throw new Error('Ogiltig åtgärd.');
 }catch(error){failed=true;feedback=error instanceof Error?error.message:'Underlaget kunde inte sparas.';}
 revalidatePath(overtimePath);
 redirect(overtimePath+'?'+new URLSearchParams({until,[failed?'error':'notice']:feedback}));
}
