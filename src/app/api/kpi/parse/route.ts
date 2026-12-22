import {readNextInvoiceFile,type InvoiceRow} from '@/lib/kpi/next-invoice-file';
import {previewNextInvoiceProjects} from '@/lib/kpi/next-invoice-projects';
import { isNextProjectOverview } from "@/lib/kpi/next-project-mapping";
import { readNextProjectFile, nextProjectImportPreview } from "@/lib/kpi/next-project-file";
import { isNextArticleResourceExport, nextArticleImportPreview, readNextArticleFile } from "@/lib/kpi/next-article-file";
import {detectStenaWorkbook} from "@/lib/hub/stena-import";
import { parseImportFile } from "@/lib/kpi/parser";
import { DATA_KINDS, detectDataKind, isNextRevenue, suggestMapping, type DataKind } from "@/lib/kpi/schema";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

export async function POST(request: Request) {
 const requestId=request.headers.get('x-humla-import-request');
 console.info('[import-request]',{route:new URL(request.url).pathname,requestId:requestId&&/^[a-f0-9-]{36}$/i.test(requestId)?requestId:null});
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Inloggning krävs." }, { status: 401 });

  const userId=user.id;
  async function invoicePreview(rows:InvoiceRow[]) {
    const {data:member}=await supabase.from('hub_tenant_members').select('tenant_id').eq('user_id',userId).eq('status','active').limit(1).maybeSingle();
    if(!member)return Response.json({error:'Aktiv arbetsyta saknas.'},{status:403});
    const {data:allowed}=await supabase.rpc('hub_has_permission',{p_tenant_id:member.tenant_id,p_permission:'kpi.manage'});
    if(!allowed)return Response.json({error:'Importbehörighet saknas.'},{status:403});
    return Response.json({detectedSource:'next_invoices',invoicePreview:await previewNextInvoiceProjects(supabase,member.tenant_id,rows)});
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const requestedKind = String(formData.get("dataKind") ?? "auto");
    if (!(file instanceof File)) return Response.json({ error: "Ingen fil valdes." }, { status: 400 });
    if (!["auto","next_invoices","next_projects"].includes(requestedKind) && !Object.hasOwn(DATA_KINDS, requestedKind)) return Response.json({ error: "Ogiltig datatyp." }, { status: 400 });
    if(file.size>4*1024*1024)return Response.json({error:'Max 4 MB per fil.'},{status:413});
    if(requestedKind==='next_projects'){
      if(!/\.xlsx?$/i.test(file.name)||file.size>4_000_000||file.name.length>200)
        return Response.json({error:'Välj en Excel-fil (.xlsx eller .xls) på högst 4 MB.'},{status:400});
      return Response.json({detectedSource:'next_projects',projectPreview:nextProjectImportPreview(readNextProjectFile(new Uint8Array(await file.arrayBuffer())))});
    }
    if(requestedKind==='next_invoices'||requestedKind==='auto'&&/\.(xlsx?|csv)$/i.test(file.name)){
      if(!/\.(xlsx?|csv|pdf)$/i.test(file.name))return Response.json({error:'Välj Excel, CSV eller PDF.'},{status:400});
      const invoices=requestedKind==='auto'?await readNextInvoiceFile(file,{optional:true}):await readNextInvoiceFile(file);
      if(invoices)return await invoicePreview(invoices);
    }
    if(requestedKind==='auto'&&/\.xlsx?$/i.test(file.name)){
      const stena=detectStenaWorkbook(new Uint8Array(await file.arrayBuffer()));
      if(stena)return Response.json({detectedSource:'stena',stena});
    }
    const table = await parseImportFile(file);
    if(table.pageCount&&table.rows.slice(0,12).some(row=>/\bFAKTURAUNDERLAG\b/.test(row.Radtext??''))){
      return await invoicePreview(await readNextInvoiceFile(file));
    }
    if(isNextArticleResourceExport(table.headers)){
      if(!/\.xlsx?$/i.test(file.name)||file.size>4_000_000||file.name.length>200)
        return Response.json({error:'Välj en Excel-fil (.xlsx eller .xls) på högst 4 MB.'},{status:400});
      const articles=readNextArticleFile(new Uint8Array(await file.arrayBuffer()));
      return Response.json({detectedSource:'next_articles',articlePreview:nextArticleImportPreview(articles)});
    }
    if(isNextProjectOverview(table.headers)){
      if(!/\.xlsx?$/i.test(file.name)||file.size>4_000_000||file.name.length>200)
        return Response.json({error:'Välj en Excel-fil (.xlsx eller .xls) på högst 4 MB.'},{status:400});
      return Response.json({detectedSource:'next_projects',projectPreview:nextProjectImportPreview(readNextProjectFile(new Uint8Array(await file.arrayBuffer())))});
    }
    const detectedKind = isNextRevenue(table) ? "next_revenue" : detectDataKind(table.headers);
    const kind = requestedKind === "auto" ? detectedKind : requestedKind as DataKind;
    return Response.json({
      file: { name: file.name, size: file.size, type: file.type },
      headers: table.headers,
      rows: table.rows.slice(0, 12),
      totalRows: table.rows.length,
      sheetName: table.sheetName,
      pageCount: table.pageCount,
      detectedKind: kind,
      suggestedMapping: kind ? suggestMapping(table.headers, kind) : {},
    });
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "Filen kunde inte läsas." }, { status: 422 });
  }
}
