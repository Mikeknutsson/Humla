import test from 'node:test';
import assert from 'node:assert/strict';
import {groupWorkshopOrders,localWorkshopDay,matchesWorkshopSearch,orderLane,weekEnd} from '../src/lib/hub/workshop-workspace.ts';
const today='2026-12-29';
const row=(fields={})=>({id:'1',order_number:'AO1',title:'Service',description:'Oljebyte',vehicle:'ALD61D',planned_start:'2026-12-29T08:00:00Z',planned_end:'2026-12-31T12:00:00Z',completed_at:null,linked_fault_count:0,updated_at:null,location:null,...fields});
test('uses Swedish calendar dates across UTC midnight',()=>assert.equal(localWorkshopDay('2026-12-29T23:30:00Z'),'2026-12-30'));
test('weeks cross calendar years correctly',()=>assert.equal(weekEnd(today),'2027-01-03'));
test('status groups preserve open orders and do not infer actual work',()=>{
 assert.equal(orderLane(row(),today),'week');
 assert.equal(orderLane(row({planned_end:'2026-12-28T15:00:00Z'}),today),'late');
 assert.equal(orderLane(row({planned_end:null}),today),'missing');
 assert.equal(orderLane(row({planned_start:'2027-01-04T08:00:00Z',planned_end:'2027-01-05T12:00:00Z'}),today),'upcoming');
 assert.equal(orderLane(row({completed_at:'2026-12-29T10:00:00Z'}),today),'done');
});
test('all open jobs remain visible regardless of age; only recent completed jobs are included',()=>{
 const groups=groupWorkshopOrders([row({id:'old',planned_start:'2025-01-01T10:00:00Z',planned_end:'2025-01-02T10:00:00Z'}),row({id:'done',completed_at:'2026-11-30T12:00:00Z'}),row({id:'older',completed_at:'2026-11-29T12:00:00Z'}),row({id:'future',completed_at:'2027-01-01T12:00:00Z'})],today);
 assert.deepEqual(groups.late.map(x=>x.id),['old']);
 assert.deepEqual(groups.done.map(x=>x.id),['done']);
});
test('search combines order, unit and work text',()=>{
 assert.equal(matchesWorkshopSearch(row(),'ald61d olje'),true);
 assert.equal(matchesWorkshopSearch(row(),'ald61d däck'),false);
});
import {featureForRequest,featureVisible,basesFor} from '../src/lib/hub/dashboard-features.ts';
test('the operational board uses dedicated permission independently of KPI',()=>{
 const feature=featureForRequest('/kpi/verkstad/arbetsorder/planering',new URLSearchParams());
 assert.equal(feature,'workshop_workspace');
 assert.equal(featureForRequest('/verkstad',new URLSearchParams()),feature);
 assert.equal(featureVisible(basesFor('supervisor',{'kpi.read':true}),feature),false);
 assert.equal(featureVisible(basesFor('supervisor',{'workshop.workspace.manage':true}),feature),true);
 assert.equal(featureVisible({...basesFor('supervisor',{'workshop.workspace.manage':true}),deniedFeatures:['workshop_workspace']},feature),false);
 assert.equal(featureVisible(basesFor('transport_admin',{'fleet.read':true}),feature),false);
});
import {isClosed,isLate,compareCases,matchesText} from '../src/lib/hub/workshop-workspace.ts';
test('operational status and priority sorting is independent from imported plan dates',()=>{
 const critical={priority:'critical',status:'new',due_on:'2027-01-02',updated_at:'2026-12-31',order_id:'b'};
 const normal={priority:'normal',status:'planned',due_on:'2026-12-30',updated_at:'2026-12-31',order_id:'a'};
 assert.equal(compareCases(critical,normal)<0,true);
 assert.equal(isLate(normal,'2026-12-31'),true);
 assert.equal(isLate({...normal,status:'done'},'2026-12-31'),false);
 assert.equal(isClosed('cancelled'),true);
 assert.equal(matchesText(['ALD61D','Hydraulslang','H-125'],'ald61d hydraul'),true);
});
