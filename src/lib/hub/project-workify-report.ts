export const workifyCategories={transport:'Transporter',material:'Material',tipp_deponi:'Tipp / deponi'} as const;
export type WorkifyCategory=keyof typeof workifyCategories;
export type WorkifyReportRow={id:string;date:string;order:string;reference:string;article:string;description:string;comment:string;category:WorkifyCategory;quantity:number|null;unit:string;amount:number;charged:number;status:string};
export type WorkifyReport={projectNumber:string;projectName:string;from:string;to:string;months:number[]|null;rows:WorkifyReportRow[];otherRows:number};
export const groupingLabels={all:'Samlat',ao:'Per arbetsorder / objekt',category:'Per kategori',order:'Per Workify-order',month:'Per månad'} as const;
export type WorkifyGrouping=keyof typeof groupingLabels;
export function isWorkifyCategory(value:string):value is WorkifyCategory{return Object.hasOwn(workifyCategories,value);}
export function normalizeWorkifyReference(value:unknown){
 const text=typeof value==='string'?value.trim().replace(/\s+/g,' '):'';
 const match=/^(AO|ÄTA)\s*[-:]?\s*0*(\d+)$/i.exec(text);
 return match?match[1].toLocaleUpperCase('sv-SE')+' '+Number(match[2]):text;
}
export function workifyNumber(value:unknown):number|null{
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 if(typeof value!=='string'||!value.trim())return null;
 const text=value.trim().replace(/[\s\u00a0]/g,'');
 const normalized=text.includes(',')?text.replaceAll('.','').replace(',','.'):text;
 if(!/^[+-]?\d+(?:\.\d+)?$/.test(normalized))return null;
 const n=Number(normalized);return Number.isFinite(n)?n:null;
}
export function workifyTotals(rows:WorkifyReportRow[]){
 const categories={transport:0,material:0,tipp_deponi:0};let total=0,charged=0;
 for(const r of rows){const cents=Math.round(r.amount*100);categories[r.category]+=cents;total+=cents;charged+=Math.round(r.charged*100);}
 return {transport:categories.transport/100,material:categories.material/100,tipp_deponi:categories.tipp_deponi/100,total:total/100,charged:charged/100,rows:rows.length};
}
export function groupWorkifyRows(rows:WorkifyReportRow[],grouping:WorkifyGrouping){
 const groups=new Map<string,WorkifyReportRow[]>();
 for(const r of rows){
  const key=grouping==='ao'?r.reference||'Utan arbetsorder / objekt':grouping==='category'?workifyCategories[r.category]:grouping==='order'?'Workify-order '+r.order:grouping==='month'?r.date.slice(0,7):'Samtliga orderrader';
  const list=groups.get(key)??[];list.push(r);groups.set(key,list);
 }
 return [...groups].sort(([a],[b])=>a.startsWith('Utan ')?1:b.startsWith('Utan ')?-1:a.localeCompare(b,'sv',{numeric:true})).map(([label,rows])=>({label,rows:[...rows].sort((a,b)=>a.date.localeCompare(b.date)||a.order.localeCompare(b.order,'sv',{numeric:true})||a.id.localeCompare(b.id)),totals:workifyTotals(rows)}));
}
