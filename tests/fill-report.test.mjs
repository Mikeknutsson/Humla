import test from 'node:test';
import assert from 'node:assert/strict';
import {quarterDates,quarterRows,fillTotals,analysisReady} from '../src/lib/hub/fill-report.ts';
test('Q1 period includes 31 March but report due is 30 March',()=>{
 assert.deepEqual(quarterDates(2027,1),{from:'2027-01-01',to:'2027-03-31',due:'2027-03-30'});
 assert.equal(quarterRows([{delivered_on:'2027-03-31'},{delivered_on:'2027-04-01'}],2027,1).length,1);
});
test('historical, held and rejected records do not become verified placed volume',()=>{
 const rows=[{disposition:'placed',volume_m3:10,tonnes:18,visual_check:true,analysis_id:'a'},
 {disposition:'historical',volume_m3:20,tonnes:40,visual_check:false,analysis_id:null},
 {disposition:'held',volume_m3:30,tonnes:50,visual_check:true,analysis_id:null},
 {disposition:'rejected',volume_m3:40,tonnes:60,visual_check:true,analysis_id:null},
 {disposition:'received',volume_m3:null,tonnes:5,visual_check:true,analysis_id:null}];
 const total=fillTotals(rows);assert.equal(total.volume,30);assert.equal(total.placed,10);assert.equal(total.tonnes,63);assert.equal(total.historical,20);assert.equal(total.missingVolume,1);assert.equal(total.unverified,1);assert.equal(total.held,1);
});
test('KM alone is not sufficient evidence',()=>{
 assert.equal(analysisReady({result:'km',accredited:true,sampler:'A',method:'B',parameters:'C',consultation_on:null,consultation_ref:''}),false);
 assert.equal(analysisReady({result:'km',accredited:true,sampler:'A',method:'B',parameters:'C',consultation_on:'2026-12-18',consultation_ref:'ref'}),true);
});