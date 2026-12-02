import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {pathMeters} from '../src/lib/hub/route-bearing.ts';

const source=readFileSync(new URL('../src/lib/hub/route-bearing-detour.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const graph={};
new Function('require','exports',compiled)(()=>({pathMeters}),graph);
const {bk4WaypointOptions}=graph;
const p=(lng,lat=56)=>({lat,lng});
const start=p(14),end=p(14.03);
const road=(roadClass,...path)=>({roadClass,path});

test('en BK1-genväg ersätts med sammanhängande BK4-väg i förslaget',()=>{
  const northWest=p(14.006,56.012),northEast=p(14.024,56.012);
  const links=[road(1,start,end),road(4,start,northWest),road(4,northWest,northEast),road(4,northEast,end)];
  assert.deepEqual(bk4WaypointOptions(links,start,end),[[northWest,northEast]]);
});

test('BK4 med villkor kan ge ett eget alternativ medan lägre klasser utesluts',()=>{
  const north=p(14.015,56.017),south=p(14.015,55.998);
  const links=[road(2,start,end),road(4,start,north,end),road(5,start,south,end)];
  assert.deepEqual(bk4WaypointOptions(links,start,end),[[north],[south]]);
  assert.deepEqual(bk4WaypointOptions([road(4,start,north),road(1,north,south),road(4,south,end)],start,end),[]);
});

test('delar som korsar varandra utan gemensam nod kopplas inte ihop',()=>{
  const links=[road(4,start,p(14.03,56.03)),road(4,p(14,56.03),end)];
  assert.deepEqual(bk4WaypointOptions(links,start,end),[]);
});
