import 'server-only';

import {jsonSchema, tool} from 'ai';
import type {SupabaseClient} from '@supabase/supabase-js';
import {internalQuery} from '@/lib/kpi/internal-transfers';
import {internalPrintBlock} from '@/lib/kpi/internal-print-blocks';
import type {InternalCenterSummary} from '@/lib/kpi/internal-center-summary';
import type {InternalEconomyReport} from '@/lib/kpi/internal-economy-pdf';
import {readCatalog, stockholmDay} from '@/lib/hub/vehicle-cards/data';
import {vehicleWeightsReadAccess} from '@/lib/hub/vehicle-weights/access';
import {yardMaterials, yardTotals, type Weighing} from '@/lib/hub/sortergard-report';
import type {DocumentEntry, MaterialReview} from '@/lib/hub/johansson-review';
import {
  deliveryCheckPath, materialPath, materialPriceBankPath, routePlanningPath, settlementPath, vehicleCardsPath,
} from '@/lib/kpi/transport-paths';

import type {Evidence} from './chat-answer';
export type {Evidence} from './chat-answer';
type Row = Record<string, unknown>;
type Period = {from:string; to:string};
type Page = {page:number};

const textField = {type:'string', maxLength:100} as const;
const nullableText = {type:['string','null'] as ['string','null'], maxLength:100};
const dateField = {type:'string', pattern:'^\\d{4}-\\d{2}-\\d{2}$'} as const;
const pageField = {type:'integer', minimum:0, maximum:200} as const;
const denied = {error:'Åtkomst saknas för den här källan.'};
const failed = {error:'Källan kunde inte läsas. Uppgifter saknas för denna fråga.'};

function schema<T>(properties: Record<keyof T, object>) {
  return jsonSchema<T>({type:'object', properties, required:Object.keys(properties), additionalProperties:false});
}

function pageIndex(page: number) {
  return Number.isInteger(page) && page >= 0 && page <= 200 ? page : null;
}

function dateRange(input: Period) {
  const params = new URLSearchParams({from:input.from, to:input.to});
  try { return {params, args:internalQuery(params)}; }
  catch { return null; }
}

const normalized = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('sv-SE');
const includes = (value: unknown, term: string) => typeof value === 'string' && normalized(value).includes(term);
const regKey = (value: string) => value.replace(/[^A-Z0-9]/gi,'').toUpperCase();
const escapeLike = (value: string) => value.replace(/[\\%_]/g,'\\$&');

export function cite(evidence: Map<string,Evidence>, href: string, title: string, date: string, summary?: string) {
  const existing = evidence.get(href);
  if (existing) return existing.key;
  const key = `K${evidence.size + 1}`;
  evidence.set(href,{key,href,title,date,summary});
  return key;
}

export function sourceTools(db: SupabaseClient, tenant: string, evidence: Map<string,Evidence>) {
  const permit = async (permission: string) =>
    (await db.rpc('hub_has_permission',{p_tenant_id:tenant,p_permission:permission})).data === true;
  const transport = async () => (await db.rpc('hub_can_manage_transport',{p_tenant_id:tenant})).data === true;
  const source = (href: string, title: string, date: string, summary?: string) => cite(evidence,href,title,date,summary);
  const readError = (error: {code?:string} | null) => error?.code === '42501' ? denied : failed;

  return {
    internalTransfers: tool({
      description:'Internöverföringar och interna körningar mellan två kostnadsställen. Från är KST som belastas, till är KST som krediteras. Använder samma underlag som ekonomi-PDF. Total för paret, status för prissättning och orderrader med 10 rader per sida; hela underlaget finns i den länkade PDF:en.',
      inputSchema:schema<Period & Page & {fromCenter:string; toCenter:string}>({
        from:dateField,to:dateField,fromCenter:textField,toCenter:textField,page:pageField,
      }),
      execute:async input => {
        const period = dateRange(input);
        const page = pageIndex(input.page);
        if (!period || page === null || !/^\d{1,3}$/.test(input.fromCenter) || !/^\d{1,3}$/.test(input.toCenter)) return {error:'Ange giltig period och två KST-koder.'};
        const args = {p_tenant_id:tenant,...period.args};
        const priced = input.fromCenter === '10' && ['20','30'].includes(input.toCenter);
        const [summary, economy] = await Promise.all([
          db.rpc('hub_kpi_internal_center_summary_v2',args),
          priced ? db.rpc('hub_kpi_internal_economy_export_v1',args) : null,
        ]);
        if (summary.error || economy?.error || !summary.data) return readError(summary.error ?? economy?.error ?? null);
        const report = summary.data as InternalCenterSummary;
        const pair = report.transfers.find(row => row.fromCenter === input.fromCenter && row.toCenter === input.toCenter);
        const economyRows = (economy?.data as InternalEconomyReport|null)?.rows;
        if (priced && !Array.isArray(economyRows)) return failed;
        const rows = priced
          ? economyRows!.filter(row => row.from_center === input.fromCenter && row.to_center === input.toCenter)
              .map(row => ({order:row.order,date:row.occurred_on,status:row.order_status,project:row.project,littra:row.littra,vehicle:row.vehicle,article:row.article,category:row.category,amount:row.amount,debit:row.debit_amount,discount:row.discount_amount,preliminary:row.preliminary,estimated:row.estimated,price_basis:row.price_basis}))
          : (pair?.rows ?? []).map(row => ({order:row.order,date:row.occurred_on,project:row.project,littra:row.littra,vehicle:row.vehicle,article:row.article,category:row.category,amount:row.amount,basis:row.report_basis}));
        if (priced && pair?.rows.length && !rows.length) return {error:'PDF-underlagets prissatta rader saknas för paret.'};
        const block = internalPrintBlock(input.fromCenter,input.toCenter);
        const pdfParams = new URLSearchParams(period.params);
        if (block) { pdfParams.set('download','print_pdf'); pdfParams.set('block',block); pdfParams.set('view','summary'); }
        const href = block && pair?.rows.length ? `/api/kpi/internal-transfers?${pdfParams}` : `/kpi?view=internal&${period.params}`;
        const missingRows = rows.filter(row => row.amount === null).length;
        const pricedAmount = rows.reduce((sum,row) => sum + Math.round((row.amount ?? 0)*100),0)/100;
        const sample = rows.slice(page*10,(page+1)*10);
        const amountExVat = rows.length && !missingRows ? priced ? pricedAmount : pair?.amount ?? null : null;
        const money = new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
        const summaryText = [`${rows.length} rader`,amountExVat !== null ? money.format(amountExVat)+' exkl. moms' : null,
          missingRows ? `${missingRows} med saknat pris` : null].filter(Boolean).join(' · ');
        return {
          source_key:source(href,`Internöverföring ${input.fromCenter} → ${input.toCenter}`,`${input.from} – ${input.to}`,summaryText),
          period:input, fromName:pair?.fromName, toName:pair?.toName, rowCount:rows.length, page,
          hasMore:(page+1)*10<rows.length, sampleCount:sample.length, rows:sample,
          preliminaryRows:rows.filter(row => ('basis' in row && row.basis === 'preliminary') || ('preliminary' in row && (row.preliminary || row.estimated))).length,
          amountExVat,
          pricedAmount, missingRows, amountBeforePriceAdjustments:pair?.amount ?? null,
          reportConflicts:report.conflictCount, reportUnassignedRows:report.unassignedRows,
        };
      },
    }),
    stenaSettlement: tool({
      description:'Stenas avräkningskontroll för en månad. Workify-belopp, Stena Historik, avräknat, avvikelser och bokningsrader. Bokningsrader är inte ett mått på outbound-lass eller inbound-containrar.',
      inputSchema:schema<Page & {month:string; onlyReview:boolean}>({month:textField,page:pageField,onlyReview:{type:'boolean'}}),
      execute:async ({month,page,onlyReview}) => {
        if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || pageIndex(page) === null) return {error:'Välj en månad som ÅÅÅÅ-MM.'};
        if (!(await transport())) return denied;
        const {data,error} = await db.rpc('hub_stena_settlement_workspace',{
          p_tenant:tenant,p_month:month+'-01',p_page:page,p_only_review:onlyReview,
        });
        if (error || !data) return readError(error);
        const query = new URLSearchParams({month,page:String(page),tab:onlyReview?'queue':'all'});
        const rows = ((data.rows ?? []) as Row[]).map(row => {
          const {booking,date,registration,workify,workify_orders,history,settled,history_file,settled_file,status,shortfall,review_reason} = row;
          return {booking,date,registration,workify,workify_orders,history,settled,history_file,settled_file,status,shortfall,review_reason};
        });
        return {source_key:source(`${settlementPath}?${query}`,'Stena · avräkningskontroll',month),
          available:data.report_available, totals:data.totals, coverage:data.coverage, count:data.filtered_count, page, rows};
      },
    }),
    workifyOrder: tool({
      description:'Exakt Workifyordernummer. Hämtar aktiv verifierad version, föregående version och artikelrader med status, pris, kvantitet och projekt. 25 källrader per version och sida. Källradsbelopp är inte bokförd KPI.',
      inputSchema:schema<Page & {order:string}>({order:textField,page:pageField}),
      execute:async ({order,page}) => {
        if (!/^[0-9]{1,20}$/.test(order) || pageIndex(page) === null) return {error:'Ange exakt Workifyordernummer.'};
        const {data,error} = await db.rpc('hub_ai_workify_order',{p_tenant:tenant,p_order:order,p_page:page});
        if (error || !data) return readError(error);
        return {...data,source_key:source(`/kpi/ai/workify/${order}?page=${page}`,`Workifyorder ${order}`,data.versions[0]?.source_date ?? '')};
      },
    }),
    workifyComparison: tool({
      description:'Workify-periodavstämning per kostnadsställe. Jämför publicerad KPI med den senaste sparade exporten, inklusive ändrat belopp och originalrader. Exporten kan vara en annan version än den aktiva verifierade orderversionen.',
      inputSchema:schema<Period & Page & {costCenter:string; order:string|null}>({
        from:dateField,to:dateField,costCenter:textField,page:pageField,order:nullableText,
      }),
      execute:async input => {
        const period = dateRange(input);
        if (!period || !/^\d{1,3}$/.test(input.costCenter) || pageIndex(input.page) === null) return {error:'Ange giltig period och KST-kod.'};
        const {data,error} = await db.rpc('hub_workify_period_comparison_v1',{
          p_tenant_id:tenant,p_from:input.from,p_to:input.to,p_center:input.costCenter,p_page:input.page,
        });
        if (error || !data) return readError(error);
        period.params.set('cost_center',input.costCenter);
        period.params.set('page',String(input.page));
        const orders = (data.orders ?? []) as Row[];
        return {
          source_key:source(`/kpi/workify-avstamning?${period.params}`,`Workify · KST ${input.costCenter}`,`${input.from} – ${input.to}`),
          available:data.available, batch:data.batch, totals:data.totals, statusTotals:data.status_totals,
          page:input.page, orders:input.order ? orders.filter(row => row.order_no === input.order)
            : orders.map(({order_no,customer,current_amount,latest_amount,difference}) => ({order_no,customer,current_amount,latest_amount,difference})),
        };
      },
    }),
    vehicleRegister: tool({
      description:'Fordonsunderlag för ett regnummer eller internnummer. Fordonskortets verifierade registeruppgifter, kontroller, fordonskombinationer och typer av tillgängliga bilagor.',
      inputSchema:schema<{number:string}>({number:textField}),
      execute:async ({number}) => {
        const key = regKey(number);
        if (!key || key.length > 20) return {error:'Ange registreringsnummer eller internnummer.'};
        const [canManage,workspace] = await Promise.all([permit('kpi.manage'),vehicleWeightsReadAccess(db,tenant)]);
        if (!canManage && !workspace) return denied;
        const day = stockholmDay();
        const catalog = await readCatalog({status:'ready', db, tenantId:tenant, canManage},day).catch(() => null);
        if (!catalog) return failed;
        const assets = catalog.assets.filter(asset => [asset.reg,asset.facts.internal?.value].some(value => regKey(value ?? '') === key));
        return {assets:assets.map(asset => {
          const {id,reg,kind,facts,trailers,documents,weights,area,syncedAt,ambiguous} = asset;
          const vehicleFacts = Object.fromEntries(Object.entries(facts).filter(([field]) => field !== 'vin'));
          return {reg,kind,facts:vehicleFacts,weights,area,syncedAt,ambiguous,
            trailers:trailers.map(trailerId => catalog.assets.find(item => item.id === trailerId)?.reg).filter(Boolean),
            documents:documents.map(({type,name}) => ({type,name})),
            source_key:source(`${vehicleCardsPath}?asset=${encodeURIComponent(id)}`,`Fordonsunderlag · ${reg}`,syncedAt ?? '')};
        })};
      },
    }),
    materialPrices: tool({
      description:'Prisbanken för täkter, inköp, materialfraktioner och tippavgifter. Välj prisdatum och sök exempelvis Kylinge eller 5/8. Vid flera träffar visas respektive källa och giltighet.',
      inputSchema:schema<{query:string; date:string}>({query:textField,date:dateField}),
      execute:async ({query,date}) => {
        const term = normalized(query);
        if (!term || term.length > 100 || !dateRange({from:date,to:date})) return {error:'Ange täkt eller material och ett giltigt prisdatum.'};
        const {data,error} = await db.rpc('hub_material_price_bank',{p_tenant:tenant});
        if (error || !data) return readError(error);
        const sites = new Map<string,Row>((data.sites as Row[]).map(site => [String(site.id),site]));
        const asFraction = (value: string) => value.replace(/(\d)\s*[-–/]\s*(\d)/g,'$1/$2');
        const effective = new Map<string,Row>();
        for (const rate of data.rates as Row[]) {
          const site = sites.get(String(rate.siteId));
          if (!site || ![site.name,rate.material,rate.source].some(value => includes(typeof value === 'string' ? asFraction(value) : value,asFraction(term)))) continue;
          if (typeof rate.validFrom === 'string' && rate.validFrom > date || typeof rate.validTo === 'string' && rate.validTo < date) continue;
          const key = JSON.stringify([rate.siteId,normalized(String(rate.material)),rate.kind,rate.unit]);
          const old = effective.get(key);
          if (!old || String(old.validFrom ?? '') < String(rate.validFrom ?? '')) {
            effective.set(key, {...rate,site:site.name});
          }
        }
        const results = [...effective.values()];
        return {source_key:source(materialPriceBankPath,'Prisbanken · material och täkter',date),
          date, count:results.length, rows:results.slice(0,30), sites:[...sites.values()].filter(s => includes(s.name,term)).slice(0,15),
          canReadPrices:await permit('kpi.manage')};
      },
    }),
    johanssonReviews: tool({
      description:'Sök sparade granskningar och arkiv i Materialkontroll Johanssons. query kan vara filnamn eller ämne. reviewKey från en träff ger sammanfattning av en specifik sparad granskning och ett urval av vägsedlar.',
      inputSchema:schema<{query:string|null; reviewKey:string|null}>({query:nullableText,reviewKey:nullableText}),
      execute:async ({query,reviewKey}) => {
        if (!(await transport())) return denied;
        const {data,error} = await db.rpc('hub_johansson_review',{p_tenant:tenant,p_action:'list'});
        if (error || !Array.isArray(data)) return readError(error);
        const docs = data as DocumentEntry[];
        const selected = docs.find(doc => doc.key === reviewKey);
        function entry(doc: DocumentEntry) {
          return {name:doc.name,key:doc.key,received:doc.source?.received_at,subject:doc.source?.subject,
            updatedAt:doc.updated_at,approvedAt:doc.approved_at};
        }
        const source_key = source(materialPath,'Materialkontroll Johanssons',selected?.updated_at ?? '');
        if (!reviewKey) {
          const term = normalized(query ?? '');
          const matches = term ? docs.filter(doc => includes(doc.name,term) || includes(doc.source?.subject,term)) : docs;
          return {source_key,count:matches.length,documents:matches.slice(0,25).map(entry)};
        }
        if (!selected) return {source_key,error:'Granskningen hittades inte.'};
        const review = await db.rpc('hub_johansson_review',{p_tenant:tenant,p_action:'get',p_key:selected.key});
        if (review.error || !review.data) return readError(review.error);
        const report = review.data as MaterialReview;
        return {source_key,document:entry(report),invoices:report.invoices.slice(0,20).map(invoice => ({
          name:invoice.name,project:invoice.project,loadCount:invoice.loads.length,issues:invoice.issues.slice(0,8),
          rows:invoice.loads.slice(0,5).map(({date,ticket,order,article,kg,rate,amount,price_source,match}) =>
            ({date,ticket,order,article,kg,rate,amount,price_source,match})),
        })),invoiceCount:report.invoices.length};
      },
    }),
    yardReport: tool({
      description:'Årsrapport Miljöförbundet, Sortergården och Flintab. Visa ton per leveranstyp, material och lagerplats, med status och vägsedelnummer. Sök på material, lagerplats, avsändare, mottagare eller vägsedel.',
      inputSchema:schema<Page & {year:number; query:string|null}>({year:{type:'integer',minimum:2026,maximum:2100},query:nullableText,page:pageField}),
      execute:async ({year,query,page}) => {
        if (!Number.isInteger(year) || year < 2026 || year > Number(stockholmDay().slice(0,4)) || pageIndex(page) === null) return {error:'Ange ett giltigt rapportår från 2026.'};
        if (!(await permit('kpi.manage'))) return denied;
        const {data,error} = await db.rpc('hub_sortergard_report',{p_tenant:tenant,p_year:year,p_action:'read',p_args:{}});
        if (error || !Array.isArray(data)) return readError(error);
        const term = normalized(query ?? '');
        const rows = (data as Weighing[]).filter(row => !term || [row.material,row.stock,row.sender,row.recipient,row.trans_id,row.reg,row.kind].some(value => includes(value,term)));
        return {source_key:source(`/kpi/sortergarden/arsrapport?year=${year}`,'Årsrapport Miljöförbundet',String(year)),
          year, query, totals:rows.length ? yardTotals(rows) : null, count:rows.length, page,
          materials:yardMaterials(rows).slice(0,25), hasMore:(page+1)*25<rows.length,
          rows:rows.slice(page*25,(page+1)*25).map(({trans_id,day,reg,sender,recipient,material,tonnes,stock,kind,status}) =>
            ({trans_id,day,reg,sender,recipient,material,tonnes,stock,kind,status})),
        };
      },
    }),
    yardDeliveries: tool({
      description:'Leveranskontroll Sortergården. Faktureringsstatus och jämförelse mellan invägda ton och Workify. Sök på Workifyordernummer, kund, material eller bil.',
      inputSchema:schema<Page & {query:string}>({query:textField,page:pageField}),
      execute:async ({query,page}) => {
        const term = normalized(query);
        if (!term || term.length > 100 || pageIndex(page) === null) return {error:'Ange ordernummer, kund, material eller bil.'};
        const {data,error} = await db.rpc('hub_sortergard_delivery_check',{p_tenant:tenant});
        if (error || !Array.isArray(data)) return readError(error);
        const rows = (data as Row[]).filter(row => [row.order_number,row.customers,row.materials,row.vehicles].some(value => includes(value,term)));
        return {source_key:source(deliveryCheckPath,'Leveranskontroll Sortergården',''),count:rows.length,page,
          hasMore:(page+1)*25<rows.length,
          rows:rows.slice(page*25,(page+1)*25).map(({order_number,first_day,last_day,weighed_tonnes,load_count,vehicles,materials,customers,comparison_status,billing_status,order_tonnes,difference_tonnes,indicative_sek}) =>
            ({order_number,first_day,last_day,weighed_tonnes,load_count,vehicles,materials,customers,comparison_status,billing_status,order_tonnes,difference_tonnes,indicative_sek}))};
      },
    }),
    importHistory: tool({
      description:'Kontrollera importhistorik, filnamn, datum, period, status och antal granskningsrader. kind null ger alla, eller exempelvis stena, revenue, cost eller next_projects.',
      inputSchema:schema<Page & {kind:string|null}>({kind:nullableText,page:pageField}),
      execute:async ({kind,page}) => {
        if (pageIndex(page) === null || (kind && !/^[a-z0-9_]{1,60}$/.test(kind))) return {error:'Ogiltig importtyp eller sida.'};
        const {data,error} = await db.rpc('hub_kpi_import_history',{t:tenant,p_kind:kind,p_page:page});
        if (error || !data) return readError(error);
        const params = new URLSearchParams({page:String(page)});
        if (kind) params.set('kind',kind);
        const href = kind?.startsWith('stena') && page === 0 ? settlementPath+'?tab=imports' : `/kpi/importhistorik?${params}`;
        return {source_key:source(href,'Humlas importhistorik',''),kind,page,hasMore:data.has_more,imports:data.imports};
      },
    }),
    findImportedFiles: tool({
      description:'Sök manuellt importerade KPI-filer på hela eller delar av filnamnet, exempelvis Workify, NeXT eller bränsle. För separata Stena-filer använd importHistory.',
      inputSchema:schema<Page & {query:string}>({query:textField,page:pageField}),
      execute:async ({query,page}) => {
        if (!(await permit('kpi.manage'))) return denied;
        const term=query.trim();
        if (term.length<2 || pageIndex(page)===null) return {error:'Ange minst två tecken i filnamnet.'};
        const {data,error}=await db.from('kpi_import_batches')
          .select('file_name,data_kind,status,period_start,period_end,created_at,completed_at,row_count,invalid_row_count')
          .eq('tenant_id',tenant).neq('source_type','hub_api').ilike('file_name',`%${escapeLike(term)}%`)
          .order('created_at',{ascending:false}).order('id').range(page*25,page*25+25);
        if (error || !data) return readError(error);
        return {source_key:source('/kpi?view=importhistorik#manuell-import','Humla · manuell importhistorik',''),query,page,hasMore:data.length>25,rows:data.slice(0,25)};
      },
    }),
    apiSyncHistory: tool({
      description:'Sök i loggen över Humlas automatiska API-hämtningar, med status, kördatum och antal hämtade uppgifter. Använd aldrig en lyckad synkning som bevis för innehållet i en enskild post.',
      inputSchema:schema<Page>({page:pageField}),
      execute:async ({page}) => {
        if (pageIndex(page) === null) return {error:'Ogiltig sida.'};
        const {data,error}=await db.rpc('hub_kpi_api_import_history',{t:tenant,p_page:page});
        if (error || !data) return readError(error);
        const href='/kpi?view=importhistorik&api_page='+page+'#automatiska-hamtningar';
        return {source_key:source(href,'Humla · automatiska API-hämtningar',''),page,hasMore:data.has_more,runs:data.runs};
      },
    }),
    findRecords: tool({
      description:'Sök text i specifika register: projects = NEXT projektnummer eller namn, workshop = arbetsorder, rubrik eller regnummer, documents = filnamn på tillgängliga Hub-dokument, routes = körningsbanken efter rubrik, kund, fordon eller ort. 25 träffar per sida.',
      inputSchema:schema<Page & {register:'projects'|'workshop'|'documents'|'routes'; query:string}>({
        register:{type:'string',enum:['projects','workshop','documents','routes']},query:textField,page:pageField,
      }),
      execute:async ({register,query,page}) => {
        const term = query.trim();
        if (term.length < 2 || term.length > 100 || /[(),"]/u.test(term) || pageIndex(page) === null) return {error:'Sök med ett namn, nummer eller ett par ord.'};
        const pattern = `%${escapeLike(term)}%`;
        const from = page*25;
        if (register === 'documents') {
          const {data,error} = await db.from('hub_documents').select('id,filename,mime_type,document_type,created_at')
            .eq('tenant_id',tenant).ilike('filename',pattern).order('filename').order('id').range(from,from+25);
          if (error || !data) return readError(error);
          return {page,hasMore:data.length>25,rows:data.slice(0,25).map(({id,filename,mime_type,document_type,created_at}) => ({
            filename,mime_type,document_type,created_at,source_key:source(`/kpi/ai/underlag/${encodeURIComponent(id)}?type=document`,filename,created_at),
          }))};
        }
        if (register === 'projects') {
          const {data,error} = await db.from('kpi_next_project_register').select('project_number,project_name,cost_center,cost_center_name')
            .eq('tenant_id',tenant).or(`project_number.ilike."${pattern}",project_name.ilike."${pattern}"`).order('project_number').range(from,from+25);
          if (error || !data) return readError(error);
          return {source_key:source('/kpi/projekt','NEXT · projektregister',''),page,hasMore:data.length>25,rows:data.slice(0,25)};
        }
        if (register === 'workshop') {
          const {data,error} = await db.from('hub_workshop_workorders').select('id,order_number,title,vehicle,planned_start,planned_end,completed_at,linked_fault_count')
            .eq('tenant_id',tenant).or(`order_number.ilike."${pattern}",title.ilike."${pattern}",vehicle.ilike."${pattern}"`).order('planned_start',{ascending:false}).order('id').range(from,from+25);
          if (error || !data) return readError(error);
          return {source_key:source('/kpi/verkstad/arbetsorder','Fordonskontrollen · arbetsordrar',''),page,hasMore:data.length>25,rows:data.slice(0,25)};
        }
        if (register === 'routes') {
          const {data:{user}} = await db.auth.getUser();
          if (!user) return denied;
          const {data:member} = await db.from('hub_tenant_members').select('role')
            .eq('tenant_id',tenant).eq('user_id',user.id).eq('status','active').maybeSingle();
          if (!member || !['owner','supervisor','transport_admin'].includes(member.role)) return denied;
          const {data,error} = await db.from('hub_route_jobs').select('object_id,kind,title,customer,origin,destination,first_date,last_date,equipment,vehicle,status')
            .eq('tenant_id',tenant).or(`title.ilike."${pattern}",customer.ilike."${pattern}",vehicle.ilike."${pattern}",origin.ilike."${pattern}",destination.ilike."${pattern}"`)
            .order('first_date',{ascending:false}).order('object_id').range(from,from+25);
          if (error || !data) return readError(error);
          return {source_key:source(routePlanningPath,'Ruttplanering · körningsbanken',''),page,hasMore:data.length>25,rows:data.slice(0,25)};
        }
        return {error:'Välj ett känt register.'};
      },
    }),
  };
}
