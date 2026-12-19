import test from 'node:test';
import assert from 'node:assert/strict';
import {basesFor,basePermissionState,featureForRequest,featureVisible,dashboardFeatures} from '../src/lib/hub/dashboard-features.ts';
const q=(v='')=>new URLSearchParams(v);
test('unique catalogue IDs and routes',()=>{assert.equal(new Set(dashboardFeatures.map(f=>f.id)).size,dashboardFeatures.length);for(const f of dashboardFeatures){const [path,query]=f.href.split('?');assert.equal(featureForRequest(path,q(query)),f.id);}});
test('existing supervisor stays scoped',()=>{const access=basesFor('supervisor',{'ton_price.use':true});assert.equal(featureVisible(access,'foreman'),true);assert.equal(featureVisible(access,'ton_price'),true);assert.equal(featureVisible(access,'overview'),false);assert.equal(featureVisible({...access,deniedFeatures:['foreman']},'foreman'),false);});
test('transport rights and explicit weights deny',()=>{const access=basesFor('transport_admin',{'transport.workspace.manage':true,'transport.documents.use':true},{'vehicle_weights.use':false});assert.equal(featureVisible(access,'weights'),false);assert.equal(featureVisible(access,'documents'),true);assert.equal(featureVisible(access,'waste'),true);assert.equal(featureVisible({...access,deniedFeatures:['documents']},'documents'),false);});
test('direct request matching and nested paths',()=>{assert.equal(featureForRequest('/kpi',q('view=kpi&cost_center=20')),'recycling');assert.equal(featureForRequest('/kpi',q('view=kpi&cost_center=30')),'transport_economy');assert.equal(featureForRequest('/kpi/verkstad/arbetsorder/123',q()),'workorders');assert.equal(featureForRequest('/api/kpi/fordonsunderlag',q()),'vehicle_cards');assert.equal(featureForRequest('/kpi/login',q()),undefined);assert.equal(featureForRequest('/kpi/anvandare',q()),undefined);assert.equal(featureForRequest('/kpi/verktyg',q()),undefined);assert.equal(featureForRequest('/kpi/transportadministration/transportdokument/bibliotek/123/pdf',q()),'documents');});

test('effective and direct data permissions are distinguished',()=>{
 const transport={'transport.workspace.manage':true};
 assert.deepEqual(basePermissionState('vehicle_weights.use',transport),{effective:true,direct:false,inherited:'Transportadministration',canDenyInheritance:true,individuallySet:false});
 assert.equal(basePermissionState('vehicle_weights.use',transport,{'vehicle_weights.use':false}).effective,false);
 const manage={'kpi.manage':true,'kpi.read':true};
 assert.equal(basePermissionState('transport.documents.use',manage).inherited,'KPI-administration');
 assert.equal(basePermissionState('ton_price.use',transport).inherited,'Transportadministration');
 assert.equal(basePermissionState('fleet.read',{'fleet.read':true},{'fleet.read':true}).individuallySet,true);
 assert.equal(basePermissionState('fleet.read',{}).effective,false);
});
