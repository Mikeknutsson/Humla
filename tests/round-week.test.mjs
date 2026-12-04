import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source=readFileSync(new URL('../src/lib/hub/route-week.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const exported={};
new Function('exports',js)(exported);
const {weekMonday,estimateDay,bestDayOrder,stopIncome}=exported;

const settings={start:'A',end:'A',departure:'06:00'};
const stop=(id,origin,destination,options={})=>({
  id,job:{origin,destination,source:'known',...options},service:'0',income:'',tons:'',locked:false,
});
const distances={A:0,B:10,C:20,D:30};
const leg=(from,to)=>{
  const miles=Math.abs(distances[from]-distances[to]);
  return Number.isFinite(miles)?{miles,minutes:miles*2}:null;
};

test('veckan börjar på måndag även över ett årsskifte',()=>{
  assert.equal(weekMonday('2027-01-03'),'2026-12-28');
});

test('tomsträckor och väntan ingår i planerad tid utan att väntan räknas som körtid',()=>{
  const result=estimateDay([
    stop('1','B','C',{timeStart:'07:00'}),
    stop('2','C','D',{source:'empty'}),
  ],settings,leg);
  assert.deepEqual([result.loaded,result.empty,result.driving,result.waiting,result.elapsed],[10,50,120,40,160]);
  assert.equal(estimateDay([stop('X','B','saknas')],settings,leg),null);
});

test('optimering prioriterar tidfönster och bevarar låsta körningars plats',()=>{
  const first=stop('1','B','C',{timeEnd:'06:45'});
  const later=stop('2','C','D');
  const fixed={...stop('3','D','A'),locked:true};
  const best=bestDayOrder([later,first,fixed],settings,leg);
  assert.deepEqual(best.order.map(item=>item.id),['1','2','3']);
  assert.equal(best.result.violations,0);
});

test('målpris för Stena behöver angivet tonnage och manuell intäkt går före',()=>{
  const stena=stop('1','B','C',{source:'stena',targetPricePerTon:125});
  assert.equal(stopIncome(stena),null);
  assert.equal(stopIncome({...stena,tons:'32,5'}),4062.5);
  assert.equal(stopIncome({...stena,tons:'32,5',income:'4200'}),4200);
  assert.equal(stopIncome(stop('2','B','C',{source:'empty'})),0);
});

test('nästa arbetsdag ärver slutorten och sista dagen återgår till Pukavik',()=>{
  const {connectedDay}=exported;
  const dates=['2026-12-07','2026-12-08','2026-12-09'];
  const defaults={start:'',end:'',departure:'06:00'};
  const days={
    [dates[0]]:{settings:defaults,stops:[stop('1','Pukavik','Vetlanda')]},
    [dates[2]]:{settings:defaults,stops:[stop('2','Vetlanda','Hjo')]},
  };
  assert.equal(connectedDay(days,dates,dates[0],defaults).end,'Vetlanda');
  assert.equal(connectedDay(days,dates,dates[2],defaults).start,'Vetlanda');
  assert.equal(connectedDay(days,dates,dates[2],defaults).end,'Pukavik');
  days[dates[0]].settings={...defaults,end:'Nybro'};
  assert.equal(connectedDay(days,dates,dates[2],defaults).start,'Nybro');
});

test('ett extra lass får inte göra nästa planerade stopp sent',()=>{
  const {compareExtraLoad}=exported;
  const anchor=stop('fixed','B','C',{timeEnd:'06:45'});
  const baseline=estimateDay([anchor],settings,leg);
  assert.equal(compareExtraLoad([baseline],[estimateDay([stop('extra','D','B'),anchor],settings,leg)]),null);
  const added=compareExtraLoad([baseline],[estimateDay([anchor,stop('extra','C','D')],settings,leg)]);
  assert.deepEqual(added,{miles:20,empty:10,minutes:40,paidHours:0});
});
