import test from 'node:test';
import assert from 'node:assert/strict';
import {monthlyOverview,monthlyAccountingStatus,monthlyCoverageNote} from '../src/lib/kpi/monthly-report.ts';

const period=(result)=>({
 recorded_revenue:900,internal_revenue:100,cost:500,
 metrics:[{key:'result',value:result,status:result==null?'missing':'estimate'}],
 coverage:{requested_months:[9,10,11],revenue_months:3,cost_months:2},
});

test('leadership overview uses reported results and labels internal billing as included',()=>{
 const rows=monthlyOverview({month:period(399.5),ytd:period(null),previous:{month:period(200),ytd:period(300)}});
 assert.equal(rows[1].label,'Varav intern debitering');
 assert.deepEqual(rows[3].values,[399.5,undefined,200,300]);
});

test('absence of a comparison file cannot be presented as a reconciliation',()=>{
 assert.equal(monthlyAccountingStatus({accounting_basis:{fortnox_verified:true}}).tone,'review');
 assert.equal(monthlyAccountingStatus({accounting_basis:{reference_file:'Ekonomi.xlsx',fortnox_verified:false}}).tone,'review');
 assert.equal(monthlyAccountingStatus({accounting_basis:{reference_file:'Ekonomi.xlsx',fortnox_verified:true}}).tone,'matched');
 assert.match(monthlyCoverageNote(period(400)),/kostnadsunderlag 2 av 3/);
});
