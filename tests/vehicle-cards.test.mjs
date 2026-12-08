import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import ts from 'typescript';
import {PDFDocument} from 'pdf-lib';
import * as XLSX from 'xlsx';

const cache=new Map();
const nativeRequire=createRequire(import.meta.url);
function load(path) {
  const full=resolve(path);
  if(cache.has(full))return cache.get(full);
  const compiled=ts.transpileModule(readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  cache.set(full,exports);
  const require=spec=>spec==='server-only'?{}:spec.startsWith('@/')?load('src/'+spec.slice(2)+'.ts'):
    spec.startsWith('.')?load(resolve(dirname(full),spec+'.ts')):nativeRequire(spec);
  Function('exports','require',compiled)(exports,require);
  return exports;
}
const {renderPdf,renderExcel}=load('src/lib/hub/vehicle-cards/export.ts');
const {reportRows}=load('src/lib/hub/vehicle-cards/data.ts');
const {registryFields}=load('supabase/functions/fordonskontrollen-technical-weights/registry.ts');
const day='2026-12-08';
const options={fields:['internal','year','inspection','inspectionResult'],transport:'material'};
const truck={id:'truck',reg:'AAA00A',kind:'truck',documents:[],weights:[],trailers:[],facts:{internal:{value:'9000',source:'Register',state:'verified'},year:{value:'2020',source:'Register',state:'review'}}};
const request={customer:'Test',project:'Projekt',reference:'Referens',options,selections:[{truck:'truck'}],documentIds:[],mode:'combined',issue:false};

test('Technical observations preserve zero false flags and distinguish vehicle year from confirmed manufacturing year',()=>{
  const facts=registryFields({internal_ref:'9000',traffic_registry:{
    identification:{year:2020},engine:{number_of_axles:4,emission_class:'EURO 6'},
    inspection:{prev_inspection:'2026-11-28',prev_inspection_result:'KBES',command_expires_at:'2026-12-28',driving_prohibited:false},
    status:{registration_inspection_first:'2020-05-01',first_time_in_traffic:'2020-05-18'},
  }},day);
  assert.equal(facts.year.review,true);
  assert.equal(facts.axleCount.value,4);
  assert.equal(facts.axles,undefined);
  assert.equal(facts.firstRegistered,undefined);
  assert.equal(facts.inspectionResult.value,'Krav på efterkontroll');
  assert.equal(facts.drivingProhibited.value,false);
  assert.equal(facts.protocolDate,undefined);
});

test('Pending follow-up and unverified weights block issue, while PDF and Excel previews omit preliminary weights',async()=>{
  const card={...truck,followUp:'2026-12-28',facts:{...truck.facts,inspectionResult:{value:'Krav på efterkontroll',source:'Register',state:'verified'}}};
  const assets=[{...truck,status:'active',suggested:false}];
  const technical={tareKg:14000,registeredKg:33000,carrierIncluded:true};
  const setup={workspace:{assets,version:1,config:{vehicles:{truck:{scope:'include',technical,evidence:{}}},carriers:[],pairs:[]}},assets:[card],carriers:[],areas:[]};
  const rows=reportRows(setup,request,day);
  assert.equal(rows[0].weights.BK1.status,'review');
  assert.equal(rows[0].weights.BK1.values,undefined);
  assert.ok(rows[0].problems.some(p=>p.includes('Efterkontroll krävs')));
  const attachment=await PDFDocument.create();
  attachment.addPage();
  const pdf=await PDFDocument.load(await renderPdf(rows,request,day,'Utkast',[{vehicle:'truck',filename:'intyg.pdf',data:await attachment.save()}],[]));
  assert.equal(pdf.getPageCount(),2);
  assert.deepEqual(pdf.getPage(0).getSize(),{width:595.28,height:841.89});
  const workbook=XLSX.read(renderExcel(rows,request,day,'Utkast',[]));
  const table=XLSX.utils.sheet_to_json(workbook.Sheets.Fordonsunderlag,{range:7});
  assert.equal(table[0].Bilnummer,'9000');
  assert.equal(table[0].Tillverkningsår,undefined);
  assert.equal(table[0]['Lastförmåga totalt BK1 (kg)'],undefined);
});
