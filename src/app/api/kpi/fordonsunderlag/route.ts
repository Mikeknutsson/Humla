import {randomUUID,createHash} from 'node:crypto';
import {PDFDocument} from 'pdf-lib';
import {vehicleWeightAccess} from '@/lib/hub/vehicle-weights/data';
import {correctionValue,optionsOf,readCatalog,reportRows,requestOf,stockholmDay,stringValue,uuid,type Access} from '@/lib/hub/vehicle-cards/data';
import {buildFiles,renderPdf,validImage,type LinkedPdf,type VehicleImage} from '@/lib/hub/vehicle-cards/export';
import {attachmentTypes,fieldLabels,type Field} from '@/lib/hub/vehicle-cards/model';

export const runtime='nodejs';
export const maxDuration=60;
const fail=(error:string,status=400)=>Response.json({error},{status});
const pdfMime='application/pdf';
const cache={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const fileResponse=(data:Uint8Array,mime:string,name:string,inline=false)=>new Response(new Uint8Array(data),{
  headers:{...cache,'Content-Type':mime,'Content-Disposition':(inline?'inline':'attachment')+'; filename="'+name+'"'},
});

function invalidAccess(access:Awaited<ReturnType<typeof vehicleWeightAccess>>) {
  return fail('Behörighet för Fordonsvikter krävs.',access.status==='signed-out'?401:403);
}

export async function GET(request:Request) {
  const access=await vehicleWeightAccess();
  if(access.status!=='ready')return invalidAccess(access);
  const {db,tenantId}=access;
  const url=new URL(request.url);
  const document=url.searchParams.get('document');
  if(document){
    if(!uuid(document))return fail('Ogiltigt dokument.');
    const {data:local,error}=await db.from('hub_vehicle_card_documents').select('filename,pdf_base64').eq('tenant_id',tenantId).eq('id',document).maybeSingle();
    if(error)return fail('Dokumentet kunde inte läsas.',500);
    if(local)return fileResponse(Buffer.from(local.pdf_base64,'base64'),pdfMime,local.filename.replace(/[^a-zA-Z0-9._-]/g,'_'),true);
    const {data:other}=await db.from('hub_documents').select('filename,storage_reference,document_type').eq('tenant_id',tenantId).eq('id',document).eq('mime_type',pdfMime).eq('storage_provider','supabase').maybeSingle();
    if(!other||!Object.hasOwn(attachmentTypes,other.document_type??''))return fail('Dokumentet hittades inte.',404);
    const {data:file,error:storageError}=await db.storage.from('hub-documents').download(other.storage_reference);
    if(storageError||!file)return fail('Dokumentet kunde inte läsas.',422);
    return fileResponse(new Uint8Array(await file.arrayBuffer()),pdfMime,other.filename.replace(/[^a-zA-Z0-9._-]/g,'_'),true);
  }
  const id=url.searchParams.get('id');
  if(id) {
    const index=Number(url.searchParams.get('file')??0);
    if(!uuid(id)||!Number.isInteger(index)||index<0||index>=100)return fail('Ogiltigt dokument.');
    const {data,error}=await db.from('hub_vehicle_card_exports').select('files').eq('tenant_id',tenantId).eq('id',id).maybeSingle();
    if(error)return fail('Dokumentet kunde inte läsas.',500);
    const file=data?.files?.[index];
    if(!file||!/^Fordons(?:kort|underlag)-[a-zA-Z0-9-]+\.(?:pdf|xlsx)$/.test(file.name)||
        ![pdfMime,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'].includes(file.mime))return fail('Dokumentet hittades inte.',404);
    return fileResponse(Buffer.from(file.data,'base64'),file.mime,file.name);
  }

  const [profiles,history]=await Promise.all([
    db.from('hub_vehicle_card_profiles').select('name,options').eq('tenant_id',tenantId).order('name'),
    db.from('hub_vehicle_card_exports').select('id,customer,project,reference,vehicles,issued_at,issued_by,version,file_names').eq('tenant_id',tenantId).order('issued_at',{ascending:false}).limit(75),
  ]);
  if(profiles.error||history.error)return fail('Profiler eller dokumenthistorik kunde inte läsas.',500);
  const issuers=[...new Set((history.data??[]).map(h=>h.issued_by))];
  const members=issuers.length?await db.from('hub_tenant_members').select('user_id,display_name').eq('tenant_id',tenantId).in('user_id',issuers):null;
  const names=new Map((members?.data??[]).map(m=>[m.user_id,m.display_name]));
  return Response.json({profiles:profiles.data,history:history.data?.map(h=>({...h,issuer:names.get(h.issued_by)||'Humla-användare'}))},{headers:cache});
}

async function syncVehicle(access:Access,id:string) {
  const {data:{session}}=await access.db.auth.getSession();
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL;
  if(!session||!base)return fail('Logga in igen för att synkronisera fordonet.',401);
  const response=await fetch(new URL('/functions/v1/fordonskontrollen-technical-weights',base),{
    method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({tenantId:access.tenantId,assetId:id,persist:true}),cache:'no-store',signal:AbortSignal.timeout(49000),
  });
  const result=await response.json().catch(()=>null);
  if(!response.ok||!result)return fail(result?.error??'Fordonskontroll kunde inte svara.',502);
  return Response.json({message:result.synced?'Fordonsuppgifterna har synkroniserats.':'Inga registeruppgifter returnerades för fordonet.'});
}

async function processReport(access:Access,body:unknown,form:FormData|null) {
  const request=requestOf(body);
  const today=stockholmDay(),catalog=await readCatalog(access,today);
  const rows=reportRows(catalog,request,today);
  const vehicles=new Set(rows.flatMap(r=>r.trailer?[r.truck.id,r.trailer.id]:[r.truck.id]));
  if((body as {action?:string}).action==='check')return Response.json({rows},{headers:cache});
  if(request.issue&&!request.customer)return fail('Ange beställare före utfärdandet.');
  if(request.issue&&rows.some(r=>r.problems.length))return fail('Komplettera eller välj bort uppgifterna som behöver åtgärdas före utfärdandet.',422);
  const attachments:LinkedPdf[]=[],images:VehicleImage[]=[];
  let total=0;
  if(request.documentIds.length) {
    const allowed=new Set(rows.flatMap(r=>[...r.truck.documents,...(r.trailer?.documents??[])]).map(d=>d.id));
    if(request.documentIds.some(id=>!allowed.has(id)))return fail('En bilaga hör inte till de valda fordonen.');
    const localIds=request.documentIds.filter(id=>rows.some(r=>[...r.truck.documents,...(r.trailer?.documents??[])].some(d=>d.id===id&&d.archive==='vehicle_card')));
    if(localIds.length){
      const {data,error}=await access.db.from('hub_vehicle_card_documents').select('id,object_id,filename,pdf_base64').eq('tenant_id',access.tenantId).in('id',localIds);
      if(error||data?.length!==localIds.length)return fail('En fordonsbilaga kunde inte läsas.',422);
      for(const doc of data){
        const bytes=Buffer.from(doc.pdf_base64,'base64');total+=bytes.length;
        if(total>10_000_000)return fail('Valda bilagor får omfatta högst 10 MB.',413);
        attachments.push({vehicle:doc.object_id,filename:doc.filename,data:bytes});
      }
    }
    const oldIds=request.documentIds.filter(id=>!localIds.includes(id));
    if(oldIds.length){
      const {data,error}=await access.db.from('hub_documents').select('object_id,filename,storage_reference').eq('tenant_id',access.tenantId).in('id',oldIds);
      if(error||data?.length!==oldIds.length)return fail('En fordonsbilaga kunde inte läsas.',422);
      for(const doc of data) {
        const {data:file,error}=await access.db.storage.from('hub-documents').download(doc.storage_reference);
        if(error||!file)return fail('En fordonsbilaga kunde inte hämtas.',422);
        total+=file.size;
        if(total>10_000_000)return fail('Valda bilagor får omfatta högst 10 MB.',413);
        attachments.push({vehicle:doc.object_id,filename:doc.filename,data:new Uint8Array(await file.arrayBuffer())});
      }
    }
  }
  for(const [key,file] of form?.entries()??[]) {
    if(key==='request')continue;
    const [purpose,id,kind]=key.split(':');
    if(!(file instanceof File)||!vehicles.has(id)||file.size<1)return fail('Kontrollera valda bilagor.');
    total+=file.size;
    if(total>10_000_000)return fail('Valda bilagor får omfatta högst 10 MB.',413);
    const contents=new Uint8Array(await file.arrayBuffer());
    if(purpose==='attachment'&&Object.hasOwn(attachmentTypes,kind)&&Buffer.from(contents.subarray(0,5)).toString()==='%PDF-') {
      attachments.push({vehicle:id,filename:file.name.slice(0,180),data:contents});
    } else if(purpose==='photo'&&(file.type==='image/png'||file.type==='image/jpeg')&&file.size<=1_000_000&&validImage(contents,file.type)){
      images.push({vehicle:id,data:contents,type:file.type});
    } else return fail('Bilagor ska vara PDF-filer. Fordonsfotot ska vara JPG eller PNG, högst 1 MB.');
  }
  const id=randomUUID(),number='FK-'+today.replaceAll('-','')+'-'+id.slice(0,12).toUpperCase();
  if(!request.issue) {
    const data=await renderPdf(rows,request,today,'Utkast',attachments,images);
    return fileResponse(data,pdfMime,'Fordonskort-forhandsgranskning.pdf',true);
  }
  const files=await buildFiles(rows,request,today,number,attachments,images);
  const encoded=files.map(f=>({name:f.name,mime:f.mime,data:Buffer.from(f.data).toString('base64')}));
  if(encoded.reduce((size,f)=>size+f.data.length,0)>17_000_000)return fail('Exporten är för stor. Välj färre bilagor eller en gemensam PDF.',413);
  const {error}=await access.db.from('hub_vehicle_card_exports').insert({
    tenant_id:access.tenantId,id,customer:request.customer,project:request.project,reference:request.reference,
    version:1,vehicles:rows.map(r=>({truck:r.truck.reg,trailer:r.trailer?.reg??null})).sort((a,b)=>a.truck.localeCompare(b.truck)),files:encoded,
  });
  if(error) {console.error('[fordonsunderlag] archive',error.code);return fail('Exporten kunde inte arkiveras.',500);}
  return Response.json({id,number,files:files.map(f=>({name:f.name}))},{headers:cache});
}

export async function POST(request:Request) {
  const access=await vehicleWeightAccess();
  if(access.status!=='ready')return invalidAccess(access);
  const {db,tenantId}=access;
  if(Number(request.headers.get('content-length'))>4_100_000)return fail('Bifogade filer får tillsammans vara högst 4 MB per uppladdning.',413);
  try{
    const form=request.headers.get('content-type')?.startsWith('multipart/form-data')?await request.formData():null;
    const body=form?JSON.parse(String(form.get('request'))):await request.json();
    if(body?.action==='document'){
      if(request.headers.get('origin')!==new URL(request.url).origin)return fail('Ogiltigt ursprung.',403);
      if(!access.canManage)return fail('KPI-administratör krävs.',403);
      const file=form?.get('file');
      if(!uuid(body.id)||typeof body.type!=='string'||!Object.hasOwn(attachmentTypes,body.type)||!(file instanceof File)||file.size<6||file.size>4_000_000)return fail('Välj fordon, dokumenttyp och PDF (max 4 MB).');
      const catalog=await readCatalog(access,stockholmDay());
      if(!catalog.assets.some(a=>a.id===body.id&&a.kind==='truck'))return fail('Välj en tung lastbil.');
      const bytes=Buffer.from(await file.arrayBuffer());
      if(bytes.subarray(0,5).toString()!=='%PDF-')return fail('Välj en giltig PDF-fil.');
      try{await PDFDocument.load(bytes);}catch{return fail('PDF-filen kunde inte läsas.');}
      const filename=file.name.replace(/[\u0000-\u001f\u007f]/g,'').slice(0,180);
      if(!filename)return fail('Ange ett filnamn.');
      const {data:{user}}=await db.auth.getUser();
      if(!user)return invalidAccess({status:'signed-out'});
      const {error}=await db.from('hub_vehicle_card_documents').insert({tenant_id:tenantId,object_id:body.id,document_type:body.type,filename,pdf_base64:bytes.toString('base64'),source_name:filename,source_sha256:createHash('sha256').update(bytes).digest('hex'),created_by:user.id});
      if(error?.code==='23505')return Response.json({message:'Dokumentet finns redan på fordonskortet.'});
      if(error)return fail('Dokumentet kunde inte sparas.',500);
      return Response.json({message:'Dokumentet har sparats på fordonskortet.'});
    }
    if(body?.action==='profile'){
      const name=stringValue(body.name,80),options=optionsOf(body.options);
      if(!name)return fail('Ange namn på rapportprofilen.');
      const {data:{user}}=await db.auth.getUser();
      if(!user)return invalidAccess({status:'signed-out'});
      const {error}=await db.from('hub_vehicle_card_profiles').upsert({tenant_id:tenantId,name,options,updated_at:new Date().toISOString(),updated_by:user.id});
      if(error)return fail('Rapportprofilen kunde inte sparas.',500);
      return Response.json({message:'Rapportprofilen har sparats.'});
    }
    if(body?.action==='correction'||body?.action==='sync'){
      if(!access.canManage)return fail('KPI-administratör krävs.',403);
      if(!uuid(body.id))return fail('Välj fordon.');
      if(body.action==='sync')return await syncVehicle(access,body.id);
      if(typeof body.field!=='string'||!Object.hasOwn(fieldLabels,body.field))return fail('Välj ett fordonsfält.');
      const field=body.field as Field;
      const evidence=stringValue(body.evidence,240),value=correctionValue(field,body.value,stockholmDay());
      if(evidence.length<3)return fail('Ange vilket underlag som verifierar uppgiften.');
      const {error}=await db.from('hub_vehicle_card_corrections').insert({tenant_id:tenantId,object_id:body.id,field,value,evidence});
      if(error)return fail('Kompletteringen kunde inte sparas.',500);
      return Response.json({message:'Uppgiften har sparats med källa, tid och användare.'});
    }
    return await processReport(access,body,form);
  }catch(error) {
    const message=error instanceof Error?error.message:'Underlaget kunde inte behandlas.';
    return fail(/^(Kontrollera|Ange|Fyll i|Välj|Ett valt|Vald lastbärare|Fordonsregistret|En PDF)/.test(message)?message:'Underlaget kunde inte behandlas. Kontrollera filerna och försök igen.');
  }
}
