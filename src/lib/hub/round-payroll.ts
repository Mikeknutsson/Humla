export type RoundPayrollSettings={hourly:number;weeklyHours:number;overtimeMultiplier:number};
export type PaidDay={day:number;paid:number};
export function roundPayroll<T extends PaidDay>(daily:T[],startDate:string,settings:RoundPayrollSettings|null){
 const week=(day:number)=>{
  const d=new Date(Date.parse(startDate+'T12:00:00Z')+day*86400000);
  return Math.floor((d.getTime()-(d.getUTCDay()+6)%7*86400000)/86400000);
 };
 const totals=new Map<number,number>();
 for(const d of daily){const w=week(d.day);totals.set(w,(totals.get(w)??0)+d.paid/60);}
 return daily.map(d=>{
  const hours=d.paid/60,total=totals.get(week(d.day))??0;
  const regular=settings&&total>0?hours*Math.min(1,settings.weeklyHours/total):null;
  const overtime=regular===null?null:hours-regular;
  const cost=settings&&regular!==null&&overtime!==null?(regular+overtime*settings.overtimeMultiplier)*settings.hourly:null;
  return {...d,regular,overtime,cost};
 });
}
