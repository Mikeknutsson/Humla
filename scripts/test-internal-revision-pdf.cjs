const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
const Module=require('node:module');
const {PDFDocument}=require('pdf-lib');
const original=Module._extensions['.ts'];
Module._extensions['.ts']=(mod,file)=>mod._compile(ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,file);
(async()=>{
 try{
  const {internalPrintReport}=require('../src/lib/kpi/internal-print-report.ts');
  const base={row_id:'synthetic',source_key:'synthetic',order:'1',occurred_on:'2026-09-01',littra:'Test',project:'1',vehicle:'ABC123',article:'T1',description:'Transport',quantity:1,unit:'st',amount:125,category:'transport',ready:true,status:'changed',review_reason:'Revision'};
  const economy={period:{from:'2026-09-01',to:'2026-09-30'},version:1,created_at:'2026-10-01',generation:null,
   rows:[{...base,order_status:'Invoiced',driver:'Test',rate:125,original_amount:125,debit_amount:125,discount_amount:0,price_status:'internal_price_full',price_basis:'Fullt pris',estimated:false,preliminary:false,from_center:'10',to_center:'30',component:'original'}],
   totals:{},centers:[],projects:[],reconciliation:{},basis:'Synthetic'};
  const summary={transfers:[{fromCenter:'10',fromName:'Entreprenad',toCenter:'30',toName:'Transport',rows:[base]}]};
  const bytes=await internalPrintReport(economy,summary,'all');
  assert.ok(bytes);
  const pdf=await PDFDocument.load(bytes);
  assert.ok(pdf.getPageCount()>=2);
  console.log('PASS period PDF rendering for a revised order; valid multi-page document');
 }finally{if(original)Module._extensions['.ts']=original;else delete Module._extensions['.ts'];}
})().catch(error=>{console.error(error);process.exit(1);});
