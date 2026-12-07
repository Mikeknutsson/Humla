import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import ts from 'typescript';

// Load the same TypeScript modules as the dashboard without a separate build.
const modules=new Map();
function load(name) {
  if (!modules.has(name)) {
    const relative=name==='provider-registry'?'../supabase/functions/fordonskontrollen-technical-weights/registry.ts':
      `../src/lib/hub/vehicle-weights/${name}.ts`;
    const source=readFileSync(new URL(relative,import.meta.url),'utf8');
    const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const loaded={exports:{}};
    runInThisContext(`(function(exports,require){${js}\n})`)(loaded.exports,path=>load(path.slice(2)));
    modules.set(name,loaded.exports);
  }
  return modules.get(name);
}
const {calculate,calculateRoadWeights}=load('calculate');
const {assign,optimize,combinations}=load('optimize');
const {tableKg,minimumGap,axleKg,groupKg}=load('rules');
const {extractCandidates}=load('import');
const {defaultCarrier,inScope,vehiclePickerGroup}=load('model');

const evidence={origin:'manual',reference:'Syntetiskt testunderlag',verifiedOn:'2026-01-01'};
const date='2026-05-01';
const axle=(driven=false)=>({technicalKg:driven?11500:10000,driven,twin:true,air:true});
const asset=(reg,kind='truck',status='active')=>({id:reg,reg,kind,status,suggested:false});
function verified(technical,extra={}) {
  return {scope:'include',technical,evidence:Object.fromEntries(Object.keys(technical).map(k=>[k,evidence])),...extra};
}
function profile(emptyAxlesKg,payloadShares,carrierKg=0) {
  const values={emptyAxlesKg,payloadShares,carrierKg,equipmentKg:0,evidence};
  return {material:values,machine:values};
}
const truck=()=>verified({
  tareKg:10000,registeredKg:22000,technicalKg:22000,registeredPayloadKg:12000,body:'10',carrierIncluded:true,
  axleCount:2,axleGapsMm:[4500],axles:[axle(),axle(true)],groups:[],equipmentKg:0,
  profiles:profile([6000,4000],[0.4,0.6]),trainKg:74000,towKg:40000,lengthMm:8500,
});
const trailer=()=>verified({
  tareKg:9000,registeredKg:38000,technicalKg:38000,registeredPayloadKg:29000,body:'10',carrierIncluded:true,
  axleCount:4,axleGapsMm:[1400,5000,1400],axles:[axle(),axle(),axle(),axle()],
  groups:[{first:0,count:2,technicalKg:18000},{first:2,count:2,technicalKg:18000}],
  equipmentKg:0,profiles:profile([2250,2250,2250,2250],[0.25,0.25,0.25,0.25]),lengthMm:10000,
});
const pair=(truck,trailer,more={})=>({truck,trailer,zeroVertical:true,couplingKg:74000,gapMm:4400,lengthMm:19500,evidence,...more});
const config=(vehicles,pairs=[])=>({vehicles,pairs,carriers:[{id:'grus',name:'Grus-/schaktflak',kg:2500,assumed:true}]});
const scenario=(truck,trailer,more={})=>({truck,trailer,transport:'material',specialBk4:true,date,...more});
function workspace(assets,vehicles,pairs) {return {version:1,assets,config:config(vehicles,pairs)};}

// The registration numbers identify requested cases. Every weight below is synthetic.
test('KAN82N enkelbil, 07/09 grusflak tillkommer en gång och 10 ingår',()=>{
  for (const body of ['07','09','10']) {
    const t=truck();
    t.technical.body=body;
    t.technical.carrierIncluded=body==='10';
    if (body!=='10') t.technical.profiles=profile([7300,5200],[0.4,0.6],2500);
    const w=workspace([asset('KAN82N')],{KAN82N:t});
    const estimate=calculate(w,scenario('KAN82N',undefined,{truckCarrier:'grus'}));
    if (body!=='10') assert.equal(estimate.BK1.status,'preliminary');
    const result=calculate(w,scenario('KAN82N',undefined,{truckCarrier:'grus',truckCarrierKg:2500}));
    assert.equal(result.BK1.status,'verified');
    assert.equal(result.BK1.payloadKg,body==='10'?8000:5500);
    assert.equal(result.BK4.payloadKg,body==='10'?10000:6750);
    assert.equal(result.units[0].carrierAddedKg,body==='10'?0:2500);
  }
});
test('DFC86A + SDL07E: individuella axlar, boggi och registrerad last',()=>{
  const w=workspace([asset('DFC86A'),asset('SDL07E','trailer')],{DFC86A:truck(),SDL07E:trailer()},[pair('DFC86A','SDL07E')]);
  const r=calculate(w,scenario('DFC86A','SDL07E'));
  // Bil 18/20 t. På släpet ger två tekniska 18-tonsgrupper 36 t.
  assert.equal(r.BK1.grossKg,54000);
  assert.equal(r.BK4.grossKg,56000);
  assert.equal(r.BK1.payloadKg,35000);
  assert.equal(r.registeredKg,60000);
  assert.deepEqual(r.BK4.loadingKg,[10000,27000]);
  const winter=calculate(w,scenario('DFC86A','SDL07E',{date:'2026-12-01'}));
  assert.equal(winter.BK4.grossKg,50000);
  assert.match(winter.BK4.factor,/Vinterkrav, släpvagnens vikt högst 1,5 gånger bilens/);
});

test('preliminär lastfördelning följer samma ekipagetak och släpvagnsgräns',()=>{
  const t=truck();
  t.technical.towKg=33000;
  delete t.technical.profiles;
  const w=workspace([asset('truck'),asset('trailer','trailer')],{truck:t,trailer:trailer()},[
    pair('truck','trailer',{couplingKg:50000}),
  ]);
  const result=calculate(w,scenario('truck','trailer'));
  assert.equal(result.BK1.status,'preliminary');
  assert.equal(result.BK1.payloadKg,31000);
  assert.equal(result.BK1.loadingKg,null);
  assert.deepEqual(result.BK1.preliminaryLoadingKg,{truck:[7000,8000],trailer:[23000,24000]});
  const machine=calculate(w,scenario('truck','trailer',{transport:'machine'}));
  assert.equal(machine.BK4.payloadKg,24000);
  assert.deepEqual(machine.BK4.preliminaryLoadingKg,{truck:[0,0],trailer:[24000,24000]});
});

test('BK2 och BK3 beräknas för både verifierad och preliminär enkelbil',()=>{
  const t=truck();
  const w=workspace([asset('truck')],{truck:t});
  const result=calculateRoadWeights(w,scenario('truck'));
  assert.equal(result[0],result[1]);
  assert.equal(result[2].status,'verified');
  assert.equal(result[2].grossKg,18000);
  assert.equal(result[3].grossKg,15000);
  delete t.technical.profiles;
  const preliminary=calculateRoadWeights(w,scenario('truck'));
  assert.equal(preliminary[2].status,'preliminary');
  assert.equal(preliminary[2].grossKg,18000);
  assert.equal(preliminary[3].grossKg,15500);

  const full=workspace([asset('truck'),asset('trailer','trailer')],{truck:truck(),trailer:trailer()},[pair('truck','trailer')]);
  const combination=calculateRoadWeights(full,scenario('truck','trailer'));
  assert.ok(combination[3].payloadKg < combination[2].payloadKg);
  assert.ok(combination[2].payloadKg < combination[1].payloadKg);
});

test('BK2 och BK3 följer tabellstegen samt regler för axeltryck och kopplingsavstånd',()=>{
  assert.deepEqual([4799,4800,4999,5000,11399,11400,13399,13400,18499,18500].map(mm=>tableKg('BK2',mm)),
    [22000,22160,22160,22500,33040,38000,38000,38040,51040,51400]);
  assert.deepEqual([1999,2000,2400,21999,22000,22199,22200].map(mm=>tableKg('BK3',mm)),
    [12000,12500,13000,37000,37500,37500,37750]);
  assert.equal(axleKg('BK2',true),10000);
  assert.equal(axleKg('BK3',false),8000);
  assert.equal(groupKg(2,999,false,'BK3'),11500);
  assert.equal(groupKg(2,1300,false,'BK2'),16000);
  assert.equal(groupKg(3,2600,false,'BK2'),22000);
  assert.equal(groupKg(3,2600,false,'BK3'),13000);
  assert.equal(minimumGap('BK2',1,2),4000);
  assert.equal(minimumGap('BK3',2,3),Infinity);
});

test('Två boggier utan gruppintyg använder verifierade axelgränser preliminärt',()=>{
  const roadTrailer=trailer();
  const {groups,...technical}=roadTrailer.technical;
  const machineTrailer=verified({...technical,axles:[9000,9000,10000,10000].map(technicalKg=>({technicalKg})),
    axleGapsMm:[1360,6378,1810]}, {machineOnly:true});
  const w=workspace([asset('truck'),asset('ZPN318','trailer')],{truck:truck(),ZPN318:machineTrailer},[]);
  const input=scenario('truck','ZPN318',{transport:'machine'});
  const actual=calculate(w,input);
  assert.deepEqual(actual.units[1].estimatedBogieCapsKg,[18000,20000]);
  assert.equal(actual.BK1.status,'preliminary');
  assert.equal(actual.BK4.status,'preliminary');
  assert.ok(actual.BK4.missing.includes('ZPN318: verifierad axelgrupper'));
  machineTrailer.technical.axleGapsMm=[1250,6378,1810];
  const narrow=calculate(w,input);
  assert.deepEqual(narrow.units[1].estimatedBogieCapsKg,[16000,20000]);
  assert.equal(narrow.BK4.grossKg,actual.BK4.grossKg-2000);
  delete machineTrailer.evidence.axleGapsMm;
  assert.equal(calculate(w,input).units[1].estimatedBogieCapsKg,undefined);
});

test('Materialsläp får två containrar på fyra eller fem axlar, ett flak på tre och inget tillägg för fasta flak',()=>{
  const vehicles={
    LMT31J:truck(),
    RLW15A:verified({...trailer().technical,body:'07',carrierIncluded:true}),
    ULK38U:verified({...trailer().technical,body:'10',axleCount:3}),
    ANK13R:verified({...trailer().technical,body:'08',carrierIncluded:undefined,axleCount:3}),
    BXR446:verified({...trailer().technical,body:undefined,carrierIncluded:undefined}),
    OTG33J:verified({...trailer().technical,body:'07',carrierIncluded:undefined,axleCount:5}),
  };
  const assets=[asset('LMT31J'),...Object.keys(vehicles).slice(1).map(reg=>asset(reg,'trailer'))];
  const w=workspace(assets,vehicles,[]);
  w.config.carriers.push({id:'container-35-38-pair',name:'2 × container 35–38 m³',kg:6000,assumed:true});
  const fleet=combinations(w,{transport:'material',date,specialBk4:true});
  for (const [reg,preset,kg] of [
    ['RLW15A',undefined,0],['ULK38U',undefined,0],['ANK13R','grus',2500],
    ['BXR446','container-35-38-pair',6000],['OTG33J','container-35-38-pair',6000],
  ]) {
    assert.equal(defaultCarrier(w,reg,'material'),preset);
    const r=calculate(w,scenario('LMT31J',reg));
    assert.equal(r.units[1].carrierAddedKg,kg);
    assert.equal(fleet.results.find(row=>row.trailer===reg).units[1].carrierAddedKg,kg);
    if (kg) assert.equal(r.units[1].carrierAssumed,true);
  }
  const actual=calculate(w,scenario('LMT31J','BXR446',{trailerCarrierKg:5400}));
  assert.equal(actual.units[1].carrierAddedKg,5400);
  assert.equal(actual.units[1].carrierAssumed,false);
  assert.equal(calculate(w,scenario('LMT31J','RLW15A',{trailerCarrierKg:5400})).units[1].carrierAddedKg,0);
  assert.equal(calculate(w,scenario('LMT31J','BXR446',{transport:'machine'})).units[1].carrierAddedKg,undefined);
});
test('Maskinsläp och jiggar får inget löst flak och fordonslistorna använder teknisk typ',()=>{
  const vehicles={
    DFC86A:verified({...truck().technical,body:'09',carrierIncluded:false,groups:[{count:2}]}),
    HGL39H:verified({...truck().technical,body:'09',carrierIncluded:false,groups:[{count:3}]}),
    CXS239:truck(),
    ZPN318:verified({...trailer().technical,body:'01',carrierIncluded:undefined},{machineOnly:true}),
    ULK38U:verified({...trailer().technical,axleCount:3,hitchDcKn:134.5}),
    BDR12L:trailer(),
    SDL07E:verified({...trailer().technical,body:'07',carrierIncluded:undefined}),
  };
  const assets=Object.keys(vehicles).map((reg,index)=>asset(reg,index<3?'truck':'trailer'));
  const w=workspace(assets,vehicles,[]);
  assert.deepEqual(assets.map(a=>vehiclePickerGroup(w,a)),
    ['Boggi','Tridem','Fast flak','Maskinsläp','Jiggar med fast flak','Tippsläp','2-burkars släp']);
  for (const [reg,transport] of [['ZPN318','machine'],['ULK38U','material']]) {
    const calculation=calculate(w,scenario('DFC86A',reg,{transport,trailerCarrier:'grus',trailerCarrierKg:6000}));
    assert.equal(calculation.units[1].carrierKg,undefined);
    assert.equal(calculation.units[1].carrierAddedKg,0);
  }
  assert.equal(defaultCarrier(w,'DFC86A','machine'),'grus');
  assert.equal(calculate(w,scenario('DFC86A','ZPN318')).BK4.status,'blocked');
});

test('CXS239 + BDR12L och LMT31J + RLW15A hålls ihop',()=>{
  const specs=[pair('CXS239','BDR12L',{rule:'fixed'}),pair('LMT31J','RLW15A',{rule:'fixed'})];
  const w=workspace([asset('CXS239'),asset('LMT31J'),asset('BDR12L','trailer'),asset('RLW15A','trailer')],
    {CXS239:truck(),LMT31J:truck(),BDR12L:trailer(),RLW15A:trailer()},specs);
  for (const {truck,trailer} of specs) {
    assert.equal(calculate(w,scenario(truck,trailer)).BK1.status,'verified');
    assert.equal(calculate(w,scenario(truck)).BK1.status,'blocked');
  }
  assert.equal(calculate(w,scenario('CXS239','RLW15A')).BK4.status,'blocked');
  assert.equal(optimize(w,{transport:'material',date,specialBk4:true}).BK1.selected.length,2);
});
test('draglösa bilar är enkelbilar och ZPN318 är ett maskinsläp',()=>{
  const w=workspace([asset('SCO308'),asset('YPG213'),asset('YPG329'),asset('DFC86A'),asset('ZPN318','trailer')],
    {SCO308:{...truck(),noTow:true},YPG213:{...truck(),noTow:true},YPG329:{...truck(),noTow:true},
      DFC86A:truck(),ZPN318:{...trailer(),machineOnly:true}},[pair('DFC86A','ZPN318')]);
  for (const t of ['SCO308','YPG213','YPG329']) {
    assert.equal(calculate(w,scenario(t,'ZPN318')).BK4.factor,'Lastbilen saknar drag');
    assert.equal(calculate(w,scenario(t)).BK1.status,'verified');
  }
  assert.equal(calculate(w,scenario('DFC86A','ZPN318')).BK1.status,'blocked');
  const r=calculate(w,scenario('DFC86A','ZPN318',{transport:'machine'}));
  assert.equal(r.BK4.payloadKg,27000);
  assert.deepEqual(r.BK4.loadingKg,[0,27000]);
});
test('tridem + främre boggi: kort gap använder samtliga axelintervall',()=>{
  const t=truck();
  Object.assign(t.technical,{registeredKg:32000,technicalKg:32000,registeredPayloadKg:22000,
    axleCount:4,axleGapsMm:[4600,1300,1300],axles:[axle(),axle(true),axle(true),axle()],
    groups:[{first:1,count:3,technicalKg:24000}],profiles:profile([4000,2000,2000,2000],[0.25,0.25,0.25,0.25])});
  const w=workspace([asset('A'),asset('B','trailer')],{A:t,B:trailer()},[pair('A','B')]);
  assert.equal(minimumGap('BK1',3,2),5000);
  assert.equal(minimumGap('BK4',3,2),4000);
  assert.equal(calculate(w,scenario('A','B')).BK1.status,'verified');
  const before=calculate(w,scenario('A','B')).BK4.grossKg;
  w.config.pairs[0].gapMm=1100;
  const r=calculate(w,scenario('A','B'));
  assert.ok(r.BK4.grossKg<before);
  assert.match(r.BK4.factor,/Kort kopplingsavstånd/);
});
test('underlag saknas, för lätt fordon, fel typ och inaktivt fordon',()=>{
  const t=truck();
  delete t.technical.profiles;
  const w=workspace([asset('A'),asset('B','trailer'),asset('C','truck','inactive')],{A:t,B:trailer(),C:truck()},[]);
  assert.equal(calculate(w,scenario('A')).BK4.status,'preliminary');
  assert.equal(calculate(w,scenario('B')).BK1.factor,'Fel fordonsklass');
  assert.equal(calculate(w,scenario('C')).BK1.factor,'Fordonet är inaktivt');
  t.technical.registeredKg=3500;
  assert.equal(inScope(w.assets[0],w.config),false);
  t.technical={};
  assert.equal(calculate(w,scenario('A')).BK1.status,'missing');
});
test('tabellgränser följer bilagorna och BK1-släpregeln',()=>{
  for (const [bk,mm,kg] of [
    ['BK1',8249,32000],['BK1',8250,33000],['BK1',19599,62000],['BK1',19600,63000],
    ['BK1',20200,64000],['BK4',15799,63000],['BK4',15800,64000],['BK4',19699,72000],
    ['BK4',19700,73000],['BK4',20200,74000],
  ]) assert.equal(tableKg(bk,mm),kg);
  assert.equal(tableKg('BK1',7799,true),37000);
  assert.equal(tableKg('BK1',7800,true),38000);
});
test('flottoptimering väljer globalt optimum, respektive klass, inga dubbla släp',()=>{
  const ids=['A','B'], slaps=['X','Y'];
  const w=workspace([],{},[]);
  const row=(truck,trailer,bk1,bk4,status='verified')=>({truck,trailer,BK1:{status,payloadKg:bk1},BK4:{status,payloadKg:bk4}});
  const input={transport:'material',date,specialBk4:true};
  const data={truckIds:ids,trailerIds:slaps,results:[
    row('A','X',150,300),row('A','Y',140,140),row('B','X',149,149),row('B','Y',100,100),row('B',undefined,1000,1000,'preliminary'),
  ]};
  const best=optimize(w,input,data);
  assert.equal(best.BK1.payloadKg,289);
  assert.deepEqual(best.BK1.selected.map(r=>r.trailer),['Y','X']);
  assert.equal(best.BK4.payloadKg,400);
  assert.equal(new Set(best.BK4.selected.map(r=>r.trailer)).size,2);
  assert.equal(optimize(w,{...input,locks:[{truck:'A',trailer:'X'}]},data).BK1.payloadKg,250);
  assert.deepEqual(assign([[-10,-9],[-9,-1]]),[1,0]);
  const fleet=workspace([asset('A'),asset('X','trailer','inactive')],{A:truck(),X:trailer()},[]);
  assert.equal(combinations(fleet,input).trailerIds.length,0);
});
test('PDF-utdrag håller isär flera fordon, EU-viktkoder, konflikter och exakt match',()=>{
  const extracted=extractCandidates([{num:1,text:'Reg.nr: KAN82N\nTjänstevikt: 10 000 kg\nTotalvikt: 22 000 kg\nTeknisk totalvikt: 24 000 kg\nAntal axlar: 2\nAxelavstånd 1-2: 4500 mm\nReg.nr: SDL07E\n(F.1) 38000\n(F.2) 35000\nTotalvikt: 36000\n(G) 9000\nRegistreringsnummer: SDL07F\nTotalvikt: 30000'}],[asset('KAN82N'),asset('SDL07E','trailer')]);
  assert.deepEqual(extracted.map(r=>r.reg),['KAN82N','SDL07E','SDL07F']);
  assert.deepEqual(extracted[0].fields,{tareKg:10000,registeredKg:22000,technicalKg:24000,axleCount:2,axleGapsMm:[4500]});
  assert.deepEqual(extracted[1].ambiguous,['registeredKg']);
  assert.equal(extracted[1].fields.technicalKg,38000);
  assert.deepEqual(extracted[2].matches,[]);
});

test('BK4 över 64 ton kräver godkänt underlag och vid särskilda villkor 65 % på dubbelmonterade släpaxlar',()=>{
  const t=truck(), s=trailer();
  Object.assign(t.technical,{tareKg:12000,registeredKg:35000,technicalKg:35000,registeredPayloadKg:23000,
    axleCount:4,axleGapsMm:[5000,3500,3500],axles:[axle(),axle(true),axle(true),axle()],
    profiles:profile([3000,3000,3000,3000],[0.25,0.25,0.25,0.25]),lengthMm:13500});
  Object.assign(s.technical,{axles:[axle(),axle(),{...axle(),twin:false},{...axle(),twin:false}]});
  const p=pair('A','B',{gapMm:4400,lengthMm:25000,couplingKg:71000,bk4Over64:true});
  const w=workspace([asset('A'),asset('B','trailer')],{A:t,B:s},[p]);
  assert.equal(calculate(w,scenario('A','B')).BK4.grossKg,64000);
  assert.equal(calculate(w,scenario('A','B',{specialBk4:false})).BK4.grossKg,71000);
  p.bk4Over64=false;
  assert.equal(calculate(w,scenario('A','B',{specialBk4:false})).BK4.grossKg,64000);
});

test('delvis registerdata ger ett preliminärt tak och lämnar okänd utrustningsvikt tom',()=>{
  const a=verified({tareKg:12000,registeredKg:28000,axleCount:3,body:'09'});
  const w=workspace([asset('A')],{A:a},[]);
  const r=calculate(w,scenario('A',undefined,{truckCarrier:'grus'}));
  assert.equal(r.tareKg,null);
  assert.equal(r.BK1.status,'preliminary');
  assert.equal(r.BK1.payloadKg,13500);
  assert.deepEqual(r.BK1.preliminaryLoadingKg,{truck:[13500,13500],trailer:undefined});
  assert.equal(r.units[0].equipmentKg,undefined);
});

test('Fordonskontrolls trafikregister ger kg och millimeter utan att gissa teknisk total eller axelvärden',()=>{
  const {registryWeights,matchRegisteredVehicle}=load('provider-registry');
  const response={id:123,vrn:'ABC 12X',traffic_registry:{
    weights:{kerb:6050,total:40000,max_load:33950,allowed_load:31950,total_lowered:null,max_combined:66000},
    measurements:{length:15.52},coupling:{max_trailer_weight:38000},
  }};
  assert.deepEqual(registryWeights(response),{
    tareKg:6050,registeredKg:40000,registeredPayloadKg:33950,trainKg:66000,towKg:38000,lengthMm:15520,
  });
  assert.equal(matchRegisteredVehicle(response,'123','ABC12X'),true);
  assert.equal(matchRegisteredVehicle(response,'321','ABC12X'),false);
  assert.equal(matchRegisteredVehicle(response,'123','ABC12Y'),false);
  response.traffic_registry.weights.total_lowered=38000;
  assert.equal(registryWeights(response).registeredKg,undefined);
  response.traffic_registry.weights.total_lowered=null;
  response.traffic_registry.weights.max_load=31950;
  assert.equal(registryWeights(response).registeredPayloadKg,undefined);
  assert.deepEqual(registryWeights({traffic_registry:{weights:{kerb:null,total:0},measurements:{length:15000}}}),{});
});
test('Masshämtning fyller luckor, bevarar beslutad data och kräver en entydig matchning',()=>{
  const {mergeMissingRegistryFields}=load('registry-import');
  const baseline=config({A:truck(),B:verified({}),C:verified({},{scope:'exclude'})});
  const result=mergeMissingRegistryFields(baseline,[
    {reg:'ABC12X',matches:['A'],fields:{tareKg:11111,trainKg:60000}},
    {reg:'ABC12Y',matches:['B'],fields:{lengthMm:10000,tareKg:8000,ignored:123}},
    {reg:'ABC12Z',matches:['B','M'],fields:{trainKg:60000}},
    {reg:'ABC12V',matches:['C'],fields:{tareKg:8000}},
  ],date,'Fordonskontroll');
  assert.equal(result.vehicles,1);
  assert.equal(result.fields,2);
  assert.equal(result.config.vehicles.A.technical.tareKg,10000);
  assert.equal(result.config.vehicles.B.technical.trainKg,undefined);
  assert.deepEqual(result.config.vehicles.B.evidence.tareKg,{origin:'fordonskontrollen',reference:'Fordonskontroll · ABC12Y',verifiedOn:date});
  assert.equal(result.config.vehicles.C.technical.tareKg,undefined);
  assert.equal(baseline.vehicles.B.technical.tareKg,undefined);
});

test('Valt maskinflak eller enkel container på bil använder sin egen standardvikt',()=>{
  const tech={...truck().technical,body:'09',carrierIncluded:false,carrierKg:2500};
  const fixed=truck();
  const w=workspace([asset('truck'),asset('fixed')],{truck:verified(tech),fixed},[]);
  const carriers=[
    {id:'maskinflak-bil',name:'Maskinflak',kg:2530,assumed:true,vehicleKind:'truck'},
    {id:'container-35-38-bil',name:'Container 35–38 m³',kg:3000,assumed:true,vehicleKind:'truck'},
  ];
  w.config.carriers.push(...carriers,{id:'container-35-38-pair',name:'2 containrar',kg:6000,assumed:true});
  for (const carrier of carriers) {
    const selection={truckCarrier:carrier.id};
    assert.equal(calculate(w,scenario('truck',undefined,selection)).units[0].carrierAddedKg,carrier.kg);
    assert.equal(calculate(w,scenario('truck',undefined,selection)).units[0].carrierAssumed,true);
    assert.equal(calculate(w,scenario('truck',undefined,{...selection,truckCarrierKg:2750})).units[0].carrierAddedKg,2750);
    assert.equal(calculate(w,scenario('fixed',undefined,selection)).units[0].carrierAddedKg,0);
  }
  assert.equal(calculate(w,scenario('truck',undefined,{truckCarrier:'container-35-38-pair'})).units[0].carrierAddedKg,2500);
});
