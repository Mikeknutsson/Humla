export type Evidence = {key:string; title:string; href:string; date:string; summary?:string};
export type SearchStatus = 'found'|'partial'|'empty'|'unavailable'|'clarify';
type Cell = string | {text:string; href:string};
export type ReportCard = {
  source:Evidence;
  metrics:{label:string; value:string}[];
  columns:string[];
  rows:Cell[][];
  notes:string[];
  rowLabel:string;
  compare?:string;
};
type ToolResult = {toolName:string; input:unknown; output:unknown};

const labels:Record<string,string> = {
  internalTransfers:'Internöverföringar', stenaSettlement:'Stena-avräkning', workifyComparison:'Workify mot KPI',
  workifyOrder:'Workify-order', importHistory:'Importhistorik', findImportedFiles:'Importerade filer', apiSyncHistory:'API-hämtningar',
  searchHub:'Hub-objekt och import­rader', kpiReport:'Publicerad KPI', vehicleRegister:'Fordonsregister',
  materialPrices:'Prisbank', johanssonReviews:'Materialkontroll', yardReport:'Miljörapport',
  yardDeliveries:'Leveranskontroll', findRecords:'Humlas register',
};
const currency = new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'});
const dateTime = new Intl.DateTimeFormat('sv-SE',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Stockholm'});
const money = (value:unknown)=>typeof value==='number' && Number.isFinite(value) ? currency.format(value) : 'Saknas';
const label = (value:unknown)=>typeof value==='string' && value.trim() ? value : '–';
const object = (value:unknown):Record<string,unknown>=>value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
const list = (value:unknown)=>Array.isArray(value) ? value.map(object) : [];

export function previousMonth(month:string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) || month==='2000-01') return null;
  return new Date(Date.parse(month+'-01')-86400000).toISOString().slice(0,7);
}

function monthlyComparison(from:unknown,to:unknown) {
  if (typeof from!=='string' || typeof to!=='string' || !/^20\d{2}-(0[1-9]|1[0-2])-01$/.test(from)) return null;
  const month=from.slice(0,7);
  const lastDay=new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5)),0)).toISOString().slice(0,10);
  const before=previousMonth(month);
  return before && to===lastDay ? `${month} och ${before}` : null;
}

function readStatus(tool:ToolResult):Exclude<SearchStatus,'clarify'> {
  const data=object(tool.output);
  if (data.error || !tool.output) return 'unavailable';
  if (tool.toolName==='internalTransfers') {
    if (data.rowCount===0) return 'empty';
    return typeof data.amountExVat!=='number' || data.preliminaryRows || data.reportConflicts || data.reportUnassignedRows ? 'partial' : 'found';
  }
  const metrics=object(data.totals);
  if (tool.toolName==='stenaSettlement') {
    const amounts=[metrics.workify,metrics.history,metrics.settled];
    if (!data.available && amounts.every(amount=>typeof amount!=='number')) return 'empty';
    return !data.available || amounts.some(amount=>typeof amount!=='number') ? 'partial' : 'found';
  }
  if (tool.toolName==='workifyComparison') {
    if (!data.available) return 'empty';
    const batchStatus=object(data.batch).status;
    return ['current_amount','latest_amount','difference'].some(key=>typeof metrics[key]!=='number')
      || metrics.order_partition_difference || (batchStatus && batchStatus!=='completed') ? 'partial' : 'found';
  }
  if (data.available===false || data.matched_count===0
    || ['results','rows','runs','imports','versions'].some(key=>Array.isArray(data[key]) && data[key].length===0)) return 'empty';
  return 'found';
}

function reportCard(tool:ToolResult,source:Evidence):ReportCard|null {
  const data=object(tool.output);
  const input=object(tool.input);
  const metrics=object(data.totals);
  const previous=monthlyComparison(input.from,input.to);
  const base={source,notes:[] as string[]};
  const metric=(label:string,value:unknown)=>({label,value:money(value)});
  switch (tool.toolName) {
    case 'internalTransfers': {
      const rows=list(data.rows);
      return {...base,metrics:[
        metric('Överföringsbelopp exkl. moms',data.amountExVat),
        {label:'Orderrader',value:String(data.rowCount)},
        ...(data.missingRows ? [metric('Summa med känt pris',data.pricedAmount),{label:'Rader med saknat pris',value:String(data.missingRows)}] : []),
      ],
      notes:[
        ...(data.preliminaryRows ? [`${data.preliminaryRows} preliminära eller uppskattade rader.`] : []),
        ...(data.reportConflicts || data.reportUnassignedRows ? ['Rapporten innehåller konflikter eller ofördelade rader för perioden.'] : []),
      ],
      columns:['Order','Datum','Projekt','Artikel','Belopp'],
      rows:rows.map(r=>[label(r.order),label(r.date),label(r.project),label(r.article),money(r.amount)]),
      rowLabel:`Visa orderrader (${rows.length} av ${data.rowCount})`,
      compare:previous ? `Jämför internöverföringen KST ${input.fromCenter} → ${input.toCenter} under ${previous}.` : undefined};
    }
    case 'stenaSettlement': {
      const prior=typeof input.month==='string' ? previousMonth(input.month) : null;
      const rows=list(data.rows).slice(0,10);
      return {...base,metrics:[
        metric('Avräknat enligt Stena',metrics.settled),metric('Workify',metrics.workify),metric('Stena Historik',metrics.history),
        metric('Inväntar avräkning',metrics.awaiting_amount),metric('Avräknad skillnad att följa upp',metrics.review_amount),
      ],
      notes:['Workify, Historik och avräkningen täcker olika urval. Öppna underlaget för att se vilka transporter som matchats.'],
      columns:['Bokning','Datum','Fordon','Workify','Historik','Avräknat'],
      rows:rows.map(r=>[label(r.booking),label(r.date),label(r.registration),money(r.workify),money(r.history),money(r.settled)]),
      rowLabel:`Visa bokningar (${rows.length} av ${data.count})`,
      compare:prior ? `Jämför Stenas avräkning och poster som inväntar avräkning under ${input.month} och ${prior}.` : undefined};
    }
    case 'workifyComparison': {
      const batch=object(data.batch);
      const imported=new Date(typeof batch.imported_at==='string' ? batch.imported_at : '');
      const changed=list(data.orders).filter(r=>typeof r.difference==='number' && r.difference!==0).slice(0,10);
      return {...base,metrics:[
        metric('Publicerad KPI',metrics.current_amount),metric('Senaste sparade export (statusurval)',metrics.latest_amount),
        metric('Differens, KPI minus export',metrics.difference),
      ],
      notes:[
        ...(typeof batch.file_name==='string' ? [batch.file_name] : []),
        ...(Number.isFinite(imported.getTime()) ? [`Importerat ${dateTime.format(imported)}.`] : []),
        ...(batch.status==='needs_review' ? ['Importen behöver granskas.'] : []),
        ...(metrics.order_partition_difference ? ['Rapporten visar en kontrolldifferens när orderbeloppen summeras.'] : []),
      ],
      columns:['Order','Kund','KPI','Export','Differens'],
      rows:changed.map(r=>{
        const order=label(r.order_no);
        return [/^[0-9]+$/.test(order) ? {text:order,href:`${source.href}&order=${order}#order-${order}`} : order,
          label(r.customer),money(r.current_amount),money(r.latest_amount),money(r.difference)];
      }),
      rowLabel:`Visa order med differens (${changed.length} av ${metrics.changed_orders ?? 'okänt antal'})`,
      compare:previous ? `Jämför Workify-exporten mot publicerad KPI för KST ${input.costCenter} under ${previous}.` : undefined};
    }
    default: return null;
  }
}

export function buildChatAnswer(text:string,finishReason:string,evidence:Iterable<Evidence>,results:ToolResult[]) {
  const byKey=new Map(Array.from(evidence,item=>[item.key,item]));
  const cards=new Map<string,ReportCard>();
  const trail=new Map<string,{name:string;status:SearchStatus;source?:Evidence}>();
  const emptyKeys=new Set<string>();
  for (const result of results) {
    const {toolName,input,output}=result;
    const key=object(output).source_key;
    const source=typeof key==='string' ? byKey.get(key) : undefined;
    const name=labels[toolName] ?? 'Humla';
    const status=readStatus(result);
    trail.set(source?.key ?? toolName+JSON.stringify(input),{name,status,source});
    if (source && (status==='empty' || status==='unavailable')) emptyKeys.add(source.key);
    if (!source || status==='empty' || status==='unavailable') continue;
    emptyKeys.delete(source.key);
    const report=reportCard(result,source);
    if (report) cards.set(source.key,report);
  }

  // Empty lookups and citations from earlier turns cannot support a factual answer.
  let reportExplanations=0;
  const cited=finishReason==='stop' ? text.split(/\n+/).filter(line=>{
    const refs=[...line.matchAll(/\[(K\d+)\]/g)];
    if (!refs.length || refs.some(([,key])=>!byKey.has(key)) || refs.every(([,key])=>emptyKeys.has(key))) return false;
    if (!refs.every(([,key])=>cards.has(key))) return true;
    // The cards already show the amounts and order samples without a model rewrite.
    if (/\d[\d\s.,]*(?:kr\b|SEK\b|kronor\b)|(?:bokning|order)\s+\d{3,}/i.test(line)) return false;
    return reportExplanations++<4;
  }) : [];
  const sources=[...byKey.values()].filter(item=>cited.some(line=>line.includes(`[${item.key}]`)));
  const checks=[...trail.values()];
  const incomplete=finishReason!=='stop' || checks.some(({status})=>status!=='found');
  const supported=cited.length>0 || cards.size>0;
  const status:SearchStatus=supported ? incomplete?'partial':'found'
    : checks.some(item=>item.status==='unavailable') ? 'unavailable'
    : checks.some(item=>item.status==='empty') ? 'empty' : 'clarify';
  const fallback:Record<SearchStatus,string>={
    found:'Här är resultatet från Humlas rapport.',partial:'Här är det underlag Humla kunde hämta.',
    empty:'Jag hittade inga träffar för urvalet.',unavailable:'En källa gick inte att läsa. Du kan försöka igen.',
    clarify:'Jag fick inte fram ett svar med källstöd. Vilken period, källa eller vilket ordernummer ska jag söka på?',
  };
  return {answer:cited.join('\n') || fallback[status],sources,reports:[...cards.values()],checks,status};
}

export function clarifyStena(question:string) {
  const plain=question.toLocaleLowerCase('sv-SE');
  if (plain.length>3900 || !/\bstena\b/.test(plain) || !/hur mycket|hur mkt|omfattning|volym/u.test(plain)
    || !/kört|körde|köra|transporter/u.test(plain)
    || /avräkn|faktur|intäkt|belopp|\bkr\b|kronor|i pengar|\bton\b|\blass\b|container|\btimmar\b|\bkilometer\b/u.test(plain)) return null;
  return {status:'clarify' as const, answer:'Vilket mått vill du se för Stena?',choices:[
    {label:'Körd intäkt',question:`${question} (Jag menar körd intäkt i kronor.)`},
    {label:'Avräknat',question:`${question} (Jag menar avräknat belopp.)`},
    {label:'Lass och containrar',question:`${question} (Jag menar outbound-lass och tömda inbound-containrar.)`},
  ]};
}
