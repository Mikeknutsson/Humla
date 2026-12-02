import {finalBearingRestrictionStart,transferSearchPoint,transferTrips} from '../src/lib/hub/route-bearing-transfer.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyBearing,mostRestrictiveRoadClass,pathMeters} from '../src/lib/hub/route-bearing.ts';
import {decodeRoutePath,encodeRoutePath,simplifyRoutePath,maxRoutePoints} from '../src/lib/hub/route-bearing-path.ts';

const point=(east,north=0)=>({lat:56+north/111195,lng:14+east/(111195*Math.cos(56*Math.PI/180))});
test('a short BK1 interruption is retained between BK4 sections',()=>{
  const path=[point(0),point(150),point(300)];
  const roads=[
    {roadClass:4,path:[point(0),point(125)]},
    {roadClass:1,path:[point(125),point(170)]},
    {roadClass:5,path:[point(170),point(300)]},
  ];
  const sections=classifyBearing(path,roads);
  assert.deepEqual(sections.map(s=>s.roadClass),[4,1,5]);
  assert.ok(sections[1].toMeters-sections[1].fromMeters>=30);
  assert.ok(Math.abs(sections.at(-1).toMeters-pathMeters(path))<1);
});

test('missing data remains unknown and a perpendicular flyover cannot classify a ramp',()=>{
  const path=[point(0),point(300)];
  const sections=classifyBearing(path,[
    {roadClass:4,path:[point(0),point(100)]},
    {roadClass:4,path:[point(150,-100),point(150,100)]},
  ]);
  assert.deepEqual(sections.map(s=>s.roadClass),[4,0]);
  assert.equal(classifyBearing(path,[])[0].roadClass,0);
});

test('nearby aligned roads with lower or unknown bearing are handled conservatively',()=>{
  const path=[point(0),point(100)];
  const road={roadClass:4,path};
  for(const code of [1,2,3,5,0]){
    assert.equal(classifyBearing(path,[road,{roadClass:code,path:[point(0,5),point(100,5)]}])[0].roadClass,code);
  }
  assert.equal(classifyBearing(path,[road,{roadClass:1,path:[point(0,14),point(100,14)]}])[0].roadClass,4);
});

test('three detailed road alternatives fit in the request without cutting the routes',()=>{
  const routes=Array.from({length:3},(_,route)=>Array.from({length:10500},(_,i)=>
    point(i*16,route*18+Math.sin(i/200)*300)));
  assert.ok(JSON.stringify({paths:routes}).length>850000);
  const encodedPaths=routes.map(encodeRoutePath);
  assert.ok(JSON.stringify({encodedPaths}).length<250000);
  for(const [i,encoded] of encodedPaths.entries()){
    const points=decodeRoutePath(encoded);
    assert.equal(points.length,routes[i].length);
    assert.ok(points.every((p,j)=>Math.abs(p.lat-routes[i][j].lat)<0.000001&&Math.abs(p.lng-routes[i][j].lng)<0.000001));
    const simplified=simplifyRoutePath(points);
    assert.deepEqual([simplified[0],simplified.at(-1)],[points[0],points.at(-1)]);
    assert.ok(simplified.length<points.length/8);
  }
  assert.equal(decodeRoutePath('?'),null);
  assert.equal(decodeRoutePath(encodeRoutePath(Array(maxRoutePoints+1).fill(point(0)))),null);
});

test('simplification keeps turns, loop backs, and starts and stops',()=>{
  const path=[point(0),point(60),point(20),point(100),point(100,50),point(100,100)];
  assert.deepEqual(simplifyRoutePath(path),[path[0],path[1],path[2],path[3],path.at(-1)]);
});

test('en dokumenterad BK2 eller BK3 gäller även nära en väg med okänd klass',()=>{
  for(const lower of [2,3]){
    assert.equal(mostRestrictiveRoadClass([0,lower,4]),lower);
    const path=[point(0),point(100)];
    assert.equal(classifyBearing(path,[{roadClass:0,path},{roadClass:lower,path}])[0].roadClass,lower);
  }
  assert.equal(mostRestrictiveRoadClass([0,4]),0);
});

test('omlastning söks före den första BK2- eller BK3-sträckan',()=>{
  const sections=[
    {roadClass:4,path:[point(0),point(100)]},
    {roadClass:2,path:[point(100),point(120)]},
    {roadClass:3,path:[point(120),point(180)]},
  ];
  assert.deepEqual(transferSearchPoint(sections),point(100));
  assert.deepEqual(transferSearchPoint(sections.slice(1)),point(100));
  assert.equal(transferSearchPoint(sections.slice(0,1)),null);
});

test('antalet lass avrundas uppåt och redovisas bara vid positiva lasttak',()=>{
  assert.equal(transferTrips(40000,15000),3);
  assert.equal(transferTrips(40000,20000),2);
  assert.equal(transferTrips(15000,40000),1);
  assert.equal(transferTrips(40000,0),null);
  assert.equal(transferTrips(40000,null),null);
});


test('undantag gäller endast en avslutande följd av BK2 och BK3',()=>{
  const cutoff=(...codes)=>finalBearingRestrictionStart(codes.map(roadClass=>({roadClass})));
  assert.equal(cutoff(4,2),1);
  assert.equal(cutoff(1,3),1);
  assert.equal(cutoff(4,2,5,3,2),3);
  assert.equal(cutoff(4,2,1),null);
  assert.equal(cutoff(4,3,0),null);
  assert.equal(cutoff(2,3),null);
  assert.equal(cutoff(),null);
});
