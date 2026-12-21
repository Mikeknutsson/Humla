import {reviewAccess} from '@/lib/hub/review-access';
import {parseWorkshopPurchase} from '@/lib/hub/workshop-stock-purchase';

export const runtime='nodejs';
const maximumFileBytes=3500000;
const bad=(error:string,status=400)=>Response.json({error},{status});

export async function POST(request:Request){
 const access=await reviewAccess();
 if(!access)return bad('Du saknar rätt att registrera lagerinköp.',403);
 const {data:stock,error:permissionError}=await access.db.rpc('hub_workshop_stock_report_v1',{p_tenant_id:access.tenantId});
 if(permissionError)return bad('Lagret kunde inte kontrolleras. Försök igen.',503);
 if(stock?.can_edit!==true)return bad('Du saknar rätt att registrera lagerinköp.',403);
 if(Number(request.headers.get('content-length'))>maximumFileBytes+16000)return bad('Filen är för stor. Max 3,5 MB.',413);
 const form=await request.formData().catch(()=>null);
 if(!form)return bad('Filuppladdningen kunde inte läsas.');
 const field=(key:string)=>String(form.get(key)??'').trim();
 const supplier=field('supplier'),reference=field('reference'),mode=field('mode');
 const file=form.get('file');
 if(mode!=='preview'&&mode!=='post')return bad('Ogiltigt importsteg.');
 if(!(file instanceof File)||!file.size||file.size>maximumFileBytes||file.name.length>180)return bad('Välj en PDF på högst 3,5 MB.');

 if(!/\.pdf$/i.test(file.name))return bad('Välj en PDF-fil.');
 if(mode==='post'&&field('received')!=='yes')return bad('Bekräfta att filens antal är mottagna.');

 let preview;
 try{preview=await parseWorkshopPurchase(new Uint8Array(await file.arrayBuffer()),stock.items);}
 catch(error){return bad(error instanceof Error?error.message:'Artikelraderna kunde inte läsas.');}
 if(mode==='preview')return Response.json(preview);
 const sourceSupplier=supplier||preview.supplier,sourceReference=reference||preview.reference;
 if(!sourceSupplier||sourceSupplier.length>65||!sourceReference||sourceReference.length>75){
  return bad('Ange leverantör och följesedels- eller fakturanummer.');
 }

 const {data,error}=await access.db.rpc('hub_workshop_stock_import_v1',{
  p_tenant_id:access.tenantId,p_supplier:sourceSupplier,p_document_ref:sourceReference,p_file_name:file.name,p_rows:preview.rows,
 });
 if(error){
  if(error.code==='42501')return bad('Du saknar rätt att registrera lagerinköp.',403);
  if(['22023','P0003','P0005'].includes(error.code))return bad('Artikeluppgifterna stämmer inte med lagerregistret. Kontrollera filen och förhandsgranska igen.',422);
  return bad('Importen kunde inte registreras. Du kan försöka igen med samma referens.',503);
 }
 if(data?.duplicate)return bad('Leverantören och referensen har redan registrerats. Inleveransen har inte lagts in en gång till.',409);
 return Response.json({rows:data.rows});
}
