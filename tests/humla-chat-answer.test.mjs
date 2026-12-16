import test from 'node:test';
import assert from 'node:assert/strict';
import {buildChatAnswer,clarifyStena,previousMonth} from '../src/lib/ai/chat-answer.ts';

const first={key:'K1',title:'Workify · KST 30',date:'2026-11-01 – 2026-11-30',href:'/kpi/workify-avstamning?page=0'};
const second={key:'K2',title:'Stena · avräkningskontroll',date:'2026-11',href:'/kpi/transportadministration/avrakningskontroll?month=2026-11'};
const workify={
  toolName:'workifyComparison',input:{from:'2026-11-01',to:'2026-11-30',costCenter:'30'},
  output:{source_key:'K1',available:true,batch:{status:'completed',file_name:'Export.xlsx',imported_at:'2026-12-16T08:00:00Z'},
    totals:{current_amount:1250,latest_amount:1000,difference:250,changed_orders:1},
    orders:[{order_no:'123',customer:'Stena',current_amount:1250,latest_amount:1000,difference:250}]},
};
const stena={
  toolName:'stenaSettlement',input:{month:'2026-11'},
  output:{source_key:'K2',available:true,totals:{workify:1250,history:1300,settled:1000,awaiting_amount:100},rows:[]},
};
const swedishMoney=value=>new Intl.NumberFormat('sv-SE',{style:'currency',currency:'SEK'}).format(value);

test('one question preserves both report results and their own amounts and periods',()=>{
  const result=buildChatAnswer('KPI och export har en avvikelse. [K1]\nStena täcker ett annat urval. [K2]',
    'stop',[first,second],[workify,stena]);
  assert.equal(result.status,'found');
  assert.equal(result.checks.length,2);
  assert.deepEqual(result.sources,[first,second]);
  const [comparison,settlement]=result.reports;
  assert.equal(comparison.metrics.find(metric=>metric.label.startsWith('Differens')).value,swedishMoney(250));
  assert.equal(settlement.metrics.find(metric=>metric.label==='Inväntar avräkning').value,swedishMoney(100));
  assert.equal(comparison.rows[0][0].href,'/kpi/workify-avstamning?page=0&order=123#order-123');
  assert.match(comparison.compare,/2026-11 och 2026-10/);
});

test('missing prices and a failed second source stay visible beside the supported figures',()=>{
  const result=buildChatAnswer('', 'stop',[first],[{
    toolName:'internalTransfers',input:{},output:{source_key:'K1',rowCount:3,missingRows:1,amountExVat:null,pricedAmount:600},
  },{toolName:'apiSyncHistory',input:{page:0},output:{error:'Åtkomst saknas'}}]);
  assert.equal(result.status,'partial');
  assert.equal(result.checks[1].status,'unavailable');
  assert.equal(result.reports[0].metrics[0].value,'Saknas');
  assert.equal(result.reports[0].metrics[2].value,swedishMoney(600));
});

test('unsupported passages and unavailable or empty results do not generate numeric answers',()=>{
  const empty={toolName:'findImportedFiles',input:{},output:{source_key:'K1',rows:[]}};
  const result=buildChatAnswer('Vi hittade en import värd 17 kr. [K1]\nDet är totalt 50 kr. [K9]', 'stop',[first],[empty]);
  assert.equal(result.status,'empty');
  assert.doesNotMatch(result.answer,/17|50/);
  assert.equal(result.checks[0].source,first);
  assert.equal(buildChatAnswer('Belopp 458 kr.','stop',[],[]).status,'clarify');
});

test('ambiguous Stena question offers supported interpretations without changing its period',()=>{
  const result=clarifyStena('Hur mycket körde vi åt Stena i november?');
  assert.equal(result.choices.length,3);
  assert.ok(result.choices.every(choice=>choice.question.includes('november')));
  assert.equal(clarifyStena('Hur mycket körde vi åt Stena i kronor i november?'),null);
  assert.equal(previousMonth('2027-01'),'2026-12');
});

test('report cards replace repeated AI-generated amounts and row examples',()=>{
  const text='Rapporten behöver kontrolleras. [K1]\nDet skiljer 900 kr. [K1]\nOrder 123 kostar 500. [K1]';
  const result=buildChatAnswer(text,'stop',[first],[workify]);
  assert.equal(result.answer,'Rapporten behöver kontrolleras. [K1]');
  assert.equal(result.reports[0].metrics[2].value,swedishMoney(250));
});
