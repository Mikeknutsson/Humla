import test from 'node:test';
import assert from 'node:assert/strict';
import {matchWorkshopOrders,workshopDay} from '../src/lib/hub/workshop-order-match.ts';

const project={id:'humla-project-1',number:'9037',name:'ZPN318',center:'Transport'};
const order=(id,faults=[],title='Felrapport')=>({
  project,sharedProject:false,
  order:{id,order_number:id,vehicle:'ZPN318',vehicle_external_id:null,title,description:null,
    planned_start:'2026-09-15T07:00:00+02:00',planned_end:null,completed_at:'2026-09-15T14:00:00+02:00',
    planned_window_hours:7,linked_fault_count:faults.length,faults},
});
const row=(id,kind,text,quantity,extra={})=>({
  id,kind,text,quantity,project,nextOrder:'1',day:'2026-09-15',unit:'tim',source:'NeXT export',reference:'Rad 1',...extra,
});

test('article and approved time corroborate one occurrence without double-counting it',()=>{
  const [match,overlap]=matchWorkshopOrders([
    order('main',['ABS','Bredmarkerings skyltar fram']),
    order('overlap',['Bredmarkerings skyltar fram']),
  ],[
    row('diary','time','Rep av ABS samt bredmarkeringsskyltar',5,{approved:true}),
    row('article','article','Mekaniker',5,{code:'V-03'}),
  ]);
  assert.equal(match.status,'strong');
  assert.equal(match.hours,5);
  assert.equal(match.approval,'approved');
  assert.deepEqual(match.evidence.map(x=>x.assigned),[true,true]);
  assert.equal(overlap.status,'review');
  assert.equal(overlap.hours,null);
});

test('ties stay open and dissimilar jobs cannot claim their hours',()=>{
  const matches=matchWorkshopOrders([
    order('a',['Byt framruta']),order('b',['Byt framruta']),order('c',['Saknad reflex']),
  ],[row('diary','time','Byte av framrutan',3)]);
  assert.deepEqual(matches.map(x=>[x.status,x.hours]),[['review',null],['review',null],['review',null]]);
});

test('uses Swedish calendar days and only links evidence through the canonical ID',()=>{
  assert.equal(workshopDay('2026-09-14T22:00:00Z'),'2026-09-15');
  const unrelated={...project,id:'other-object'};
  const [match]=matchWorkshopOrders([order('a',['Service'])],[
    row('x','time','Service',4,{project:unrelated}),
    row('t','time','Service',8,{approved:false}),
    row('t2','time','Service',2,{approved:false}),
    row('article','article','Mekaniker',10,{code:'V-03'}),
  ]);
  assert.equal(match.hours,10);
  assert.equal(match.approval,'pending');
  assert.equal(match.evidence.length,3);
});
