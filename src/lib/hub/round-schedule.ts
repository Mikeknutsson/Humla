export type Leg={miles:number;minutes:number};
export type Clock={day:number;minute:number;drive:number;continuous:number;work:number;start:number;nights:number};
export type Stop={day:number;minute:number;label:string};
export type Rules={days:number;nights:number;sunday:boolean;startWeekday:number;arrival:number;opening:number;closing:number;service:number};
export const initialClock=(minute:number):Clock=>({day:0,minute,drive:0,continuous:0,work:0,start:minute,nights:0});
export function scheduleStep(clock:Clock,leg:Leg,rules:Rules,service:boolean,label:string,window?:{day:number;earliest?:number;latest?:number}):{clock:Clock;stops:Stop[]}|null{
 const c={...clock},stops:Stop[]=[];
 if(!Number.isFinite(leg.minutes)||leg.minutes<0||!Number.isFinite(leg.miles)||leg.miles<0)return null;
 const weekday=()=> (rules.startWeekday+c.day)%7;
 const log=(label:string)=>stops.push({day:c.day,minute:c.minute,label});
 function rest(){
   if(c.day+1>=rules.days||c.nights>=rules.nights)return false;
   log('Dygnsvila (minst 11 timmar)');
   const next=Math.max(0,c.minute+660-1440);
   c.day++;c.nights++;c.minute=next;c.start=next;c.drive=0;c.continuous=0;c.work=0;return true;
 }
 function pause(){
   if(c.minute+45>Math.min(1440,c.start+780))return rest();
   log('Rast 45 min');c.minute+=45;c.continuous=0;return true;
 }
 let remaining=Math.ceil(leg.minutes);
 while(remaining>0){
   if(weekday()===0&&!rules.sunday)return null;
   if(c.continuous>=270||c.work>=360){if(!pause())return null;c.work=0;}
   const step=Math.min(remaining,540-c.drive,270-c.continuous,360-c.work,Math.min(1440,c.start+780)-c.minute);
   if(step<=0){if(!rest())return null;continue;}
   c.minute+=step;c.drive+=step;c.continuous+=step;c.work+=step;remaining-=step;
 }
 if(service){
   while(true){
     if(window&&c.day>window.day)return null;
     const earliest=Math.max(rules.opening,window?.earliest??0);
     const latest=Math.min(rules.arrival,rules.closing-rules.service,window?.latest==null?1440:window.latest-rules.service);
     if((window&&c.day<window.day)||weekday()===0||weekday()===6||c.minute>latest){if(!rest())return null;continue;}
     if(c.minute<earliest){c.minute=earliest;log('Väntan till öppning avslutad');}
     if(c.work+rules.service>360){if(!pause())return null;c.work=0;continue;}
     if(c.minute>latest||c.minute+rules.service>c.start+780){if(!rest())return null;continue;}
     log(label);c.minute+=rules.service;c.work+=rules.service;break;
   }
 }else log(label);
 return {clock:c,stops};
}
