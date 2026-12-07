import assert from 'node:assert/strict';
import test from 'node:test';
import {budgetMatches,monthsFor,referenceShares,seasonShares,totals} from '../src/lib/budget/model.ts';

test('verksamhetsår och referensserier använder september till augusti',()=>{
  const months=monthsFor(2026);
  assert.equal(months[0].period,'2026-09-01');
  assert.equal(months.at(-1).period,'2027-08-01');
  for(let column=0;column<4;column++) {
    assert.equal(referenceShares.reduce((sum,row)=>sum+row[column],0),100);
  }
});

test('säsongsandelar fördelar hela hundra procent även vid avrundning',()=>{
  assert.equal(seasonShares([0,0,-1]),null);
  const shares=seasonShares([11,13,0,45,2,0,8,66,8,1237,423,25]);
  assert.equal(shares.reduce((sum,value)=>sum+value,0),10000);
  assert.equal(shares[2],0);
});

test('budgetens resultat och overhead summeras i hela ören',()=>{
  const summary=totals([
    {kind:'revenue',category:'transport',amount:100.17},
    {kind:'cost',category:'personnel',amount:25.04},
    {kind:'cost',category:'overhead',amount:10.08},
    {kind:'cost',category:'fixed',amount:-0.01},
  ]);
  assert.equal(summary.cost,35.11);
  assert.equal(summary.result,65.06);
  assert.equal(summary.beforeOverhead,75.14);
});

test('budgetjämförelser använder samma urval och gräns för stängda månader',()=>{
  const selected={object_id:'bil-1',period:'2026-10-01',cost_center:'30',direction:'external'};
  const rows=[
    selected,
    {...selected,period:'2026-11-01'},
    {...selected,cost_center:'20'},
    {...selected,direction:'internal'},
    {...selected,object_id:'bil-2'},
  ];
  const filters={center:'30',direction:'external',unit:'bil-1',month:'ytd'};
  assert.deepEqual(rows.filter(budgetMatches('2026-10-01',filters)),[selected]);
  assert.deepEqual(rows.filter(budgetMatches('2026-10-01',{...filters,month:'2026-11-01'})),[rows[1]]);
});
