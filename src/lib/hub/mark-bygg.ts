import 'server-only';
import {yardAccess} from './sortergard-server';

export type MarkByggRow = {
  id:string; order_no:string|null; first_day:string; last_day:string;
  project:string|null; customer:string|null; address_candidate:string|null;
  origin:string|null; tickets:string|null; verified_origin:boolean;
  workify_tonnes:number|null; flintab_tonnes:number|null; payable_tonnes:number|null;
  source:string; quantity_issue:string|null; flow:string;
};
export type MarkByggReport = {
  month:string; rate:number; tonnes:number; amount:number; reviewCount:number;
  originReviewCount:number; rows:MarkByggRow[];
};
export function currentMonth() {
  const local = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit'}).format(new Date());
  return local.slice(0,7);
}
export function validMonth(value:string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value) && value >= '2025-01' && value <= currentMonth();
}
export async function markByggReport(month:string) {
  const access=await yardAccess();
  if (!access) return {status:403 as const,report:null};
  if (!validMonth(month)) return {status:400 as const,report:null};
  const {data,error}=await access.db.rpc('hub_mark_bygg_monthly',{p_tenant:access.tenantId,p_month:month+'-01'});
  if(error||!data) return {status:502 as const,report:null};
  return {status:200 as const,report:data as MarkByggReport};
}
export function originLabel(row:MarkByggRow) {
  return row.verified_origin?'Verifierad':'Ursprung behöver verifieras';
}
