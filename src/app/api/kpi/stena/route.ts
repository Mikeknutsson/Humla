import {transportWorkspaceAccess} from '@/lib/hub/transport-workspace-access';
import {queueImportedKpiData} from '@/lib/kpi/import-publication';
import {createHash} from 'node:crypto';
import {createClient} from '@/lib/supabase/server';
import {stenaWorkbook,normalizeStena,detectStenaWorkbook,suggestStenaMapping,stenaSheetKind} from '@/lib/hub/stena-import';
export const runtime='nodejs';export const maxDuration=120;
export async function POST(request:Request){
 const requestId=request.headers.get('x-humla-import-request');
 console.info('[import-request]',{route:new URL(request.url).pathname,requestId:requestId&&/^[a-f0-9-]{36}$/i.test(requestId)?requestId:null});
 if(request.headers.get('origin')!==new URL(request.url).origin)return Response.json({error:'Ogiltigt ursprung'},{status:403});
 const db=await createClient();const {data:{user}}=await db.auth.getUser();if(!user)return Response.json({error:'Logga in först'},{status:401});
 const {data:member}=await db.from('hub_tenant_members').select('tenant_id').eq('user_id',user.id).eq('status','active').maybeSingle();
 if(!member)return Response.json({error:'Aktiv arbetsyta saknas'},{status:403});
 const [{data:allowed},transportOnly]=await Promise.all([db.rpc('hub_can_manage_transport',{p_tenant_id:member.tenant_id}),transportWorkspaceAccess(db,member.tenant_id)]);if(!allowed)return Response.json({error:'Importbehörighet saknas'},{status:403});
 try{
 const form=await request.formData(),file=form.get('file'),action=String(form.get('action')??'columns');
 if(!(file instanceof File)||! /\.xlsx?$/i.test(file.name)||file.size>3*1024*1024)throw Error('Välj en Excel-fil (.xls eller .xlsx), max 3 MB');
 if(!['columns','preview','import'].includes(action))throw Error('Ogiltig åtgärd');
 const bytes=new Uint8Array(await file.arrayBuffer());
 const detection=action==='columns'&&!form.get('sheet')?detectStenaWorkbook(bytes):null;
 const header=detection?.header??Number(form.get('header')??1);
 const table=stenaWorkbook(bytes,detection?.sheet??String(form.get('sheet')??''),header);
 const detectedKind=stenaSheetKind(table.sheet,table.headers);
 if(action==='columns')return Response.json({headers:table.headers,sheet:table.sheet,sheets:table.sheets,totalRows:table.rows.length,header,detectedKind,suggestedMapping:suggestStenaMapping(table.headers)});
 const mapping=JSON.parse(String(form.get('mapping')??'{}'));if(!mapping||Array.isArray(mapping)||typeof mapping!=='object'||Object.values(mapping).some(v=>typeof v!=='string'))throw Error('Ogiltig kolumnmappning');
 const kind=String(form.get('kind')??'');
 if(detectedKind&&kind!==detectedKind)throw Error(detectedKind==='settled'?'Det valda bladet är Avräknade transporter. Välj rätt underlagstyp.':'Det valda bladet är Historik. Välj rätt underlagstyp.');
 if(kind==='settled'&&!mapping.invoice_number){
  const suggested=suggestStenaMapping(table.headers).invoice_number;
  if(suggested)mapping.invoice_number=suggested;
 }
 const rows=normalizeStena(table,mapping,kind),hash=createHash('sha256').update(bytes).digest('hex');
 const {data,error}=await db.rpc('hub_stena_upload_v1',{p_tenant:member.tenant_id,p_hash:hash,p_name:file.name,p_kind:kind,p_rows:rows,p_original:action==='import'?Buffer.from(bytes).toString('base64'):'',p_mapping:{columns:mapping,sheet:table.sheet,header:Number(form.get('header')??1)},p_commit:action==='import'}).abortSignal(AbortSignal.timeout(90000));
 if(error){console.error('[stena-import]',{code:error.code,message:error.message});throw Error('Stena-importen kunde inte slutföras. Ingen ofullständig fil publiceras. Kontrollera filen eller försök igen.');}
 return Response.json({...data,...(action==='import'&&!data?.duplicate?await queueImportedKpiData(db,member.tenant_id,user.id,transportOnly ? {hash,kind} : undefined):{})});
 }catch(e){return Response.json({error:e instanceof Error?e.message:'Filen kunde inte läsas'},{status:422});}
}
