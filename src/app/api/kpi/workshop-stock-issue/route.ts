import {workshopIssueAccess} from '@/lib/hub/workshop-issue-access';

const messages:Record<string,string>={
 '42501':'Ditt konto har inte tillgång till lageruttag.',
 '22023':'Kontrollera antal, artikel och kostnadsställe.',
 P0002:'Projektet eller fordonet kunde inte matchas entydigt.',
 P0003:'Artikeln hittades inte i lagret.',
 P0004:'Uttaget överstiger saldot. Kontrollera antal och ladda om vid behov.',
};

export async function POST(request:Request){
 const access=await workshopIssueAccess();
 if(!access)return Response.json({error:messages['42501']},{status:403});
 const data:unknown=await request.json().catch(()=>null);
 if(!data||typeof data!=='object')return Response.json({error:messages['22023']},{status:400});
 const fields=data as Record<string,unknown>;
 const field=(key:string)=>typeof fields[key]==='string'?(fields[key] as string).trim():'';
 const id=field('id'),sku=field('sku'),center=field('center'),ref=field('recipient'),order=field('order');
 const quantity=field('quantity').replace(',','.');
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)||
  !/^[A-Z0-9][A-Z0-9_.-]{0,39}$/.test(sku)||!/^\d{1,7}(?:\.\d{1,3})?$/.test(quantity)||
  Number(quantity)<=0||ref.length>64||order.length>75||(!order&&!ref)){
  return Response.json({error:'Ange lagerartikel, antal och arbetsorder, projekt eller registreringsnummer.'},{status:400});
 }
 const recipient=/^[A-Z]{3} *\d{2}[A-Z0-9]$/i.test(ref)?ref.replace(/ +/g,'').toUpperCase():ref;
 const reference=order?'AO '+order:recipient;
 const {error}=await access.db.rpc('hub_workshop_stock_post_v1',{
  p_tenant_id:access.tenantId,p_request_id:id,p_kind:'issue',p_sku:sku,p_label:null,p_unit:null,
  p_quantity:Number(quantity),p_unit_cost:null,p_recipient_center:center,p_recipient_ref:recipient||null,p_reference:reference,
 });
 if(error)return Response.json({error:messages[error.code]??'Uttaget kunde inte bekräftas. Försök igen med samma uppgifter.'},
  {status:error.code==='42501'?403:messages[error.code]?400:503});
 return Response.json({ok:true});
}
