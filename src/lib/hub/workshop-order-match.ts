export type WorkshopOrder = {
  id:string; order_number:string|null; title:string|null; description:string|null; vehicle:string|null;
  vehicle_external_id:string|null; planned_start:string|null; planned_end:string|null; completed_at:string|null;
  planned_window_hours:number|null; linked_fault_count:number; faults:string[];
};

export type WorkshopProject = {id:string; number:string; name:string; center:string};
export type WorkshopEvidence = {
  id:string; project:WorkshopProject; nextOrder:string; day:string; text:string;
  quantity:number|null; unit:string; kind:'article'|'time'; source:string; reference:string;
  approved?:boolean; code?:string;
};
export type WorkshopInput = {order:WorkshopOrder; project:WorkshopProject|null; sharedProject:boolean};
export type MatchStatus = 'strong'|'likely'|'review'|'none'|'unresolved';
export const workshopMatchLabels:Record<MatchStatus,string> = {
  strong:'Stark träff', likely:'Trolig träff', review:'Behöver granskas',
  none:'Ingen träff i underlaget', unresolved:'NeXT-projekt saknas',
};
export type EvidenceMatch = WorkshopEvidence & {assigned:boolean; reason:string};
export type WorkshopMatch = WorkshopInput & {
  status:MatchStatus; hours:number|null; approval:'approved'|'pending'|'unknown';
  evidence:EvidenceMatch[];
};

const stockholmDate = new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit',
});
export function workshopDay(value:string|null|undefined) {
  return value ? stockholmDate.format(new Date(value)) : null;
}
export function shiftWorkshopDay(day:string, by:number) {
  return new Date(Date.parse(day)+by*86400000).toISOString().slice(0,10);
}
const dayDistance = (a:string,b:string) => Math.abs(Date.parse(a)-Date.parse(b))/86400000;

const workTerms:Record<string,RegExp> = {
  abs:/\babs\b/, skylt:/bredmarkerings\s*skylt|markeringsskylt/, reflex:/reflex/,
  service:/\bservic[ea]\b|\d+\s*(?:h|timmar)[ -]*service/, besiktning:/\bbesikt|\bkbes\b/,
  sprängruta:/sprängrut/, ruta:/vindrut|framrut|\brut(?:a|an|or|orna)\b/, skopa:/skop/,
  kardan:/kardan|knutkors/, slang:/hydraul\w*\s*slang|hydral\w*\s*slang|\bslang(?:en|ar|arna)?\b/,
  hydraulik:/hydr[ao]ul|hydral|\boljeläck/, diesel:/diesel\s*tank/, grip:/grip\w*/,
  punktering:/punkter|pyspunk/, vinda:/slang\s*vind|\bvind(?:a|an)\b/, kontakt:/elkontakt|\bkontakt(?:en)?\b/,
  snabbkoppling:/faster\s*koppl|snabbkoppl/, axel:/differential|axelläck/,
  svets:/svets/, band:/\bband(?:et|en)?\b/, belysning:/belysning|bromsljus|dimljus|\blykt/,
  vantskruv:/vantskruv/, startproblem:/startar inte|inte startar|startproblem/,
};
const generic = new Set(['service','svets','hydraulik','belysning']);
const terms = (text:string) => Object.entries(workTerms).filter(([,pattern])=>pattern.test(text.toLocaleLowerCase('sv-SE'))).map(([term])=>term);

function candidate(order:WorkshopOrder,row:WorkshopEvidence) {
  const start=workshopDay(order.planned_start);
  const end=workshopDay(order.completed_at??order.planned_end)??start;
  const dates=[start,end].filter((d):d is string=>Boolean(d)).sort();
  if(!dates.length)return null;
  const first=dates[0],last=dates.at(-1)!;
  const near=dates.some(d=>dayDistance(d,row.day)<=2);
  const inside=row.day>=first&&row.day<=last;
  if(!near&&(!inside||dayDistance(first,last)>35))return null;

  const orderTerms=terms([order.title,order.description,...order.faults].filter(Boolean).join(' '));
  const common=terms(row.text).filter(t=>orderTerms.includes(t));
  const specific=common.filter(t=>!generic.has(t));
  const closedBefore=row.day>(workshopDay(order.completed_at)??'9999-12-31');
  // A booking from an external service is weaker evidence for a workshop article.
  const external=/^service scania|\bkbes\b/i.test(order.title??'');
  let score=0;
  if(row.kind==='time' && common.length) {
    const dated=inside && !closedBefore;
    score=(dated?3:1)+specific.length*3+(common.length-specific.length)*2;
    if(/\bsamt\b|\boch rep\b/i.test(row.text)&&common.length===1)score=Math.min(score,4);
  }
  if(row.kind==='article' && inside && !external && row.unit==='tim' && row.code==='V-01' && orderTerms.includes('svets'))score=3;
  return {score,inside,common,external};
}

export function matchWorkshopOrders(orders:WorkshopInput[],rows:WorkshopEvidence[]):WorkshopMatch[] {
  const byProject=new Map<string,WorkshopEvidence[]>();
  for(const row of rows) {
    const list=byProject.get(row.project.id)??[];
    list.push(row);
    byProject.set(row.project.id,list);
  }
  const claims=new Map<string,Array<{orderId:string;score:number}>>();
  const prepared=orders.map(input=>{
    const candidates=(byProject.get(input.project?.id??'')??[]).flatMap(row=>{
      const match=candidate(input.order,row);
      if(!match)return [];
      const score=input.sharedProject&&match.score<6 ? 0 : match.score;
      if(score>=3) {
        const list=claims.get(row.id)??[];
        list.push({orderId:input.order.id,score});
        claims.set(row.id,list);
      }
      return [{row,...match,score}];
    });
    return {input,candidates};
  });
  const won=new Map<string,string>();
  for(const [id,list] of claims) {
    list.sort((a,b)=>b.score-a.score);
    if(list.length===1||list[0].score>list[1].score)won.set(id,list[0].orderId);
  }
  // Link corroborating articles to the uniquely supported time on that day.
  const days=new Map<string,Set<string>>();
  const dayKey=(row:WorkshopEvidence)=>JSON.stringify([row.project.id,row.nextOrder,row.day]);
  for(const {input,candidates} of prepared) for(const {row} of candidates) {
    if(row.kind!=='time'||won.get(row.id)!==input.order.id)continue;
    const owners=days.get(dayKey(row))??new Set<string>();
    owners.add(input.order.id);
    days.set(dayKey(row),owners);
  }
  return prepared.map(({input,candidates})=>{
    const evidence=candidates.map(({row,score,common,inside,external})=>{
      const sameDay=days.get(dayKey(row));
      const assigned=row.kind==='time'
        ? won.get(row.id)===input.order.id
        : sameDay?.size===1 ? sameDay.has(input.order.id) : !sameDay && won.get(row.id)===input.order.id;
      const reason=assigned
        ? row.kind==='article'&&sameDay ? 'Artikel på samma NeXT-arbetsorder och datum' : common.join(', ')||'Samma arbetskategori och period'
        : claims.has(row.id)||sameDay ? 'Kopplingen behöver granskas eller tillhör en annan order' :
          external ? 'Bokning hos extern verkstad eller besiktning' :
          inside ? 'Samma projekt och datum. Arbetsbeskrivningen behöver jämföras.' : 'Samma projekt nära orderdatumet';
      return {...row,assigned,reason,score};
    });
    const diaries=evidence.filter(row=>row.kind==='time'&&row.assigned);
    const articleHours=evidence.filter(row=>row.kind==='article'&&row.assigned&&row.unit==='tim'&&!days.has(dayKey(row)));
    const counted=[...diaries,...articleHours];
    const maxScore=Math.max(0,...diaries.map(row=>row.score));
    const status:MatchStatus=maxScore>=5&&!input.sharedProject?'strong':counted.length?'likely':
      evidence.length?'review':input.project?'none':'unresolved';
    const approval=diaries.some(row=>row.approved===false)?'pending':
      diaries.length&&diaries.every(row=>row.approved===true)&&!articleHours.length?'approved':'unknown';
    return {...input,status,hours:counted.length?Math.round(counted.reduce((sum,row)=>sum+(row.quantity??0),0)*1000)/1000:null,
      approval,evidence:evidence.sort((a,b)=>Number(b.assigned)-Number(a.assigned)||b.day.localeCompare(a.day))};
  });
}

type ImportedTime = {
  batchId:string; importedAt:string; employeeLabel:string|null; employeeNumber:string|null;
  role:string|null; timeCode:string|null; row:WorkshopEvidence;
};
const canonicalText=(value:string|null|undefined)=>(value??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('sv-SE');

export function deduplicateWorkshopTime(entries:ImportedTime[]):WorkshopEvidence[] {
  const employeeNumbers=new Map<string,Set<string>>();
  for(const entry of entries) {
    const name=canonicalText(entry.employeeLabel),number=canonicalText(entry.employeeNumber);
    if(!name||!number)continue;
    const numbers=employeeNumbers.get(name)??new Set<string>();
    numbers.add(number);
    employeeNumbers.set(name,numbers);
  }
  const occurrences=new Map<string,number>(),latest=new Map<string,ImportedTime>();
  for(const entry of entries) {
    const {row}=entry;
    const name=canonicalText(entry.employeeLabel),number=canonicalText(entry.employeeNumber);
    // Name is the common field in the historical imports. Filtered exports can omit the employee number.
    // Keep distinct employee numbers apart if a name is shared.
    const employee=name ? [name,(employeeNumbers.get(name)?.size??0)>1 ? number||row.id : ''] : [number||row.id];
    const signature=JSON.stringify([row.project.id,row.project.number,row.day,row.nextOrder,employee,
      row.quantity,canonicalText(entry.role),canonicalText(entry.timeCode),canonicalText(row.text)]);
    const withinBatch=JSON.stringify([entry.batchId,signature]);
    const occurrence=(occurrences.get(withinBatch)??0)+1;
    occurrences.set(withinBatch,occurrence);
    const key=JSON.stringify([signature,occurrence]),existing=latest.get(key);
    if(existing&&(existing.row.approved&&!row.approved||
      Boolean(existing.row.approved)===Boolean(row.approved)&&existing.importedAt>=entry.importedAt))continue;
    latest.set(key,entry);
  }
  return [...latest.values()].map(({row})=>row);
}
